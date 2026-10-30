import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApiApp } from './app.js';

describe('API integration', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('serves a health response with a service identity', async () => {
    app = await createApiApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', service: 'api' });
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
