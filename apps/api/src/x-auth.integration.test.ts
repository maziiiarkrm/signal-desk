import { afterAll, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { createApiApp } from './app.js';

const enabled = process.env.RUN_DB_INTEGRATION === 'true';
const describeDatabase = describe.skipIf(!enabled);
const db = new PrismaClient();

describeDatabase('X OAuth sign-in PostgreSQL/API integration', () => {
  let app: FastifyInstance | undefined;
  const xUserId = `${Date.now()}${Math.floor(Math.random() * 1_000_000)}`;

  afterAll(async () => {
    await app?.close();
    await db.user.deleteMany({ where: { xOAuthAccount: { is: { xUserId } } } });
    await db.$disconnect();
    vi.unstubAllEnvs();
  });

  it('creates an X-only user session through state-checked PKCE OAuth', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', 'x-oauth-test-access');
    vi.stubEnv('X_OAUTH_CLIENT_ID', 'test-client-id');
    vi.stubEnv('X_OAUTH_CLIENT_SECRET', 'test-client-secret');
    vi.stubEnv(
      'X_OAUTH_REDIRECT_URI',
      'http://localhost:3000/backend/api/v1/auth/x/callback',
    );
    vi.stubEnv('APP_BASE_URL', 'http://localhost:3000');

    const authFetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      if (String(input) === 'https://api.x.com/2/oauth2/token') {
        const form = new URLSearchParams(String(init?.body));
        expect(init?.method).toBe('POST');
        expect(new Headers(init?.headers).get('authorization')).toMatch(/^Basic /);
        expect(form.get('grant_type')).toBe('authorization_code');
        expect(form.get('code_verifier')).toBeTruthy();
        return Response.json({ access_token: 'fixture-access-token' });
      }
      if (String(input) === 'https://api.x.com/2/users/me')
        return Response.json({
          data: { id: xUserId, username: 'signal_user', name: 'Signal User' },
        });
      throw new Error(`Unexpected X request: ${String(input)}`);
    });

    app = await createApiApp({ prisma: db, authFetcher });
    const serverAuth = { authorization: 'Bearer x-oauth-test-access' };
    const start = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/x/start',
      headers: serverAuth,
    });
    expect(start.statusCode).toBe(200);
    const authorizeUrl = new URL(start.json().data.authorizationUrl as string);
    expect(authorizeUrl.searchParams.get('scope')).toBe('tweet.read users.read');
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
    const oauthStateCookie = String(start.headers['set-cookie']).split(';')[0]!;

    const callback = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/x/callback?code=fixture-code&state=${encodeURIComponent(authorizeUrl.searchParams.get('state')!)}`,
      headers: { ...serverAuth, cookie: oauthStateCookie },
    });
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe(
      'http://localhost:3000/settings?x_auth=success',
    );
    expect(callback.headers['set-cookie']).toContain('HttpOnly');
    const sessionCookie = String(callback.headers['set-cookie']).split(';')[0]!;

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { ...serverAuth, cookie: sessionCookie },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.user).toMatchObject({
      authProvider: 'x',
      xUserId,
      xUsername: 'signal_user',
      displayName: 'Signal User',
      email: null,
    });

    const deliveryPreferences = await app.inject({
      method: 'GET',
      url: '/api/v1/delivery/preferences',
      headers: { ...serverAuth, cookie: sessionCookie },
    });
    expect(deliveryPreferences.json().data.email).toMatchObject({
      address: null,
      verified: false,
    });

    const csrfResponse = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/csrf',
      headers: { ...serverAuth, cookie: sessionCookie },
    });
    const contactEmail = `contact-${xUserId}@example.test`;
    const contactHeaders = {
      ...serverAuth,
      cookie: sessionCookie,
      'x-csrf-token': csrfResponse.json().data.csrfToken as string,
      'content-type': 'application/json',
    };
    const savedContact = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/email',
      headers: contactHeaders,
      payload: { email: contactEmail },
    });
    expect(savedContact.statusCode).toBe(200);
    expect(savedContact.json().data).toMatchObject({ email: contactEmail, emailVerified: false });

    const removedContact = await app.inject({
      method: 'DELETE',
      url: '/api/v1/auth/email',
      headers: contactHeaders,
    });
    expect(removedContact.statusCode).toBe(200);
    expect(removedContact.json().data).toMatchObject({ email: null, emailRemoved: true });
    const identity = await db.xOAuthAccount.findUniqueOrThrow({ where: { xUserId } });
    expect(await db.user.findUnique({ where: { id: identity.userId } })).toMatchObject({
      email: `x-${xUserId}@accounts.signaldesk.invalid`,
      emailVerifiedAt: null,
    });
    expect(authFetcher).toHaveBeenCalledTimes(2);
  });
});
