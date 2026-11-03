import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { classifyPumpDevMessage, PumpDevStreamProvider } from './pumpdev.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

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
    class MockWebSocket extends EventEmitter {
      readyState = WebSocket.CONNECTING;
      sent: string[] = [];

      send(message: string) {
        this.sent.push(message);
      }

      close() {
        this.readyState = WebSocket.CLOSED;
        this.emit('close');
      }

      terminate() {
        this.close();
      }

      open() {
        this.readyState = WebSocket.OPEN;
        this.emit('open');
      }
    }

    const socket = new MockWebSocket();
    const provider = new PumpDevStreamProvider(
      'wss://pumpdev.io/ws',
      '',
      () => socket as unknown as WebSocket,
    );
    provider.setTargets(['wallet-a'], ['mint-a']);
    const connection = provider.connect({ onEvent: () => undefined });
    socket.open();

    expect(socket.sent.map((message) => JSON.parse(message))).toEqual([
      { method: 'subscribeAccountTrade', keys: ['wallet-a'] },
      { method: 'subscribeTokenTrade', keys: ['mint-a'] },
      { method: 'subscribeNewToken' },
    ]);

    provider.disconnect();
    await connection;
  });
});
