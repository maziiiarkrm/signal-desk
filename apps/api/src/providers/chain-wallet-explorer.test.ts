import { afterEach, describe, expect, it, vi } from 'vitest';
import { Keypair } from '@solana/web3.js';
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
    vi.stubEnv('SOLANA_RPC_URL', 'https://solana-rpc.example');
    vi.stubEnv('HELIUS_API_KEY', 'fixture-key');
    const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      if (String(input).startsWith('https://mainnet.helius-rpc.com/'))
        return rpc([
          {
            id: tokenAddress,
            token_info: {
              symbol: 'USDC',
              price_info: { price_per_token: 1, currency: 'USD' },
            },
          },
          {
            id: 'So11111111111111111111111111111111111111112',
            token_info: {
              symbol: 'SOL',
              price_info: { price_per_token: 100, currency: 'USD' },
            },
          },
        ]);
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
      provider: 'configured-solana-rpc',
      status: 'available',
      nativeBalance: { symbol: 'SOL', quantity: '3', usdPrice: 100, usdValue: 300 },
      tokenHoldings: [
        {
          address: tokenAddress,
          symbol: 'USDC',
          quantity: '1.25',
          decimals: 6,
          usdPrice: 1,
          usdValue: 1.25,
          priceSource: 'helius-das',
        },
      ],
      valuation: {
        status: 'available',
        totalUsdValue: 301.25,
        pricedAssetCount: 2,
        unpricedAssetCount: 0,
      },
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
    expect(fetcher.mock.calls.some(([url]) => String(url) === 'https://solana-rpc.example')).toBe(true);
  });

  it('uses Robinhood public RPC for native ETH balance and reports unsupported indexed data', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ROBINHOOD_RPC_URL', '');
    const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      if (String(input) === 'https://api.coinbase.com/v2/prices/ETH-USD/spot')
        return Response.json({ data: { amount: '2500', base: 'ETH', currency: 'USD' } });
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
      nativeBalance: { symbol: 'ETH', quantity: '1', usdPrice: 2500, usdValue: 2500 },
      valuation: {
        status: 'partial',
        totalUsdValue: 2500,
        pricedAssetCount: 1,
        unpricedAssetCount: 0,
        tokenBalancesComplete: false,
      },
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

  it('lists indexed Robinhood tokens with tickers and values official stock tokens', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ROBINHOOD_RPC_URL', 'https://robinhood-alchemy.example');
    const stockAddress = `0x${'cd'.repeat(20)}`;
    const rawBalance = `0x${(3n * 10n ** 18n).toString(16)}`;
    const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://api.coinbase.com/v2/prices/ETH-USD/spot')
        return Response.json({ data: { amount: '2500', base: 'ETH', currency: 'USD' } });
      if (url === 'https://api.robinhood.com/rhj/assets')
        return Response.json({
          assets: [
            {
              tokenSymbol: 'STOCK',
              currentMultiplier: '2',
              deployments: [{ contractAddress: stockAddress, chainId: 4663 }],
            },
          ],
        });
      if (url === 'https://api.robinhood.com/rhj/prices/STOCK')
        return Response.json({
          quotes: [{ tokenSymbol: 'STOCK', bid: '10', ask: '12', currency: 'USD' }],
        });
      const body = JSON.parse(String(init?.body)) as { method: string };
      if (body.method === 'eth_chainId') return rpc('0x1237');
      if (body.method === 'eth_getBalance') return rpc('0xde0b6b3a7640000');
      if (body.method === 'alchemy_getTokenBalances')
        return rpc({ tokenBalances: [{ contractAddress: stockAddress, tokenBalance: rawBalance }] });
      if (body.method === 'alchemy_getTokenMetadata')
        return rpc({ symbol: 'STOCK', decimals: 18 });
      throw new Error(`Unexpected request ${url} (${body.method})`);
    });

    const result = await new ChainWalletExplorer(fetcher).inspect('robinhood', evmAddress);

    expect(result).toMatchObject({
      status: 'partial',
      nativeBalance: { symbol: 'ETH', quantity: '1', usdPrice: 2500, usdValue: 2500 },
      tokenHoldings: [
        {
          address: stockAddress,
          symbol: 'STOCK',
          quantity: '3',
          usdPrice: 22,
          usdValue: 66,
          priceSource: 'robinhood-stock-token-api',
        },
      ],
      valuation: {
        status: 'available',
        totalUsdValue: 2566,
        pricedAssetCount: 2,
        unpricedAssetCount: 0,
        tokenBalancesComplete: true,
      },
      capabilities: { tokenHoldings: 'supported' },
    });
  });

  it('uses the public Solana RPC in production when no paid endpoint is configured', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SOLANA_RPC_URL', '');
    vi.stubEnv('HELIUS_API_KEY', '');
    const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://api.coinbase.com/v2/prices/SOL-USD/spot')
        return Response.json({ data: { amount: '100', base: 'SOL', currency: 'USD' } });
      const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
      expect(url).toBe('https://api.mainnet-beta.solana.com');
      if (body.method === 'getBalance') return rpc({ value: 1_000_000_000 });
      if (body.method === 'getTokenAccountsByOwner') return rpc({ value: [] });
      if (body.method === 'getSignaturesForAddress') return rpc([]);
      throw new Error(`Unexpected method ${body.method}`);
    }) as unknown as typeof fetch;

    const result = await new ChainWalletExplorer(fetcher).inspect(
      'solana',
      solanaAddress,
    );

    expect(result).toMatchObject({ provider: 'solana-public-rpc', status: 'available', nativeBalance: { quantity: '1', symbol: 'SOL' }, capabilities: { nativeBalance: 'supported', tokenHoldings: 'supported', recentActivity: 'supported' } });
    expect(fetcher).toHaveBeenCalled();
  });

  it('uses the public Robinhood Chain RPC in production and reports indexed balances as unsupported', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ROBINHOOD_RPC_URL', '');
    const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://api.coinbase.com/v2/prices/ETH-USD/spot')
        return Response.json({ data: { amount: '2000', base: 'ETH', currency: 'USD' } });
      expect(url).toBe('https://rpc.mainnet.chain.robinhood.com');
      const body = JSON.parse(String(init?.body)) as { method: string };
      if (body.method === 'eth_chainId') return rpc('0x1237');
      if (body.method === 'eth_getBalance') return rpc('0xde0b6b3a7640000');
      if (body.method === 'alchemy_getTokenBalances') throw new Error('unsupported method');
      throw new Error(`Unexpected method ${body.method}`);
    }) as unknown as typeof fetch;

    const result = await new ChainWalletExplorer(fetcher).inspect('robinhood', evmAddress);
    expect(result).toMatchObject({
      provider: 'robinhood-public-rpc', status: 'partial',
      nativeBalance: { quantity: '1', symbol: 'ETH', usdPrice: 2_000 },
      capabilities: { nativeBalance: 'supported', tokenHoldings: 'unsupported', recentActivity: 'unsupported' },
    });
  });

  it('enriches logos through PumpFomo only for the five highest-value returned wallet holdings', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SOLANA_RPC_URL', 'https://rpc.example.test/solana');
    vi.stubEnv('HELIUS_API_KEY', 'helius-test');
    vi.stubEnv('PUMPFOMO_API_KEY', 'pumpfomo-test');
    const mints = Array.from({ length: 7 }, () => Keypair.generate().publicKey.toBase58());
    const logoRequests: string[] = [];
    const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://mainnet.helius-rpc.com/')) {
        const body = JSON.parse(String(init?.body)) as { params: { ids: string[] } };
        return rpc(body.params.ids.map((id) => ({
          id,
          token_info: { symbol: `S${mints.indexOf(id)}`, price_info: { price_per_token: mints.indexOf(id) + 1, currency: 'USD' } },
        })));
      }
      if (url === 'https://api.coinbase.com/v2/prices/SOL-USD/spot')
        return Response.json({ data: { amount: '100', base: 'SOL', currency: 'USD' } });
      if (url.startsWith('https://api.pumpfomo.com/v1/pump/coins/')) {
        const mint = decodeURIComponent(url.split('/').at(-1)!);
        logoRequests.push(mint);
        return Response.json({ data: { mint, name: `Token ${mints.indexOf(mint)}`, symbol: `S${mints.indexOf(mint)}`, image_uri: `https://example.test/${mint}.png` } });
      }
      const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
      if (body.method === 'getBalance') return rpc({ value: 0 });
      if (body.method === 'getSignaturesForAddress') return rpc([]);
      if (body.method === 'getTokenAccountsByOwner') {
        const program = (body.params[1] as { programId: string }).programId;
        const value = program === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
          ? mints.map((mint, index) => ({
              account: {
                data: {
                  parsed: {
                    info: {
                      mint,
                      tokenAmount: { amount: String(index + 1), decimals: 0 },
                    },
                  },
                },
              },
            }))
          : [];
        return rpc({ value });
      }
      throw new Error(`Unexpected request ${url} (${body.method})`);
    });

    const result = await new ChainWalletExplorer(fetcher).inspect('solana', solanaAddress);

    expect(result.tokenHoldings).toHaveLength(7);
    const expectedTopFive = [...result.tokenHoldings].sort((a, b) => (b.usdValue ?? -1) - (a.usdValue ?? -1)).slice(0, 5).map((holding) => holding.address);
    expect(logoRequests).toHaveLength(5);
    expect(logoRequests.sort()).toEqual(expectedTopFive.sort());
    expect(result.tokenHoldings.filter((holding) => holding.imageUrl)).toHaveLength(5);
  });
});
