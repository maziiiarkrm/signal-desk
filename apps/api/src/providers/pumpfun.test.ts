import { afterEach, describe, it, expect, vi } from 'vitest';
import { isSolanaAddress, PumpFunProvider } from './pumpfun.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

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

describe('official Pump.fun provider integration', () => {
  const walletAddress = '11111111111111111111111111111111';

  it('reports profiles as gated until an approved official API key is configured', () => {
    vi.stubEnv('PUMP_API_KEY', '');
    vi.stubEnv('BITQUERY_API_TOKEN', '');
    expect(PumpFunProvider.isConfigured()).toBe(false);
    expect(PumpFunProvider.getProviderStatus()).toMatchObject({
      status: 'unconfigured',
      capabilities: {
        searchProfile: { state: 'plan-gated' },
        getHistoricalTrades: { state: 'plan-gated' },
      },
    });
  });

  it('uses the official API for profile search and direct wallet lookup', async () => {
    vi.stubEnv('PUMP_API_KEY', 'server-test-key');
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/users/search-v2'))
        return Response.json([{ address: walletAddress, userId: 'user-a', username: 'alice' }]);
      return Response.json({
        address: walletAddress,
        userId: 'user-a',
        username: 'alice',
        canonical_svm_wallet: walletAddress,
      });
    });
    vi.stubGlobal('fetch', fetcher);

    await expect(PumpFunProvider.searchProfile('alice')).resolves.toMatchObject([
      { providerHandle: 'alice', externalId: 'user-a', platform: 'pumpfun' },
    ]);
    await expect(PumpFunProvider.getProfile(walletAddress)).resolves.toMatchObject({
      providerHandle: 'alice',
      wallets: { solana: walletAddress },
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('normalizes official wallet trades and returns the next page cursor', async () => {
    vi.stubEnv('PUMP_API_KEY', 'server-test-key');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      trades: [{
        tx: 'signature-1',
        isBuy: true,
        timestamp: '2026-11-03T12:00:00.000Z',
        amountUsd: 42,
        baseAmount: 7,
        priceUsd: 6,
        mint: 'mint-pump',
        chainId: null,
        walletAddress,
        slotIndexId: 'slot-row-1',
        amountSol: 0.28,
      }],
      coins: [{ mint: 'mint-pump', chainId: null, symbol: 'PUMP' }],
      nextCursor: 'next-cursor',
    })));

    const result = await PumpFunProvider.getHistoricalTrades({
      wallet: walletAddress,
      limit: 25,
      cursor: 'previous-cursor',
    });
    expect(result.nextCursor).toBe('next-cursor');
    expect(result.trades).toMatchObject([{
      provider: 'pumpfun',
      providerTradeId: `solana:${walletAddress}:slot-row-1`,
      transactionId: 'signature-1',
      chain: 'solana',
      tokenAddress: 'mint-pump',
      tokenSymbol: 'PUMP',
      side: 'buy',
      amount: 7,
      price: 6,
      usdValue: 42,
      quoteAsset: 'SOL',
      dataMode: 'historical',
    }]);
  });

  it('reads requested mint positions from the official API', async () => {
    vi.stubEnv('PUMP_API_KEY', 'server-test-key');
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes('/users/'))
        return Response.json({
          address: walletAddress,
          userId: 'user-a',
          username: 'alice',
          canonical_svm_wallet: walletAddress,
        });
      return Response.json({ positions: [{
        coinMint: 'mint-pump',
        walletAddress,
        amountHeld: 3,
        costBasisUsd: 8,
        valueUsd: 11,
        realizedPnlUsd: 1,
        pnlUsd: 3,
        updatedAt: '2026-11-03T12:00:00.000Z',
      }] });
    });
    vi.stubGlobal('fetch', fetcher);

    const positions = await PumpFunProvider.getPositions(walletAddress, ['mint-pump']);
    expect(String(fetcher.mock.calls[1]?.[0])).toBe(
      'https://api.pump.fun/v1/user-positions/user-a?mints=mint-pump',
    );
    expect(positions).toMatchObject([{
      walletAddress,
      tokenAddress: 'mint-pump',
      quantity: 3,
      costBasis: 8,
      markValue: 11,
      realizedPnl: 1,
      unrealizedPnl: 2,
      dataMode: 'polled',
    }]);
  });
});
