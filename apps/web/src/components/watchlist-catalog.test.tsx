// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WatchlistCatalog } from './watchlist-catalog.js';

const catalogUrl = '/backend/api/v1/watchlist/catalog';

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function installFetch(catalog: unknown) {
  const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
    if (String(input) === catalogUrl) return jsonResponse({ data: catalog });
    return jsonResponse({ error: { message: 'Unexpected request' } }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WatchlistCatalog', () => {
  it.each(['existing', 'new'] as const)('converts a standalone wallet to a %s Trader', async (target) => {
    const wallet = { id: 'standalone-to-convert', network: 'solana', address: '11111111111111111111111111111111', label: 'Wallet label' };
    const trader = { id: 'trader-existing', name: 'Existing Trader', source: 'manual', wallets: [] as unknown[] };
    const catalog = { people: target === 'existing' ? [trader] : [], wallets: [wallet], coins: [], legacyWallets: [], existingEntries: [] };
    let submittedBody: Record<string, unknown> | null = null;
    let wasConverted = false;
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === catalogUrl) return jsonResponse({ data: { ...catalog, wallets: wasConverted ? [] : catalog.wallets, people: wasConverted ? [{ ...trader, wallets: [wallet] }] : catalog.people } });
      if (url.endsWith('/auth/csrf')) return jsonResponse({ data: { csrfToken: 'csrf' } });
      if (url.endsWith('/assign-trader') && init?.method === 'POST') {
        submittedBody = JSON.parse(String(init.body));
        wasConverted = true;
        return jsonResponse({ data: {} });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetcher);
    render(<WatchlistCatalog />);
    fireEvent.click(await screen.findByRole('button', { name: /Wallets/ }));
    fireEvent.click(screen.getByRole('button', { name: `Convert wallet to Trader ${wallet.address}` }));
    expect(screen.queryByRole('button', { name: 'Delete wallet' })).toBeNull();
    if (target === 'existing') {
      expect(screen.getByRole('searchbox', { name: 'Search Traders to assign wallet' })).toBeTruthy();
      expect(document.querySelector('[aria-label="Saved Traders"]')).not.toBeNull();
      expect(screen.getByText('0 wallets')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Add wallet to Existing Trader' }));
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Create a new Trader' }));
      expect(screen.queryByRole('button', { name: 'Delete wallet' })).toBeNull();
      fireEvent.change(screen.getByRole('textbox', { name: 'New Trader name for wallet' }), { target: { value: 'Created from wallet' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create Trader & Add Wallet' }));
    }
    expect(await screen.findByText('Wallet assigned to Trader.')).toBeTruthy();
    expect(submittedBody).toEqual(target === 'existing' ? { personId: 'trader-existing' } : { name: 'Created from wallet' });
    expect(fetcher).toHaveBeenCalledWith('/backend/api/v1/watchlist/wallets/standalone-to-convert/assign-trader', expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ 'x-csrf-token': 'csrf' }),
    }));
    expect(screen.queryByText('No standalone wallets saved yet.')).toBeTruthy();
  });
  it.each(['coin', 'trader'] as const)('links a blocked %s deletion to Alerts with its filter selected', async (kind) => {
    const id = '00000000-0000-4000-8000-000000000001';
    const href = `/alerts?${kind === 'coin' ? 'coinId' : 'traderId'}=${id}`;
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === catalogUrl) return jsonResponse({ data: {
        people: kind === 'trader' ? [{ id, name: 'Saved Trader', wallets: [] }] : [],
        coins: kind === 'coin' ? [{ id, network: 'solana', address: '11111111111111111111111111111111', alias: 'Pump', metadataName: null, metadataSymbol: null, metadataStatus: 'unresolved' }] : [],
        wallets: [], legacyWallets: [], existingEntries: [],
      } });
      if (String(input).endsWith('/auth/csrf')) return jsonResponse({ data: { csrfToken: 'csrf' } });
      if (init?.method === 'DELETE') return jsonResponse({ error: { message: `This ${kind} is already used in a saved alert.`, action: { label: 'View matching alerts', href } } }, 409);
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetcher);
    render(<WatchlistCatalog />);
    if (kind === 'trader') fireEvent.click(await screen.findByRole('button', { name: /Traders/ }));
    fireEvent.click(await screen.findByRole('button', { name: kind === 'coin' ? 'Delete coin' : 'Delete trader' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect((await screen.findByRole('alert')).textContent).toContain('already used in a saved alert');
    expect(screen.getByRole('link', { name: 'View matching alerts' }).getAttribute('href')).toBe(href);
    const banner = screen.getByRole('group', { name: `Confirm delete ${kind}` });
    expect(within(banner).getByRole('alert')).toBeTruthy();
    expect(within(banner).getByRole('link', { name: 'View matching alerts' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm delete' })).toBeNull();
    fireEvent.click(within(banner).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('shows persisted coin logos without a manual refresh control', async () => {
    const coin = { id: 'coin-pump', network: 'solana', address: '11111111111111111111111111111111', alias: null, metadataName: 'Pump', metadataSymbol: 'PUMP', metadataStatus: 'resolved', metadataImageUrl: 'https://example.test/pump.png' };
    const fetcher = installFetch({ people: [], wallets: [], coins: [coin], legacyWallets: [], existingEntries: [] });
    const { container } = render(<WatchlistCatalog />);
    await screen.findByText('PUMP');
    expect(container.querySelector('.coin-icon img')?.getAttribute('src')).toBe('https://example.test/pump.png');
    expect(screen.queryByRole('button', { name: 'Refresh coin data' })).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('shows platform logos beside saved Trader names and tags non-platform saves without a profile action', async () => {
    const fetchMock = installFetch({
      people: [
        { id: 'fomo-saved', name: 'My FOMO Trader', source: 'fomo', providerHandle: 'alice_fomo', providerProfileId: 'fomo-user-id', providerDisplayName: 'Alice Original', providerBio: 'A saved FOMO bio', avatarUrl: 'https://example.test/alice.png', wallets: [] },
        { id: 'pump-saved', name: 'My Pump Trader', source: 'pumpfun', providerHandle: 'alice_pump', providerDisplayName: 'Alice Original', wallets: [] },
        { id: 'manual-saved', name: 'Manual Trader', source: 'manual', wallets: [] },
        { id: 'older-saved', name: 'Older Trader', source: null, avatarUrl: 'https://example.test/older.png', wallets: [] },
      ], wallets: [], coins: [], legacyWallets: [], existingEntries: [],
    });
    render(<WatchlistCatalog />);
    fireEvent.click(await screen.findByRole('button', { name: /Traders/ }));
    expect(screen.getByText('4 saved')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'FOMO' }).getAttribute('src')).toBe('/fomo-logo.png');
    expect(screen.getByRole('img', { name: 'Pump.fun' }).getAttribute('src')).toBe('/pumpfun-logo.png');
    expect(screen.getAllByText('manually saved')).toHaveLength(2);
    expect(screen.getByText('@alice_fomo')).toBeTruthy();
    expect(screen.getByText('@alice_pump')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /View profile/ })).toBeNull();
    expect(screen.queryByText('View profile')).toBeNull();
    expect(screen.queryByText('A saved FOMO bio')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const search = screen.getByRole('searchbox', { name: 'Search saved Traders by name or handle' });
    fireEvent.change(search, { target: { value: '@alice_pump' } });
    expect(screen.getByText('My Pump Trader')).toBeTruthy();
    expect(screen.queryByText('My FOMO Trader')).toBeNull();
    fireEvent.change(search, { target: { value: 'Alice Original' } });
    expect(screen.getByText('My Pump Trader')).toBeTruthy();
    expect(screen.getByText('My FOMO Trader')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('preserves older profile-only entries without falsely reporting an empty Traders section', async () => {
    installFetch({ people: [], wallets: [], coins: [], legacyWallets: [], existingEntries: [{ id: 'old-profile', kind: 'fomo', subject: 'alice', label: 'Alice' }] });
    render(<WatchlistCatalog />);
    fireEvent.click(await screen.findByRole('button', { name: /Traders/ }));
    expect(screen.getByText('1 saved')).toBeTruthy();
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.queryByText(/No Traders saved yet/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Previously saved profiles' })).toBeTruthy();
    expect(screen.queryByText('View profile')).toBeNull();
  });

  it('keeps saved Traders and legacy profiles together, with three Watchlist categories and discovery in Lookup', async () => {
    const fetchMock = installFetch({
      people: [
        {
          id: 'trader-1',
          name: 'Trader Alpha',
          wallets: [
            {
              id: 'trader-wallet-1',
              network: 'solana',
              address: 'J2ySvQPeMx3HWz2vMN1jh4wBqjuNhyNXmvuaVc4tc9sN',
              label: null,
            },
            {
              id: 'trader-wallet-2',
              network: 'robinhood',
              address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
              label: null,
            },
          ],
        },
      ],
      wallets: [
        {
          id: 'standalone-1',
          network: 'robinhood',
          address: '0x1234567890123456789012345678901234567890',
          label: 'Cold wallet',
        },
        {
          id: 'standalone-address-1',
          network: 'solana',
          address: '97qhCV59JDy4aXbuN4HoAqDweTQSWKAoTRwt6NN',
          label: '97qhCV59JDy4aXbuN4HoAqDweTQSWKAoTRwt6NN',
        },
      ],
      coins: [
        {
          id: 'coin-1',
          network: 'solana',
          address: 'So11111111111111111111111111111111111111112',
          alias: 'My SOL',
          metadataName: 'Wrapped SOL',
          metadataSymbol: 'SOL',
          metadataStatus: 'resolved',
        },
      ],
      legacyWallets: [
        { id: 'legacy-wallet-1', subject: 'legacy-wallet-address', kind: 'wallet', label: 'Old wallet' },
      ],
      existingEntries: [
        { id: 'legacy-profile-1', subject: 'old_handle', kind: 'fomo', label: null },
      ],
    });
    const { container } = render(<WatchlistCatalog />);

    expect(await screen.findByRole('heading', { name: 'Coins' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Coins/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('SOL')).toBeTruthy();
    expect(screen.queryByText('My SOL')).toBeNull();
    expect(screen.queryByText('Wrapped SOL')).toBeNull();
    expect(screen.getByText('So11111111111111111111111111111111111111112')).toBeTruthy();
    expect(screen.queryByText('Token metadata resolved')).toBeNull();
    const coinCard = screen.getByText('SOL').closest('article');
    expect(coinCard?.querySelector('.watchlist-coin-chain svg')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Traders/ }));
    expect(screen.getByRole('heading', { name: 'Traders' })).toBeTruthy();
    const traderCard = screen.getByText('Trader Alpha').closest('article');
    expect(traderCard).not.toBeNull();
    expect(within(traderCard!).getByText('Solana')).toBeTruthy();
    expect(within(traderCard!).getByText('Robinhood Chain')).toBeTruthy();
    expect(within(traderCard!).getByText('J2ySvQPeMx3HWz2vMN1jh4wBqjuNhyNXmvuaVc4tc9sN')).toBeTruthy();
    expect(within(traderCard!).getByText('2 linked')).toBeTruthy();
    expect(traderCard?.querySelectorAll('.watchlist-wallet-inline svg, .watchlist-wallet-inline img')).toHaveLength(2);
    expect(screen.queryByText(/identity not verified/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Previously saved profiles' })).toBeTruthy();
    expect(screen.getAllByText('old_handle')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /FOMO/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Trader Profile/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'FOMO profile search' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Find a Trader' }).getAttribute('href')).toBe('/discover?mode=trader');
    expect(within(screen.getByRole('group', { name: 'Watchlist category' })).getAllByRole('button')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: /Wallets/ }));
    expect(screen.getByRole('heading', { name: 'Standalone wallets' })).toBeTruthy();
    expect(screen.getByText('Cold wallet')).toBeTruthy();
    expect(screen.getByText('Old wallet')).toBeTruthy();
    const addressLabel = container.querySelector('b[title="97qhCV59JDy4aXbuN4HoAqDweTQSWKAoTRwt6NN"]');
    expect(addressLabel).not.toBeNull();
    const standaloneAddressCard = addressLabel!.closest('article');
    expect(standaloneAddressCard?.querySelector('.watchlist-wallet-chain-column svg')).not.toBeNull();
    expect(standaloneAddressCard?.querySelector('code')).toBeNull();
    expect(container.querySelectorAll('form')).toHaveLength(0);
    expect(container.querySelector('[aria-label^="New name for"]')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(catalogUrl);
  });

  it('shows useful empty states when nothing has been saved', async () => {
    installFetch({
      people: [],
      wallets: [],
      coins: [],
      legacyWallets: [],
      existingEntries: [],
    });
    render(<WatchlistCatalog />);

    expect(await screen.findByText('No coins saved yet. Add one from Lookup.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Traders/ }));
    expect(screen.getByText('No Traders saved yet. Find a profile in Lookup or create a Trader by name.')).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /Soon/ })).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Find a Trader' }).getAttribute('href')).toBe('/discover?mode=trader');
    expect(screen.queryByText('Coming soon')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Wallets/ }));
    expect(screen.getByText('No standalone wallets saved yet.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Coins|Traders|Wallets/ })).toHaveLength(3);
  });

  it('shows a retry action when the read-only catalog cannot load', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: { message: 'Sign in required.' } }, 401));
    vi.stubGlobal('fetch', fetchMock);
    render(<WatchlistCatalog />);

    expect(await screen.findByText('Sign in required.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('searches coins and Traders by name, and wallets by address with chain filters', async () => {
    installFetch({
      people: [
        { id: 'trader-a', name: 'Alpha Trader', wallets: [] },
        { id: 'trader-b', name: 'Beta Trader', wallets: [] },
      ],
      wallets: [
        { id: 'wallet-sol', network: 'solana', address: 'SolanaAddress111111111111111111111111111', label: 'Sol wallet' },
        { id: 'wallet-rh', network: 'robinhood', address: '0xfeed00000000000000000000000000000000beef', label: 'EVM wallet' },
      ],
      coins: [
        { id: 'coin-sol', network: 'solana', address: 'SolMint11111111111111111111111111111111', alias: 'Copper', metadataName: 'Copper Coin', metadataSymbol: 'COP', metadataStatus: 'resolved' },
        { id: 'coin-rh', network: 'robinhood', address: '0xabcd00000000000000000000000000000000abcd', alias: 'Silver', metadataName: 'Silver Coin', metadataSymbol: 'SLV', metadataStatus: 'resolved' },
      ],
      legacyWallets: [],
      existingEntries: [],
    });
    render(<WatchlistCatalog />);

    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search coins by name' }), {
      target: { value: 'copper' },
    });
    expect(screen.getByText('COP')).toBeTruthy();
    expect(screen.queryByText('Silver')).toBeNull();
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter coins by chain' }));
    fireEvent.click(screen.getByRole('option', { name: 'Robinhood Chain' }));
    expect(screen.getByText('No coins match these filters.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Traders/ }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search saved Traders by name or handle' }), {
      target: { value: 'beta' },
    });
    expect(screen.getByText('Beta Trader')).toBeTruthy();
    expect(screen.queryByText('Alpha Trader')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Wallets/ }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search wallets by address' }), {
      target: { value: 'feed' },
    });
    expect(screen.getByText('EVM wallet')).toBeTruthy();
    expect(screen.queryByText('Sol wallet')).toBeNull();
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter wallets by chain' }));
    fireEvent.click(screen.getByRole('option', { name: 'Solana' }));
    expect(screen.getByText('No wallets match these filters.')).toBeTruthy();
  });

  it('lets owners rename Traders and delete saved items', async () => {
    const catalog = {
      people: [{
        id: 'trader-1',
        name: 'Trader Alpha',
        wallets: [{
          id: 'trader-wallet-1',
          network: 'solana',
          address: 'J2ySvQPeMx3HWz2vMN1jh4wBqjuNhyNXmvuaVc4tc9sN',
          label: null,
        }],
      }],
      wallets: [{
        id: 'standalone-1',
        network: 'robinhood',
        address: '0x1234567890123456789012345678901234567890',
        label: 'Cold wallet',
      }],
      coins: [{
        id: 'coin-1', network: 'solana', address: 'So11111111111111111111111111111111111111112',
        alias: 'My SOL', metadataName: 'Wrapped SOL', metadataSymbol: 'SOL', metadataStatus: 'resolved',
      }],
      legacyWallets: [{ id: 'legacy-wallet-1', subject: 'legacy-wallet-address', kind: 'wallet', label: 'Old wallet' }],
      existingEntries: [{ id: 'legacy-profile-1', subject: 'old_handle', kind: 'fomo', label: null }],
    };
    const changes: Array<{ url: string; method: string; body?: unknown }> = [];
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === catalogUrl) return jsonResponse({ data: catalog });
      if (url === '/backend/api/v1/auth/csrf')
        return jsonResponse({ data: { csrfToken: 'watchlist-csrf' } });
      if (init?.method === 'PATCH' || init?.method === 'DELETE') {
        changes.push({
          url,
          method: init.method,
          ...(init.body === undefined ? {} : { body: JSON.parse(String(init.body)) }),
        });
        return init.method === 'DELETE' ? new Response(null, { status: 204 }) : jsonResponse({ data: {} });
      }
      return jsonResponse({ error: { message: 'Unexpected request' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<WatchlistCatalog />);

    fireEvent.click(await screen.findByRole('button', { name: /Traders/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Change name' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'New name for Trader Alpha' }), {
      target: { value: 'Renamed Trader' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
    await screen.findByText('Trader name updated.');
    expect(changes[0]).toEqual({
      url: '/backend/api/v1/watchlist/people/trader-1',
      method: 'PATCH',
      body: { name: 'Renamed Trader' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete trader' }));
    const traderDelete = screen.getByRole('group', { name: 'Confirm delete trader' });
    expect(within(traderDelete).getByText('Permanently remove this Trader and all its linked wallets from your watchlist?')).toBeTruthy();
    fireEvent.click(within(traderDelete).getByRole('button', { name: 'Confirm delete' }));
    await screen.findByText('Trader and linked wallets removed from your watchlist.');
    expect(changes[1]).toEqual({
      url: '/backend/api/v1/watchlist/people/trader-1',
      method: 'DELETE',
      body: {},
    });

    const traderCard = screen.getByText('Trader Alpha').closest('article')!;
    fireEvent.click(within(traderCard).getAllByRole('button', { name: 'Delete wallet' })[0]!);
    fireEvent.click(within(traderCard).getByRole('button', { name: 'Confirm delete' }));
    await screen.findByText('Wallet removed from your watchlist.');
    expect(changes[2]).toMatchObject({ url: '/backend/api/v1/watchlist/wallets/trader-wallet-1', method: 'DELETE' });

    fireEvent.click(screen.getByRole('button', { name: /Coins/ }));
    const coinCard = screen.getByText('SOL').closest('article')!;
    fireEvent.click(within(coinCard).getByRole('button', { name: 'Delete coin' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Confirm delete coin' })).getByRole('button', { name: 'Confirm delete' }));
    await screen.findByText('Coin removed from your watchlist.');
    expect(changes[3]).toMatchObject({ url: '/backend/api/v1/watchlist/coins/coin-1', method: 'DELETE' });

    fireEvent.click(screen.getByRole('button', { name: /Wallets/ }));
    const standaloneCard = screen.getByText('Cold wallet').closest('article')!;
    fireEvent.click(within(standaloneCard).getByRole('button', { name: 'Delete wallet' }));
    fireEvent.click(within(standaloneCard).getByRole('button', { name: 'Confirm delete' }));
    await screen.findByText('Wallet removed from your watchlist.');
    expect(changes[4]).toMatchObject({ url: '/backend/api/v1/watchlist/wallets/standalone-1', method: 'DELETE' });

    const legacyWalletCard = screen.getByText('Old wallet').closest('article')!;
    fireEvent.click(within(legacyWalletCard).getByRole('button', { name: 'Delete wallet' }));
    fireEvent.click(within(legacyWalletCard).getByRole('button', { name: 'Confirm delete' }));
    await screen.findByText('Wallet removed from your watchlist.');
    expect(changes[5]).toMatchObject({ url: '/backend/api/v1/watchlist/legacy-wallet-1', method: 'DELETE' });

    fireEvent.click(screen.getByRole('button', { name: /Traders/ }));
    const legacyProfileAddress = container.querySelector('[title="old_handle"]');
    expect(legacyProfileAddress).not.toBeNull();
    const legacyProfileCard = legacyProfileAddress!.closest('article')!;
    fireEvent.click(within(legacyProfileCard).getByRole('button', { name: 'Delete profile' }));
    fireEvent.click(within(legacyProfileCard).getByRole('button', { name: 'Confirm delete' }));
    await screen.findByText('Profile removed from your watchlist.');
    expect(changes[6]).toMatchObject({ url: '/backend/api/v1/watchlist/legacy-profile-1', method: 'DELETE' });
  });

  it('creates a Trader using only a required name', async () => {
    const catalog = {
      people: [] as Array<{ id: string; name: string; wallets: unknown[] }>,
      wallets: [],
      coins: [],
      legacyWallets: [],
      existingEntries: [],
    };
    let createdBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === catalogUrl) return jsonResponse({ data: catalog });
      if (url === '/backend/api/v1/auth/csrf')
        return jsonResponse({ data: { csrfToken: 'watchlist-csrf' } });
      if (url === '/backend/api/v1/watchlist/people' && init?.method === 'POST') {
        createdBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        catalog.people.push({ id: 'trader-created', name: String(createdBody.name), wallets: [] });
        return jsonResponse({ data: {} }, 201);
      }
      return jsonResponse({ error: { message: 'Unexpected request' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<WatchlistCatalog />);

    fireEvent.click(await screen.findByRole('button', { name: /Traders/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Trader' }));
    const nameInput = screen.getByRole('textbox', { name: 'New Trader name' }) as HTMLInputElement;
    expect(nameInput.required).toBe(true);
    fireEvent.change(nameInput, { target: { value: 'Solo Trader' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Trader' }));

    expect(await screen.findByText('Trader added.')).toBeTruthy();
    expect(screen.getByText('Solo Trader')).toBeTruthy();
    expect(createdBody).toEqual({ name: 'Solo Trader' });
  });
});
