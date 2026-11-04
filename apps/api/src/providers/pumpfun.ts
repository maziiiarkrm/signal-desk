import type {
  NormalizedPosition,
  NormalizedProfile,
  NormalizedTrade,
  NormalizedWallet,
  ProviderStatusInfo,
  TradeHistoryParams,
  TradeHistoryResult,
} from '@cti/shared';
import { z } from 'zod';
import {
  getNormalizedPumpfunWalletTrades,
  getPumpfunWalletTrades,
  isBitqueryConfigured,
} from './bitquery.js';
import {
  getPumpFunUserByWallet,
  getPumpFunUserPositions,
  getPumpFunUserTrades,
  isPumpFunApiConfigured,
  searchPumpFunUsers,
  type PumpFunApiTrade,
  type PumpFunUser,
} from './pumpfun-client.js';
import { ProviderError } from './provider-error.js';

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export function isSolanaAddress(query: string): boolean {
  return SOLANA_ADDRESS_RE.test(query.trim());
}

function isWalletAddress(query: string) {
  const value = query.trim();
  return SOLANA_ADDRESS_RE.test(value) || EVM_ADDRESS_RE.test(value);
}

function isPumpFunUserId(value: string) {
  return z.string().uuid().safeParse(value).success;
}

function preferredWallet(user: PumpFunUser) {
  return user.canonical_svm_wallet ?? user.canonical_evm_wallet ?? user.address;
}

function normalizeUser(user: PumpFunUser): NormalizedProfile {
  const handle = user.username ?? user.address;
  const addressIsEvm = EVM_ADDRESS_RE.test(user.address);
  return {
    providerHandle: handle,
    platform: 'pumpfun',
    externalId: user.userId ?? user.address,
    displayName: user.username ?? null,
    bio: user.bio ?? null,
    avatarUrl: user.profile_image ?? null,
    xHandle: user.x_username ?? null,
    verified: null,
    wallets: {
      solana: user.canonical_svm_wallet ?? (!addressIsEvm ? user.address : null),
      evm: user.canonical_evm_wallet ?? (addressIsEvm ? user.address : null),
    },
    stats: { followers: user.followers ?? null },
  };
}

function buildWalletOnlyProfile(walletAddress: string): NormalizedProfile {
  return {
    providerHandle: walletAddress,
    platform: 'pumpfun',
    externalId: walletAddress,
    displayName: null,
    bio: null,
    avatarUrl: null,
    xHandle: null,
    verified: null,
    wallets: {
      solana: isSolanaAddress(walletAddress) ? walletAddress : null,
      evm: EVM_ADDRESS_RE.test(walletAddress) ? walletAddress.toLowerCase() : null,
    },
  };
}

async function resolvePumpFunUser(identifier: string) {
  const trimmed = identifier.trim().replace(/^@/, '');
  if (isWalletAddress(trimmed))
    return { id: trimmed, wallet: trimmed, profile: null };
  if (isPumpFunUserId(trimmed))
    return { id: trimmed, wallet: trimmed, profile: null };
  const users = await searchPumpFunUsers(trimmed, 10);
  const user = users.find((candidate) => candidate.username?.toLowerCase() === trimmed.toLowerCase());
  if (!user) return null;
  return {
    id: user.userId ?? user.address,
    wallet: preferredWallet(user),
    profile: user,
  };
}

function normalizeOfficialTrades(
  rows: PumpFunApiTrade[],
  coins: Array<{ mint: string; chainId: number | null; symbol?: string | null }>,
  requestedIdentifier: string,
): NormalizedTrade[] {
  const symbolByMintAndChain = new Map(
    coins.map((coin) => [`${coin.chainId ?? 'null'}:${coin.mint}`, coin.symbol ?? null]),
  );
  return rows.flatMap((row) => {
    if (row.baseAmount === null || !row.timestamp || !row.slotIndexId || !row.mint)
      return [];
    const tradedAt = new Date(row.timestamp);
    if (Number.isNaN(tradedAt.getTime())) return [];
    const walletAddress = row.walletAddress || requestedIdentifier;
    const chain = walletAddress.startsWith('0x') ? 'evm' as const : 'solana' as const;
    const providerTradeId = `${chain}:${walletAddress}:${row.slotIndexId}`;
    return [{
      externalId: `pumpfun:${providerTradeId}`,
      providerTradeId,
      provider: 'pumpfun',
      chain,
      transactionId: row.tx,
      walletAddress,
      tokenAddress: row.mint,
      tokenSymbol:
        symbolByMintAndChain.get(`${row.chainId ?? 'null'}:${row.mint}`) ?? null,
      side: row.isBuy ? 'buy' as const : 'sell' as const,
      amount: row.baseAmount,
      price: row.priceUsd,
      usdValue: row.amountUsd,
      quoteAmount: row.amountSol,
      quoteAsset: row.amountSol === null ? null : 'SOL',
      tradedAt,
      sourceTimestamp: tradedAt,
      dataMode: 'historical' as const,
    }];
  });
}

export const PumpFunProvider = {
  name: 'pumpfun' as const,

  isConfigured() {
    return (
      isPumpFunApiConfigured() ||
      isBitqueryConfigured() ||
      process.env.PUMPDEV_STREAM_ENABLED === 'true'
    );
  },

  getProviderStatus(): ProviderStatusInfo {
    const officialApiConfigured = isPumpFunApiConfigured();
    const bitqueryConfigured = isBitqueryConfigured();
    const pumpDevStreamEnabled = process.env.PUMPDEV_STREAM_ENABLED === 'true';
    return {
      name: 'pumpfun',
      status: officialApiConfigured
        ? 'configured'
        : bitqueryConfigured || pumpDevStreamEnabled ? 'degraded' : 'unconfigured',
      capabilities: {
        searchProfile: {
          state: officialApiConfigured ? 'supported' : 'plan-gated',
          note: officialApiConfigured
            ? 'Official Pump.fun Developer API; requires profiles.read scope.'
            : 'Requires an approved PUMP_API_KEY with profiles.read scope.',
        },
        getProfile: {
          state: officialApiConfigured ? 'supported' : 'plan-gated',
          note: 'Official Pump.fun profile lookup requires PUMP_API_KEY.',
        },
        getWallets: {
          state: officialApiConfigured ? 'supported' : 'plan-gated',
          note: 'Wallet resolution uses the official profile API.',
        },
        getHistoricalTrades: {
          state: officialApiConfigured || bitqueryConfigured ? 'supported' : 'plan-gated',
          note: officialApiConfigured
            ? 'Official per-account trade history supports cursor pagination.'
            : 'Bitquery provides latest-N wallet trade fallback; official history requires positions.read.',
        },
        getPositions: {
          state: officialApiConfigured ? 'supported' : 'plan-gated',
          note: 'Official positions are mint-scoped and require positions.read.',
        },
        getProviderStatus: { state: 'supported' },
        realTimeStream: {
          state:
            bitqueryConfigured || pumpDevStreamEnabled ? 'supported' : 'plan-gated',
          note: pumpDevStreamEnabled
            ? 'PumpDev supplies real-time launches, saved-wallet trades, and saved-token trades over WebSocket.'
            : 'Enable PUMPDEV_STREAM_ENABLED for PumpDev WebSocket events; BITQUERY_API_TOKEN can also power the existing stream.',
        },
      },
      details: {
        officialApi: officialApiConfigured,
        bitqueryFallback: bitqueryConfigured,
        pumpDevStream: pumpDevStreamEnabled,
      },
    };
  },

  getStatus() {
    return this.getProviderStatus();
  },

  async searchProfile(query: string): Promise<NormalizedProfile[]> {
    const trimmed = query.trim().replace(/^@/, '');
    if (isPumpFunUserId(trimmed)) {
      const user = await getPumpFunUserByWallet(trimmed);
      return user ? [normalizeUser(user)] : [];
    }
    if (isWalletAddress(trimmed)) {
      if (isPumpFunApiConfigured()) {
        const user = await getPumpFunUserByWallet(trimmed);
        if (user) return [normalizeUser(user)];
        try {
          const page = await getPumpFunUserTrades(trimmed, { limit: 1 });
          return page.trades.length ? [buildWalletOnlyProfile(trimmed)] : [];
        } catch (error) {
          if (error instanceof ProviderError && error.statusCode === 404) return [];
          throw error;
        }
      }
      if (!isBitqueryConfigured()) return [];
      const trades = await getPumpfunWalletTrades(trimmed, 1);
      return trades.length ? [buildWalletOnlyProfile(trimmed)] : [];
    }
    const users = await searchPumpFunUsers(trimmed, 20);
    return users.map(normalizeUser);
  },

  async getProfile(handle: string): Promise<NormalizedProfile | null> {
    const trimmed = handle.trim().replace(/^@/, '');
    if (isPumpFunUserId(trimmed)) {
      const user = await getPumpFunUserByWallet(trimmed);
      return user ? normalizeUser(user) : null;
    }
    if (isWalletAddress(trimmed)) {
      if (!isPumpFunApiConfigured()) {
        if (!isBitqueryConfigured()) return null;
        const trades = await getPumpfunWalletTrades(trimmed, 1);
        return trades.length ? buildWalletOnlyProfile(trimmed) : null;
      }
      const user = await getPumpFunUserByWallet(trimmed);
      if (user) return normalizeUser(user);
      const page = await getPumpFunUserTrades(trimmed, { limit: 1 });
      return page.trades.length ? buildWalletOnlyProfile(trimmed) : null;
    }
    const users = await searchPumpFunUsers(trimmed, 5);
    const exact = users.find((user) => user.username?.toLowerCase() === trimmed.toLowerCase());
    return exact ? normalizeUser(exact) : null;
  },

  async getWallets(handle: string): Promise<NormalizedWallet[]> {
    const profile = await this.getProfile(handle);
    if (!profile) return [];
    const wallets: NormalizedWallet[] = [];
    if (profile.wallets?.solana)
      wallets.push({
        address: profile.wallets.solana,
        chain: 'solana',
        platform: 'pumpfun',
        profileHandle: handle,
      });
    if (profile.wallets?.evm)
      wallets.push({
        address: profile.wallets.evm,
        chain: 'evm',
        platform: 'pumpfun',
        profileHandle: handle,
      });
    return wallets;
  },

  async getHistoricalTrades(params: TradeHistoryParams): Promise<TradeHistoryResult> {
    const { wallet, handle, limit = 50, cursor } = params;
    const identifier = wallet ?? handle;
    if (!identifier) return { trades: [], nextCursor: null };
    if (isPumpFunApiConfigured()) {
      const resolved = await resolvePumpFunUser(identifier);
      if (!resolved) return { trades: [], nextCursor: null };
      const page = await getPumpFunUserTrades(resolved.id, { limit, cursor });
      return {
        trades: normalizeOfficialTrades(page.trades, page.coins ?? [], resolved.wallet),
        nextCursor: page.nextCursor ?? null,
      };
    }
    if (!wallet || !isBitqueryConfigured()) return { trades: [], nextCursor: null };
    return {
      trades: await getNormalizedPumpfunWalletTrades(wallet, limit),
      nextCursor: null,
    };
  },

  async getPositions(handle: string, mints: string[] = []): Promise<NormalizedPosition[]> {
    if (!isPumpFunApiConfigured())
      throw new ProviderError(
        'PUMP_API_KEY is required for Pump.fun position reads.',
        503,
        undefined,
        false,
      );
    if (!mints.length) return [];
    const trimmed = handle.trim().replace(/^@/, '');
    let resolved = await resolvePumpFunUser(trimmed);
    if (isWalletAddress(trimmed)) {
      const profile = await getPumpFunUserByWallet(trimmed);
      if (profile) {
        resolved = {
          id: profile.userId ?? profile.address,
          wallet: preferredWallet(profile),
          profile,
        };
      }
    }
    if (!resolved) return [];
    const rows = await getPumpFunUserPositions(resolved.id, mints);
    return rows.map((row) => {
      const updatedAt = row.updatedAt ? new Date(row.updatedAt) : new Date();
      const realizedPnl = row.realizedPnlUsd ?? null;
      const totalPnl = row.pnlUsd ?? null;
      return {
        walletAddress: row.walletAddress ?? resolved.wallet,
        tokenAddress: row.coinMint,
        quantity: row.amountHeld,
        costBasis: row.costBasisUsd ?? null,
        markValue: row.valueUsd ?? null,
        realizedPnl,
        unrealizedPnl:
          totalPnl !== null && realizedPnl !== null ? totalPnl - realizedPnl : null,
        observedAt: updatedAt,
        sourceTimestamp: updatedAt,
        dataMode: 'polled',
      };
    });
  },
};
