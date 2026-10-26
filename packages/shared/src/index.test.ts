import { describe, expect, it } from 'vitest';
import {
  normalizeWalletAddress,
  providerStatus,
  traderQuerySchema,
  walletAddressSchema,
} from './index.js';

describe('shared validation', () => {
  it('applies safe trader query defaults and bounds', () => {
    expect(traderQuerySchema.parse({})).toEqual({ limit: 25 });
    expect(traderQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it('accepts Solana and EVM addresses and rejects malformed identifiers', () => {
    expect(
      walletAddressSchema.safeParse('11111111111111111111111111111111').success,
    ).toBe(true);
    expect(walletAddressSchema.safeParse(`0x${'a'.repeat(40)}`).success).toBe(
      true,
    );
    expect(walletAddressSchema.safeParse('wallet with spaces').success).toBe(
      false,
    );
  });

  it('reports missing integrations honestly', () => {
    expect(providerStatus(false)).toBe('unconfigured');
  });

  it('normalizes EVM addresses while preserving case-sensitive Solana addresses', () => {
    expect(normalizeWalletAddress('evm', `0x${'Ab'.repeat(20)}`)).toBe(
      `0x${'ab'.repeat(20)}`,
    );
    const solana = '11111111111111111111111111111111';
    expect(normalizeWalletAddress('solana', solana)).toBe(solana);
    expect(() => normalizeWalletAddress('evm', 'not-an-address')).toThrow();
  });
});
