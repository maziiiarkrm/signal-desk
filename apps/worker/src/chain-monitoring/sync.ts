import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type { FastifyBaseLogger } from 'fastify';
import { workerState } from '../state.js';
import {
  getChainMonitoringResources,
  internalFetch,
  persistChainObservation,
} from '../api-client.js';
import { ChainMonitoringProviders, type TrackedCoin } from './providers.js';

type Network = 'solana' | 'robinhood';
type Provider = 'helius' | 'bitquery';
type Resources = Awaited<ReturnType<typeof getChainMonitoringResources>>;
type CoinResource = Resources['coins'][number];

export interface MonitoringPair {
  network: Network;
  walletAddress: string;
  normalizedWalletAddress: string;
  coins: TrackedCoin[];
  cursor: string | null;
}

export interface ChainMonitoringDependencies {
  getResources: () => Promise<Resources>;
  saveObservation: (observation: unknown) => Promise<unknown>;
  startRun: (provider: Provider) => Promise<string>;
  finishRun: (
    id: string,
    provider: Provider,
    status: 'completed' | 'failed' | 'degraded',
    recordsRead: number,
    recordsWritten: number,
    errorCode?: string,
  ) => Promise<void>;
  observeSolana: ChainMonitoringProviders['observeSolanaWallet'];
  observeRobinhood: ChainMonitoringProviders['observeRobinhoodWallet'];
  wait: (milliseconds: number) => Promise<void>;
}

function providerFor(network: Network): Provider {
  return network === 'solana' ? 'helius' : 'bitquery';
}

export function groupMonitoringResources(
  resources: Resources,
): MonitoringPair[] {
  const coinsByOwnerAndNetwork = new Map<string, CoinResource[]>();
  for (const coin of resources.coins) {
    const key = `${coin.userId}:${coin.network}`;
    const existing = coinsByOwnerAndNetwork.get(key) ?? [];
    existing.push(coin);
    coinsByOwnerAndNetwork.set(key, existing);
  }

  const syncStates = new Map(
    resources.syncStates.map((state) => [
      `${state.provider}:${state.resourceKey}`,
      state.cursor,
    ]),
  );
  const byWallet = new Map<string, MonitoringPair>();
  for (const wallet of resources.wallets) {
    const key = `${wallet.userId}:${wallet.network}`;
    const ownerCoins = coinsByOwnerAndNetwork.get(key) ?? [];
    if (!ownerCoins.length) continue;
    const walletKey = `${wallet.network}:${wallet.normalizedAddress}`;
    const existing = byWallet.get(walletKey);
    if (existing) {
      for (const coin of ownerCoins) {
        if (
          !existing.coins.some(
            (item) => item.address === coin.normalizedAddress,
          )
        )
          existing.coins.push({
            address: coin.normalizedAddress,
            symbol: coin.metadataSymbol,
          });
      }
      continue;
    }
    const provider = providerFor(wallet.network);
    byWallet.set(walletKey, {
      network: wallet.network,
      walletAddress: wallet.address,
      normalizedWalletAddress: wallet.normalizedAddress,
      coins: ownerCoins.map((coin) => ({
        address: coin.normalizedAddress,
        symbol: coin.metadataSymbol,
      })),
      cursor: syncStates.get(`${provider}:${walletKey}`) ?? null,
    });
  }
  return [...byWallet.values()];
}

function isProviderConfigured(network: Network) {
  if (network === 'solana') return Boolean(process.env.HELIUS_API_KEY);
  return (
    Boolean(process.env.BITQUERY_API_TOKEN) &&
    (process.env.NODE_ENV !== 'production' ||
      Boolean(process.env.ROBINHOOD_RPC_URL))
  );
}

async function startProviderRun(provider: Provider) {
  const response = await internalFetch('/internal/v1/sync-runs', {
    method: 'POST',
    body: JSON.stringify({ provider, status: 'running' }),
  });
  const payload: unknown = await response.json();
  return z.object({ data: z.object({ id: z.string().uuid() }) }).parse(payload)
    .data.id;
}

async function finishProviderRun(
  id: string,
  provider: Provider,
  status: 'completed' | 'failed' | 'degraded',
  recordsRead: number,
  recordsWritten: number,
  errorCode?: string,
) {
  await internalFetch('/internal/v1/sync-runs', {
    method: 'POST',
    body: JSON.stringify({
      id,
      provider,
      status,
      recordsRead,
      recordsWritten,
      errorCode: errorCode ?? null,
    }),
  });
}

const providerClient = new ChainMonitoringProviders();

const defaultDependencies: ChainMonitoringDependencies = {
  getResources: getChainMonitoringResources,
  saveObservation: persistChainObservation,
  startRun: startProviderRun,
  finishRun: finishProviderRun,
  observeSolana: providerClient.observeSolanaWallet.bind(providerClient),
  observeRobinhood: providerClient.observeRobinhoodWallet.bind(providerClient),
  wait: (milliseconds) => delay(milliseconds),
};

export function resolveChainMonitoringInterval(
  value = process.env.CHAIN_MONITORING_INTERVAL_MS,
) {
  const requested = Number(value ?? 300_000);
  return Number.isFinite(requested) ? Math.max(60_000, requested) : 300_000;
}

export async function runChainMonitoringCycle(
  log: FastifyBaseLogger,
  dependencies: ChainMonitoringDependencies = defaultDependencies,
) {
  const resources = await dependencies.getResources();
  const pairs = groupMonitoringResources(resources);
  const pairsByNetwork: Record<Network, MonitoringPair[]> = {
    solana: pairs.filter((pair) => pair.network === 'solana'),
    robinhood: pairs.filter((pair) => pair.network === 'robinhood'),
  };

  for (const network of ['solana', 'robinhood'] as const) {
    workerState[
      network === 'solana'
        ? 'solanaMonitoringStatus'
        : 'robinhoodMonitoringStatus'
    ] = !isProviderConfigured(network)
      ? 'waiting-for-credentials'
      : pairsByNetwork[network].length
        ? 'syncing'
        : 'waiting-for-watchlist';
  }

  if (!pairs.length) {
    workerState.chainMonitoringStatus =
      !isProviderConfigured('solana') && !isProviderConfigured('robinhood')
        ? 'waiting-for-credentials'
        : 'waiting-for-watchlist';
    return { pairs: 0, recordsRead: 0, recordsWritten: 0 };
  }

  const configuredPairCount = pairs.filter((pair) =>
    isProviderConfigured(pair.network),
  ).length;
  if (!configuredPairCount) {
    workerState.chainMonitoringStatus = 'waiting-for-credentials';
    return { pairs: pairs.length, recordsRead: 0, recordsWritten: 0 };
  }

  workerState.chainMonitoringStatus = 'syncing';
  let recordsRead = 0;
  let recordsWritten = 0;
  let hadFailure = configuredPairCount < pairs.length;
  let hadPartial = false;

  for (const network of ['solana', 'robinhood'] as const) {
    const networkPairs = pairsByNetwork[network];
    if (!networkPairs.length || !isProviderConfigured(network)) continue;
    const provider = providerFor(network);
    const runId = await dependencies.startRun(provider);
    let providerRead = 0;
    let providerWritten = 0;
    let providerFailed = false;
    let providerPartial = false;
    try {
      for (const pair of networkPairs) {
        if (workerState.stopped) break;
        try {
          const observation =
            network === 'solana'
              ? await dependencies.observeSolana(
                  pair.walletAddress,
                  pair.coins,
                  pair.cursor,
                )
              : await dependencies.observeRobinhood(
                  pair.walletAddress,
                  pair.coins,
                  pair.cursor,
                );
          const response = await dependencies.saveObservation(observation);
          const saved = z
            .object({
              data: z.object({
                tradesWritten: z.number().int().nonnegative(),
                holdingsWritten: z.number().int().nonnegative(),
              }),
            })
            .parse(response).data;
          providerRead +=
            observation.trades.length + observation.holdings.length;
          providerWritten += saved.tradesWritten + saved.holdingsWritten;
          const capabilityStatuses = [
            observation.capabilities.holdings,
            observation.capabilities.trades,
          ];
          if (capabilityStatuses.includes('provider_error'))
            providerFailed = true;
          else if (
            capabilityStatuses.includes('partial') ||
            capabilityStatuses.includes('unavailable')
          )
            providerPartial = true;
        } catch (error) {
          providerFailed = true;
          log.error(
            {
              network,
              errorType: error instanceof Error ? error.name : 'Error',
            },
            'Wallet monitoring observation failed',
          );
        }
        await dependencies.wait(network === 'solana' ? 500 : 2_000);
      }
      const runStatus = providerFailed
        ? providerWritten > 0
          ? 'degraded'
          : 'failed'
        : providerPartial
          ? 'degraded'
          : 'completed';
      await dependencies.finishRun(
        runId,
        provider,
        runStatus,
        providerRead,
        providerWritten,
        providerFailed
          ? 'OBSERVATION_FAILED'
          : providerPartial
            ? 'PARTIAL_COVERAGE'
            : undefined,
      );
      recordsRead += providerRead;
      recordsWritten += providerWritten;
      hadFailure ||= providerFailed;
      hadPartial ||= providerPartial;
      workerState[
        network === 'solana'
          ? 'solanaMonitoringStatus'
          : 'robinhoodMonitoringStatus'
      ] =
        runStatus === 'completed'
          ? 'live'
          : runStatus === 'degraded'
            ? 'degraded'
            : 'failed';
    } catch (error) {
      await dependencies
        .finishRun(
          runId,
          provider,
          'failed',
          providerRead,
          providerWritten,
          'SYNC_FAILED',
        )
        .catch(() => undefined);
      workerState[
        network === 'solana'
          ? 'solanaMonitoringStatus'
          : 'robinhoodMonitoringStatus'
      ] = 'degraded';
      hadFailure = true;
      log.error(
        { network, errorType: error instanceof Error ? error.name : 'Error' },
        'Network monitoring run failed',
      );
    }
  }

  workerState.chainMonitoringStatus = hadFailure
    ? 'degraded'
    : hadPartial
      ? 'degraded'
      : 'idle';
  return { pairs: pairs.length, recordsRead, recordsWritten };
}

export async function startChainMonitoringLoop(log: FastifyBaseLogger) {
  if (process.env.CHAIN_MONITORING_ENABLED !== 'true') return;
  if (!process.env.API_ACCESS_TOKEN || !process.env.WORKER_INGEST_TOKEN) {
    workerState.chainMonitoringStatus = 'waiting-for-internal-credentials';
    return;
  }
  const interval = resolveChainMonitoringInterval();
  while (!workerState.stopped) {
    try {
      await runChainMonitoringCycle(log);
    } catch (error) {
      workerState.chainMonitoringStatus = 'degraded';
      log.error(
        { errorType: error instanceof Error ? error.name : 'Error' },
        'Chain monitoring cycle failed',
      );
    }
    if (!workerState.stopped) await delay(interval);
  }
}
