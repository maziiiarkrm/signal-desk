import type { FastifyBaseLogger } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workerState } from '../state.js';
import { EmailDeliveryError } from './email.js';
import { runDeliveryCycle, type DeliveryWorkerDependencies } from './worker.js';

const job = {
  id: 'b2d8706f-5cc1-40da-9bb2-c8e79f87b827',
  attemptNumber: 1,
  channel: 'email' as const,
  payload: { template: 'combo_event' },
  recipient: 'holder@example.test',
  idempotencyKey: 'stable-delivery-key',
};

const log = {
  warn: vi.fn(),
  error: vi.fn(),
} as unknown as FastifyBaseLogger;

afterEach(() => {
  vi.unstubAllEnvs();
  workerState.alertDeliveryStatus = 'idle';
});

describe('alert delivery worker', () => {
  it('uses bounded API retries for transient channel failures', async () => {
    vi.stubEnv('EMAIL_DELIVERY_ENDPOINT', 'https://mail.example.test/send');
    vi.stubEnv('EMAIL_DELIVERY_TOKEN', 'server-only');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'alerts@example.test');
    const completed = vi.fn(async () => {});
    const dependencies: DeliveryWorkerDependencies = {
      claim: vi.fn(async (channels) => {
        expect(channels).toEqual(['email']);
        return [job];
      }),
      send: vi.fn(async () => {
        throw new EmailDeliveryError('unavailable', 'EMAIL_PROVIDER_UNAVAILABLE', true);
      }),
      complete: completed,
      pollTelegram: vi.fn(async (offset) => offset),
      wait: vi.fn(async () => {}),
    };
    const result = await runDeliveryCycle(log, dependencies);
    expect(result.processed).toBe(1);
    expect(completed).toHaveBeenCalledWith(
      job,
      'retryable_failure',
      'EMAIL_PROVIDER_UNAVAILABLE',
    );
  });

  it('does not claim or lose outbox events when no delivery transport is configured', async () => {
    vi.stubEnv('EMAIL_DELIVERY_ENDPOINT', '');
    vi.stubEnv('EMAIL_DELIVERY_TOKEN', '');
    vi.stubEnv('EMAIL_FROM_ADDRESS', '');
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    const claim = vi.fn(async () => [job]);
    const dependencies: DeliveryWorkerDependencies = {
      claim,
      send: vi.fn(async () => ({ providerMessageId: null })),
      complete: vi.fn(async () => {}),
      pollTelegram: vi.fn(async (offset) => offset),
      wait: vi.fn(async () => {}),
    };
    const result = await runDeliveryCycle(log, dependencies);
    expect(result.processed).toBe(0);
    expect(claim).not.toHaveBeenCalled();
    expect(workerState.alertDeliveryStatus).toBe('waiting-for-credentials');
  });
});
