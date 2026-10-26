import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { z } from 'zod';
import type { FastifyBaseLogger } from 'fastify';
import { workerState } from '../state.js';
import { getWatchlist, internalFetch } from '../api-client.js';
import { buildFomoSubscribeFrame } from '../fomo-stream.js';

const alertSchema = z
  .object({
    type: z.string().optional(),
    alertType: z.string().optional(),
    eventId: z.string().optional(),
    tokenAddress: z.string().min(1),
    chainId: z.number().optional(),
    trader: z.unknown().optional(),
  })
  .passthrough();

export async function streamAlerts(log: FastifyBaseLogger) {
  const key = process.env.FOMO_API_KEY;
  const configuredUrl =
    process.env.FOMO_WS_URL ?? 'wss://api.fomoapi.io/ws/alerts';
  if (
    !key ||
    !process.env.WORKER_INGEST_TOKEN ||
    !process.env.API_ACCESS_TOKEN
  ) {
    workerState.streamStatus = 'waiting-for-credentials';
    return;
  }
  let backoffMs = 2_000;
  while (!workerState.stopped) {
    const entries = await getWatchlist().catch((error: unknown) => {
      log.error(
        { errorType: error instanceof Error ? error.name : 'Error' },
        'Unable to load stream watchlist',
      );
      return [];
    });
    const traderHandle =
      process.env.FOMO_STREAM_HANDLE?.trim() ||
      entries.find((entry) => entry.kind === 'fomo')?.subject;
    if (!traderHandle) {
      workerState.streamStatus = 'waiting-for-watchlist';
      await delay(30_000);
      continue;
    }
    const url = new URL(configuredUrl);
    url.searchParams.set('key', key);
    workerState.streamStatus = 'connecting';
    const socket = new WebSocket(url.toString());
    workerState.currentSocket = socket;
    let permanentProviderError = false;
    await new Promise<void>((resolve) => {
      let connectedAt = 0;
      const heartbeat = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.ping();
      }, 30_000);
      socket.once('open', () => {
        connectedAt = Date.now();
        workerState.streamStatus = 'connected';
        socket.send(buildFomoSubscribeFrame(traderHandle));
        log.info({ trader: traderHandle }, 'FOMO alert stream connected');
      });
      socket.on('message', (data) => {
        let message: unknown;
        try {
          message = JSON.parse(data.toString());
        } catch {
          return;
        }
        const parsed = alertSchema.safeParse(message);
        if (!parsed.success) return;
        const chain =
          parsed.data.chainId === 1399811149
            ? 'solana'
            : parsed.data.chainId !== undefined
              ? 'evm'
              : undefined;
        const alertType = parsed.data.alertType ?? parsed.data.type;
        void internalFetch('/internal/v1/alerts', {
          method: 'POST',
          body: JSON.stringify({
            ...parsed.data,
            id: parsed.data.eventId,
            type: alertType,
            side:
              alertType === 'swap_buy'
                ? 'buy'
                : alertType === 'swap_sell'
                  ? 'sell'
                  : undefined,
            chain,
          }),
        }).catch((error: unknown) =>
          log.error(
            { errorType: error instanceof Error ? error.name : 'Error' },
            'Could not persist provider alert',
          ),
        );
      });
      socket.once('error', (error) => {
        workerState.streamStatus = 'degraded';
        log.error({ errorType: error.name }, 'Provider WebSocket error');
      });
      socket.once('close', (code) => {
        clearInterval(heartbeat);
        if (connectedAt && Date.now() - connectedAt >= 60_000)
          backoffMs = 2_000;
        if ([4001, 4002, 4003, 1008].includes(code)) {
          permanentProviderError = true;
          workerState.streamStatus = 'provider-rejected';
          log.error(
            { closeCode: code },
            'Provider rejected the WebSocket subscription',
          );
        } else {
          workerState.streamStatus = 'reconnecting';
        }
        resolve();
      });
    });
    workerState.currentSocket = undefined;
    if (workerState.stopped || permanentProviderError) return;
    await delay(backoffMs);
    backoffMs = Math.min(backoffMs * 2, 300_000);
  }
}
