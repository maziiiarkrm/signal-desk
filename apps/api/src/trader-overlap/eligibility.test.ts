import { describe, expect, it } from 'vitest';
import { canEnableTraderOverlapAlert } from './eligibility.js';

describe('Trader overlap re-enable eligibility', () => {
  it('requires two Traders and a shared-holder threshold', () => {
    expect(canEnableTraderOverlapAlert({ mode: 'all', k: null, traderCount: 2 })).toBe(true);
    expect(canEnableTraderOverlapAlert({ mode: 'k_of_n', k: 2, traderCount: 2 })).toBe(true);
    expect(canEnableTraderOverlapAlert({ mode: 'any', k: null, traderCount: 2 })).toBe(false);
    expect(canEnableTraderOverlapAlert({ mode: 'k_of_n', k: 1, traderCount: 2 })).toBe(false);
    expect(canEnableTraderOverlapAlert({ mode: 'all', k: null, traderCount: 1 })).toBe(false);
  });
});
