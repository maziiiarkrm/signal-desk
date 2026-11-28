import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import type { WalletActivityBatch, WalletScanInput } from '@cti/shared';
import { internalFetch } from '../api-client.js';
import { workerState } from '../state.js';
import { resolveChainMonitoringInterval } from '../chain-monitoring/sync.js';
import { scanSolanaWallet } from './solana.js';
import { scanRobinhoodWallet } from './robinhood.js';

const resourcesSchema = z.object({ data: z.array(z.object({
  network: z.enum(['solana', 'robinhood']), walletAddress: z.string(), revision: z.number().int().nonnegative(),
  cursor: z.record(z.unknown()), knownTokens: z.array(z.string()),
})) });
interface Dependencies {
  resources(): Promise<WalletScanInput[]>;
  scan(input: WalletScanInput): Promise<WalletActivityBatch>;
  save(batch: WalletActivityBatch): Promise<void>;
  wait(): Promise<void>; stopped(): boolean;
}
const defaults: Dependencies = {
  async resources() { return resourcesSchema.parse(await (await internalFetch('/internal/v1/trader-overlap/resources')).json()).data; },
  scan: input => input.network === 'solana' ? scanSolanaWallet(input) : scanRobinhoodWallet(input),
  async save(batch) { await internalFetch('/internal/v1/trader-overlap/observations', { method: 'POST', body: JSON.stringify(batch), signal: AbortSignal.timeout(60_000) }); },
  wait: () => delay(500), stopped: () => workerState.stopped,
};
export async function runTraderOverlapCycle(dependencies: Dependencies = defaults): Promise<{ scanned: number; failed: number }> {
  const resources = await dependencies.resources();
  let scanned = 0, failed = 0;
  for (const input of resources) {
    if (dependencies.stopped()) break;
    try { await dependencies.save(await dependencies.scan(input)); scanned++; }
    catch { failed++; }
    await dependencies.wait();
  }
  return { scanned, failed };
}
export async function startTraderOverlapLoop(log: FastifyBaseLogger) {
  if (!process.env.API_ACCESS_TOKEN || !process.env.WORKER_INGEST_TOKEN) {
    workerState.traderOverlapStatus = 'waiting-for-internal-credentials'; return;
  }
  while (!workerState.stopped) {
    workerState.traderOverlapStatus = 'scanning';
    try {
      const result = await runTraderOverlapCycle();
      await internalFetch('/internal/v1/trader-overlap/evaluate', { method: 'POST', signal: AbortSignal.timeout(60_000) });
      workerState.traderOverlapStatus = result.failed ? 'degraded' : result.scanned ? 'idle' : 'waiting-for-alerts';
      if (result.failed) log.warn({ failedWallets: result.failed }, 'Trader overlap scans incomplete; prior match state preserved');
    } catch { workerState.traderOverlapStatus = 'degraded'; log.warn('Trader overlap monitoring could not load resources'); }
    if (!workerState.stopped) await delay(resolveChainMonitoringInterval());
  }
}
