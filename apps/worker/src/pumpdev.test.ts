import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { classifyPumpDevMessage, PumpDevStreamProvider } from './pumpdev.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

class MockWebSocket extends EventEmitter {
  readyState = WebSocket.CONNECTING;
  sent: string[] = [];
  send(message: string) { this.sent.push(message); }
  close() { this.readyState = WebSocket.CLOSED; this.emit('close'); }
  terminate() { this.close(); }
  open() { this.readyState = WebSocket.OPEN; this.emit('open'); }
  message(payload: unknown) { this.emit('message', JSON.stringify(payload)); }
}
const wallet = '11111111111111111111111111111111';
const mint = 'So11111111111111111111111111111111111111112';

describe('PumpDev WebSocket event normalization', () => {
  it('normalizes a wallet trade and preserves stable event identity', () => {
    const message = {
      signature: '5xK9signature',
      mint: 'TokenMint111111111111111111111111111111111',
      traderPublicKey: 'Wallet1111111111111111111111111111111111',
      txType: 'buy',
      quoteMint: 'So11111111111111111111111111111111111111112',
      quoteAmount: 0.5,
      tokenAmount: 1000,
      timestamp: 1_794_000_000,
    };

    const first = classifyPumpDevMessage(message);
    const second = classifyPumpDevMessage(message);
    expect(first).toMatchObject({
      type: 'trade',
      mint: message.mint,
      walletAddress: message.traderPublicKey,
      signature: message.signature,
      side: 'buy',
      timestamp: '2026-11-06T21:20:00.000Z',
    });
    expect(first?.eventId).toBe(second?.eventId);
  });

  it('classifies launches and migration events without inventing a trade side', () => {
    expect(classifyPumpDevMessage({
      signature: 'launch-signature',
      mint: 'NewMint11111111111111111111111111111111111',
      traderPublicKey: 'Creator1111111111111111111111111111111111',
      txType: 'create',
      name: 'Example',
      symbol: 'EX',
    })).toMatchObject({ type: 'new_token', side: null });

    expect(classifyPumpDevMessage({
      signature: 'migration-signature',
      mint: 'NewMint11111111111111111111111111111111111',
      txType: 'create_pool',
      source: 'pumpswap',
    })).toMatchObject({ type: 'migration', side: null });
  });

  it('ignores control frames, malformed events, and events without a mint', () => {
    expect(classifyPumpDevMessage({ type: 'subscribed', method: 'subscribeNewToken' })).toBeNull();
    expect(classifyPumpDevMessage({ txType: 'buy', signature: 'missing-mint' })).toBeNull();
    expect(classifyPumpDevMessage(null)).toBeNull();
  });
});

describe('PumpDevStreamProvider account and mint limits', () => {
  it('subscribes to launches, saved wallets, and saved mints without requiring a key', async () => {
    const socket = new MockWebSocket();
    const provider = new PumpDevStreamProvider(
      'wss://pumpdev.io/ws',
      '',
      () => socket as unknown as WebSocket,
    );
    provider.setTargets([wallet], [mint]);
    const connection = provider.connect({ onEvent: () => undefined });
    socket.open();

    expect(socket.sent.map((message) => JSON.parse(message))).toEqual([
      { method: 'subscribeAccountTrade', keys: [wallet] },
      { method: 'subscribeTokenTrade', keys: [mint] },
      { method: 'subscribeNewToken' },
    ]);

    provider.disconnect();
    await connection;
  });

  it('waits for auth, uses all 25 free slots, and reports acknowledged subscriptions and quota exhaustion', async () => {
    const socket = new MockWebSocket();
    const provider = new PumpDevStreamProvider('wss://pumpdev.io/ws', 'secret-key', () => socket as unknown as WebSocket);
    const targets = [...'123456789ABCDEFGHJKLMNPQRSTUV'].map((char) => '1'.repeat(31) + char);
    provider.setTargets(targets, [mint]);
    const onSubscriptions = vi.fn();
    const onStatus = vi.fn();
    const connection = provider.connect({ onEvent: () => undefined, onSubscriptions, onStatus });
    socket.open();
    expect(socket.sent).toHaveLength(1);
    expect(JSON.parse(socket.sent[0]!)).toEqual({ method: 'auth', key: 'secret-key' });
    socket.message({ type: 'auth', status: 'ok', tier: 'free' });
    const subscribed = socket.sent.map((text) => JSON.parse(text)).filter((message) => message.method === 'subscribeAccountTrade');
    expect(subscribed.flatMap((message) => message.keys)).toHaveLength(25);
    expect(onSubscriptions).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 25, wallets: 0 }));
    for (const message of subscribed) socket.message({ type: 'subscribed', method: message.method, keys: message.keys });
    expect(onSubscriptions).toHaveBeenLastCalledWith(expect.objectContaining({ wallets: 25 }));
    socket.message({ type: 'connectionStatus', connected: true });
    socket.message({ type: 'quota', status: 'exceeded' });
    socket.message({ type: 'connectionStatus', connected: true });
    expect(onStatus).toHaveBeenLastCalledWith('quota-exceeded');
    provider.disconnect();
    await connection;
  });

  it('uses all five anonymous slots, deduplicates targets, and unsubscribes removed wallets', async () => {
    const socket = new MockWebSocket();
    const provider = new PumpDevStreamProvider('wss://pumpdev.io/ws', '', () => socket as unknown as WebSocket);
    const targets = [...'123456'].map((char) => '1'.repeat(31) + char);
    provider.setTargets([...targets, targets[0]!], []);
    const connection = provider.connect({ onEvent: () => undefined });
    socket.open();
    expect(JSON.parse(socket.sent[0]!).keys).toHaveLength(5);
    provider.setTargets([], [mint]);
    expect(socket.sent.map((text) => JSON.parse(text))).toContainEqual({ method: 'unsubscribeAccountTrade', keys: targets.slice(0, 5) });
    provider.disconnect(); await connection;
  });
});
