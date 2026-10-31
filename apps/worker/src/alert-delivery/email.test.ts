import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmailDeliveryError, isEmailDeliveryConfigured, sendEmail } from './email.js';

afterEach(() => vi.unstubAllEnvs());

describe('provider-neutral email adapter', () => {
  it('stays disabled until endpoint, token, and sender are configured', () => {
    vi.stubEnv('EMAIL_DELIVERY_ENDPOINT', '');
    vi.stubEnv('EMAIL_DELIVERY_TOKEN', '');
    vi.stubEnv('EMAIL_FROM_ADDRESS', '');
    expect(isEmailDeliveryConfigured()).toBe(false);
  });

  it('sends rendered content with a stable idempotency key', async () => {
    vi.stubEnv('EMAIL_DELIVERY_ENDPOINT', 'https://mailer.example.test/send');
    vi.stubEnv('EMAIL_DELIVERY_TOKEN', 'server-only-test-token');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'alerts@example.test');
    const fetcher = vi.fn(async (_input: URL | RequestInfo, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('idempotency-key')).toBe('user:email:event');
      expect(new Headers(init?.headers).get('authorization')).toBe(
        'Bearer server-only-test-token',
      );
      const body = JSON.parse(String(init?.body)) as Record<string, string>;
      expect(body.to).toBe('person@example.test');
      expect(body.subject).toContain('Verify');
      return new Response(JSON.stringify({ id: 'message-1' }), { status: 202 });
    });
    const result = await sendEmail(
      {
        to: 'person@example.test',
        idempotencyKey: 'user:email:event',
        payload: {
          template: 'email_verification',
          verificationUrl: 'https://app.example/verify-email#token',
        },
      },
      fetcher,
    );
    expect(result.providerMessageId).toBe('message-1');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('classifies provider rate limits as retryable without exposing response bodies', async () => {
    vi.stubEnv('EMAIL_DELIVERY_ENDPOINT', 'https://mailer.example.test/send');
    vi.stubEnv('EMAIL_DELIVERY_TOKEN', 'server-only-test-token');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'alerts@example.test');
    const fetcher = vi.fn(async () => new Response('sensitive body', { status: 429 }));
    await expect(
      sendEmail(
        {
          to: 'person@example.test',
          idempotencyKey: 'event-key',
          payload: { template: 'combo_event', comboName: 'Test', eventType: 'qualified' },
        },
        fetcher,
      ),
    ).rejects.toMatchObject<Partial<EmailDeliveryError>>({
      code: 'EMAIL_PROVIDER_UNAVAILABLE',
      retryable: true,
    });
  });
});
