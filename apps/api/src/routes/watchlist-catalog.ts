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
const avatarUrlSchema = z.string().url().max(2048).refine((value) => {
  const url = new URL(value);
  return url.protocol === 'https:' || url.protocol === 'http:';
}, 'Profile pictures must use HTTP or HTTPS.').nullable().optional();
const importedProfileSchema = z.object({
  platform: z.enum(['fomo', 'pumpfun']),
  handle: z.string().trim().min(1).max(128).transform((value) => value.replace(/^@/, '')).refine((value) => value.length > 0),
  externalId: z.string().trim().min(1).max(191).nullable().optional(),
  displayName: z.string().max(191).nullable().optional(),
  bio: z.string().max(10_000).nullable().optional(),
}).strict();

function profileFields(profile: z.infer<typeof importedProfileSchema>) {
  return {
    source: profile.platform,
    providerHandle: profile.handle,
    normalizedProviderHandle: profile.handle.toLowerCase(),
    providerProfileId: profile.externalId ?? null,
    providerDisplayName: profile.displayName ?? null,
    providerBio: profile.bio ?? null,
  };
}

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

function sendAlertUsageConflict(reply: FastifyReply, requestId: string, kind: 'coin' | 'trader', resourceId: string) {
  return reply.status(409).send({ error: {
    code: kind === 'coin' ? 'COMBO_COIN_IN_USE' : 'COMBO_HOLDER_IN_USE',
    message: `This ${kind === 'coin' ? 'coin' : 'Trader'} is already used in a saved alert. Remove it from the alert before deleting it.`,
    requestId,
    action: { label: `View alerts using this ${kind === 'coin' ? 'coin' : 'Trader'}`, href: `/alerts?${kind === 'coin' ? 'coinId' : 'traderId'}=${encodeURIComponent(resourceId)}` },
  } });
}

function sendAssignedTraderConflict(reply: FastifyReply, requestId: string, owners: Array<{ id: string; name: string; source: string | null }>) {
  const labels = owners.map((owner) => `“${owner.name}” (${owner.source === 'fomo' ? 'FOMO' : owner.source === 'pumpfun' ? 'Pump.fun' : 'manually saved'})`);
  return reply.status(409).send({ error: {
    code: 'WALLET_ASSIGNED_TO_TRADER',
    message: `This profile can’t be added because a wallet is already saved under ${labels.join(', ') || 'another Trader'}. Each wallet can belong to only one Trader.`,
    requestId,
    traders: owners,
  } });
}

function metadataFields(metadata: TokenMetadataResult) {
  return {
    metadataName: metadata.name,
    metadataSymbol: metadata.symbol,
    metadataImageUrl: metadata.imageUrl ?? null,
    metadataSource: metadata.source,
    metadataStatus: metadata.status,
    metadataFetchedAt: metadata.fetchedAt,
  };
}

function metadataRefreshFields(metadata: TokenMetadataResult) {
  return {
    ...(metadata.name ? { metadataName: metadata.name } : {}),
    ...(metadata.symbol ? { metadataSymbol: metadata.symbol } : {}),
    ...(metadata.imageUrl ? { metadataImageUrl: metadata.imageUrl } : {}),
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
          ? await transaction.watchlistPerson.findFirst({
              where: {
                workspaceId: user.workspace.id,
                normalizedName,
                OR: [{ source: 'manual' }, { source: null }],
              },
            })
          : null;
        if (!person)
          person = await transaction.watchlistPerson.create({
            data: { userId: user.id, workspaceId: user.workspace.id, name, normalizedName, source: 'manual' },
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
            : 'A manually saved Trader with that name already exists.',
        );
      throw error;
    }
  });

  app.post('/api/v1/watchlist/people/import', async (request, reply) => {
    const user = await requireUser(request, reply, prisma, true);
    if (!user) return;
    const input = z.object({
      name: displayNameSchema,
      avatarUrl: avatarUrlSchema,
      profile: importedProfileSchema.optional(),
      reuseExistingWallets: z.boolean().default(false),
      wallets: z.array(z.object({ network: watchlistNetworkSchema, address: addressSchema }).strict()).min(1).max(2),
    }).strict().parse(request.body);
    const wallets = input.wallets.map((wallet) => ({
      ...wallet, normalizedAddress: normalizeWatchlistAddress(wallet.network, wallet.address),
    }));
    if (new Set(wallets.map((wallet) => `${wallet.network}:${wallet.normalizedAddress}`)).size !== wallets.length)
      return sendConflict(reply, request.id, 'The selected wallets contain duplicates.');
    try {
      const person = await prisma.$transaction(async (transaction) => {
        const profileMatches = input.profile ? await transaction.watchlistPerson.findMany({
          where: {
            workspaceId: user.workspace.id, source: input.profile.platform,
            OR: [
              { normalizedProviderHandle: input.profile.handle.toLowerCase() },
              ...(input.profile.externalId ? [{ providerProfileId: input.profile.externalId }] : []),
            ],
          },
          include: { wallets: true },
        }) : [];
        if (profileMatches.length > 1) return { kind: 'profile-conflict' as const };
        let existing = profileMatches[0] ?? await transaction.watchlistPerson.findFirst({
          where: {
            workspaceId: user.workspace.id, normalizedName: input.name.toLowerCase(),
            ...(input.profile ? { source: input.profile.platform } : { OR: [{ source: 'manual' }, { source: null }] }),
          },
          include: { wallets: true },
        });
        if (!existing && input.profile) {
          // Explicitly refreshing an older unclassified import is safe only
          // with both the same saved name and the exact same wallet set.
          const legacy = await transaction.watchlistPerson.findFirst({
            where: { workspaceId: user.workspace.id, normalizedName: input.name.toLowerCase(), source: null },
            include: { wallets: true },
          });
          if (legacy && legacy.wallets.length === wallets.length && wallets.every((wallet) =>
            legacy.wallets.some((saved) => saved.network === wallet.network && saved.normalizedAddress === wallet.normalizedAddress),
          )) existing = legacy;
        }
        if (existing) {
          await transaction.$queryRaw`SELECT "id" FROM "WatchlistPerson" WHERE "id" = ${existing.id}::uuid FOR UPDATE`;
          existing = await transaction.watchlistPerson.findUnique({ where: { id: existing.id, workspaceId: user.workspace.id }, include: { wallets: true } });
        }
        let profileConflict = false;
        if (existing && input.profile && existing.source && existing.source !== 'manual') {
          const sameIdentity = existing.source === input.profile.platform && (
            existing.providerProfileId && input.profile.externalId
              ? existing.providerProfileId === input.profile.externalId
              : existing.normalizedProviderHandle === input.profile.handle.toLowerCase()
          );
          profileConflict = !sameIdentity;
        }
        const savedWallets = await transaction.watchlistWallet.findMany({
          where: { workspaceId: user.workspace.id, OR: wallets.map((wallet) => ({ network: wallet.network, normalizedAddress: wallet.normalizedAddress })) },
        });
        for (const wallet of [...savedWallets].sort((a, b) => a.id.localeCompare(b.id)))
          await transaction.$queryRaw`SELECT "id" FROM "WatchlistWallet" WHERE "id" = ${wallet.id}::uuid FOR UPDATE`;
        const currentWallets = savedWallets.length ? await transaction.watchlistWallet.findMany({
          where: { workspaceId: user.workspace.id, id: { in: savedWallets.map((wallet) => wallet.id) } },
        }) : [];
        const conflictingPersonIds = [...new Set(currentWallets.flatMap((wallet) =>
          wallet.personId && (profileConflict || wallet.personId !== existing?.id) ? [wallet.personId] : [],
        ))];
        if (conflictingPersonIds.length) {
          const owners = await transaction.watchlistPerson.findMany({
            where: { workspaceId: user.workspace.id, id: { in: conflictingPersonIds } },
            select: { id: true, name: true, source: true },
          });
          return { kind: 'assigned' as const, owners };
        }
        if (profileConflict) return { kind: 'profile-conflict' as const };
        if (existing && existing.wallets.length === wallets.length && wallets.every((wallet) =>
          currentWallets.some((saved) => saved.personId === existing.id && saved.network === wallet.network && saved.normalizedAddress === wallet.normalizedAddress),
        )) {
          const person = await transaction.watchlistPerson.update({
            where: { id: existing.id },
            data: {
              ...(input.avatarUrl ? { avatarUrl: input.avatarUrl } : {}),
              ...(input.profile ? {
                ...profileFields(input.profile),
                // A search-only response may omit the stable id; do not erase it.
                providerProfileId: input.profile.externalId ?? existing.providerProfileId,
              } : {}),
            },
            include: { wallets: true },
          });
          return { kind: 'saved' as const, person };
        }
        if (existing) return { kind: 'name-conflict' as const };
        if (currentWallets.length) {
          const inUse = await transaction.comboWalletMember.findFirst({
            where: { workspaceId: user.workspace.id, walletId: { in: currentWallets.map((wallet) => wallet.id) } },
          });
          if (inUse) return { kind: 'in-use' as const };
          if (!input.reuseExistingWallets) return { kind: 'confirm-reuse' as const };
        }
        const created = await transaction.watchlistPerson.create({
          data: {
            name: input.name, avatarUrl: input.avatarUrl ?? null, normalizedName: input.name.toLowerCase(), userId: user.id, workspaceId: user.workspace.id,
            source: 'manual',
            ...(input.profile ? profileFields(input.profile) : {}),
          },
        });
        if (currentWallets.length)
          await transaction.watchlistWallet.updateMany({
            where: { workspaceId: user.workspace.id, personId: null, id: { in: currentWallets.map((wallet) => wallet.id) } },
            data: { personId: created.id, label: null },
          });
        const newWallets = wallets.filter((wallet) => !currentWallets.some((saved) => saved.network === wallet.network && saved.normalizedAddress === wallet.normalizedAddress));
        if (newWallets.length)
        await transaction.watchlistWallet.createMany({
          data: newWallets.map((wallet) => ({ ...wallet, personId: created.id, userId: user.id, workspaceId: user.workspace.id, label: null })),
        });
        return { kind: 'saved' as const, person: await transaction.watchlistPerson.findUnique({ where: { id: created.id }, include: { wallets: true } }) };
      });
      if (person.kind === 'confirm-reuse') return reply.status(409).send({ error: {
        code: 'REUSE_STANDALONE_WALLETS',
        message: 'These wallets are already saved as standalone items. Reuse them to recreate this Trader without duplicates.',
      } });
      if (person.kind === 'assigned') return sendAssignedTraderConflict(reply, request.id, person.owners);
      if (person.kind === 'profile-conflict') return sendConflict(reply, request.id, 'This name or handle belongs to a different saved profile from the same source. Profiles were not merged. Use a distinct Trader name or review the saved Trader first.');
      if (person.kind === 'name-conflict') return sendConflict(reply, request.id, 'A Trader with this name and source has different wallets. Review it in Watchlist first.');
      if (person.kind === 'in-use') return sendConflict(reply, request.id, 'A standalone wallet is used by a saved alert. Remove that wallet from the alert before grouping it under this Trader.');
      return reply.status(201).send({ data: person.person });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const conflicts = await prisma.watchlistWallet.findMany({
          where: { workspaceId: user.workspace.id, personId: { not: null }, OR: wallets.map((wallet) => ({ network: wallet.network, normalizedAddress: wallet.normalizedAddress })) },
          include: { person: { select: { id: true, name: true, source: true } } },
        });
        const owners = [...new Map(conflicts.flatMap((wallet) => wallet.person ? [[wallet.person.id, wallet.person] as const] : [])).values()];
        if (owners.length) return sendAssignedTraderConflict(reply, request.id, owners);
        return sendConflict(reply, request.id, 'A Trader with this name and source or provider identity is already saved. No changes were made; manage existing items in Watchlist.');
      }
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
            'A Trader with that name and source already exists.',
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
      const comboMembership = await prisma.comboPersonMember.findFirst({
        where: { workspaceId: user.workspace.id, personId },
        select: { comboId: true },
      });
      if (comboMembership) return sendAlertUsageConflict(reply, request.id, 'trader', personId);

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
            if (await transaction.traderOverlapAlertTrader.findFirst({ where: { personId, userId: user.id } }))
              throw new Error('PERSON_IN_OVERLAP');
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
            const currentWallets = await transaction.watchlistWallet.findMany({
              where: { workspaceId: user.workspace.id, personId }, select: { id: true },
            });
            const walletInAlert = currentWallets.length ? await transaction.comboWalletMember.findFirst({
              where: { workspaceId: user.workspace.id, walletId: { in: currentWallets.map((wallet) => wallet.id) } },
              select: { comboId: true },
            }) : null;
            if (walletInAlert) throw new Error('PERSON_IN_COMBO');
            await transaction.watchlistWallet.deleteMany({
              where: { workspaceId: user.workspace.id, personId },
            });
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
          return sendAlertUsageConflict(reply, request.id, 'trader', personId);
        if (error instanceof Error && error.message === 'PERSON_IN_OVERLAP')
          return sendConflict(reply, request.id, 'This Trader is used by a Trader-only alert. Remove it from that alert first.');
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

  app.post<{ Params: { walletId: string } }>(
    '/api/v1/watchlist/wallets/:walletId/assign-trader',
    async (request, reply) => {
      const user = await requireUser(request, reply, prisma, true);
      if (!user) return;
      const walletId = personIdSchema.parse(request.params.walletId);
      const input = z.union([
        z.object({ personId: personIdSchema }).strict(),
        z.object({ name: displayNameSchema }).strict(),
      ]).parse(request.body);

      try {
        const result = await prisma.$transaction(async (transaction) => {
          let person;
          if ('personId' in input) {
            await transaction.$queryRaw`
              SELECT "id" FROM "WatchlistPerson"
              WHERE "id" = ${input.personId}::uuid AND "workspaceId" = ${user.workspace.id}::uuid
              FOR UPDATE
            `;
            person = await transaction.watchlistPerson.findFirst({
              where: { id: input.personId, workspaceId: user.workspace.id },
            });
            if (!person) return { kind: 'not-found' as const };
          } else {
            const name = input.name.trim();
            person = await transaction.watchlistPerson.create({
              data: {
                userId: user.id, workspaceId: user.workspace.id, name,
                normalizedName: name.toLowerCase(), source: 'manual',
              },
            });
          }
          const removeUncommittedPerson = async () => {
            if ('name' in input)
              await transaction.watchlistPerson.delete({ where: { id: person.id } });
          };

          await transaction.$queryRaw`
            SELECT "id" FROM "WatchlistWallet"
            WHERE "id" = ${walletId}::uuid AND "workspaceId" = ${user.workspace.id}::uuid
            FOR UPDATE
          `;
          const wallet = await transaction.watchlistWallet.findFirst({
            where: { id: walletId, workspaceId: user.workspace.id },
          });
          if (!wallet) {
            await removeUncommittedPerson();
            return { kind: 'not-found' as const };
          }
          if (wallet.personId) {
            const owner = await transaction.watchlistPerson.findFirst({
              where: { id: wallet.personId, workspaceId: user.workspace.id },
              select: { id: true, name: true, source: true },
            });
            await removeUncommittedPerson();
            return { kind: 'already-assigned' as const, owner };
          }

          const overlap = await transaction.comboPersonMember.findFirst({
            where: {
              workspaceId: user.workspace.id, personId: person.id,
              combo: { wallets: { some: { walletId } } },
            },
            select: { comboId: true },
          });
          if (overlap) {
            await removeUncommittedPerson();
            return { kind: 'alert-overlap' as const };
          }

          const updatedWallet = await transaction.watchlistWallet.update({
            where: { id: walletId },
            data: { personId: person.id, label: null },
          });
          const updatedPerson = await transaction.watchlistPerson.findUniqueOrThrow({
            where: { id: person.id }, include: { wallets: true },
          });
          return { kind: 'updated' as const, person: updatedPerson, wallet: updatedWallet };
        });
        if (result.kind === 'not-found') return sendNotFound(reply, request.id);
        if (result.kind === 'already-assigned') return reply.status(409).send({ error: {
          code: 'WALLET_ASSIGNED_TO_TRADER',
          message: result.owner ? `This wallet already belongs to “${result.owner.name}”. Detach or delete it from that Trader before assigning it elsewhere.` : 'This wallet is already linked to another Trader.',
          requestId: request.id,
        } });
        if (result.kind === 'alert-overlap') return reply.status(409).send({ error: {
          code: 'COMBO_HOLDER_OVERLAP',
          message: 'This wallet and Trader are already selected together in a saved alert. Edit that alert before assigning the wallet.',
          requestId: request.id,
        } });
        await invalidatePersonCombos(prisma, user.workspace.id, result.person.id);
        return reply.status(200).send({ data: { person: result.person, wallet: result.wallet } });
      } catch (error) {
        if (isUniqueConstraintError(error)) return sendConflict(reply, request.id, 'A Trader with that name and source already exists, or the wallet has already been assigned.');
        throw error;
      }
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
        { refresh: true },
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
      if (deleted === 'in-use') return sendAlertUsageConflict(reply, request.id, 'coin', coinId);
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
