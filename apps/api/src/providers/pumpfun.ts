import type {
  NormalizedProfile,
  NormalizedWallet,
  TradeHistoryParams,
  TradeHistoryResult,
  ProviderStatusInfo,
} from '@cti/shared';
import {
  isBitqueryConfigured,
  getPumpfunWalletTrades,
  getNormalizedPumpfunWalletTrades,
} from './bitquery.js';
import {
  searchPumpFunUsers,
  getPumpFunUserByWallet,
  type PumpFunUser,
} from './pumpfun-client.js';
import { ProviderError } from './provider-error.js';

// Base58 alphabet excludes 0, O, I, l — this matches all Solana public key formats.
const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isSolanaAddress(query: string): boolean {
  return SOLANA_ADDRESS_RE.test(query.trim());
}

function normalizeUser(user: PumpFunUser): NormalizedProfile {
  const handle = user.username ?? user.address;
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
      solana: user.canonical_svm_wallet ?? user.address ?? null,
      evm: user.canonical_evm_wallet ?? null,
    },
    stats: {
      followers: user.followers ?? null,
    },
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
    wallets: { solana: walletAddress, evm: null },
  };
}

export const PumpFunProvider = {
  name: 'pumpfun' as const,

  isConfigured() {
    // Username search uses the unofficial pump.fun API (no key needed).
    // Trade history requires Bitquery.
    return true;
  },

  getProviderStatus(): ProviderStatusInfo {
    return {
      name: 'pumpfun',
      status: 'configured',
      capabilities: {
        searchProfile: {
          state: 'supported',
          note: 'Searches by username via the pump.fun frontend API, or by Solana wallet address via Bitquery.',
        },
        getProfile: {
          state: 'supported',
          note: 'Lookup by username or wallet address.',
        },
        getWallets: { state: 'supported' },
        getHistoricalTrades: {
          state: isBitqueryConfigured() ? 'supported' : 'plan-gated',
          note: 'Requires BITQUERY_API_TOKEN. Latest-N wallet trades, no cursor pagination.',
        },
        getPositions: { state: 'unsupported' },
        getProviderStatus: { state: 'supported' },
        realTimeStream: {
          state: 'unsupported',
          note: 'Real-time streaming is handled by the worker.',
        },
      },
    };
  },

  getStatus() {
    return this.getProviderStatus();
  },

  async searchProfile(query: string): Promise<NormalizedProfile[]> {
    const trimmed = query.trim();

    if (isSolanaAddress(trimmed)) {
      // Wallet address — check Bitquery for pump.fun activity, also try profile lookup
      const [user, trades] = await Promise.allSettled([
        getPumpFunUserByWallet(trimmed),
        isBitqueryConfigured()
          ? getPumpfunWalletTrades(trimmed, 1)
          : Promise.resolve([]),
      ]);
      const resolvedUser =
        user.status === 'fulfilled' ? user.value : null;
      const hasTrades =
        trades.status === 'fulfilled' &&
        Array.isArray(trades.value) &&
        trades.value.length > 0;
      if (!resolvedUser && !hasTrades) return [];
      return [resolvedUser ? normalizeUser(resolvedUser) : buildWalletOnlyProfile(trimmed)];
    }

    // Username search via pump.fun frontend API
    try {
      const users = await searchPumpFunUsers(trimmed, 20);
      return users.map(normalizeUser);
    } catch (error) {
      if (
        error instanceof ProviderError &&
        (error.statusCode === 403 || error.statusCode === 502 || error.statusCode === 504)
      ) {
        // Cloudflare or network issue — return empty rather than surfacing a provider error
        return [];
      }
      throw error;
    }
  },

  async getProfile(handle: string): Promise<NormalizedProfile | null> {
    const trimmed = handle.trim();
    if (isSolanaAddress(trimmed)) {
      try {
        const user = await getPumpFunUserByWallet(trimmed);
        if (user) return normalizeUser(user);
        // Fall back to wallet-only profile if they have trades but no pump.fun account
        if (isBitqueryConfigured()) {
          const rows = await getPumpfunWalletTrades(trimmed, 1);
          if (Array.isArray(rows) && rows.length > 0)
            return buildWalletOnlyProfile(trimmed);
        }
        return null;
      } catch (error) {
        if (error instanceof ProviderError && error.statusCode === 404) return null;
        throw error;
      }
    }
    // Username lookup via search
    try {
      const results = await searchPumpFunUsers(trimmed, 5);
      const exact = results.find(
        (u) => u.username?.toLowerCase() === trimmed.toLowerCase(),
      );
      return exact ? normalizeUser(exact) : null;
    } catch (error) {
      if (error instanceof ProviderError && error.statusCode === 403) return null;
      throw error;
    }
  },

  async getWallets(handle: string): Promise<NormalizedWallet[]> {
    const profile = await this.getProfile(handle);
    if (!profile) return [];
    const wallets: NormalizedWallet[] = [];
    if (profile.wallets?.solana) {
      wallets.push({
        address: profile.wallets.solana,
        chain: 'solana',
        platform: 'pumpfun',
        profileHandle: handle,
      });
    }
    if (profile.wallets?.evm) {
      wallets.push({
        address: profile.wallets.evm,
        chain: 'evm',
        platform: 'pumpfun',
        profileHandle: handle,
      });
    }
    return wallets;
  },

  async getHistoricalTrades(
    params: TradeHistoryParams,
  ): Promise<TradeHistoryResult> {
    const { wallet, limit = 50 } = params;
    if (!wallet) return { trades: [], nextCursor: null };
    if (!isBitqueryConfigured()) return { trades: [], nextCursor: null };
    const trades = await getNormalizedPumpfunWalletTrades(wallet, limit);
    return { trades, nextCursor: null };
  },
};
