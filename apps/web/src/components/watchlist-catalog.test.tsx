// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WatchlistCatalog } from './watchlist-catalog.js';

const catalogUrl = '/backend/api/v1/watchlist/catalog';
const csrfUrl = '/backend/api/v1/auth/csrf';

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function installFetch(catalog: unknown, monitoring: unknown[] = []) {
  const fetchMock = vi.fn(
    async (input: URL | RequestInfo, init?: RequestInit) => {
      void init;
      const url = String(input);
      if (url === catalogUrl) return jsonResponse({ data: catalog });
      if (url === '/backend/api/v1/watchlist/monitoring')
        return jsonResponse({ data: monitoring });
      if (url === csrfUrl)
        return jsonResponse({ data: { csrfToken: 'csrf-test-token' } });
      return jsonResponse({ data: {} }, 201);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WatchlistCatalog', () => {
  it('submits a named standalone wallet with the explicitly selected network and CSRF token', async () => {
    const fetchMock = installFetch({
      people: [],
      wallets: [],
      coins: [],
      legacyWallets: [],
      existingEntries: [],
    });
    render(<WatchlistCatalog />);
    await screen.findByText('No standalone wallets.');

    const form = screen
      .getByRole('heading', { name: 'Add a standalone wallet' })
      .closest('form');
    expect(form).not.toBeNull();
    fireEvent.change(within(form!).getByLabelText('Chain'), {
      target: { value: 'robinhood' },
    });
    fireEvent.change(within(form!).getByLabelText('Wallet address'), {
      target: { value: `0x${'ab'.repeat(20)}` },
    });
    fireEvent.change(within(form!).getByLabelText('Wallet name'), {
      target: { value: 'Cold wallet' },
    });
    fireEvent.click(within(form!).getByRole('button', { name: 'Add wallet' }));

    await screen.findByText('Wallet added.');
    const post = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === '/backend/api/v1/watchlist/wallets' &&
        init?.method === 'POST',
    );
    expect(post).toBeDefined();
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      network: 'robinhood',
      address: `0x${'ab'.repeat(20)}`,
      label: 'Cold wallet',
    });
    expect(new Headers(post?.[1]?.headers).get('x-csrf-token')).toBe(
      'csrf-test-token',
    );
  });

  it('shows unresolved metadata as unknown rather than inventing a coin name', async () => {
    installFetch({
      people: [],
      wallets: [],
      coins: [
        {
          id: 'coin-1',
          network: 'solana',
          address: 'So11111111111111111111111111111111111111112',
          alias: null,
          metadataName: null,
          metadataSymbol: null,
          metadataSource: null,
          metadataStatus: 'unresolved',
        },
      ],
      legacyWallets: [],
      existingEntries: [],
    });
    render(<WatchlistCatalog />);

    expect(await screen.findByText('Metadata unresolved')).toBeTruthy();
    expect(screen.getByText('Token metadata unavailable')).toBeTruthy();
    expect(screen.getByText('So111111…111112')).toBeTruthy();
  });

  it('shows provider status and the last successful check without implying live coverage', async () => {
    installFetch(
      {
        people: [],
        wallets: [],
        coins: [],
        legacyWallets: [],
        existingEntries: [],
      },
      [
        {
          network: 'solana',
          provider: 'helius',
          status: 'degraded',
          capabilities: { holdings: 'supported', trades: 'partial' },
          walletCount: 1,
          coinCount: 2,
          lastSuccessfulSyncAt: '2026-10-30T11:59:00.000Z',
        },
      ],
    );
    render(<WatchlistCatalog />);

    const monitoring = await screen.findByLabelText('Chain monitoring status');
    expect(within(monitoring).getByText('degraded')).toBeTruthy();
    expect(
      within(monitoring).getByText('1 wallets · 2 coins · helius'),
    ).toBeTruthy();
    expect(
      within(monitoring).getByText(/Holdings: supported · swaps: partial/),
    ).toBeTruthy();
    expect(within(monitoring).getByText(/Last successful check:/)).toBeTruthy();
  });

  it('requires explicit chain confirmation and a new label when converting a legacy wallet', async () => {
    const fetchMock = installFetch({
      people: [],
      wallets: [],
      coins: [],
      legacyWallets: [
        {
          id: 'legacy-1',
          subject: `0x${'cd'.repeat(20)}`,
          kind: 'wallet',
          label: 'Old label',
        },
      ],
      existingEntries: [],
    });
    render(<WatchlistCatalog />);
    const button = await screen.findByRole('button', {
      name: 'Convert wallet',
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);

    const card = button.closest('article');
    fireEvent.change(within(card!).getByLabelText('Chain'), {
      target: { value: 'robinhood' },
    });
    fireEvent.change(within(card!).getByLabelText(/New name for/), {
      target: { value: 'Confirmed old wallet' },
    });
    fireEvent.click(button);

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url) ===
              '/backend/api/v1/watchlist/legacy-wallets/legacy-1/convert' &&
            init?.method === 'POST',
        ),
      ).toBe(true);
    });
    const post = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).includes('/legacy-wallets/legacy-1/convert') &&
        init?.method === 'POST',
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      network: 'robinhood',
      label: 'Confirmed old wallet',
    });
  });
});
