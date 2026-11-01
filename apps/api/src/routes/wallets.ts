import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  providerStatus,
  normalizeWalletAddress,
  walletAddressSchema,
  walletChainSchema,
  normalizeWatchlistAddress,
  watchlistNetworkSchema,
} from '@cti/shared';
import {
  isFomoConfigured,
  resolveFomoWallet,
  getFomoDossier,
  getFomoWalletTradePage,
} from '../providers/fomo-client.js';
import { normalizeFomoTradeRows } from '../providers/fomo.js';
import { ChainWalletExplorer } from '../providers/chain-wallet-explorer.js';
import {
  persistDossier,
  persistFomoTrades,
  persistWalletResolution,
} from '../repositories/trader.js';

export function registerWalletRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  const chainWalletExplorer = new ChainWalletExplorer();

  app.get<{ Params: { network: string; address: string } }>(
    '/api/v1/wallet-explorer/:network/:address',
    async (request) => {
      const network = watchlistNetworkSchema.parse(
        request.params.network.toLowerCase(),
      );
      const address = normalizeWatchlistAddress(
        network,
        request.params.address,
      );
      return { data: await chainWalletExplorer.inspect(network, address) };
    },
  );

  app.get<{ Params: { chain: string; address: string } }>(
    '/api/v1/wallets/:chain/:address',
    async (request, reply) => {
      const chain = walletChainSchema.parse(
        request.params.chain.toLowerCase(),
      );
      const normalizedAddress = normalizeWalletAddress(
        chain,
        request.params.address,
      );
      const wallet = await prisma.wallet.findUnique({
        where: { chain_normalizedAddress: { chain, normalizedAddress } },
        include: { profile: true },
      });
      if (!wallet)
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Wallet not found.',
            requestId: request.id,
          },
        });
      return { data: wallet };
    },
  );

  app.get<{ Params: { address: string } }>(
    '/api/v1/wallets/:address',
    async (request, reply) => {
      walletAddressSchema.parse(request.params.address);
      const hasProvider = isFomoConfigured();
      const resolved = hasProvider
        ? await resolveFomoWallet(request.params.address)
        : null;
      const walletRef = resolved
        ? await persistWalletResolution(prisma, resolved)
        : null;
      const data = walletRef
        ? await prisma.wallet.findUnique({
            where: {
              chain_normalizedAddress: {
                chain: walletRef.chain,
                normalizedAddress: walletRef.normalizedAddress,
              },
            },
            include: { profile: true },
          })
        : null;
      return reply.status(200).send({
        data,
        providerStatus: providerStatus(hasProvider),
        message: hasProvider
          ? 'Wallet resolution is supplied by the configured FOMO data provider.'
          : 'Configure a FOMO provider key to inspect this wallet.',
      });
    },
  );

  app.get<{
    Params: { address: string };
    Querystring: { limit?: string; cursor?: string };
  }>('/api/v1/wallets/:address/trades', async (request) => {
    walletAddressSchema.parse(request.params.address);
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        cursor: z.string().max(512).optional(),
      })
      .parse(request.query);
    const page = await getFomoWalletTradePage(
      request.params.address,
      query.limit,
      query.cursor,
    );
    const wallets = request.params.address.startsWith('0x')
      ? { solana: null, evm: request.params.address }
      : { solana: request.params.address, evm: null };
    await persistFomoTrades(
      prisma,
      page.rows,
      wallets,
      undefined,
      page.sourceTimestamp,
    );
    return {
      data: normalizeFomoTradeRows(
        page.rows,
        request.params.address,
        page.sourceTimestamp,
      ),
      pagination: { limit: query.limit, nextCursor: page.nextCursor },
      persisted: true,
      sourceTimestamp: page.sourceTimestamp,
      linkedHandle: page.handle,
    };
  });

  app.get<{ Params: { address: string } }>(
    '/api/v1/wallets/:address/positions',
    async (request) => {
      walletAddressSchema.parse(request.params.address);
      const resolution = await resolveFomoWallet(request.params.address);
      const trader = await persistWalletResolution(prisma, resolution);
      if (!trader.handle)
        return {
          data: null,
          message: 'No linked trader was reported for this wallet.',
        };
      const dossier = await getFomoDossier(trader.handle);
      await persistDossier(prisma, dossier);
      const normalizedAddress = normalizeWalletAddress(
        request.params.address.startsWith('0x') ? 'evm' : 'solana',
        request.params.address,
      );
      const data = await prisma.positionSnapshot.findMany({
        where: { walletAddress: normalizedAddress, platform: 'fomo' },
        orderBy: [{ observedAt: 'desc' }, { id: 'asc' }],
        take: 200,
      });
      return { data, persisted: true };
    },
  );
}
