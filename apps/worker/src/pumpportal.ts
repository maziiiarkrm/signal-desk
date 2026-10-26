import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { z } from 'zod';
import type { ProviderStatusInfo } from '@cti/shared';

// PumpPortal WebSocket API: wss://pumpportal.fun/api/data?api-key=<key>
// Auth: API key as query parameter; trade subscriptions additionally require a
// funded wallet (minimum 0.02 SOL) linked to the key.
//
// Subscription methods (confirmed from https://pumpportal.fun/data-api/real-time/):
//   subscribeNewToken     — new token creation events
//   subscribeMigration    — token migration events
//   subscribeTokenTrade   — trades on a specific token address
//   subscribeAccountTrade — trades by a specific wallet address
//
// Event schemas are based on observed API behavior.
// Official event-schema documentation was unavailable at implementation time.
// Fields marked @unverified may differ from actual API responses.

export type PumpPortalEventType =
  | 'new_token'
  | 'token_trade'
  | 'account_trade'
  | 'migration';

export interface NormalizedStreamEvent {
  type: PumpPortalEventType;
  tokenAddress: string;
  walletAddress?: string | null;
  transactionId?: string | null;
  side?: 'buy' | 'sell' | null;
  tokenAmount?: number | null;
  solAmount?: number | null;
  marketCapSol?: number | null;
  tokenName?: string | null;
  tokenSymbol?: string | null;
  rawPayload: unknown;
}

export interface PumpPortalHandlers {
  onEvent: (event: NormalizedStreamEvent) => void;
  onError?: (error: Error) => void;
  onConnect?: () => void;
  onDisconnect?: () => void;
  onReconnect?: (attempt: number) => void;
}

export type PumpPortalSubscription =
  | { type: 'newToken' }
  | { type: 'migration' }
  | { type: 'tokenTrade'; tokenAddress: string }
  | { type: 'accountTrade'; accountAddress: string };

// @unverified: trade event payload schema
const tradeEventSchema = z
  .object({
    signature: z.string().optional(),
    mint: z.string(),
    traderPublicKey: z.string().optional(),
    txType: z.enum(['buy', 'sell']),
    tokenAmount: z.number().optional(),
    solAmount: z.number().optional(),
    newTokenBalance: z.number().optional(),
    marketCapSol: z.number().optional(),
    bondingCurveKey: z.string().optional(),
    vTokensInBondingCurve: z.number().optional(),
    vSolInBondingCurve: z.number().optional(),
  })
  .passthrough();

// @unverified: new token creation event payload schema
const newTokenEventSchema = z
  .object({
    signature: z.string().optional(),
    mint: z.string(),
    traderPublicKey: z.string().optional(),
    txType: z.enum(['create']).optional(),
    initialBuy: z.number().optional(),
    solAmount: z.number().optional(),
    tokenAmount: z.number().optional(),
    marketCapSol: z.number().optional(),
    name: z.string().optional(),
    symbol: z.string().optional(),
    uri: z.string().optional(),
    description: z.string().optional(),
    twitter: z.string().optional(),
    telegram: z.string().optional(),
    website: z.string().optional(),
    pool: z.string().optional(),
  })
  .passthrough();

// @unverified: migration event payload schema
const migrationEventSchema = z
  .object({
    signature: z.string().optional(),
    mint: z.string(),
    pool: z.string().optional(),
    type: z.string().optional(),
  })
  .passthrough();

export function classifyPumpPortalMessage(
  payload: unknown,
): NormalizedStreamEvent | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const obj = payload as Record<string, unknown>;

  if (obj.txType === 'buy' || obj.txType === 'sell') {
    const parsed = tradeEventSchema.safeParse(payload);
    if (!parsed.success) return null;
    return {
      type: 'token_trade',
      tokenAddress: parsed.data.mint,
      walletAddress: parsed.data.traderPublicKey ?? null,
      transactionId: parsed.data.signature ?? null,
      side: parsed.data.txType,
      tokenAmount: parsed.data.tokenAmount ?? null,
      solAmount: parsed.data.solAmount ?? null,
      marketCapSol: parsed.data.marketCapSol ?? null,
      rawPayload: payload,
    };
  }

  if (
    obj.txType === 'create' ||
    (obj.name !== undefined && obj.mint !== undefined)
  ) {
    const parsed = newTokenEventSchema.safeParse(payload);
    if (!parsed.success) return null;
    return {
      type: 'new_token',
      tokenAddress: parsed.data.mint,
      walletAddress: parsed.data.traderPublicKey ?? null,
      transactionId: parsed.data.signature ?? null,
      tokenAmount: parsed.data.tokenAmount ?? null,
      solAmount: parsed.data.solAmount ?? null,
      marketCapSol: parsed.data.marketCapSol ?? null,
      tokenName: parsed.data.name ?? null,
      tokenSymbol: parsed.data.symbol ?? null,
      rawPayload: payload,
    };
  }

  if (obj.pool !== undefined && obj.mint !== undefined) {
    const parsed = migrationEventSchema.safeParse(payload);
    if (!parsed.success) return null;
    return {
      type: 'migration',
      tokenAddress: parsed.data.mint,
      transactionId: parsed.data.signature ?? null,
      rawPayload: payload,
    };
  }

  return null;
}

function buildSubscribeMessage(sub: PumpPortalSubscription): unknown {
  switch (sub.type) {
    case 'newToken':
      return { method: 'subscribeNewToken' };
    case 'migration':
      return { method: 'subscribeMigration' };
    case 'tokenTrade':
      return { method: 'subscribeTokenTrade', keys: [sub.tokenAddress] };
    case 'accountTrade':
      return { method: 'subscribeAccountTrade', keys: [sub.accountAddress] };
  }
}

export function isPumpPortalConfigured(): boolean {
  return Boolean(process.env.PUMPPORTAL_API_KEY);
}

/**
 * Real-time stream provider for PumpPortal.
 *
 * Connects to wss://pumpportal.fun/api/data?api-key=<PUMPPORTAL_API_KEY>
 * and normalizes incoming events to NormalizedStreamEvent.
 *
 * Reconnects automatically with exponential backoff (2 s → 300 s max).
 * Closes permanently on WebSocket close codes 4001, 4002, 4003, 1008
 * (authentication / policy rejection).
 */
export class PumpPortalStreamProvider {
  private currentSocket: WebSocket | undefined;
  private stopped = false;
  private readonly subscriptions = new Map<string, PumpPortalSubscription>();

  readonly name = 'pumpportal' as const;

  isConfigured(): boolean {
    return isPumpPortalConfigured();
  }

  getProviderStatus(): ProviderStatusInfo {
    return {
      name: this.name,
      status: this.isConfigured() ? 'configured' : 'unconfigured',
      capabilities: {
        searchProfile: {
          state: 'unsupported',
          note: 'PumpPortal documents a WebSocket stream only.',
        },
        getProfile: { state: 'unsupported' },
        getWallets: { state: 'unsupported' },
        getHistoricalTrades: { state: 'unsupported' },
        getPositions: { state: 'unsupported' },
        getProviderStatus: { state: 'supported' },
        realTimeStream: {
          state: 'supported',
          note: 'Trade feeds are metered and require a linked funded wallet; payload fields are currently unverified.',
        },
      },
    };
  }

  disconnect(): void {
    this.stopped = true;
    this.currentSocket?.close(1000, 'Provider shutting down');
  }

  subscribe(subscription: PumpPortalSubscription): void {
    const key = JSON.stringify(subscription);
    if (this.subscriptions.has(key)) return;
    this.subscriptions.set(key, subscription);
    if (this.currentSocket?.readyState === WebSocket.OPEN)
      this.currentSocket.send(
        JSON.stringify(buildSubscribeMessage(subscription)),
      );
  }

  async connect(
    handlers: PumpPortalHandlers,
    subscriptions: PumpPortalSubscription[],
  ): Promise<void> {
    const key = process.env.PUMPPORTAL_API_KEY;
    if (!key) throw new Error('PUMPPORTAL_API_KEY is not configured');

    const baseWsUrl = (
      process.env.PUMPPORTAL_WS_URL ?? 'wss://pumpportal.fun'
    ).replace(/\/$/, '');

    this.stopped = false;
    this.subscriptions.clear();
    for (const subscription of subscriptions)
      this.subscriptions.set(JSON.stringify(subscription), subscription);
    let backoffMs = 2_000;
    let reconnectAttempt = 0;

    while (!this.stopped) {
      const url = new URL(`${baseWsUrl}/api/data`);
      url.searchParams.set('api-key', key);

      let permanentError = false;

      await new Promise<void>((resolve) => {
        let connectedAt = 0;
        const socket = new WebSocket(url.toString(), {
          handshakeTimeout: 15_000,
        });
        this.currentSocket = socket;

        const heartbeat = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.ping();
        }, 30_000);

        socket.once('open', () => {
          connectedAt = Date.now();
          reconnectAttempt = 0;
          for (const sub of this.subscriptions.values()) {
            socket.send(JSON.stringify(buildSubscribeMessage(sub)));
          }
          handlers.onConnect?.();
        });

        socket.on('message', (data) => {
          let message: unknown;
          try {
            message = JSON.parse(data.toString());
          } catch {
            return;
          }
          const event = classifyPumpPortalMessage(message);
          if (event) handlers.onEvent(event);
        });

        socket.once('error', (error) => {
          handlers.onError?.(error);
        });

        socket.once('close', (code) => {
          clearInterval(heartbeat);
          this.currentSocket = undefined;
          if (connectedAt && Date.now() - connectedAt >= 60_000)
            backoffMs = 2_000;
          if ([4001, 4002, 4003, 1008].includes(code)) {
            permanentError = true;
          }
          handlers.onDisconnect?.();
          resolve();
        });
      });

      if (this.stopped || permanentError) break;

      handlers.onReconnect?.(++reconnectAttempt);
      await delay(Math.round(backoffMs * (0.75 + Math.random() * 0.5)));
      backoffMs = Math.min(backoffMs * 2, 300_000);
    }
  }
}
