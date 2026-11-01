import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChainWalletExplorer } from './chain-wallet-explorer.js';

const solanaAddress = 'So11111111111111111111111111111111111111112';
const tokenAddress = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const evmAddress = `0x${'ab'.repeat(20)}`;

function rpc(result: unknown) {
  return Response.json({ jsonrpc: '2.0', id: 1, result });
}

afterEach(() => vi.unstubAllEnvs());

describe('direct public chain wallet explorer', () => {
  it('checks Solana native balance, SPL holdings, and recent signatures with public RPC', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SOLANA_RPC_URL', '');
    vi.stubEnv('HELIUS_API_KEY', '');
    const fetcher = vi.fn(async (_input: URL | RequestInfo, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
      if (body.method === 'getBalance') return rpc({ value: 3_000_000_000 });
      if (body.method === 'getSignaturesForAddress')
        return rpc([{ signature: 'signature-1', blockTime: 1793440000, err: null }]);
      if (body.method === 'getTokenAccountsByOwner') {
        const program = (body.params[1] as { programId: string }).programId;
        return rpc({
          value:
            program === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
              ? [
                  {
                    account: {
                      data: {
                        parsed: {
                          info: {
                            mint: tokenAddress,
                            tokenAmount: { amount: '1250000', decimals: 6 },
                          },
                        },
                      },
                    },
                  },
                ]
              : [],
        });
      }
      throw new Error(`Unexpected method ${body.method}`);
    });

    const result = await new ChainWalletExplorer(fetcher).inspect(
      'solana',
      solanaAddress,
    );

    expect(result).toMatchObject({
      provider: 'solana-public-rpc',
      status: 'available',
      nativeBalance: { symbol: 'SOL', quantity: '3' },
      tokenHoldings: [
        { address: tokenAddress, quantity: '1.25', decimals: 6 },
      ],
      recentActivity: [
        { signature: 'signature-1', successful: true },
      ],
      capabilities: {
        nativeBalance: 'supported',
        tokenHoldings: 'supported',
        recentActivity: 'supported',
        swapClassification: 'unsupported',
      },
    });
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      'https://api.mainnet-beta.solana.com',
    );
  });

  it('uses Robinhood public RPC for native ETH balance and reports unsupported indexed data', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ROBINHOOD_RPC_URL', '');
    const fetcher = vi.fn(async (_input: URL | RequestInfo, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string };
      if (body.method === 'eth_chainId') return rpc('0x1237');
      if (body.method === 'eth_getBalance') return rpc('0xde0b6b3a7640000');
      throw new Error(`Unexpected method ${body.method}`);
    });

    const result = await new ChainWalletExplorer(fetcher).inspect(
      'robinhood',
      evmAddress,
    );

    expect(result).toMatchObject({
      network: 'robinhood',
      provider: 'robinhood-public-rpc',
      status: 'partial',
      nativeBalance: { symbol: 'ETH', quantity: '1' },
      tokenHoldings: [],
      recentActivity: [],
      capabilities: {
        nativeBalance: 'supported',
        tokenHoldings: 'unsupported',
        recentActivity: 'unsupported',
        swapClassification: 'unsupported',
      },
    });
  });

  it('does not silently use rate-limited RPC defaults in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SOLANA_RPC_URL', '');
    vi.stubEnv('HELIUS_API_KEY', '');
    const fetcher = vi.fn() as unknown as typeof fetch;

    const result = await new ChainWalletExplorer(fetcher).inspect(
      'solana',
      solanaAddress,
    );

    expect(result).toMatchObject({
      status: 'unconfigured',
      capabilities: {
        nativeBalance: 'unconfigured',
        tokenHoldings: 'unconfigured',
        recentActivity: 'unconfigured',
      },
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
