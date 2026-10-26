import { config } from 'dotenv';
config({ path: '../../.env' });
config();
import { createWorkerApp } from './app.js';
import { workerState } from './state.js';
import { startSyncLoop } from './sync.js';
import { streamAlerts } from './streams/fomo-alerts.js';
import { streamPumpfunTrades } from './streams/pumpfun.js';
import { streamPumpPortal, disconnectPumpPortal } from './streams/pumpportal.js';

const app = createWorkerApp(() => ({
  stream: workerState.streamStatus,
  pumpfun: workerState.pumpfunStreamStatus,
  pumpportal: workerState.pumpportalStreamStatus,
  sync: workerState.syncStatus,
}));

const port = Number(process.env.WORKER_PORT ?? 4001);
const host = process.env.WORKER_HOST ?? '0.0.0.0';
try {
  await app.listen({ port, host });
  app.log.info('Worker health server started');
  app.log.info(
    {
      fomo: Boolean(process.env.FOMO_API_KEY),
      bitquery: Boolean(process.env.BITQUERY_API_TOKEN),
      pumpportal: Boolean(process.env.PUMPPORTAL_API_KEY),
    },
    'Provider credential status',
  );
} catch (error) {
  app.log.error(
    { errorType: error instanceof Error ? error.name : 'Error' },
    'Worker health server failed',
  );
  process.exit(1);
}

if (process.env.WORKER_SYNC_ENABLED === 'true') void startSyncLoop(app.log);
if (process.env.FOMO_STREAM_ENABLED === 'true') void streamAlerts(app.log);
if (process.env.PUMPFUN_STREAM_ENABLED === 'true') void streamPumpfunTrades(app.log);
if (process.env.PUMPPORTAL_STREAM_ENABLED === 'true') void streamPumpPortal(app.log);

async function shutdown() {
  workerState.stopped = true;
  workerState.currentSocket?.close(1000, 'Worker shutting down');
  disconnectPumpPortal();
  await app.close();
  process.exit(0);
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
