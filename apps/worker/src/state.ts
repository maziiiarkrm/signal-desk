import type WebSocket from 'ws';

export const workerState = {
  stopped: false,
  traderOverlapStatus: process.env.CHAIN_MONITORING_ENABLED === 'true' ? 'starting' : 'disabled',
  currentSocket: undefined as WebSocket | undefined,
  streamStatus:
    process.env.FOMO_STREAM_ENABLED === 'true' ? 'starting' : 'disabled',
  pumpfunStreamStatus:
    process.env.PUMPFUN_STREAM_ENABLED === 'true' ? 'starting' : 'disabled',
  pumpdevStreamStatus:
    process.env.PUMPDEV_STREAM_ENABLED === 'true' ? 'starting' : 'disabled',
  pumpdevSubscriptions: { limit: 5, wallets: 0, tokens: 0, omitted: 0 },
  pumpportalStreamStatus:
    process.env.PUMPPORTAL_STREAM_ENABLED === 'true' ? 'starting' : 'disabled',
  syncStatus:
    process.env.WORKER_SYNC_ENABLED === 'true' ? 'starting' : 'disabled',
  chainMonitoringStatus:
    process.env.CHAIN_MONITORING_ENABLED === 'true' ? 'starting' : 'disabled',
  alertDeliveryStatus:
    process.env.ALERT_DELIVERY_ENABLED === 'true' ? 'starting' : 'disabled',
  solanaMonitoringStatus:
    process.env.CHAIN_MONITORING_ENABLED === 'true' ? 'starting' : 'disabled',
  robinhoodMonitoringStatus:
    process.env.CHAIN_MONITORING_ENABLED === 'true' ? 'starting' : 'disabled',
};
