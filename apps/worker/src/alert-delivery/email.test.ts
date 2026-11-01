import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmailDeliveryError, isEmailDeliveryConfigured, sendEmail } from './email.js';

afterEach(() => vi.unstubAllEnvs());

describe('provider-neutral email adapter', () => {
  it('stays disabled until endpoint, token, and sender are configured', () => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'http');
    vi.stubEnv('EMAIL_DELIVERY_ENDPOINT', '');
    vi.stubEnv('EMAIL_DELIVERY_TOKEN', '');
    vi.stubEnv('EMAIL_FROM_ADDRESS', '');
    vi.stubEnv('GMAIL_USER', '');
    vi.stubEnv('GMAIL_APP_PASSWORD', '');
    expect(isEmailDeliveryConfigured()).toBe(false);
  });

  it('sends rendered content with a stable idempotency key', async () => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'http');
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
      expect(body.subject).toContain('verification code');
      return new Response(JSON.stringify({ id: 'message-1' }), { status: 202 });
    });
    const result = await sendEmail(
      {
        to: 'person@example.test',
        idempotencyKey: 'user:email:event',
        payload: {
          template: 'email_verification',
          verificationCode: '00421873',
        },
      },
      fetcher,
    );
    expect(result.providerMessageId).toBe('message-1');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('classifies provider rate limits as retryable without exposing response bodies', async () => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'http');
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

  it('sends through Gmail SMTP using an App Password', async () => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'gmail');
    vi.stubEnv('GMAIL_USER', 'sender@gmail.com');
    vi.stubEnv('GMAIL_APP_PASSWORD', 'abcd efgh ijkl mnop');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'sender@gmail.com');

    let sentMessage: Record<string, unknown> | undefined;
    const fetcher = vi.fn();
    const result = await sendEmail(
      {
        to: 'person@example.test',
        idempotencyKey: 'user:email:event',
        payload: {
          template: 'email_verification',
          verificationCode: '00421873',
        },
      },
      fetcher,
      (options) => {
        expect(options).toMatchObject({
          host: 'smtp.gmail.com',
          port: 465,
          secure: true,
          auth: { user: 'sender@gmail.com', pass: 'abcdefghijklmnop' },
        });
        return {
          sendMail: async (message) => {
            sentMessage = message as unknown as Record<string, unknown>;
            return { messageId: 'gmail-message-id' };
          },
          close: vi.fn(),
        };
      },
    );

    expect(isEmailDeliveryConfigured()).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
    expect(sentMessage).toMatchObject({
      from: {
        name: 'Signal Desk Verification Code',
        address: 'sender@gmail.com',
      },
      to: 'person@example.test',
      subject: 'Your Signal Desk verification code',
      text: expect.stringContaining('00421873'),
      headers: { 'X-Idempotency-Key': 'user:email:event' },
    });
    expect(result.providerMessageId).toBe('gmail-message-id');
  });
});
