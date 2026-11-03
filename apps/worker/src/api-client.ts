import { z } from 'zod';

const chainMonitoringResourcesSchema = z.object({
  data: z.object({
    wallets: z.array(
      z.object({
        workspaceId: z.string().uuid(),
        network: z.enum(['solana', 'robinhood']),
        address: z.string(),
        normalizedAddress: z.string(),
      }),
    ),
    coins: z.array(
      z.object({
        workspaceId: z.string().uuid(),
        network: z.enum(['solana', 'robinhood']),
        address: z.string(),
        normalizedAddress: z.string(),
        metadataSymbol: z.string().nullable().optional(),
      }),
    ),
    syncStates: z.array(
      z.object({
        provider: z.string(),
        resourceKey: z.string(),
        cursor: z.string().nullable(),
        lastSuccessfulSyncAt: z.string().nullable(),
      }),
    ),
  }),
});

const apiBaseUrl = new URL(
  process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000',
);
if (apiBaseUrl.hostname === 'localhost') apiBaseUrl.hostname = '127.0.0.1';
const apiBase = apiBaseUrl.toString().replace(/\/$/, '');

const watchedEntrySchema = z.object({
  subject: z.string(),
  kind: z.enum(['x', 'fomo', 'wallet']),
});
const watchlistResponseSchema = z.object({ data: z.array(watchedEntrySchema) });

export async function callApi(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type'))
    headers.set('content-type', 'application/json');
  if (process.env.API_ACCESS_TOKEN)
    headers.set('authorization', `Bearer ${process.env.API_ACCESS_TOKEN}`);
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new Error(`Internal API returned HTTP ${response.status}`);
  return response;
}

export async function internalFetch(path: string, init: RequestInit = {}) {
  const workerToken = process.env.WORKER_INGEST_TOKEN;
  if (!workerToken) throw new Error('WORKER_INGEST_TOKEN is not configured');
  return callApi(path, {
    ...init,
    headers: { ...init.headers, 'x-worker-token': workerToken },
  });
}

export async function getWatchlist() {
  const response = await internalFetch('/internal/v1/watchlist');
  return watchlistResponseSchema.parse(await response.json()).data;
}

export async function getChainMonitoringResources() {
  const response = await internalFetch(
    '/internal/v1/watchlist/chain-monitoring',
  );
  return chainMonitoringResourcesSchema.parse(await response.json()).data;
}

export async function persistChainObservation(observation: unknown) {
  const response = await internalFetch(
    '/internal/v1/chain-monitoring/observations',
    {
      method: 'POST',
      body: JSON.stringify(observation),
      signal: AbortSignal.timeout(30_000),
    },
  );
  return response.json();
}
