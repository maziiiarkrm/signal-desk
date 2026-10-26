/**
 * FIFO cost-basis PnL engine.
 *
 * Deterministic, pure module with no database or HTTP dependencies.
 * All monetary arithmetic uses decimal.js to avoid floating-point errors.
 *
 * Cost-basis method: FIFO (First-In, First-Out).
 * - Buy trades add a lot to the FIFO queue. If a buy fee is supplied it is
 *   folded into the cost-per-token: costPerToken = (price × amount + fee) / amount.
 * - Sell trades consume the oldest lots first. If a sell fee is supplied it is
 *   deducted from gross proceeds: netPricePerToken = price − fee / amount.
 *   Realized PnL for each consumed lot = (netPricePerToken − lot.costPerToken) × consumed.
 * - Transfer events adjust remaining quantity without realizing PnL and raise
 *   data-quality flags.
 * - Other/unknown events are recorded but do not affect cost lots.
 *
 * A price or cost basis that cannot be established remains null, not zero.
 * Win rate = sells with realized PnL > 0 / total sells with fully-known cost basis.
 */

import Decimal from 'decimal.js';

Decimal.set({ precision: 38, rounding: Decimal.ROUND_HALF_EVEN });

// ── Input types ──────────────────────────────────────────────────────────────

/** Classified trade side. Providers may report additional values (e.g. 'swap');
 *  the ingestion layer is responsible for mapping those before calling computePnl. */
export type TradeSide = 'buy' | 'sell' | 'transfer_in' | 'transfer_out' | 'other';

export interface PnlTrade {
  /** Stable deduplication key (e.g. externalId). Duplicate ids are silently dropped. */
  id: string;
  side: TradeSide;
  tokenAddress: string;
  walletAddress: string;
  /** Token quantity as a decimal string. Must be positive. */
  amount: string;
  /** USD price per token at execution time. null = unknown. */
  price?: string | null;
  /** Total fee paid on this trade in USD. null = none or unknown. */
  fee?: string | null;
  tradedAt: Date;
}

export interface CurrentPrice {
  /** USD price per token. */
  price: string;
  source: string;
  capturedAt: Date;
}

export interface PnlOptions {
  /** Prices older than this are considered stale and rejected. Default: 24 h. */
  stalePriceThresholdMs?: number;
  /** Wall-clock reference for staleness checks. Default: Date.now(). */
  now?: Date;
}

// ── Output types ─────────────────────────────────────────────────────────────

export type DataQualityIssue =
  | 'missing_cost_basis'     // ≥1 lot had unknown price on acquisition
  | 'missing_current_price'  // no current price supplied for unrealized PnL
  | 'stale_price'            // current price is older than stalePriceThresholdMs
  | 'has_transfers'          // ≥1 transfer_in or transfer_out event present
  | 'incomplete_history'     // a sell/transfer consumed more than available lots
  | 'duplicates_removed';    // ≥1 trade had a duplicate id and was dropped

export interface DataQuality {
  /** complete: no issues; partial: some data missing; estimated: approximations made */
  completeness: 'complete' | 'partial' | 'estimated';
  issues: DataQualityIssue[];
  /**
   * Human-readable calculation methodology statement included in every response.
   *
   * FIFO (First-In, First-Out): buy costs are tracked per lot in acquisition order.
   * Each sell consumes the oldest lots first. Realized PnL = Σ (netSellPricePerToken −
   * lotCostPerToken) × consumed. Buy fees are added to cost basis; sell fees are
   * deducted from gross proceeds. Win rate = sells with realized PnL > 0 /
   * total sells with fully-known cost basis.
   */
  methodology: string;
}

export interface PnlResult {
  tokenAddress: string;
  /** Remaining token quantity after all buys, sells, and transfers. Decimal string. */
  remainingQuantity: string;
  /** Total USD cost of the remaining position. null if cost basis is unknown. */
  costBasis: string | null;
  /** costBasis / remainingQuantity. null if no remaining position or cost unknown. */
  avgCostPerToken: string | null;
  /**
   * Accumulated realized PnL from sells with fully-known cost basis. null if no
   * qualifying sell trades. Does not include sells where any consumed lot had an
   * unknown cost basis (those are counted in dataQuality.issues).
   */
  realizedPnl: string | null;
  /** Unrealized PnL = markValue − costBasis. null if no remaining position, cost unknown, or no valid price. */
  unrealizedPnl: string | null;
  /** realizedPnl / totalConsumedCost × 100. null if denominator is zero or unknown. */
  returnPct: string | null;
  /** Number of buy + sell trades (transfers and other are excluded). */
  tradeCount: number;
  /** Sells where realized PnL > 0 (cost basis was fully known). */
  winCount: number;
  /** Sells where realized PnL ≤ 0 (cost basis was fully known). */
  lossCount: number;
  dataQuality: DataQuality;
}

// ── Internal ─────────────────────────────────────────────────────────────────

interface CostLot {
  quantity: Decimal;
  /** null = acquired without a known price (transfer_in or buy with missing price). */
  costPerToken: Decimal | null;
  acquiredAt: Date;
}

const METHODOLOGY =
  'FIFO (First-In, First-Out) cost basis. ' +
  'Buy costs are tracked per lot in acquisition order. ' +
  'Each sell consumes the oldest lots first. ' +
  'Realized PnL = Σ (netSellPricePerToken − lotCostPerToken) × consumed. ' +
  'Buy fees are folded into cost basis; sell fees are deducted from gross proceeds. ' +
  'A price or cost basis that cannot be established is reported as null, not zero. ' +
  'Win rate = sells with positive realized PnL / total sells with fully-known cost basis.';

const DEFAULT_STALE_MS = 24 * 60 * 60 * 1000;

// ── Engine ───────────────────────────────────────────────────────────────────

/**
 * Compute PnL for a single token across a list of trades.
 *
 * All input trades should share the same tokenAddress. Mixed tokens are not an
 * error but the result's tokenAddress will be that of the first non-transfer trade
 * (or the first trade overall), and cross-token lot matching produces nonsense.
 *
 * Returns a deterministic result for a fixed input; safe to call repeatedly.
 */
export function computePnl(
  trades: PnlTrade[],
  currentPrice?: CurrentPrice | null,
  opts: PnlOptions = {},
): PnlResult {
  const stalePriceMs = opts.stalePriceThresholdMs ?? DEFAULT_STALE_MS;
  const now = opts.now ?? new Date();

  // ── 1. Deduplicate by id ──────────────────────────────────────────────────
  const seen = new Set<string>();
  let dupsRemovedCount = 0;
  const unique: PnlTrade[] = [];
  for (const t of trades) {
    if (seen.has(t.id)) {
      dupsRemovedCount++;
    } else {
      seen.add(t.id);
      unique.push(t);
    }
  }

  // ── 2. Sort ascending by tradedAt, then by id for a stable order ──────────
  const sorted = [...unique].sort((a, b) => {
    const dt = a.tradedAt.getTime() - b.tradedAt.getTime();
    if (dt !== 0) return dt;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const tokenAddress =
    sorted.find((t) => t.side === 'buy' || t.side === 'sell')?.tokenAddress ??
    sorted[0]?.tokenAddress ??
    '';

  // ── 3. FIFO processing ────────────────────────────────────────────────────
  const lots: CostLot[] = [];
  const issues = new Set<DataQualityIssue>();

  let realizedPnlAccum = new Decimal(0);
  let consumedCostAccum = new Decimal(0);
  let sellsWithKnownCost = 0;
  let tradeCount = 0;
  let winCount = 0;
  let lossCount = 0;

  for (const trade of sorted) {
    const amount = new Decimal(trade.amount);
    if (amount.lte(0)) continue;

    if (trade.side === 'buy') {
      tradeCount++;
      const rawPrice = trade.price != null ? new Decimal(trade.price) : null;
      const fee = trade.fee != null ? new Decimal(trade.fee) : new Decimal(0);

      let costPerToken: Decimal | null = null;
      if (rawPrice !== null) {
        // costPerToken = (price × amount + fee) / amount
        costPerToken = rawPrice.mul(amount).add(fee).div(amount);
      } else {
        issues.add('missing_cost_basis');
      }
      lots.push({ quantity: amount, costPerToken, acquiredAt: trade.tradedAt });
    } else if (trade.side === 'sell') {
      tradeCount++;
      const rawPrice = trade.price != null ? new Decimal(trade.price) : null;
      const fee = trade.fee != null ? new Decimal(trade.fee) : new Decimal(0);

      // netPricePerToken = price − fee / amount
      const netPricePerToken =
        rawPrice !== null ? rawPrice.sub(fee.div(amount)) : null;

      let remaining = amount;
      let sellPnl = new Decimal(0);
      let sellConsumedCost = new Decimal(0);
      let allKnown = true;

      while (remaining.gt(0)) {
        if (lots.length === 0) {
          issues.add('incomplete_history');
          allKnown = false;
          break;
        }
        // lots.length > 0 guaranteed by the loop guard above
        const lot = lots[0]!;
        const consume = Decimal.min(lot.quantity, remaining);

        if (lot.costPerToken !== null && netPricePerToken !== null) {
          sellPnl = sellPnl.add(
            netPricePerToken.sub(lot.costPerToken).mul(consume),
          );
          sellConsumedCost = sellConsumedCost.add(lot.costPerToken.mul(consume));
        } else {
          allKnown = false;
          issues.add('missing_cost_basis');
        }

        lot.quantity = lot.quantity.sub(consume);
        remaining = remaining.sub(consume);
        if (lot.quantity.isZero()) lots.shift();
      }

      if (allKnown && netPricePerToken !== null) {
        realizedPnlAccum = realizedPnlAccum.add(sellPnl);
        consumedCostAccum = consumedCostAccum.add(sellConsumedCost);
        sellsWithKnownCost++;
        if (sellPnl.gt(0)) winCount++;
        else lossCount++;
      }
    } else if (trade.side === 'transfer_in') {
      issues.add('has_transfers');
      // Add to position with unknown cost basis.
      lots.push({ quantity: amount, costPerToken: null, acquiredAt: trade.tradedAt });
    } else if (trade.side === 'transfer_out') {
      issues.add('has_transfers');
      let remaining = amount;
      while (remaining.gt(0) && lots.length > 0) {
        // lots.length > 0 guaranteed by the loop condition
        const lot = lots[0]!;
        const consume = Decimal.min(lot.quantity, remaining);
        lot.quantity = lot.quantity.sub(consume);
        remaining = remaining.sub(consume);
        if (lot.quantity.isZero()) lots.shift();
      }
      if (remaining.gt(0)) issues.add('incomplete_history');
    }
    // 'other': no lot effect, no tradeCount increment
  }

  if (dupsRemovedCount > 0) issues.add('duplicates_removed');

  // ── 4. Remaining position ─────────────────────────────────────────────────
  const remainingQuantity = lots.reduce(
    (sum, lot) => sum.add(lot.quantity),
    new Decimal(0),
  );

  let costBasis: string | null = null;
  let avgCostPerToken: string | null = null;

  if (remainingQuantity.gt(0)) {
    const hasUnknownLot = lots.some((l) => l.costPerToken === null);
    if (!hasUnknownLot) {
      const totalCost = lots.reduce(
        (sum, l) => sum.add(l.costPerToken!.mul(l.quantity)),
        new Decimal(0),
      );
      costBasis = totalCost.toFixed(8);
      avgCostPerToken = totalCost.div(remainingQuantity).toFixed(18);
    } else {
      issues.add('missing_cost_basis');
    }
  }

  // ── 5. Unrealized PnL ────────────────────────────────────────────────────
  let unrealizedPnl: string | null = null;
  if (remainingQuantity.gt(0)) {
    if (!currentPrice) {
      issues.add('missing_current_price');
    } else {
      const ageMs = now.getTime() - currentPrice.capturedAt.getTime();
      if (ageMs > stalePriceMs) {
        issues.add('stale_price');
      } else if (costBasis !== null) {
        const markValue = new Decimal(currentPrice.price).mul(remainingQuantity);
        unrealizedPnl = markValue
          .sub(new Decimal(costBasis))
          .toFixed(8);
      }
    }
  }

  // ── 6. Realized PnL and return % ─────────────────────────────────────────
  const realizedPnl =
    sellsWithKnownCost > 0
      ? realizedPnlAccum.toFixed(8)
      : null;

  let returnPct: string | null = null;
  if (sellsWithKnownCost > 0 && consumedCostAccum.gt(0)) {
    returnPct = realizedPnlAccum
      .div(consumedCostAccum)
      .mul(100)
      .toFixed(4);
  }

  // ── 7. Data quality ───────────────────────────────────────────────────────
  const issuesList = [...issues];
  // completeness reflects realized-PnL and cost-basis quality only.
  // missing_current_price and stale_price affect unrealized PnL, which is
  // surfaced separately; they do not degrade the realized-PnL completeness.
  const realizedQualityBlockers: DataQualityIssue[] = [
    'missing_cost_basis',
    'incomplete_history',
    'has_transfers',
  ];
  const completeness: DataQuality['completeness'] =
    issuesList.every(
      (i) => i === 'duplicates_removed' || !realizedQualityBlockers.includes(i),
    )
      ? 'complete'
      : 'partial';

  return {
    tokenAddress,
    remainingQuantity: remainingQuantity.toFixed(18),
    costBasis,
    avgCostPerToken,
    realizedPnl,
    unrealizedPnl,
    returnPct,
    tradeCount,
    winCount,
    lossCount,
    dataQuality: { completeness, issues: issuesList, methodology: METHODOLOGY },
  };
}

/**
 * Convenience wrapper: groups trades by tokenAddress and calls computePnl once
 * per token. currentPrices is keyed by tokenAddress.
 */
export function computePnlByToken(
  trades: PnlTrade[],
  currentPrices: Map<string, CurrentPrice> = new Map(),
  opts: PnlOptions = {},
): PnlResult[] {
  const grouped = new Map<string, PnlTrade[]>();
  for (const t of trades) {
    const bucket = grouped.get(t.tokenAddress) ?? [];
    bucket.push(t);
    grouped.set(t.tokenAddress, bucket);
  }
  return [...grouped.entries()].map(([addr, tokenTrades]) =>
    computePnl(tokenTrades, currentPrices.get(addr) ?? null, opts),
  );
}
