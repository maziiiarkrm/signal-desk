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
              nativeBalance: { symbol: 'SOL', quantity: '2.5' },
              tokenHoldings: [
                {
                  address: 'So11111111111111111111111111111111111111112',
                  symbol: null,
                  quantity: '1.25',
                  decimals: 9,
                },
              ],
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

    expect(screen.getByText('Solana wallet')).toBeTruthy();
    expect(screen.getByText('2.5 SOL')).toBeTruthy();
    expect(screen.getByText('1.25')).toBeTruthy();
    expect(screen.getByText('signature-123')).toBeTruthy();
    expect(screen.getByText('Signatures are not parsed swaps.')).toBeTruthy();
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

    expect(screen.getByText('Robinhood Chain wallet')).toBeTruthy();
    expect(screen.getByText('Configure an RPC endpoint.')).toBeTruthy();
    expect(screen.getByText('unconfigured')).toBeTruthy();
  });
});
