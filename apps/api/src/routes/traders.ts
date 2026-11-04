import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  computePnlByToken,
  type PnlTrade,
  type CurrentPrice,
} from '@cti/shared';
import {
  getFomoDossier,
  getFomoPositions,
  getFomoTrader,
  isFomoConfigured,
} from '../providers/fomo-client.js';
import { discoverByXHandle, FomoProvider } from '../providers/fomo.js';
import { isSolanaAddress, PumpFunProvider } from '../providers/pumpfun.js';
import { isPumpFunApiConfigured } from '../providers/pumpfun-client.js';
import { isBitqueryConfigured } from '../providers/bitquery.js';
import { getPumpFomoProfile, searchPumpFomoProfiles } from '../providers/pumpfomo-client.js';
import {
  findTraderProfile,
  persistDossier,
  persistFomoTrades,
} from '../repositories/trader.js';
import { resolveXHandle } from '../identity.js';
import { classifyTradeSide } from '../trade-ingest.js';

const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().uuid().optional(),
});

export function registerTraderRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get('/api/v1/fomo/profiles', async (request) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(31) }).parse(request.query);
    return { data: await searchPumpFomoProfiles('fomo', q), source: 'pumpfomo.com' };
  });
  app.get('/api/v1/pumpfun/profiles', async (request) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(65) }).parse(request.query);
    return { data: await searchPumpFomoProfiles('pumpfun', q), source: 'pumpfomo.com' };
  });
  app.get<{ Params: { identifier: string } }>('/api/v1/pumpfun/profiles/:identifier', async (request, reply) => {
    const identifier = z.string().trim().min(1).max(128).parse(request.params.identifier);
    const profile = await getPumpFomoProfile('pumpfun', identifier);
    if (!profile) return reply.status(404).send({ error: { message: 'Pump.fun Trader profile not found.' } });
    return { data: profile, source: 'pumpfomo.com' };
  });
  app.get<{ Params: { identifier: string } }>('/api/v1/fomo/profiles/:identifier', async (request, reply) => {
    const identifier = z.string().trim().min(1).max(128).parse(request.params.identifier);
    const profile = await getPumpFomoProfile('fomo', identifier);
    if (!profile) return reply.status(404).send({ error: { message: 'FOMO Trader profile not found.' } });
    return { data: profile, source: 'pumpfomo.com' };
  });
  app.get('/api/v1/traders', async (request) => {
    const query = z
      .object({
        search: z.string().trim().max(100).optional(),
        platform: z.string().trim().max(32).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(25),
        cursor: z.string().uuid().optional(),
      })
      .parse(request.query);
    const where = {
      ...(query.platform ? { platform: query.platform } : {}),
      ...(query.search
        ? {
            OR: [
              {
                handle: {
                  contains: query.search.replace(/^@/, ''),
                  mode: 'insensitive' as const,
                },
              },
              {
                displayName: {
                  contains: query.search,
                  mode: 'insensitive' as const,
                },
              },
            ],
          }
        : {}),
    };
    const rows = await prisma.traderProfile.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      include: {
        wallets: true,
        evidence: {
          orderBy: { observedAt: 'desc' },
          take: 10,
          include: { xProfile: true },
        },
      },
    });
    const hasMore = rows.length > query.limit;
    const items = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      data: items,
      pagination: {
        limit: query.limit,
        hasMore,
        nextCursor: hasMore ? items.at(-1)?.id : null,
      },
    };
  });

  app.post('/api/v1/traders/search', async (request) => {
    const input = z
      .object({
        query: z.string().trim().min(1).max(100),
        platform: z.enum(['x', 'fomo', 'pumpfun']).default('x'),
      })
      .parse(request.body);
    if (input.platform === 'pumpfun') {
      if (
        !isPumpFunApiConfigured() &&
        !(isSolanaAddress(input.query) && isBitqueryConfigured())
      )
        return {
          data: [],
          providerStatus: 'unconfigured',
          message: 'Pump.fun profile search requires an approved PUMP_API_KEY.',
        };
      const results = await PumpFunProvider.searchProfile(input.query);
      const data: unknown[] = [];
      for (const linkedProfile of results) {
        const profile = await prisma.traderProfile.upsert({
          where: {
            platform_handle: {
              platform: linkedProfile.platform,
              handle: linkedProfile.providerHandle,
            },
          },
          update: {
            ...(linkedProfile.displayName != null
              ? { displayName: linkedProfile.displayName }
              : {}),
            ...(linkedProfile.avatarUrl != null
              ? { avatarUrl: linkedProfile.avatarUrl }
              : {}),
          },
          create: {
            platform: linkedProfile.platform,
            handle: linkedProfile.providerHandle,
            externalProfileId: linkedProfile.externalId ?? null,
            displayName: linkedProfile.displayName ?? null,
            avatarUrl: linkedProfile.avatarUrl ?? null,
          },
        });
        if (linkedProfile.wallets?.solana) {
          const addr = linkedProfile.wallets.solana;
          await prisma.wallet.upsert({
            where: {
              chain_normalizedAddress: {
                chain: 'solana',
                normalizedAddress: addr.toLowerCase(),
              },
            },
            update: {},
            create: {
              chain: 'solana',
              address: addr,
              normalizedAddress: addr.toLowerCase(),
              platform: 'pumpfun',
              profileId: profile.id,
            },
          });
        }
        if (linkedProfile.wallets?.evm) {
          const address = linkedProfile.wallets.evm;
          await prisma.wallet.upsert({
            where: {
              chain_normalizedAddress: {
                chain: 'evm',
                normalizedAddress: address.toLowerCase(),
              },
            },
            update: {},
            create: {
              chain: 'evm',
              address,
              normalizedAddress: address.toLowerCase(),
              platform: 'pumpfun',
              profileId: profile.id,
            },
          });
        }
        data.push(
          await prisma.traderProfile.findUnique({
            where: { id: profile.id },
            include: {
              wallets: true,
              evidence: {
                orderBy: { observedAt: 'desc' },
                take: 10,
                include: { xProfile: true },
              },
            },
          }),
        );
      }
      return { data, pagination: { limit: data.length, hasMore: false } };
    }
    if (!isFomoConfigured())
      return {
        data: [],
        providerStatus: 'unconfigured',
        message: 'Configure FOMO before searching linked trader profiles.',
      };
    const username = input.query.replace(/^@/, '');
    const useXDiscovery =
      input.platform === 'x' && Boolean(process.env.X_API_BEARER_TOKEN);
    const results = useXDiscovery
      ? await discoverByXHandle(username)
      : (await FomoProvider.searchProfile(username)).map((profile) => ({
          profile,
          xProfile: null,
        }));
    const data: unknown[] = [];
    for (const result of results) {
      const linkedProfile = result.profile;
      const profile = await prisma.traderProfile.upsert({
        where: {
          platform_handle: {
            platform: linkedProfile.platform,
            handle: linkedProfile.providerHandle,
          },
        },
        update: {
          ...(linkedProfile.displayName != null
            ? { displayName: linkedProfile.displayName }
            : {}),
          ...(linkedProfile.avatarUrl != null
            ? { avatarUrl: linkedProfile.avatarUrl }
            : {}),
        },
        create: {
          platform: linkedProfile.platform,
          handle: linkedProfile.providerHandle,
          externalProfileId: linkedProfile.externalId ?? null,
          displayName: linkedProfile.displayName ?? null,
          avatarUrl: linkedProfile.avatarUrl ?? null,
        },
      });
      const xProfileResult = z
        .object({
          id: z.string(),
          username: z.string(),
          name: z.string(),
          description: z.string().optional(),
          profile_image_url: z.string().optional(),
          verified: z.boolean().optional(),
        })
        .safeParse(result.xProfile ?? undefined);
      if (xProfileResult.success) {
        const xUser = xProfileResult.data;
        const xProfile = await prisma.traderProfile.upsert({
          where: {
            platform_externalProfileId: {
              platform: 'x',
              externalProfileId: xUser.id,
            },
          },
          update: {
            handle: xUser.username,
            displayName: xUser.name,
            bio: xUser.description ?? null,
            avatarUrl: xUser.profile_image_url ?? null,
            verified: xUser.verified ?? null,
            sourceUpdatedAt: new Date(),
          },
          create: {
            platform: 'x',
            handle: xUser.username,
            externalProfileId: xUser.id,
            displayName: xUser.name,
            bio: xUser.description ?? null,
            avatarUrl: xUser.profile_image_url ?? null,
            verified: xUser.verified ?? null,
          },
        });
        await prisma.identityEvidence.upsert({
          where: {
            source_sourceRecordId: {
              source: 'fomo+x-api',
              sourceRecordId: `${xUser.id}:${linkedProfile.providerHandle}`,
            },
          },
          update: { observedAt: new Date() },
          create: {
            profileId: profile.id,
            xProfileId: xProfile.id,
            xHandle: xUser.username,
            normalizedXHandle: xUser.username.toLowerCase(),
            source: 'fomo+x-api',
            evidenceType: 'exact-handle-match',
            sourceRecordId: `${xUser.id}:${linkedProfile.providerHandle}`,
            confidence: 1,
            evidenceUrl: `https://x.com/${encodeURIComponent(xUser.username)}`,
          },
        });
      }
      data.push(
        await prisma.traderProfile.findUnique({
          where: { id: profile.id },
          include: {
            wallets: true,
            evidence: {
              orderBy: { observedAt: 'desc' },
              take: 10,
              include: { xProfile: true },
            },
          },
        }),
      );
    }
    return { data, pagination: { limit: data.length, hasMore: false } };
  });

  app.get<{ Params: { id: string }; Querystring: { platform?: string } }>(
    '/api/v1/traders/:id',
    async (request, reply) => {
      const id = z.string().min(1).max(128).parse(request.params.id);
      const platform = request.query.platform
        ? z.string().min(1).max(32).parse(request.query.platform)
        : undefined;
      let trader = await findTraderProfile(prisma, id, platform);
      let persisted = false;
      if (
        !trader &&
        (!platform || platform === 'pumpfun') &&
        (isPumpFunApiConfigured() || (isSolanaAddress(id) && isBitqueryConfigured()))
      ) {
        const pumpProfile = await PumpFunProvider.getProfile(id);
        if (pumpProfile) {
          const profile = await prisma.traderProfile.upsert({
            where: {
              platform_handle: {
                platform: 'pumpfun',
                handle: pumpProfile.providerHandle,
              },
            },
            update: {
              displayName: pumpProfile.displayName ?? null,
              bio: pumpProfile.bio ?? null,
              avatarUrl: pumpProfile.avatarUrl ?? null,
            },
            create: {
              platform: 'pumpfun',
              handle: pumpProfile.providerHandle,
              externalProfileId: pumpProfile.externalId ?? null,
              displayName: pumpProfile.displayName ?? null,
              bio: pumpProfile.bio ?? null,
              avatarUrl: pumpProfile.avatarUrl ?? null,
            },
          });
          for (const [chain, address] of [
            ['solana', pumpProfile.wallets?.solana],
            ['evm', pumpProfile.wallets?.evm],
          ] as const) {
            if (!address) continue;
            await prisma.wallet.upsert({
              where: {
                chain_normalizedAddress: {
                  chain,
                  normalizedAddress: address.toLowerCase(),
                },
              },
              update: {},
              create: {
                chain,
                address,
                normalizedAddress: address.toLowerCase(),
                platform: 'pumpfun',
                profileId: profile.id,
              },
            });
          }
          trader = await prisma.traderProfile.findUnique({
            where: { id: profile.id },
            include: {
              wallets: true,
              evidence: {
                orderBy: { observedAt: 'desc' },
                take: 25,
                include: { xProfile: true },
              },
            },
          });
          persisted = Boolean(trader);
        }
      }
      if (
        !trader &&
        !z.string().uuid().safeParse(id).success &&
        isFomoConfigured() &&
        (!platform || platform === 'fomo')
      ) {
        const dossier = await getFomoDossier(id);
        await persistDossier(prisma, dossier);
        persisted = true;
        trader = await prisma.traderProfile.findFirst({
          where: { platform: 'fomo', handle: dossier.profile.handle },
          include: {
            wallets: true,
            evidence: {
              orderBy: { observedAt: 'desc' },
              take: 25,
              include: { xProfile: true },
            },
          },
        });
      }
      if (!trader)
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Trader profile not found.',
            requestId: request.id,
          },
        });
      return { data: trader, persisted };
    },
  );

  app.get<{
    Params: { id: string };
    Querystring: { limit?: string; cursor?: string };
  }>('/api/v1/traders/:id/trades', async (request, reply) => {
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(25),
        cursor: z.string().max(2_048).optional(),
        platform: z.string().min(1).max(32).optional(),
      })
      .parse(request.query);
    const profile = await findTraderProfile(
      prisma,
      request.params.id,
      query.platform,
    );
    if (!profile)
      return reply.status(404).send({
        error: {
          code: 'NOT_FOUND',
          message: 'Trader profile not found.',
          requestId: request.id,
        },
      });
    if (profile.platform === 'pumpfun' && isPumpFunApiConfigured()) {
      const page = await PumpFunProvider.getHistoricalTrades({
        handle: profile.handle,
        limit: query.limit,
        cursor: query.cursor,
      });
      return {
        data: page.trades,
        pagination: {
          limit: query.limit,
          hasMore: Boolean(page.nextCursor),
          nextCursor: page.nextCursor ?? null,
        },
        source: 'pumpfun-developer-api',
      };
    }
    const dbCursor = query.cursor
      ? z.string().uuid().parse(query.cursor)
      : undefined;
    const rows = await prisma.trade.findMany({
      where: { traderProfileId: profile.id },
      orderBy: [{ tradedAt: 'desc' }, { id: 'asc' }],
      take: query.limit + 1,
      ...(dbCursor ? { cursor: { id: dbCursor }, skip: 1 } : {}),
    });
    if (
      rows.length === 0 &&
      !query.cursor &&
      profile.platform === 'fomo' &&
      isFomoConfigured()
    ) {
      const [providerTrades, providerProfile] = await Promise.all([
        getFomoPositions(profile.handle, query.limit),
        getFomoTrader(profile.handle),
      ]);
      await persistFomoTrades(
        prisma,
        providerTrades,
        providerProfile.wallets ?? {},
        profile.id,
      );
      const refreshed = await prisma.trade.findMany({
        where: { traderProfileId: profile.id },
        orderBy: [{ tradedAt: 'desc' }, { id: 'asc' }],
        take: query.limit + 1,
      });
      const hasMore = refreshed.length > query.limit;
      const data = hasMore ? refreshed.slice(0, query.limit) : refreshed;
      return {
        data,
        pagination: {
          limit: query.limit,
          hasMore,
          nextCursor: hasMore ? data.at(-1)?.id : null,
        },
      };
    }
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

  app.get<{
    Params: { id: string };
    Querystring: { limit?: string; cursor?: string };
  }>('/api/v1/traders/:id/positions', async (request, reply) => {
    const query = paginationQuerySchema
      .extend({ platform: z.string().min(1).max(32).optional() })
      .parse(request.query);
    const profile = await findTraderProfile(
      prisma,
      request.params.id,
      query.platform,
    );
    if (!profile)
      return reply.status(404).send({
        error: {
          code: 'NOT_FOUND',
          message: 'Trader profile not found.',
          requestId: request.id,
        },
      });
    let snapshots = await prisma.positionSnapshot.findMany({
      where: { traderProfileId: profile.id },
      orderBy: [{ observedAt: 'desc' }, { id: 'asc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    if (
      snapshots.length === 0 &&
      !query.cursor &&
      profile.platform === 'fomo' &&
      isFomoConfigured() &&
      !profile.sourceUpdatedAt
    ) {
      await persistDossier(prisma, await getFomoDossier(profile.handle));
      snapshots = await prisma.positionSnapshot.findMany({
        where: { traderProfileId: profile.id },
        orderBy: [{ observedAt: 'desc' }, { id: 'asc' }],
        take: query.limit + 1,
      });
    }
    const hasMore = snapshots.length > query.limit;
    const data = hasMore ? snapshots.slice(0, query.limit) : snapshots;
    return {
      data,
      pagination: {
        limit: query.limit,
        hasMore,
        nextCursor: hasMore ? data.at(-1)?.id : null,
      },
    };
  });

  app.get<{ Params: { id: string }; Querystring: { platform?: string } }>(
    '/api/v1/traders/:id/performance',
    async (request, reply) => {
      const query = z
        .object({ platform: z.string().min(1).max(32).optional() })
        .parse(request.query);
      const profile = await findTraderProfile(
        prisma,
        request.params.id,
        query.platform,
      );
      if (!profile)
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Trader profile not found.',
            requestId: request.id,
          },
        });
      const snapshots = await prisma.positionSnapshot.findMany({
        where: { traderProfileId: profile.id },
        orderBy: { observedAt: 'desc' },
        take: 500,
      });
      let records = snapshots;
      if (
        records.length === 0 &&
        profile.platform === 'fomo' &&
        isFomoConfigured() &&
        !profile.sourceUpdatedAt
      ) {
        await persistDossier(prisma, await getFomoDossier(profile.handle));
        records = await prisma.positionSnapshot.findMany({
          where: { traderProfileId: profile.id },
          orderBy: { observedAt: 'desc' },
          take: 500,
        });
      }
      const latestByPosition = new Map<string, (typeof records)[number]>();
      for (const snapshot of records) {
        const key = `${snapshot.walletId ?? snapshot.walletAddress}:${snapshot.platform}:${snapshot.tokenAddress}`;
        if (!latestByPosition.has(key)) latestByPosition.set(key, snapshot);
      }
      const latest = [...latestByPosition.values()];
      const hasRealizedPnl = latest.some(
        (snapshot) => snapshot.realizedPnl !== null,
      );
      const hasUnrealizedPnl = latest.some(
        (snapshot) => snapshot.unrealizedPnl !== null,
      );
      const realizedPnl = latest.reduce(
        (sum, snapshot) =>
          snapshot.realizedPnl === null
            ? sum
            : sum.add(snapshot.realizedPnl.toString()),
        new Prisma.Decimal(0),
      );
      const unrealizedPnl = latest.reduce(
        (sum, snapshot) =>
          snapshot.unrealizedPnl === null
            ? sum
            : sum.add(snapshot.unrealizedPnl.toString()),
        new Prisma.Decimal(0),
      );

      const rawTrades = await prisma.trade.findMany({
        where: { traderProfileId: profile.id },
        orderBy: [{ tradedAt: 'asc' }, { id: 'asc' }],
        take: 2000,
      });
      let computed: {
        tokenResults: ReturnType<typeof computePnlByToken>;
        totalRealizedPnl: string | null;
        totalUnrealizedPnl: string | null;
        tradeCount: number;
        dataQuality: {
          completeness: string;
          issues: string[];
          methodology: string;
        };
      } | null = null;

      if (rawTrades.length > 0) {
        const tokenKeys = [
          ...new Set(rawTrades.map((t) => `${t.chain}:${t.tokenAddress}`)),
        ];
        const priceMap = new Map<string, CurrentPrice>();
        await Promise.all(
          tokenKeys.map(async (key) => {
            const colonIdx = key.indexOf(':');
            const chain = key.slice(0, colonIdx);
            const tokenAddress = key.slice(colonIdx + 1);
            const snap = await prisma.priceSnapshot.findFirst({
              where: { chain, tokenAddress },
              orderBy: { capturedAt: 'desc' },
            });
            if (snap) {
              priceMap.set(tokenAddress, {
                price: snap.price.toString(),
                source: snap.source,
                capturedAt: snap.capturedAt,
              });
            }
          }),
        );

        const pnlTrades: PnlTrade[] = rawTrades.map((t) => ({
          id: t.externalId ?? t.id,
          side: ((): PnlTrade['side'] => {
            const s = classifyTradeSide(t.side);
            if (s === 'transfer') {
              return 'transfer_out';
            }
            return s === 'buy' || s === 'sell' ? s : 'other';
          })(),
          tokenAddress: t.tokenAddress,
          walletAddress: t.walletAddress,
          amount: t.amount.toString(),
          price: t.price?.toString() ?? null,
          tradedAt: t.tradedAt,
        }));

        const tokenResults = computePnlByToken(pnlTrades, priceMap);

        const sumDecimal = (vals: (string | null)[]) =>
          vals.reduce<Prisma.Decimal | null>((acc, v) => {
            if (v === null) return acc;
            return (acc ?? new Prisma.Decimal(0)).add(v);
          }, null);

        const totalRealized = sumDecimal(tokenResults.map((r) => r.realizedPnl));
        const totalUnrealized = sumDecimal(
          tokenResults.map((r) => r.unrealizedPnl),
        );

        const allIssues = [
          ...new Set(tokenResults.flatMap((r) => r.dataQuality.issues)),
        ];
        const allCompleteness = tokenResults.some(
          (r) => r.dataQuality.completeness !== 'complete',
        )
          ? 'partial'
          : 'complete';

        computed = {
          tokenResults,
          totalRealizedPnl: totalRealized?.toString() ?? null,
          totalUnrealizedPnl: totalUnrealized?.toString() ?? null,
          tradeCount: rawTrades.length,
          dataQuality: {
            completeness: allCompleteness,
            issues: allIssues,
            methodology: tokenResults[0]?.dataQuality.methodology ?? '',
          },
        };
      }

      return {
        data: {
          isDemo: profile.isDemo,
          positions: latest,
          realizedPnl: hasRealizedPnl ? realizedPnl.toString() : null,
          unrealizedPnl: hasUnrealizedPnl ? unrealizedPnl.toString() : null,
          basis: 'latest provider-reported position snapshots',
          observedAt: latest[0]?.observedAt ?? null,
          computed,
        },
      };
    },
  );

  app.post('/api/v1/identity/resolve', async (request) => {
    const { handle } = z
      .object({ handle: z.string().trim().min(1).max(64) })
      .parse(request.body);
    const result = await resolveXHandle(handle, prisma);
    return { data: result };
  });
}
