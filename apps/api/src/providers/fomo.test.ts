import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FomoProvider,
  ProviderError,
  discoverByXHandle,
  getFomoDossier,
  getFomoTradePage,
  isFomoConfigured,
  searchFomoTraders,
  withRetry,
} from './fomo.js';

// ── Fixtures ────────────────────────────────────────────────────────────────

const TRADER_ROW = {
  handle: 'alpha_whale',
  fomoUserId: 'fomo-001',
  displayName: 'Alpha Whale',
  twitter: '@AlphaWhale',
  avatarUrl: null,
  verified: true,
  followers: 12_400,
  numTrades: 830,
  totalVolumeUsd: 2_500_000,
  pnl24hUsd: 3_100,
  wallets: { solana: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu', evm: null },
};

const DOSSIER_FIXTURE = {
  handle: 'alpha_whale',
  profile: {
    ...TRADER_ROW,
    bio: 'On-chain degenerate',
    createdAt: '2024-01-15T00:00:00.000Z',
  },
  balances: {
    holdings: [
      {
        token: {
          address: 'TokenMintAddressOnSolana111111111111111111',
          networkId: 1399811149,
          symbol: 'PEPE',
        },
        amount: 1_000_000,
        costBasisUsd: 0.5,
        valueUsd: 0.8,
        realizedPnlUsd: 120,
      },
    ],
  },
  positions: [
    {
      walletAddress: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
      tokenAddress: 'TokenMintAddressOnSolana111111111111111111',
      symbol: 'PEPE',
      quantity: 1_000_000,
      costBasis: 0.5,
      markValue: 0.8,
      realizedPnl: 120,
      unrealizedPnl: 300,
    },
  ],
  partial: false,
  sources: [],
};

const WALLET_HISTORY_FIXTURE = {
  trades: [
    {
      id: 'tx-abc123',
      token: {
        address: 'TokenMintAddressOnSolana111111111111111111',
        networkId: 1399811149,
      },
      side: 'buy',
      usdValue: 75,
      out: {
        address: 'TokenMintAddressOnSolana111111111111111111',
        humanAmount: 50_000,
      },
      provider: 'pumpfun',
      createdAt: '2024-06-01T10:30:00.000Z',
    },
    {
      id: 'tx-def456',
      token: {
        address: 'TokenMintAddressOnSolana111111111111111111',
        networkId: 1399811149,
      },
      side: 'sell',
      usdValue: 75,
      in: {
        address: 'TokenMintAddressOnSolana111111111111111111',
        humanAmount: 30_000,
      },
      provider: 'pumpfun',
      createdAt: '2024-06-02T14:00:00.000Z',
    },
  ],
  nextCursor: 'cursor-page2',
};

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeOkFetch(data: unknown) {
  return vi.fn(async () => Response.json({ data }));
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('FOMO provider adapter', () => {
  const oldKey = process.env.FOMO_API_KEY;
  const oldAccessToken = process.env.API_ACCESS_TOKEN;

  afterEach(() => {
    if (oldKey === undefined) delete process.env.FOMO_API_KEY;
    else process.env.FOMO_API_KEY = oldKey;
    if (oldAccessToken === undefined) delete process.env.API_ACCESS_TOKEN;
    else process.env.API_ACCESS_TOKEN = oldAccessToken;
    vi.unstubAllGlobals();
  });

  it('maps a valid provider search envelope without inventing fields', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: {
            traders: [
              {
                handle: 'public_trader',
                displayName: 'Public Trader',
                wallets: { solana: null, evm: null },
              },
            ],
          },
          meta: { source: 'live-fomo' },
        }),
      ),
    );
    const rows = await searchFomoTraders('public_trader');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.handle).toBe('public_trader');
    expect(rows[0]?.pnl24hUsd).toBeUndefined();
  });

  it('maps fomoapi.io search and profile fields, preserving unknown values', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const profile = { type: 'trader', userId: 'user-a', handle: 'alice', displayName: 'Alice',
        profilePictureLink: 'https://example.test/alice.png', description: 'Trader bio',
        followers: null, verified: null, trades: null, volumeUsd: null,
        wallets: { solana: null }, pnlUsd: 12345 };
      return String(input).includes('/v2/search?')
        ? Response.json({ results: [profile, { type: 'token', handle: 'not-a-trader' }] })
        : Response.json(profile);
    });
    vi.stubGlobal('fetch', fetcher);
    const profiles = await FomoProvider.searchProfile('@alice');
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ providerHandle: 'alice', externalId: 'user-a', bio: 'Trader bio', avatarUrl: 'https://example.test/alice.png', stats: { followers: null, pnl24hUsd: null } });
    expect(String(fetcher.mock.calls[0]?.[0])).toContain('/v2/search?q=alice&type=traders&limit=20');
    expect(await FomoProvider.getProfile('alice')).toMatchObject({ displayName: 'Alice', bio: 'Trader bio' });
  });

  it('fails closed when the server-side API key is missing', async () => {
    delete process.env.FOMO_API_KEY;
    await expect(searchFomoTraders('someone')).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it('does not expose an unauthorized provider response body', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('secret details', { status: 401 })),
    );
    await expect(searchFomoTraders('someone')).rejects.toMatchObject({
      statusCode: 401,
      message: 'FOMO provider returned HTTP 401.',
    });
  });

  it('honors Retry-After for rate-limited responses', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        return calls === 1
          ? new Response(null, { status: 429, headers: { 'retry-after': '0' } })
          : Response.json({ data: { traders: [] }, meta: {} });
      }),
    );
    await expect(searchFomoTraders('empty-result')).resolves.toEqual([]);
    expect(calls).toBe(2);
  });

  it('categorizes request timeouts without leaking fetch errors', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw Object.assign(new Error('internal URL'), {
          name: 'TimeoutError',
        });
      }),
    );
    await expect(searchFomoTraders('someone')).rejects.toMatchObject({
      statusCode: 504,
      message: 'FOMO provider request timed out.',
    });
  });

  describe('isFomoConfigured', () => {
    it('returns true when both keys are set', () => {
      process.env.FOMO_API_KEY = 'key';
      process.env.API_ACCESS_TOKEN = 'token';
      expect(isFomoConfigured()).toBe(true);
    });

    it('returns false when FOMO_API_KEY is missing', () => {
      delete process.env.FOMO_API_KEY;
      process.env.API_ACCESS_TOKEN = 'token';
      expect(isFomoConfigured()).toBe(false);
    });
  });
});

describe('FomoProvider adapter (normalized)', () => {
  const oldKey = process.env.FOMO_API_KEY;
  afterEach(() => {
    if (oldKey === undefined) delete process.env.FOMO_API_KEY;
    else process.env.FOMO_API_KEY = oldKey;
    vi.unstubAllGlobals();
  });

  it('getStatus reports configured capabilities', () => {
    process.env.FOMO_API_KEY = 'key';
    process.env.API_ACCESS_TOKEN = 'token';
    const status = FomoProvider.getStatus();
    expect(status.status).toBe('configured');
    expect(status.capabilities.searchProfile.state).toBe('supported');
    expect(status.capabilities.getHistoricalTrades.state).toBe('supported');
    expect(status.capabilities.realTimeStream.state).toBe('plan-gated');
  });

  it('getStatus reports unconfigured when key is absent', () => {
    delete process.env.FOMO_API_KEY;
    expect(FomoProvider.getStatus().status).toBe('unconfigured');
  });

  it('searchProfiles normalizes FOMO search results', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal('fetch', makeOkFetch({ traders: [TRADER_ROW] }));
    const results = await FomoProvider.searchProfiles('alpha_whale');
    expect(results).toHaveLength(1);
    const [p] = results;
    expect(p?.providerHandle).toBe('alpha_whale');
    expect(p?.platform).toBe('fomo');
    expect(p?.xHandle).toBe('AlphaWhale'); // @-stripped
    expect(p?.stats?.followers).toBe(12_400);
    expect(p?.stats?.volumeUsd).toBe(2_500_000);
    expect(p?.wallets?.solana).toBe('Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu');
  });

  it('getProfile returns null on 404', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    const result = await FomoProvider.getProfile('nobody');
    expect(result).toBeNull();
  });

  it('getProfile normalizes trader profile fields', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      makeOkFetch({ ...TRADER_ROW, bio: 'Trader bio', createdAt: null }),
    );
    const profile = await FomoProvider.getProfile('alpha_whale');
    expect(profile).not.toBeNull();
    expect(profile?.bio).toBe('Trader bio');
    expect(profile?.verified).toBe(true);
    expect(profile?.externalId).toBe('fomo-001');
  });

  it('getWallets returns solana wallet from dossier', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal('fetch', makeOkFetch(TRADER_ROW));
    const wallets = await FomoProvider.getWallets('alpha_whale');
    expect(wallets).toHaveLength(1);
    expect(wallets[0]?.chain).toBe('solana');
    expect(wallets[0]?.address).toBe('Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu');
    expect(wallets[0]?.profileHandle).toBe('alpha_whale');
  });

  it('getWallets returns empty array when no wallets in dossier', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      makeOkFetch({
        ...DOSSIER_FIXTURE,
        profile: {
          ...DOSSIER_FIXTURE.profile,
          wallets: { solana: null, evm: null },
        },
      }),
    );
    const wallets = await FomoProvider.getWallets('alpha_whale');
    expect(wallets).toHaveLength(0);
  });

  it('getHistoricalTrades normalizes wallet trade history', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: WALLET_HISTORY_FIXTURE.trades,
          meta: {
            nextCursor: 'cursor-page2',
            capturedAt: '2024-06-02T14:01:00.000Z',
          },
        }),
      ),
    );
    const result = await FomoProvider.getHistoricalTrades({
      handle: 'alpha_whale',
      wallet: 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu',
      limit: 50,
    });
    expect(result.trades).toHaveLength(2);
    expect(result.nextCursor).toBe('cursor-page2');
    const buy = result.trades[0];
    expect(buy?.side).toBe('buy');
    expect(buy?.provider).toBe('fomo');
    expect(buy?.chain).toBe('solana');
    expect(buy?.externalId).toContain('fomo:');
    expect(buy?.amount).toBe(50_000);
    expect(buy?.dataMode).toBe('historical');
    expect(buy?.tradedAt).toBeInstanceOf(Date);
  });

  it('getHistoricalTrades returns empty result when no wallet provided', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    const result = await FomoProvider.getHistoricalTrades({});
    expect(result.trades).toHaveLength(0);
    expect(result.nextCursor).toBeNull();
  });

  it('uses documented wallet history and normalizes cursor-paginated swaps', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    const wallet = 'Aw5vGKSoV1PcNqHKYMSxBP1oEHxGT3yA4W1Rzpu';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: {
            address: wallet,
            user: { handle: 'alpha_whale' },
            trades: WALLET_HISTORY_FIXTURE.trades,
          },
          meta: {
            nextCursor: 'wallet-next',
            capturedAt: '2024-06-02T14:01:00.000Z',
          },
        }),
      ),
    );
    const result = await FomoProvider.getHistoricalTrades({
      wallet,
      limit: 25,
    });
    expect(result.trades).toHaveLength(2);
    expect(result.trades[0]?.walletAddress).toBe(wallet);
    expect(result.trades[0]?.sourceTimestamp).toBeInstanceOf(Date);
    expect(result.nextCursor).toBe('wallet-next');
  });

  it('getHistoricalTrades rejects malformed documented swap responses', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal('fetch', makeOkFetch({ trades: [] }));
    await expect(
      FomoProvider.getHistoricalTrades({ handle: 'alpha_whale' }),
    ).rejects.toMatchObject({ name: 'ProviderError' });
  });

  it('getPositions normalizes dossier positions', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) =>
        String(input).includes('/balances')
          ? Response.json({
              data: DOSSIER_FIXTURE.balances,
              meta: { capturedAt: '2024-06-02T14:01:00.000Z' },
            })
          : Response.json({ data: TRADER_ROW, meta: {} }),
      ),
    );
    const positions = await FomoProvider.getPositions('alpha_whale');
    expect(positions).toHaveLength(1);
    const [pos] = positions;
    expect(pos?.tokenSymbol).toBe('PEPE');
    expect(pos?.quantity).toBe(1_000_000);
    expect(pos?.realizedPnl).toBe(120);
    expect(pos?.observedAt).toBeInstanceOf(Date);
  });

  it('getPositions returns empty array when dossier has no positions', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) =>
        String(input).includes('/balances')
          ? Response.json({ data: { holdings: [] }, meta: {} })
          : Response.json({
              data: {
                ...TRADER_ROW,
                wallets: { solana: null, evm: null },
              },
              meta: {},
            }),
      ),
    );
    const positions = await FomoProvider.getPositions('alpha_whale');
    expect(positions).toHaveLength(0);
  });
});

describe('getFomoDossier', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses a dossier envelope with profile, positions, and sources', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    vi.stubGlobal('fetch', makeOkFetch(DOSSIER_FIXTURE));
    const dossier = await getFomoDossier('alpha_whale');
    expect(dossier.handle).toBe('alpha_whale');
    expect(dossier.profile.displayName).toBe('Alpha Whale');
    expect(dossier.positions).toHaveLength(1);
  });
});

describe('getFomoTradePage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('forwards cursor parameter', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = url.toString();
      expect(urlStr).toContain('/v2/users/alpha_whale/positions?');
      expect(urlStr).toContain('cursor=cursor-abc');
      return Response.json({ data: [], meta: { nextCursor: null } });
    });
    vi.stubGlobal('fetch', fetchMock);
    await getFomoTradePage('alpha_whale', 10, 'cursor-abc');
  });
});

describe('withRetry', () => {
  it('returns immediately on success without retrying', async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls++;
        return 'ok';
      },
      3,
      0,
    );
    expect(result).toBe('ok');
    expect(calls).toBe(1);
  });

  it('retries on transient 502 errors', async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls++;
        if (calls < 3) throw new ProviderError('transient', 502);
        return 'recovered';
      },
      3,
      0,
    );
    expect(result).toBe('recovered');
    expect(calls).toBe(3);
  });

  it('does NOT retry on 404', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new ProviderError('not found', 404);
        },
        3,
        0,
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(calls).toBe(1);
  });

  it('retries transient 503 responses', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new ProviderError('no key', 503);
        },
        3,
        0,
      ),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(calls).toBe(3);
  });

  it('throws the last error after exhausting attempts', async () => {
    await expect(
      withRetry(
        async () => {
          throw new ProviderError('flaky', 502);
        },
        2,
        0,
      ),
    ).rejects.toMatchObject({ statusCode: 502 });
  });
});

describe('discoverByXHandle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('cross-references X profile with FOMO trader handle', async () => {
    process.env.FOMO_API_KEY = 'test-key';
    process.env.X_API_BEARER_TOKEN = 'x-bearer';
    let callCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const urlStr = url.toString();
        if (urlStr.includes('/2/users/by/username/')) {
          return Response.json({
            data: { id: 'x-001', username: 'AlphaWhale', name: 'Alpha Whale' },
          });
        }
        if (urlStr.includes('/v2/search')) {
          return Response.json({
            data: {
              traders: [{ handle: 'alpha_whale', twitter: '@AlphaWhale' }],
            },
          });
        }
        // getFomoTrader call
        callCount++;
        return Response.json({
          data: { handle: 'alpha_whale', twitter: '@AlphaWhale' },
        });
      }),
    );
    const matches = await discoverByXHandle('AlphaWhale');
    expect(matches).toHaveLength(1);
    expect(matches[0]?.profile.providerHandle).toBe('alpha_whale');
    expect(matches[0]?.profile.xHandle).toBe('AlphaWhale');
    expect(callCount).toBeGreaterThanOrEqual(1);
  });
});
