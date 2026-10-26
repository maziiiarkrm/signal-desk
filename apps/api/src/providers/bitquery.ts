import { z } from 'zod';
import { ProviderError, withRetry } from './provider-error.js';
import type {
  NormalizedTrade,
  ProviderStatusInfo,
  TradeHistoryParams,
  TradeHistoryResult,
} from '@cti/shared';

const tradeByTokenQuery = `
query PumpfunTokenLatestTrades($token: String!, $count: Int!) {
  Solana {
    DEXTradeByTokens(
      orderBy: { descending: Block_Time }
      limit: { count: $count }
      where: {
        Trade: {
          Currency: { MintAddress: { is: $token } }
          Price: { gt: 0 }
          Dex: { ProtocolName: { in: ["pump", "pump_amm"] } }
        }
        Transaction: { Result: { Success: true } }
      }
    ) {
      Block { Time }
      Trade {
        Account { Address Owner }
        Side { Type AmountInUSD Amount }
        Price Amount
        Currency { MintAddress Symbol }
        Dex { ProtocolName }
      }
      Transaction { Signature Signer }
    }
  }
}`;

const walletTradesQuery = `
query PumpfunWalletTrades($wallet: String!, $count: Int!) {
  Solana {
    DEXTrades(
      orderBy: { descending: Block_Time }
      limit: { count: $count }
      where: {
        Trade: { Dex: { ProtocolName: { in: ["pump", "pump_amm"] } } }
        Transaction: { Signer: { is: $wallet }, Result: { Success: true } }
      }
    ) {
      Block { Time }
      Trade {
        Buy { Amount Account { Address Owner } Currency { MintAddress Symbol } Price }
        Sell { Amount Account { Address Owner } Currency { MintAddress Symbol } PriceInUSD Price }
        Dex { ProtocolName }
      }
      Transaction { Signature Signer }
    }
  }
}`;

const walletTradeRowSchema = z
  .object({
    Block: z.object({ Time: z.string() }),
    Trade: z
      .object({
        Buy: z
          .object({
            Amount: z.number().optional(),
            Account: z.object({ Address: z.string().optional() }).optional(),
            Currency: z
              .object({
                MintAddress: z.string(),
                Symbol: z.string().optional(),
              })
              .optional(),
            Price: z.number().optional(),
          })
          .optional(),
        Sell: z
          .object({
            Amount: z.number().optional(),
            Account: z.object({ Address: z.string().optional() }).optional(),
            Currency: z
              .object({
                MintAddress: z.string(),
                Symbol: z.string().optional(),
              })
              .optional(),
            PriceInUSD: z.number().optional(),
            Price: z.number().optional(),
          })
          .optional(),
        Dex: z.object({ ProtocolName: z.string().optional() }).optional(),
      })
      .optional(),
    Transaction: z
      .object({
        Signature: z.string().optional(),
        Signer: z.string().optional(),
      })
      .optional(),
  })
  .passthrough();

const tokenTradeRowSchema = z
  .object({
    Block: z.object({ Time: z.string() }),
    Trade: z.object({
      Account: z.object({ Owner: z.string().optional() }).optional(),
      Side: z.object({
        Type: z.enum(['buy', 'sell']),
        AmountInUSD: z.number().nullable().optional(),
      }),
      Amount: z.number(),
      Currency: z.object({
        MintAddress: z.string(),
        Symbol: z.string().nullable().optional(),
      }),
    }),
    Transaction: z.object({
      Signature: z.string(),
      Signer: z.string().optional(),
    }),
  })
  .passthrough();

// Well-known Solana quote mint addresses — used to determine which side is the traded token.
const QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112', // Wrapped SOL
  'EPjFWdd5AufqSSqeM2qXzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

function normalizeWalletTradeRow(
  row: unknown,
  requestedWallet: string,
): NormalizedTrade | null {
  const parsed = walletTradeRowSchema.safeParse(row);
  if (!parsed.success) return null;
  const { Transaction: tx, Trade: trade, Block: block } = parsed.data;
  if (!tx?.Signature || !block?.Time) return null;
  const walletAddr = tx.Signer ?? requestedWallet;
  const buyMint = trade?.Buy?.Currency?.MintAddress;
  const sellMint = trade?.Sell?.Currency?.MintAddress;
  const buyIsToken = buyMint !== undefined && !QUOTE_MINTS.has(buyMint);
  const sellIsToken = sellMint !== undefined && !QUOTE_MINTS.has(sellMint);

  let tokenAddress: string;
  let tokenSymbol: string | null;
  let side: 'buy' | 'sell';
  let amount: number;
  let usdValue: number | null = null;

  if (buyIsToken && buyMint) {
    tokenAddress = buyMint;
    tokenSymbol = trade?.Buy?.Currency?.Symbol ?? null;
    side = 'buy';
    amount = trade?.Buy?.Amount ?? 0;
  } else if (sellIsToken && sellMint) {
    tokenAddress = sellMint;
    tokenSymbol = trade?.Sell?.Currency?.Symbol ?? null;
    side = 'sell';
    amount = trade?.Sell?.Amount ?? 0;
    const priceInUsd = trade?.Sell?.PriceInUSD;
    usdValue = priceInUsd != null ? priceInUsd * amount : null;
  } else {
    return null;
  }

  const tradedAt = new Date(block.Time);
  const stableEventId = `${tx.Signature}:${tokenAddress}:${side}:${block?.Time ?? 'unknown'}`;
  return {
    externalId: `bitquery:${walletAddr}:${stableEventId}`,
    providerTradeId: stableEventId,
    provider: 'bitquery',
    chain: 'solana',
    transactionId: tx.Signature,
    walletAddress: walletAddr,
    tokenAddress,
    tokenSymbol,
    side,
    amount,
    usdValue,
    tradedAt,
    sourceTimestamp: block?.Time ? new Date(block.Time) : null,
    dataMode: 'historical',
  };
}

export function isBitqueryConfigured() {
  return Boolean(process.env.BITQUERY_API_TOKEN);
}

async function queryBitquery(
  query: string,
  variables: Record<string, string | number>,
) {
  const token = process.env.BITQUERY_API_TOKEN;
  if (!token)
    throw new ProviderError('BITQUERY_API_TOKEN is not configured.', 503, undefined, false);
  const endpoint =
    process.env.BITQUERY_GRAPHQL_URL || 'https://streaming.bitquery.io/graphql';
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ProviderError('Bitquery endpoint could not be reached.', 502);
  }
  if (!response.ok) {
    const retryValue = response.headers.get('retry-after');
    const retrySeconds = retryValue ? Number(retryValue) : NaN;
    const retryAt =
      retryValue && !Number.isFinite(retrySeconds)
        ? Date.parse(retryValue)
        : NaN;
    const retryAfterMs = Number.isFinite(retrySeconds)
      ? Math.max(0, retrySeconds * 1000)
      : Number.isFinite(retryAt)
        ? Math.max(0, retryAt - Date.now())
        : undefined;
    throw new ProviderError(
      `Bitquery returned HTTP ${response.status}.`,
      response.status,
      response.status === 429 ? retryAfterMs : undefined,
    );
  }
  const payload: unknown = await response.json();
  const parsed = z
    .object({
      data: z.record(z.unknown()),
      errors: z.array(z.unknown()).optional(),
    })
    .safeParse(payload);
  if (!parsed.success || parsed.data.errors?.length)
    throw new ProviderError(
      'Bitquery returned a GraphQL error or invalid response.',
      502,
      undefined,
      false,
    );
  return parsed.data.data;
}

export async function getPumpfunTokenTrades(token: string, count = 50) {
  const data = await withRetry(() =>
    queryBitquery(tradeByTokenQuery, { token, count }),
  );
  const solana = z
    .object({ DEXTradeByTokens: z.array(z.unknown()) })
    .safeParse(data.Solana);
  if (!solana.success)
    throw new ProviderError(
      'Bitquery token trade response did not match the expected schema.',
      502,
      undefined,
      false,
    );
  return solana.data.DEXTradeByTokens;
}

export async function getPumpfunWalletTrades(wallet: string, count = 50) {
  const data = await withRetry(() =>
    queryBitquery(walletTradesQuery, { wallet, count }),
  );
  const solana = z
    .object({ DEXTrades: z.array(z.unknown()) })
    .safeParse(data.Solana);
  if (!solana.success)
    throw new ProviderError(
      'Bitquery wallet trade response did not match the expected schema.',
      502,
      undefined,
      false,
    );
  return solana.data.DEXTrades;
}

export async function getNormalizedPumpfunWalletTrades(
  wallet: string,
  count = 50,
): Promise<NormalizedTrade[]> {
  const rawRows = await getPumpfunWalletTrades(wallet, count);
  const trades: NormalizedTrade[] = [];
  for (const row of rawRows) {
    const normalized = normalizeWalletTradeRow(row, wallet);
    if (normalized) trades.push(normalized);
  }
  return trades;
}

export async function getNormalizedPumpfunTokenTrades(
  token: string,
  count = 50,
) {
  const rows = await getPumpfunTokenTrades(token, count);
  const result: NormalizedTrade[] = [];
  for (const raw of rows) {
    const parsed = tokenTradeRowSchema.safeParse(raw);
    if (!parsed.success) continue;
    const row = parsed.data;
    const txId = row.Transaction.Signature;
    const walletAddress = row.Transaction.Signer ?? row.Trade.Account?.Owner;
    if (!walletAddress) continue;
    const side = row.Trade.Side.Type;
    const stableEventId = `${txId}:${token}:${side}:${row.Block.Time}`;
    result.push({
      externalId: `bitquery:${walletAddress}:${stableEventId}`,
      providerTradeId: stableEventId,
      provider: 'bitquery',
      chain: 'solana',
      transactionId: txId,
      walletAddress,
      tokenAddress: row.Trade.Currency.MintAddress,
      tokenSymbol: row.Trade.Currency.Symbol ?? null,
      side,
      amount: row.Trade.Amount,
      usdValue: row.Trade.Side.AmountInUSD ?? null,
      tradedAt: new Date(row.Block.Time),
      sourceTimestamp: new Date(row.Block.Time),
      dataMode: 'historical',
    });
  }
  return result;
}

// ── Normalized provider adapter ──────────────────────────────────────────────

/**
 * Structured adapter for Bitquery's Pump.fun/Solana trade history API.
 *
 * Supported: getHistoricalTrades (wallet-based, latest-N — no cursor pagination).
 * Not supported: searchProfiles, getProfile, getWallets, getPositions, getLeaderboard,
 *   realTimeStream (Bitquery GraphQL subscriptions are handled separately in the worker).
 *
 * Bitquery GraphQL endpoint: https://streaming.bitquery.io/graphql
 * Auth: Authorization: Bearer <BITQUERY_API_TOKEN>
 */
export const PumpFunDataProvider = {
  name: 'bitquery' as const,

  isConfigured: isBitqueryConfigured,

  getProviderStatus(): ProviderStatusInfo {
    return {
      name: 'bitquery',
      status: isBitqueryConfigured() ? 'configured' : 'unconfigured',
      capabilities: {
        searchProfile: {
          state: 'unsupported',
          note: 'Bitquery is a blockchain data source, not a social profile directory.',
        },
        getProfile: { state: 'unsupported' },
        getWallets: { state: 'unsupported' },
        getHistoricalTrades: {
          state: 'supported',
          note: 'Latest-N query only; cursor pagination and archive access are not provided by this adapter.',
        },
        getPositions: { state: 'unsupported' },
        getProviderStatus: { state: 'supported' },
        realTimeStream: {
          state: 'unsupported',
          note: 'This adapter uses the Bitquery GraphQL HTTP endpoint.',
        },
      },
    };
  },

  getStatus() {
    return this.getProviderStatus();
  },

  async getHistoricalTrades(
    params: TradeHistoryParams,
  ): Promise<TradeHistoryResult> {
    const { wallet, limit = 50 } = params;
    if (!wallet) return { trades: [], nextCursor: null };
    return {
      trades: await getNormalizedPumpfunWalletTrades(wallet, limit),
      nextCursor: null,
    };
  },
};
