import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import WebSocket from 'ws';
import { z } from 'zod';

const pumpDevEventSchema = z.object({
  signature: z.string().optional(),
  mint: z.string().optional(),
  traderPublicKey: z.string().nullable().optional(),
  txType: z.enum(['buy', 'sell', 'create', 'complete', 'create_pool']),
  quoteMint: z.string().nullable().optional(),
  quoteAmount: z.number().nullable().optional(),
  quoteAmountRaw: z.union([z.string(), z.number()]).nullable().optional(),
  solAmount: z.number().nullable().optional(),
  tokenAmount: z.number().nullable().optional(),
  marketCapQuote: z.number().nullable().optional(),
  marketCapSol: z.number().nullable().optional(),
  timestamp: z.union([z.string(), z.number()]).nullable().optional(),
  name: z.string().nullable().optional(),
  symbol: z.string().nullable().optional(),
  source: z.string().optional(),
  status: z.string().optional(),
}).passthrough();

export type PumpDevEvent = {
  eventId: string;
  type: 'new_token' | 'trade' | 'migration';
  mint: string;
  walletAddress: string | null;
  signature: string | null;
  side: 'buy' | 'sell' | null;
  timestamp: string | null;
  rawPayload: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toIsoTimestamp(value: string | number | null | undefined) {
  if (value === null || value === undefined) return null;
  const date = new Date(
    typeof value === 'number' && value < 1_000_000_000_000 ? value * 1_000 : value,
  );
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function classifyPumpDevMessage(payload: unknown): PumpDevEvent | null {
  if (!isRecord(payload) || payload.type) return null;
  const parsed = pumpDevEventSchema.safeParse(payload);
  if (!parsed.success) return null;
  const event = parsed.data;
  const mint = event.mint;
  if (!mint) return null;
  const serialized = JSON.stringify({
    signature: event.signature, mint, wallet: event.traderPublicKey,
    txType: event.txType, source: event.source,
    tokenAmount: event.tokenAmount, quoteMint: event.quoteMint,
    quoteAmount: event.quoteAmount, quoteAmountRaw: event.quoteAmountRaw,
  });
  const category =
    event.txType === 'create'
      ? 'new_token'
      : event.txType === 'complete' || event.txType === 'create_pool'
        ? 'migration'
        : 'trade';
  return {
    eventId: event.signature
      ? `pumpdev:${event.signature}:${mint}:${event.txType}:${createHash('sha256').update(serialized).digest('hex').slice(0, 12)}`
      : `pumpdev:${createHash('sha256').update(serialized).digest('hex')}`,
    type: category,
    mint,
    walletAddress: event.traderPublicKey ?? null,
    signature: event.signature ?? null,
    side: event.txType === 'buy' || event.txType === 'sell' ? event.txType : null,
    timestamp: toIsoTimestamp(event.timestamp),
    rawPayload: payload,
  };
}

function tierSubscriptionLimit(tier: string | undefined, hasKey: boolean) {
  if (!hasKey) return 5;
  switch (tier?.toLowerCase()) {
    // The MVP deliberately stays within the free-plan subscription budget.
    case 'starter':
    case 'pro':
    case 'whale': return 25;
    case 'free': return 25;
    default: return 5;
  }
}

export interface PumpDevHandlers {
  onEvent(event: PumpDevEvent): void;
  onUpstreamStatus?(connected: boolean): void;
  onConnect?(): void;
  onDisconnect?(): void;
  onReconnect?(attempt: number): void;
  onError?(error: Error): void;
  onStatus?(status: string): void;
  onSubscriptions?(summary: { limit: number; wallets: number; tokens: number; omitted: number }): void;
}

export class PumpDevStreamProvider {
  private currentSocket?: WebSocket;
  private stopped = false;
  private ready = false;
  private maxSubscriptions = 5;
  private readonly accounts = new Set<string>();
  private readonly mints = new Set<string>();
  private subscribedAccounts = new Set<string>();
  private subscribedMints = new Set<string>();
  private readonly hasKey: boolean;
  private handlers: PumpDevHandlers = { onEvent: () => undefined };
  private upstreamConnected = false;
  private quotaExceeded = false;
  private requestedAccounts = new Set<string>();
  private requestedMints = new Set<string>();
  private retryAbort = new AbortController();

  constructor(
    private readonly wsUrl = process.env.PUMPDEV_WS_URL ?? 'wss://pumpdev.io/ws',
    private readonly apiKey = process.env.PUMPDEV_API_KEY?.trim() ?? '',
    private readonly socketFactory: (url: string) => WebSocket = (url) =>
      new WebSocket(url, { handshakeTimeout: 15_000, maxPayload: 1_048_576 }),
  ) {
    const endpoint = new URL(this.wsUrl);
    if (endpoint.protocol !== 'wss:' || endpoint.hostname !== 'pumpdev.io' || endpoint.pathname !== '/ws' || endpoint.search || endpoint.username || endpoint.password)
      throw new Error('PumpDev requires the official wss://pumpdev.io/ws endpoint.');
    this.hasKey = Boolean(this.apiKey);
  }

  setAccounts(accounts: string[]) {
    this.setTargets(accounts, []);
  }

  setTargets(accounts: string[], mints: string[]) {
    this.accounts.clear();
    for (const account of accounts.map((value) => value.trim()).filter((value) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)).sort())
      this.accounts.add(account);
    this.mints.clear();
    for (const mint of mints.map((value) => value.trim()).filter((value) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)).sort())
      this.mints.add(mint);
    this.syncSubscriptions();
  }

  disconnect() {
    this.stopped = true;
    this.retryAbort.abort();
    this.ready = false;
    this.currentSocket?.close(1000, 'Worker shutting down');
  }

  async connect(handlers: PumpDevHandlers) {
    this.handlers = handlers;
    this.stopped = false;
    this.retryAbort = new AbortController();
    let backoffMs = 1_000;
    let reconnectAttempt = 0;

    while (!this.stopped) {
      reconnectAttempt += 1;
      handlers.onReconnect?.(reconnectAttempt);
      handlers.onStatus?.(reconnectAttempt === 1 ? 'connecting' : 'reconnecting');
      let retryAfterMs = 0;
      await new Promise<void>((resolve) => {
        let established = false;
        let openedAt = 0;
        const socket = this.socketFactory(this.wsUrl);
        this.currentSocket = socket;
        this.ready = false;
        this.subscribedAccounts.clear();
        this.subscribedMints.clear();
        this.requestedAccounts.clear();
        this.requestedMints.clear();
        this.upstreamConnected = false;
        this.quotaExceeded = false;
        this.subscribedNewTokens = false;

        socket.on('open', () => {
          established = true;
          openedAt = Date.now();
          handlers.onConnect?.();
          if (this.hasKey) {
            socket.send(JSON.stringify({ method: 'auth', key: this.apiKey }));
          } else {
            this.ready = true;
            this.maxSubscriptions = 5;
            this.syncSubscriptions();
          }
          this.publishStatus();
        });

        socket.on('message', (raw) => {
          let payload: unknown;
          try {
            payload = JSON.parse(raw.toString());
          } catch {
            return;
          }
          if (isRecord(payload) && payload.type === 'auth') {
            this.maxSubscriptions = tierSubscriptionLimit(
              typeof payload.tier === 'string' ? payload.tier : undefined,
              this.hasKey,
            );
            this.ready = payload.status === 'ok' || payload.status === 'free';
            if (this.ready) {
              // A tier change can trim server subscriptions; obtain fresh acks.
              this.subscribedAccounts.clear();
              this.subscribedMints.clear();
              this.requestedAccounts.clear();
              this.requestedMints.clear();
              this.syncSubscriptions();
              this.publishStatus();
            }
            else
              handlers.onError?.(
                new Error(
                  `PumpDev rejected WebSocket authentication (${String(payload.status)}).`,
                ),
              );
            return;
          }
          if (isRecord(payload) && payload.type === 'connectionStatus') {
            this.upstreamConnected = payload.connected === true;
            handlers.onUpstreamStatus?.(payload.connected === true);
            this.publishStatus();
            return;
          }
          if (isRecord(payload) && payload.type === 'quota') {
            this.quotaExceeded = payload.status === 'exceeded';
            this.publishStatus();
            return;
          }
          if (isRecord(payload) && payload.type === 'subscribed' && ['subscribeAccountTrade', 'subscribeTokenTrade'].includes(String(payload.method)) && Array.isArray(payload.keys)) {
            const accepted = payload.keys.filter((key): key is string => typeof key === 'string');
            const accounts = payload.method === 'subscribeAccountTrade';
            const requested = accounts ? this.requestedAccounts : this.requestedMints;
            const subscribed = accounts ? this.subscribedAccounts : this.subscribedMints;
            for (const key of accepted) if (requested.has(key)) subscribed.add(key);
            this.publishSubscriptions();
            return;
          }
          if (isRecord(payload) && payload.type === 'error') {
            handlers.onStatus?.('degraded');
            handlers.onError?.(
              new Error(
                typeof payload.message === 'string'
                  ? payload.message
                  : 'PumpDev WebSocket returned an error frame.',
              ),
            );
            return;
          }
          const event = classifyPumpDevMessage(payload);
          if (event) handlers.onEvent(event);
        });

        socket.on('unexpected-response', (_request, response) => {
          const seconds = Number(response.headers['retry-after']);
          if (Number.isFinite(seconds) && seconds > 0)
            retryAfterMs = seconds * 1_000;
          handlers.onError?.(
            new Error(`PumpDev WebSocket handshake failed (HTTP ${response.statusCode ?? 'unknown'}).`),
          );
          response.resume();
          socket.terminate();
        });

        socket.on('error', (error) => handlers.onError?.(error));
        socket.on('close', () => {
          this.ready = false;
          this.subscribedAccounts.clear();
          if (this.currentSocket === socket) this.currentSocket = undefined;
          if (established) handlers.onDisconnect?.();
          handlers.onStatus?.(this.stopped ? 'disabled' : 'reconnecting');
          if (Date.now() - openedAt >= 30_000 && established) { backoffMs = 1_000; reconnectAttempt = 0; }
          resolve();
        });
      });

      if (!this.stopped) {
        const waitMs = Math.max(retryAfterMs, backoffMs);
        await delay(waitMs, undefined, { signal: this.retryAbort.signal }).catch(() => undefined);
        backoffMs = Math.min(backoffMs * 2, 30_000);
      }
    }
  }

  private syncSubscriptions() {
    const socket = this.currentSocket;
    if (!this.ready || socket?.readyState !== WebSocket.OPEN) return;

    // New launches do not consume the shared token + wallet subscription pool.
    const capacity = this.maxSubscriptions;
    const desiredAccounts = [...this.accounts].slice(0, capacity);
    const desiredMints = [...this.mints].slice(
      0,
      Math.max(0, capacity - desiredAccounts.length),
    );
    const desiredAccountSet = new Set(desiredAccounts);
    const desiredMintSet = new Set(desiredMints);
    const removedAccounts = [...this.requestedAccounts].filter(
      (account) => !desiredAccountSet.has(account),
    );
    const removedMints = [...this.requestedMints].filter(
      (mint) => !desiredMintSet.has(mint),
    );
    const addedAccounts = desiredAccounts.filter(
      (account) => !this.requestedAccounts.has(account),
    );
    const addedMints = desiredMints.filter(
      (mint) => !this.requestedMints.has(mint),
    );

    if (removedAccounts.length) {
      for (let i = 0; i < removedAccounts.length; i += 20)
        socket.send(JSON.stringify({ method: 'unsubscribeAccountTrade', keys: removedAccounts.slice(i, i + 20) }));
      for (const account of removedAccounts) { this.subscribedAccounts.delete(account); this.requestedAccounts.delete(account); }
    }
    if (removedMints.length) {
      for (let i = 0; i < removedMints.length; i += 20)
        socket.send(JSON.stringify({ method: 'unsubscribeTokenTrade', keys: removedMints.slice(i, i + 20) }));
      for (const mint of removedMints) { this.subscribedMints.delete(mint); this.requestedMints.delete(mint); }
    }
    if (addedAccounts.length) {
      for (let i = 0; i < addedAccounts.length; i += 20)
        socket.send(JSON.stringify({ method: 'subscribeAccountTrade', keys: addedAccounts.slice(i, i + 20) }));
      for (const account of addedAccounts) this.requestedAccounts.add(account);
    }
    if (addedMints.length) {
      for (let i = 0; i < addedMints.length; i += 20)
        socket.send(JSON.stringify({ method: 'subscribeTokenTrade', keys: addedMints.slice(i, i + 20) }));
      for (const mint of addedMints) this.requestedMints.add(mint);
    }

    if (!this.subscribedNewTokens) {
      socket.send(JSON.stringify({ method: 'subscribeNewToken' }));
      this.subscribedNewTokens = true;
    }
    this.publishSubscriptions();
  }

  private publishSubscriptions() {
    this.handlers.onSubscriptions?.({ limit: this.maxSubscriptions, wallets: this.subscribedAccounts.size, tokens: this.subscribedMints.size, omitted: Math.max(0, this.accounts.size + this.mints.size - this.maxSubscriptions) });
  }

  private publishStatus() {
    this.handlers.onStatus?.(this.quotaExceeded ? 'quota-exceeded' : !this.ready ? 'authenticating' : this.upstreamConnected ? 'connected' : 'waiting-for-upstream');
  }

  private subscribedNewTokens = false;
}

export function isPumpDevConfigured() {
  // PumpDev explicitly supports keyless WebSocket access; keys only raise limits.
  return true;
}
