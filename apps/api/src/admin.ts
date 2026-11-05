import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { requireUser } from './auth.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const windowSchema = z.enum(['24h', '7d', '30d']).default('7d');
const pageSchema = z.object({
  search: z.string().trim().max(100).optional(),
  cursor: z.string().regex(uuidPattern).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export function parseAdminUserIds(value: string | undefined): Set<string> {
  if (!value?.trim()) return new Set();
  const entries = value.split(',').map((entry) => entry.trim());
  if (entries.some((entry) => !uuidPattern.test(entry))) return new Set();
  return new Set(entries.map((entry) => entry.toLowerCase()));
}

export function parseAdminXUserIds(value: string | undefined): Set<string> {
  if (!value?.trim()) return new Set();
  const entries = value.split(',').map((entry) => entry.trim());
  if (entries.some((entry) => !/^\d{1,32}$/.test(entry))) return new Set();
  return new Set(entries);
}

export function parseAdminXUsernames(value: string | undefined): Set<string> {
  if (!value?.trim()) return new Set();
  const entries = value.split(',').map((entry) => entry.trim().replace(/^@/, ''));
  if (entries.some((entry) => !/^[a-z0-9_]{1,15}$/i.test(entry))) return new Set();
  return new Set(entries.map((entry) => entry.toLowerCase()));
}

async function authorizeAdmin(
  request: FastifyRequest,
  reply: FastifyReply,
  prisma: PrismaClient,
) {
  const user = await requireUser(request, reply, prisma);
  if (!user) {
    request.log.info({ requestId: request.id, outcome: 'unauthenticated' }, 'Admin access');
    return null;
  }
  const admins = parseAdminUserIds(process.env.ADMIN_USER_IDS);
  const xAdmins = parseAdminXUserIds(process.env.ADMIN_X_USER_IDS);
  const xUsernames = parseAdminXUsernames(process.env.ADMIN_X_USERNAMES);
  const username = user.xOAuthAccount?.username.trim().replace(/^@/, '').toLowerCase();
  const isAdmin = admins.has(user.id.toLowerCase()) || Boolean(
    user.xOAuthAccount && xAdmins.has(user.xOAuthAccount.xUserId),
  ) || Boolean(username && xUsernames.has(username));
  if (!isAdmin) {
    request.log.info({ requestId: request.id, userId: user.id, outcome: 'denied' }, 'Admin access');
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found.', requestId: request.id } });
    return null;
  }
  request.log.info({ requestId: request.id, userId: user.id, outcome: 'allowed' }, 'Admin access');
  return user;
}

function windowStart(window: '24h' | '7d' | '30d', now = new Date()) {
  const hours = window === '24h' ? 24 : window === '7d' ? 24 * 7 : 24 * 30;
  return new Date(now.getTime() - hours * 60 * 60 * 1000);
}

async function countDistinctUsers(prisma: PrismaClient, model: 'watchedCoin' | 'watchlistPerson' | 'watchlistWallet') {
  const query = model === 'watchedCoin'
    ? Prisma.sql`SELECT COUNT(DISTINCT "userId")::bigint AS count FROM "WatchedCoin"`
    : model === 'watchlistPerson'
      ? Prisma.sql`SELECT COUNT(DISTINCT "userId")::bigint AS count FROM "WatchlistPerson"`
      : Prisma.sql`SELECT COUNT(DISTINCT "userId")::bigint AS count FROM "WatchlistWallet" WHERE "personId" IS NULL`;
  const [result] = await prisma.$queryRaw<Array<{ count: bigint }>>(query);
  return Number(result?.count ?? 0);
}

async function countAlertWorkspaces(prisma: PrismaClient) {
  const [result] = await prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`SELECT COUNT(DISTINCT "workspaceId")::bigint AS count FROM "ComboWatchlist" WHERE "enabled" = true`);
  return Number(result?.count ?? 0);
}

async function countAccountsWithAlertRules(prisma: PrismaClient, multipleOnly = false) {
  const query = multipleOnly
    ? Prisma.sql`SELECT COUNT(*)::bigint AS count FROM (SELECT "userId" FROM "ComboWatchlist" GROUP BY "userId" HAVING COUNT(*) > 1) AS accounts_with_multiple_rules`
    : Prisma.sql`SELECT COUNT(DISTINCT "userId")::bigint AS count FROM "ComboWatchlist"`;
  const [result] = await prisma.$queryRaw<Array<{ count: bigint }>>(query);
  return Number(result?.count ?? 0);
}

const growthMetrics = ['signups', 'coins', 'traders', 'alertRules', 'delivered'] as const;
type GrowthMetric = (typeof growthMetrics)[number];

async function getGrowth(prisma: PrismaClient, window: '24h' | '7d' | '30d', since: Date, now: Date) {
  const durationMs = now.getTime() - since.getTime();
  const previousStart = new Date(since.getTime() - durationMs);
  const bucketExpression = window === '24h'
    ? Prisma.sql`date_trunc('hour', happened_at AT TIME ZONE 'UTC')`
    : Prisma.sql`date_trunc('day', happened_at AT TIME ZONE 'UTC')`;
  const rows = await prisma.$queryRaw<Array<{ metric: GrowthMetric; bucket: Date; period: 'current' | 'previous'; count: bigint }>>(Prisma.sql`
    WITH events AS (
      SELECT 'signups'::text AS metric, "createdAt" AS happened_at FROM "User"
      WHERE "createdAt" >= ${previousStart} AND "createdAt" < ${now}
      UNION ALL
      SELECT 'coins'::text, "createdAt" FROM "WatchedCoin"
      WHERE "createdAt" >= ${previousStart} AND "createdAt" < ${now}
      UNION ALL
      SELECT 'traders'::text, "createdAt" FROM "WatchlistPerson"
      WHERE "createdAt" >= ${previousStart} AND "createdAt" < ${now}
      UNION ALL
      SELECT 'alertRules'::text, "createdAt" FROM "ComboWatchlist"
      WHERE "createdAt" >= ${previousStart} AND "createdAt" < ${now}
      UNION ALL
      SELECT 'delivered'::text, "finishedAt" FROM "DeliveryAttempt"
      WHERE "status" = 'delivered' AND "finishedAt" IS NOT NULL
        AND "finishedAt" >= ${previousStart} AND "finishedAt" < ${now}
    )
    SELECT metric, ${bucketExpression} AS bucket,
      CASE WHEN happened_at >= ${since} THEN 'current' ELSE 'previous' END AS period,
      COUNT(*)::bigint AS count
    FROM events
    GROUP BY metric, bucket, period
    ORDER BY bucket ASC, metric ASC
  `);
  const current = Object.fromEntries(growthMetrics.map((metric) => [metric, 0])) as Record<GrowthMetric, number>;
  const previous = Object.fromEntries(growthMetrics.map((metric) => [metric, 0])) as Record<GrowthMetric, number>;
  const series = Object.fromEntries(growthMetrics.map((metric) => [metric, [] as Array<{ bucket: string; count: number }>])) as Record<GrowthMetric, Array<{ bucket: string; count: number }>>;
  for (const row of rows) {
    const count = Number(row.count);
    if (row.period === 'current') {
      current[row.metric] += count;
      series[row.metric].push({ bucket: row.bucket.toISOString(), count });
    } else {
      previous[row.metric] += count;
    }
  }
  return { unit: window === '24h' ? 'hour' : 'day', current, previous, series };
}

async function getSignupSetupFunnel(prisma: PrismaClient, since: Date, now: Date) {
  const [row] = await prisma.$queryRaw<Array<{ signups: bigint; withSavedResource: bigint; withAlertRule: bigint; withDeliveryChannel: bigint }>>(Prisma.sql`
    SELECT COUNT(*)::bigint AS signups,
      COUNT(*) FILTER (WHERE
        EXISTS (SELECT 1 FROM "WatchedCoin" coin WHERE coin."userId" = account."id") OR
        EXISTS (SELECT 1 FROM "WatchlistPerson" trader WHERE trader."userId" = account."id") OR
        EXISTS (SELECT 1 FROM "WatchlistWallet" wallet WHERE wallet."userId" = account."id")
      )::bigint AS "withSavedResource",
      COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM "ComboWatchlist" rule WHERE rule."userId" = account."id"
      ))::bigint AS "withAlertRule",
      COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM "Workspace" workspace
        WHERE workspace."ownerUserId" = account."id" AND (
          workspace."notificationEmailVerifiedAt" IS NOT NULL OR
          EXISTS (SELECT 1 FROM "TelegramAccount" telegram WHERE telegram."workspaceId" = workspace."id")
        )
      ))::bigint AS "withDeliveryChannel"
    FROM "User" account
    WHERE account."createdAt" >= ${since} AND account."createdAt" < ${now}
  `);
  return {
    signups: Number(row?.signups ?? 0n),
    withSavedResource: Number(row?.withSavedResource ?? 0n),
    withAlertRule: Number(row?.withAlertRule ?? 0n),
    withDeliveryChannel: Number(row?.withDeliveryChannel ?? 0n),
    definition: 'Accounts signed up in the selected UTC window, checked against their current saved resources, alert rules, and verified email or linked Telegram setup. This is setup status, not retention or time-to-conversion.',
  };
}

async function getDeliveryReliability(prisma: PrismaClient, since: Date) {
  const rows = await prisma.$queryRaw<Array<{ channel: string; status: string; count: bigint }>>(Prisma.sql`
    SELECT outbox."channel"::text AS channel, attempt."status"::text AS status, COUNT(*)::bigint AS count
    FROM "DeliveryAttempt" attempt
    JOIN "DeliveryOutbox" outbox ON outbox."id" = attempt."outboxId"
    WHERE attempt."startedAt" >= ${since}
    GROUP BY outbox."channel", attempt."status"
    ORDER BY outbox."channel", attempt."status"
  `);
  return rows.map((row) => ({ channel: row.channel, status: row.status, count: Number(row.count) }));
}

function adoptionRate(numerator: number, denominator: number) {
  return { numerator, denominator, percentage: denominator ? Math.round((numerator / denominator) * 10_000) / 100 : 0 };
}

function contactEmail(user: { email: string; xOAuthAccount: { xUserId: string } | null; workspace: { notificationEmail: string | null } | null }) {
  const email = user.workspace?.notificationEmail ?? (user.xOAuthAccount ? null : user.email);
  return email?.toLowerCase().endsWith('@accounts.signaldesk.invalid') ? null : email;
}

function safeErrorCode(value: string | null | undefined) {
  return value && /^[A-Z0-9_]{1,64}$/i.test(value) ? value : 'OTHER';
}

function safeWorkerStatus(value: unknown) {
  if (typeof value !== 'string') return 'unknown';
  return /^[a-z0-9_-]{1,32}$/i.test(value) ? value : 'unknown';
}

function workerHealthPayload(value: unknown) {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const fields = ['stream', 'sync', 'pumpfun', 'pumpdev', 'pumpportal', 'chainMonitoring', 'solana', 'robinhood', 'alertDelivery'];
  const statuses = Object.fromEntries(fields.filter((key) => key in record).map((key) => [key, safeWorkerStatus(record[key])]));
  let pumpdevSubscriptions: { limit: number; wallets: number; tokens: number; omitted: number } | null = null;
  const quotas = record.pumpdevSubscriptions;
  if (typeof quotas === 'object' && quotas !== null) {
    const q = quotas as Record<string, unknown>;
    if (['limit', 'wallets', 'tokens', 'omitted'].every((key) => Number.isSafeInteger(q[key]) && (q[key] as number) >= 0)) {
      pumpdevSubscriptions = { limit: q.limit as number, wallets: q.wallets as number, tokens: q.tokens as number, omitted: q.omitted as number };
    }
  }
  return { status: record.status === 'ok' ? 'ok' : 'unknown', statuses, pumpdevSubscriptions };
}

async function getWorkerHealth(fetcher: typeof fetch) {
  const configured = process.env.WORKER_INTERNAL_URL?.trim();
  if (!configured) return { status: 'unknown', reason: 'not_configured', data: null };
  try {
    const url = new URL('/health', configured);
    const response = await fetcher(url, { signal: AbortSignal.timeout(1500), headers: { accept: 'application/json' } });
    if (!response.ok) return { status: 'unknown', reason: 'unavailable', data: null };
    const data = workerHealthPayload(await response.json());
    return data ? { status: 'available', reason: null, data } : { status: 'unknown', reason: 'unavailable', data: null };
  } catch {
    return { status: 'unknown', reason: 'unavailable', data: null };
  }
}

export function registerAdminRoutes(app: FastifyInstance, prisma: PrismaClient, workerFetcher: typeof fetch = fetch) {
  app.get<{ Querystring: { window?: string } }>('/api/v1/admin/overview', async (request, reply) => {
    const admin = await authorizeAdmin(request, reply, prisma);
    if (!admin) return;
    const parsed = windowSchema.parse(request.query.window);
    const since = windowStart(parsed);
    const [users, workspaces, signups, xAccounts, verified, telegram, coins, people, wallets, combos, enabledCombos, activeCombos, alerts, enabledPreferences, coinUsers, personUsers, walletUsers, alertWorkspaces] = await Promise.all([
      prisma.user.count(), prisma.workspace.count(), prisma.user.count({ where: { createdAt: { gte: since } } }),
      prisma.xOAuthAccount.count(), prisma.workspace.count({ where: { notificationEmailVerifiedAt: { not: null } } }), prisma.telegramAccount.count(),
      prisma.watchedCoin.count(), prisma.watchlistPerson.count(), prisma.watchlistWallet.count({ where: { personId: null } }),
      prisma.comboWatchlist.count(), prisma.comboWatchlist.count({ where: { enabled: true } }), prisma.comboWatchlist.count({ where: { enabled: true, isActive: true } }),
      prisma.alert.count(), prisma.alertPreference.count({ where: { enabled: true } }), countDistinctUsers(prisma, 'watchedCoin'), countDistinctUsers(prisma, 'watchlistPerson'), countDistinctUsers(prisma, 'watchlistWallet'),
      countAlertWorkspaces(prisma),
    ]);
    return { data: {
      window: parsed, windowStart: since.toISOString(), generatedAt: new Date().toISOString(),
      currentAdmin: { workspaceCount: admin.workspace ? 1 : 0 },
      accounts: { total: users, signups: signups, xLinked: xAccounts, verifiedNotificationEmail: verified, telegramLinkedWorkspaces: telegram },
      workspaces: { total: workspaces },
      resources: { watchedCoins: coins, traders: people, standaloneWallets: wallets },
      alerts: { saved: combos, enabled: enabledCombos, active: activeCombos, events: alerts, enabledPreferences },
      adoption: {
        coinAccounts: adoptionRate(coinUsers, users), traderAccounts: adoptionRate(personUsers, users), walletAccounts: adoptionRate(walletUsers, users), alertWorkspaces: adoptionRate(alertWorkspaces, workspaces),
        denominator: 'Distinct accounts with a saved resource divided by all accounts; workspaces with an enabled ComboWatchlist divided by all workspaces. These are current adoption ratios, not activity rates.',
      },
      definitions: { signups: 'User.createdAt within the selected rolling UTC window', resources: 'Current saved WatchlistPerson, WatchlistWallet(personId is null), and WatchedCoin records', alerts: 'ComboWatchlist saved/enabled/isActive and persisted Alert event records', verifiedEmail: 'Workspace.notificationEmailVerifiedAt is set', telegram: 'A TelegramAccount record exists' },
      notTracked: ['revenue', 'billing or subscription plans', 'provider spend', 'email engagement', 'reliable active-user/session recency'],
    } };
  });

  app.get<{ Querystring: { search?: string; cursor?: string; limit?: string } }>('/api/v1/admin/accounts', async (request, reply) => {
    if (!await authorizeAdmin(request, reply, prisma)) return;
    const input = pageSchema.parse(request.query);
    const search = input.search;
    const uuidSearch = search && uuidPattern.test(search) ? search : undefined;
    const users = await prisma.user.findMany({
      where: search ? { OR: [...(uuidSearch ? [{ id: uuidSearch }] : []), { xOAuthAccount: { is: { username: { contains: search.replace(/^@/, ''), mode: 'insensitive' } } } }] } : undefined,
      orderBy: { id: 'asc' }, take: input.limit + 1, ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
      select: { id: true, email: true, createdAt: true, xOAuthAccount: { select: { xUserId: true, username: true, displayName: true } }, workspace: { select: { id: true, createdAt: true, notificationEmail: true, notificationEmailVerifiedAt: true, telegramAccount: { select: { username: true } } } } },
    });
    const hasMore = users.length > input.limit;
    const page = users.slice(0, input.limit);
    const ids = page.map((user) => user.id);
    const counts = await Promise.all([
      prisma.watchedCoin.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _count: { _all: true } }),
      prisma.watchlistPerson.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _count: { _all: true } }),
      prisma.watchlistWallet.groupBy({ by: ['userId'], where: { userId: { in: ids }, personId: null }, _count: { _all: true } }),
      prisma.comboWatchlist.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _count: { _all: true } }),
      prisma.alert.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _count: { _all: true } }),
    ]);
    const lookup = counts.map((rows) => new Map(rows.map((row) => [row.userId, row._count._all])));
    return {
      data: page.map((user) => ({
      id: user.id, email: contactEmail(user), createdAt: user.createdAt, xUsername: user.xOAuthAccount?.username ?? null, xDisplayName: user.xOAuthAccount?.displayName ?? null,
      workspace: user.workspace ? { id: user.workspace.id, createdAt: user.workspace.createdAt, notificationEmailVerified: Boolean(user.workspace.notificationEmailVerifiedAt), telegramLinked: Boolean(user.workspace.telegramAccount), telegramUsername: user.workspace.telegramAccount?.username ?? null } : null,
      resources: { coins: lookup[0]!.get(user.id) ?? 0, traders: lookup[1]!.get(user.id) ?? 0, standaloneWallets: lookup[2]!.get(user.id) ?? 0 },
      alerts: { saved: lookup[3]!.get(user.id) ?? 0, events: lookup[4]!.get(user.id) ?? 0 },
      })),
      pagination: { limit: input.limit, hasMore, nextCursor: hasMore ? page.at(-1)?.id ?? null : null },
    };
  });

  app.get<{ Params: { id: string } }>('/api/v1/admin/accounts/:id', async (request, reply) => {
    if (!await authorizeAdmin(request, reply, prisma)) return;
    const { id } = z.object({ id: z.string().regex(uuidPattern) }).parse(request.params);
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, createdAt: true, xOAuthAccount: { select: { username: true, displayName: true } }, workspace: { select: { id: true, createdAt: true, notificationEmailVerifiedAt: true, telegramAccount: { select: { userId: true } } } } } });
    if (!user) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found.', requestId: request.id } });
    const [coins, traders, wallets, combos, activeCombos, alerts, deliveries] = await Promise.all([
      prisma.watchedCoin.count({ where: { userId: id } }), prisma.watchlistPerson.count({ where: { userId: id } }), prisma.watchlistWallet.count({ where: { userId: id, personId: null } }),
      prisma.comboWatchlist.count({ where: { userId: id } }), prisma.comboWatchlist.count({ where: { userId: id, enabled: true, isActive: true } }), prisma.alert.count({ where: { userId: id } }), prisma.deliveryOutbox.count({ where: { userId: id } }),
    ]);
    return { data: { id: user.id, createdAt: user.createdAt, xUsername: user.xOAuthAccount?.username ?? null, xDisplayName: user.xOAuthAccount?.displayName ?? null,
      workspace: user.workspace ? { id: user.workspace.id, createdAt: user.workspace.createdAt, notificationEmailVerified: Boolean(user.workspace.notificationEmailVerifiedAt), telegramLinked: Boolean(user.workspace.telegramAccount) } : null,
      usage: { coins, traders, standaloneWallets: wallets, savedAlerts: combos, activeAlerts: activeCombos, alertEvents: alerts, deliveryRecords: deliveries } } };
  });

  app.get<{ Querystring: { window?: string } }>('/api/v1/admin/operations', async (request, reply) => {
    if (!await authorizeAdmin(request, reply, prisma)) return;
    const parsed = windowSchema.parse(request.query.window);
    const now = new Date();
    const since = windowStart(parsed, now);
    const staleThresholdSeconds = 15 * 60;
    const staleCutoff = new Date(now.getTime() - staleThresholdSeconds * 1000);
    const [syncRuns, syncStates, ingestion, outbox, attempts, queue, oldestPending, oldestPendingOverdue, oldestProcessing, lastOutboxActivity, lastDeliveryAttempt, accountsWithAlertRules, accountsWithMultipleAlertRules, growth, signupFunnel, deliveryReliability, worker] = await Promise.all([
      prisma.providerSyncRun.groupBy({ by: ['provider', 'status', 'errorCode'], where: { startedAt: { gte: since } }, _count: { _all: true }, _sum: { recordsRead: true, recordsWritten: true } }),
      prisma.providerSyncState.groupBy({ by: ['provider', 'holdingsStatus', 'tradesStatus', 'lastErrorCode'], _count: { _all: true } }),
      prisma.ingestionEvent.groupBy({ by: ['provider', 'eventType', 'dataMode', 'errorCode'], where: { receivedAt: { gte: since } }, _count: { _all: true } }),
      prisma.deliveryOutbox.groupBy({ by: ['channel', 'status', 'lastErrorCode'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
      prisma.deliveryAttempt.groupBy({ by: ['status', 'errorCode'], where: { startedAt: { gte: since } }, _count: { _all: true } }),
      prisma.deliveryOutbox.groupBy({ by: ['channel', 'status'], where: { status: { in: ['pending', 'processing', 'blocked'] } }, _count: { _all: true } }),
      prisma.deliveryOutbox.findFirst({ where: { status: 'pending' }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
      prisma.deliveryOutbox.findFirst({ where: { status: 'pending', nextAttemptAt: { lte: staleCutoff } }, orderBy: { nextAttemptAt: 'asc' }, select: { nextAttemptAt: true } }),
      prisma.deliveryOutbox.findFirst({ where: { status: 'processing' }, orderBy: { updatedAt: 'asc' }, select: { updatedAt: true } }),
      prisma.deliveryOutbox.aggregate({ _max: { updatedAt: true } }),
      prisma.deliveryAttempt.aggregate({ _max: { startedAt: true } }),
      countAccountsWithAlertRules(prisma),
      countAccountsWithAlertRules(prisma, true),
      getGrowth(prisma, parsed, since, now),
      getSignupSetupFunnel(prisma, since, now),
      getDeliveryReliability(prisma, since),
      getWorkerHealth(workerFetcher),
    ]);
    const [recentRuns, providers] = await Promise.all([
      prisma.providerSyncRun.findMany({ where: { startedAt: { gte: since } }, orderBy: { startedAt: 'desc' }, take: 50, select: { provider: true, status: true, startedAt: true, finishedAt: true, recordsRead: true, recordsWritten: true, errorCode: true } }),
      Promise.resolve({ pumpfomo: Boolean(process.env.PUMPFOMO_API_KEY), fomo: Boolean(process.env.FOMO_API_KEY), bitquery: Boolean(process.env.BITQUERY_API_TOKEN), pumpApi: Boolean(process.env.PUMP_API_KEY), helius: Boolean(process.env.HELIUS_API_KEY), solanaRpc: Boolean(process.env.SOLANA_RPC_URL), robinhoodRpc: Boolean(process.env.ROBINHOOD_RPC_URL), x: Boolean(process.env.X_API_BEARER_TOKEN), email: Boolean(process.env.RESEND_API_KEY || process.env.EMAIL_DELIVERY_ENDPOINT), telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN) }),
    ]);
    const pendingCount = queue.filter((row) => row.status === 'pending').reduce((sum, row) => sum + row._count._all, 0);
    const processingCount = queue.filter((row) => row.status === 'processing').reduce((sum, row) => sum + row._count._all, 0);
    const blockedCount = queue.filter((row) => row.status === 'blocked').reduce((sum, row) => sum + row._count._all, 0);
    const oldestPendingAgeSeconds = oldestPending ? Math.max(0, Math.floor((now.getTime() - oldestPending.createdAt.getTime()) / 1000)) : null;
    const oldestPendingOverdueSeconds = oldestPendingOverdue?.nextAttemptAt
      ? Math.max(0, Math.floor((now.getTime() - oldestPendingOverdue.nextAttemptAt.getTime()) / 1000))
      : null;
    const oldestProcessingAgeSeconds = oldestProcessing ? Math.max(0, Math.floor((now.getTime() - oldestProcessing.updatedAt.getTime()) / 1000)) : null;
    const staleQueue = oldestPendingOverdueSeconds !== null
      || (processingCount > 0 && oldestProcessingAgeSeconds !== null && oldestProcessingAgeSeconds >= staleThresholdSeconds);
    const staleStatus = oldestPendingOverdueSeconds !== null ? 'pending' : staleQueue ? 'processing' : null;
    const staleAgeSeconds = staleStatus === 'pending' ? oldestPendingOverdueSeconds : staleStatus === 'processing' ? oldestProcessingAgeSeconds : null;
    return { data: {
      window: parsed, windowStart: since.toISOString(), generatedAt: now.toISOString(), providers,
      founder: { accountsWithAlertRules, accountsWithMultipleAlertRules, deliveryReliability },
      growth,
      signupFunnel,
      sync: { aggregates: syncRuns.map((row) => ({ provider: row.provider, status: row.status, errorCode: safeErrorCode(row.errorCode), runs: row._count._all, recordsRead: row._sum.recordsRead ?? 0, recordsWritten: row._sum.recordsWritten ?? 0 })), states: syncStates.map((row) => ({ provider: row.provider, holdingsStatus: row.holdingsStatus ?? 'unknown', tradesStatus: row.tradesStatus ?? 'unknown', errorCode: safeErrorCode(row.lastErrorCode), resources: row._count._all })), recentRuns: recentRuns.map((run) => ({ ...run, errorCode: safeErrorCode(run.errorCode) })) },
      ingestion: ingestion.map((row) => ({ provider: row.provider, eventType: row.eventType, dataMode: row.dataMode, errorCode: safeErrorCode(row.errorCode), count: row._count._all })),
      delivery: {
        outbox: outbox.map((row) => ({ channel: row.channel, status: row.status, errorCode: safeErrorCode(row.lastErrorCode), count: row._count._all })),
        attempts: attempts.map((row) => ({ status: row.status, errorCode: safeErrorCode(row.errorCode), count: row._count._all })),
        queue: { pendingCount, processingCount, blockedCount, oldestPendingAgeSeconds, oldestPendingOverdueSeconds, oldestProcessingAgeSeconds, lastOutboxActivityAt: lastOutboxActivity._max.updatedAt, lastDeliveryAttemptAt: lastDeliveryAttempt._max.startedAt, staleThresholdSeconds, stale: staleQueue, staleStatus, staleAgeSeconds },
      },
      worker,
      definitions: { source: 'Persisted ProviderSyncRun, ProviderSyncState, IngestionEvent, DeliveryOutbox, and DeliveryAttempt records', window: 'Rolling UTC window selected above, except current ProviderSyncState, current delivery queue, last activity, and oldest item ages', privacy: 'Credentials, event/outbox payloads, recipient identifiers, provider message IDs, addresses, and raw errors are omitted' },
    } };
  });
}
