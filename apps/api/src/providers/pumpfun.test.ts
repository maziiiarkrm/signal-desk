import { describe, it, expect } from 'vitest';
import { isSolanaAddress } from './pumpfun.js';

describe('isSolanaAddress', () => {
  it('accepts a valid Solana wallet address', () => {
    expect(isSolanaAddress('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin')).toBe(true);
  });

  it('accepts a well-known mint address', () => {
    // Wrapped SOL
    expect(isSolanaAddress('So11111111111111111111111111111111111111112')).toBe(true);
  });

  it('accepts a 32-character address', () => {
    expect(isSolanaAddress('1'.repeat(32))).toBe(true);
  });

  it('rejects a string that is too short', () => {
    expect(isSolanaAddress('abc')).toBe(false);
  });

  it('rejects an EVM hex address', () => {
    expect(isSolanaAddress('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe(false);
  });

  it('rejects a plain username', () => {
    expect(isSolanaAddress('trader_bob')).toBe(false);
  });

  it('rejects an empty string', () => {
    expect(isSolanaAddress('')).toBe(false);
  });

  it('strips surrounding whitespace before checking', () => {
    expect(isSolanaAddress('  9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin  ')).toBe(true);
  });

  it('rejects an address that is too long', () => {
    expect(isSolanaAddress('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin1extra')).toBe(false);
  });
});
