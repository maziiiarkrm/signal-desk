import type { FastifyInstance, FastifyReply } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { requireUser } from '../auth.js';
import { isUniqueConstraintError } from '../errors.js';
import { thresholdCount } from '../combos/evaluation.js';

const idSchema = z.string().uuid();
const comboEventHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: idSchema.optional(),
});
const thresholdSchema = z
  .object({
    mode: z.enum(['any', 'all', 'k_of_n']),
    k: z.number().int().positive().optional().nullable(),
  })
  .strict();

const definitionSchema = z
  .object({
    name: z.string().trim().min(1).max(64),
    personIds: z.array(idSchema),
    walletIds: z.array(idSchema),
    coinIds: z.array(idSchema),
    emailEnabled: z.boolean().optional(),
    telegramEnabled: z.boolean().optional(),
    notificationFrequency: z.enum(['once', 'every_check', 'limited']).default('once'),
    notificationLimit: z.number().int().min(1).max(100).nullable().optional(),
    holderThreshold: thresholdSchema,
    coinThreshold: thresholdSchema,
  })
  .strict()
  .superRefine((input, context) => {
    if (input.notificationFrequency === 'limited' && !input.notificationLimit)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notificationLimit'],
        message: 'Set how many qualifying checks should send notifications.',
      });
    if (input.notificationFrequency !== 'limited' && input.notificationLimit != null)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notificationLimit'],
        message: 'A notification limit is only used with the limited frequency.',
      });
    for (const [field, ids] of Object.entries({
      personIds: input.personIds,
      walletIds: input.walletIds,
      coinIds: input.coinIds,
    })) {
      if (new Set(ids).size !== ids.length)
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: 'Duplicate membership is not allowed.',
        });
    }
    if (!input.personIds.length && !input.walletIds.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['personIds'],
        message: 'Select at least one holder.',
      });
    if (!input.coinIds.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['coinIds'],
        message: 'Select at least one coin.',
      });
    try {
      thresholdCount(
        input.holderThreshold,
        input.personIds.length + input.walletIds.length,
      );
    } catch (error) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['holderThreshold'],
        message:
          error instanceof Error ? error.message : 'Invalid holder threshold.',
      });
    }
    try {
      thresholdCount(input.coinThreshold, input.coinIds.length);
    } catch (error) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['coinThreshold'],
        message:
          error instanceof Error ? error.message : 'Invalid coin threshold.',
      });
    }
  });

type ComboDefinition = z.infer<typeof definitionSchema>;
type Transaction = Prisma.TransactionClient;

async function lockComboResources(
  transaction: Transaction,
  workspaceId: string,
  input: ComboDefinition,
) {
  for (const personId of [...input.personIds].sort())
    await transaction.$queryRaw`
      SELECT "id" FROM "WatchlistPerson"
      WHERE "id" = ${personId}::uuid AND "workspaceId" = ${workspaceId}::uuid
      FOR UPDATE
    `;
  for (const walletId of [...input.walletIds].sort())
    await transaction.$queryRaw`
      SELECT "id" FROM "WatchlistWallet"
      WHERE "id" = ${walletId}::uuid AND "workspaceId" = ${workspaceId}::uuid
      FOR UPDATE
    `;
  for (const coinId of [...input.coinIds].sort())
    await transaction.$queryRaw`
      SELECT "id" FROM "WatchedCoin"
      WHERE "id" = ${coinId}::uuid AND "workspaceId" = ${workspaceId}::uuid
      FOR UPDATE
    `;
}

function sendNotFound(reply: FastifyReply, requestId: string) {
  return reply.status(404).send({
    error: { code: 'NOT_FOUND', message: 'Combo not found.', requestId },
  });
}

function sendConflict(reply: FastifyReply, requestId: string, message: string) {
  return reply.status(409).send({
    error: { code: 'COMBO_CONFLICT', message, requestId },
  });
}

async function validateOwnedSelection(
  transaction: Transaction,
  workspaceId: string,
  input: ComboDefinition,
) {
  const [people, wallets, coins] = await Promise.all([
    input.personIds.length
      ? transaction.watchlistPerson.findMany({
          where: { workspaceId, id: { in: input.personIds } },
          select: { id: true },
        })
      : Promise.resolve([]),
    input.walletIds.length
      ? transaction.watchlistWallet.findMany({
          where: { workspaceId, id: { in: input.walletIds } },
          select: { id: true, personId: true },
        })
      : Promise.resolve([]),
    transaction.watchedCoin.findMany({
      where: { workspaceId, id: { in: input.coinIds } },
      select: { id: true },
    }),
  ]);
  if (
    people.length !== input.personIds.length ||
    wallets.length !== input.walletIds.length ||
    coins.length !== input.coinIds.length
  )
    return { kind: 'not-found' as const };

  if (wallets.some((wallet) => wallet.personId !== null))
    return { kind: 'overlap' as const };

  if (input.personIds.length && input.walletIds.length) {
    const overlap = await transaction.watchlistWallet.findFirst({
      where: {
        workspaceId,
        personId: { in: input.personIds },
        id: { in: input.walletIds },
      },
      select: { id: true },
    });
    if (overlap) return { kind: 'overlap' as const };
  }

  return { kind: 'valid' as const };
}

async function writeMembers(
  transaction: Transaction,
  comboId: string,
  userId: string,
  workspaceId: string,
  input: ComboDefinition,
) {
  await Promise.all([
    input.personIds.length
      ? transaction.comboPersonMember.createMany({
          data: input.personIds.map((personId) => ({
            comboId,
            userId,
            workspaceId,
            personId,
          })),
        })
      : Promise.resolve(),
    input.walletIds.length
      ? transaction.comboWalletMember.createMany({
          data: input.walletIds.map((walletId) => ({
            comboId,
            userId,
            workspaceId,
            walletId,
          })),
        })
      : Promise.resolve(),
    transaction.comboCoinMember.createMany({
      data: input.coinIds.map((coinId) => ({ comboId, userId, workspaceId, coinId })),
    }),
  ]);
}

function thresholdFields(input: ComboDefinition) {
  return {
    holderThresholdMode: input.holderThreshold.mode,
    holderThresholdK:
      input.holderThreshold.mode === 'k_of_n' ? input.holderThreshold.k : null,
    coinThresholdMode: input.coinThreshold.mode,
    coinThresholdK:
      input.coinThreshold.mode === 'k_of_n' ? input.coinThreshold.k : null,
  };
}

function resolveChainMonitoringIntervalMs(value = process.env.CHAIN_MONITORING_INTERVAL_MS) {
  const requested = Number(value ?? 60_000);
  return Number.isFinite(requested) ? Math.max(60_000, requested) : 60_000;
}

export function registerComboRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get('/api/v1/watchlist/combo-events', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    const query = comboEventHistoryQuerySchema.parse(request.query);
    const rows = await prisma.comboEvent.findMany({
      where: { workspaceId: user.workspace.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      include: { combo: { select: { name: true } } },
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

  app.get('/api/v1/watchlist/combos', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    const combos = await prisma.comboWatchlist.findMany({
      where: { workspaceId: user.workspace.id },
      include: {
        people: { include: { person: { select: { id: true, name: true, avatarUrl: true } } } },
        wallets: {
          include: {
            wallet: {
              select: {
                id: true,
                network: true,
                address: true,
                normalizedAddress: true,
                label: true,
                personId: true,
              },
            },
          },
        },
        coins: {
          include: {
            coin: {
              select: {
                id: true,
                network: true,
                address: true,
                normalizedAddress: true,
                alias: true,
                metadataName: true,
                metadataSymbol: true,
                metadataImageUrl: true,
              },
            },
          },
        },
        events: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const now = new Date();
    const staleComboIds = combos
      .filter(
        (combo) =>
          combo.enabled &&
          combo.lastFreshObservationAt !== null &&
          now.getTime() - combo.lastFreshObservationAt.getTime() > 15 * 60_000,
      )
      .map((combo) => combo.id);
    if (staleComboIds.length)
      await prisma.comboWatchlist.updateMany({
        where: { id: { in: staleComboIds }, workspaceId: user.workspace.id },
        data: {
          evaluationStatus: 'indeterminate',
          evaluationError: 'STALE_HOLDINGS',
        },
      });
    return {
      data: combos.map((combo) => {
        const isStale =
          combo.enabled &&
          combo.lastFreshObservationAt !== null &&
          now.getTime() - combo.lastFreshObservationAt.getTime() > 15 * 60_000;
        return {
          ...combo,
          evaluationStatus: isStale ? 'indeterminate' : combo.evaluationStatus,
          evaluationError: isStale ? 'STALE_HOLDINGS' : combo.evaluationError,
          freshness: isStale
            ? 'stale'
            : combo.evaluationStatus === 'determinate'
              ? 'fresh'
              : 'unavailable',
        };
      }),
      checkIntervalMs: resolveChainMonitoringIntervalMs(),
    };
  });

  app.post('/api/v1/watchlist/combos', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = definitionSchema.parse(request.body);
    const name = input.name.trim();
    try {
      const combo = await prisma.$transaction(
        async (transaction) => {
          await lockComboResources(transaction, user.workspace.id, input);
          const selection = await validateOwnedSelection(
            transaction,
            user.workspace.id,
            input,
          );
          if (selection.kind !== 'valid') return selection;
          const created = await transaction.comboWatchlist.create({
            data: {
              userId: user.id,
              workspaceId: user.workspace.id,
              name,
              normalizedName: name.toLowerCase(),
              emailEnabled: input.emailEnabled ?? false,
              telegramEnabled: input.telegramEnabled ?? false,
              notificationFrequency: input.notificationFrequency,
              notificationLimit: input.notificationFrequency === 'limited'
                ? input.notificationLimit ?? null
                : null,
              notificationCount: 0,
              ...thresholdFields(input),
            },
          });
          await writeMembers(transaction, created.id, user.id, user.workspace.id, input);
          return { kind: 'created' as const, combo: created };
        },
      );
      if (combo.kind === 'not-found') return sendNotFound(reply, request.id);
      if (combo.kind === 'overlap')
        return sendConflict(
          reply,
          request.id,
          'Select a person or their wallet, not both. Only standalone wallets can be selected directly.',
        );
      return reply.status(201).send({ data: combo.combo });
    } catch (error) {
      if (isUniqueConstraintError(error))
        return sendConflict(
          reply,
          request.id,
          'A combo with that name already exists.',
        );
      throw error;
    }
  });

  app.patch<{ Params: { comboId: string } }>(
    '/api/v1/watchlist/combos/:comboId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const comboId = idSchema.parse(request.params.comboId);
      const input = definitionSchema.parse(request.body);
      const name = input.name.trim();
      try {
        const result = await prisma.$transaction(
          async (transaction) => {
            await transaction.$queryRaw`
              SELECT "id" FROM "ComboWatchlist"
              WHERE "id" = ${comboId}::uuid AND "workspaceId" = ${user.workspace.id}::uuid
              FOR UPDATE
            `;
            const existing = await transaction.comboWatchlist.findFirst({
              where: { id: comboId, workspaceId: user.workspace.id },
              select: { id: true },
            });
            if (!existing) return { kind: 'not-found' as const };
            await lockComboResources(transaction, user.workspace.id, input);
            const selection = await validateOwnedSelection(
              transaction,
              user.workspace.id,
              input,
            );
            if (selection.kind !== 'valid') return selection;

            await transaction.comboWatchlist.update({
              where: { id: comboId },
              data: {
                name,
                normalizedName: name.toLowerCase(),
                ...thresholdFields(input),
                notificationFrequency: input.notificationFrequency,
                notificationLimit: input.notificationFrequency === 'limited'
                  ? input.notificationLimit ?? null
                  : null,
                notificationCount: 0,
                evaluationStatus: 'indeterminate',
                evaluationError: 'RULE_UPDATED',
                matchedCoinCount: 0,
                matchCounts: Prisma.DbNull,
                lastEvaluatedAt: null,
                lastFreshObservationAt: null,
              },
            });
            await Promise.all([
              transaction.comboPersonMember.deleteMany({
              where: { comboId, workspaceId: user.workspace.id },
              }),
              transaction.comboWalletMember.deleteMany({
              where: { comboId, workspaceId: user.workspace.id },
              }),
              transaction.comboCoinMember.deleteMany({
              where: { comboId, workspaceId: user.workspace.id },
              }),
            ]);
            await writeMembers(transaction, comboId, user.id, user.workspace.id, input);
            return { kind: 'updated' as const };
          },
        );
        if (result.kind === 'not-found') return sendNotFound(reply, request.id);
        if (result.kind === 'overlap')
          return sendConflict(
            reply,
            request.id,
            'Select a person or their wallet, not both. Only standalone wallets can be selected directly.',
          );
        return {
          data: await prisma.comboWatchlist.findFirst({
            where: { id: comboId, workspaceId: user.workspace.id },
          }),
        };
      } catch (error) {
        if (isUniqueConstraintError(error))
          return sendConflict(
            reply,
            request.id,
            'A combo with that name already exists.',
          );
        throw error;
      }
    },
  );

  app.patch<{ Params: { comboId: string } }>(
    '/api/v1/watchlist/combos/:comboId/enabled',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const comboId = idSchema.parse(request.params.comboId);
      const input = z.object({ enabled: z.boolean() }).strict().parse(request.body);
      const combo = await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`
          SELECT "id" FROM "ComboWatchlist"
          WHERE "id" = ${comboId}::uuid AND "workspaceId" = ${user.workspace.id}::uuid
          FOR UPDATE
        `;
        const existing = await transaction.comboWatchlist.findFirst({
          where: { id: comboId, workspaceId: user.workspace.id },
        });
        if (!existing) return null;
        if (existing.enabled === input.enabled) return existing;
        const updated = await transaction.comboWatchlist.update({
          where: { id: comboId },
          data: {
            enabled: input.enabled,
            isActive: false,
            notificationCount: 0,
            matchedCoinCount: 0,
            matchCounts: Prisma.DbNull,
            lastEvaluatedAt: null,
            lastFreshObservationAt: null,
            evaluationStatus: 'indeterminate',
            evaluationError: input.enabled ? 'AWAITING_EVALUATION' : 'ALERT_DISABLED',
          },
        });
        if (!input.enabled)
          await transaction.deliveryOutbox.updateMany({
            where: {
              workspaceId: user.workspace.id,
              sourceType: 'combo_event',
              sourceId: comboId,
              status: { in: ['pending', 'blocked'] },
            },
            data: { status: 'failed', lastErrorCode: 'ALERT_DISABLED', leaseExpiresAt: null },
          });
        return updated;
      });
      if (!combo) return sendNotFound(reply, request.id);
      return { data: combo };
    },
  );

  app.delete<{ Params: { comboId: string } }>(
    '/api/v1/watchlist/combos/:comboId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const comboId = idSchema.parse(request.params.comboId);
      const deleted = await prisma.comboWatchlist.deleteMany({
        where: { id: comboId, workspaceId: user.workspace.id },
      });
      if (!deleted.count) return sendNotFound(reply, request.id);
      return reply.status(204).send();
    },
  );
}
