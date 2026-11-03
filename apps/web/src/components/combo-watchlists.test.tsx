// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ComboWatchlists } from './combo-watchlists.js';

const catalog = {
  people: [{ id: 'person-1', name: 'Ada grouping', wallets: [] }],
  wallets: [
    {
      id: 'wallet-1',
      network: 'solana',
      address: 'So11111111111111111111111111111111111111112',
      normalizedAddress: 'So11111111111111111111111111111111111111112',
      label: 'Solo wallet',
    },
  ],
  coins: [
    {
      id: 'coin-1',
      network: 'solana',
      address: 'Token111111111111111111111111111111111111111',
      normalizedAddress: 'Token111111111111111111111111111111111111111',
      alias: 'Example token',
      metadataName: null,
      metadataSymbol: null,
    },
  ],
  legacyWallets: [],
  existingEntries: [],
};

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ComboWatchlists', () => {
  it('creates a saved alert with distinct holder and coin thresholds', async () => {
    const fetchMock = vi.fn(
      async (input: URL | RequestInfo, init?: RequestInit) => {
        const url = String(input);
        if (url === '/backend/api/v1/watchlist/catalog')
          return jsonResponse({ data: catalog });
        if (
          url === '/backend/api/v1/watchlist/combos' &&
          init?.method === 'POST'
        )
          return jsonResponse({ data: { id: 'combo-1' } }, 201);
        if (url === '/backend/api/v1/watchlist/combos')
          return jsonResponse({ data: [] });
        if (url === '/backend/api/v1/delivery/preferences')
          return jsonResponse({ data: {
            email: { verified: true, configured: true },
            telegram: { linked: true, configured: true },
          } });
        if (url === '/backend/api/v1/auth/csrf')
          return jsonResponse({ data: { csrfToken: 'csrf-combo-test' } });
        return jsonResponse({ data: {} });
      },
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ComboWatchlists />);

    await screen.findByText('No saved alerts yet');
    fireEvent.click(screen.getByRole('button', { name: 'Create alert' }));
    const form = screen
      .getByRole('heading', { name: 'Create an alert' })
      .closest('form');
    expect(form).not.toBeNull();
    await waitFor(() => {
      expect((within(form!).getByLabelText('Email notifications') as HTMLInputElement).disabled).toBe(false);
      expect((within(form!).getByLabelText('Telegram notifications') as HTMLInputElement).disabled).toBe(false);
    });
    fireEvent.change(within(form!).getByLabelText('Alert name'), {
      target: { value: 'Ada watches token' },
    });
    fireEvent.click(within(form!).getByLabelText(/Ada grouping/));
    fireEvent.click(within(form!).getByLabelText(/Solo wallet/));
    fireEvent.click(within(form!).getByLabelText(/Example token/));
    fireEvent.click(within(form!).getByLabelText('Email notifications'));
    fireEvent.click(within(form!).getByLabelText('Telegram notifications'));
    const walletOption = within(form!).getByLabelText(/Solo wallet/).closest('label');
    expect(walletOption?.querySelector('.combo-holder-network svg, .combo-holder-network img')).not.toBeNull();
    const coinOption = within(form!).getByLabelText(/Example token/).closest('label');
    expect(coinOption?.querySelector('.combo-coin-option-name svg, .combo-coin-option-name img')).toBeNull();
    expect(coinOption?.querySelector('.combo-coin-network svg, .combo-coin-network img')).not.toBeNull();
    fireEvent.change(within(form!).getByLabelText('Holder threshold'), {
      target: { value: 'k_of_n' },
    });
    fireEvent.change(within(form!).getByLabelText('Holder K'), {
      target: { value: '1' },
    });
    fireEvent.change(within(form!).getByLabelText('Coin threshold'), {
      target: { value: 'all' },
    });
    fireEvent.change(within(form!).getByLabelText('Notification frequency'), {
      target: { value: 'limited' },
    });
    fireEvent.change(within(form!).getByLabelText('Notification limit'), {
      target: { value: '3' },
    });
    fireEvent.click(
      within(form!).getByRole('button', { name: 'Create alert' }),
    );

    await screen.findByText('Saved alert created.');
    const post = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === '/backend/api/v1/watchlist/combos' &&
        init?.method === 'POST',
    );
    expect(post).toBeDefined();
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      name: 'Ada watches token',
      personIds: ['person-1'],
      walletIds: ['wallet-1'],
      coinIds: ['coin-1'],
      emailEnabled: true,
      telegramEnabled: true,
      notificationFrequency: 'limited',
      notificationLimit: 3,
      holderThreshold: { mode: 'k_of_n', k: 1 },
      coinThreshold: { mode: 'all' },
    });
    expect(new Headers(post?.[1]?.headers).get('x-csrf-token')).toBe(
      'csrf-combo-test',
    );
  });

  it('shows indeterminate data separately from the combo’s last known active state', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL | RequestInfo) => {
        const url = String(input);
        if (url === '/backend/api/v1/watchlist/catalog')
          return jsonResponse({ data: catalog });
        if (url === '/backend/api/v1/watchlist/combos')
          return jsonResponse({
            data: [
              {
                id: 'combo-1',
                name: 'Example combo',
                holderThresholdMode: 'any',
                holderThresholdK: null,
                coinThresholdMode: 'all',
                coinThresholdK: null,
                isActive: true,
                evaluationStatus: 'indeterminate',
                evaluationError: 'STALE_HOLDINGS',
                freshness: 'stale',
                matchedCoinCount: 1,
                matchCounts: null,
                lastFreshObservationAt: '2026-10-31T11:00:00.000Z',
                people: [{ person: { id: 'person-1', name: 'Ada grouping' } }],
                wallets: [],
                coins: [{ coin: catalog.coins[0] }],
                events: [],
              },
            ],
          });
        return jsonResponse({ data: {} });
      }),
    );
    render(<ComboWatchlists />);

    expect(await screen.findByText('Stale holdings · last match active')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'View parameters for Example combo' })).toBeNull();
    expect(screen.getByText('Holder match')).toBeTruthy();
    expect(screen.getByText(/Wallet holdings are older than 15 minutes/)).toBeTruthy();
  });

  it('labels every-check frequency with the configured scheduler interval', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/catalog')
        return jsonResponse({ data: catalog });
      if (url === '/backend/api/v1/watchlist/combos')
        return jsonResponse({ data: [], checkIntervalMs: 300_000 });
      if (url === '/backend/api/v1/delivery/preferences')
        return jsonResponse({ data: {
          email: { verified: true, configured: true },
          telegram: { linked: true, configured: true },
        } });
      return jsonResponse({ data: {} });
    }));
    render(<ComboWatchlists />);

    await screen.findByText('No saved alerts yet');
    fireEvent.click(screen.getByRole('button', { name: 'Create alert' }));
    const frequency = await screen.findByRole('combobox', { name: 'Notification frequency' });
    expect(within(frequency).getByRole('option', { name: 'Every scheduler check (about 5 min)' })).toBeTruthy();
    fireEvent.change(frequency, { target: { value: 'every_check' } });
    expect(screen.getByText(/every scheduler check while the alert remains matched \(5 min\)/)).toBeTruthy();
  });

  it('previews alert targets and lets the user enable verified notification channels', async () => {
    const combo = {
      id: 'combo-delivery',
      name: 'Trader buys Example',
      holderThresholdMode: 'any',
      holderThresholdK: null,
      coinThresholdMode: 'any',
      coinThresholdK: null,
      emailEnabled: false,
      telegramEnabled: false,
      isActive: true,
      evaluationStatus: 'determinate',
      evaluationError: null,
      freshness: 'fresh',
      matchedCoinCount: 1,
      matchCounts: null,
      lastFreshObservationAt: null,
      people: [{ person: { id: 'person-1', name: 'Ada grouping' } }],
      wallets: [{ wallet: catalog.wallets[0] }],
      coins: [{ coin: catalog.coins[0] }],
      events: [],
    };
    const deliveryUpdates: Array<Record<string, boolean>> = [];
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/catalog')
        return jsonResponse({ data: catalog });
      if (url === '/backend/api/v1/watchlist/combos')
        return jsonResponse({ data: [combo] });
      if (url === '/backend/api/v1/delivery/preferences')
        return jsonResponse({ data: {
          email: { verified: true, configured: true },
          telegram: { linked: true, configured: true },
        } });
      if (url === '/backend/api/v1/auth/csrf')
        return jsonResponse({ data: { csrfToken: 'csrf-delivery' } });
      if (url === '/backend/api/v1/watchlist/combos/combo-delivery/delivery' && init?.method === 'PATCH') {
        const update = JSON.parse(String(init.body)) as Record<string, boolean>;
        deliveryUpdates.push(update);
        Object.assign(combo, update);
        return jsonResponse({ data: combo });
      }
      return jsonResponse({ error: { message: 'Unexpected request' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ComboWatchlists />);

    expect(await screen.findByText('Ada grouping')).toBeTruthy();
    expect(screen.getByText('1 standalone wallet')).toBeTruthy();
    expect(screen.getByText('Example token')).toBeTruthy();
    const email = await screen.findByRole('checkbox', { name: 'Email alerts for Trader buys Example' }) as HTMLInputElement;
    const telegram = screen.getByRole('checkbox', { name: 'Telegram alerts for Trader buys Example' }) as HTMLInputElement;
    expect(email.disabled).toBe(false);
    expect(telegram.disabled).toBe(false);

    fireEvent.click(email);
    expect(await screen.findByText('Active: Email')).toBeTruthy();
    fireEvent.click(telegram);
    expect(await screen.findByText('Active: Email · Telegram')).toBeTruthy();
    expect(deliveryUpdates).toEqual([{ emailEnabled: true }, { telegramEnabled: true }]);
  });

  it('disables notification channels until the user verifies email or links Telegram', async () => {
    const combo = {
      id: 'combo-locked', name: 'Locked alert', holderThresholdMode: 'any', holderThresholdK: null,
      coinThresholdMode: 'any', coinThresholdK: null, emailEnabled: false, telegramEnabled: false,
      isActive: false, evaluationStatus: 'determinate', evaluationError: null, freshness: 'fresh',
      matchedCoinCount: 0, matchCounts: null, lastFreshObservationAt: null,
      people: [], wallets: [], coins: [{ coin: catalog.coins[0] }], events: [],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/catalog') return jsonResponse({ data: catalog });
      if (url === '/backend/api/v1/watchlist/combos') return jsonResponse({ data: [combo] });
      if (url === '/backend/api/v1/delivery/preferences')
        return jsonResponse({ data: {
          email: { verified: false, configured: true },
          telegram: { linked: false, configured: true },
        } });
      return jsonResponse({ data: {} });
    }));
    render(<ComboWatchlists />);

    expect(await screen.findByText('Locked alert')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Email alerts for Locked alert' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Telegram alerts for Locked alert' }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/Verify your contact email in/)).toBeTruthy();
    expect(screen.getByText(/Link Telegram in/)).toBeTruthy();
    expect(screen.getByText('No notification channel configured')).toBeTruthy();
    expect(screen.getByText(/it won’t send you a notification/)).toBeTruthy();
  });

  it('provides searchable holder and coin lists with chain filtering and inline K thresholds', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: URL | RequestInfo) => {
      if (String(input) === '/backend/api/v1/watchlist/catalog')
        return jsonResponse({ data: catalog });
      if (String(input) === '/backend/api/v1/watchlist/combos')
        return jsonResponse({ data: [] });
      return jsonResponse({ data: {} });
    }));
    render(<ComboWatchlists />);

    const createButton = await screen.findByRole('button', { name: 'Create alert' });
    await waitFor(() => expect((createButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(createButton);
    const holderSearch = screen.getByRole('searchbox', { name: 'Search Traders and wallets by name' });
    fireEvent.change(holderSearch, { target: { value: 'solo' } });
    expect(screen.getByText('Solo wallet')).toBeTruthy();
    expect(screen.queryByText('Ada grouping')).toBeNull();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search coins by name' }), {
      target: { value: 'example' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter coins by chain' }), {
      target: { value: 'robinhood' },
    });
    expect(screen.getByText('No coins match these filters.')).toBeTruthy();

    const holderThreshold = screen.getByLabelText('Holder threshold') as HTMLSelectElement;
    expect(within(holderThreshold).getByRole('option', { name: 'At least K selected Traders/wallets' })).toBeTruthy();
    fireEvent.change(holderThreshold, { target: { value: 'k_of_n' } });
    const holderK = screen.getByRole('spinbutton', { name: 'Holder K' });
    expect(holderThreshold.parentElement?.nextElementSibling).toBe(holderK.closest('label'));

    const coinThreshold = screen.getByLabelText('Coin threshold') as HTMLSelectElement;
    fireEvent.change(coinThreshold, { target: { value: 'k_of_n' } });
    const coinK = screen.getByRole('spinbutton', { name: 'Coin K' });
    expect(coinThreshold.parentElement?.nextElementSibling).toBe(coinK.closest('label'));
  });
});
