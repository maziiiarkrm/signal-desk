import { createHash } from 'node:crypto';
import nodemailer, { type SendMailOptions } from 'nodemailer';
import { z } from 'zod';
import { renderEmail } from './messages.js';

export interface EmailSenderInput {
  to: string;
  idempotencyKey: string;
  payload: unknown;
}

export interface EmailSendResult {
  providerMessageId: string | null;
}

export class EmailDeliveryError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}

type GmailTransportOptions = {
  host: 'smtp.gmail.com';
  port: 465;
  secure: true;
  auth: { user: string; pass: string };
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
};

type GmailTransport = {
  sendMail: (message: SendMailOptions) => Promise<{ messageId?: string }>;
  close?: () => void;
};

type GmailTransportFactory = (options: GmailTransportOptions) => GmailTransport;

type EmailConfiguration =
  | { provider: 'http'; endpoint: string; token: string; from: string }
  | { provider: 'resend'; token: string; from: string }
  | { provider: 'gmail'; user: string; appPassword: string; from: string };

function getConfiguration(): EmailConfiguration | null {
  const provider = process.env.EMAIL_DELIVERY_PROVIDER?.trim().toLowerCase();
  const from = process.env.EMAIL_FROM_ADDRESS?.trim();
  if (!from) return null;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (provider === 'resend' || (!provider && resendKey))
    return resendKey ? { provider: 'resend', token: resendKey, from } : null;

  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, '');
  if (provider === 'gmail' || (!provider && (gmailUser || gmailAppPassword))) {
    if (!gmailUser || !gmailAppPassword) return null;
    return { provider: 'gmail', user: gmailUser, appPassword: gmailAppPassword, from };
  }
  if (provider && provider !== 'http') return null;

  const endpoint = process.env.EMAIL_DELIVERY_ENDPOINT?.trim();
  const token = process.env.EMAIL_DELIVERY_TOKEN?.trim();
  if (!endpoint || !token || !from) return null;
  try {
    const url = new URL(endpoint);
    if (
      url.protocol !== 'https:' &&
      !(process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname))
    )
      return null;
  } catch {
    return null;
  }
  return { provider: 'http', endpoint, token, from };
}

export function isEmailDeliveryConfigured() {
  return getConfiguration() !== null;
}

const providerResponseSchema = z
  .object({
    id: z.string().max(191).optional(),
    messageId: z.string().max(191).optional(),
  })
  .passthrough();

async function sendResendEmail(config: Extract<EmailConfiguration, { provider: 'resend' }>, input: EmailSenderInput, fetcher: typeof fetch): Promise<EmailSendResult> {
  const rendered = renderEmail(input.payload);
  // Hash the logical outbox key to meet Resend's 256-character limit while
  // preserving a stable identity across retries and ambiguous network failures.
  const idempotencyKey = `signaldesk-${createHash('sha256').update(input.idempotencyKey).digest('hex')}`;
  let response: Response;
  try {
    response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify({ from: config.from, to: [input.to], ...rendered }),
      redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new EmailDeliveryError('Resend could not be reached. The delivery will be retried with the same idempotency key.', 'RESEND_UNREACHABLE', true);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = z.object({ name: z.string().optional(), message: z.string().optional() }).safeParse(body);
    const name = parsed.success ? parsed.data.name : undefined;
    const message = parsed.success ? parsed.data.message?.toLowerCase() ?? '' : '';
    if (response.status === 401)
      throw new EmailDeliveryError('Resend rejected the API key. Check RESEND_API_KEY.', 'RESEND_AUTH_REJECTED', false);
    if (response.status === 403 && message.includes('only send testing emails'))
      throw new EmailDeliveryError('Resend’s test sender can email only your Resend account address. Verify a sending domain to email other recipients.', 'RESEND_TEST_RECIPIENT_REJECTED', false);
    if (response.status === 403 && message.includes('not verified'))
      throw new EmailDeliveryError('Verify your sending domain in Resend and use an EMAIL_FROM_ADDRESS on that domain.', 'RESEND_SENDER_NOT_VERIFIED', false);
    if (response.status === 409 && name === 'invalid_idempotent_request')
      throw new EmailDeliveryError('Resend rejected a changed payload for an existing delivery. The email was not automatically resent.', 'RESEND_IDEMPOTENCY_CONFLICT', false);
    if (response.status === 429 && ['daily_quota_exceeded', 'monthly_quota_exceeded'].includes(name ?? ''))
      throw new EmailDeliveryError('Resend’s email quota has been reached. Check account usage before requesting another email.', 'RESEND_QUOTA_EXCEEDED', false);
    const retryable = response.status === 429 || response.status >= 500 || (response.status === 409 && ['concurrent_idempotent_requests', 'resource_locked'].includes(name ?? ''));
    throw new EmailDeliveryError(retryable ? 'Resend is temporarily unavailable. Delivery will be retried.' : 'Resend rejected the email. Check your key permissions, sender domain, and recipient.', retryable ? 'RESEND_UNAVAILABLE' : 'RESEND_REJECTED', retryable);
  }
  const parsed = z.object({ id: z.string().min(1).max(191) }).safeParse(body);
  if (!parsed.success)
    throw new EmailDeliveryError('Resend accepted the request but did not return a valid message ID. Delivery will be checked by retrying the same request.', 'RESEND_RESPONSE_INVALID', true);
  return { providerMessageId: parsed.data.id };
}

export async function sendEmail(
  input: EmailSenderInput,
  fetcher: typeof fetch = fetch,
  gmailTransportFactory: GmailTransportFactory = (options) => nodemailer.createTransport(options),
): Promise<EmailSendResult> {
  const config = getConfiguration();
  if (!config)
    throw new EmailDeliveryError(
      'Email delivery is not configured.',
      'EMAIL_UNCONFIGURED',
      false,
  );
  if (config.provider === 'resend') return sendResendEmail(config, input, fetcher);
  const rendered = renderEmail(input.payload);
  if (config.provider === 'gmail') {
    const transport = gmailTransportFactory({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: config.user, pass: config.appPassword },
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    try {
      const messageId = createHash('sha256').update(input.idempotencyKey).digest('hex');
      const result = await transport.sendMail({
        from: {
          name:
            rendered.subject === 'Your Signal Desk verification code'
              ? 'Signal Desk Verification Code'
              : 'Signal Desk Alerts',
          address: config.from,
        },
        to: input.to,
        ...rendered,
        messageId: `<${messageId}@signal-desk.local>`,
        headers: { 'X-Idempotency-Key': input.idempotencyKey },
      });
      return { providerMessageId: result.messageId ?? null };
    } catch (error) {
      const responseCode =
        typeof error === 'object' && error !== null && 'responseCode' in error &&
        typeof error.responseCode === 'number'
          ? error.responseCode
          : null;
      const smtpCode =
        typeof error === 'object' && error !== null && 'code' in error &&
        typeof error.code === 'string'
          ? error.code
          : null;
      const retryable = responseCode !== null
        ? responseCode < 500
        : ['ECONNECTION', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ESOCKET'].includes(smtpCode ?? '');
      throw new EmailDeliveryError(
        'Gmail SMTP could not send the message.',
        retryable ? 'GMAIL_SMTP_UNAVAILABLE' : 'GMAIL_SMTP_REJECTED',
        retryable,
      );
    } finally {
      transport.close?.();
    }
  }

  let response: Response;
  try {
    response = await fetcher(config.endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.token}`,
        'content-type': 'application/json',
        'idempotency-key': input.idempotencyKey,
      },
      body: JSON.stringify({ from: config.from, to: input.to, ...rendered }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new EmailDeliveryError(
      'Email delivery endpoint could not be reached.',
      'EMAIL_PROVIDER_UNREACHABLE',
      true,
    );
  }
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw new EmailDeliveryError(
      'Email delivery endpoint rejected the message.',
      retryable ? 'EMAIL_PROVIDER_UNAVAILABLE' : 'EMAIL_PROVIDER_REJECTED',
      retryable,
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  const parsed = providerResponseSchema.safeParse(payload);
  return {
    providerMessageId: parsed.success
      ? parsed.data.messageId ?? parsed.data.id ?? null
      : null,
  };
}
