import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import { internalFetch } from '../api-client.js';
import { workerState } from '../state.js';
import { EmailDeliveryError, isEmailDeliveryConfigured, sendEmail } from './email.js';
import {
  getTelegramUpdates,
  isTelegramConfigured,
  processTelegramStartUpdate,
  sendTelegramMessage,
  TelegramDeliveryError,
} from './telegram.js';

const jobsSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().uuid(),
      attemptNumber: z.number().int().positive(),
      channel: z.enum(['email', 'telegram']),
      payload: z.record(z.string(), z.unknown()),
      recipient: z.string().min(1),
      idempotencyKey: z.string().min(1),
    }),
  ),
});

interface DeliveryJob {
  id: string;
  attemptNumber: number;
  channel: 'email' | 'telegram';
  payload: unknown;
  recipient: string;
  idempotencyKey: string;
}

export interface DeliveryWorkerDependencies {
  claim: (channels: Array<'email' | 'telegram'>) => Promise<DeliveryJob[]>;
  send: (job: DeliveryJob) => Promise<{ providerMessageId: string | null }>;
  complete: (
    job: DeliveryJob,
    outcome: 'delivered' | 'retryable_failure' | 'permanent_failure',
    errorCode?: string,
    providerMessageId?: string | null,
  ) => Promise<void>;
  pollTelegram: (offset: number | null) => Promise<number | null>;
  wait: (milliseconds: number) => Promise<void>;
}

const defaultDependencies: DeliveryWorkerDependencies = {
  async claim(channels) {
    const query = new URLSearchParams({ channels: channels.join(','), limit: '25' });
    const response = await internalFetch(
      `/internal/v1/delivery/outbox?${query.toString()}`,
    );
    return jobsSchema.parse(await response.json()).data;
  },
  async send(job) {
    return job.channel === 'email'
      ? sendEmail({
          to: job.recipient,
          idempotencyKey: job.idempotencyKey,
          payload: job.payload,
        })
      : sendTelegramMessage(job.recipient, job.payload);
  },
  async complete(job, outcome, errorCode, providerMessageId) {
    await internalFetch(`/internal/v1/delivery/outbox/${job.id}/result`, {
      method: 'POST',
      body: JSON.stringify({
        attemptNumber: job.attemptNumber,
        outcome,
        errorCode: errorCode ?? null,
        providerMessageId: providerMessageId ?? null,
      }),
    });
  },
  async pollTelegram(offset) {
    const { updates, nextOffset } = await getTelegramUpdates(offset);
    for (const update of updates) {
      try {
        await processTelegramStartUpdate(update);
      } catch {
        // Do not log update bodies or Telegram identifiers. Unconsumed challenges
        // remain safe to replay because the API consumes them only once.
      }
    }
    return nextOffset;
  },
  wait: (milliseconds) => delay(milliseconds),
};

export async function runDeliveryCycle(
  log: FastifyBaseLogger,
  dependencies: DeliveryWorkerDependencies = defaultDependencies,
  telegramOffset: number | null = null,
) {
  const channels: Array<'email' | 'telegram'> = [];
  if (isEmailDeliveryConfigured()) channels.push('email');
  if (isTelegramConfigured()) channels.push('telegram');
  if (!channels.length) {
    workerState.alertDeliveryStatus = 'waiting-for-credentials';
    return { processed: 0, telegramOffset };
  }

  workerState.alertDeliveryStatus = 'running';
  let nextOffset = telegramOffset;
  if (channels.includes('telegram')) {
    try {
      nextOffset = await dependencies.pollTelegram(telegramOffset);
    } catch (error) {
      log.warn(
        { errorType: error instanceof Error ? error.name : 'Error' },
        'Telegram link update poll failed',
      );
    }
  }

  let jobs: DeliveryJob[];
  try {
    jobs = await dependencies.claim(channels);
  } catch (error) {
    workerState.alertDeliveryStatus = 'degraded';
    log.error(
      { errorType: error instanceof Error ? error.name : 'Error' },
      'Could not claim alert delivery jobs',
    );
    return { processed: 0, telegramOffset: nextOffset };
  }

  let processed = 0;
  for (const job of jobs) {
    try {
      const result = await dependencies.send(job);
      await dependencies.complete(
        job,
        'delivered',
        undefined,
        result.providerMessageId,
      );
    } catch (error) {
      const retryable =
        error instanceof EmailDeliveryError ||
        error instanceof TelegramDeliveryError
          ? error.retryable
          : true;
      const errorCode =
        error instanceof EmailDeliveryError ||
        error instanceof TelegramDeliveryError
          ? error.code
          : 'DELIVERY_PROVIDER_ERROR';
      try {
        await dependencies.complete(
          job,
          retryable ? 'retryable_failure' : 'permanent_failure',
          errorCode,
        );
      } catch (ackError) {
        log.error(
          { errorType: ackError instanceof Error ? ackError.name : 'Error' },
          'Could not record alert delivery result',
        );
      }
    }
    processed += 1;
  }
  workerState.alertDeliveryStatus = jobs.length ? 'idle' : 'waiting-for-events';
  return { processed, telegramOffset: nextOffset };
}

export async function startAlertDeliveryLoop(log: FastifyBaseLogger) {
  let telegramOffset: number | null = null;
  const interval = Math.max(
    1_000,
    Number(process.env.ALERT_DELIVERY_INTERVAL_MS ?? 10_000) || 10_000,
  );
  while (!workerState.stopped) {
    const result = await runDeliveryCycle(log, defaultDependencies, telegramOffset);
    telegramOffset = result.telegramOffset;
    await delay(interval);
  }
}
