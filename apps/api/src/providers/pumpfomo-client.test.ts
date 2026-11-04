import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const solana = '11111111111111111111111111111111';
const evm = `0x${'a'.repeat(40)}`;
const userId = '6d8c0bf3-5d42-506c-a0ea-9e1e75ff38af';
const fomo = {
  id: userId, userHandle: 'alice', displayName: 'Alice',
  profilePictureLink: 'https://example.test/fomo.png', description: 'A trader',
  address: solana, evmAddress: evm, twitter: '@alice_x', verified: false,
  followers: 20, numTrades: 4, totalVolume: 100, pnl24h: 5,
};
const pump = {
  userId, address: solana, username: 'alice', profile_image: 'https://example.test/pump.png',
  bio: null, x_username: null, canonical_svm_wallet: solana,
  canonical_evm_wallet: evm, followers: null,
};

let client: typeof import('./pumpfomo-client.js');
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('PUMPFOMO_API_KEY', 'shared-private-test-key');
  client = await import('./pumpfomo-client.js');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('PumpFomo Trader lookup', () => {
  it('reads a coin logo through read:pump without fetching token metadata URLs', async () => {
    const fetcher = vi.fn(async () => Response.json({ data: { mint: solana, name: 'Pump', symbol: 'PUMP', image_uri: 'https://example.test/pump.png', metadata_uri: 'http://127.0.0.1/private' } }));
    expect(await client.getPumpFomoCoin(solana, fetcher)).toEqual({ name: 'Pump', symbol: 'PUMP', imageUrl: 'https://example.test/pump.png' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(`https://api.pumpfomo.com/v1/pump/coins/${solana}`, expect.objectContaining({ redirect: 'error', headers: expect.objectContaining({ authorization: 'Bearer shared-private-test-key' }) }));
  });

  it.each([null, { mint: solana, name: 'Pump', symbol: 'PUMP', image_uri: 'javascript:alert(1)' }])('handles missing coin metadata or unsafe image URLs', async (data) => {
    const result = await client.getPumpFomoCoin(solana, vi.fn(async () => Response.json({ data })));
    expect(result === null || result.imageUrl === null).toBe(true);
  });

  it('refuses a logo returned for another mint', async () => {
    await expect(client.getPumpFomoCoin(solana, vi.fn(async () => Response.json({ data: { mint: 'So11111111111111111111111111111111111111112', image_uri: 'https://example.test/other.png' } })))).rejects.toMatchObject({ statusCode: 502 });
  });

  it('normalizes PumpFomo IPFS coin logos before saving metadata', async () => {
    const cid = 'bafkreibyb3hcn7gglvdqpmklfev3fut3eqv3kje54l3to3xzxxbgpt5wjm';
    const coin = await client.getPumpFomoCoin(solana, vi.fn(async () => Response.json({ data: { mint: solana, image_uri: `https://ipfs.io/ipfs/${cid}` } })));
    expect(coin?.imageUrl).toBe(`https://gateway.pinata.cloud/ipfs/${cid}`);
  });
  it.each([
    ['fomo', '/v1/fomo/search?q=alice', { users: [fomo] }, 'https://example.test/fomo.png'],
    ['pumpfun', '/v1/pump/search/users?q=alice', [pump], 'https://example.test/pump.png'],
  ] as const)('searches %s with the same server-only key and normalizes avatars and wallets', async (platform, path, data, avatarUrl) => {
    const fetcher = vi.fn(async () => Response.json({ data, meta: { source: platform } }));
    vi.stubGlobal('fetch', fetcher);
    expect(await client.searchPumpFomoProfiles(platform, ' @alice ')).toEqual([expect.objectContaining({
      platform, providerHandle: 'alice', externalId: userId, avatarUrl,
      wallets: { solana, evm },
    })]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(`https://api.pumpfomo.com${path}`, expect.objectContaining({
      headers: { authorization: 'Bearer shared-private-test-key', accept: 'application/json' },
      redirect: 'error', signal: expect.any(AbortSignal),
    }));
  });

  it.each([
    ['fomo', 'alice', fomo, '/v1/fomo/users/alice'],
    ['pumpfun', userId, pump, `/v1/pump/users/${userId}`],
    ['pumpfun', solana, pump, `/v1/pump/users/${solana}`],
  ] as const)('loads %s profile by its supported identifier without requesting balances/history', async (platform, identifier, data, path) => {
    const fetcher = vi.fn(async () => Response.json({ data }));
    vi.stubGlobal('fetch', fetcher);
    expect(await client.getPumpFomoProfile(platform, identifier)).toMatchObject({ providerHandle: 'alice', wallets: { solana, evm } });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe(`https://api.pumpfomo.com${path}`);
  });

  it('does not send a FOMO UUID to a handle-only endpoint or a Pump.fun username to its ID endpoint', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(client.getPumpFomoProfile('fomo', userId)).rejects.toThrow('Enter a FOMO Trader handle.');
    await expect(client.getPumpFomoProfile('pumpfun', 'alice')).rejects.toMatchObject({ statusCode: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('requires the shared key even when other provider credentials are configured', async () => {
    vi.stubEnv('PUMPFOMO_API_KEY', '');
    vi.stubEnv('FOMO_API_KEY', 'old-fomo-key');
    vi.stubEnv('PUMP_API_KEY', 'old-pump-key');
    vi.stubEnv('PUMPDEV_API_KEY', 'ws-key');
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(client.searchPumpFomoProfiles('fomo', 'alice')).rejects.toMatchObject({ statusCode: 503, message: expect.stringContaining('PUMPFOMO_API_KEY') });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'key is active'], [402, 'credits are exhausted'], [403, 'read:pump'],
    [429, 'rate limit'], [503, 'temporarily unavailable'],
  ])('surfaces HTTP %i safely and does not automatically spend credits retrying', async (status, message) => {
    const fetcher = vi.fn(async () => Response.json({ error: { message: 'untrusted body containing shared-private-test-key' } }, { status, headers: { 'retry-after': '3' } }));
    vi.stubGlobal('fetch', fetcher);
    await expect(client.searchPumpFomoProfiles('pumpfun', 'alice')).rejects.toMatchObject({
      statusCode: status >= 500 ? 502 : status, message: expect.stringContaining(message), retryAfterMs: 3_000, retryable: false,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([404, 200])('handles missing profiles with HTTP %i', async (status) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(status === 200 ? { data: null } : { error: {} }, { status })));
    expect(await client.getPumpFomoProfile('fomo', 'alice')).toBeNull();
  });

  it.each([{ data: { coins: [] } }, {}, { data: [{ username: 'missing-address' }] }])('rejects malformed search responses rather than showing false empty results', async (body) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(body)));
    await expect(client.searchPumpFomoProfiles('pumpfun', 'alice')).rejects.toMatchObject({ statusCode: 502 });
  });

  it('distinguishes a genuine empty search from invalid JSON', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ data: [] })).mockResolvedValueOnce(new Response('<html>challenge</html>'));
    vi.stubGlobal('fetch', fetcher);
    expect(await client.searchPumpFomoProfiles('pumpfun', 'alice')).toEqual([]);
    await expect(client.searchPumpFomoProfiles('pumpfun', 'alice')).rejects.toMatchObject({ statusCode: 502, message: 'PumpFomo returned invalid JSON.' });
  });

  it('reports a provider timeout without exposing the request or credentials', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('private URL', 'TimeoutError'); }));
    await expect(client.searchPumpFomoProfiles('fomo', 'alice')).rejects.toMatchObject({ statusCode: 504, message: expect.stringContaining('timed out') });
  });

  it('keeps profiles with null pictures, removes unsafe URLs and invalid wallets, and skips malformed rows', async () => {
    expect(client.normalizePumpFomoProfile('fomo', { ...fomo, profilePictureLink: null, description: null })).toMatchObject({ avatarUrl: null, bio: null });
    expect(client.normalizePumpFomoProfile('pumpfun', { ...pump, profile_image: 'javascript:alert(1)', address: 'bad', canonical_svm_wallet: 'bad', canonical_evm_wallet: 'bad' })).toMatchObject({ avatarUrl: null, wallets: { solana: null, evm: null } });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { users: [fomo, fomo, { token: 'coin' }] } })));
    expect(await client.searchPumpFomoProfiles('fomo', 'alice')).toHaveLength(1);
  });

  it('respects platform-specific search lengths without making provider calls', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(client.searchPumpFomoProfiles('fomo', 'a'.repeat(31))).rejects.toThrow();
    await expect(client.searchPumpFomoProfiles('pumpfun', 'a'.repeat(65))).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(['fomo', 'pumpfun'] as const)('shows only the exact %s handle even when the provider returns ten suggestions', async (platform) => {
    const handles = ['Maziiiarkrm', 'maurits', 'MarkTradescrypto', 'maz', 'maziar', 'another', 'maziiiarkrm_fan', 'trader8', 'trader9', 'trader10'];
    const rows = handles.map((handle, index) => {
      const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
      return platform === 'fomo'
        ? { ...fomo, id, userHandle: handle }
        : { ...pump, userId: id, username: handle };
    });
    const fetcher = vi.fn(async () => Response.json({ data: platform === 'fomo' ? { users: rows } : rows }));
    vi.stubGlobal('fetch', fetcher);
    const results = await client.searchPumpFomoProfiles(platform, '@maziiiarkrm');
    expect(results.map((profile) => profile.providerHandle)).toEqual(['Maziiiarkrm']);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(['fomo', 'pumpfun'] as const)('keeps relevant partial %s handle/name matches and removes unrelated suggestions', async (platform) => {
    const rows = [
      { ...fomo, id: 'a', userHandle: 'alice', displayName: 'Alice' },
      { ...fomo, id: 'b', userHandle: 'bob', displayName: 'Alicia' },
      { ...fomo, id: 'c', userHandle: 'maurits', displayName: 'Maurits' },
    ];
    const data = platform === 'fomo' ? { users: rows } : rows.map((row) => ({ ...pump, userId: row.id, username: row.userHandle === 'bob' ? 'Alicia' : row.userHandle }));
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data })));
    const results = await client.searchPumpFomoProfiles(platform, 'ali');
    expect(results).toHaveLength(2);
    expect(results.some((profile) => profile.providerHandle === 'maurits')).toBe(false);
  });

  it('returns no matches rather than unrelated provider suggestions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { users: [fomo] } })));
    expect(await client.searchPumpFomoProfiles('fomo', 'no_such_trader')).toEqual([]);
  });

  it('matches EVM wallet queries case-insensitively and filters unrelated Pump.fun profiles', async () => {
    const rows = [pump, { ...pump, userId: 'other', username: 'other', address: solana, canonical_evm_wallet: `0x${'b'.repeat(40)}` }];
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: rows })));
    expect((await client.searchPumpFomoProfiles('pumpfun', `0x${'A'.repeat(40)}`)).map((profile) => profile.providerHandle)).toEqual(['alice']);
  });

  it('does not case-fold Solana wallet matches', async () => {
    const address = 'So11111111111111111111111111111111111111112';
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [{ ...pump, username: null, address, canonical_svm_wallet: address }] })));
    expect(await client.searchPumpFomoProfiles('pumpfun', 'so111')).toEqual([]);
  });

  it('paces FOMO and Pump.fun together at two outbound request starts per second', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async (url: string) => Response.json({ data: url.includes('/fomo/') ? { users: [fomo] } : [pump] }));
    vi.stubGlobal('fetch', fetcher);
    await client.searchPumpFomoProfiles('fomo', 'alice');
    const second = client.searchPumpFomoProfiles('pumpfun', 'alice');
    await vi.advanceTimersByTimeAsync(499);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await second;
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
