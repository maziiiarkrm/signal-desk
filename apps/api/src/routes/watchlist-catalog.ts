import type { FastifyInstance, FastifyReply } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { normalizeWatchlistAddress, watchlistNetworkSchema } from '@cti/shared';
import { z } from 'zod';
import { requireUser } from '../auth.js';
import { isUniqueConstraintError } from '../errors.js';
import {
  TokenMetadataResolver,
  type TokenMetadataResult,
} from '../providers/token-metadata.js';

const displayNameSchema = z.string().trim().min(1).max(64);
const addressSchema = z.string().trim().min(1).max(128);
const personIdSchema = z.string().uuid();

function sendNotFound(reply: FastifyReply, requestId: string) {
  return reply.status(404).send({
    error: {
      code: 'NOT_FOUND',
      message: 'Watchlist resource not found.',
      requestId,
    },
  });
}

function sendConflict(reply: FastifyReply, requestId: string, message: string) {
  return reply.status(409).send({
    error: { code: 'DUPLICATE_WATCHLIST_RESOURCE', message, requestId },
  });
}

function metadataFields(metadata: TokenMetadataResult) {
  return {
    metadataName: metadata.name,
    metadataSymbol: metadata.symbol,
    metadataSource: metadata.source,
    metadataStatus: metadata.status,
    metadataFetchedAt: metadata.fetchedAt,
  };
}

function metadataRefreshFields(metadata: TokenMetadataResult) {
  return {
    ...(metadata.name ? { metadataName: metadata.name } : {}),
    ...(metadata.symbol ? { metadataSymbol: metadata.symbol } : {}),
    ...(metadata.source ? { metadataSource: metadata.source } : {}),
    metadataStatus: metadata.status,
    metadataFetchedAt: metadata.fetchedAt,
  };
}

async function invalidatePersonCombos(
  prisma: PrismaClient,
  workspaceId: string,
  personId: string,
) {
  await prisma.comboWatchlist.updateMany({
    where: { workspaceId, people: { some: { personId } } },
    data: {
      evaluationStatus: 'indeterminate',
      evaluationError: 'HOLDER_MEMBERSHIP_CHANGED',
      lastEvaluatedAt: new Date(),
      lastFreshObservationAt: null,
    },
  });
}

export function registerWatchlistCatalogRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  metadataResolver = new TokenMetadataResolver(),
) {
  app.get('/api/v1/watchlist/catalog', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;

    const [people, wallets, coins, legacyWallets, existingEntries] =
      await Promise.all([
        prisma.watchlistPerson.findMany({
          where: { workspaceId: user.workspace.id },
          include: {
            wallets: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.watchlistWallet.findMany({
          where: { workspaceId: user.workspace.id, personId: null },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.watchedCoin.findMany({
          where: { workspaceId: user.workspace.id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.watchlistEntry.findMany({
          where: { workspaceId: user.workspace.id, kind: 'wallet' },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.watchlistEntry.findMany({
          where: { workspaceId: user.workspace.id, kind: { not: 'wallet' } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      ]);

    return { data: { people, wallets, coins, legacyWallets, existingEntries } };
  });

  app.get<{ Params: { network: string; address: string } }>(
    '/api/v1/coins/lookup/:network/:address',
    async (request) => {
      const input = z
        .object({
          network: watchlistNetworkSchema,
          address: addressSchema,
        })
        .parse(request.params);
      const normalizedAddress = normalizeWatchlistAddress(
        input.network,
        input.address,
      );
      const metadata = await metadataResolver.resolve(
        input.network,
        normalizedAddress,
      );
      return {
        data: {
          network: input.network,
          address: normalizedAddress,
          ...metadataFields(metadata),
        },
      };
    },
  );

  app.post('/api/v1/watchlist/people', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = z
      .object({
        name: displayNameSchema.optional(),
        wallet: z
          .object({
            network: watchlistNetworkSchema,
            address: addressSchema,
          })
          .optional(),
      })
      .strict()
      .refine((value) => Boolean(value.name || value.wallet), {
        message: 'Provide a trader name or wallet address.',
      })
      .parse(request.body);
    const name = input.name?.trim() || input.wallet!.address.trim();
    const normalizedName = name.toLowerCase();
    const walletAddress = input.wallet?.address.trim();
    const normalizedAddress = input.wallet
      ? normalizeWatchlistAddress(input.wallet.network, input.wallet.address)
      : null;
    try {
      const trader = await prisma.$transaction(async (transaction) => {
        let person = input.wallet
          ? await transaction.watchlistPerson.findUnique({
              where: {
                userId_normalizedName: { userId: user.id, normalizedName },
                workspaceId: user.workspace.id,
              },
            })
          : null;
        if (!person)
          person = await transaction.watchlistPerson.create({
            data: { userId: user.id, workspaceId: user.workspace.id, name, normalizedName },
          });
        if (!input.wallet || !normalizedAddress || !walletAddress) return person;

        await transaction.watchlistWallet.create({
          data: {
            userId: user.id,
            workspaceId: user.workspace.id,
            personId: person.id,
            network: input.wallet.network,
            address: walletAddress,
            normalizedAddress,
            label: null,
          },
        });
        const wallets = await transaction.watchlistWallet.findMany({
          where: { workspaceId: user.workspace.id, personId: person.id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        return { ...person, wallets };
      });
      return reply.status(201).send({ data: trader });
    } catch (error) {
      if (isUniqueConstraintError(error))
        return sendConflict(
          reply,
          request.id,
          input.wallet
            ? 'That wallet is already in your watchlist.'
            : 'A trader with that name already exists.',
        );
      throw error;
    }
  });

  app.patch<{ Params: { personId: string } }>(
    '/api/v1/watchlist/people/:personId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const personId = personIdSchema.parse(request.params.personId);
      const input = z.object({ name: displayNameSchema }).parse(request.body);
      const name = input.name.trim();
      const existing = await prisma.watchlistPerson.findFirst({
        where: { id: personId, workspaceId: user.workspace.id },
      });
      if (!existing) return sendNotFound(reply, request.id);
      try {
        return {
          data: await prisma.watchlistPerson.update({
            where: { id: personId },
            data: { name, normalizedName: name.toLowerCase() },
          }),
        };
      } catch (error) {
        if (isUniqueConstraintError(error))
          return sendConflict(
            reply,
            request.id,
            'A person with that name already exists.',
          );
        throw error;
      }
    },
  );

  app.delete<{ Params: { personId: string } }>(
    '/api/v1/watchlist/people/:personId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const personId = personIdSchema.parse(request.params.personId);
      const input = z
        .object({
          walletLabels: z.record(z.string(), displayNameSchema).default({}),
        })
        .parse(request.body ?? {});

      const comboMembership = await prisma.comboPersonMember.findFirst({
        where: { workspaceId: user.workspace.id, personId },
        select: { comboId: true },
      });
      if (comboMembership)
        return reply.status(409).send({
          error: {
            code: 'COMBO_HOLDER_IN_USE',
            message: 'Remove this person from combos before deleting it.',
            requestId: request.id,
          },
        });

      try {
        const deleted = await prisma.$transaction(
          async (transaction) => {
            await transaction.$queryRaw`
              SELECT "id" FROM "WatchlistPerson"
              WHERE "id" = ${personId}::uuid AND "workspaceId" = ${user.workspace.id}::uuid
              FOR UPDATE
            `;
            const person = await transaction.watchlistPerson.findFirst({
              where: { id: personId, workspaceId: user.workspace.id },
              include: { wallets: { select: { id: true } } },
            });
            if (!person) return false;
            for (const wallet of [...person.wallets].sort((left, right) =>
              left.id.localeCompare(right.id),
            ))
              await transaction.$queryRaw`
                SELECT "id" FROM "WatchlistWallet"
                WHERE "id" = ${wallet.id}::uuid AND "workspaceId" = ${user.workspace.id}::uuid
                FOR UPDATE
              `;
            const selectedInCombo =
              await transaction.comboPersonMember.findFirst({
                where: { workspaceId: user.workspace.id, personId },
                select: { comboId: true },
              });
            if (selectedInCombo) throw new Error('PERSON_IN_COMBO');
            const walletIds = person.wallets.map((wallet) => wallet.id);
            const suppliedIds = Object.keys(input.walletLabels);
            if (
              walletIds.length !== suppliedIds.length ||
              walletIds.some((walletId) => !(walletId in input.walletLabels))
            )
              throw new Error('PERSON_WALLET_LABELS_REQUIRED');

            for (const wallet of person.wallets) {
              await transaction.watchlistWallet.update({
                where: { id: wallet.id },
                data: {
                  personId: null,
                  label: input.walletLabels[wallet.id]!.trim(),
                },
              });
            }
            await transaction.watchlistPerson.delete({
              where: { id: personId },
            });
            return true;
          },
        );
        if (!deleted) return sendNotFound(reply, request.id);
        return reply.status(204).send();
      } catch (error) {
        if (error instanceof Error && error.message === 'PERSON_IN_COMBO')
          return reply.status(409).send({
            error: {
              code: 'COMBO_HOLDER_IN_USE',
              message: 'Remove this person from combos before deleting it.',
              requestId: request.id,
            },
          });
        if (
          error instanceof Error &&
          error.message === 'PERSON_WALLET_LABELS_REQUIRED'
        )
          return reply.status(400).send({
            error: {
              code: 'WALLET_LABELS_REQUIRED',
              message:
                'Provide a new label for every wallet attached to this person.',
              requestId: request.id,
            },
          });
        throw error;
      }
    },
  );

  app.post('/api/v1/watchlist/wallets', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = z
      .object({
        network: watchlistNetworkSchema,
        address: addressSchema,
        label: displayNameSchema,
      })
      .parse(request.body);
    const normalizedAddress = normalizeWatchlistAddress(
      input.network,
      input.address,
    );
    try {
      const wallet = await prisma.watchlistWallet.create({
        data: {
          userId: user.id,
          workspaceId: user.workspace.id,
          network: input.network,
          address: input.address.trim(),
          normalizedAddress,
          label: input.label.trim(),
        },
      });
      return reply.status(201).send({ data: wallet });
    } catch (error) {
      if (isUniqueConstraintError(error))
        return sendConflict(
          reply,
          request.id,
          'That wallet is already in your watchlist.',
        );
      throw error;
    }
  });

  app.patch<{ Params: { walletId: string } }>(
    '/api/v1/watchlist/wallets/:walletId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const walletId = personIdSchema.parse(request.params.walletId);
      const input = z
        .object({
          label: displayNameSchema.optional(),
          personId: personIdSchema.nullable().optional(),
        })
        .strict()
        .refine(
          (value) => value.label !== undefined || value.personId !== undefined,
          {
            message: 'Provide a label or person assignment.',
          },
        )
        .parse(request.body);
      const wallet = await prisma.watchlistWallet.findFirst({
        where: { id: walletId, workspaceId: user.workspace.id },
      });
      if (!wallet) return sendNotFound(reply, request.id);

      if (input.personId) {
        const person = await prisma.watchlistPerson.findFirst({
          where: { id: input.personId, workspaceId: user.workspace.id },
          select: { id: true },
        });
        if (!person) return sendNotFound(reply, request.id);
        try {
          const result = await prisma.$transaction(
            async (transaction) => {
              await transaction.$queryRaw`
                SELECT "id" FROM "WatchlistPerson"
                WHERE "id" = ${person.id}::uuid AND "workspaceId" = ${user.workspace.id}::uuid
                FOR UPDATE
              `;
              await transaction.$queryRaw`
                SELECT "id" FROM "WatchlistWallet"
                WHERE "id" = ${wallet.id}::uuid AND "workspaceId" = ${user.workspace.id}::uuid
                FOR UPDATE
              `;
              const currentWallet = await transaction.watchlistWallet.findFirst({
                where: { id: wallet.id, workspaceId: user.workspace.id },
                select: { id: true },
              });
              const currentPerson = await transaction.watchlistPerson.findFirst({
                where: { id: person.id, workspaceId: user.workspace.id },
                select: { id: true },
              });
              if (!currentWallet || !currentPerson)
                return { kind: 'not-found' as const };
              const overlap = await transaction.comboPersonMember.findFirst({
                where: {
                  workspaceId: user.workspace.id,
                  personId: person.id,
                  combo: { wallets: { some: { walletId: wallet.id } } },
                },
                select: { comboId: true },
              });
              if (overlap) return { kind: 'overlap' as const };
              const updated = await transaction.watchlistWallet.update({
                where: { id: wallet.id },
                data: { personId: person.id, label: null },
              });
              await transaction.comboWatchlist.updateMany({
                where: { workspaceId: user.workspace.id, people: { some: { personId: person.id } } },
                data: {
                  evaluationStatus: 'indeterminate',
                  evaluationError: 'HOLDER_MEMBERSHIP_CHANGED',
                  lastEvaluatedAt: new Date(),
                  lastFreshObservationAt: null,
                },
              });
              return { kind: 'updated' as const, wallet: updated };
            },
          );
          if (result.kind === 'not-found') return sendNotFound(reply, request.id);
          if (result.kind === 'overlap')
            return reply.status(409).send({
              error: {
                code: 'COMBO_HOLDER_OVERLAP',
                message:
                  'Remove this wallet from the combo before assigning it to a selected person.',
                requestId: request.id,
              },
            });
          return { data: result.wallet };
        } catch (error) {
          if (isUniqueConstraintError(error))
            return sendConflict(
              reply,
              request.id,
              'That wallet is already assigned.',
            );
          throw error;
        }
      }

      if (input.personId === null) {
        if (!input.label)
          return reply.status(400).send({
            error: {
              code: 'WALLET_LABEL_REQUIRED',
              message:
                'Provide a new label when detaching a wallet from a person.',
              requestId: request.id,
            },
          });
        const detachedFromPerson = wallet.personId;
        const updated = await prisma.watchlistWallet.update({
          where: { id: wallet.id },
          data: { personId: null, label: input.label.trim() },
        });
        if (detachedFromPerson)
          await invalidatePersonCombos(prisma, user.id, detachedFromPerson);
        return { data: updated };
      }

      if (wallet.personId)
        return reply.status(409).send({
          error: {
            code: 'WALLET_LABEL_LOCKED',
            message:
              'Detach this wallet with a new label before editing its label.',
            requestId: request.id,
          },
        });
      return {
        data: await prisma.watchlistWallet.update({
          where: { id: wallet.id },
          data: { label: input.label!.trim() },
        }),
      };
    },
  );

  app.delete<{ Params: { walletId: string } }>(
    '/api/v1/watchlist/wallets/:walletId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const walletId = personIdSchema.parse(request.params.walletId);
      const deleted = await prisma.$transaction(
        async (transaction) => {
          await transaction.$queryRaw`
            SELECT "id" FROM "WatchlistWallet"
            WHERE "id" = ${walletId}::uuid AND "workspaceId" = ${user.workspace.id}::uuid
            FOR UPDATE
          `;
          const wallet = await transaction.watchlistWallet.findFirst({
            where: { id: walletId, workspaceId: user.workspace.id },
            select: { id: true, personId: true },
          });
          if (!wallet) return { kind: 'not-found' as const };
          const comboMembership = await transaction.comboWalletMember.findFirst(
            {
              where: { workspaceId: user.workspace.id, walletId },
              select: { comboId: true },
            },
          );
          if (comboMembership) return { kind: 'in-use' as const };
          await transaction.watchlistWallet.delete({ where: { id: walletId } });
          return { kind: 'deleted' as const, personId: wallet.personId };
        },
      );
      if (deleted.kind === 'not-found') return sendNotFound(reply, request.id);
      if (deleted.kind === 'in-use')
        return reply.status(409).send({
          error: {
            code: 'COMBO_HOLDER_IN_USE',
            message: 'Remove this wallet from combos before deleting it.',
            requestId: request.id,
          },
        });
      if (deleted.personId)
        await invalidatePersonCombos(prisma, user.workspace.id, deleted.personId);
      return reply.status(204).send();
    },
  );

  app.post('/api/v1/watchlist/coins', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = z
      .object({
        network: watchlistNetworkSchema,
        address: addressSchema,
        alias: displayNameSchema.optional(),
      })
      .parse(request.body);
    const normalizedAddress = normalizeWatchlistAddress(
      input.network,
      input.address,
    );
    const metadata = await metadataResolver.resolve(
      input.network,
      normalizedAddress,
    );
    try {
      const coin = await prisma.watchedCoin.create({
        data: {
          userId: user.id,
          workspaceId: user.workspace.id,
          network: input.network,
          address: input.address.trim(),
          normalizedAddress,
          alias: input.alias?.trim() || null,
          ...metadataFields(metadata),
        },
      });
      return reply.status(201).send({ data: coin });
    } catch (error) {
      if (isUniqueConstraintError(error))
        return sendConflict(
          reply,
          request.id,
          'That coin is already in your watchlist.',
        );
      throw error;
    }
  });

  app.patch<{ Params: { coinId: string } }>(
    '/api/v1/watchlist/coins/:coinId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const coinId = personIdSchema.parse(request.params.coinId);
      const input = z
        .object({ alias: displayNameSchema.nullable() })
        .strict()
        .parse(request.body);
      const result = await prisma.watchedCoin.updateMany({
        where: { id: coinId, workspaceId: user.workspace.id },
        data: { alias: input.alias?.trim() || null },
      });
      if (!result.count) return sendNotFound(reply, request.id);
      return {
        data: await prisma.watchedCoin.findFirst({
          where: { id: coinId, workspaceId: user.workspace.id },
        }),
      };
    },
  );

  app.post<{ Params: { coinId: string } }>(
    '/api/v1/watchlist/coins/:coinId/refresh-metadata',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const coinId = personIdSchema.parse(request.params.coinId);
      const coin = await prisma.watchedCoin.findFirst({
        where: { id: coinId, workspaceId: user.workspace.id },
      });
      if (!coin) return sendNotFound(reply, request.id);
      const metadata = await metadataResolver.resolve(
        watchlistNetworkSchema.parse(coin.network),
        coin.normalizedAddress,
      );
      return {
        data: await prisma.watchedCoin.update({
          where: { id: coin.id },
          data: metadataRefreshFields(metadata),
        }),
      };
    },
  );

  app.delete<{ Params: { coinId: string } }>(
    '/api/v1/watchlist/coins/:coinId',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const coinId = personIdSchema.parse(request.params.coinId);
      const deleted = await prisma.$transaction(
        async (transaction) => {
          const coin = await transaction.watchedCoin.findFirst({
            where: { id: coinId, workspaceId: user.workspace.id },
            select: { id: true },
          });
          if (!coin) return 'not-found' as const;
          const comboMembership = await transaction.comboCoinMember.findFirst({
            where: { workspaceId: user.workspace.id, coinId },
            select: { comboId: true },
          });
          if (comboMembership) return 'in-use' as const;
          await transaction.watchedCoin.delete({ where: { id: coinId } });
          return 'deleted' as const;
        },
        { isolationLevel: 'Serializable' },
      );
      if (deleted === 'not-found') return sendNotFound(reply, request.id);
      if (deleted === 'in-use')
        return reply.status(409).send({
          error: {
            code: 'COMBO_COIN_IN_USE',
            message: 'Remove this coin from combos before deleting it.',
            requestId: request.id,
          },
        });
      return reply.status(204).send();
    },
  );

  app.post<{ Params: { entryId: string } }>(
    '/api/v1/watchlist/legacy-wallets/:entryId/convert',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const entryId = personIdSchema.parse(request.params.entryId);
      const input = z
        .object({ network: watchlistNetworkSchema, label: displayNameSchema })
        .parse(request.body);
      const legacy = await prisma.watchlistEntry.findFirst({
        where: { id: entryId, workspaceId: user.workspace.id, kind: 'wallet' },
      });
      if (!legacy) return sendNotFound(reply, request.id);
      const normalizedAddress = normalizeWatchlistAddress(
        input.network,
        legacy.subject,
      );
      try {
        const wallet = await prisma.$transaction(async (transaction) => {
          const created = await transaction.watchlistWallet.create({
            data: {
              userId: user.id,
              workspaceId: user.workspace.id,
              network: input.network,
              address: legacy.subject,
              normalizedAddress,
              label: input.label.trim(),
            },
          });
          await transaction.watchlistEntry.delete({ where: { id: legacy.id } });
          return created;
        });
        return reply.status(201).send({ data: wallet });
      } catch (error) {
        if (isUniqueConstraintError(error))
          return sendConflict(
            reply,
            request.id,
            'That wallet is already in your catalog.',
          );
        throw error;
      }
    },
  );
}
