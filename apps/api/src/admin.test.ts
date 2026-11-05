import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApiApp } from './app.js';
import { parseAdminUserIds, parseAdminXUserIds, parseAdminXUsernames } from './admin.js';

const adminId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';

function mockDatabase(userId = adminId, xUserId: string | null = null, username = 'maziiiarkrm') {
  const count = vi.fn(async () => 0);
  const groupBy = vi.fn(async () => []);
  const findMany = vi.fn(async () => []);
  const findUnique = vi.fn(async () => ({
    id: 'session-id', expiresAt: new Date(Date.now() + 60_000), csrfToken: 'csrf',
    user: { id: userId, email: 'private@example.test', passwordHash: 'secret', createdAt: new Date(), xOAuthAccount: xUserId ? { xUserId, username, displayName: 'Mazi' } : null, workspace: { id: 'workspace-id', notificationEmail: 'private@example.test' } },
  }));
  const model = () => ({ count, groupBy, findMany, findUnique, findFirst: vi.fn(async () => null), aggregate: vi.fn(async () => ({ _max: { updatedAt: null, startedAt: null } })) });
  const prisma = {
    userSession: { findUnique }, user: model(), workspace: model(), xOAuthAccount: model(), telegramAccount: model(), watchedCoin: model(), watchlistPerson: model(), watchlistWallet: model(), comboWatchlist: model(), alert: model(), alertPreference: model(), providerSyncRun: model(), providerSyncState: model(), ingestionEvent: model(), deliveryOutbox: model(), deliveryAttempt: model(), $queryRaw: vi.fn(async () => [{ count: 0n }]),
  };
  return { prisma, count, findUnique };
}

describe('admin authorization', () => {
  let app: FastifyInstance | undefined;
  beforeEach(() => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
    vi.stubEnv('ADMIN_X_USER_IDS', '');
    vi.stubEnv('ADMIN_X_USERNAMES', '');
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.unstubAllEnvs();
  });

  it('parses only a complete, valid UUID allowlist and fails closed', () => {
    expect(parseAdminUserIds(`${adminId}, ${otherId}`)).toEqual(new Set([adminId, otherId]));
    expect(parseAdminUserIds(undefined).size).toBe(0);
    expect(parseAdminUserIds('not-a-uuid').size).toBe(0);
    expect(parseAdminUserIds(`${adminId},broken`).size).toBe(0);
    expect(parseAdminXUserIds('123456789, 987654321')).toEqual(new Set(['123456789', '987654321']));
    expect(parseAdminXUserIds('')).toEqual(new Set());
    expect(parseAdminXUserIds('not-an-x-id')).toEqual(new Set());
    expect(parseAdminXUsernames('@MaziIIarkrm,alice_1')).toEqual(new Set(['maziiiarkrm', 'alice_1']));
    expect(parseAdminXUsernames('bad handle')).toEqual(new Set());
  });

  it('returns the normal unauthenticated response without running aggregates', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    const { prisma, count } = mockDatabase();
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/overview' });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHENTICATED');
    expect(count).not.toHaveBeenCalled();
  });

  it.each([undefined, 'malformed', `${adminId},malformed`])('denies authenticated access for invalid allowlist %s before aggregate queries', async (allowlist) => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    if (allowlist !== undefined) vi.stubEnv('ADMIN_USER_IDS', allowlist);
    const { prisma, count } = mockDatabase();
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/overview', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('private@example.test');
    expect(count).not.toHaveBeenCalled();
  });

  it('denies a signed-in non-admin before any protected aggregate query', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', adminId);
    const { prisma, count } = mockDatabase(otherId);
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/accounts', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(404);
    expect(count).not.toHaveBeenCalled();
  });

  it('allows the linked, immutable X account ID without relying on its mutable username', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
    vi.stubEnv('ADMIN_X_USER_IDS', '2244994945');
    const { prisma, count } = mockDatabase(otherId, '2244994945');
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/overview', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.currentAdmin.workspaceCount).toBe(1);
    expect(count).toHaveBeenCalled();
  });

  it('does not grant access based on the mutable X username alone', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
    vi.stubEnv('ADMIN_X_USER_IDS', '2244994945');
    const { prisma, count } = mockDatabase(otherId, '987654321');
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/overview', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(404);
    expect(count).not.toHaveBeenCalled();
  });

  it('allows the explicitly configured, linked X username case-insensitively', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
    vi.stubEnv('ADMIN_X_USER_IDS', '');
    vi.stubEnv('ADMIN_X_USERNAMES', '@MAZIIIARKRM');
    const { prisma, count } = mockDatabase(otherId, '2244994945', 'maziiiarkrm');
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/overview', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(200);
    expect(count).toHaveBeenCalled();
  });

  it('denies an X account whose username is not in the username allowlist', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
    vi.stubEnv('ADMIN_X_USER_IDS', '');
    vi.stubEnv('ADMIN_X_USERNAMES', 'maziiiarkrm');
    const { prisma, count } = mockDatabase(otherId, '2244994945', 'someone_else');
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/accounts', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(404);
    expect(count).not.toHaveBeenCalled();
  });

  it('allows the configured UUID and returns a real zero-valued aggregate', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', adminId.toUpperCase());
    const { prisma, count } = mockDatabase();
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/overview?window=24h', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({ window: '24h', accounts: { total: 0, signups: 0 }, resources: { watchedCoins: 0 }, currentAdmin: { workspaceCount: 1 } });
    expect(count).toHaveBeenCalled();
  });

  it.each(['24h', '7d', '30d'] as const)('bounds signup counts to the selected %s UTC window', async (window) => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', adminId);
    const { prisma } = mockDatabase();
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: `/api/v1/admin/overview?window=${window}`, headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.window).toBe(window);
    expect(prisma.user.count).toHaveBeenCalledWith(expect.objectContaining({ where: { createdAt: { gte: expect.any(Date) } } }));
    const start = new Date(response.json().data.windowStart).getTime();
    const expectedDuration = window === '24h' ? 24 : window === '7d' ? 168 : 720;
    expect(Date.now() - start).toBeGreaterThan(expectedDuration * 60 * 60 * 1000 - 5000);
    expect(Date.now() - start).toBeLessThan(expectedDuration * 60 * 60 * 1000 + 5000);
  });

  it('paginates account summaries, returns the authorized contact email, and omits secrets for optional identities', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', adminId);
    const { prisma } = mockDatabase();
    const first = { id: adminId, email: 'fixture@example.test', createdAt: new Date('2026-01-01T00:00:00Z'), xOAuthAccount: null, workspace: null };
    const second = { ...first, id: otherId };
    prisma.user.findMany = vi.fn(async () => [first, second]) as never;
    const rows = [{ userId: adminId, _count: { _all: 2 } }];
    prisma.watchedCoin.groupBy = vi.fn(async () => rows) as never;
    prisma.watchlistPerson.groupBy = vi.fn(async () => []) as never;
    prisma.watchlistWallet.groupBy = vi.fn(async () => []) as never;
    prisma.comboWatchlist.groupBy = vi.fn(async () => []) as never;
    prisma.alert.groupBy = vi.fn(async () => []) as never;
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/accounts?limit=1&search=alice', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().pagination.nextCursor).toBe(adminId);
    expect(response.json().data[0]).toMatchObject({ id: adminId, email: 'fixture@example.test', xUsername: null, workspace: null, resources: { coins: 2 } });
    expect(response.body).not.toContain('passwordHash');
    expect(response.body).not.toContain('walletAddress');
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 2, where: expect.any(Object) }));
  });

  it('returns empty operations metrics and unknown worker health when the private lookup fails', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', adminId);
    vi.stubEnv('WORKER_INTERNAL_URL', 'http://worker.internal');
    const { prisma } = mockDatabase();
    const workerFetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      throw new DOMException('private worker endpoint timed out', 'TimeoutError');
    });
    app = await createApiApp({ prisma: prisma as never, workerFetcher });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/operations', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({ worker: { status: 'unknown', reason: 'unavailable', data: null }, sync: { aggregates: [], states: [], recentRuns: [] }, ingestion: [], delivery: { outbox: [], attempts: [], queue: { pendingCount: 0, processingCount: 0, blockedCount: 0, oldestPendingAgeSeconds: null, oldestProcessingAgeSeconds: null, lastOutboxActivityAt: null, lastDeliveryAttemptAt: null, stale: false } } });
    expect(response.body).not.toContain('private worker endpoint unavailable');
    expect(workerFetcher).toHaveBeenCalledTimes(1);
  });

  it('summarizes populated operations and filters worker health to statuses and quotas', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', adminId);
    vi.stubEnv('WORKER_INTERNAL_URL', 'http://worker.internal');
    const { prisma } = mockDatabase();
    prisma.providerSyncRun.groupBy = vi.fn(async () => [{ provider: 'helius', status: 'failed', errorCode: 'SYNC_FAILED', _count: { _all: 2 }, _sum: { recordsRead: 10, recordsWritten: 8 } }]) as never;
    prisma.providerSyncState.groupBy = vi.fn(async () => [{ provider: 'helius', holdingsStatus: 'supported', tradesStatus: 'partial', lastErrorCode: 'RATE_LIMITED', _count: { _all: 3 } }]) as never;
    prisma.ingestionEvent.groupBy = vi.fn(async () => [{ provider: 'pumpdev', eventType: 'trade', dataMode: 'realtime', errorCode: null, _count: { _all: 4 } }]) as never;
    prisma.deliveryOutbox.groupBy = vi.fn(async () => [{ channel: 'email', status: 'failed', lastErrorCode: 'DELIVERY_FAILED', _count: { _all: 1 } }]) as never;
    prisma.deliveryAttempt.groupBy = vi.fn(async () => [{ status: 'permanent_failure', errorCode: 'DELIVERY_FAILED', _count: { _all: 1 } }]) as never;
    prisma.providerSyncRun.findMany = vi.fn(async () => [{ provider: 'helius', status: 'failed', startedAt: new Date(), finishedAt: new Date(), recordsRead: 10, recordsWritten: 8, errorCode: 'SYNC_FAILED' }]) as never;
    const workerFetcher = vi.fn(async () => Response.json({ status: 'ok', stream: 'running', token: 'worker-secret', chatId: 'private-chat', pumpdevSubscriptions: { limit: 10, wallets: 2, tokens: 3, omitted: 0, apiKey: 'secret' } }));
    app = await createApiApp({ prisma: prisma as never, workerFetcher });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/operations?window=30d', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.sync.aggregates[0]).toMatchObject({ provider: 'helius', status: 'failed', runs: 2, recordsRead: 10 });
    expect(response.json().data.delivery.outbox[0]).toMatchObject({ channel: 'email', status: 'failed', count: 1 });
    expect(response.json().data.worker.data).toMatchObject({ status: 'ok', statuses: { stream: 'running' }, pumpdevSubscriptions: { limit: 10, wallets: 2 } });
    expect(response.body).not.toContain('worker-secret');
    expect(response.body).not.toContain('private-chat');
    expect(response.body).not.toContain('apiKey');
  });

  it('flags delivery queues whose pending or processing outbox items exceed the stale threshold', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', adminId);
    const { prisma } = mockDatabase();
    const now = Date.now();
    const pendingCreatedAt = new Date(now - 20 * 60_000);
    const processingUpdatedAt = new Date(now - 18 * 60_000);
    prisma.deliveryOutbox.groupBy = vi.fn(async (args: unknown) => {
      const where = (args as { where?: { status?: { in?: string[] } } }).where;
      return where?.status?.in ? [
        { channel: 'email', status: 'pending', _count: { _all: 2 } },
        { channel: 'telegram', status: 'processing', _count: { _all: 1 } },
        { channel: 'email', status: 'blocked', _count: { _all: 1 } },
      ] : [];
    }) as never;
    prisma.deliveryOutbox.findFirst = vi.fn()
      .mockResolvedValueOnce({ createdAt: pendingCreatedAt })
      .mockResolvedValueOnce({ nextAttemptAt: new Date(now - 20 * 60_000) })
      .mockResolvedValueOnce({ updatedAt: processingUpdatedAt }) as never;
    prisma.deliveryOutbox.aggregate = vi.fn(async () => ({ _max: { updatedAt: new Date(now - 5 * 60_000) } })) as never;
    prisma.deliveryAttempt.aggregate = vi.fn(async () => ({ _max: { startedAt: new Date(now - 3 * 60_000) } })) as never;
    app = await createApiApp({ prisma: prisma as never });
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/operations', headers: { cookie: 'cti_session=valid-session' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.delivery.queue).toMatchObject({ pendingCount: 2, processingCount: 1, blockedCount: 1, staleThresholdSeconds: 900, stale: true, staleStatus: 'pending' });
    expect(response.json().data.delivery.queue.oldestPendingAgeSeconds).toBeGreaterThanOrEqual(1200);
    expect(response.json().data.delivery.queue.oldestPendingOverdueSeconds).toBeGreaterThanOrEqual(1200);
    expect(response.json().data.delivery.queue.oldestProcessingAgeSeconds).toBeGreaterThanOrEqual(1080);
    expect(typeof response.json().data.delivery.queue.lastOutboxActivityAt).toBe('string');
    expect(typeof response.json().data.delivery.queue.lastDeliveryAttemptAt).toBe('string');
  });
});
