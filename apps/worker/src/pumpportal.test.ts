import { describe, expect, it } from 'vitest';
import {
  classifyPumpPortalMessage,
  isPumpPortalConfigured,
  PumpPortalStreamProvider,
} from './pumpportal.js';

// ── Fixtures ─────────────────────────────────────────────────────────────────
// All fixtures represent observed API event shapes.
// Event schemas are @unverified against official PumpPortal documentation.

const NEW_TOKEN_FIXTURE = {
  signature: 'sig-create-abc',
  mint: 'NewTokenMintAddress11111111111111111111111',
  traderPublicKey: 'CreatorWalletAddress1111111111111111111111',
  txType: 'create',
  initialBuy: 10_000,
  solAmount: 0.5,
  tokenAmount: 1_000_000_000,
  marketCapSol: 30,
  name: 'Pump Coin',
  symbol: 'PUMP',
  uri: 'https://ipfs.io/some-metadata',
  bondingCurveKey: 'BondingCurveKey1111111111111111111111111',
  vTokensInBondingCurve: 990_000_000,
  vSolInBondingCurve: 29.5,
  pool: 'pump',
};

const BUY_TRADE_FIXTURE = {
  signature: 'sig-buy-xyz',
  mint: 'TradeTokenMintAddress1111111111111111111111',
  traderPublicKey: 'BuyerWalletAddress111111111111111111111111',
  txType: 'buy',
  tokenAmount: 250_000,
  solAmount: 1.2,
  newTokenBalance: 250_000,
  marketCapSol: 45,
  bondingCurveKey: 'BondingCurveKey1111111111111111111111111',
  vTokensInBondingCurve: 750_000,
  vSolInBondingCurve: 46.2,
};

const SELL_TRADE_FIXTURE = {
  signature: 'sig-sell-qrs',
  mint: 'TradeTokenMintAddress1111111111111111111111',
  traderPublicKey: 'SellerWalletAddress111111111111111111111',
  txType: 'sell',
  tokenAmount: 100_000,
  solAmount: 0.48,
  newTokenBalance: 150_000,
  marketCapSol: 40,
  bondingCurveKey: 'BondingCurveKey1111111111111111111111111',
  vTokensInBondingCurve: 850_000,
  vSolInBondingCurve: 40.48,
};

const MIGRATION_FIXTURE = {
  signature: 'sig-migrate-lmn',
  mint: 'MigratedTokenMintAddress111111111111111111',
  pool: 'raydium',
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe('classifyPumpPortalMessage', () => {
  it('classifies a new token creation event', () => {
    const event = classifyPumpPortalMessage(NEW_TOKEN_FIXTURE);
    expect(event).not.toBeNull();
    expect(event?.type).toBe('new_token');
    expect(event?.tokenAddress).toBe('NewTokenMintAddress11111111111111111111111');
    expect(event?.tokenName).toBe('Pump Coin');
    expect(event?.tokenSymbol).toBe('PUMP');
    expect(event?.walletAddress).toBe('CreatorWalletAddress1111111111111111111111');
    expect(event?.transactionId).toBe('sig-create-abc');
    expect(event?.tokenAmount).toBe(1_000_000_000);
    expect(event?.solAmount).toBe(0.5);
    expect(event?.marketCapSol).toBe(30);
    expect(event?.rawPayload).toStrictEqual(NEW_TOKEN_FIXTURE);
  });

  it('classifies a buy trade event with correct side', () => {
    const event = classifyPumpPortalMessage(BUY_TRADE_FIXTURE);
    expect(event).not.toBeNull();
    expect(event?.type).toBe('token_trade');
    expect(event?.side).toBe('buy');
    expect(event?.tokenAddress).toBe('TradeTokenMintAddress1111111111111111111111');
    expect(event?.walletAddress).toBe('BuyerWalletAddress111111111111111111111111');
    expect(event?.tokenAmount).toBe(250_000);
    expect(event?.solAmount).toBe(1.2);
    expect(event?.marketCapSol).toBe(45);
  });

  it('classifies a sell trade event with correct side', () => {
    const event = classifyPumpPortalMessage(SELL_TRADE_FIXTURE);
    expect(event).not.toBeNull();
    expect(event?.type).toBe('token_trade');
    expect(event?.side).toBe('sell');
    expect(event?.tokenAmount).toBe(100_000);
  });

  it('classifies a migration event', () => {
    const event = classifyPumpPortalMessage(MIGRATION_FIXTURE);
    expect(event).not.toBeNull();
    expect(event?.type).toBe('migration');
    expect(event?.tokenAddress).toBe('MigratedTokenMintAddress111111111111111111');
    expect(event?.transactionId).toBe('sig-migrate-lmn');
  });

  it('returns null for unknown message shapes', () => {
    expect(classifyPumpPortalMessage({ subscribed: true })).toBeNull();
    expect(classifyPumpPortalMessage({ error: 'unauthorized' })).toBeNull();
    expect(classifyPumpPortalMessage(null)).toBeNull();
    expect(classifyPumpPortalMessage('ping')).toBeNull();
    expect(classifyPumpPortalMessage(42)).toBeNull();
  });

  it('returns null when mint field is missing from trade event', () => {
    const noMint = { ...BUY_TRADE_FIXTURE, mint: undefined };
    expect(classifyPumpPortalMessage(noMint)).toBeNull();
  });

  it('trade event has no tokenName or tokenSymbol (those are on new-token events)', () => {
    const event = classifyPumpPortalMessage(BUY_TRADE_FIXTURE);
    expect(event?.tokenName).toBeUndefined();
    expect(event?.tokenSymbol).toBeUndefined();
  });

  it('new-token event without txType: create is still classified if name+mint are present', () => {
    const noTxType = { mint: 'Mint1', name: 'NamedToken', symbol: 'NT' };
    const event = classifyPumpPortalMessage(noTxType);
    expect(event?.type).toBe('new_token');
    expect(event?.tokenSymbol).toBe('NT');
  });
});

describe('isPumpPortalConfigured', () => {
  it('returns false when PUMPPORTAL_API_KEY is not set', () => {
    const saved = process.env.PUMPPORTAL_API_KEY;
    delete process.env.PUMPPORTAL_API_KEY;
    expect(isPumpPortalConfigured()).toBe(false);
    if (saved !== undefined) process.env.PUMPPORTAL_API_KEY = saved;
  });

  it('returns true when PUMPPORTAL_API_KEY is set', () => {
    process.env.PUMPPORTAL_API_KEY = 'test-key';
    expect(isPumpPortalConfigured()).toBe(true);
    delete process.env.PUMPPORTAL_API_KEY;
  });
});

describe('PumpPortalStreamProvider', () => {
  it('isConfigured reflects env var state', () => {
    const provider = new PumpPortalStreamProvider();
    const saved = process.env.PUMPPORTAL_API_KEY;
    delete process.env.PUMPPORTAL_API_KEY;
    expect(provider.isConfigured()).toBe(false);
    process.env.PUMPPORTAL_API_KEY = 'key';
    expect(provider.isConfigured()).toBe(true);
    if (saved !== undefined) process.env.PUMPPORTAL_API_KEY = saved;
    else delete process.env.PUMPPORTAL_API_KEY;
  });

  it('connect throws synchronously when PUMPPORTAL_API_KEY is not set', async () => {
    const provider = new PumpPortalStreamProvider();
    delete process.env.PUMPPORTAL_API_KEY;
    await expect(provider.connect({ onEvent: () => undefined }, [])).rejects.toThrow(
      'PUMPPORTAL_API_KEY is not configured',
    );
  });

  it('name is pumpportal', () => {
    expect(new PumpPortalStreamProvider().name).toBe('pumpportal');
  });
});
