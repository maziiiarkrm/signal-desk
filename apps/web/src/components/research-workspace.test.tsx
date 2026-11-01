// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
              nativeBalance: { symbol: 'SOL', quantity: '3' },
              tokenHoldings: [],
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
    expect(fetchMock).toHaveBeenCalledWith(
      `/backend/api/v1/wallet-explorer/solana/${address}`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('retains FOMO/Pump.fun trader search behavior', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return { ok: true, json: async () => ({ data: [{ handle: 'sample' }] }) };
      }
      return { ok: true, json: async () => ({ providers: {} }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ResearchWorkspace section="discover" />);

    fireEvent.click(screen.getByRole('button', { name: /^Pump.fun/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search Pump.fun trader handle' }), {
      target: { value: '@sample' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      '/backend/api/v1/traders/search',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ query: 'sample', platform: 'pumpfun' }),
      }),
    ));
    expect(await screen.findByText('1 provider record')).toBeTruthy();
  });
});
