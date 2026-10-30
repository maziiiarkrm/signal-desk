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
          where: { userId: user.id },
          include: {
            wallets: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.watchlistWallet.findMany({
          where: { userId: user.id, personId: null },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.watchedCoin.findMany({
          where: { userId: user.id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.watchlistEntry.findMany({
          where: { userId: user.id, kind: 'wallet' },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.watchlistEntry.findMany({
          where: { userId: user.id, kind: { not: 'wallet' } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      ]);

    return { data: { people, wallets, coins, legacyWallets, existingEntries } };
  });

  app.post('/api/v1/watchlist/people', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = z.object({ name: displayNameSchema }).parse(request.body);
    const name = input.name.trim();
    try {
      const person = await prisma.watchlistPerson.create({
        data: { userId: user.id, name, normalizedName: name.toLowerCase() },
      });
      return reply.status(201).send({ data: person });
    } catch (error) {
      if (isUniqueConstraintError(error))
        return sendConflict(
          reply,
          request.id,
          'A person with that name already exists.',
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
        where: { id: personId, userId: user.id },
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

      try {
        const deleted = await prisma.$transaction(async (transaction) => {
          const person = await transaction.watchlistPerson.findFirst({
            where: { id: personId, userId: user.id },
            include: { wallets: { select: { id: true } } },
          });
          if (!person) return false;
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
          await transaction.watchlistPerson.delete({ where: { id: personId } });
          return true;
        });
        if (!deleted) return sendNotFound(reply, request.id);
        return reply.status(204).send();
      } catch (error) {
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
        where: { id: walletId, userId: user.id },
      });
      if (!wallet) return sendNotFound(reply, request.id);

      if (input.personId) {
        const person = await prisma.watchlistPerson.findFirst({
          where: { id: input.personId, userId: user.id },
          select: { id: true },
        });
        if (!person) return sendNotFound(reply, request.id);
        try {
          return {
            data: await prisma.watchlistWallet.update({
              where: { id: wallet.id },
              data: { personId: person.id, label: null },
            }),
          };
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
        return {
          data: await prisma.watchlistWallet.update({
            where: { id: wallet.id },
            data: { personId: null, label: input.label.trim() },
          }),
        };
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
      const result = await prisma.watchlistWallet.deleteMany({
        where: { id: walletId, userId: user.id },
      });
      if (!result.count) return sendNotFound(reply, request.id);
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
        where: { id: coinId, userId: user.id },
        data: { alias: input.alias?.trim() || null },
      });
      if (!result.count) return sendNotFound(reply, request.id);
      return {
        data: await prisma.watchedCoin.findFirst({
          where: { id: coinId, userId: user.id },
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
        where: { id: coinId, userId: user.id },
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
      const result = await prisma.watchedCoin.deleteMany({
        where: { id: coinId, userId: user.id },
      });
      if (!result.count) return sendNotFound(reply, request.id);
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
        where: { id: entryId, userId: user.id, kind: 'wallet' },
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
