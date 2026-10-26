import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import { workerState } from '../state.js';
import { getWatchlist, internalFetch } from '../api-client.js';
import {
  PumpPortalStreamProvider,
  isPumpPortalConfigured,
} from '../pumpportal.js';

const pumpportalInstance = new PumpPortalStreamProvider();

export function disconnectPumpPortal() {
  pumpportalInstance.disconnect();
}

export async function streamPumpPortal(log: FastifyBaseLogger) {
  if (
    !isPumpPortalConfigured() ||
    !process.env.WORKER_INGEST_TOKEN ||
    !process.env.API_ACCESS_TOKEN
  ) {
    workerState.pumpportalStreamStatus = 'waiting-for-credentials';
    return;
  }
  workerState.pumpportalStreamStatus = 'connecting';
  const entries = await getWatchlist().catch(() => []);
  const subscriptions = [
    { type: 'newToken' as const },
    { type: 'migration' as const },
    ...entries
      .filter((entry) => entry.kind === 'wallet')
      .slice(0, 50)
      .map((entry) => ({
        type: 'accountTrade' as const,
        accountAddress: entry.subject,
      })),
  ];
  const streamPromise = pumpportalInstance.connect(
    {
      onConnect: () => {
        workerState.pumpportalStreamStatus = 'connected';
        log.info('PumpPortal stream connected');
      },
      onDisconnect: () => {
        if (!workerState.stopped) workerState.pumpportalStreamStatus = 'reconnecting';
      },
      onReconnect: (attempt) => {
        log.warn({ attempt }, 'PumpPortal stream reconnecting');
      },
      onError: (error) => {
        workerState.pumpportalStreamStatus = 'degraded';
        log.error({ errorType: error.name }, 'PumpPortal stream error');
      },
      onEvent: (event) => {
        void internalFetch('/internal/v1/alerts', {
          method: 'POST',
          body: JSON.stringify({
            id: event.transactionId,
            platform: 'pumpfun',
            type: `pumpportal_${event.type}`,
            tokenAddress: event.tokenAddress,
            trader: event.walletAddress
              ? { wallet: event.walletAddress }
              : undefined,
            side: event.side ?? undefined,
            chain: 'solana',
            usdValue: undefined,
          }),
        }).catch((error: unknown) =>
          log.error(
            { errorType: error instanceof Error ? error.name : 'Error' },
            'Could not persist PumpPortal event',
          ),
        );
      },
    },
    subscriptions,
  );
  let ended = false;
  void streamPromise.then(
    () => {
      ended = true;
    },
    () => {
      ended = true;
    },
  );
  while (!workerState.stopped && !ended) {
    await delay(60_000);
    if (workerState.stopped || ended) break;
    const currentEntries = await getWatchlist().catch(() => []);
    for (const entry of currentEntries
      .filter((item) => item.kind === 'wallet')
      .slice(0, 50)) {
      pumpportalInstance.subscribe({
        type: 'accountTrade',
        accountAddress: entry.subject,
      });
    }
  }
  await streamPromise;
}
