import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import { getChainMonitoringResources, internalFetch } from '../api-client.js';
import { workerState } from '../state.js';
import { PumpDevStreamProvider, type PumpDevEvent } from '../pumpdev.js';

let activeProvider: PumpDevStreamProvider | undefined;

export function disconnectPumpDev() {
  activeProvider?.disconnect();
}

function watchedTargets(resources: Awaited<ReturnType<typeof getChainMonitoringResources>>) {
  return {
    accounts: [...new Set(
      resources.wallets
        .filter((wallet) => wallet.network === 'solana')
        .map((wallet) => wallet.address),
    )],
    mints: [...new Set(
      resources.coins
        .filter((coin) => coin.network === 'solana')
        .map((coin) => coin.address),
    )],
  };
}

export async function streamPumpDev(log: FastifyBaseLogger) {
  if (!process.env.WORKER_INGEST_TOKEN || !process.env.API_ACCESS_TOKEN) {
    workerState.pumpdevStreamStatus = 'waiting-for-credentials';
    return;
  }

  const pumpDevProvider = new PumpDevStreamProvider();
  activeProvider = pumpDevProvider;
  const initialResources = await getChainMonitoringResources().catch(() => ({
    wallets: [],
    coins: [],
    syncStates: [],
  }));
  const initialTargets = watchedTargets(initialResources);
  pumpDevProvider.setTargets(initialTargets.accounts, initialTargets.mints);
  workerState.pumpdevStreamStatus = 'connecting';

  const queue: PumpDevEvent[] = [];
  const pendingIds = new Set<string>();
  const recentIds = new Set<string>();
  let writes = 0;
  function drain() {
    while (queue.length && writes < 3 && !workerState.stopped) {
      const event = queue.shift()!;
      writes += 1;
      void internalFetch('/internal/v1/alerts', {
        method: 'POST',
        body: JSON.stringify({
          id: event.eventId, platform: 'pumpfun', type: `pumpdev_${event.type}`,
          tokenAddress: event.mint, trader: event.walletAddress ? { wallet: event.walletAddress } : undefined,
          side: event.side ?? undefined, chain: 'solana', ts: event.timestamp ?? undefined,
        }),
      }).then(() => {
        recentIds.add(event.eventId);
        if (recentIds.size > 1_000) recentIds.delete(recentIds.values().next().value!);
      }).catch((error: unknown) => {
        workerState.pumpdevStreamStatus = 'ingestion-error';
        log.error({ errorType: error instanceof Error ? error.name : 'Error' }, 'Could not persist PumpDev event');
      }).finally(() => { pendingIds.delete(event.eventId); writes -= 1; drain(); });
    }
  }

  const streamPromise = pumpDevProvider.connect({
    onConnect: () => {
      log.info('PumpDev WebSocket connected');
    },
    onDisconnect: () => {
      if (!workerState.stopped) workerState.pumpdevStreamStatus = 'reconnecting';
    },
    onUpstreamStatus: (connected) => {
      if (!connected) log.warn('PumpDev upstream feed is disconnected');
    },
    onStatus: (status) => { workerState.pumpdevStreamStatus = status; },
    onSubscriptions: (summary) => { workerState.pumpdevSubscriptions = summary; },
    onReconnect: (attempt) => {
      if (attempt > 1) log.warn({ attempt }, 'PumpDev WebSocket reconnecting');
    },
    onError: (error) => {
      workerState.pumpdevStreamStatus = 'degraded';
      log.warn({ errorType: error.name }, 'PumpDev WebSocket reported an error');
    },
    onEvent: (event) => {
      if (pendingIds.has(event.eventId) || recentIds.has(event.eventId) || workerState.stopped) return;
      if (queue.length >= 500) {
        if (workerState.pumpdevStreamStatus !== 'ingestion-overloaded') log.warn('PumpDev ingestion queue is full; some live events cannot be retained');
        workerState.pumpdevStreamStatus = 'ingestion-overloaded';
        return;
      }
      pendingIds.add(event.eventId);
      queue.push(event);
      drain();
    },
  });

  let ended = false;
  void streamPromise.then(
    () => { ended = true; },
    () => { ended = true; },
  );
  while (!workerState.stopped && !ended) {
    await delay(60_000);
    if (workerState.stopped || ended) break;
    const resources = await getChainMonitoringResources().catch(() => null);
    if (resources) {
      const targets = watchedTargets(resources);
      pumpDevProvider.setTargets(targets.accounts, targets.mints);
    }
  }
  await streamPromise;
  if (activeProvider === pumpDevProvider) activeProvider = undefined;
}
