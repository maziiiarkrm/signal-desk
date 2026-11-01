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
  | { provider: 'gmail'; user: string; appPassword: string; from: string };

function getConfiguration(): EmailConfiguration | null {
  const provider = process.env.EMAIL_DELIVERY_PROVIDER?.trim().toLowerCase();
  const from = process.env.EMAIL_FROM_ADDRESS?.trim();
  if (!from) return null;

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
