import { afterAll, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { createApiApp } from './app.js';

const enabled = process.env.RUN_DB_INTEGRATION === 'true';
const describeDatabase = describe.skipIf(!enabled);
const db = new PrismaClient();

describeDatabase('admin dashboard PostgreSQL/API integration', () => {
  let app: FastifyInstance | undefined;
  let userId: string | undefined;
  const email = `admin-fixture-${randomUUID()}@example.test`;
  const sessionToken = `admin-fixture-${randomUUID()}`;
  const workspaceId = randomUUID();
  const coinAddress = `fixture-coin-${randomUUID()}`;

  afterAll(async () => {
    await app?.close();
    if (userId) await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
    vi.unstubAllEnvs();
  });

  it('serves bounded aggregates and privacy-safe account summaries from fixture-only records', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
    vi.stubEnv('WORKER_INTERNAL_URL', '');
    const fixture = await db.user.create({
      data: {
        email,
        passwordHash: 'integration-test-only-hash',
        workspace: { create: { id: workspaceId, name: 'Admin fixture workspace', notificationEmail: 'contact-secret@example.test' } },
      },
      select: { id: true },
    });
    userId = fixture.id;
    await db.watchedCoin.create({ data: { userId, workspaceId, network: 'solana', address: coinAddress, normalizedAddress: coinAddress } });
    await db.userSession.create({
      data: { userId, tokenHash: createHash('sha256').update(sessionToken).digest('hex'), csrfToken: 'integration-csrf', expiresAt: new Date(Date.now() + 60_000) },
    });
    vi.stubEnv('ADMIN_USER_IDS', userId);
    app = await createApiApp({ prisma: db });
    const headers = { cookie: `cti_session=${sessionToken}` };

    const overview = await app.inject({ method: 'GET', url: '/api/v1/admin/overview?window=24h', headers });
    expect(overview.statusCode).toBe(200);
    const summary = overview.json().data;
    expect(summary.currentAdmin.workspaceCount).toBe(1);
    expect(summary.resources.watchedCoins).toBeGreaterThanOrEqual(1);
    expect(summary.adoption.coinAccounts.numerator).toBeGreaterThanOrEqual(1);
    expect(summary.adoption.coinAccounts.denominator).toBeGreaterThanOrEqual(summary.adoption.coinAccounts.numerator);
    expect(summary.adoption.coinAccounts.percentage).toBe(Math.round((summary.adoption.coinAccounts.numerator / summary.adoption.coinAccounts.denominator) * 10_000) / 100);

    const directory = await app.inject({ method: 'GET', url: `/api/v1/admin/accounts?search=${userId}`, headers });
    expect(directory.statusCode).toBe(200);
    expect(directory.json().data[0]).toMatchObject({ id: userId, email: 'contact-secret@example.test', resources: { coins: 1 }, workspace: { notificationEmailVerified: false, telegramLinked: false, telegramUsername: null } });
    expect(directory.body).not.toContain(coinAddress);
    expect(directory.body).not.toContain('passwordHash');

    const usage = await app.inject({ method: 'GET', url: `/api/v1/admin/accounts/${userId}`, headers });
    expect(usage.statusCode).toBe(200);
    expect(usage.json().data.usage.coins).toBe(1);
    expect(usage.body).not.toContain('contact-secret@example.test');
    expect(usage.body).not.toContain(coinAddress);

    const operations = await app.inject({ method: 'GET', url: '/api/v1/admin/operations', headers });
    expect(operations.statusCode).toBe(200);
    expect(operations.json().data.founder.accountsWithAlertRules).toBeGreaterThanOrEqual(0);
    expect(operations.json().data.delivery.queue.staleThresholdSeconds).toBe(900);
    expect(typeof operations.json().data.delivery.queue.stale).toBe('boolean');
    expect(operations.json().data.delivery.queue.pendingCount).toBeGreaterThanOrEqual(0);
  });
});
