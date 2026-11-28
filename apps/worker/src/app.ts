import Fastify from 'fastify';

export function createWorkerApp(
  getStatus: () => {
    stream: string;
    sync: string;
    pumpfun?: string;
    pumpdev?: string;
    pumpdevSubscriptions?: { limit: number; wallets: number; tokens: number; omitted: number };
    pumpportal?: string;
    chainMonitoring?: string;
    traderOverlap?: string;
    solana?: string;
    robinhood?: string;
    alertDelivery?: string;
  } = () => ({
    stream: 'idle',
    sync: 'idle',
    alertDelivery: 'idle',
  }),
) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' } });
  app.get('/health', async () => ({
    status: 'ok',
    service: 'worker',
    ...getStatus(),
    timestamp: new Date().toISOString(),
  }));
  return app;
}
