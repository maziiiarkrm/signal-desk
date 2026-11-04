import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { walletChainSchema, normalizeWalletAddress } from '@cti/shared';
import { requireUser } from '../auth.js';
import { hasValidWorkerToken } from '../security.js';

const alertPreferenceSchema = z.object({
  enabled: z.boolean().default(true),
  platforms: z
    .array(z.enum(['fomo', 'pumpfun']))
    .max(2)
    .default([]),
  minimumUsdValue: z
    .string()
    .regex(/^\d{1,20}(\.\d{1,18})?$/)
    .nullable()
    .default(null),
});
const alertPreferencePatchSchema = alertPreferenceSchema.partial();

const incomingAlertSchema = z
  .object({
    id: z.string().max(255).optional(),
    type: z.string().optional(),
    side: z.string().optional(),
    tokenAddress: z.string().min(1).max(128),
    chain: walletChainSchema.optional(),
    trader: z
      .union([
        z.string(),
        z.object({
          handle: z.string().optional(),
          wallet: z.string().optional(),
        }),
      ])
      .optional(),
    ts: z.string().datetime().optional(),
    platform: z.enum(['fomo', 'pumpfun']).optional(),
    usdValue: z
      .union([
        z.number().nonnegative(),
        z.string().regex(/^\d{1,20}(\.\d{1,18})?$/),
      ])
      .optional(),
  })
  .passthrough();

const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().uuid().optional(),
});

function normalizeAlertTrader(
  trader: string | { handle?: string; wallet?: string } | undefined,
  chain?: 'solana' | 'evm',
) {
  const suppliedWallet =
    typeof trader === 'string'
      ? /^0x[a-fA-F0-9]{40}$/.test(trader) ||
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trader)
        ? trader
        : undefined
      : trader?.wallet;
  const handle =
    typeof trader === 'string' && !suppliedWallet
      ? trader
      : typeof trader === 'object'
        ? trader.handle
        : undefined;
  const effectiveChain =
    chain ?? (suppliedWallet?.startsWith('0x') ? 'evm' : 'solana');
  const walletAddress = suppliedWallet
    ? normalizeWalletAddress(effectiveChain, suppliedWallet)
    : null;
  return { handle: handle ?? null, walletAddress };
}

export function registerAlertRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get('/api/v1/alerts', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    const query = paginationQuerySchema.parse(request.query);
    const rows = await prisma.alert.findMany({
      where: { workspaceId: user.workspace.id },
      orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > query.limit;
    const data = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      data,
      pagination: {
        limit: query.limit,
        hasMore,
        nextCursor: hasMore ? data.at(-1)?.id : null,
      },
    };
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/alerts/:id/read',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const id = z.string().uuid().parse(request.params.id);
      const updated = await prisma.alert.updateMany({
        where: { id, workspaceId: user.workspace.id },
        data: { readAt: new Date() },
      });
      if (!updated.count)
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Alert not found.',
            requestId: request.id,
          },
        });
      return { data: { id, read: true } };
    },
  );

  app.get('/api/v1/alert-preferences', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    return {
      data: await prisma.alertPreference.findUnique({
        where: { workspaceId: user.workspace.id },
      }),
    };
  });

  app.post('/api/v1/alert-preferences', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = alertPreferenceSchema.parse(request.body);
    const data = await prisma.alertPreference.upsert({
      where: { workspaceId: user.workspace.id },
      update: input,
      create: { userId: user.id, workspaceId: user.workspace.id, ...input },
    });
    return reply.status(201).send({ data });
  });

  app.patch('/api/v1/alert-preferences', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = alertPreferencePatchSchema.parse(request.body);
    const data = await prisma.alertPreference.upsert({
      where: { workspaceId: user.workspace.id },
      update: input,
      create: {
        userId: user.id,
        workspaceId: user.workspace.id,
        enabled: input.enabled ?? true,
        platforms: input.platforms ?? [],
        minimumUsdValue: input.minimumUsdValue ?? null,
      },
    });
    return { data };
  });

  app.delete('/api/v1/alert-preferences', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    await prisma.alertPreference.deleteMany({ where: { workspaceId: user.workspace.id } });
    return reply.status(204).send();
  });

  app.post('/internal/v1/alerts', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token']))
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Worker token required' },
      });
    const alert = incomingAlertSchema.parse(request.body);
    const platform = alert.platform ?? 'fomo';
    const traderInfo = normalizeAlertTrader(alert.trader, alert.chain);
    const externalId =
      alert.id ??
      createHash('sha256')
        .update(JSON.stringify({ platform, alert }))
        .digest('hex');
    const safePayload = {
      id: externalId,
      type: alert.type ?? null,
      side: alert.side ?? null,
      tokenAddress: alert.tokenAddress,
      chain: alert.chain ?? null,
      trader: traderInfo,
      ts: alert.ts ?? null,
      platform,
      usdValue: alert.usdValue ?? null,
    };
    const ingestion = await prisma.ingestionEvent.upsert({
      where: { provider_externalId: { provider: platform, externalId } },
      update: {},
      create: {
        provider: platform,
        externalId,
        eventType: alert.type ?? 'trade-alert',
        payload: safePayload,
        sourceTimestamp: alert.ts ? new Date(alert.ts) : null,
        dataMode: 'realtime',
      },
    });
    if (ingestion.processedAt)
      return reply
        .status(202)
        .send({ data: { accepted: true, duplicate: true } });
    const preferences = await prisma.alertPreference.findMany({
      where: { enabled: true },
    });
    // A shared PumpDev subscription must not send another workspace's targets
    // to every user. Launches without a watched wallet/mint remain ingestion only.
    let pumpDevWorkspaces: Set<string> | null = null;
    if (platform === 'pumpfun' && alert.type?.startsWith('pumpdev_')) {
      const [coins, wallets] = await Promise.all([
        prisma.watchedCoin.findMany({ where: { network: 'solana', normalizedAddress: alert.tokenAddress }, select: { workspaceId: true } }),
        traderInfo.walletAddress ? prisma.watchlistWallet.findMany({ where: { network: 'solana', normalizedAddress: traderInfo.walletAddress }, select: { workspaceId: true } }) : Promise.resolve([]),
      ]);
      pumpDevWorkspaces = new Set([...coins, ...wallets].map((item) => item.workspaceId));
    }
    const recipients = preferences.filter((preference) => {
      if (pumpDevWorkspaces && !pumpDevWorkspaces.has(preference.workspaceId)) return false;
      const thresholdPasses =
        preference.minimumUsdValue === null ||
        (alert.usdValue !== undefined &&
          new Prisma.Decimal(alert.usdValue).greaterThanOrEqualTo(
            preference.minimumUsdValue,
          ));
      return (
        (preference.platforms.length === 0 ||
          preference.platforms.includes(platform)) &&
        thresholdPasses
      );
    });
    if (recipients.length) {
      await prisma.alert.createMany({
        data: recipients.map((preference) => ({
          userId: preference.userId,
          workspaceId: preference.workspaceId,
          externalId,
          platform,
          walletAddress: traderInfo.walletAddress,
          tokenAddress: alert.tokenAddress,
          side: alert.side ?? alert.type ?? 'unknown',
          occurredAt: alert.ts ? new Date(alert.ts) : new Date(),
          sourceTimestamp: alert.ts ? new Date(alert.ts) : null,
          dataMode: 'realtime',
          payload: safePayload,
        })),
        skipDuplicates: true,
      });
    }
    await prisma.ingestionEvent.update({
      where: { id: ingestion.id },
      data: { processedAt: new Date() },
    });
    return reply
      .status(202)
      .send({ data: { accepted: true, recipients: recipients.length } });
  });
}
