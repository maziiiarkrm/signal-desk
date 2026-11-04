import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailDeliveryError, isEmailDeliveryConfigured, sendEmail } from './email.js';

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => vi.stubEnv('RESEND_API_KEY', ''));

describe('Resend email adapter', () => {
  const input = { to: 'person@example.test', idempotencyKey: 'workspace:email:verification', payload: { template: 'email_verification', verificationCode: '00421873' } };
  beforeEach(() => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'resend');
    vi.stubEnv('RESEND_API_KEY', 're_server_only_test');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'SignalDesk <onboarding@resend.dev>');
  });

  it('posts rendered email to Resend over HTTPS with a stable, bounded idempotency key', async () => {
    const fetcher = vi.fn(async () => Response.json({ id: 'resend-message-1' }));
    expect(isEmailDeliveryConfigured()).toBe(true);
    expect(await sendEmail(input, fetcher)).toEqual({ providerMessageId: 'resend-message-1' });
    expect(fetcher).toHaveBeenCalledWith('https://api.resend.com/emails', expect.objectContaining({
      method: 'POST', redirect: 'error', headers: expect.objectContaining({ authorization: 'Bearer re_server_only_test', 'idempotency-key': expect.stringMatching(/^signaldesk-[a-f0-9]{64}$/) }),
      body: expect.stringContaining('00421873'), signal: expect.any(AbortSignal),
    }));
    const options = vi.mocked(fetcher).mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(options[1].body))).toMatchObject({ from: 'SignalDesk <onboarding@resend.dev>', to: ['person@example.test'], subject: 'Your Signal Desk verification code', html: expect.any(String), text: expect.any(String) });
  });

  it('uses the same request identity and body after an ambiguous network failure', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('private-key-in-error')).mockResolvedValueOnce(Response.json({ id: 'resend-message-1' }));
    await expect(sendEmail(input, fetcher)).rejects.toMatchObject({ code: 'RESEND_UNREACHABLE', retryable: true });
    await sendEmail(input, fetcher);
    expect(fetcher.mock.calls[0]?.[1].headers).toEqual(fetcher.mock.calls[1]?.[1].headers);
    expect(fetcher.mock.calls[0]?.[1].body).toEqual(fetcher.mock.calls[1]?.[1].body);
  });

  it.each([
    [401, 'validation_error', 'invalid key re_server_only_test', 'RESEND_AUTH_REJECTED', false],
    [403, 'validation_error', 'You can only send testing emails to your own email address (private@example.test).', 'RESEND_TEST_RECIPIENT_REJECTED', false],
    [403, 'validation_error', 'The example.test domain is not verified.', 'RESEND_SENDER_NOT_VERIFIED', false],
    [409, 'invalid_idempotent_request', 'body changed', 'RESEND_IDEMPOTENCY_CONFLICT', false],
    [409, 'concurrent_idempotent_requests', 'in progress', 'RESEND_UNAVAILABLE', true],
    [429, 'rate_limit_exceeded', 'rate limit', 'RESEND_UNAVAILABLE', true],
    [429, 'daily_quota_exceeded', 'quota', 'RESEND_QUOTA_EXCEEDED', false],
    [503, 'service_unavailable', 'unavailable', 'RESEND_UNAVAILABLE', true],
  ] as const)('classifies HTTP %i/%s without exposing provider response details', async (status, name, message, code, retryable) => {
    const fetcher = vi.fn(async () => Response.json({ name, message }, { status }));
    try { await sendEmail(input, fetcher); throw new Error('Expected failure'); }
    catch (error) {
      expect(error).toMatchObject({ code, retryable });
      expect((error as Error).message).not.toContain('re_server_only_test');
      expect((error as Error).message).not.toContain('private@example.test');
    }
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not mark invalid success responses as delivered', async () => {
    await expect(sendEmail(input, vi.fn(async () => Response.json({})))).rejects.toMatchObject({ code: 'RESEND_RESPONSE_INVALID', retryable: true });
  });

  it('does not fall back to another sender when the selected Resend key is missing', () => {
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('GMAIL_USER', 'sender@gmail.com');
    vi.stubEnv('GMAIL_APP_PASSWORD', 'gmail-password');
    expect(isEmailDeliveryConfigured()).toBe(false);
  });
});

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
