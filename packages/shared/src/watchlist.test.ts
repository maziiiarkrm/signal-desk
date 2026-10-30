import { describe, expect, it } from 'vitest';
import { normalizeWatchlistAddress } from './index.js';

describe('watchlist address normalization', () => {
  it('accepts a valid Solana public key without changing case', () => {
    const mint = 'So11111111111111111111111111111111111111112';
    expect(normalizeWatchlistAddress('solana', mint)).toBe(mint);
  });

  it('rejects base58-looking Solana addresses that do not decode to 32 bytes', () => {
    expect(() => normalizeWatchlistAddress('solana', '1'.repeat(31))).toThrow(
      'valid 32-byte Solana address',
    );
    expect(() => normalizeWatchlistAddress('solana', '0'.repeat(32))).toThrow(
      'valid 32-byte Solana address',
    );
  });

  it('normalizes Robinhood Chain EVM addresses to lowercase', () => {
    const mixedCase = `0x${'Ab'.repeat(20)}`;
    expect(normalizeWatchlistAddress('robinhood', mixedCase)).toBe(
      mixedCase.toLowerCase(),
    );
  });

  it('rejects malformed Robinhood Chain addresses', () => {
    expect(() => normalizeWatchlistAddress('robinhood', '0x1234')).toThrow(
      'valid Robinhood Chain address',
    );
  });
});
