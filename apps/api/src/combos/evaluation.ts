export type ComboThresholdMode = 'any' | 'all' | 'k_of_n';
export type ComboNetwork = 'solana' | 'robinhood';

export interface ComboThreshold {
  mode: ComboThresholdMode;
  k?: number | null;
}

export interface ComboEvaluationHolder {
  id: string;
  kind: 'person' | 'wallet';
  wallets: Array<{ id: string; network: ComboNetwork }>;
}

export interface ComboEvaluationCoin {
  id: string;
  network: ComboNetwork;
}

export interface ComboWalletObservation {
  walletId: string;
  observedAt: Date | string | null;
  holdingsStatus: string | null;
  heldCoinIds: string[];
}

export interface ComboEvaluationInput {
  holders: ComboEvaluationHolder[];
  coins: ComboEvaluationCoin[];
  holderThreshold: ComboThreshold;
  coinThreshold: ComboThreshold;
  observations: ComboWalletObservation[];
  now?: Date;
  freshnessMs?: number;
}

export interface ComboEvaluationResult {
  status: 'determinate' | 'indeterminate';
  reason: 'stale_or_unavailable_holdings' | null;
  qualifies: boolean | null;
  matchedCoinCount: number;
  matchCounts: Array<{
    coinId: string;
    matchedHolders: number;
    requiredHolders: number;
    qualifies: boolean;
  }>;
  lastFreshObservationAt: Date | null;
}

export function thresholdCount(
  threshold: ComboThreshold,
  memberCount: number,
): number {
  if (memberCount < 1) throw new Error('THRESHOLD_EMPTY_SET');
  if (threshold.mode === 'any') {
    if (threshold.k != null) throw new Error('THRESHOLD_K_NOT_ALLOWED');
    return 1;
  }
  if (threshold.mode === 'all') {
    if (threshold.k != null) throw new Error('THRESHOLD_K_NOT_ALLOWED');
    return memberCount;
  }
  if (
    !Number.isInteger(threshold.k) ||
    threshold.k! < 1 ||
    threshold.k! > memberCount
  )
    throw new Error('THRESHOLD_K_OUT_OF_RANGE');
  return threshold.k!;
}

export function evaluateCombo(
  input: ComboEvaluationInput,
): ComboEvaluationResult {
  const now = input.now ?? new Date();
  const freshnessMs = input.freshnessMs ?? 15 * 60_000;
  const observationByWallet = new Map(
    input.observations.map((observation) => [
      observation.walletId,
      observation,
    ]),
  );
  const holderThreshold = thresholdCount(
    input.holderThreshold,
    input.holders.length,
  );
  const coinThreshold = thresholdCount(input.coinThreshold, input.coins.length);
  const requiredObservationWalletIds = new Set<string>();

  for (const coin of input.coins) {
    for (const holder of input.holders) {
      for (const wallet of holder.wallets) {
        if (wallet.network === coin.network)
          requiredObservationWalletIds.add(wallet.id);
      }
    }
  }

  let lastFreshObservationAt: Date | null = null;
  for (const walletId of requiredObservationWalletIds) {
    const observation = observationByWallet.get(walletId);
    const observedAt = observation?.observedAt
      ? new Date(observation.observedAt)
      : null;
    if (
      !observation ||
      observation.holdingsStatus !== 'supported' ||
      !observedAt ||
      Number.isNaN(observedAt.getTime()) ||
      observedAt.getTime() > now.getTime() ||
      now.getTime() - observedAt.getTime() > freshnessMs
    )
      return {
        status: 'indeterminate',
        reason: 'stale_or_unavailable_holdings',
        qualifies: null,
        matchedCoinCount: 0,
        matchCounts: [],
        lastFreshObservationAt,
      };
    if (
      lastFreshObservationAt === null ||
      observedAt.getTime() < lastFreshObservationAt.getTime()
    )
      lastFreshObservationAt = observedAt;
  }

  const matchCounts = input.coins.map((coin) => {
    const matchedHolders = input.holders.filter((holder) => {
      const sameNetworkWallets = holder.wallets.filter(
        (wallet) => wallet.network === coin.network,
      );
      return sameNetworkWallets.some((wallet) =>
        observationByWallet.get(wallet.id)?.heldCoinIds.includes(coin.id),
      );
    }).length;
    return {
      coinId: coin.id,
      matchedHolders,
      requiredHolders: holderThreshold,
      qualifies: matchedHolders >= holderThreshold,
    };
  });
  const matchedCoinCount = matchCounts.filter((item) => item.qualifies).length;

  return {
    status: 'determinate',
    reason: null,
    qualifies: matchedCoinCount >= coinThreshold,
    matchedCoinCount,
    matchCounts,
    lastFreshObservationAt,
  };
}
