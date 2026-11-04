import type { FastifyInstance, FastifyReply } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import {
  chainObservationIngestSchema,
  normalizeWatchlistAddress,
} from '@cti/shared';
import { requireUser } from '../auth.js';
import { hasValidWorkerToken } from '../security.js';
import { evaluateCombosForObservation } from '../combos/persisted-evaluator.js';
import { recordHolderActivity } from '../delivery/holder-activity.js';

function unauthorizedWorker(reply: FastifyReply) {
  return reply.status(401).send({
    error: { code: 'UNAUTHORIZED', message: 'Worker token required.' },
  });
}

export interface NetworkMonitoringStateInput {
  configured: boolean;
  walletCount: number;
  coinCount: number;
  latestRunStatus?: string | null;
  syncStates: Array<{
    lastSuccessfulSyncAt: Date | null;
    holdingsStatus: string | null;
    tradesStatus: string | null;
  }>;
  now?: Date;
}

export function resolveNetworkMonitoringState(
  input: NetworkMonitoringStateInput,
) {
  const capabilityStatus = (capability: 'holdingsStatus' | 'tradesStatus') => {
    if (!input.configured) return 'unconfigured';
    if (!input.walletCount || !input.coinCount) return 'unavailable';
    const states = input.syncStates
      .map((state) => state[capability])
      .filter((state): state is string => typeof state === 'string');
    if (!states.length) return 'unavailable';
    if (states.includes('provider_error')) return 'provider_error';
    if (states.includes('partial')) return 'partial';
    if (states.includes('unconfigured')) return 'unconfigured';
    return states.every((state) => state === 'supported')
      ? 'supported'
      : 'unavailable';
  };
  const holdings = capabilityStatus('holdingsStatus');
  const trades = capabilityStatus('tradesStatus');
  const lastSuccessfulSyncAt =
    input.syncStates
      .map((state) => state.lastSuccessfulSyncAt)
      .filter((date): date is Date => date instanceof Date)
      .sort((left, right) => right.getTime() - left.getTime())[0] ?? null;

  let status: string;
  if (!input.configured) status = 'unconfigured';
  else if (!input.walletCount || !input.coinCount)
    status = 'waiting-for-watchlist';
  else if (input.latestRunStatus === 'running') status = 'syncing';
  else if (
    input.latestRunStatus === 'failed' ||
    input.latestRunStatus === 'degraded' ||
    [holdings, trades].some((capability) =>
      ['partial', 'provider_error'].includes(capability),
    )
  )
    status = 'degraded';
  else if (!lastSuccessfulSyncAt) status = 'waiting-for-first-sync';
  else if (
    (input.now ?? new Date()).getTime() - lastSuccessfulSyncAt.getTime() <=
    15 * 60_000
  )
    status = 'live';
  else status = 'delayed';

  return { status, capabilities: { holdings, trades }, lastSuccessfulSyncAt };
}

export function registerChainMonitoringRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get('/internal/v1/watchlist/chain-monitoring', async (request, reply) => {
    if (!hasValidWorkerToken(request.headers['x-worker-token']))
      return unauthorizedWorker(reply);

    const [wallets, coins, syncStates] = await Promise.all([
      prisma.watchlistWallet.findMany({
        select: {
          userId: true,
          workspaceId: true,
          network: true,
          address: true,
          normalizedAddress: true,
        },
        orderBy: [{ network: 'asc' }, { normalizedAddress: 'asc' }],
      }),
      prisma.watchedCoin.findMany({
        select: {
          userId: true,
          workspaceId: true,
          network: true,
          address: true,
          normalizedAddress: true,
          metadataSymbol: true,
        },
        orderBy: [{ network: 'asc' }, { normalizedAddress: 'asc' }],
      }),
      prisma.providerSyncState.findMany({
        where: { provider: { in: ['helius', 'bitquery'] } },
        select: {
          provider: true,
          resourceKey: true,
          cursor: true,
          lastSuccessfulSyncAt: true,
          holdingsStatus: true,
          tradesStatus: true,
          lastErrorCode: true,
        },
      }),
    ]);

    return { data: { wallets, coins, syncStates } };
  });

  app.post(
    '/internal/v1/chain-monitoring/observations',
    async (request, reply) => {
      if (!hasValidWorkerToken(request.headers['x-worker-token']))
        return unauthorizedWorker(reply);

      const observation = chainObservationIngestSchema.parse(request.body);
      const expectedProvider =
        observation.network === 'solana' ? 'helius' : 'bitquery';
      if (observation.provider !== expectedProvider)
        return reply.status(400).send({
          error: {
            code: 'PROVIDER_NETWORK_MISMATCH',
            message:
              'The selected provider is not configured for this network.',
            requestId: request.id,
          },
        });

      const normalizedWalletAddress = normalizeWatchlistAddress(
        observation.network,
        observation.walletAddress,
      );
      const trackedWallets = await prisma.watchlistWallet.findMany({
        where: {
          network: observation.network,
          normalizedAddress: normalizedWalletAddress,
        },
        select: {
          id: true,
          userId: true,
          workspaceId: true,
          network: true,
          address: true,
          normalizedAddress: true,
          label: true,
          personId: true,
          person: { select: { name: true, avatarUrl: true } },
        },
      });
      if (!trackedWallets.length)
        return reply.status(400).send({
          error: {
            code: 'UNWATCHED_WALLET',
            message:
              'Observations may only include wallets in a user watchlist.',
            requestId: request.id,
          },
        });
      const watchedTokenAddresses = Array.from(
        new Set([
          ...observation.holdings.map((holding) => holding.tokenAddress),
          ...observation.trades.map((trade) => trade.tokenAddress),
        ]),
      );
      const normalizedTokenAddresses = watchedTokenAddresses.map((address) =>
        normalizeWatchlistAddress(observation.network, address),
      );

      const trackedCoins = normalizedTokenAddresses.length
        ? await prisma.watchedCoin.findMany({
            where: {
              workspaceId: { in: trackedWallets.map((wallet) => wallet.workspaceId) },
              network: observation.network,
              normalizedAddress: { in: normalizedTokenAddresses },
            },
            select: {
              id: true,
              userId: true,
              workspaceId: true,
              network: true,
              address: true,
              normalizedAddress: true,
              alias: true,
              metadataName: true,
              metadataSymbol: true,
              metadataImageUrl: true,
            },
          })
        : [];
      const allTrackedCoins = trackedWallets.length
        ? await prisma.watchedCoin.findMany({
            where: {
              workspaceId: { in: trackedWallets.map((wallet) => wallet.workspaceId) },
              network: observation.network,
            },
            select: { normalizedAddress: true },
          })
        : [];
      const trackedAddresses = new Set(
        trackedCoins.map((coin) => coin.normalizedAddress),
      );
      if (
        normalizedTokenAddresses.some(
          (address) => !trackedAddresses.has(address),
        )
      )
        return reply.status(400).send({
          error: {
            code: 'UNTRACKED_TOKEN',
            message: 'Observations may only include coins in a user watchlist.',
            requestId: request.id,
          },
        });

      const providerResourceKey = `${observation.network}:${normalizedWalletAddress}`;
      const observedAt = new Date(observation.observedAt);
      const sourceTimestamp =
        observation.trades
          .map((trade) => trade.sourceTimestamp ?? trade.tradedAt)
          .map((value) => new Date(value))
          .sort((left, right) => right.getTime() - left.getTime())[0] ?? null;

      const result = await prisma.$transaction(async (transaction) => {
        const wallet = await transaction.wallet.upsert({
          where: {
            chain_normalizedAddress: {
              chain: observation.network,
              normalizedAddress: normalizedWalletAddress,
            },
          },
          update: {},
          create: {
            chain: observation.network,
            address: observation.walletAddress,
            normalizedAddress: normalizedWalletAddress,
            platform: 'onchain',
          },
        });

        const tradeRows = observation.trades.map((trade) => {
          const normalizedTokenAddress = normalizeWatchlistAddress(
            observation.network,
            trade.tokenAddress,
          );
          return {
            externalId: `${observation.network}:${trade.externalId}`,
            provider: observation.provider,
            providerTradeId: trade.providerTradeId,
            chain: observation.network,
            transactionId: trade.transactionId,
            eventIndex: trade.eventIndex ?? null,
            walletId: wallet.id,
            walletAddress: normalizedWalletAddress,
            platform: 'onchain',
            tokenAddress: normalizedTokenAddress,
            side: trade.side,
            amount: trade.amount,
            price: null,
            quoteAmount: trade.quoteAmount ?? null,
            quoteAsset: trade.quoteAsset ?? null,
            tradedAt: new Date(trade.tradedAt),
            sourceTimestamp: trade.sourceTimestamp
              ? new Date(trade.sourceTimestamp)
              : null,
            dataMode: 'polled',
          };
        });
        const insertedTrades = tradeRows.length
          ? await transaction.trade.createMany({
              data: tradeRows,
              skipDuplicates: true,
            })
          : { count: 0 };
        const holderAlertsWritten = ['supported', 'partial'].includes(
          observation.capabilities.trades,
        )
          ? await recordHolderActivity(transaction, {
              wallets: trackedWallets,
              coins: trackedCoins,
              trades: observation.trades.map((trade) => ({
                network: observation.network,
                tokenAddress: normalizeWatchlistAddress(
                  observation.network,
                  trade.tokenAddress,
                ),
                externalId: trade.externalId,
                side: trade.side,
                amount: trade.amount,
                tradedAt: new Date(trade.tradedAt),
                tokenSymbol: trade.tokenSymbol ?? null,
              })),
            })
          : 0;

        const holdingRows = observation.holdings.map((holding) => ({
          network: observation.network,
          walletAddress: observation.walletAddress,
          normalizedWalletAddress,
          tokenAddress: holding.tokenAddress,
          normalizedTokenAddress: normalizeWatchlistAddress(
            observation.network,
            holding.tokenAddress,
          ),
          tokenSymbol: holding.tokenSymbol ?? null,
          quantity: holding.quantity,
          provider: observation.provider,
          observedAt,
          sourceTimestamp: holding.sourceTimestamp
            ? new Date(holding.sourceTimestamp)
            : sourceTimestamp,
          dataMode: 'polled',
        }));
        if (
          observation.capabilities.holdings === 'supported' &&
          allTrackedCoins.length
        ) {
          const currentHoldings = new Set(
            holdingRows.map((holding) => holding.normalizedTokenAddress),
          );
          const previousSnapshots =
            await transaction.chainHoldingSnapshot.findMany({
              where: {
                network: observation.network,
                normalizedWalletAddress,
                normalizedTokenAddress: {
                  in: allTrackedCoins.map((coin) => coin.normalizedAddress),
                },
                observedAt: { lt: observedAt },
              },
              orderBy: { observedAt: 'desc' },
              select: {
                normalizedTokenAddress: true,
                quantity: true,
              },
            });
          const seenTokens = new Set<string>();
          for (const previous of previousSnapshots) {
            if (seenTokens.has(previous.normalizedTokenAddress)) continue;
            seenTokens.add(previous.normalizedTokenAddress);
            if (
              previous.quantity.greaterThan(0) &&
              !currentHoldings.has(previous.normalizedTokenAddress)
            ) {
              holdingRows.push({
                network: observation.network,
                walletAddress: observation.walletAddress,
                normalizedWalletAddress,
                tokenAddress: previous.normalizedTokenAddress,
                normalizedTokenAddress: previous.normalizedTokenAddress,
                tokenSymbol: null,
                quantity: '0',
                provider: observation.provider,
                observedAt,
                sourceTimestamp,
                dataMode: 'polled',
              });
            }
          }
        }
        const insertedSnapshots = holdingRows.length
          ? await transaction.chainHoldingSnapshot.createMany({
              data: holdingRows,
              skipDuplicates: true,
            })
          : { count: 0 };

        const hasSuccessfulCapability = [
          observation.capabilities.holdings,
          observation.capabilities.trades,
        ].some((status) => status === 'supported' || status === 'partial');
        const cursorAdvanced = ['supported', 'partial'].includes(
          observation.capabilities.trades,
        );
        const existingSyncState =
          await transaction.providerSyncState.findUnique({
            where: {
              provider_resourceKey: {
                provider: observation.provider,
                resourceKey: providerResourceKey,
              },
            },
            select: { lastSuccessfulSyncAt: true },
          });
        const observationIsOutOfOrder = Boolean(
          existingSyncState?.lastSuccessfulSyncAt &&
            existingSyncState.lastSuccessfulSyncAt > observedAt,
        );
        await transaction.providerSyncState.upsert({
          where: {
            provider_resourceKey: {
              provider: observation.provider,
              resourceKey: providerResourceKey,
            },
          },
          update: {
            ...(!observationIsOutOfOrder && cursorAdvanced
              ? { cursor: observation.cursor ?? null }
              : {}),
            ...(!observationIsOutOfOrder && hasSuccessfulCapability
              ? { lastSuccessfulSyncAt: observedAt }
              : {}),
            lastAttemptAt: observedAt,
            ...(!observationIsOutOfOrder
              ? {
                  holdingsStatus: observation.capabilities.holdings,
                  tradesStatus: observation.capabilities.trades,
                  lastErrorCode: observation.errorCode,
                }
              : {}),
          },
          create: {
            provider: observation.provider,
            resourceKey: providerResourceKey,
            cursor: cursorAdvanced ? (observation.cursor ?? null) : null,
            lastSuccessfulSyncAt: hasSuccessfulCapability ? observedAt : null,
            lastAttemptAt: observedAt,
            holdingsStatus: observation.capabilities.holdings,
            tradesStatus: observation.capabilities.trades,
            lastErrorCode: observation.errorCode,
          },
        });

        const combosEvaluated = observationIsOutOfOrder
          ? 0
          : await evaluateCombosForObservation(transaction, {
              network: observation.network,
              normalizedWalletAddress,
              observedAt,
              cycleId: observation.cycleId,
              trades: observation.trades.map((trade) => ({
                network: observation.network,
                tokenAddress: normalizeWatchlistAddress(
                  observation.network,
                  trade.tokenAddress,
                ),
                externalId: trade.externalId,
                side: trade.side,
                tradedAt: new Date(trade.tradedAt),
              })),
            });

        return {
          walletId: wallet.id,
          tradesWritten: insertedTrades.count,
          holderAlertsWritten,
          holdingsWritten: insertedSnapshots.count,
          combosEvaluated,
        };
      });

      return { data: result };
    },
  );

  app.get('/api/v1/watchlist/monitoring', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;
    const [wallets, coins] = await Promise.all([
      prisma.watchlistWallet.findMany({
        where: { workspaceId: user.workspace.id },
        select: { network: true, normalizedAddress: true },
      }),
      prisma.watchedCoin.findMany({
        where: { workspaceId: user.workspace.id },
        select: { network: true, normalizedAddress: true },
      }),
    ]);

    const providers = [
      {
        network: 'solana' as const,
        name: 'helius',
        // Public RPC is sufficient for balance observations; Helius only adds
        // parsed transaction history.
        configured: true,
      },
      {
        network: 'robinhood' as const,
        name: 'bitquery',
        // Public RPC is sufficient for selected-token balances; Bitquery adds
        // transaction history.
        configured: true,
      },
    ];
    const data = await Promise.all(
      providers.map(async ({ network, name, configured }) => {
        const relevantWallets = wallets.filter(
          (wallet) => wallet.network === network,
        );
        const relevantCoins = coins.filter((coin) => coin.network === network);
        const resourceKeys = relevantWallets.map(
          (wallet) => `${network}:${wallet.normalizedAddress}`,
        );
        const [latestRun, syncStates] = await Promise.all([
          prisma.providerSyncRun.findFirst({
            where: { provider: name },
            orderBy: { startedAt: 'desc' },
            select: {
              status: true,
              errorCode: true,
              startedAt: true,
              finishedAt: true,
            },
          }),
          resourceKeys.length
            ? prisma.providerSyncState.findMany({
                where: { provider: name, resourceKey: { in: resourceKeys } },
                select: {
                  resourceKey: true,
                  lastSuccessfulSyncAt: true,
                  holdingsStatus: true,
                  tradesStatus: true,
                },
              })
            : Promise.resolve([]),
        ]);
        const monitoring = resolveNetworkMonitoringState({
          configured,
          walletCount: relevantWallets.length,
          coinCount: relevantCoins.length,
          latestRunStatus: latestRun?.status,
          syncStates,
        });

        return {
          network,
          provider: name,
          ...monitoring,
          walletCount: relevantWallets.length,
          coinCount: relevantCoins.length,
          lastRun: latestRun,
        };
      }),
    );
    return { data };
  });
}
