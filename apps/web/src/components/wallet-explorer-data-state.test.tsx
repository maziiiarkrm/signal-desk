// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WalletExplorerDataState } from './wallet-explorer-data-state.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WalletExplorerDataState', () => {
  it('shows only the five highest-value holdings and five newest transactions with returned-result counts', () => {
    const holdings = Array.from({ length: 7 }, (_, index) => ({
      address: `Token${index}111111111111111111111111111111111111`, symbol: `T${index}`,
      quantity: String(index + 1), decimals: 0, usdPrice: 1, usdValue: (index + 1) * 10,
      priceSource: null, priceObservedAt: null,
    }));
    const activity = Array.from({ length: 8 }, (_, index) => ({ signature: `signature-${index}`, observedAt: null, successful: true }));
    const { container } = render(<WalletExplorerDataState state={{ status: 'ready', payload: { data: {
      network: 'solana', address: '11111111111111111111111111111111', provider: 'solana-public-rpc', status: 'available', observedAt: new Date().toISOString(),
      nativeBalance: null, tokenHoldings: holdings, valuation: { status: 'partial', totalUsdValue: 280, pricedAssetCount: 8, unpricedAssetCount: 0, tokenBalancesComplete: true, checkedAt: new Date().toISOString() },
      recentActivity: activity, capabilities: { nativeBalance: 'supported', tokenHoldings: 'supported', recentActivity: 'supported', swapClassification: 'unsupported' }, errorCode: null, message: 'Public chain data.',
    } } }} />);
    const visibleHoldingLabels = [...container.querySelectorAll('.wallet-holding-identity b')].map((element) => element.textContent);
    expect(visibleHoldingLabels).toEqual(['T6', 'T5', 'T4', 'T3', 'T2']);
    const visibleSignatures = [...container.querySelectorAll('.wallet-explorer-section:last-of-type li code')].map((element) => element.textContent);
    expect(visibleSignatures).toEqual(['signature-0', 'signature-1', 'signature-2', 'signature-3', 'signature-4']);
    expect(screen.getByText(/5 highest-value holdings of 7 returned · 2 more not shown/)).toBeTruthy();
    expect(screen.getByText(/5 newest of 8 transactions returned · 3 more not shown/)).toBeTruthy();
  });

  it('renders Solana balances, token accounts, signatures, and partial swap coverage', () => {
    render(
      <WalletExplorerDataState
        state={{
          status: 'ready',
          payload: {
            data: {
              network: 'solana',
              address: '11111111111111111111111111111111',
              provider: 'solana-public-rpc',
              status: 'partial',
              observedAt: '2026-10-31T12:00:00.000Z',
              nativeBalance: {
                symbol: 'SOL',
                quantity: '2.5',
                usdPrice: 100,
                usdValue: 250,
                priceSource: 'coinbase-spot',
                priceObservedAt: '2026-10-31T12:00:00.000Z',
              },
              tokenHoldings: [
                {
                  address: 'So11111111111111111111111111111111111111112',
                  symbol: 'USDC',
                  quantity: '1.25',
                  decimals: 9,
                  usdPrice: 1,
                  usdValue: 1.25,
                  priceSource: 'helius-das',
                  priceObservedAt: '2026-10-31T12:00:00.000Z',
                },
              ],
              valuation: {
                status: 'available',
                totalUsdValue: 251.25,
                pricedAssetCount: 2,
                unpricedAssetCount: 0,
                tokenBalancesComplete: true,
                checkedAt: '2026-10-31T12:00:00.000Z',
              },
              recentActivity: [
                {
                  signature: 'signature-123',
                  observedAt: '2026-10-31T11:59:00.000Z',
                  successful: true,
                },
              ],
              capabilities: {
                nativeBalance: 'supported',
                tokenHoldings: 'supported',
                recentActivity: 'supported',
                swapClassification: 'unsupported',
              },
              errorCode: null,
              message: 'Signatures are not parsed swaps.',
            },
          },
        }}
      />,
    );

    expect(screen.queryByText('Solana wallet')).toBeNull();
    expect(screen.queryByText('11111111111111111111111111111111')).toBeNull();
    expect(screen.queryByText(/Source: solana-public-rpc/)).toBeNull();
    expect(screen.getByText('2.5 SOL')).toBeTruthy();
    expect(screen.getByText('USDC')).toBeTruthy();
    expect(screen.getByText('1.25 USDC')).toBeTruthy();
    expect(screen.getByText('$251.25')).toBeTruthy();
    expect(screen.getByText('signature-123')).toBeTruthy();
    expect(screen.getByText(/Signatures are not parsed swaps/)).toBeTruthy();
  });

  it('shows an explicit unconfigured state rather than inventing empty activity', () => {
    render(
      <WalletExplorerDataState
        state={{
          status: 'ready',
          payload: {
            data: {
              network: 'robinhood',
              address: `0x${'ab'.repeat(20)}`,
              provider: 'robinhood-rpc',
              status: 'unconfigured',
              observedAt: '2026-10-31T12:00:00.000Z',
              nativeBalance: null,
              tokenHoldings: [],
              valuation: {
                status: 'unavailable',
                totalUsdValue: null,
                pricedAssetCount: 0,
                unpricedAssetCount: 0,
                tokenBalancesComplete: false,
                checkedAt: '2026-10-31T12:00:00.000Z',
              },
              recentActivity: [],
              capabilities: {
                nativeBalance: 'unconfigured',
                tokenHoldings: 'unconfigured',
                recentActivity: 'unconfigured',
                swapClassification: 'unsupported',
              },
              errorCode: null,
              message: 'Configure an RPC endpoint.',
            },
          },
        }}
      />,
    );

    expect(screen.queryByText('Robinhood Chain wallet')).toBeNull();
    expect(screen.getByText(/Configure an RPC endpoint/)).toBeTruthy();
    expect(screen.getByText(/Native balance/).textContent).toContain('unconfigured');
  });
});
