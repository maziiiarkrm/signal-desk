// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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

const stylesheet = document.createElement('style');
beforeAll(() => {
  stylesheet.textContent = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../app/globals.css'), 'utf8');
  document.head.appendChild(stylesheet);
});

afterAll(() => stylesheet.remove());

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/alerts');
});

describe('ComboWatchlists', () => {
  it('hides unused filters in the empty state and opens the first-alert form from its primary action', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/watchlist/catalog') ? jsonResponse({ data: catalog }) : jsonResponse({ data: [] })));
    render(<ComboWatchlists />);
    expect(screen.getByRole('heading', { name: 'Coin alerts' })).toBeTruthy();
    expect(await screen.findByText('No saved alerts yet')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Filter saved alerts' })).toBeNull();
    expect(screen.queryByText('0 of 0 saved alerts shown')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create your first alert' }));
    expect(screen.getByRole('textbox', { name: 'Alert name' })).toBeTruthy();
    expect(screen.queryByText('No saved alerts yet')).toBeNull();
  });

  it('requires confirmation before deleting an alert and allows cancelling', async () => {
    let alerts = [{
      id: 'delete-me', name: 'Delete test', holderThresholdMode: 'any', holderThresholdK: null,
      coinThresholdMode: 'any', coinThresholdK: null, emailEnabled: false, telegramEnabled: false,
      isActive: false, evaluationStatus: 'determinate', freshness: 'fresh', matchedCoinCount: 0,
      matchCounts: null, lastFreshObservationAt: null, people: [], wallets: [], coins: [], events: [],
    }];
    const deletes = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/watchlist/catalog')) return jsonResponse({ data: catalog });
      if (String(input).endsWith('/watchlist/combos')) return jsonResponse({ data: alerts });
      if (String(input).endsWith('/auth/csrf')) return jsonResponse({ data: { csrfToken: 'csrf' } });
      if (init?.method === 'DELETE') { deletes(); alerts = []; return new Response(null, { status: 204 }); }
      return jsonResponse({ data: {} });
    }));
    render(<ComboWatchlists />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete alert Delete test' }));
    const confirmation = screen.getByRole('group', { name: 'Confirm delete alert Delete test' });
    expect(within(confirmation).getByText(/permanently remove the alert and its history/)).toBeTruthy();
    expect(deletes).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: 'Confirm delete alert Delete test' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Delete alert Delete test' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByText('Saved alert deleted.')).toBeTruthy();
    expect(deletes).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('No saved alerts yet')).toBeTruthy();
  });
  it('filters saved alerts by included coin and Trader, combines filters, and accepts preselection', async () => {
    const otherCoin = { ...catalog.coins[0], id: 'coin-2', alias: 'Other coin' };
    const otherTrader = { id: 'person-2', name: 'Other Trader', source: 'pumpfun', wallets: [] };
    const base = {
      holderThresholdMode: 'any', holderThresholdK: null, coinThresholdMode: 'any', coinThresholdK: null,
      emailEnabled: false, telegramEnabled: false, isActive: false, evaluationStatus: 'determinate',
      freshness: 'fresh', matchedCoinCount: 0, matchCounts: null, lastFreshObservationAt: null,
      wallets: [], events: [],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/watchlist/catalog')) return jsonResponse({ data: { ...catalog, people: [...catalog.people, otherTrader], coins: [...catalog.coins, otherCoin] } });
      if (String(input).endsWith('/watchlist/combos')) return jsonResponse({ data: [
        { ...base, id: 'a', name: 'Coin one Ada alert', people: [{ person: catalog.people[0] }], coins: [{ coin: catalog.coins[0] }] },
        { ...base, id: 'b', name: 'Coin one other alert', people: [{ person: otherTrader }], coins: [{ coin: catalog.coins[0] }], enabled: false },
        { ...base, id: 'c', name: 'Coin two Ada alert', people: [{ person: catalog.people[0] }], coins: [{ coin: otherCoin }] },
      ] });
      return jsonResponse({ data: {} });
    }));
    const { rerender } = render(<ComboWatchlists initialFilters={{ coinId: 'coin-1' }} />);
    expect(await screen.findByRole('button', { name: 'Expand alert Coin one Ada alert' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expand alert Coin one other alert' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Expand alert Coin two Ada alert' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Filter alerts by coin' }).textContent).toContain('Example token');
    expect(document.querySelectorAll('.saved-alert-filter-dropdown .ui-dropdown-chevron')).toHaveLength(2);
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter alerts by Trader' }));
    fireEvent.click(screen.getByRole('option', { name: /Ada grouping/ }));
    expect(screen.queryByRole('button', { name: 'Expand alert Coin one other alert' })).toBeNull();
    expect(screen.getByText('1 of 3 saved alerts shown')).toBeTruthy();
    expect(new URL(window.location.href).searchParams.get('traderId')).toBe('person-1');
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter alerts by coin' }));
    fireEvent.click(screen.getByRole('option', { name: /Other coin/ }));
    expect(screen.getByRole('button', { name: 'Expand alert Coin two Ada alert' })).toBeTruthy();
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter alerts by Trader' }));
    fireEvent.click(screen.getByRole('option', { name: /Other Trader/ }));
    expect(screen.getByText('No alerts match these filters')).toBeTruthy();
    expect(screen.getByText('No saved alert includes both “Other coin” and “Other Trader”.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('3 of 3 saved alerts shown')).toBeTruthy();
    expect(new URL(window.location.href).searchParams.has('coinId')).toBe(false);
    rerender(<ComboWatchlists initialFilters={{ traderId: 'person-2' }} />);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Filter alerts by Trader' }).textContent).toContain('Other Trader'));
    expect(screen.getByRole('button', { name: 'Expand alert Coin one other alert' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Expand alert Coin one Ada alert' })).toBeNull();
  });
  it('shows resolved holder and coin criteria on collapsed alerts', async () => {
    const person = (id: string, name: string) => ({ id, name, avatarUrl: null, wallets: [] });
    const wallet = { id: 'wallet-criteria', label: 'Standalone wallet', address: 'So11111111111111111111111111111111111111112', network: 'solana' };
    const coin = (id: string) => ({ id, network: 'solana', address: `Token-${id}`, normalizedAddress: `Token-${id}`, alias: id, metadataName: null, metadataSymbol: null, metadataImageUrl: null });
    const base = {
      emailEnabled: false, telegramEnabled: false, isActive: false, evaluationStatus: 'determinate', freshness: 'fresh',
      matchedCoinCount: 0, matchCounts: null, lastFreshObservationAt: null, events: [],
    };
    const alerts = [
      {
        ...base, id: 'any-alert', name: 'Any alert', holderThresholdMode: 'any', holderThresholdK: null,
        coinThresholdMode: 'any', coinThresholdK: null, people: [{ person: person('trader-any', 'Any Trader') }],
        wallets: [{ wallet }], coins: [{ coin: coin('Any coin') }, { coin: coin('Second any coin') }],
      },
      {
        ...base, id: 'all-alert', name: 'All alert', holderThresholdMode: 'all', holderThresholdK: null,
        coinThresholdMode: 'all', coinThresholdK: null, people: [{ person: person('trader-all-1', 'All Trader 1') }, { person: person('trader-all-2', 'All Trader 2') }],
        wallets: [], coins: [{ coin: coin('First all coin') }, { coin: coin('Second all coin') }],
      },
      {
        ...base, id: 'k-alert', name: 'K alert', holderThresholdMode: 'k_of_n', holderThresholdK: 2,
        coinThresholdMode: 'k_of_n', coinThresholdK: 2,
        people: [1, 2, 3].map((n) => ({ person: person(`trader-k-${n}`, `K Trader ${n}`) })),
        wallets: [{ wallet: { ...wallet, id: 'wallet-k' } }],
        coins: [1, 2, 3].map((n) => ({ coin: coin(`K coin ${n}`) })),
      },
    ];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/watchlist/catalog') ? jsonResponse({ data: catalog }) : jsonResponse({ data: alerts })));
    const { container } = render(<ComboWatchlists />);

    expect(await screen.findByText('Criteria: 1 of 2 selected holders must share each coin · 1 of 2 selected coins must qualify')).toBeTruthy();
    expect(screen.getByText('Criteria: 2 of 2 selected holders must share each coin · 2 of 2 selected coins must qualify')).toBeTruthy();
    const kCriteria = screen.getByText('Criteria: 2 of 4 selected holders must share each coin · 2 of 3 selected coins must qualify');
    expect(kCriteria).toBeTruthy();
    const kCard = screen.getByRole('button', { name: 'Expand alert K alert' }).closest('article') as HTMLElement;
    const targetPreview = kCard.querySelector('.combo-collapsed-targets') as HTMLElement;
    expect(window.getComputedStyle(kCriteria).marginLeft).toBe(window.getComputedStyle(targetPreview).marginLeft);
    expect((screen.getByRole('button', { name: 'Expand alert K alert' }) as HTMLButtonElement).getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('#saved-alert-k-alert')?.getAttribute('aria-hidden')).toBe('true');
  });
  it.each(['coin', 'trader'] as const)('shows a clear no-usage card for a selected %s', async (kind) => {
    const base = { holderThresholdMode: 'any', holderThresholdK: null, coinThresholdMode: 'any', coinThresholdK: null, emailEnabled: false, telegramEnabled: false, isActive: false, evaluationStatus: 'determinate', freshness: 'fresh', matchedCoinCount: 0, matchCounts: null, lastFreshObservationAt: null, wallets: [], events: [], people: [], coins: [] };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/watchlist/catalog')) return jsonResponse({ data: catalog });
      if (String(input).endsWith('/watchlist/combos')) return jsonResponse({ data: [{ ...base, id: 'other', name: 'Unrelated alert' }] });
      return jsonResponse({ data: {} });
    }));
    render(<ComboWatchlists initialFilters={kind === 'coin' ? { coinId: 'coin-1' } : { traderId: 'person-1' }} />);
    expect(await screen.findByText(kind === 'coin' ? 'No alerts use this coin' : 'No alerts use this Trader')).toBeTruthy();
    expect(screen.getByText(kind === 'coin' ? '“Example token” isn’t included in any saved alert.' : '“Ada grouping” isn’t included in any saved alert.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all alerts' }));
    expect(screen.getByRole('button', { name: 'Expand alert Unrelated alert' })).toBeTruthy();
  });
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
    expect(within(form!).getByRole('combobox', { name: 'Holder threshold' }).textContent).toContain('All selected Traders and wallets');
    expect(within(form!).getByRole('combobox', { name: 'Coin threshold' }).textContent).toContain('Any selected coin');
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
    expect(coinOption?.querySelector('.combo-coin-option-name .coin-icon')).not.toBeNull();
    expect(coinOption?.querySelector('.combo-coin-network svg, .combo-coin-network img')).not.toBeNull();
    fireEvent.click(within(form!).getByRole('combobox', { name: 'Holder threshold' }));
    fireEvent.click(screen.getByRole('option', { name: 'At least K selected Traders/wallets' }));
    fireEvent.change(within(form!).getByLabelText('Holder K'), {
      target: { value: '1' },
    });
    fireEvent.click(within(form!).getByRole('combobox', { name: 'Coin threshold' }));
    fireEvent.click(screen.getByRole('option', { name: 'All selected coins' }));
    fireEvent.click(within(form!).getByRole('combobox', { name: 'Notification frequency' }));
    fireEvent.click(screen.getByRole('option', { name: 'First N qualifying checks' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Create alert' }));
    const reopenedForm = screen.getByRole('heading', { name: 'Create an alert' }).closest('form') as HTMLFormElement;
    expect(within(reopenedForm).getByRole('combobox', { name: 'Holder threshold' }).textContent).toContain('All selected Traders and wallets');
    expect(within(reopenedForm).getByRole('combobox', { name: 'Coin threshold' }).textContent).toContain('Any selected coin');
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
    fireEvent.click(screen.getByRole('button', { name: 'Expand alert Example combo' }));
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
    fireEvent.click(frequency);
    expect(screen.getByRole('option', { name: 'Every scheduler check (about 5 min)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'Every scheduler check (about 5 min)' }));
    expect(screen.getByText(/every scheduler check while the alert remains matched \(5 min\)/)).toBeTruthy();
  });

  it('explains holder and coin thresholds and separates per-coin results from selected targets', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/catalog') return jsonResponse({ data: catalog });
      if (url === '/backend/api/v1/watchlist/combos') return jsonResponse({ data: [{
        id: 'readable-rule', name: 'Readable rule',
        holderThresholdMode: 'k_of_n', holderThresholdK: 2,
        coinThresholdMode: 'all', coinThresholdK: null,
        notificationFrequency: 'limited', notificationLimit: 3,
        emailEnabled: false, telegramEnabled: false,
        isActive: true, evaluationStatus: 'determinate', freshness: 'fresh',
        matchedCoinCount: 1,
        matchCounts: [{ coinId: catalog.coins[0]!.id, matchedHolders: 2, requiredHolders: 2, qualifies: true }],
        lastFreshObservationAt: null,
        people: [{ person: { id: 'person-1', name: 'Ada grouping' } }],
        wallets: [{ wallet: catalog.wallets[0] }],
        coins: [{ coin: catalog.coins[0] }], events: [],
      }] });
      return jsonResponse({ data: {} });
    }));
    render(<ComboWatchlists />);
    fireEvent.click(await screen.findByRole('button', { name: 'Expand alert Readable rule' }));
    const rule = await screen.findByRole('region', { name: 'Rule overview for Readable rule' });
    expect(within(rule).getByText('of 2 selected holders')).toBeTruthy();
    expect(within(rule).getByText('Every selected coin must meet the holder rule.')).toBeTruthy();
    expect(within(rule).getByText('First 3 checks')).toBeTruthy();
    expect(within(rule).getByText('Rule is matching')).toBeTruthy();
    expect(within(rule).getByText('Qualifies')).toBeTruthy();
    expect(within(rule).getByText(/holders matched · 2 required/)).toBeTruthy();
  });

  it('previews alert targets and lets the user enable verified notification channels', async () => {
    const combo = {
      id: 'combo-delivery',
      name: 'Trader buys Example',
      enabled: true,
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
      if (url === '/backend/api/v1/watchlist/combos/combo-delivery/enabled' && init?.method === 'PATCH') {
        const update = JSON.parse(String(init.body));
        Object.assign(combo, update, { isActive: false });
        return jsonResponse({ data: combo });
      }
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

    fireEvent.click(await screen.findByRole('button', { name: 'Expand alert Trader buys Example' }));
    expect(screen.getByText('Ada grouping')).toBeTruthy();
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
    fireEvent.click(screen.getByRole('switch', { name: 'Enable alert Trader buys Example' }));
    expect(await screen.findByText('Alert is disabled')).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'Enable alert Trader buys Example' }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(/Your setup is saved/)).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Enable alert Trader buys Example' }));
    await waitFor(() => expect((screen.getByRole('switch', { name: 'Enable alert Trader buys Example' }) as HTMLInputElement).checked).toBe(true));
    expect(screen.queryByText(/enabled\. It will be checked|disabled\. Its setup and history/)).toBeNull();
  });

  it('starts collapsed and allows multiple saved alerts to expand independently', async () => {
    const base = {
      holderThresholdMode: 'any', holderThresholdK: null,
      coinThresholdMode: 'any', coinThresholdK: null,
      emailEnabled: false, telegramEnabled: false, isActive: false,
      evaluationStatus: 'determinate', freshness: 'fresh', matchedCoinCount: 0,
      matchCounts: null, lastFreshObservationAt: null,
      people: [], wallets: [], coins: [], events: [],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: URL | RequestInfo) => {
      if (String(input) === '/backend/api/v1/watchlist/catalog') return jsonResponse({ data: catalog });
      if (String(input) === '/backend/api/v1/watchlist/combos') return jsonResponse({ data: [
        { ...base, id: 'first', name: 'First rule' },
        { ...base, id: 'second', name: 'Second rule' },
      ] });
      return jsonResponse({ data: {} });
    }));
    render(<ComboWatchlists />);
    const first = await screen.findByRole('button', { name: 'Expand alert First rule' });
    const second = screen.getByRole('button', { name: 'Expand alert Second rule' });
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(second.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'Rule overview for First rule' })).toBeNull();
    fireEvent.click(first);
    fireEvent.click(second);
    expect(screen.getByRole('region', { name: 'Rule overview for First rule' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Rule overview for Second rule' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse alert First rule' }));
    expect(screen.queryByRole('region', { name: 'Rule overview for First rule' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Collapse alert Second rule' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('shows a compact rule and delivery summary while a Coin alert is collapsed', async () => {
    const secondTrader = { ...catalog.people[0], id: 'person-2', name: 'Miyamoto' };
    const secondWallet = { ...catalog.wallets[0], id: 'wallet-2', address: 'So22222222222222222222222222222222222222222', label: 'Second wallet' };
    const extraCoins = [2, 3, 4].map((number) => ({
      ...catalog.coins[0], id: `coin-${number}`, address: `Token${number}`, alias: `Example token ${number}`,
    }));
    const combo = {
      id: 'summary-alert', name: 'Summary alert', enabled: true,
      holderThresholdMode: 'k_of_n', holderThresholdK: 1,
      coinThresholdMode: 'all', coinThresholdK: null,
      emailEnabled: true, telegramEnabled: false, isActive: false,
      evaluationStatus: 'determinate', freshness: 'fresh', matchedCoinCount: 0,
      matchCounts: [{ coinId: 'coin-1', matchedHolders: 0, requiredHolders: 1, qualifies: false }],
      lastFreshObservationAt: null,
      people: [{ person: catalog.people[0] }, { person: secondTrader }],
      wallets: [{ wallet: catalog.wallets[0] }, { wallet: secondWallet }],
      coins: [catalog.coins[0], ...extraCoins].map((coin) => ({ coin })), events: [],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/watchlist/catalog')) return jsonResponse({ data: catalog });
      if (url.endsWith('/watchlist/combos')) return jsonResponse({ data: [combo] });
      if (url.endsWith('/delivery/preferences')) return jsonResponse({ data: {
        email: { verified: true, configured: true },
        telegram: { linked: true, configured: true },
      } });
      return jsonResponse({ data: {} });
    }));

    render(<ComboWatchlists />);
    const collapsedCard = await screen.findByRole('button', { name: 'Expand alert Summary alert' });
    expect(collapsedCard.getAttribute('aria-expanded')).toBe('false');
    expect(within(collapsedCard).queryByText(/qualify/)).toBeNull();
    expect(within(collapsedCard).queryByText(/holders · .*coins/)).toBeNull();
    const card = collapsedCard.closest('article') as HTMLElement;
    const targetPreview = card.querySelector('.combo-collapsed-targets') as HTMLElement;
    expect(window.getComputedStyle(targetPreview).display).toBe('flex');
    expect(window.getComputedStyle(targetPreview).flexWrap).toBe('wrap');
    const holders = within(card).getByRole('group', { name: 'Selected holders for Summary alert' });
    const coins = within(card).getByRole('group', { name: 'Selected coins for Summary alert' });
    expect(within(holders).getByText('Ada grouping')).toBeTruthy();
    expect(within(holders).getByText('Miyamoto')).toBeTruthy();
    expect(within(holders).getByText('Solo wallet')).toBeTruthy();
    expect(within(holders).getByText('+1')).toBeTruthy();
    expect(within(coins).getByText('Example token')).toBeTruthy();
    expect(within(coins).getByText('Example token 2')).toBeTruthy();
    expect(within(coins).getByText('Example token 3')).toBeTruthy();
    expect(within(coins).getByText('+1')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Rule overview for Summary alert' })).toBeNull();
    fireEvent.click(collapsedCard);
    expect(card.querySelector('.combo-collapsed-targets')).toBeNull();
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
    fireEvent.click(screen.getByRole('button', { name: 'Expand alert Locked alert' }));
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
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter coins by chain' }));
    fireEvent.click(screen.getByRole('option', { name: 'Robinhood Chain' }));
    expect(screen.getByText('No coins match these filters.')).toBeTruthy();

    const holderThreshold = screen.getByRole('combobox', { name: 'Holder threshold' });
    fireEvent.click(holderThreshold);
    expect(screen.getByRole('option', { name: 'At least K selected Traders/wallets' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'At least K selected Traders/wallets' }));
    const holderK = screen.getByRole('spinbutton', { name: 'Holder K' });
    expect(holderThreshold.closest('.combo-threshold-field')?.querySelector('.combo-k-field')).toBe(holderK.closest('label'));

    const coinThreshold = screen.getByRole('combobox', { name: 'Coin threshold' });
    fireEvent.click(coinThreshold);
    fireEvent.click(screen.getByRole('option', { name: 'At least K selected coins' }));
    const coinK = screen.getByRole('spinbutton', { name: 'Coin K' });
    expect(coinThreshold.closest('.combo-threshold-field')?.querySelector('.combo-k-field')).toBe(coinK.closest('label'));
  });
});
