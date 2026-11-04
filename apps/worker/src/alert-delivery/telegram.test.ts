import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getTelegramUpdates,
  isTelegramConfigured,
  pollTelegramLinkUpdates,
  sendTelegramMessage,
  TelegramDeliveryError,
} from './telegram.js';

afterEach(() => vi.unstubAllEnvs());

describe('app-managed Telegram transport', () => {
  it('posts private messages through the configured bot without logging identifiers', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'server-only-test-token');
    vi.stubEnv('TELEGRAM_BOT_USERNAME', 'SignalDeskTestBot');
    vi.stubEnv('WORKER_INGEST_TOKEN', 'worker-token');
    expect(isTelegramConfigured()).toBe(true);
    const fetcher = vi.fn<
      (input: URL | RequestInfo, init?: RequestInit) => Promise<Response>
    >();
    fetcher.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { message_id: 10 } })),
    );
    await expect(
      sendTelegramMessage(
        '12345',
        { template: 'combo_event', comboName: 'Holder + coin', eventType: 'qualified' },
        fetcher,
      ),
    ).resolves.toEqual({ providerMessageId: '10' });
    const [requestUrl, requestInit] = fetcher.mock.calls[0]!;
    expect(String(requestUrl)).toContain('/botserver-only-test-token/sendMessage');
    const body = JSON.parse(String(requestInit?.body)) as Record<string, unknown>;
    expect(body.chat_id).toBe('12345');
    expect(body.parse_mode).toBe('HTML');
    expect(body.text).toContain('<b>Holder + coin</b>\nQUALIFIED · SignalDesk');
  });

  it('treats a timeout as unknown rather than blindly retrying a possibly sent message', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'server-only-test-token');
    const fetcher = vi.fn(async () => new Response('temporary', { status: 503 }));
    await expect(
      sendTelegramMessage(
        '12345',
        { template: 'combo_event', comboName: 'Test', eventType: 'deactivated' },
        fetcher,
      ),
    ).rejects.toMatchObject<Partial<TelegramDeliveryError>>({
      code: 'TELEGRAM_PROVIDER_UNAVAILABLE',
      retryable: true,
    });
  });

  it('only accepts one-time link commands from a private chat', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'server-only-test-token');
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          result: [
            {
              update_id: 1,
              message: {
                text: '/start 12345678901234567890123456789012',
                chat: { id: -100, type: 'group' },
                from: { id: 456 },
              },
            },
            {
              update_id: 2,
              message: {
                text: '/start 12345678901234567890123456789012',
                chat: { id: 456, type: 'private' },
                from: { id: 456, username: 'person' },
              },
            },
          ],
        }),
      ),
    );
    const submit = vi.fn(async () => ({ ok: true }));
    const nextOffset = await pollTelegramLinkUpdates(null, fetcher, submit);
    expect(nextOffset).toBe(3);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith({
      startToken: '12345678901234567890123456789012',
      chatType: 'private',
      chatId: '456',
      telegramUserId: '456',
      username: 'person',
    });
  });

  it('does not poll if the bot is unconfigured', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    const fetcher = vi.fn();
    await expect(getTelegramUpdates(null, fetcher)).resolves.toEqual({
      updates: [],
      nextOffset: null,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
