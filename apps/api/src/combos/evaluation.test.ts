import { describe, expect, it } from 'vitest';
import {
  evaluateCombo,
  thresholdCount,
  type ComboEvaluationInput,
} from './evaluation.js';

const now = new Date('2026-10-31T12:00:00.000Z');

function input(
  overrides: Partial<ComboEvaluationInput> = {},
): ComboEvaluationInput {
  return {
    holders: [
      {
        id: 'person-1',
        kind: 'person',
        wallets: [
          { id: 'p-sol-a', network: 'solana' },
          { id: 'p-sol-b', network: 'solana' },
          { id: 'p-rh', network: 'robinhood' },
        ],
      },
      {
        id: 'wallet-1',
        kind: 'wallet',
        wallets: [{ id: 'standalone-sol', network: 'solana' }],
      },
      {
        id: 'person-2',
        kind: 'person',
        wallets: [{ id: 'p2-sol', network: 'solana' }],
      },
    ],
    coins: [
      { id: 'coin-sol', network: 'solana' },
      { id: 'coin-rh', network: 'robinhood' },
    ],
    holderThreshold: { mode: 'any' },
    coinThreshold: { mode: 'any' },
    observations: [
      {
        walletId: 'p-sol-a',
        observedAt: now,
        holdingsStatus: 'supported',
        heldCoinIds: ['coin-sol'],
      },
      {
        walletId: 'p-sol-b',
        observedAt: now,
        holdingsStatus: 'supported',
        heldCoinIds: ['coin-sol'],
      },
      {
        walletId: 'p-rh',
        observedAt: now,
        holdingsStatus: 'supported',
        heldCoinIds: ['coin-rh'],
      },
      {
        walletId: 'standalone-sol',
        observedAt: now,
        holdingsStatus: 'supported',
        heldCoinIds: ['coin-sol'],
      },
      {
        walletId: 'p2-sol',
        observedAt: now,
        holdingsStatus: 'supported',
        heldCoinIds: [],
      },
    ],
    now,
    ...overrides,
  };
}

describe('combo evaluation', () => {
  it('supports ANY, ALL, and K-of-N on both independent axes', () => {
    const allAny = evaluateCombo(
      input({
        holderThreshold: { mode: 'all' },
        coinThreshold: { mode: 'any' },
      }),
    );
    expect(allAny.matchCounts).toEqual([
      {
        coinId: 'coin-sol',
        matchedHolders: 2,
        requiredHolders: 3,
        qualifies: false,
      },
      {
        coinId: 'coin-rh',
        matchedHolders: 1,
        requiredHolders: 3,
        qualifies: false,
      },
    ]);
    expect(allAny.qualifies).toBe(false);

    const kOfN = evaluateCombo(
      input({
        holderThreshold: { mode: 'k_of_n', k: 2 },
        coinThreshold: { mode: 'k_of_n', k: 1 },
      }),
    );
    expect(kOfN.matchedCoinCount).toBe(1);
    expect(kOfN.qualifies).toBe(true);

    const anyAll = evaluateCombo(
      input({
        holderThreshold: { mode: 'any' },
        coinThreshold: { mode: 'all' },
      }),
    );
    expect(anyAll.matchedCoinCount).toBe(2);
    expect(anyAll.qualifies).toBe(true);
  });

  it('counts a person once even when multiple same-network wallets hold a coin', () => {
    const result = evaluateCombo(input());
    expect(result.matchCounts[0]?.matchedHolders).toBe(2);
    expect(result.matchCounts[1]?.matchedHolders).toBe(1);
  });

  it('filters wallet matches by the coin network', () => {
    const result = evaluateCombo(
      input({
        observations: [
          {
            walletId: 'p-sol-a',
            observedAt: now,
            holdingsStatus: 'supported',
            heldCoinIds: ['coin-rh'],
          },
          {
            walletId: 'p-sol-b',
            observedAt: now,
            holdingsStatus: 'supported',
            heldCoinIds: [],
          },
          {
            walletId: 'p-rh',
            observedAt: now,
            holdingsStatus: 'supported',
            heldCoinIds: [],
          },
          {
            walletId: 'standalone-sol',
            observedAt: now,
            holdingsStatus: 'supported',
            heldCoinIds: [],
          },
          {
            walletId: 'p2-sol',
            observedAt: now,
            holdingsStatus: 'supported',
            heldCoinIds: [],
          },
        ],
      }),
    );
    expect(result.matchCounts.map((item) => item.matchedHolders)).toEqual([
      0, 0,
    ]);
  });

  it('marks unavailable, partial, future, and older-than-15-minute observations indeterminate', () => {
    const observations = input().observations;
    for (const update of [
      { walletId: 'p-sol-a', holdingsStatus: 'unavailable', observedAt: now },
      { walletId: 'p-sol-a', holdingsStatus: 'partial', observedAt: now },
      {
        walletId: 'p-sol-a',
        holdingsStatus: 'supported',
        observedAt: new Date(now.getTime() + 1),
      },
      {
        walletId: 'p-sol-a',
        holdingsStatus: 'supported',
        observedAt: new Date(now.getTime() - 15 * 60_000 - 1),
      },
    ]) {
      const result = evaluateCombo(
        input({
          observations: observations.map((observation) =>
            observation.walletId === update.walletId
              ? { ...observation, ...update }
              : observation,
          ),
        }),
      );
      expect(result).toMatchObject({
        status: 'indeterminate',
        reason: 'stale_or_unavailable_holdings',
        qualifies: null,
      });
    }
  });

  it('accepts a holdings observation exactly 15 minutes old', () => {
    const result = evaluateCombo(
      input({
        observations: input().observations.map((observation) =>
          observation.walletId === 'p-sol-a'
            ? {
                ...observation,
                observedAt: new Date(now.getTime() - 15 * 60_000),
              }
            : observation,
        ),
      }),
    );
    expect(result.status).toBe('determinate');
  });

  it('validates K against the current non-empty set size without silently changing it', () => {
    expect(thresholdCount({ mode: 'k_of_n', k: 3 }, 5)).toBe(3);
    expect(() => thresholdCount({ mode: 'k_of_n', k: 0 }, 5)).toThrow(
      'THRESHOLD_K_OUT_OF_RANGE',
    );
    expect(() => thresholdCount({ mode: 'k_of_n', k: 6 }, 5)).toThrow(
      'THRESHOLD_K_OUT_OF_RANGE',
    );
    expect(() => thresholdCount({ mode: 'any' }, 0)).toThrow(
      'THRESHOLD_EMPTY_SET',
    );
  });
});
