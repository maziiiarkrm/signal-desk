import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChainMonitoringProviders } from './providers.js';

const wallet = '11111111111111111111111111111111';
const solanaMint = 'So11111111111111111111111111111111111111112';
const robinhoodWallet = `0x${'ab'.repeat(20)}`;
const robinhoodToken = `0x${'cd'.repeat(20)}`;

function response(payload: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function rpcResult(result: unknown) {
  return response({ jsonrpc: '2.0', id: 1, result });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Helius Solana monitoring adapter', () => {
  it('normalizes current holdings and decoded buys while advancing the signature cursor', async () => {
    vi.stubEnv('HELIUS_API_KEY', 'test-helius-key');
    vi.stubEnv('SOLANA_RPC_URL', 'https://rpc.test/solana');
    vi.stubEnv('HELIUS_API_BASE_URL', 'https://parsed.test');
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetcher = vi.fn(
      async (input: URL | RequestInfo, init?: RequestInit) => {
        const url = String(input);
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        calls.push({ url, body });
        if (body.method === 'getTokenAccountsByOwner') {
          const filter = body.params as unknown[];
          const program = (filter[1] as { programId: string }).programId;
          return rpcResult({
            value:
              program === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
                ? [
                    {
                      account: {
                        data: {
                          parsed: {
                            info: {
                              mint: solanaMint,
                              tokenAmount: {
                                amount: '1500000000',
                                decimals: 9,
                              },
                            },
                          },
                        },
                      },
                    },
                  ]
                : [],
          });
        }
        if (url.includes('/v1/parsed-events/transaction-history'))
          return response({
            data: [
              {
                signature: 'solana-signature-1',
                parserStatus: 'OK',
                parsed: {
                  blockTime: 1793364600,
                  transactionStatus: 'OK',
                  summary: {
                    type: 'swap',
                    parsedData: {
                      input_mint: 'USDC111111111111111111111111111111111111111',
                      output_mint: solanaMint,
                    },
                  },
                  tokenTransfers: [
                    {
                      mint: solanaMint,
                      toUserAccount: wallet,
                      rawTokenAmount: {
                        tokenAmount: '1500000000',
                        decimals: 9,
                      },
                    },
                  ],
                },
              },
            ],
            paginationToken: null,
          });
        throw new Error(`Unexpected request ${url}`);
      },
    ) as unknown as typeof fetch;

    const result = await new ChainMonitoringProviders(
      fetcher,
      async () => {},
    ).observeSolanaWallet(
      wallet,
      [{ address: solanaMint, symbol: 'WSOL' }],
      null,
    );

    expect(result).toMatchObject({
      provider: 'helius',
      network: 'solana',
      capabilities: { holdings: 'supported', trades: 'supported' },
      cursor: 'solana-signature-1',
      holdings: [{ tokenAddress: solanaMint, quantity: '1.5' }],
      trades: [{ side: 'buy', tokenAddress: solanaMint, amount: '1.5' }],
    });
    const historyRequest = calls.find((call) =>
      call.url.includes('/v1/parsed-events/transaction-history'),
    );
    expect(historyRequest?.body).toMatchObject({
      address: wallet,
      limit: 100,
      sortOrder: 'asc',
      tokenAccounts: 'balanceChanged',
    });
    expect(historyRequest?.url).toContain('api-key=test-helius-key');
  });

  it('marks incomplete holdings as partial and does not create zeroes for the failed token program', async () => {
    vi.stubEnv('HELIUS_API_KEY', 'test-helius-key');
    vi.stubEnv('SOLANA_RPC_URL', 'https://rpc.test/solana');
    const fetcher = vi.fn(
      async (_input: URL | RequestInfo, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as {
          method: string;
          params: unknown[];
        };
        if (body.method === 'getTokenAccountsByOwner') {
          const program = (body.params[1] as { programId: string }).programId;
          return program.startsWith('Tokenz')
            ? response({
                jsonrpc: '2.0',
                error: { code: -32005, message: 'busy' },
                id: 1,
              })
            : rpcResult({ value: [] });
        }
        throw new Error(
          'The test expects the history read to fail without issuing network traffic.',
        );
      },
    ) as unknown as typeof fetch;

    const provider = new ChainMonitoringProviders(fetcher, async () => {});
    const originalApiKey = process.env.HELIUS_API_KEY;
    const result = await provider.observeSolanaWallet(
      wallet,
      [{ address: solanaMint }],
      null,
    );
    expect(result.capabilities.holdings).toBe('partial');
    expect(result.holdings).toEqual([]);
    expect(result.capabilities.trades).toBe('provider_error');
    expect(process.env.HELIUS_API_KEY).toBe(originalApiKey);
  });

  it('reads holdings from public Solana RPC without Helius and leaves trades unavailable', async () => {
    vi.stubEnv('HELIUS_API_KEY', '');
    vi.stubEnv('SOLANA_RPC_URL', '');
    const fetcher = vi.fn(async (input: URL | RequestInfo) => {
      expect(String(input)).toBe('https://api.mainnet-beta.solana.com');
      return rpcResult({ value: [] });
    }) as unknown as typeof fetch;
    const result = await new ChainMonitoringProviders(
      fetcher,
    ).observeSolanaWallet(wallet, [{ address: solanaMint }], null);
    expect(result.capabilities).toEqual({
      holdings: 'supported',
      trades: 'unconfigured',
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.errorCode).toBe('HELIUS_UNCONFIGURED');
  });
});

describe('Robinhood Chain monitoring adapter', () => {
  it('reads selected token balances from public RPC without Bitquery', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ROBINHOOD_RPC_URL', '');
    vi.stubEnv('BITQUERY_API_TOKEN', '');
    const fetcher = vi.fn(
      async (input: URL | RequestInfo, init?: RequestInit) => {
        expect(String(input)).toBe('https://rpc.mainnet.chain.robinhood.com');
        const body = JSON.parse(String(init?.body)) as {
          method: string;
          params: Array<{ data?: string }>;
        };
        if (body.method === 'eth_chainId') return rpcResult('0x1237');
        if (body.method === 'eth_call')
          return rpcResult(body.params[0]?.data === '0x313ce567' ? '0x6' : '0xf4240');
        throw new Error(`Unexpected method ${body.method}`);
      },
    ) as unknown as typeof fetch;
    const result = await new ChainMonitoringProviders(
      fetcher,
      async () => {},
    ).observeRobinhoodWallet(
      robinhoodWallet,
      [{ address: robinhoodToken, symbol: 'RHT' }],
      null,
    );

    expect(result.capabilities).toEqual({
      holdings: 'supported',
      trades: 'unconfigured',
    });
    expect(result.holdings).toEqual([
      expect.objectContaining({ tokenAddress: robinhoodToken, quantity: '1' }),
    ]);
    expect(result.errorCode).toBe('BITQUERY_UNCONFIGURED');
  });

  it('verifies chain ID, reads selected ERC-20 balances and normalizes DEX buys', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ROBINHOOD_RPC_URL', 'https://rpc.test/robinhood');
    vi.stubEnv('BITQUERY_API_TOKEN', 'test-bitquery-token');
    const fetcher = vi.fn(
      async (input: URL | RequestInfo, init?: RequestInit) => {
        const url = String(input);
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (url.includes('graphql'))
          return response({
            data: {
              Trading: {
                Trades: [
                  {
                    Block: { Time: '2026-10-30T12:00:00.000Z' },
                    Trader: { Address: robinhoodWallet },
                    Amounts: { Base: '2.5', Quote: '10' },
                    AmountsInUsd: { Base: '2.5' },
                    Pair: {
                      Token: { Address: robinhoodToken, Symbol: 'RHT' },
                      QuoteToken: {
                        Address: `0x${'ef'.repeat(20)}`,
                        Symbol: 'USDG',
                      },
                    },
                    Side: 'Buy',
                    TransactionHeader: { Hash: `0x${'11'.repeat(32)}` },
                  },
                ],
              },
            },
          });
        if (body.method === 'eth_chainId') return rpcResult('0x1237');
        if (body.method === 'eth_call') {
          const call = (body.params as Array<{ data: string }>)[0]!;
          return rpcResult(call.data === '0x313ce567' ? '0x6' : '0xf4240');
        }
        throw new Error(`Unexpected request ${url}`);
      },
    ) as unknown as typeof fetch;

    const result = await new ChainMonitoringProviders(
      fetcher,
      async () => {},
    ).observeRobinhoodWallet(
      robinhoodWallet,
      [{ address: robinhoodToken, symbol: 'RHT' }],
      null,
    );

    expect(result).toMatchObject({
      provider: 'bitquery',
      network: 'robinhood',
      capabilities: { holdings: 'supported', trades: 'supported' },
      holdings: [{ tokenAddress: robinhoodToken, quantity: '1' }],
      trades: [{ tokenAddress: robinhoodToken, side: 'buy', amount: '2.5' }],
    });
  });

  it('refuses balance calls against an endpoint for the wrong EVM chain', async () => {
    vi.stubEnv('ROBINHOOD_RPC_URL', 'https://rpc.test/wrong-chain');
    vi.stubEnv('BITQUERY_API_TOKEN', 'test-bitquery-token');
    const fetcher = vi.fn(
      async (input: URL | RequestInfo, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (String(input).includes('graphql'))
          return response({ data: { Trading: { Trades: [] } } });
        if (body.method === 'eth_chainId') return rpcResult('0x1');
        throw new Error('eth_call must not be made for a wrong chain');
      },
    ) as unknown as typeof fetch;
    const result = await new ChainMonitoringProviders(
      fetcher,
      async () => {},
    ).observeRobinhoodWallet(
      robinhoodWallet,
      [{ address: robinhoodToken }],
      null,
    );
    expect(result.capabilities.holdings).toBe('provider_error');
    expect(result.errorCode).toBe('ROBINHOOD_CHAIN_ID_MISMATCH');
    expect(result.capabilities.trades).toBe('supported');
  });

  it('retries a rate-limited Robinhood RPC call using Retry-After', async () => {
    vi.stubEnv('ROBINHOOD_RPC_URL', 'https://rpc.test/robinhood');
    vi.stubEnv('BITQUERY_API_TOKEN', 'test-bitquery-token');
    let chainIdCalls = 0;
    const wait = vi.fn(async () => {});
    const fetcher = vi.fn(
      async (input: URL | RequestInfo, init?: RequestInit) => {
        if (String(input).includes('graphql'))
          return response({ data: { Trading: { Trades: [] } } });
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.method === 'eth_chainId') {
          chainIdCalls += 1;
          return chainIdCalls === 1
            ? response(null, 429, { 'retry-after': '0' })
            : rpcResult('0x1237');
        }
        const call = (body.params as Array<{ data: string }>)[0]!;
        return rpcResult(call.data === '0x313ce567' ? '0x6' : '0xf4240');
      },
    ) as unknown as typeof fetch;

    const result = await new ChainMonitoringProviders(
      fetcher,
      wait,
    ).observeRobinhoodWallet(
      robinhoodWallet,
      [{ address: robinhoodToken }],
      null,
    );

    expect(chainIdCalls).toBe(2);
    expect(wait).toHaveBeenCalledWith(0);
    expect(result.capabilities.holdings).toBe('supported');
  });
});
