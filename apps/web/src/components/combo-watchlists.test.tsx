// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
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
  it('creates a combo with distinct holder and coin thresholds', async () => {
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
        if (url === '/backend/api/v1/auth/csrf')
          return jsonResponse({ data: { csrfToken: 'csrf-combo-test' } });
        return jsonResponse({ data: {} });
      },
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ComboWatchlists />);

    await screen.findByText('No combo watchlists yet.');
    const form = screen
      .getByRole('heading', { name: 'Create a combo' })
      .closest('form');
    expect(form).not.toBeNull();
    fireEvent.change(within(form!).getByLabelText('Combo name'), {
      target: { value: 'Ada watches token' },
    });
    fireEvent.click(within(form!).getByLabelText(/Ada grouping/));
    fireEvent.click(within(form!).getByLabelText(/Solo wallet/));
    fireEvent.click(within(form!).getByLabelText(/Example token/));
    fireEvent.change(within(form!).getByLabelText('Holder threshold'), {
      target: { value: 'k_of_n' },
    });
    fireEvent.change(within(form!).getByLabelText('Holder K'), {
      target: { value: '1' },
    });
    fireEvent.change(within(form!).getByLabelText('Coin threshold'), {
      target: { value: 'all' },
    });
    fireEvent.click(
      within(form!).getByRole('button', { name: 'Create combo' }),
    );

    await screen.findByText('Combo created.');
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

    expect(
      await screen.findByText('Indeterminate · last known active'),
    ).toBeTruthy();
    expect(screen.getByText(/Freshness: stale/)).toBeTruthy();
    expect(
      screen.getByText(/Match counts are unavailable until holdings are fresh/),
    ).toBeTruthy();
  });
});
