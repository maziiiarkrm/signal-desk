import { z } from 'zod';
import { internalFetch } from '../api-client.js';
import { renderTelegramMessage } from './messages.js';

const botResponseSchema = z.object({
  ok: z.boolean(),
  result: z.unknown().optional(),
  error_code: z.number().optional(),
});
const updateSchema = z.object({
  update_id: z.number().int().nonnegative(),
  message: z
    .object({
      text: z.string().optional(),
      chat: z.object({ id: z.union([z.number(), z.string()]), type: z.string() }),
      from: z
        .object({
          id: z.union([z.number(), z.string()]),
          username: z.string().nullable().optional(),
        })
        .optional(),
    })
    .optional(),
});
const updatesResponseSchema = z.object({
  ok: z.literal(true),
  result: z.array(updateSchema),
});

export class TelegramDeliveryError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'TelegramDeliveryError';
  }
}

function botToken() {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}

export function isTelegramConfigured() {
  return Boolean(
    botToken() &&
      process.env.TELEGRAM_BOT_USERNAME?.trim() &&
      process.env.WORKER_INGEST_TOKEN,
  );
}

async function telegramRequest(
  method: string,
  payload: unknown,
  fetcher: typeof fetch,
) {
  const token = botToken();
  if (!token)
    throw new TelegramDeliveryError(
      'Telegram delivery is not configured.',
      'TELEGRAM_UNCONFIGURED',
      false,
    );
  let response: Response;
  try {
    response = await fetcher(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    // A network timeout is ambiguous: Telegram may have accepted the message.
    // Do not automatically resend and risk duplicate user-facing messages.
    throw new TelegramDeliveryError(
      'Telegram delivery outcome could not be confirmed.',
      'TELEGRAM_RESULT_UNKNOWN',
      false,
    );
  }
  const body: unknown = await response.json().catch(() => null);
  const parsed = botResponseSchema.safeParse(body);
  if (!response.ok || !parsed.success || !parsed.data.ok) {
    const status = response.status;
    const retryable = status === 429 || status >= 500;
    throw new TelegramDeliveryError(
      'Telegram rejected the request.',
      retryable ? 'TELEGRAM_PROVIDER_UNAVAILABLE' : 'TELEGRAM_PROVIDER_REJECTED',
      retryable,
    );
  }
  return parsed.data.result;
}

export async function sendTelegramMessage(
  chatId: string,
  payload: unknown,
  fetcher: typeof fetch = fetch,
) {
  const result = await telegramRequest(
    'sendMessage',
    {
      chat_id: chatId,
      text: renderTelegramMessage(payload),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    },
    fetcher,
  );
  const messageId =
    typeof result === 'object' && result !== null && 'message_id' in result
      ? result.message_id
      : null;
  return { providerMessageId: typeof messageId === 'number' ? String(messageId) : null };
}

export async function getTelegramUpdates(
  offset: number | null,
  fetcher: typeof fetch = fetch,
) {
  const token = botToken();
  if (!token) return { updates: [], nextOffset: offset };
  const params = new URLSearchParams({
    timeout: '20',
    allowed_updates: JSON.stringify(['message']),
  });
  if (offset !== null) params.set('offset', String(offset));
  let response: Response;
  try {
    response = await fetcher(
      `https://api.telegram.org/bot${token}/getUpdates?${params.toString()}`,
      { signal: AbortSignal.timeout(30_000) },
    );
  } catch {
    throw new TelegramDeliveryError(
      'Telegram updates could not be fetched.',
      'TELEGRAM_POLL_FAILED',
      true,
    );
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok)
    throw new TelegramDeliveryError(
      'Telegram updates could not be fetched.',
      response.status >= 500 || response.status === 429
        ? 'TELEGRAM_POLL_FAILED'
        : 'TELEGRAM_POLL_REJECTED',
      response.status >= 500 || response.status === 429,
    );
  const parsed = updatesResponseSchema.safeParse(body);
  if (!parsed.success)
    throw new TelegramDeliveryError(
      'Telegram returned an invalid update response.',
      'TELEGRAM_RESPONSE_INVALID',
      false,
    );
  const nextOffset = parsed.data.result.reduce(
    (maximum, update) => Math.max(maximum, update.update_id + 1),
    offset ?? 0,
  );
  return { updates: parsed.data.result, nextOffset };
}

export type TelegramLinkSubmitter = (payload: {
  startToken: string;
  chatType: string;
  chatId: string;
  telegramUserId: string;
  username: string | null;
}) => Promise<{ ok: boolean }>;

export async function processTelegramStartUpdate(
  update: unknown,
  submitLink: TelegramLinkSubmitter = async (payload) =>
    internalFetch('/internal/v1/telegram/link', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
) {
  const parsed = updateSchema.safeParse(update);
  if (!parsed.success) return false;
  const message = parsed.data.message;
  if (!message || message.chat.type !== 'private' || !message.from) return false;
  const match = message.text?.match(/^\/start(?:@[A-Za-z0-9_]+)?\s+([A-Za-z0-9_-]{32,128})\s*$/);
  if (!match?.[1]) return false;
  const response = await submitLink({
      startToken: match[1],
      chatType: 'private',
      chatId: String(message.chat.id),
      telegramUserId: String(message.from.id),
      username: message.from.username ?? null,
  });
  return response.ok;
}

export async function pollTelegramLinkUpdates(
  offset: number | null,
  fetcher: typeof fetch = fetch,
  submitLink?: TelegramLinkSubmitter,
) {
  const { updates, nextOffset } = await getTelegramUpdates(offset, fetcher);
  for (const update of updates) {
    if (update.message?.text?.startsWith('/start'))
      await processTelegramStartUpdate(update, submitLink);
  }
  return nextOffset;
}
