import { z } from 'zod';
import type {
  NormalizedProfile,
  NormalizedWallet,
  NormalizedTrade,
  NormalizedPosition,
  ProviderStatusInfo,
  TradeHistoryParams,
  TradeHistoryResult,
} from '@cti/shared';
import { ProviderError, withRetry } from './provider-error.js';
import {
  isFomoConfigured,
  traderSummarySchema,
  fomoGetEnvelope,
  searchFomoTraders,
  getFomoTrader,
  getFomoDossier,
  getFomoPositions,
  getFomoTradePage,
  getFomoWalletTradePage,
  getFomoLeaderboard,
  getFomoAlerts,
  resolveFomoWallet,
} from './fomo-client.js';

// Re-exports for backward compatibility
export {
  ProviderError,
  withRetry,
  isFomoConfigured,
  traderSummarySchema,
  fomoGetEnvelope,
  searchFomoTraders,
  getFomoTrader,
  getFomoDossier,
  getFomoPositions,
  getFomoTradePage,
  getFomoWalletTradePage,
  getFomoLeaderboard,
  getFomoAlerts,
  resolveFomoWallet,
};

const swapSchema = z
  .object({
    id: z.string(),
    side: z.enum(['buy', 'sell', 'swap']),
    token: z
      .object({
        address: z.string().nullable(),
        networkId: z.number().nullable(),
      })
      .passthrough(),
    usdValue: z.number().nullable().optional(),
    in: z
      .object({
        address: z.string().nullable().optional(),
        humanAmount: z.number().nullable().optional(),
      })
      .optional(),
    out: z
      .object({
        address: z.string().nullable().optional(),
        humanAmount: z.number().nullable().optional(),
      })
      .optional(),
    provider: z.string().nullable().optional(),
    createdAt: z.string().datetime().nullable(),
  })
  .passthrough();

const balancesSchema = z
  .object({
    holdings: z
      .array(
        z
          .object({
            token: z
              .object({
                address: z.string(),
                networkId: z.number().nullable(),
                symbol: z.string().nullable().optional(),
              })
              .passthrough(),
            amount: z.number(),
            priceUsd: z.number().nullable().optional(),
            valueUsd: z.number().nullable().optional(),
            costBasisUsd: z.number().nullable().optional(),
            realizedPnlUsd: z.number().nullable().optional(),
          })
          .passthrough(),
      )
      .optional(),
    truncated: z.boolean().optional(),
  })
  .passthrough();

export async function lookupXProfile(username: string) {
  const bearerToken = process.env.X_API_BEARER_TOKEN;
  if (!bearerToken)
    throw new ProviderError('X_API_BEARER_TOKEN is not configured.', 503);
  const base = process.env.X_API_BASE_URL || 'https://api.x.com';
  let response: Response;
  try {
    response = await fetch(
      `${base}/2/users/by/username/${encodeURIComponent(username)}?user.fields=description,profile_image_url,public_metrics,verified`,
      {
        headers: {
          authorization: `Bearer ${bearerToken}`,
          accept: 'application/json',
        },
        signal: AbortSignal.timeout(12_000),
      },
    );
  } catch {
    throw new ProviderError('X API could not be reached.', 502);
  }
  if (response.status === 404)
    throw new ProviderError('X profile was not found.', 404);
  if (!response.ok)
    throw new ProviderError(`X API returned HTTP ${response.status}.`, 502);
  const payload: unknown = await response.json();
  const parsed = z
    .object({
      data: z.object({
        id: z.string(),
        username: z.string(),
        name: z.string(),
        description: z.string().optional(),
        profile_image_url: z.string().optional(),
        verified: z.boolean().optional(),
        public_metrics: z.record(z.number()).optional(),
      }),
    })
    .safeParse(payload);
  if (!parsed.success)
    throw new ProviderError('X API returned an invalid profile response.');
  return parsed.data.data;
}

export async function discoverByXHandle(username: string) {
  const xProfile = await lookupXProfile(username);
  const candidates = await searchFomoTraders(username);
  const matches = [];
  for (const candidate of candidates.slice(0, 5)) {
    const profile = await getFomoTrader(candidate.handle);
    if (
      profile.twitter?.replace(/^@/, '').toLowerCase() ===
      xProfile.username.toLowerCase()
    ) {
      matches.push({ profile: normalizeFomoProfile(profile), xProfile });
    }
  }
  return matches;
}

function normalizeFomoProfile(
  raw: z.infer<typeof traderSummarySchema> & {
    bio?: string | null;
    createdAt?: string | null;
    stats?: Record<string, unknown>;
  },
): NormalizedProfile {
  const nestedStats = raw.stats ?? {};
  const statNumber = (key: string) =>
    typeof nestedStats[key] === 'number' ? (nestedStats[key] as number) : null;
  return {
    providerHandle: raw.handle,
    platform: 'fomo',
    externalId: raw.fomoUserId ?? null,
    displayName: raw.displayName ?? null,
    bio: raw.bio ?? null,
    avatarUrl: raw.avatarUrl ?? null,
    xHandle: raw.twitter ? raw.twitter.replace(/^@/, '') : null,
    verified: raw.verified ?? null,
    wallets: raw.wallets
      ? { solana: raw.wallets.solana, evm: raw.wallets.evm }
      : undefined,
    stats: {
      followers: raw.followers ?? statNumber('followers'),
      trades:
        raw.numTrades ??
        raw.swapCount ??
        statNumber('numTrades') ??
        statNumber('swapCount'),
      volumeUsd: raw.totalVolumeUsd ?? statNumber('totalVolumeUsd'),
      pnl24hUsd: raw.pnl24hUsd ?? statNumber('pnl24hUsd'),
    },
  };
}

function fomoChain(networkId: number | null): 'solana' | 'evm' | null {
  if (networkId === 1399811149) return 'solana';
  if (networkId !== null && [1, 56, 8453, 143, 4663, 5042].includes(networkId))
    return 'evm';
  return null;
}

export function normalizeFomoTradeRows(
  rows: unknown[],
  walletAddress: string | undefined,
  capturedAt?: Date | null,
): NormalizedTrade[] {
  const trades: NormalizedTrade[] = [];
  for (const row of rows) {
    const parsed = swapSchema.safeParse(row);
    if (!parsed.success) continue;
    const item = parsed.data;
    const tokenAddress = item.token.address;
    const createdAt = item.createdAt;
    if (!tokenAddress || !createdAt || !walletAddress) continue;
    const chain = fomoChain(item.token.networkId);
    const walletChain = walletAddress.startsWith('0x') ? 'evm' : 'solana';
    if (!chain || chain !== walletChain) continue;
    const amount =
      item.in?.address === tokenAddress
        ? item.in.humanAmount
        : item.out?.address === tokenAddress
          ? item.out.humanAmount
          : null;
    if (amount == null) continue;
    trades.push({
      externalId: `fomo:${item.id}:${tokenAddress}`,
      providerTradeId: `${item.id}:${tokenAddress}`,
      provider: 'fomo',
      chain,
      transactionId: item.id,
      walletAddress,
      tokenAddress,
      side: item.side,
      amount,
      usdValue: item.usdValue ?? null,
      tradedAt: new Date(createdAt),
      sourceTimestamp: capturedAt ?? new Date(createdAt),
      dataMode: 'historical',
    });
  }
  return trades;
}

export const FomoProvider = {
  name: 'fomo' as const,

  isConfigured: isFomoConfigured,

  getProviderStatus(): ProviderStatusInfo {
    return {
      name: 'fomo',
      status: isFomoConfigured() ? 'configured' : 'unconfigured',
      capabilities: {
        searchProfile: {
          state: 'supported',
          note: 'Search endpoint returns trader profiles.',
        },
        getProfile: { state: 'supported' },
        getWallets: { state: 'supported' },
        getHistoricalTrades: {
          state: 'supported',
          note: 'Cursor-paginated profile and wallet swap history. Profile history uses a known wallet mapping because its documented rows omit wallet address.',
        },
        getPositions: {
          state: 'supported',
          note: 'Balances endpoint returns current holdings.',
        },
        getProviderStatus: { state: 'supported' },
        realTimeStream: {
          state: 'plan-gated',
          note: 'FOMO alerts WebSocket requires Builder plan or higher.',
        },
      },
    };
  },

  getStatus() {
    return this.getProviderStatus();
  },

  async searchProfile(query: string): Promise<NormalizedProfile[]> {
    return withRetry(async () => {
      const rows = await searchFomoTraders(query);
      return rows.map((r) =>
        normalizeFomoProfile(r as Parameters<typeof normalizeFomoProfile>[0]),
      );
    });
  },

  async searchProfiles(query: string) {
    return this.searchProfile(query);
  },

  async getProfile(handle: string): Promise<NormalizedProfile | null> {
    try {
      return await withRetry(async () => {
        const raw = await getFomoTrader(handle);
        return normalizeFomoProfile(raw);
      });
    } catch (error) {
      if (error instanceof ProviderError && error.statusCode === 404)
        return null;
      throw error;
    }
  },

  async getWallets(handle: string): Promise<NormalizedWallet[]> {
    return withRetry(async () => {
      const profile = await getFomoTrader(handle);
      const wallets: NormalizedWallet[] = [];
      const { wallets: w } = profile;
      if (w?.solana) {
        wallets.push({
          address: w.solana,
          chain: 'solana',
          platform: 'fomo',
          profileHandle: handle,
        });
      }
      if (w?.evm) {
        wallets.push({
          address: w.evm,
          chain: 'evm',
          platform: 'fomo',
          profileHandle: handle,
        });
      }
      return wallets;
    });
  },

  async getHistoricalTrades(
    params: TradeHistoryParams,
  ): Promise<TradeHistoryResult> {
    const { wallet, handle, limit = 50, cursor } = params;
    if (!handle) {
      if (!wallet) return { trades: [], nextCursor: null };
      return withRetry(async () => {
        const page = await getFomoWalletTradePage(wallet, limit, cursor);
        return {
          trades: normalizeFomoTradeRows(
            page.rows,
            wallet,
            page.sourceTimestamp,
          ),
          nextCursor: page.nextCursor,
          sourceTimestamp: page.sourceTimestamp,
        };
      });
    }
    return withRetry(async () => {
      const path = `/v2/users/${encodeURIComponent(handle)}/positions?${new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) })}`;
      const envelope = await fomoGetEnvelope(path);
      const rawRows = z.array(z.unknown()).safeParse(envelope.data);
      if (!rawRows.success)
        throw new ProviderError(
          'FOMO historical trade response did not match the expected schema.',
          502,
          undefined,
          false,
        );
      const trades = normalizeFomoTradeRows(
        rawRows.data,
        wallet,
        envelope.meta?.capturedAt ? new Date(envelope.meta.capturedAt) : null,
      );
      return {
        trades,
        nextCursor: envelope.meta?.nextCursor ?? null,
        sourceTimestamp: envelope.meta?.capturedAt
          ? new Date(envelope.meta.capturedAt)
          : null,
      };
    });
  },

  async getPositions(handle: string): Promise<NormalizedPosition[]> {
    return withRetry(async () => {
      const envelope = await fomoGetEnvelope(
        `/v2/users/${encodeURIComponent(handle)}/balances`,
      );
      const parsed = balancesSchema.safeParse(envelope.data);
      if (!parsed.success)
        throw new ProviderError(
          'FOMO balances response did not match the expected schema.',
          502,
          undefined,
          false,
        );
      const wallets = await this.getWallets(handle);
      const positions: NormalizedPosition[] = [];
      for (const holding of parsed.data.holdings ?? []) {
        const chain = fomoChain(holding.token.networkId);
        const walletAddress = wallets.find(
          (wallet) => wallet.chain === chain,
        )?.address;
        if (!walletAddress) continue;
        positions.push({
          walletAddress,
          tokenAddress: holding.token.address,
          tokenSymbol: holding.token.symbol ?? null,
          quantity: holding.amount,
          costBasis: holding.costBasisUsd ?? null,
          markValue: holding.valueUsd ?? null,
          realizedPnl: holding.realizedPnlUsd ?? null,
          observedAt: envelope.meta?.capturedAt
            ? new Date(envelope.meta.capturedAt)
            : new Date(),
          sourceTimestamp: envelope.meta?.capturedAt
            ? new Date(envelope.meta.capturedAt)
            : null,
          dataMode: 'polled',
        });
      }
      return positions;
    });
  },
};
