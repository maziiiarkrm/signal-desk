import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { createApiApp } from './app.js';

const enabled = process.env.RUN_DB_INTEGRATION === 'true';
const db = new PrismaClient();
const describeDatabase = describe.skipIf(!enabled);

describeDatabase('PostgreSQL migration and ownership integration', () => {
  let app: FastifyInstance | undefined;
  const emailA = `cti-${randomUUID()}@example.test`;
  const emailB = `cti-${randomUUID()}@example.test`;
  const suffix = randomUUID().replaceAll('-', '').slice(0, 16);
  const handleA = `test_profile_a_${suffix}`;
  const handleB = `test_profile_b_${suffix}`;
  const evmAddress = `0x${suffix.padEnd(40, 'a').slice(0, 40)}`;

  afterAll(async () => {
    await app?.close();
    await db.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
    await db.trade.deleteMany({
      where: { externalId: { startsWith: `test:${suffix}:` } },
    });
    await db.positionSnapshot.deleteMany({
      where: { walletAddress: evmAddress.toLowerCase() },
    });
    await db.providerSyncState.deleteMany({ where: { resourceKey: suffix } });
    await db.wallet.deleteMany({
      where: { normalizedAddress: evmAddress.toLowerCase() },
    });
    await db.traderProfile.deleteMany({
      where: { handle: { in: [handleA, handleB] } },
    });
    await db.$disconnect();
  });

  it('has applied the required PostgreSQL migration', async () => {
    const tables = await db.$queryRaw<
      Array<{
        profile: string | null;
        alert: string | null;
        price: string | null;
        syncState: string | null;
      }>
    >`
      SELECT to_regclass('public."TraderProfile"')::text AS profile,
             to_regclass('public."Alert"')::text AS alert,
             to_regclass('public."PriceSnapshot"')::text AS price,
             to_regclass('public."ProviderSyncState"')::text AS "syncState"
    `;
    expect(tables[0]?.profile).toBeTruthy();
    expect(tables[0]?.alert).toBeTruthy();
    expect(tables[0]?.price).toBeTruthy();
    expect(tables[0]?.syncState).toBeTruthy();
  });

  it('enforces ownership, secure sessions, pagination, and normalized unique identities', async () => {
    app = await createApiApp();
    const register = async (email: string) => {
      const response = await app!.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email, password: 'correct horse battery staple' },
      });
      expect(response.statusCode).toBe(201);
      expect(response.headers['set-cookie']).toContain('HttpOnly');
      const sessionCookie = String(response.headers['set-cookie']).split(
        ';',
      )[0]!;
      const payload = response.json() as {
        data: { user: { id: string; email: string } };
        csrfToken: string;
      };
      expect(payload.data.user.email).toBe(email);
      return {
        sessionCookie,
        csrfToken: payload.csrfToken,
        userId: payload.data.user.id,
        workspaceId: (await db.workspace.findUniqueOrThrow({
          where: { ownerUserId: payload.data.user.id },
          select: { id: true },
        })).id,
      };
    };
    const userA = await register(emailA);
    const userB = await register(emailB);
    expect(userA.workspaceId).not.toBe(userB.workspaceId);
    expect(
      await db.workspace.findUnique({ where: { id: userA.workspaceId }, select: { ownerUserId: true } }),
    ).toEqual({ ownerUserId: userA.userId });
    const duplicateAccount = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: emailA, password: 'correct horse battery staple' },
    });
    expect(duplicateAccount.statusCode).toBe(409);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: emailA.toUpperCase(),
        password: 'correct horse battery staple',
      },
    });
    expect(login.statusCode).toBe(200);
    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: emailA, password: 'not the correct password' },
    });
    expect(wrongPassword.statusCode).toBe(401);
    const rateLimitedStatuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        remoteAddress: '192.0.2.222',
        payload: {
          email: `unknown-${attempt}@example.test`,
          password: 'correct horse battery staple',
        },
      });
      rateLimitedStatuses.push(response.statusCode);
    }
    expect(rateLimitedStatuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(rateLimitedStatuses[5]).toBe(429);

    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist',
    });
    expect(unauthenticated.statusCode).toBe(401);
    const badCsrf = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist',
      headers: { cookie: userA.sessionCookie },
      payload: { kind: 'fomo', subject: 'some_trader' },
    });
    expect(badCsrf.statusCode).toBe(403);

    const saved = await app.inject({
      method: 'POST',
      url: '/api/v1/watchlist',
      headers: { cookie: userA.sessionCookie, 'x-csrf-token': userA.csrfToken },
      payload: { kind: 'fomo', subject: 'some_trader' },
    });
    expect(saved.statusCode).toBe(201);
    const entryId = saved.json().data.id as string;
    expect(saved.json().data.workspaceId).toBe(userA.workspaceId);
    const otherUserList = await app.inject({
      method: 'GET',
      url: '/api/v1/watchlist',
      headers: { cookie: userB.sessionCookie },
    });
    expect(otherUserList.json().data).toEqual([]);
    const privateAlert = await db.alert.create({
      data: {
        userId: userA.userId,
        workspaceId: userA.workspaceId,
        externalId: `test:${suffix}:alert`,
        platform: 'test',
        tokenAddress: 'test-token',
        side: 'observed',
        occurredAt: new Date(),
      },
    });
    const otherUserAlerts = await app.inject({
      method: 'GET',
      url: '/api/v1/alerts',
      headers: { cookie: userB.sessionCookie },
    });
    expect(otherUserAlerts.json().data).toEqual([]);
    const otherUserRead = await app.inject({
      method: 'PATCH',
      url: `/api/v1/alerts/${privateAlert.id}/read`,
      headers: { cookie: userB.sessionCookie, 'x-csrf-token': userB.csrfToken },
    });
    expect(otherUserRead.statusCode).toBe(404);
    const preferenceUpdate = await app.inject({
      method: 'PATCH',
      url: '/api/v1/alert-preferences',
      headers: {
        cookie: userA.sessionCookie,
        'x-csrf-token': userA.csrfToken,
      },
      payload: { enabled: false, minimumUsdValue: '125.500000000000000001' },
    });
    expect(preferenceUpdate.statusCode).toBe(200);
    const otherUserPreference = await app.inject({
      method: 'GET',
      url: '/api/v1/alert-preferences',
      headers: { cookie: userB.sessionCookie },
    });
    expect(otherUserPreference.json().data.enabled).toBe(true);
    const deletePreference = await app.inject({
      method: 'DELETE',
      url: '/api/v1/alert-preferences',
      headers: {
        cookie: userA.sessionCookie,
        'x-csrf-token': userA.csrfToken,
      },
    });
    expect(deletePreference.statusCode).toBe(204);
    const unauthorizedDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/watchlist/${entryId}`,
      headers: { cookie: userB.sessionCookie, 'x-csrf-token': userB.csrfToken },
    });
    expect(unauthorizedDelete.statusCode).toBe(404);
    const renamed = await app.inject({
      method: 'PATCH',
      url: `/api/v1/watchlist/${entryId}`,
      headers: { cookie: userA.sessionCookie, 'x-csrf-token': userA.csrfToken },
      payload: { subject: 'renamed_trader' },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().data.subject).toBe('renamed_trader');
    const ownDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/watchlist/${entryId}`,
      headers: { cookie: userA.sessionCookie, 'x-csrf-token': userA.csrfToken },
    });
    expect(ownDelete.statusCode).toBe(204);

    const profiles = await Promise.all([
      db.traderProfile.create({ data: { platform: 'test', handle: handleA } }),
      db.traderProfile.create({ data: { platform: 'test', handle: handleB } }),
    ]);
    await Promise.all(
      profiles.map((profile) =>
        db.identityEvidence.create({
          data: {
            profileId: profile.id,
            xHandle: 'shared_x_handle',
            normalizedXHandle: 'shared_x_handle',
            source: 'integration-test',
            evidenceType: 'test',
          },
        }),
      ),
    );
    const wallet = await db.wallet.create({
      data: {
        address: evmAddress,
        normalizedAddress: evmAddress.toLowerCase(),
        chain: 'evm',
        platform: 'test',
        profileId: profiles[0]!.id,
      },
    });
    await expect(
      db.wallet.create({
        data: {
          address: evmAddress.toUpperCase().replace('0X', '0x'),
          normalizedAddress: evmAddress.toLowerCase(),
          chain: 'evm',
          platform: 'test',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const firstTrade = {
      externalId: `test:${suffix}:1`,
      provider: 'integration-test',
      providerTradeId: `trade-${suffix}`,
      chain: 'evm',
      transactionId: `tx-${suffix}`,
      eventIndex: 1,
      walletId: wallet.id,
      traderProfileId: profiles[0]!.id,
      walletAddress: evmAddress.toLowerCase(),
      platform: 'test',
      tokenAddress: '0xtoken',
      side: 'buy',
      amount: '1.000000000000000001',
      tradedAt: new Date(),
    };
    await db.trade.create({ data: firstTrade });
    await expect(
      db.trade.create({
        data: {
          ...firstTrade,
          externalId: `test:${suffix}:2`,
          providerTradeId: `trade-${suffix}-different`,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const observedAt = new Date();
    const firstPosition = {
      walletId: wallet.id,
      traderProfileId: profiles[0]!.id,
      walletAddress: evmAddress.toLowerCase(),
      platform: 'test',
      tokenAddress: '0xtoken-position',
      quantity: '2.123456789012345678',
      observedAt,
      sourceTimestamp: observedAt,
      dataMode: 'polled',
    };
    await db.positionSnapshot.create({ data: firstPosition });
    await expect(
      db.positionSnapshot.create({ data: firstPosition }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const syncState = await db.providerSyncState.create({
      data: {
        provider: 'integration-test',
        resourceKey: suffix,
        lastSuccessfulSyncAt: new Date(),
      },
    });
    expect(syncState.lastSuccessfulSyncAt).toBeInstanceOf(Date);

    const pageOne = await app.inject({
      method: 'GET',
      url: `/api/v1/traders?search=${suffix}&limit=1`,
    });
    expect(pageOne.statusCode).toBe(200);
    const responsePage = pageOne.json() as {
      data: Array<{ id: string }>;
      pagination: { nextCursor: string | null; hasMore: boolean };
    };
    expect(responsePage.data).toHaveLength(1);
    expect(responsePage.pagination.hasMore).toBe(true);
    const pageTwo = await app.inject({
      method: 'GET',
      url: `/api/v1/traders?search=${suffix}&limit=1&cursor=${responsePage.pagination.nextCursor}`,
    });
    expect(pageTwo.json().data).toHaveLength(1);

    const password = await db.user.findUniqueOrThrow({
      where: { id: userA.userId },
    });
    expect(password.passwordHash).not.toContain('correct horse battery staple');
  });
});
