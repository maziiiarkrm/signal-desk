import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApiApp } from './app.js';

describe('API integration', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('serves a health response with a service identity', async () => {
    app = await createApiApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', service: 'api' });
  });

  it('requires API_ACCESS_TOKEN when enabling PumpFomo credentials', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('PUMPFOMO_API_KEY', 'private-pumpfomo-key');
    await expect(createApiApp()).rejects.toThrow('Set API_ACCESS_TOKEN');
  });

  it('requires API_ACCESS_TOKEN when enabling a Resend credential', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('RESEND_API_KEY', 're_server_only_test');
    await expect(createApiApp()).rejects.toThrow('Set API_ACCESS_TOKEN');
  });

  it('reports both Trader lookups as configured with a shared PumpFomo key without exposing it', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', 'status-access');
    vi.stubEnv('PUMPFOMO_API_KEY', 'private-pumpfomo-key');
    app = await createApiApp();
    const headers = { authorization: 'Bearer status-access' };
    const unauthorized = await app.inject({ method: 'GET', url: '/api/v1/fomo/profiles?q=alice' });
    expect(unauthorized.statusCode).toBe(401);
    const status = await app.inject({ method: 'GET', url: '/api/v1/status', headers });
    expect(status.json().providers).toMatchObject({ fomo: 'configured', pumpfun: 'configured' });
    const details = await app.inject({ method: 'GET', url: '/api/v1/providers/status', headers });
    for (const platform of ['fomo', 'pumpfun']) {
      expect(details.json().data[platform].capabilities.searchProfile).toMatchObject({ state: 'supported', note: expect.stringContaining('PumpFomo') });
    }
    expect(status.body + details.body).not.toContain('private-pumpfomo-key');
  });

  it('does not allow arbitrary browser origins', async () => {
    app = await createApiApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { origin: 'https://not-configured.example' },
    });
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('starts X OAuth with PKCE and only the users.read scope', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', 'x-oauth-test-access');
    vi.stubEnv('X_OAUTH_CLIENT_ID', 'test-client-id');
    vi.stubEnv('X_OAUTH_CLIENT_SECRET', 'test-client-secret');
    vi.stubEnv(
      'X_OAUTH_REDIRECT_URI',
      'http://localhost:3000/backend/api/v1/auth/x/callback',
    );
    app = await createApiApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/x/start',
      headers: { authorization: 'Bearer x-oauth-test-access' },
    });

    expect(response.statusCode).toBe(200);
    const authorizationUrl = new URL(response.json().data.authorizationUrl);
    expect(authorizationUrl.origin).toBe('https://x.com');
    expect(authorizationUrl.searchParams.get('scope')).toBe('tweet.read users.read');
    expect(authorizationUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorizationUrl.searchParams.get('state')).toHaveLength(43);
    expect(response.json().data.callbackOrigin).toBe('http://localhost:3000');

    const stateCookie = String(response.headers['set-cookie']).split(';')[0]!;
    const cancelled = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/x/callback?error=access_denied&state=${authorizationUrl.searchParams.get('state')}`,
      headers: {
        authorization: 'Bearer x-oauth-test-access',
        cookie: stateCookie,
      },
    });
    expect(cancelled.statusCode).toBe(302);
    expect(cancelled.headers.location).toBe(
      'http://localhost:3000/settings?x_auth=cancelled',
    );
  });

  it('does not expose email/password sign-in routes at runtime', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('FOMO_API_KEY', '');
    vi.stubEnv('PUMPFOMO_API_KEY', '');
    vi.stubEnv('BITQUERY_API_TOKEN', '');
    vi.stubEnv('HELIUS_API_KEY', '');
    vi.stubEnv('X_API_BEARER_TOKEN', '');
    vi.stubEnv('SOLANA_RPC_URL', '');
    vi.stubEnv('ROBINHOOD_RPC_URL', '');
    vi.stubEnv('EMAIL_DELIVERY_ENDPOINT', '');
    vi.stubEnv('EMAIL_DELIVERY_TOKEN', '');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    vi.stubEnv('X_OAUTH_CLIENT_ID', '');
    vi.stubEnv('X_OAUTH_CLIENT_SECRET', '');
    app = await createApiApp();

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'user@example.test', password: 'correct horse battery staple' },
    });
    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'user@example.test', password: 'correct horse battery staple' },
    });

    expect(login.statusCode).toBe(404);
    expect(register.statusCode).toBe(404);
  });

  it('does not expose email/password sign-in routes at runtime', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('API_ACCESS_TOKEN', '');
    app = await createApiApp();

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'user@example.test', password: 'correct horse battery staple' },
    });
    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'user@example.test', password: 'correct horse battery staple' },
    });

    expect(login.statusCode).toBe(404);
    expect(register.statusCode).toBe(404);
  });

  it('protects the current user watchlist', async () => {
    app = await createApiApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist',
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHENTICATED');
  });

  it('protects the chain-aware watchlist catalog', async () => {
    app = await createApiApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist/catalog',
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHENTICATED');
  });

  it('protects per-network monitoring status', async () => {
    app = await createApiApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist/monitoring',
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHENTICATED');
  });

  it('protects internal chain resource reads with the worker token', async () => {
    app = await createApiApp();
    const response = await app.inject({
      method: 'GET',
      url: '/internal/v1/watchlist/chain-monitoring',
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHORIZED');
  });

  it('rejects cross-origin authentication posts before account work', async () => {
    app = await createApiApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      headers: { origin: 'https://attacker.invalid' },
      payload: {
        email: 'not-created@example.test',
        password: 'correct horse battery staple',
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('ORIGIN_DENIED');
  });

  it('returns a structured validation error for invalid wallet addresses', async () => {
    app = await createApiApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/wallets/not-a-wallet',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR', requestId: expect.any(String) },
    });
  });

  it('checks a Solana address through public RPC instead of the FOMO wallet resolver', async () => {
    const address = 'J2ySvQPeMx3HWz2vMN1jh4wBqjuNhyNXmvuaVc4tc9sN';
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      if (String(input) === 'https://api.coinbase.com/v2/prices/SOL-USD/spot')
        return Response.json({ data: { amount: '100', base: 'SOL', currency: 'USD' } });
      expect(String(input)).toBe('https://api.mainnet-beta.solana.com');
      const body = JSON.parse(String(init?.body)) as {
        method: string;
        params: unknown[];
      };
      if (body.method === 'getBalance')
        return Response.json({ result: { value: 2_000_000_000 } });
      if (body.method === 'getSignaturesForAddress')
        return Response.json({ result: [] });
      if (body.method === 'getTokenAccountsByOwner')
        return Response.json({ result: { value: [] } });
      throw new Error(`Unexpected RPC method ${body.method}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('SOLANA_RPC_URL', '');
    vi.stubEnv('HELIUS_API_KEY', '');
    app = await createApiApp();

    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/wallet-explorer/solana/${address}`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      network: 'solana',
      address,
      status: 'available',
      provider: 'solana-public-rpc',
      nativeBalance: { symbol: 'SOL', quantity: '2', usdPrice: 100, usdValue: 200 },
      valuation: {
        status: 'available',
        totalUsdValue: 200,
        pricedAssetCount: 1,
        unpricedAssetCount: 0,
        tokenBalancesComplete: true,
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('rejects out-of-range trader limits', async () => {
    app = await createApiApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/traders?limit=1000',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('requires the server-side API access token when configured', async () => {
    const previous = process.env.API_ACCESS_TOKEN;
    process.env.API_ACCESS_TOKEN = 'integration-secret';
    try {
      app = await createApiApp();
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/status',
      });
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe('UNAUTHORIZED');
    } finally {
      if (previous === undefined) delete process.env.API_ACCESS_TOKEN;
      else process.env.API_ACCESS_TOKEN = previous;
    }
  });
});
