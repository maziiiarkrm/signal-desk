import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { normalizeWalletAddress } from '@cti/shared';
import { requireUser } from '../auth.js';
import { hasValidWorkerToken } from '../security.js';
import { isUniqueConstraintError } from '../errors.js';

const watchlistInputSchema = z.object({
  subject: z.string().trim().min(1).max(191),
  kind: z.enum(['x', 'fomo', 'wallet']),
  chain: z.enum(['evm', 'svm']).optional(),
  label: z.string().trim().max(64).optional(),
});

const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().uuid().optional(),
});

export function registerWatchlistRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get('/api/v1/watchlist', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    const query = paginationQuerySchema.parse(request.query);
    const rows = await prisma.watchlistEntry.findMany({
      where: { workspaceId: user.workspace.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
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

  app.post('/api/v1/watchlist', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = watchlistInputSchema.parse(request.body);
    const detectedChain =
      input.chain ?? (input.subject.startsWith('0x') ? 'evm' : 'svm');
    const subject =
      input.kind === 'wallet'
        ? normalizeWalletAddress(
            detectedChain === 'evm' ? 'evm' : 'solana',
            input.subject,
          )
        : input.subject.replace(/^@/, '').toLowerCase();
    const labelValue = input.label?.trim() || null;
    const data = await prisma.watchlistEntry.upsert({
      where: {
        userId_subject_kind: { userId: user.id, subject, kind: input.kind },
      },
      update: { ...(labelValue !== undefined ? { label: labelValue } : {}) },
      create: {
        userId: user.id,
        workspaceId: user.workspace.id,
        subject,
        kind: input.kind,
        label: labelValue,
      },
    });
    return reply.status(201).send({ data });
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/watchlist/:id',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const id = z.string().uuid().parse(request.params.id);
      const input = z
        .object({
          subject: z.string().trim().min(1).max(191).optional(),
          label: z.string().trim().max(64).optional(),
        })
        .parse(request.body);
      const existing = await prisma.watchlistEntry.findFirst({
        where: { id, workspaceId: user.workspace.id },
      });
      if (!existing)
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Watchlist entry not found.',
            requestId: request.id,
          },
        });
      const subject =
        input.subject && existing.kind === 'wallet'
          ? normalizeWalletAddress(
              input.subject.startsWith('0x') ? 'evm' : 'solana',
              input.subject,
            )
          : input.subject
            ? input.subject.replace(/^@/, '').toLowerCase()
            : existing.subject;
      const updates: Record<string, unknown> = {};
      if (input.subject) updates.subject = subject;
      if (input.label !== undefined) updates.label = input.label.trim() || null;
      try {
        return {
          data: await prisma.watchlistEntry.update({
            where: { id },
            data: updates,
          }),
        };
      } catch (error) {
        if (isUniqueConstraintError(error))
          return reply.status(409).send({
            error: {
              code: 'DUPLICATE_WATCHLIST_ENTRY',
              message: 'That item is already in your watchlist.',
              requestId: request.id,
            },
          });
        throw error;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/watchlist/:id',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const id = z.string().uuid().parse(request.params.id);
      const result = await prisma.watchlistEntry.deleteMany({
        where: { id, workspaceId: user.workspace.id },
      });
      if (result.count === 0)
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Watchlist entry not found.',
            requestId: request.id,
          },
        });
      return reply.status(204).send();
    },
  );

  app.get('/internal/v1/watchlist', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token']))
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Worker token required' },
      });
    return {
      data: await prisma.watchlistEntry.findMany({
        orderBy: { createdAt: 'asc' },
      }),
    };
  });
}
