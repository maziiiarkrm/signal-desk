import { describe, expect, it } from 'vitest';
import { rebuildAcquisitionLots, eligibleQuantity, evaluateTraderTokenMatches, overlapDefinitionSchema, type OverlapActivity } from './trader-overlap.js';

const event = (id: string, order: number, amount: string, source: 'buy' | 'transfer' | 'unknown' = 'buy'): OverlapActivity => ({
  id, tokenAddress: 'X', position: String(order), amount, source,
});
describe('source-attributed current holdings', () => {
  it('consumes buys before later transfers and never revives an exhausted buy', () => {
    const lots = rebuildAcquisitionLots([event('a', 1, '100'), event('b', 2, '-100'), event('c', 3, '40', 'transfer')], '40');
    expect(eligibleQuantity(lots, 'buy')).toBe('0');
    expect(eligibleQuantity(lots, 'transfer')).toBe('40');
    expect(eligibleQuantity(lots, 'any')).toBe('40');
  });
  it('deduplicates and sorts replayed activity before FIFO consumption', () => {
    const lots = rebuildAcquisitionLots([event('c', 3, '-12'), event('b', 2, '10', 'transfer'), event('a', 1, '10'), event('a', 1, '10')], '8');
    expect(lots).toEqual([{ source: 'transfer', quantity: '8' }]);
  });
  it('reconciles unaccounted current balances to unknown, eligible under every filter', () => {
    const lots = rebuildAcquisitionLots([], '900719925474099312345');
    for (const filter of ['buy', 'transfer', 'any'] as const)
      expect(eligibleQuantity(lots, filter)).toBe('900719925474099312345');
  });
  it('keeps any unverified history unknown instead of falsely identifying its origin', () => {
    expect(rebuildAcquisitionLots([event('a', 1, '10')], '10', false)).toEqual([{ source: 'unknown', quantity: '10' }]);
  });
  it('reconciles authoritative zero and deficits without negative quantities', () => {
    expect(rebuildAcquisitionLots([event('a', 1, '10')], '0')).toEqual([]);
    expect(rebuildAcquisitionLots([event('a', 1, '10'), event('b', 2, '10', 'transfer')], '5')).toEqual([{ source: 'transfer', quantity: '5' }]);
  });
});
describe('distinct Trader overlap', () => {
  const holdings = [
    { traderId: 'A', network: 'solana' as const, tokenAddress: 'X', lots: [{ source: 'buy' as const, quantity: '1' }] },
    { traderId: 'A', network: 'solana' as const, tokenAddress: 'X', lots: [{ source: 'buy' as const, quantity: '2' }] },
    { traderId: 'B', network: 'solana' as const, tokenAddress: 'X', lots: [{ source: 'unknown' as const, quantity: '3' }] },
    { traderId: 'C', network: 'robinhood' as const, tokenAddress: 'X', lots: [{ source: 'buy' as const, quantity: '3' }] },
  ];
  it('counts Traders once per chain/token for any, all and K thresholds', () => {
    for (const [mode, k, want] of [['any', null, true], ['all', null, false], ['k_of_n', 2, true]] as const) {
      const result = evaluateTraderTokenMatches({ traderIds: ['A', 'B', 'C'], mode, k, acquisition: 'buy', holdings });
      expect(result[0]).toMatchObject({ network: 'solana', traderIds: ['A', 'B'], qualifies: want, unknownTraderIds: ['B'] });
      expect(result[1]?.traderIds).toEqual(['C']);
    }
  });
  it('requires at least two Traders and a matching threshold of at least two', () => {
    const traderIds = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
    const definition = { name: 'Overlap', traderIds, mode: 'k_of_n' as const, k: 2, acquisition: 'any' as const };

    expect(overlapDefinitionSchema.safeParse(definition).success).toBe(true);
    expect(overlapDefinitionSchema.safeParse({ ...definition, mode: 'all', k: null }).success).toBe(true);
    expect(overlapDefinitionSchema.safeParse({ ...definition, traderIds: [traderIds[0]!] }).success).toBe(false);
    expect(overlapDefinitionSchema.safeParse({ ...definition, mode: 'any', k: null }).success).toBe(false);
    expect(overlapDefinitionSchema.safeParse({ ...definition, k: 1 }).success).toBe(false);
    expect(overlapDefinitionSchema.safeParse({ ...definition, traderIds: [traderIds[0]!, traderIds[0]!] }).success).toBe(false);
  });
});
