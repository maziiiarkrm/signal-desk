import type { FastifyInstance } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { normalizeWatchlistAddress, overlapDefinitionSchema, walletActivityBatchSchema, type OverlapDefinition } from '@cti/shared';
import { requireUser } from '../auth.js';
import { hasValidWorkerToken } from '../security.js';
import { ApiError } from '../errors.js';
import { ingestWalletActivity } from '../trader-overlap/repository.js';
import { evaluateTraderOverlapObservation } from '../trader-overlap/evaluator.js';
import { canEnableTraderOverlapAlert } from '../trader-overlap/eligibility.js';
import { enrichOverlapNotice } from '../trader-overlap/metadata.js';

const base = '/api/v1/watchlist/trader-overlap-alerts';
const flags = z.object({ enabled: z.boolean().optional(), emailEnabled: z.boolean().optional(), telegramEnabled: z.boolean().optional() }).strict().refine(v => Object.keys(v).length > 0);
const include = { traders: { include: { person: { select: { id: true, name: true, avatarUrl: true } } } },
  events: { orderBy: { createdAt: 'desc' as const }, take: 20 } } as const;
const paging = z.object({ cursor: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(25) });

async function ownedTraders(tx: Prisma.TransactionClient, userId: string, workspaceId: string, definition: OverlapDefinition) {
  for (const id of [...definition.traderIds].sort())
    await tx.$queryRaw`SELECT "id" FROM "WatchlistPerson" WHERE "id" = ${id}::uuid AND "workspaceId" = ${workspaceId}::uuid FOR UPDATE`;
  const count = await tx.watchlistPerson.count({ where: { userId, workspaceId, id: { in: definition.traderIds } } });
  if (count !== definition.traderIds.length) throw new ApiError('INVALID_TRADERS', 400, 'Select Traders from your workspace.');
}

export function registerTraderOverlapRoutes(app: FastifyInstance, db: PrismaClient) {
  app.get(base, async (request, reply) => {
    const user = await requireUser(request, reply, db); if (!user) return;
    const query = paging.parse(request.query);
    const rows = await db.traderOverlapAlert.findMany({ where: { workspaceId: user.workspace.id }, include,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}) });
    const data = rows.slice(0, query.limit);
    return { data, nextCursor: rows.length > query.limit ? data.at(-1)?.id : null };
  });
  app.post(base, async (request, reply) => {
    const user = await requireUser(request, reply, db, true); if (!user) return;
    const definition = overlapDefinitionSchema.parse(request.body);
    const alert = await db.$transaction(async tx => {
      await ownedTraders(tx, user.id, user.workspace.id, definition);
      const { traderIds, ...settings } = definition;
      return tx.traderOverlapAlert.create({ data: { ...settings, userId: user.id, workspaceId: user.workspace.id,
        traders: { create: traderIds.map(personId => ({ personId })) } }, include });
    });
    await db.$transaction(tx => evaluateTraderOverlapObservation(tx, [alert.id]), { timeout: 30_000 });
    return reply.status(201).send({ data: alert });
  });
  app.patch<{ Params: { alertId: string } }>(`${base}/:alertId`, async (request, reply) => {
    const user = await requireUser(request, reply, db, true); if (!user) return;
    const alertId = z.string().uuid().parse(request.params.alertId);
    const parsedFlags = flags.safeParse(request.body);
    const definition = parsedFlags.success ? null : overlapDefinitionSchema.parse(request.body);
    const alert = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "TraderOverlapAlert" WHERE "id" = ${alertId}::uuid AND "workspaceId" = ${user.workspace.id}::uuid FOR UPDATE`;
      const existing = await tx.traderOverlapAlert.findFirst({ where: { id: alertId, workspaceId: user.workspace.id },
        select: { mode: true, k: true, _count: { select: { traders: true } } } });
      if (!existing) throw new ApiError('NOT_FOUND', 404, 'Trader alert not found.');
      if (parsedFlags.success && parsedFlags.data.enabled === true &&
        !canEnableTraderOverlapAlert({ mode: existing.mode, k: existing.k, traderCount: existing._count.traders }))
        throw new ApiError('INVALID_TRADERS', 400, 'Select at least two Traders with a shared-holding threshold before enabling this alert.');
      if (definition) {
        await ownedTraders(tx, user.id, user.workspace.id, definition);
        const { traderIds, ...settings } = definition;
        await tx.traderOverlapAlertTrader.deleteMany({ where: { alertId } });
        return tx.traderOverlapAlert.update({ where: { id: alertId }, data: { ...settings, scanStatus: 'scanning', traders: { create: traderIds.map(personId => ({ personId })) } }, include });
      }
      return tx.traderOverlapAlert.update({ where: { id: alertId }, data: { ...parsedFlags.data, ...(parsedFlags.data?.enabled ? { scanStatus: 'scanning' } : {}) }, include });
    });
    await db.$transaction(tx => evaluateTraderOverlapObservation(tx, [alert.id]), { timeout: 30_000 });
    return { data: alert };
  });
  app.delete<{ Params: { alertId: string } }>(`${base}/:alertId`, async (request, reply) => {
    const user = await requireUser(request, reply, db, true); if (!user) return;
    const id = z.string().uuid().parse(request.params.alertId);
    const removed = await db.$transaction(async tx => {
      const result = await tx.traderOverlapAlert.deleteMany({ where: { id, workspaceId: user.workspace.id } });
      if (result.count) await tx.deliveryOutbox.deleteMany({ where: { workspaceId: user.workspace.id, sourceType: 'trader_overlap_event', sourceId: id } });
      return result.count;
    });
    if (!removed) throw new ApiError('NOT_FOUND', 404, 'Trader alert not found.');
    return reply.status(204).send();
  });
  app.get<{ Params: { alertId: string } }>(`${base}/:alertId/events`, async (request, reply) => {
    const user = await requireUser(request, reply, db); if (!user) return;
    const alertId = z.string().uuid().parse(request.params.alertId), query = paging.parse(request.query);
    if (!await db.traderOverlapAlert.findFirst({ where: { id: alertId, workspaceId: user.workspace.id } })) throw new ApiError('NOT_FOUND', 404, 'Trader alert not found.');
    const rows = await db.traderOverlapEvent.findMany({ where: { alertId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}) });
    const data = rows.slice(0, query.limit);
    const enriched = await Promise.all(data.map(async event => ({ ...event, payload: await enrichOverlapNotice(event.payload) })));
    return { data: enriched, nextCursor: rows.length > query.limit ? data.at(-1)?.id : null };
  });
  app.get('/internal/v1/trader-overlap/resources', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token'])) return reply.status(401).send({ error: { message: 'Worker token required.' } });
    const wallets = await db.watchlistWallet.findMany({ where: { person: { overlapMemberships: { some: { alert: { enabled: true } } } } },
      distinct: ['network', 'normalizedAddress'], select: { network: true, normalizedAddress: true } });
    const data = [];
    for (const wallet of wallets) {
      const saved = await db.walletActivityCursor.findUnique({ where: { network_walletAddress: { network: wallet.network, walletAddress: wallet.normalizedAddress } }, include: { holdings: { select: { tokenAddress: true } } } });
      data.push({ network: wallet.network, walletAddress: wallet.normalizedAddress, revision: saved?.revision ?? 0, cursor: saved?.cursor ?? {}, knownTokens: saved?.holdings.map(h => h.tokenAddress) ?? [] });
    }
    return { data };
  });
  app.post('/internal/v1/trader-overlap/observations', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token'])) return reply.status(401).send({ error: { message: 'Worker token required.' } });
    const batch = walletActivityBatchSchema.parse(request.body);
    batch.walletAddress = normalizeWatchlistAddress(batch.network, batch.walletAddress);
    for (const row of [...batch.balances, ...batch.activities]) row.tokenAddress = normalizeWatchlistAddress(batch.network, row.tokenAddress);
    if (new Date(batch.observedAt).getTime() > Date.now() + 30_000) throw new ApiError('INVALID_OBSERVATION', 400, 'Observation is in the future.');
    if (new Set(batch.balances.map(b => b.tokenAddress)).size !== batch.balances.length) throw new ApiError('INVALID_OBSERVATION', 400, 'Duplicate token balance.');
    const watched = await db.watchlistWallet.count({ where: { network: batch.network, normalizedAddress: batch.walletAddress, person: { overlapMemberships: { some: { alert: { enabled: true } } } } } });
    if (!watched) throw new ApiError('UNWATCHED_WALLET', 400, 'Wallet is not used by an enabled Trader alert.');
    const accepted = await db.$transaction(async tx => {
      const accepted = await ingestWalletActivity(tx, batch);
      if (accepted) {
        const affected = await tx.traderOverlapAlert.findMany({ where: { enabled: true, traders: { some: { person: { wallets: { some: { network: batch.network, normalizedAddress: batch.walletAddress } } } } } }, select: { id: true } });
        await evaluateTraderOverlapObservation(tx, affected.map(a => a.id));
      }
      return accepted;
    }, { timeout: 30_000 });
    return { data: { accepted } };
  });
  app.post('/internal/v1/trader-overlap/evaluate', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token'])) return reply.status(401).send({ error: { message: 'Worker token required.' } });
    // Reconcile wallet removals and rule edits, including rules with no wallets left.
    const rules = await db.traderOverlapAlert.findMany({ where: { enabled: true }, select: { id: true } });
    for (const rule of rules) await db.$transaction(tx => evaluateTraderOverlapObservation(tx, [rule.id]), { timeout: 30_000 });
    return { data: { evaluated: rules.length } };
  });
}
