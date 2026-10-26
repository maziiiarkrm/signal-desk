import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PumpFunDataProvider,
  getPumpfunTokenTrades,
  getPumpfunWalletTrades,
} from './bitquery.js';

// ── Fixtures ────────────────────────────────────────────────────────────────

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const PEPE_MINT = 'PEPEMintAddressOnSolana11111111111111111111';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qXzybapC8G4wEGGkZwyTDt1v';

const WALLET_TRADE_BUY_ROW = {
  Block: { Time: '2024-06-01T10:00:00Z' },
  Trade: {
    Buy: {
      Amount: 500_000,
      Account: {
        Address: 'account-addr',
        Owner: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
      },
      Currency: { MintAddress: PEPE_MINT, Symbol: 'PEPE' },
      Price: 0.0000015,
    },
    Sell: {
      Amount: 0.75,
      Account: {
        Address: 'sol-account',
        Owner: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
      },
      Currency: { MintAddress: SOL_MINT, Symbol: 'SOL' },
      PriceInUSD: 180,
      Price: 180,
    },
    Dex: { ProtocolName: 'pump' },
  },
  Transaction: {
    Signature: 'tx-buy-abc123',
    Signer: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
  },
};

const WALLET_TRADE_SELL_ROW = {
  Block: { Time: '2024-06-02T14:00:00Z' },
  Trade: {
    Buy: {
      Amount: 0.95,
      Account: {
        Address: 'sol-account',
        Owner: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
      },
      Currency: { MintAddress: SOL_MINT, Symbol: 'SOL' },
      Price: 190,
    },
    Sell: {
      Amount: 300_000,
      Account: {
        Address: 'account-addr',
        Owner: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
      },
      Currency: { MintAddress: PEPE_MINT, Symbol: 'PEPE' },
      PriceInUSD: 0.000003,
      Price: 0.000003,
    },
    Dex: { ProtocolName: 'pump' },
  },
  Transaction: {
    Signature: 'tx-sell-def456',
    Signer: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
  },
};

const TOKEN_TRADE_ROW = {
  Block: { Time: '2024-06-01T09:00:00Z' },
  Trade: {
    Account: { Address: 'account-addr', Owner: 'some-wallet' },
    Side: { Type: 'buy', AmountInUSD: 120, Amount: 0.67 },
    Price: 0.0000015,
    Amount: 400_000,
    Currency: { MintAddress: PEPE_MINT, Symbol: 'PEPE' },
    Dex: { ProtocolName: 'pump' },
  },
  Transaction: { Signature: 'tx-token-ghi789', Signer: 'some-wallet' },
};

function makeGraphqlResponse(data: unknown) {
  return vi.fn(async () => Response.json({ data }));
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('Bitquery Pump.fun adapter', () => {
  const oldToken = process.env.BITQUERY_API_TOKEN;
  afterEach(() => {
    if (oldToken === undefined) delete process.env.BITQUERY_API_TOKEN;
    else process.env.BITQUERY_API_TOKEN = oldToken;
    vi.unstubAllGlobals();
  });

  it('sends an authenticated GraphQL read and returns provider rows', async () => {
    process.env.BITQUERY_API_TOKEN = 'test-token';
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        expect(new Headers(init?.headers).get('authorization')).toBe(
          'Bearer test-token',
        );
        const body = JSON.parse(String(init?.body)) as {
          variables: { token: string; count: number };
        };
        expect(body.variables).toEqual({ token: 'mint-address', count: 10 });
        return Response.json({
          data: {
            Solana: {
              DEXTradeByTokens: [
                { Transaction: { Signature: 'provider-signature' } },
              ],
            },
          },
        });
      },
    );
    vi.stubGlobal('fetch', fetchMock);
    const trades = await getPumpfunTokenTrades('mint-address', 10);
    expect(trades).toEqual([
      { Transaction: { Signature: 'provider-signature' } },
    ]);
  });

  it('fails closed when BITQUERY_API_TOKEN is missing', async () => {
    delete process.env.BITQUERY_API_TOKEN;
    await expect(getPumpfunTokenTrades('any-mint', 5)).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it('throws on GraphQL errors in response', async () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: { Solana: { DEXTradeByTokens: [] } },
          errors: [{ message: 'query limit exceeded' }],
        }),
      ),
    );
    await expect(getPumpfunTokenTrades('mint', 5)).rejects.toMatchObject({
      name: 'ProviderError',
    });
  });

  it('getPumpfunWalletTrades returns raw rows', async () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    vi.stubGlobal(
      'fetch',
      makeGraphqlResponse({
        Solana: { DEXTrades: [WALLET_TRADE_BUY_ROW, WALLET_TRADE_SELL_ROW] },
      }),
    );
    const rows = await getPumpfunWalletTrades('some-wallet', 50);
    expect(rows).toHaveLength(2);
  });
});

describe('PumpFunDataProvider (normalized)', () => {
  const oldToken = process.env.BITQUERY_API_TOKEN;
  const oldAccess = process.env.API_ACCESS_TOKEN;
  afterEach(() => {
    if (oldToken === undefined) delete process.env.BITQUERY_API_TOKEN;
    else process.env.BITQUERY_API_TOKEN = oldToken;
    if (oldAccess === undefined) delete process.env.API_ACCESS_TOKEN;
    else process.env.API_ACCESS_TOKEN = oldAccess;
    vi.unstubAllGlobals();
  });

  it('getStatus reports unconfigured when token is absent', () => {
    delete process.env.BITQUERY_API_TOKEN;
    const status = PumpFunDataProvider.getStatus();
    expect(status.status).toBe('unconfigured');
    expect(status.capabilities.getHistoricalTrades.state).toBe('supported');
    expect(status.capabilities.searchProfile.state).toBe('unsupported');
    expect(status.capabilities.realTimeStream.state).toBe('unsupported');
  });

  it('getStatus reports configured from provider credentials', () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    expect(PumpFunDataProvider.getStatus().status).toBe('configured');
  });

  it('keeps unauthorized provider response details out of errors', async () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('private query details', { status: 401 })),
    );
    await expect(
      PumpFunDataProvider.getHistoricalTrades({ wallet: 'wallet' }),
    ).rejects.toMatchObject({
      statusCode: 401,
      message: 'Bitquery returned HTTP 401.',
    });
  });

  it('retries rate limits and honors Retry-After', async () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        return calls === 1
          ? new Response(null, { status: 429, headers: { 'retry-after': '0' } })
          : Response.json({ data: { Solana: { DEXTrades: [] } } });
      }),
    );
    await expect(
      PumpFunDataProvider.getHistoricalTrades({ wallet: 'wallet' }),
    ).resolves.toMatchObject({ trades: [] });
    expect(calls).toBe(2);
  });

  it('getHistoricalTrades returns empty when no wallet is provided', async () => {
    const result = await PumpFunDataProvider.getHistoricalTrades({});
    expect(result.trades).toHaveLength(0);
    expect(result.nextCursor).toBeNull();
  });

  it('normalizes a buy trade row correctly', async () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    vi.stubGlobal(
      'fetch',
      makeGraphqlResponse({ Solana: { DEXTrades: [WALLET_TRADE_BUY_ROW] } }),
    );
    const result = await PumpFunDataProvider.getHistoricalTrades({
      wallet: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
    });
    expect(result.trades).toHaveLength(1);
    const trade = result.trades[0]!;
    expect(trade.side).toBe('buy');
    expect(trade.tokenAddress).toBe(PEPE_MINT);
    expect(trade.tokenSymbol).toBe('PEPE');
    expect(trade.provider).toBe('bitquery');
    expect(trade.chain).toBe('solana');
    expect(trade.transactionId).toBe('tx-buy-abc123');
    expect(trade.externalId).toContain(
      `bitquery:Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu:tx-buy-abc123:`,
    );
    expect(trade.amount).toBe(500_000);
    expect(trade.tradedAt).toBeInstanceOf(Date);
    expect(trade.dataMode).toBe('historical');
  });

  it('normalizes a sell trade row correctly and computes USD value', async () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    vi.stubGlobal(
      'fetch',
      makeGraphqlResponse({ Solana: { DEXTrades: [WALLET_TRADE_SELL_ROW] } }),
    );
    const result = await PumpFunDataProvider.getHistoricalTrades({
      wallet: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
    });
    const trade = result.trades[0]!;
    expect(trade.side).toBe('sell');
    expect(trade.tokenAddress).toBe(PEPE_MINT);
    expect(trade.amount).toBe(300_000);
    // usdValue = PriceInUSD * amount = 0.000003 * 300_000 = 0.9
    expect(trade.usdValue).toBeCloseTo(0.9);
  });

  it('skips rows where both sides are quote mints', async () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    const quoteOnlyRow = {
      Block: { Time: '2024-06-01T00:00:00Z' },
      Trade: {
        Buy: { Amount: 1, Currency: { MintAddress: SOL_MINT } },
        Sell: { Amount: 1, Currency: { MintAddress: USDC_MINT } },
        Dex: { ProtocolName: 'pump' },
      },
      Transaction: { Signature: 'tx-quote-only', Signer: 'wallet' },
    };
    vi.stubGlobal(
      'fetch',
      makeGraphqlResponse({
        Solana: { DEXTrades: [quoteOnlyRow, WALLET_TRADE_BUY_ROW] },
      }),
    );
    const result = await PumpFunDataProvider.getHistoricalTrades({
      wallet: 'wallet',
    });
    // quote-only row is dropped; only the PEPE buy survives
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]?.tokenAddress).toBe(PEPE_MINT);
  });

  it('nextCursor is always null (Bitquery does not support cursor pagination)', async () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    vi.stubGlobal(
      'fetch',
      makeGraphqlResponse({ Solana: { DEXTrades: [WALLET_TRADE_BUY_ROW] } }),
    );
    const result = await PumpFunDataProvider.getHistoricalTrades({
      wallet: 'wallet',
    });
    expect(result.nextCursor).toBeNull();
  });

  it('getPumpfunTokenTrades returns raw token trade rows', async () => {
    process.env.BITQUERY_API_TOKEN = 'token';
    vi.stubGlobal(
      'fetch',
      makeGraphqlResponse({ Solana: { DEXTradeByTokens: [TOKEN_TRADE_ROW] } }),
    );
    const rows = await getPumpfunTokenTrades(PEPE_MINT, 5);
    expect(rows).toHaveLength(1);
    expect((rows[0] as typeof TOKEN_TRADE_ROW).Transaction.Signature).toBe(
      'tx-token-ghi789',
    );
  });
});
