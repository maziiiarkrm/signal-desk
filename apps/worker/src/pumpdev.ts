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
  quoteAmountRaw: z.string().nullable().optional(),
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
  const serialized = JSON.stringify(payload) ?? String(payload);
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
    case 'starter': return 100;
    case 'pro': return 1_000;
    case 'whale': return 10_000;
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

  constructor(
    private readonly wsUrl = process.env.PUMPDEV_WS_URL ?? 'wss://pumpdev.io/ws',
    private readonly apiKey = process.env.PUMPDEV_API_KEY?.trim() ?? '',
    private readonly socketFactory: (url: string) => WebSocket = (url) =>
      new WebSocket(url),
  ) {
    this.hasKey = Boolean(this.apiKey);
  }

  setAccounts(accounts: string[]) {
    this.setTargets(accounts, []);
  }

  setTargets(accounts: string[], mints: string[]) {
    this.accounts.clear();
    for (const account of accounts.map((value) => value.trim()).filter(Boolean))
      this.accounts.add(account);
    this.mints.clear();
    for (const mint of mints.map((value) => value.trim()).filter(Boolean))
      this.mints.add(mint);
    this.syncSubscriptions();
  }

  disconnect() {
    this.stopped = true;
    this.ready = false;
    this.currentSocket?.close(1000, 'Worker shutting down');
  }

  async connect(handlers: PumpDevHandlers) {
    this.stopped = false;
    let backoffMs = 1_000;
    let reconnectAttempt = 0;

    while (!this.stopped) {
      reconnectAttempt += 1;
      handlers.onReconnect?.(reconnectAttempt);
      let retryAfterMs = 0;
      await new Promise<void>((resolve) => {
        let established = false;
        const socket = this.socketFactory(this.wsUrl);
        this.currentSocket = socket;
        this.ready = false;
        this.subscribedAccounts.clear();
        this.subscribedMints.clear();
        this.subscribedNewTokens = false;

        socket.on('open', () => {
          established = true;
          backoffMs = 1_000;
          reconnectAttempt = 0;
          handlers.onConnect?.();
          if (this.hasKey) {
            socket.send(JSON.stringify({ method: 'auth', key: this.apiKey }));
          } else {
            this.ready = true;
            this.maxSubscriptions = 5;
            this.syncSubscriptions();
          }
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
            if (this.ready) this.syncSubscriptions();
            else
              handlers.onError?.(
                new Error(
                  `PumpDev rejected WebSocket authentication (${String(payload.status)}).`,
                ),
              );
            return;
          }
          if (isRecord(payload) && payload.type === 'connectionStatus') {
            handlers.onUpstreamStatus?.(payload.connected === true);
            return;
          }
          if (isRecord(payload) && payload.type === 'error') {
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
          resolve();
        });
      });

      if (!this.stopped) {
        const waitMs = Math.max(retryAfterMs, backoffMs);
        await delay(waitMs);
        backoffMs = Math.min(backoffMs * 2, 30_000);
      }
    }
  }

  private syncSubscriptions() {
    const socket = this.currentSocket;
    if (!this.ready || socket?.readyState !== WebSocket.OPEN) return;

    const capacity = Math.max(0, this.maxSubscriptions - 1);
    const desiredAccounts = [...this.accounts].slice(0, capacity);
    const desiredMints = [...this.mints].slice(
      0,
      Math.max(0, capacity - desiredAccounts.length),
    );
    const desiredAccountSet = new Set(desiredAccounts);
    const desiredMintSet = new Set(desiredMints);
    const removedAccounts = [...this.subscribedAccounts].filter(
      (account) => !desiredAccountSet.has(account),
    );
    const removedMints = [...this.subscribedMints].filter(
      (mint) => !desiredMintSet.has(mint),
    );
    const addedAccounts = desiredAccounts.filter(
      (account) => !this.subscribedAccounts.has(account),
    );
    const addedMints = desiredMints.filter(
      (mint) => !this.subscribedMints.has(mint),
    );

    if (removedAccounts.length) {
      for (let i = 0; i < removedAccounts.length; i += 25)
        socket.send(JSON.stringify({ method: 'unsubscribeAccountTrade', keys: removedAccounts.slice(i, i + 25) }));
      for (const account of removedAccounts) this.subscribedAccounts.delete(account);
    }
    if (removedMints.length) {
      for (let i = 0; i < removedMints.length; i += 20)
        socket.send(JSON.stringify({ method: 'unsubscribeTokenTrade', keys: removedMints.slice(i, i + 20) }));
      for (const mint of removedMints) this.subscribedMints.delete(mint);
    }
    if (addedAccounts.length) {
      for (let i = 0; i < addedAccounts.length; i += 25)
        socket.send(JSON.stringify({ method: 'subscribeAccountTrade', keys: addedAccounts.slice(i, i + 25) }));
      for (const account of addedAccounts) this.subscribedAccounts.add(account);
    }
    if (addedMints.length) {
      for (let i = 0; i < addedMints.length; i += 20)
        socket.send(JSON.stringify({ method: 'subscribeTokenTrade', keys: addedMints.slice(i, i + 20) }));
      for (const mint of addedMints) this.subscribedMints.add(mint);
    }

    if (!this.subscribedNewTokens) {
      socket.send(JSON.stringify({ method: 'subscribeNewToken' }));
      this.subscribedNewTokens = true;
    }
  }

  private subscribedNewTokens = false;
}

export function isPumpDevConfigured() {
  // PumpDev explicitly supports keyless WebSocket access; keys only raise limits.
  return true;
}
