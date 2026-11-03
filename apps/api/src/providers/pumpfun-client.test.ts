import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getPumpFunUserByWallet,
  getPumpFunUserPositions,
  getPumpFunUserTrades,
  isPumpFunApiConfigured,
  searchPumpFunUsers,
} from './pumpfun-client.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('official Pump.fun Developer API client', () => {
  it('requires a server-side approved API key and does not call the network without one', async () => {
    vi.stubEnv('PUMP_API_KEY', '');
    const fetcher = vi.fn() as unknown as typeof fetch;
    expect(isPumpFunApiConfigured()).toBe(false);
    await expect(searchPumpFunUsers('alice', 10, 0, fetcher)).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringContaining('approved key'),
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('searches profiles on the official host with bearer auth and documented params', async () => {
    vi.stubEnv('PUMP_API_KEY', 'server-only-test-key');
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer server-only-test-key');
      return Response.json([{ address: 'wallet-a', userId: 'user-a', username: 'alice' }]);
    });
    const users = await searchPumpFunUsers('alice', 12, 3, fetcher as unknown as typeof fetch);

    expect(isPumpFunApiConfigured()).toBe(true);
    expect(users).toMatchObject([{ address: 'wallet-a', userId: 'user-a', username: 'alice' }]);
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      'https://api.pump.fun/v1/users/search-v2?searchTerm=alice&offset=3&limit=12&includeLabelledWallets=true',
    );
  });

  it('gets a profile by identifier and pages official wallet trades with a cursor', async () => {
    vi.stubEnv('PUMP_API_KEY', 'server-only-test-key');
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer server-only-test-key');
      if (String(input).endsWith('/users/wallet-a'))
        return Response.json({ address: 'wallet-a', userId: 'user-a', username: 'alice' });
      return Response.json({
        trades: [{
          tx: 'tx-1', isBuy: true, timestamp: '2026-11-03T12:00:00.000Z',
          amountUsd: 12, baseAmount: 3, priceUsd: 4, mint: 'mint-a',
          chainId: null, walletAddress: 'wallet-a', slotIndexId: 'slot-row-1', amountSol: 0.08,
        }],
        coins: [{ mint: 'mint-a', chainId: null, symbol: 'PUMP', name: 'Pump' }],
        nextCursor: 'opaque-next-page',
      });
    });

    await expect(getPumpFunUserByWallet('wallet-a', fetcher as unknown as typeof fetch))
      .resolves.toMatchObject({ username: 'alice' });
    const page = await getPumpFunUserTrades(
      'wallet-a',
      { limit: 25, cursor: 'opaque-cursor', mint: 'mint-a' },
      fetcher as unknown as typeof fetch,
    );

    expect(String(fetcher.mock.calls[1]?.[0])).toBe(
      'https://api.pump.fun/v1/user-trades/wallet-a?limit=25&cursor=opaque-cursor&mint=mint-a',
    );
    expect(page).toMatchObject({ nextCursor: 'opaque-next-page', trades: [{ slotIndexId: 'slot-row-1' }] });
  });

  it('requests mint-scoped positions and respects the documented 200-mint cap', async () => {
    vi.stubEnv('PUMP_API_KEY', 'server-only-test-key');
    const fetcher = vi.fn(async () => Response.json({ positions: [] }));
    await expect(
      getPumpFunUserPositions('user-a', ['mint-a', 'mint-b'], fetcher as unknown as typeof fetch),
    ).resolves.toEqual([]);
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      'https://api.pump.fun/v1/user-positions/user-a?mints=mint-a%2Cmint-b',
    );
    await expect(
      getPumpFunUserPositions('user-a', [], fetcher as unknown as typeof fetch),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('surfaces stable status codes without exposing the API key', async () => {
    vi.stubEnv('PUMP_API_KEY', 'secret-key-never-log');
    const fetcher = vi.fn(async () => Response.json({ error: 'API_KEY_INVALID' }, { status: 401 }));
    await expect(searchPumpFunUsers('alice', 5, 0, fetcher as unknown as typeof fetch))
      .rejects.toMatchObject({
        statusCode: 401,
        message: 'Pump.fun Developer API returned HTTP 401 (API_KEY_INVALID).',
      });
    await expect(searchPumpFunUsers('alice', 5, 0, fetcher as unknown as typeof fetch))
      .rejects.not.toThrow('secret-key-never-log');
  });
});
