// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResearchWorkspace } from './research-workspace.js';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
}));
vi.mock('./provider-status.js', () => ({ ProviderStatus: () => null }));

describe('unified research lookup', () => {
  afterEach(() => {
    cleanup();
    router.push.mockReset();
    vi.unstubAllGlobals();
  });

  it('defaults Lookup to Coin', () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ providers: {} }),
    })));
    render(<ResearchWorkspace section="discover" />);

    expect(
      screen.getByRole('button', { name: 'Coin' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByRole('textbox', { name: 'Smart contract address' })).toBeTruthy();
  });

  it('shows wallet mode from the legacy wallets redirect and clears state when switching modes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ providers: {} }),
    })));
    render(<ResearchWorkspace section="discover" initialLookupMode="wallet" />);

    expect(screen.getByRole('button', { name: 'Wallet address' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^Solana/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Robinhood Chain/ })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Paste Solana wallet address' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Save wallet to watchlist' })).toBeNull();

    fireEvent.change(screen.getByRole('textbox', { name: 'Paste Solana wallet address' }), {
      target: { value: 'not-a-wallet' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(screen.getByRole('alert').textContent).toContain('valid Solana');

    fireEvent.click(screen.getByRole('button', { name: 'Trader profile' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: /^FOMO/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Pump.fun/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Robinhood Chain' })).toBeNull();
  });

  it('validates and routes Robinhood Chain addresses to the existing wallet detail route', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ providers: {} }),
    })));
    render(<ResearchWorkspace section="discover" initialLookupMode="wallet" />);
    fireEvent.click(screen.getByRole('button', { name: /^Robinhood Chain/ }));
    const input = screen.getByRole('textbox', { name: 'Paste Robinhood Chain wallet address' });
    fireEvent.change(input, { target: { value: '0x1234567890123456789012345678901234567890' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));

    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(
        '/wallets/0x1234567890123456789012345678901234567890?chain=evm',
      ),
    );
  });

  it('looks up a contract by selected chain and saves the same coin network', async () => {
    const address = '0x1234567890123456789012345678901234567890';
    let savedCoin: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/backend/api/v1/coins/lookup/robinhood/' + address)
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              network: 'robinhood',
              address,
              metadataName: 'Example Token',
              metadataSymbol: 'EXM',
              metadataSource: 'robinhood-erc20-rpc',
              metadataStatus: 'resolved',
              metadataFetchedAt: '2026-11-01T12:00:00.000Z',
            },
          }),
        };
      if (url === '/backend/api/v1/auth/csrf')
        return { ok: true, status: 200, json: async () => ({ data: { csrfToken: 'lookup-csrf' } }) };
      if (url === '/backend/api/v1/watchlist/coins' && init?.method === 'POST') {
        savedCoin = JSON.parse(String(init.body)) as Record<string, unknown>;
        return { ok: true, status: 201, json: async () => ({ data: {} }) };
      }
      return { ok: false, status: 404, json: async () => ({ error: { message: 'Not found' } }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ResearchWorkspace section="discover" />);

    fireEvent.click(screen.getByRole('button', { name: 'Coin' }));
    fireEvent.click(screen.getByRole('button', { name: /^Robinhood Chain/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Smart contract address' }), {
      target: { value: address },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Look up coin' }));

    expect(await screen.findByText('Example Token')).toBeTruthy();
    expect(screen.getByText('EXM')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add coin to watchlist' }));
    expect(await screen.findByRole('button', { name: 'Added to watchlist' })).toBeTruthy();
    expect(savedCoin).toEqual({ network: 'robinhood', address });
  });

  it('directly queries the selected Solana chain explorer instead of FOMO', async () => {
    const address = 'J2ySvQPeMx3HWz2vMN1jh4wBqjuNhyNXmvuaVc4tc9sN';
    const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
      if (String(input) === `/backend/api/v1/wallet-explorer/solana/${address}`)
        return {
          ok: true,
          json: async () => ({
            data: {
              network: 'solana',
              address,
              provider: 'solana-public-rpc',
              status: 'available',
              observedAt: '2026-10-31T12:00:00.000Z',
              nativeBalance: {
                symbol: 'SOL',
                quantity: '3',
                usdPrice: 100,
                usdValue: 300,
                priceSource: 'coinbase-spot',
                priceObservedAt: '2026-10-31T12:00:00.000Z',
              },
              tokenHoldings: [],
              valuation: {
                status: 'available',
                totalUsdValue: 300,
                pricedAssetCount: 1,
                unpricedAssetCount: 0,
                tokenBalancesComplete: true,
                checkedAt: '2026-10-31T12:00:00.000Z',
              },
              recentActivity: [],
              capabilities: {
                nativeBalance: 'supported',
                tokenHoldings: 'supported',
                recentActivity: 'supported',
                swapClassification: 'unsupported',
              },
              errorCode: null,
              message: 'Public RPC fixture result.',
            },
          }),
        };
      return { ok: true, json: async () => ({ providers: {} }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <ResearchWorkspace section="wallet" identifier={address} walletChain="svm" />,
    );

    expect(await screen.findByText('3 SOL')).toBeTruthy();
    expect(screen.getByText('Solana', { selector: '.wallet-save-chain' }).tagName).toBe('SPAN');
    const lookupCard = document.querySelector('.discover-search-card');
    const saveCard = document.querySelector('.wallet-save-card');
    const walletDetails = document.querySelector('.wallet-explorer-results');
    const walletAddressForm = lookupCard?.querySelector('.discover-search-form');
    expect(lookupCard?.contains(saveCard)).toBe(true);
    expect(walletAddressForm?.nextElementSibling).toBe(saveCard);
    expect(lookupCard?.nextElementSibling).toBe(walletDetails);
    expect(screen.queryByRole('button', { name: /EVM · Robinhood Chain/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Trader profile' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Wallet address' }).getAttribute('aria-pressed')).toBe('true');
    expect(fetchMock).toHaveBeenCalledWith(
      `/backend/api/v1/wallet-explorer/solana/${address}`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Trader profile' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/discover?mode=trader'));
  });

  it('offers the same Trader search interface for FOMO and Pump.fun', () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ providers: {} }),
    })));
    render(<ResearchWorkspace section="discover" initialLookupMode="trader" />);

    expect(screen.getByRole('button', { name: 'Trader profile' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(screen.getByRole('button', { name: 'Trader profile' })).queryByText(/coming soon/i)).toBeNull();
    expect(screen.getByRole('button', { name: /^FOMO/ }).hasAttribute('disabled')).toBe(false);
    expect(within(screen.getByRole('button', { name: /^FOMO/ })).queryByText(/coming soon/i)).toBeNull();
    expect(screen.getByRole('button', { name: /^Pump.fun/ }).hasAttribute('disabled')).toBe(false);
    expect(screen.queryByText('Coming soon')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Search FOMO trader handle' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: 'Search' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('region', { name: 'FOMO profile search' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Pump.fun/ }));
    expect(screen.getByRole('button', { name: /^Pump.fun/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('region', { name: 'Pump.fun profile search' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Search FOMO trader handle' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Search Pump.fun trader handle' })).toBeTruthy();
    expect(screen.queryByText('Monitor Pump.fun wallets and tokens')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^FOMO/ }));
    expect(screen.getByRole('region', { name: 'FOMO profile search' })).toBeTruthy();
  });

  it('explains that saving a wallet requires signing in rather than reporting a database failure', async () => {
    const address = 'J2ySvQPeMx3HWz2vMN1jh4wBqjuNhyNXmvuaVc4tc9sN';
    let savedBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/wallet-explorer/'))
        return {
          ok: true,
          json: async () => ({
            data: {
              network: 'solana',
              address,
              provider: 'solana-public-rpc',
              status: 'available',
              observedAt: '2026-10-31T12:00:00.000Z',
              nativeBalance: {
                symbol: 'SOL',
                quantity: '3',
                usdPrice: 100,
                usdValue: 300,
                priceSource: 'coinbase-spot',
                priceObservedAt: '2026-10-31T12:00:00.000Z',
              },
              tokenHoldings: [],
              valuation: {
                status: 'available',
                totalUsdValue: 300,
                pricedAssetCount: 1,
                unpricedAssetCount: 0,
                tokenBalancesComplete: true,
                checkedAt: '2026-10-31T12:00:00.000Z',
              },
              recentActivity: [],
              capabilities: {
                nativeBalance: 'supported',
                tokenHoldings: 'supported',
                recentActivity: 'supported',
                swapClassification: 'unsupported',
              },
              errorCode: null,
              message: 'Public RPC fixture result.',
            },
          }),
        };
      if (String(input) === '/backend/api/v1/auth/csrf')
        return { ok: true, status: 200, json: async () => ({ data: { csrfToken: 'test-csrf' } }) };
      if (String(input) === '/backend/api/v1/watchlist/wallets') {
        savedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: { message: 'Sign in before changing private workspace data.' } }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ data: {} }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ResearchWorkspace section="wallet" identifier={address} walletChain="svm" />);

    fireEvent.click(await screen.findByRole('button', { name: /Standalone wallet/ }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Sign in before changing private workspace data.',
    );
    expect(savedBody).toEqual({ network: 'solana', address, label: address });
    expect(screen.queryByText(/Check database setup/)).toBeNull();
  });

  it('shows a useful database migration hint when the API fails before CSRF validation', async () => {
    const address = 'J2ySvQPeMx3HWz2vMN1jh4wBqjuNhyNXmvuaVc4tc9sN';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/wallet-explorer/'))
        return {
          ok: true,
          json: async () => ({
            data: {
              network: 'solana',
              address,
              provider: 'solana-public-rpc',
              status: 'available',
              observedAt: '2026-10-31T12:00:00.000Z',
              nativeBalance: {
                symbol: 'SOL',
                quantity: '3',
                usdPrice: 100,
                usdValue: 300,
                priceSource: 'coinbase-spot',
                priceObservedAt: '2026-10-31T12:00:00.000Z',
              },
              tokenHoldings: [],
              valuation: {
                status: 'available',
                totalUsdValue: 300,
                pricedAssetCount: 1,
                unpricedAssetCount: 0,
                tokenBalancesComplete: true,
                checkedAt: '2026-10-31T12:00:00.000Z',
              },
              recentActivity: [],
              capabilities: {
                nativeBalance: 'supported',
                tokenHoldings: 'supported',
                recentActivity: 'supported',
                swapClassification: 'unsupported',
              },
              errorCode: null,
              message: 'Public RPC fixture result.',
            },
          }),
        };
      return {
        ok: false,
        status: 500,
        json: async () => ({ error: { code: 'INTERNAL_ERROR', requestId: 'req-db' } }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ResearchWorkspace section="wallet" identifier={address} walletChain="svm" />);

    fireEvent.click(await screen.findByRole('button', { name: /Standalone wallet/ }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Check the database connection and migrations (request req-db)',
    );
  });

  it('loads saved traders and adds the looked-up wallet to the selected trader', async () => {
    const address = 'J2ySvQPeMx3HWz2vMN1jh4wBqjuNhyNXmvuaVc4tc9sN';
    let savedBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/wallet-explorer/'))
        return {
          ok: true,
          json: async () => ({ data: {
            network: 'solana', address, provider: 'solana-public-rpc', status: 'available',
            observedAt: '2026-10-31T12:00:00.000Z', nativeBalance: null, tokenHoldings: [],
            valuation: null, recentActivity: [], capabilities: {}, errorCode: null,
            message: 'Public RPC fixture result.',
          } }),
        };
      if (url === '/backend/api/v1/watchlist/catalog')
        return { ok: true, json: async () => ({ data: { people: [
          { id: 'trader-1', name: 'My Trader', wallets: [] },
          { id: 'trader-2', name: 'Another Trader', wallets: [{ id: 'wallet-2' }] },
        ] } }) };
      if (url === '/backend/api/v1/auth/csrf')
        return { ok: true, json: async () => ({ data: { csrfToken: 'test-csrf' } }) };
      if (url === '/backend/api/v1/watchlist/people' && init?.method === 'POST') {
        savedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return { ok: true, status: 201, json: async () => ({ data: {} }) };
      }
      return { ok: true, json: async () => ({ providers: {} }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ResearchWorkspace section="wallet" identifier={address} walletChain="svm" />);

    expect(screen.queryByRole('textbox', { name: /trader name/i })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /Add to a Trader/ }));
    const traderSearch = await screen.findByRole('searchbox', { name: 'Search saved Traders' });
    fireEvent.change(traderSearch, { target: { value: 'my trader' } });
    expect(await screen.findByRole('button', { name: /My Trader/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Another Trader/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /My Trader/ }));

    expect(await screen.findByRole('status')).toBeTruthy();
    expect(savedBody).toEqual({
      name: 'My Trader',
      wallet: { network: 'solana', address },
    });
  });

  it('creates a new trader inline and adds the wallet with the entered name', async () => {
    const address = 'J2ySvQPeMx3HWz2vMN1jh4wBqjuNhyNXmvuaVc4tc9sN';
    let savedBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/wallet-explorer/'))
        return { ok: true, json: async () => ({ data: {
          network: 'solana', address, provider: 'solana-public-rpc', status: 'available',
          observedAt: '2026-10-31T12:00:00.000Z', nativeBalance: null, tokenHoldings: [],
          valuation: null, recentActivity: [], capabilities: {}, errorCode: null,
          message: 'Public RPC fixture result.',
        } }) };
      if (url === '/backend/api/v1/watchlist/catalog')
        return { ok: true, json: async () => ({ data: { people: [] } }) };
      if (url === '/backend/api/v1/auth/csrf')
        return { ok: true, json: async () => ({ data: { csrfToken: 'test-csrf' } }) };
      if (url === '/backend/api/v1/watchlist/people' && init?.method === 'POST') {
        savedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return { ok: true, status: 201, json: async () => ({ data: {} }) };
      }
      return { ok: true, json: async () => ({ providers: {} }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ResearchWorkspace section="wallet" identifier={address} walletChain="svm" />);

    fireEvent.click(await screen.findByRole('button', { name: /Add to a Trader/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create a new Trader' }));
    const traderNameInput = screen.getByRole('textbox', { name: 'Trader name' }) as HTMLInputElement;
    expect(traderNameInput.required).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Create Trader & Add Wallet/ }));
    expect(savedBody).toBeNull();
    fireEvent.change(traderNameInput, {
      target: { value: 'Fresh Trader' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Trader & Add Wallet/ }));

    expect(await screen.findByText('Trader created and wallet added.')).toBeTruthy();
    expect(savedBody).toEqual({
      name: 'Fresh Trader',
      wallet: { network: 'solana', address },
    });
  });
});
