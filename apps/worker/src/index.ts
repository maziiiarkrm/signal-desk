import { config } from 'dotenv';
config({ path: '../../.env' });
config();
import { createWorkerApp } from './app.js';
import { workerState } from './state.js';
import { startSyncLoop } from './sync.js';
import { startChainMonitoringLoop } from './chain-monitoring/sync.js';
import { startTraderOverlapLoop } from './trader-overlap-monitoring/sync.js';
import { startAlertDeliveryLoop } from './alert-delivery/worker.js';
import { streamAlerts } from './streams/fomo-alerts.js';
import { streamPumpfunTrades } from './streams/pumpfun.js';
import { disconnectPumpDev, streamPumpDev } from './streams/pumpdev.js';
import {
  streamPumpPortal,
  disconnectPumpPortal,
} from './streams/pumpportal.js';

const app = createWorkerApp(() => ({
  stream: workerState.streamStatus,
  pumpfun: workerState.pumpfunStreamStatus,
  pumpdev: workerState.pumpdevStreamStatus,
  pumpdevSubscriptions: workerState.pumpdevSubscriptions,
  pumpportal: workerState.pumpportalStreamStatus,
  sync: workerState.syncStatus,
  chainMonitoring: workerState.chainMonitoringStatus,
  traderOverlap: workerState.traderOverlapStatus,
  solana: workerState.solanaMonitoringStatus,
  robinhood: workerState.robinhoodMonitoringStatus,
  alertDelivery: workerState.alertDeliveryStatus,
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
      pumpdevApiKey: Boolean(process.env.PUMPDEV_API_KEY),
      pumpportal: Boolean(process.env.PUMPPORTAL_API_KEY),
      helius: Boolean(process.env.HELIUS_API_KEY),
      robinhoodRpc: Boolean(process.env.ROBINHOOD_RPC_URL),
      emailDelivery: Boolean(process.env.EMAIL_DELIVERY_ENDPOINT),
      telegramBot: Boolean(process.env.TELEGRAM_BOT_TOKEN),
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
if (process.env.CHAIN_MONITORING_ENABLED === 'true')
  void startChainMonitoringLoop(app.log);
if (process.env.CHAIN_MONITORING_ENABLED === 'true')
  void startTraderOverlapLoop(app.log);
if (process.env.ALERT_DELIVERY_ENABLED === 'true')
  void startAlertDeliveryLoop(app.log);
if (process.env.FOMO_STREAM_ENABLED === 'true') void streamAlerts(app.log);
if (process.env.PUMPFUN_STREAM_ENABLED === 'true')
  void streamPumpfunTrades(app.log);
if (process.env.PUMPDEV_STREAM_ENABLED === 'true')
  void streamPumpDev(app.log);
if (process.env.PUMPPORTAL_STREAM_ENABLED === 'true')
  void streamPumpPortal(app.log);

async function shutdown() {
  workerState.stopped = true;
  workerState.currentSocket?.close(1000, 'Worker shutting down');
  disconnectPumpDev();
  disconnectPumpPortal();
  await app.close();
  process.exit(0);
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
