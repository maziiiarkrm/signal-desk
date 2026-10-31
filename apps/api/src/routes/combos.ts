import type { FastifyInstance, FastifyReply } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { requireUser } from '../auth.js';
import { isUniqueConstraintError } from '../errors.js';
import { thresholdCount } from '../combos/evaluation.js';

const idSchema = z.string().uuid();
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
    holderThreshold: thresholdSchema,
    coinThreshold: thresholdSchema,
  })
  .strict()
  .superRefine((input, context) => {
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
  userId: string,
  input: ComboDefinition,
) {
  for (const personId of [...input.personIds].sort())
    await transaction.$queryRaw`
      SELECT "id" FROM "WatchlistPerson"
      WHERE "id" = ${personId}::uuid AND "userId" = ${userId}::uuid
      FOR UPDATE
    `;
  for (const walletId of [...input.walletIds].sort())
    await transaction.$queryRaw`
      SELECT "id" FROM "WatchlistWallet"
      WHERE "id" = ${walletId}::uuid AND "userId" = ${userId}::uuid
      FOR UPDATE
    `;
  for (const coinId of [...input.coinIds].sort())
    await transaction.$queryRaw`
      SELECT "id" FROM "WatchedCoin"
      WHERE "id" = ${coinId}::uuid AND "userId" = ${userId}::uuid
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
  userId: string,
  input: ComboDefinition,
) {
  const [people, wallets, coins] = await Promise.all([
    input.personIds.length
      ? transaction.watchlistPerson.findMany({
          where: { userId, id: { in: input.personIds } },
          select: { id: true },
        })
      : Promise.resolve([]),
    input.walletIds.length
      ? transaction.watchlistWallet.findMany({
          where: { userId, id: { in: input.walletIds } },
          select: { id: true, personId: true },
        })
      : Promise.resolve([]),
    transaction.watchedCoin.findMany({
      where: { userId, id: { in: input.coinIds } },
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
        userId,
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
  input: ComboDefinition,
) {
  await Promise.all([
    input.personIds.length
      ? transaction.comboPersonMember.createMany({
          data: input.personIds.map((personId) => ({
            comboId,
            userId,
            personId,
          })),
        })
      : Promise.resolve(),
    input.walletIds.length
      ? transaction.comboWalletMember.createMany({
          data: input.walletIds.map((walletId) => ({
            comboId,
            userId,
            walletId,
          })),
        })
      : Promise.resolve(),
    transaction.comboCoinMember.createMany({
      data: input.coinIds.map((coinId) => ({ comboId, userId, coinId })),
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

export function registerComboRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get('/api/v1/watchlist/combos', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    const combos = await prisma.comboWatchlist.findMany({
      where: { userId: user.id },
      include: {
        people: { include: { person: { select: { id: true, name: true } } } },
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
          combo.lastFreshObservationAt !== null &&
          now.getTime() - combo.lastFreshObservationAt.getTime() > 15 * 60_000,
      )
      .map((combo) => combo.id);
    if (staleComboIds.length)
      await prisma.comboWatchlist.updateMany({
        where: { id: { in: staleComboIds }, userId: user.id },
        data: {
          evaluationStatus: 'indeterminate',
          evaluationError: 'STALE_HOLDINGS',
        },
      });
    return {
      data: combos.map((combo) => {
        const isStale =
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
          await lockComboResources(transaction, user.id, input);
          const selection = await validateOwnedSelection(
            transaction,
            user.id,
            input,
          );
          if (selection.kind !== 'valid') return selection;
          const created = await transaction.comboWatchlist.create({
            data: {
              userId: user.id,
              name,
              normalizedName: name.toLowerCase(),
              ...thresholdFields(input),
            },
          });
          await writeMembers(transaction, created.id, user.id, input);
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
              WHERE "id" = ${comboId}::uuid AND "userId" = ${user.id}::uuid
              FOR UPDATE
            `;
            const existing = await transaction.comboWatchlist.findFirst({
              where: { id: comboId, userId: user.id },
              select: { id: true },
            });
            if (!existing) return { kind: 'not-found' as const };
            await lockComboResources(transaction, user.id, input);
            const selection = await validateOwnedSelection(
              transaction,
              user.id,
              input,
            );
            if (selection.kind !== 'valid') return selection;

            await transaction.comboWatchlist.update({
              where: { id: comboId },
              data: {
                name,
                normalizedName: name.toLowerCase(),
                ...thresholdFields(input),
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
                where: { comboId, userId: user.id },
              }),
              transaction.comboWalletMember.deleteMany({
                where: { comboId, userId: user.id },
              }),
              transaction.comboCoinMember.deleteMany({
                where: { comboId, userId: user.id },
              }),
            ]);
            await writeMembers(transaction, comboId, user.id, input);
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
            where: { id: comboId, userId: user.id },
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

  app.delete<{ Params: { comboId: string } }>(
    '/api/v1/watchlist/combos/:comboId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const comboId = idSchema.parse(request.params.comboId);
      const deleted = await prisma.comboWatchlist.deleteMany({
        where: { id: comboId, userId: user.id },
      });
      if (!deleted.count) return sendNotFound(reply, request.id);
      return reply.status(204).send();
    },
  );
}
