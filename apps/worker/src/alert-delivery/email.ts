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

function getConfiguration() {
  const endpoint = process.env.EMAIL_DELIVERY_ENDPOINT?.trim();
  const token = process.env.EMAIL_DELIVERY_TOKEN?.trim();
  const from = process.env.EMAIL_FROM_ADDRESS?.trim();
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
  return { endpoint, token, from };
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
): Promise<EmailSendResult> {
  const config = getConfiguration();
  if (!config)
    throw new EmailDeliveryError(
      'Email delivery is not configured.',
      'EMAIL_UNCONFIGURED',
      false,
    );
  const rendered = renderEmail(input.payload);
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
