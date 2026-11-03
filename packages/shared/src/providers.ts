export type WalletChain = 'solana' | 'evm';
export type ProviderConfigStatus = 'configured' | 'unconfigured' | 'degraded';
export type ProviderCapabilityState = 'supported' | 'unsupported' | 'plan-gated';
export type DataMode = 'historical' | 'polled' | 'realtime';

export interface ProviderCapability {
  state: ProviderCapabilityState;
  note?: string;
}

export interface NormalizedProfile {
  providerHandle: string;
  platform: string;
  externalId?: string | null;
  displayName?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
  /** Identity evidence only; this never asserts cryptographic wallet ownership. */
  xHandle?: string | null;
  verified?: boolean | null;
  wallets?: { solana?: string | null; evm?: string | null };
  stats?: {
    followers?: number | null;
    trades?: number | null;
    volumeUsd?: number | null;
    pnl24hUsd?: number | null;
  };
  sourceTimestamp?: Date | null;
}

export interface NormalizedWallet {
  address: string;
  chain: WalletChain;
  platform: string;
  profileHandle?: string;
}

export interface NormalizedTrade {
  externalId: string;
  providerTradeId: string;
  provider: string;
  chain: WalletChain;
  transactionId?: string | null;
  eventIndex?: number | null;
  walletAddress: string;
  tokenAddress: string;
  tokenSymbol?: string | null;
  side: 'buy' | 'sell' | 'swap';
  amount: number;
  price?: number | null;
  usdValue?: number | null;
  quoteAmount?: number | null;
  quoteAsset?: string | null;
  tradedAt: Date;
  sourceTimestamp?: Date | null;
  ingestedAt?: Date;
  dataMode: DataMode;
}

export interface NormalizedPosition {
  walletAddress: string;
  tokenAddress: string;
  tokenSymbol?: string | null;
  quantity: number;
  costBasis?: number | null;
  markValue?: number | null;
  realizedPnl?: number | null;
  unrealizedPnl?: number | null;
  observedAt: Date;
  sourceTimestamp?: Date | null;
  ingestedAt?: Date;
  dataMode: DataMode;
}

export interface ProviderCapabilities {
  searchProfile: ProviderCapability;
  getProfile: ProviderCapability;
  getWallets: ProviderCapability;
  getHistoricalTrades: ProviderCapability;
  getPositions: ProviderCapability;
  getProviderStatus: ProviderCapability;
  realTimeStream: ProviderCapability;
}

export interface ProviderStatusInfo {
  name: string;
  status: ProviderConfigStatus;
  capabilities: ProviderCapabilities;
  details?: Record<string, string | number | boolean | null>;
}

export interface TradeHistoryParams {
  handle?: string;
  wallet?: string;
  limit?: number;
  cursor?: string;
}

export interface TradeHistoryResult {
  trades: NormalizedTrade[];
  nextCursor?: string | null;
  sourceTimestamp?: Date | null;
}

/** Unsupported methods stay absent and their status is exposed in getProviderStatus(). */
export interface TradeDiscoveryProvider {
  readonly name: string;
  searchProfile?: (query: string) => Promise<NormalizedProfile[]>;
  getProfile?: (handle: string) => Promise<NormalizedProfile | null>;
  getWallets?: (handle: string) => Promise<NormalizedWallet[]>;
  getHistoricalTrades?: (
    params: TradeHistoryParams,
  ) => Promise<TradeHistoryResult>;
  getPositions?: (handle: string, mints?: string[]) => Promise<NormalizedPosition[]>;
  getProviderStatus: () => ProviderStatusInfo;
}
