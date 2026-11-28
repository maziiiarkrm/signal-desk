import Fastify, { type FastifyError } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import { ZodError } from 'zod';
import { PrismaClient } from '@prisma/client';
import { providerStatus, type ProviderStatusInfo } from '@cti/shared';
import { registerAuthRoutes } from './auth.js';
import { hasEmailProviderCredentials } from './delivery/email-config.js';
import { FomoProvider } from './providers/fomo.js';
import { isFomoConfigured } from './providers/fomo-client.js';
import { PumpFunProvider } from './providers/pumpfun.js';
import { ProviderError } from './providers/provider-error.js';
import { isPumpFomoConfigured } from './providers/pumpfomo-client.js';
import { ApiError } from './errors.js';
import { hasValidBearer } from './security.js';
import { registerTraderRoutes } from './routes/traders.js';
import { registerWalletRoutes } from './routes/wallets.js';
import { registerWatchlistRoutes } from './routes/watchlist.js';
import { registerWatchlistCatalogRoutes } from './routes/watchlist-catalog.js';
import { registerChainMonitoringRoutes } from './routes/chain-monitoring.js';
import { registerComboRoutes } from './routes/combos.js';
import { registerTraderOverlapRoutes } from './routes/trader-overlap.js';
import { registerTelegramRoutes } from './routes/telegram.js';
import { registerDeliveryRoutes } from './routes/delivery.js';
import { registerAlertRoutes } from './routes/alerts.js';
import { registerSyncRoutes } from './routes/sync.js';
import { registerDataRoutes } from './routes/data.js';
import { registerGraphRoutes } from './routes/graph.js';
import { registerAdminRoutes } from './admin.js';
import type { TokenMetadataResolver } from './providers/token-metadata.js';

const prisma = new PrismaClient();
const providerRequests = new Map<
  string,
  { startedAt: number; count: number }
>();
const RATE_WINDOW_MS = 60_000;
const MAX_TRACKED_CLIENTS = 50_000;

function traderLookupStatus(legacy: ProviderStatusInfo): ProviderStatusInfo {
  const configured = isPumpFomoConfigured();
  const capability = {
    state: configured ? 'supported' as const : 'plan-gated' as const,
    note: `Lookup and Watchlist use PumpFomo; requires PUMPFOMO_API_KEY with ${legacy.name === 'fomo' ? 'read:fomo' : 'read:pump'} scope. Other history/monitoring providers are unchanged.`,
  };
  return {
    ...legacy,
    status: configured && legacy.status === 'configured' ? 'configured'
      : configured || legacy.status !== 'unconfigured' ? 'degraded' : 'unconfigured',
    capabilities: { ...legacy.capabilities, searchProfile: capability, getProfile: capability, getWallets: capability },
  };
}

export async function createApiApp(
  dependencies: {
    prisma?: PrismaClient;
    tokenMetadataResolver?: TokenMetadataResolver;
    authFetcher?: typeof fetch;
    workerFetcher?: typeof fetch;
  } = {},
) {
  const database = dependencies.prisma ?? prisma;
  if (
    (process.env.PUMPFOMO_API_KEY ||
      process.env.FOMO_API_KEY ||
      process.env.X_API_BEARER_TOKEN ||
      process.env.BITQUERY_API_TOKEN ||
      process.env.PUMP_API_KEY ||
      process.env.HELIUS_API_KEY ||
      process.env.SOLANA_RPC_URL ||
      process.env.ROBINHOOD_RPC_URL ||
      hasEmailProviderCredentials() ||
      process.env.TELEGRAM_BOT_TOKEN ||
      process.env.X_OAUTH_CLIENT_ID ||
      process.env.X_OAUTH_CLIENT_SECRET) &&
    !process.env.API_ACCESS_TOKEN
  ) {
    throw new Error(
      'Set API_ACCESS_TOKEN before enabling provider credentials or RPC endpoints.',
    );
  }
  if (process.env.NODE_ENV === 'production' && !process.env.API_ACCESS_TOKEN) {
    throw new Error('API_ACCESS_TOKEN is required in production.');
  }
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-csrf-token"]',
          'req.body.password',
          'req.body.passwordHash',
          'req.body.token',
          'req.body.apiKey',
          'req.body.startToken',
          'req.body.chatId',
          'req.body.telegramUserId',
        ],
        censor: '[REDACTED]',
      },
    },
    requestIdHeader: 'x-request-id',
  });
  app.addHook('onReady', async () => {
    app.log.info(
      {
        pumpFomo: isPumpFomoConfigured(),
        fomo: Boolean(process.env.FOMO_API_KEY),
        bitquery: Boolean(process.env.BITQUERY_API_TOKEN),
        pumpApi: Boolean(process.env.PUMP_API_KEY),
        xApi: Boolean(process.env.X_API_BEARER_TOKEN),
        helius: Boolean(process.env.HELIUS_API_KEY),
        solanaRpc: Boolean(process.env.SOLANA_RPC_URL),
        robinhoodRpc: Boolean(process.env.ROBINHOOD_RPC_URL),
        xOAuth: Boolean(
          process.env.X_OAUTH_CLIENT_ID && process.env.X_OAUTH_CLIENT_SECRET,
        ),
      },
      'Provider credential status',
    );
  });
  const allowedOrigins = (process.env.WEB_ORIGINS ?? 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  await app.register(cookie);
  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'content-type',
      'authorization',
      'x-csrf-token',
      'x-worker-token',
    ],
  });
  app.setErrorHandler(
    (
      error: FastifyError | ZodError | ProviderError | ApiError,
      request,
      reply,
    ) => {
      if (error instanceof ApiError)
        return reply.status(error.statusCode).send({
          error: {
            code: error.code,
            message: error.message,
            requestId: request.id,
          },
        });
      if (error instanceof ProviderError)
        return reply.status(error.statusCode).send({
          error: {
            code: 'PROVIDER_ERROR',
            message: error.message,
            requestId: request.id,
          },
        });
      if (error instanceof ZodError)
        return reply.status(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: error.flatten(),
            requestId: request.id,
          },
        });
      request.log.error({ errorType: error.name }, 'Request failed');
      const status =
        'statusCode' in error &&
        typeof error.statusCode === 'number' &&
        error.statusCode < 500
          ? error.statusCode
          : 500;
      return reply.status(status).send({
        error: {
          code: status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
          message:
            status === 500 ? 'An unexpected error occurred' : error.message,
          requestId: request.id,
        },
      });
    },
  );
  app.addHook('onRequest', async (request, reply) => {
    if (
      request.method === 'POST' &&
      (request.url.startsWith('/api/v1/auth/login') ||
        request.url.startsWith('/api/v1/auth/register')) &&
      request.headers.origin &&
      !allowedOrigins.includes(request.headers.origin)
    )
      return reply.status(403).send({
        error: {
          code: 'ORIGIN_DENIED',
          message: 'Authentication request origin is not allowed.',
          requestId: request.id,
        },
      });
    if (
      request.method !== 'OPTIONS' &&
      request.url.split('?')[0] !== '/api/v1/health' &&
      (request.url.startsWith('/api/v1/') ||
        request.url.startsWith('/internal/v1/'))
    ) {
      const configured = process.env.API_ACCESS_TOKEN;
      if (
        configured &&
        !hasValidBearer(request.headers.authorization, configured)
      )
        return reply.status(401).send({
          error: {
            code: 'UNAUTHORIZED',
            message: 'API access token required',
            requestId: request.id,
          },
        });
    }
    const now = Date.now();
    const previous = providerRequests.get(request.ip);
    if (!previous || now - previous.startedAt > RATE_WINDOW_MS) {
      if (!previous && providerRequests.size >= MAX_TRACKED_CLIENTS) {
        for (const [ip, bucket] of providerRequests) {
          if (now - bucket.startedAt > RATE_WINDOW_MS)
            providerRequests.delete(ip);
        }
        while (providerRequests.size >= MAX_TRACKED_CLIENTS) {
          const oldestIp = providerRequests.keys().next().value;
          if (oldestIp === undefined) break;
          providerRequests.delete(oldestIp);
        }
      }
      providerRequests.set(request.ip, { startedAt: now, count: 1 });
      return;
    }
    previous.count += 1;
    if (previous.count > 60) {
      return reply.status(429).send({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests',
          requestId: request.id,
        },
      });
    }
  });
  app.get('/health', async () => ({
    status: 'ok',
    service: 'api',
    timestamp: new Date().toISOString(),
  }));
  app.get('/api/v1/health', async () => ({
    status: 'ok',
    service: 'api',
    timestamp: new Date().toISOString(),
  }));
  registerAuthRoutes(app, database, dependencies.authFetcher);
  app.get('/api/v1/status', async () => ({
    service: 'Crypto Trader Intelligence',
    providers: {
      fomo: providerStatus(isPumpFomoConfigured() || isFomoConfigured()),
      pumpfun: providerStatus(isPumpFomoConfigured() || PumpFunProvider.isConfigured()),
      x: providerStatus(Boolean(process.env.X_API_BEARER_TOKEN)),
      pumpportal: providerStatus(Boolean(process.env.PUMPPORTAL_API_KEY)),
    },
  }));
  app.get('/api/v1/providers/status', async () => ({
    data: {
      fomo: traderLookupStatus(FomoProvider.getProviderStatus()),
      pumpfun: traderLookupStatus(PumpFunProvider.getProviderStatus()),
      pumpportal: {
        name: 'pumpportal',
        status: process.env.PUMPPORTAL_API_KEY ? 'configured' : 'unconfigured',
        capabilities: {
          searchProfile: {
            state: 'unsupported',
            note: 'PumpPortal documents streaming only.',
          },
          getProfile: { state: 'unsupported' },
          getWallets: { state: 'unsupported' },
          getHistoricalTrades: { state: 'unsupported' },
          getPositions: { state: 'unsupported' },
          getProviderStatus: { state: 'supported' },
          realTimeStream: {
            state: 'supported',
            note: 'Trade subscriptions additionally require a linked wallet and sufficient provider funding.',
          },
        },
      },
      x: providerStatus(Boolean(process.env.X_API_BEARER_TOKEN)),
    },
  }));
  registerTraderRoutes(app, database);
  registerWalletRoutes(app, database);
  registerWatchlistRoutes(app, database);
  registerWatchlistCatalogRoutes(
    app,
    database,
    dependencies.tokenMetadataResolver,
  );
  registerChainMonitoringRoutes(app, database);
  registerComboRoutes(app, database);
  registerTraderOverlapRoutes(app, database);
  registerTelegramRoutes(app, database);
  registerDeliveryRoutes(app, database);
  registerAlertRoutes(app, database);
  registerSyncRoutes(app, database);
  registerDataRoutes(app, database);
  registerGraphRoutes(app, database);
  registerAdminRoutes(app, database, dependencies.workerFetcher);
  return app;
}
