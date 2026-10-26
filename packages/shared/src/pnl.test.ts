/**
 * Unit tests for the FIFO PnL engine.
 *
 * Every test includes the hand-calculated expected values in a comment so the
 * arithmetic can be verified without running code.
 */

import { describe, expect, it } from 'vitest';
import { computePnl, type PnlTrade } from './pnl.js';

// Helpers ─────────────────────────────────────────────────────────────────────

function buy(
  id: string,
  amount: string,
  price: string | null,
  tradedAt: Date = new Date('2024-01-01T00:00:00Z'),
  fee?: string,
): PnlTrade {
  return {
    id,
    side: 'buy',
    tokenAddress: 'TOKEN',
    walletAddress: 'WALLET_A',
    amount,
    price,
    fee,
    tradedAt,
  };
}

function sell(
  id: string,
  amount: string,
  price: string | null,
  tradedAt: Date = new Date('2024-01-02T00:00:00Z'),
  fee?: string,
): PnlTrade {
  return {
    id,
    side: 'sell',
    tokenAddress: 'TOKEN',
    walletAddress: 'WALLET_A',
    amount,
    price,
    fee,
    tradedAt,
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('computePnl', () => {
  /**
   * Test 1: Buy then profitable sell
   *
   *  Buy  100 tokens @ $1.00  → lot { qty:100, cost:$1.00 }
   *  Sell 100 tokens @ $1.50  → PnL = (1.50 − 1.00) × 100 = $50
   *
   *  realizedPnl  = 50
   *  returnPct    = 50 / 100 × 100 = 50%
   *  remaining    = 0
   *  costBasis    = null (no remaining)
   *  winCount     = 1
   */
  it('buy then profitable sell produces positive realized PnL', () => {
    const result = computePnl([buy('b1', '100', '1'), sell('s1', '100', '1.5')]);
    expect(result.realizedPnl).toBe('50.00000000');
    expect(result.returnPct).toBe('50.0000');
    expect(result.remainingQuantity).toBe('0.000000000000000000');
    expect(result.costBasis).toBeNull();
    expect(result.unrealizedPnl).toBeNull();
    expect(result.tradeCount).toBe(2);
    expect(result.winCount).toBe(1);
    expect(result.lossCount).toBe(0);
    expect(result.dataQuality.completeness).toBe('complete');
    expect(result.dataQuality.issues).toHaveLength(0);
  });

  /**
   * Test 2: Buy then losing sell
   *
   *  Buy  100 @ $1.00  → lot { qty:100, cost:$1.00 }
   *  Sell 100 @ $0.70  → PnL = (0.70 − 1.00) × 100 = −$30
   *
   *  realizedPnl  = −30
   *  returnPct    = −30 / 100 × 100 = −30%
   *  winCount     = 0, lossCount = 1
   */
  it('buy then losing sell produces negative realized PnL', () => {
    const result = computePnl([buy('b1', '100', '1'), sell('s1', '100', '0.7')]);
    expect(result.realizedPnl).toBe('-30.00000000');
    expect(result.returnPct).toBe('-30.0000');
    expect(result.winCount).toBe(0);
    expect(result.lossCount).toBe(1);
    expect(result.dataQuality.completeness).toBe('complete');
  });

  /**
   * Test 3: Partial sell
   *
   *  Buy  100 @ $1.00  → lot { qty:100, cost:$1.00 }
   *  Sell  40 @ $1.50  → PnL = (1.50 − 1.00) × 40 = $20
   *                       remaining lot: qty=60, cost=$1.00
   *
   *  realizedPnl    = 20
   *  returnPct      = 20 / (40 × $1.00) × 100 = 20 / 40 × 100 = 50%
   *  remaining      = 60
   *  costBasis      = 60 × $1.00 = $60
   *  avgCostPerToken = $1.00
   */
  it('partial sell leaves remaining position with correct cost basis', () => {
    const result = computePnl([buy('b1', '100', '1'), sell('s1', '40', '1.5')]);
    expect(result.realizedPnl).toBe('20.00000000');
    expect(result.returnPct).toBe('50.0000');
    expect(result.remainingQuantity).toBe('60.000000000000000000');
    expect(result.costBasis).toBe('60.00000000');
    expect(result.avgCostPerToken).toBe('1.000000000000000000');
    expect(result.unrealizedPnl).toBeNull(); // no current price supplied
    expect(result.dataQuality.completeness).toBe('complete');
  });

  /**
   * Test 4: Multiple buys at different prices — FIFO order
   *
   *  Buy 1: 100 @ $1.00  → lot A { qty:100, cost:$1.00 }
   *  Buy 2: 100 @ $3.00  → lot B { qty:100, cost:$3.00 }
   *  Sell:  100 @ $2.00  → FIFO consumes lot A first
   *                         PnL = (2.00 − 1.00) × 100 = $100
   *                         lot B untouched: qty=100, cost=$3.00
   *
   *  realizedPnl    = 100
   *  returnPct      = 100 / (100 × $1.00) × 100 = 100%
   *  remaining      = 100
   *  costBasis      = 100 × $3.00 = $300
   *  avgCostPerToken = $3.00
   *  tradeCount     = 3, winCount = 1
   */
  it('multiple buys at different prices are consumed FIFO', () => {
    const result = computePnl([
      buy('b1', '100', '1', new Date('2024-01-01T00:00:00Z')),
      buy('b2', '100', '3', new Date('2024-01-01T01:00:00Z')),
      sell('s1', '100', '2', new Date('2024-01-02T00:00:00Z')),
    ]);
    expect(result.realizedPnl).toBe('100.00000000');
    expect(result.returnPct).toBe('100.0000');
    expect(result.remainingQuantity).toBe('100.000000000000000000');
    expect(result.costBasis).toBe('300.00000000');
    expect(result.avgCostPerToken).toBe('3.000000000000000000');
    expect(result.tradeCount).toBe(3);
    expect(result.winCount).toBe(1);
    expect(result.lossCount).toBe(0);
    expect(result.dataQuality.completeness).toBe('complete');
  });

  /**
   * Test 5: Transfer between wallets
   *
   *  Buy         100 @ $1.00  → lot { qty:100, cost:$1.00 }
   *  Transfer out 50 tokens   → deduct from lot without realizing PnL
   *                              remaining lot: qty=50, cost=$1.00
   *
   *  realizedPnl  = null (no sell trades)
   *  remaining    = 50
   *  costBasis    = 50 × $1.00 = $50
   *  issues       = ['has_transfers']
   *  completeness = 'partial'
   */
  it('transfer_out reduces remaining position without realizing PnL', () => {
    const transferOut: PnlTrade = {
      id: 't1',
      side: 'transfer_out',
      tokenAddress: 'TOKEN',
      walletAddress: 'WALLET_A',
      amount: '50',
      tradedAt: new Date('2024-01-01T12:00:00Z'),
    };
    const result = computePnl([
      buy('b1', '100', '1', new Date('2024-01-01T00:00:00Z')),
      transferOut,
    ]);
    expect(result.realizedPnl).toBeNull();
    expect(result.remainingQuantity).toBe('50.000000000000000000');
    expect(result.costBasis).toBe('50.00000000');
    expect(result.dataQuality.issues).toContain('has_transfers');
    expect(result.dataQuality.issues).not.toContain('incomplete_history');
    expect(result.dataQuality.completeness).toBe('partial');
  });

  /**
   * Test 6: Duplicate transaction
   *
   *  "b1" appears twice with identical data.
   *  After dedup: single buy 100 @ $1.00
   *
   *  remainingQuantity = 100 (not 200)
   *  costBasis         = $100
   *  tradeCount        = 1
   *  issues            = ['duplicates_removed']
   */
  it('duplicate trade id is silently dropped', () => {
    const trade = buy('b1', '100', '1');
    const result = computePnl([trade, trade]);
    expect(result.remainingQuantity).toBe('100.000000000000000000');
    expect(result.costBasis).toBe('100.00000000');
    expect(result.tradeCount).toBe(1);
    expect(result.dataQuality.issues).toContain('duplicates_removed');
    // Not treated as an error — completeness is still complete apart from dup flag.
    expect(result.realizedPnl).toBeNull();
    expect(result.dataQuality.issues).not.toContain('missing_cost_basis');
  });

  /**
   * Test 7: Missing cost basis
   *
   *  Buy  100 tokens, price = null  → lot { qty:100, cost:null }
   *  Sell 100 @ $1.50              → consumes lot with unknown cost
   *                                   realized PnL is unknowable
   *
   *  realizedPnl  = null
   *  winCount     = 0, lossCount = 0 (can't classify)
   *  remaining    = 0
   *  issues       = ['missing_cost_basis']
   */
  it('sell against a buy with unknown price leaves realized PnL null', () => {
    const result = computePnl([
      buy('b1', '100', null),
      sell('s1', '100', '1.5'),
    ]);
    expect(result.realizedPnl).toBeNull();
    expect(result.costBasis).toBeNull();
    expect(result.winCount).toBe(0);
    expect(result.lossCount).toBe(0);
    expect(result.tradeCount).toBe(2);
    expect(result.dataQuality.issues).toContain('missing_cost_basis');
    expect(result.dataQuality.completeness).toBe('partial');
  });

  /**
   * Test 8: Stale and missing current price
   *
   *  Buy 100 @ $1.00. No sells.
   *  a) currentPrice capturedAt = now − 25 h → stale_price
   *  b) no currentPrice supplied               → missing_current_price
   *
   *  In both cases unrealizedPnl = null.
   */
  it('stale price is rejected and raises stale_price issue', () => {
    const now = new Date('2024-06-01T12:00:00Z');
    const staleAt = new Date(now.getTime() - 25 * 60 * 60 * 1000); // 25 h ago
    const result = computePnl(
      [buy('b1', '100', '1')],
      { price: '1.5', source: 'test', capturedAt: staleAt },
      { now },
    );
    expect(result.unrealizedPnl).toBeNull();
    expect(result.dataQuality.issues).toContain('stale_price');
  });

  it('missing current price raises missing_current_price issue', () => {
    const result = computePnl([buy('b1', '100', '1')], null);
    expect(result.unrealizedPnl).toBeNull();
    expect(result.dataQuality.issues).toContain('missing_current_price');
  });

  /**
   * Test 9: Fee-inclusive calculation
   *
   *  Buy  100 @ $1.00, buy fee = $0   → costPerToken = $1.00
   *  Sell 100 @ $1.20, sell fee = $5
   *    netPricePerToken = 1.20 − 5/100 = 1.20 − 0.05 = $1.15
   *    PnL = (1.15 − 1.00) × 100 = $15
   *
   *  realizedPnl  = 15
   *  returnPct    = 15 / (1.00 × 100) × 100 = 15%
   *  winCount     = 1
   */
  it('sell fee is deducted from gross proceeds when computing realized PnL', () => {
    const result = computePnl([
      buy('b1', '100', '1'),
      sell('s1', '100', '1.2', new Date('2024-01-02T00:00:00Z'), '5'),
    ]);
    expect(result.realizedPnl).toBe('15.00000000');
    expect(result.returnPct).toBe('15.0000');
    expect(result.winCount).toBe(1);
    expect(result.dataQuality.completeness).toBe('complete');
  });

  /**
   * Test 9b: Buy fee is folded into cost basis
   *
   *  Buy 200 @ $1.00, buy fee = $20
   *    costPerToken = (1.00 × 200 + 20) / 200 = 220 / 200 = $1.10
   *  Sell 200 @ $1.50, no sell fee
   *    PnL = (1.50 − 1.10) × 200 = $80
   *
   *  realizedPnl  = 80
   *  returnPct    = 80 / (1.10 × 200) × 100 = 80 / 220 × 100 ≈ 36.3636%
   */
  it('buy fee is added to cost basis', () => {
    const result = computePnl([
      buy('b1', '200', '1', new Date('2024-01-01T00:00:00Z'), '20'),
      sell('s1', '200', '1.5', new Date('2024-01-02T00:00:00Z')),
    ]);
    expect(result.realizedPnl).toBe('80.00000000');
    // returnPct = 80 / 220 * 100 = 36.3636...
    expect(result.returnPct).toBe('36.3636');
    expect(result.winCount).toBe(1);
  });

  /**
   * Test 10: Incomplete historical coverage
   *
   *  Sell 100 @ $2.00 with no prior buy recorded.
   *  The sell consumes 0 available lots.
   *
   *  realizedPnl  = null (no lots had known cost)
   *  remaining    = 0
   *  tradeCount   = 1 (the sell)
   *  winCount     = 0, lossCount = 0
   *  issues       = ['incomplete_history']
   */
  it('sell with no prior buy flags incomplete_history and leaves realized PnL null', () => {
    const result = computePnl([sell('s1', '100', '2')]);
    expect(result.realizedPnl).toBeNull();
    expect(result.remainingQuantity).toBe('0.000000000000000000');
    expect(result.tradeCount).toBe(1);
    expect(result.winCount).toBe(0);
    expect(result.lossCount).toBe(0);
    expect(result.dataQuality.issues).toContain('incomplete_history');
    expect(result.dataQuality.completeness).toBe('partial');
  });

  // ── Unrealized PnL with valid current price ──────────────────────────────

  /**
   * Buy 100 @ $1.00. Current price = $1.30, captured 1 h ago (fresh).
   *
   *  markValue      = 1.30 × 100 = $130
   *  costBasis      = $100
   *  unrealizedPnl  = 130 − 100 = $30
   */
  it('valid current price produces unrealized PnL', () => {
    const now = new Date('2024-06-01T12:00:00Z');
    const freshAt = new Date(now.getTime() - 60 * 60 * 1000); // 1 h ago
    const result = computePnl(
      [buy('b1', '100', '1')],
      { price: '1.3', source: 'test', capturedAt: freshAt },
      { now },
    );
    expect(result.unrealizedPnl).toBe('30.00000000');
    expect(result.dataQuality.completeness).toBe('complete');
    expect(result.dataQuality.issues).toHaveLength(0);
  });

  // ── computePnlByToken groups correctly ───────────────────────────────────

  it('computePnlByToken returns one result per token', async () => {
    const { computePnlByToken } = await import('./pnl.js');
    const trades: PnlTrade[] = [
      { ...buy('a', '10', '1'), tokenAddress: 'AAA' },
      { ...buy('b', '20', '2'), tokenAddress: 'BBB' },
    ];
    const results = computePnlByToken(trades);
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.tokenAddress).sort()).toEqual(['AAA', 'BBB']);
  });
});
