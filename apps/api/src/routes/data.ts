import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  walletAddressSchema,
  walletChainSchema,
  normalizeWalletAddress,
} from '@cti/shared';
import { getFomoLeaderboard } from '../providers/fomo-client.js';
import {
  getNormalizedPumpfunTokenTrades,
} from '../providers/bitquery.js';
import { PumpFunProvider } from '../providers/pumpfun.js';
import { isPumpFunApiConfigured } from '../providers/pumpfun-client.js';

export function registerDataRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get<{ Querystring: { window?: string; limit?: string } }>(
    '/api/v1/leaderboard',
    async (request) => {
      const query = z
        .object({
          window: z.enum(['24h', '7d', '30d', 'all']).default('7d'),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        })
        .parse(request.query);
      return {
        data: await getFomoLeaderboard(query.window, query.limit),
        source: 'fomo-provider',
      };
    },
  );

  app.get('/api/v1/trades', async (request) => {
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(25),
        cursor: z.string().uuid().optional(),
        chain: walletChainSchema.optional(),
        platform: z.string().trim().min(1).max(32).optional(),
        wallet: z.string().trim().min(1).max(128).optional(),
        token: z.string().trim().min(1).max(128).optional(),
        profileId: z.string().uuid().optional(),
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
      })
      .refine((value) => !value.from || !value.to || value.from <= value.to, {
        path: ['from'],
        message: '`from` must be earlier than `to`.',
      })
      .parse(request.query);
    const walletChain = query.wallet
      ? (query.chain ?? (query.wallet.startsWith('0x') ? 'evm' : 'solana'))
      : query.chain;
    const wallet =
      query.wallet && walletChain
        ? normalizeWalletAddress(walletChain, query.wallet)
        : undefined;
    const rows = await prisma.trade.findMany({
      where: {
        ...(walletChain ? { chain: walletChain } : {}),
        ...(query.platform ? { platform: query.platform } : {}),
        ...(wallet ? { walletAddress: wallet } : {}),
        ...(query.token ? { tokenAddress: query.token } : {}),
        ...(query.profileId ? { traderProfileId: query.profileId } : {}),
        ...(query.from || query.to
          ? {
              tradedAt: {
                ...(query.from ? { gte: query.from } : {}),
                ...(query.to ? { lte: query.to } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ tradedAt: 'desc' }, { id: 'asc' }],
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

  app.get<{ Params: { address: string }; Querystring: { limit?: string } }>(
    '/api/v1/pumpfun/tokens/:address/trades',
    async (request) => {
      walletAddressSchema.parse(request.params.address);
      const query = z
        .object({ limit: z.coerce.number().int().min(1).max(100).default(50) })
        .parse(request.query);
      return {
        data: await getNormalizedPumpfunTokenTrades(
          request.params.address,
          query.limit,
        ),
        source: 'bitquery-solana',
      };
    },
  );

  app.get<{ Params: { address: string }; Querystring: { limit?: string; cursor?: string } }>(
    '/api/v1/pumpfun/wallets/:address/trades',
    async (request) => {
      walletAddressSchema.parse(request.params.address);
      const query = z
        .object({
          limit: z.coerce.number().int().min(1).max(100).default(50),
          cursor: z.string().max(2_048).optional(),
        })
        .parse(request.query);
      const page = await PumpFunProvider.getHistoricalTrades({
        wallet: request.params.address,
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
        source: isPumpFunApiConfigured() ? 'pumpfun-developer-api' : 'bitquery-solana',
      };
    },
  );

  app.get<{ Params: { id: string }; Querystring: { mints?: string } }>(
    '/api/v1/pumpfun/users/:id/positions',
    async (request) => {
      const id = z.string().trim().min(1).max(128).parse(request.params.id);
      const query = z.object({
        mints: z.string().min(1).max(26_000).transform((value) =>
          [...new Set(value.split(',').map((mint) => mint.trim()).filter(Boolean))],
        ).pipe(z.array(z.string().min(1).max(128)).min(1).max(200)),
      }).parse(request.query);
      return {
        data: await PumpFunProvider.getPositions(id, query.mints),
        source: 'pumpfun-developer-api',
      };
    },
  );
}
