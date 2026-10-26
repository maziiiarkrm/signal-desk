import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { createClient } from 'graphql-ws';
import { z } from 'zod';
import type { FastifyBaseLogger } from 'fastify';
import { workerState } from '../state.js';
import { internalFetch } from '../api-client.js';

const pumpfunSubscription = `
subscription PumpfunDexTrades {
  Solana {
    DEXTrades(
      where: {
        Trade: { Dex: { ProtocolName: { in: ["pump", "pump_amm"] } } }
        Transaction: { Result: { Success: true } }
      }
    ) {
      Block { Time }
      Trade {
        Side { Type AmountInUSD }
        Buy { Amount Currency { MintAddress Symbol } }
        Sell { Amount Currency { MintAddress Symbol } }
        Dex { ProtocolName }
      }
      Transaction { Signature Signer }
    }
  }
}`;

const quoteMints = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qXzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
]);

function readPumpfunEvents(payload: unknown) {
  const eventBatch = z
    .object({
      data: z.object({
        Solana: z.object({ DEXTrades: z.array(z.record(z.unknown())) }),
      }),
    })
    .safeParse(payload);
  return eventBatch.success ? eventBatch.data.data.Solana.DEXTrades : [];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function streamPumpfunTrades(log: FastifyBaseLogger) {
  const token = process.env.BITQUERY_API_TOKEN;
  if (
    !token ||
    !process.env.WORKER_INGEST_TOKEN ||
    !process.env.API_ACCESS_TOKEN
  ) {
    workerState.pumpfunStreamStatus = 'waiting-for-credentials';
    return;
  }
  const client = createClient({
    url:
      process.env.BITQUERY_WS_URL ?? 'wss://streaming.bitquery.io/graphql',
    webSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket,
    connectionParams: { Authorization: `Bearer ${token}` },
    retryAttempts: Infinity,
    retryWait: async (retries) => {
      workerState.pumpfunStreamStatus = 'reconnecting';
      await delay(Math.min(2_000 * 2 ** retries, 300_000));
    },
    on: {
      connected: () => {
        workerState.pumpfunStreamStatus = 'connected';
        log.info('Pump.fun Bitquery stream connected');
      },
      closed: () => {
        if (!workerState.stopped) workerState.pumpfunStreamStatus = 'reconnecting';
      },
    },
  });
  const unsubscribe = client.subscribe(
    { query: pumpfunSubscription },
    {
      next: (payload) => {
        for (const row of readPumpfunEvents(payload)) {
          const trade = isObject(row.Trade) ? row.Trade : {};
          const buy = isObject(trade.Buy) ? trade.Buy : {};
          const sell = isObject(trade.Sell) ? trade.Sell : {};
          const buyCurrency = isObject(buy.Currency) ? buy.Currency : {};
          const sellCurrency = isObject(sell.Currency) ? sell.Currency : {};
          const buyMint =
            typeof buyCurrency.MintAddress === 'string'
              ? buyCurrency.MintAddress
              : undefined;
          const sellMint =
            typeof sellCurrency.MintAddress === 'string'
              ? sellCurrency.MintAddress
              : undefined;
          const tokenAddress =
            buyMint && !quoteMints.has(buyMint)
              ? buyMint
              : sellMint && !quoteMints.has(sellMint)
                ? sellMint
                : undefined;
          const transaction = isObject(row.Transaction) ? row.Transaction : {};
          const block = isObject(row.Block) ? row.Block : {};
          if (!tokenAddress) continue;
          const event = {
            id:
              typeof transaction.Signature === 'string'
                ? transaction.Signature
                : undefined,
            platform: 'pumpfun',
            type: 'pumpfun_trade',
            side: 'observed',
            tokenAddress,
            trader: {
              wallet:
                typeof transaction.Signer === 'string'
                  ? transaction.Signer
                  : undefined,
            },
            chain: 'solana',
            ts: typeof block.Time === 'string' ? block.Time : undefined,
            usdValue:
              isObject(trade.Side) &&
              typeof trade.Side.AmountInUSD === 'number'
                ? String(trade.Side.AmountInUSD)
                : undefined,
          };
          void internalFetch('/internal/v1/alerts', {
            method: 'POST',
            body: JSON.stringify(event),
          }).catch((error: unknown) =>
            log.error(
              { errorType: error instanceof Error ? error.name : 'Error' },
              'Could not persist Pump.fun trade event',
            ),
          );
        }
      },
      error: (error) => {
        workerState.pumpfunStreamStatus = 'degraded';
        log.error(
          { errorType: error instanceof Error ? error.name : 'Error' },
          'Pump.fun stream error',
        );
      },
      complete: () => {
        if (!workerState.stopped) workerState.pumpfunStreamStatus = 'disconnected';
      },
    },
  );
  while (!workerState.stopped) await delay(1_000);
  unsubscribe();
  await client.dispose();
}
