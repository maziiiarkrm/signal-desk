import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type { FastifyBaseLogger } from 'fastify';
import { workerState } from './state.js';
import { getWatchlist, internalFetch, callApi } from './api-client.js';

export async function synchronizeWatchlist(log: FastifyBaseLogger) {
  if (!process.env.WORKER_INGEST_TOKEN)
    throw new Error('WORKER_INGEST_TOKEN is not configured');
  const entries = await getWatchlist();
  const fomoKey = process.env.FOMO_API_KEY;
  if (!fomoKey) {
    workerState.syncStatus = 'waiting-for-provider-key';
    return;
  }
  const runResponse = await internalFetch('/internal/v1/sync-runs', {
    method: 'POST',
    body: JSON.stringify({ provider: 'fomo', status: 'running' }),
  });
  const runPayload: unknown = await runResponse.json();
  const run = z
    .object({ data: z.object({ id: z.string().uuid() }) })
    .parse(runPayload).data;
  let recordsRead = 0;
  let recordsWritten = 0;
  workerState.syncStatus = 'syncing';
  try {
    for (const entry of entries.slice(0, 20)) {
      if (workerState.stopped) break;
      recordsRead += 1;
      if (entry.kind === 'wallet') {
        const response = await callApi(
          `/api/v1/wallets/${encodeURIComponent(entry.subject)}`,
          { signal: AbortSignal.timeout(15_000) },
        );
        const payload: unknown = await response.json();
        const handle = z
          .object({
            data: z
              .object({ user: z.object({ handle: z.string() }).optional() })
              .nullable(),
          })
          .safeParse(payload).success
          ? (payload as { data: { user?: { handle: string } } | null }).data
              ?.user?.handle
          : undefined;
        if (handle) {
          const syncResponse = await internalFetch(
            '/internal/v1/sync/fomo-profile',
            {
              method: 'POST',
              body: JSON.stringify({ handle }),
              signal: AbortSignal.timeout(300_000),
            },
          );
          const syncPayload: unknown = await syncResponse.json();
          const syncResult = z
            .object({
              data: z.object({
                recordsRead: z.number(),
                recordsWritten: z.number(),
              }),
            })
            .parse(syncPayload).data;
          recordsRead += syncResult.recordsRead;
          recordsWritten += syncResult.recordsWritten;
        }
      } else if (entry.kind === 'fomo') {
        const response = await internalFetch('/internal/v1/sync/fomo-profile', {
          method: 'POST',
          body: JSON.stringify({ handle: entry.subject }),
          signal: AbortSignal.timeout(300_000),
        });
        const payload: unknown = await response.json();
        const syncResult = z
          .object({
            data: z.object({
              recordsRead: z.number(),
              recordsWritten: z.number(),
            }),
          })
          .parse(payload).data;
        recordsRead += syncResult.recordsRead;
        recordsWritten += syncResult.recordsWritten;
      } else {
        const search = await callApi('/api/v1/traders/search', {
          method: 'POST',
          body: JSON.stringify({ query: entry.subject, platform: 'x' }),
          signal: AbortSignal.timeout(20_000),
        });
        const payload: unknown = await search.json();
        const results = z
          .object({
            data: z.array(z.object({ handle: z.string() }).passthrough()),
          })
          .safeParse(payload);
        if (results.success) {
          recordsWritten += results.data.data.length;
          for (const trader of results.data.data.slice(0, 3)) {
            const response = await internalFetch(
              '/internal/v1/sync/fomo-profile',
              {
                method: 'POST',
                body: JSON.stringify({ handle: trader.handle }),
                signal: AbortSignal.timeout(300_000),
              },
            );
            const syncPayload: unknown = await response.json();
            const syncResult = z
              .object({
                data: z.object({
                  recordsRead: z.number(),
                  recordsWritten: z.number(),
                }),
              })
              .parse(syncPayload).data;
            recordsRead += syncResult.recordsRead;
            recordsWritten += syncResult.recordsWritten;
          }
        }
      }
      await delay(250);
    }
    await internalFetch('/internal/v1/sync-runs', {
      method: 'POST',
      body: JSON.stringify({
        id: run.id,
        provider: 'fomo',
        status: 'completed',
        recordsRead,
        recordsWritten,
      }),
    });
    workerState.syncStatus = 'idle';
  } catch (error) {
    await internalFetch('/internal/v1/sync-runs', {
      method: 'POST',
      body: JSON.stringify({
        id: run.id,
        provider: 'fomo',
        status: 'failed',
        recordsRead,
        recordsWritten,
        errorCode: 'SYNC_FAILED',
      }),
    }).catch(() => undefined);
    throw error;
  }
}

export async function startSyncLoop(log: FastifyBaseLogger) {
  if (process.env.WORKER_SYNC_ENABLED !== 'true') return;
  if (!process.env.API_ACCESS_TOKEN || !process.env.WORKER_INGEST_TOKEN) {
    workerState.syncStatus = 'waiting-for-internal-credentials';
    return;
  }
  const interval = Math.max(
    60_000,
    Number(process.env.SYNC_INTERVAL_MS ?? 900_000),
  );
  while (!workerState.stopped) {
    try {
      await synchronizeWatchlist(log);
      if (workerState.syncStatus !== 'waiting-for-provider-key')
        workerState.syncStatus = 'idle';
    } catch (error) {
      workerState.syncStatus = 'degraded';
      log.error(
        { errorType: error instanceof Error ? error.name : 'Error' },
        'Watchlist synchronization failed',
      );
    }
    await delay(interval);
  }
}
