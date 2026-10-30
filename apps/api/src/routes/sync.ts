import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  isFomoConfigured,
  getFomoDossier,
  getFomoTradePage,
} from '../providers/fomo-client.js';
import { persistDossier, persistFomoTrades } from '../repositories/trader.js';
import { hasValidWorkerToken } from '../security.js';

const syncRunSchema = z.object({
  id: z.string().uuid().optional(),
  provider: z.string().trim().min(1).max(64),
  status: z.enum(['running', 'completed', 'failed', 'degraded']),
  cursor: z.string().max(512).nullable().optional(),
  recordsRead: z.number().int().nonnegative().optional(),
  recordsWritten: z.number().int().nonnegative().optional(),
  errorCode: z
    .string()
    .regex(/^[A-Z0-9_]{1,64}$/)
    .nullable()
    .optional(),
});

export function registerSyncRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.post('/internal/v1/sync/fomo-profile', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token']))
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Worker token required.' },
      });
    const input = z
      .object({ handle: z.string().trim().min(1).max(128) })
      .parse(request.body);
    if (!isFomoConfigured())
      return reply.status(503).send({
        error: {
          code: 'PROVIDER_UNCONFIGURED',
          message: 'FOMO provider is not configured.',
        },
      });
    const dossier = await getFomoDossier(input.handle);
    const profileId = await persistDossier(prisma, dossier);
    const state = await prisma.providerSyncState.upsert({
      where: {
        provider_resourceKey: {
          provider: 'fomo',
          resourceKey: input.handle.toLowerCase(),
        },
      },
      update: {},
      create: { provider: 'fomo', resourceKey: input.handle.toLowerCase() },
    });
    let cursor = state.cursor ?? undefined;
    let recordsRead = 0;
    let recordsWritten = 0;
    const wallets = dossier.profile.wallets ?? {};
    for (let page = 0; page < 5; page += 1) {
      const result = await getFomoTradePage(input.handle, 100, cursor);
      recordsRead += result.rows.length;
      const written = await persistFomoTrades(
        prisma,
        result.rows,
        wallets,
        profileId,
        result.sourceTimestamp,
      );
      recordsWritten += written;
      cursor = result.nextCursor ?? undefined;
      if (!cursor) break;
    }
    await prisma.providerSyncState.update({
      where: { id: state.id },
      data: { cursor: cursor ?? null, lastSuccessfulSyncAt: new Date() },
    });
    return {
      data: { profileId, recordsRead, recordsWritten, cursor: cursor ?? null },
    };
  });

  app.post('/internal/v1/sync-runs', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token']))
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Worker token required.' },
      });
    const input = syncRunSchema.parse(request.body);
    if (input.id) {
      const result = await prisma.providerSyncRun.updateMany({
        where: { id: input.id },
        data: {
          status: input.status,
          ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
          ...(input.recordsRead !== undefined
            ? { recordsRead: input.recordsRead }
            : {}),
          ...(input.recordsWritten !== undefined
            ? { recordsWritten: input.recordsWritten }
            : {}),
          ...(input.errorCode !== undefined
            ? { errorCode: input.errorCode }
            : {}),
          ...(input.status === 'running' ? {} : { finishedAt: new Date() }),
        },
      });
      if (!result.count)
        return reply.status(404).send({
          error: { code: 'NOT_FOUND', message: 'Sync run not found.' },
        });
      return { data: { id: input.id, status: input.status } };
    }
    const run = await prisma.providerSyncRun.create({
      data: { provider: input.provider, status: input.status },
    });
    return reply.status(201).send({ data: run });
  });
}
