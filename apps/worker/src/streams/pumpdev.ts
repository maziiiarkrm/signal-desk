import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import { getChainMonitoringResources, internalFetch } from '../api-client.js';
import { workerState } from '../state.js';
import { PumpDevStreamProvider } from '../pumpdev.js';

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

  const streamPromise = pumpDevProvider.connect({
    onConnect: () => {
      workerState.pumpdevStreamStatus = 'connected';
      log.info('PumpDev WebSocket connected');
    },
    onDisconnect: () => {
      if (!workerState.stopped) workerState.pumpdevStreamStatus = 'reconnecting';
    },
    onUpstreamStatus: (connected) => {
      workerState.pumpdevStreamStatus = connected ? 'connected' : 'degraded';
      if (!connected) log.warn('PumpDev upstream feed is disconnected');
    },
    onReconnect: (attempt) => {
      if (attempt > 1) log.warn({ attempt }, 'PumpDev WebSocket reconnecting');
    },
    onError: (error) => {
      workerState.pumpdevStreamStatus = 'degraded';
      log.warn({ errorType: error.name }, 'PumpDev WebSocket reported an error');
    },
    onEvent: (event) => {
      void internalFetch('/internal/v1/alerts', {
        method: 'POST',
        body: JSON.stringify({
          id: event.eventId,
          platform: 'pumpfun',
          type: `pumpdev_${event.type}`,
          tokenAddress: event.mint,
          trader: event.walletAddress ? { wallet: event.walletAddress } : undefined,
          side: event.side ?? undefined,
          chain: 'solana',
          ts: event.timestamp ?? undefined,
        }),
      }).catch((error: unknown) =>
        log.error(
          { errorType: error instanceof Error ? error.name : 'Error' },
          'Could not persist PumpDev event',
        ),
      );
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
