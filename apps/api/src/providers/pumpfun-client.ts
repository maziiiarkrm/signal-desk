import { z } from 'zod';
import { ProviderError, withRetry } from './provider-error.js';

const API_BASE_URL = 'https://api.pump.fun/v1';
const API_HOSTS = new Set(['api.pump.fun', 'api-devnet.pump.fun']);
const MIN_REQUEST_INTERVAL_MS = 500;
let scheduledThrough = 0;
let rateLimitQueue: Promise<void> = Promise.resolve();

async function waitForRateSlot() {
  let release!: () => void;
  const previous = rateLimitQueue;
  rateLimitQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  const now = Date.now();
  const startsAt = Math.max(now, scheduledThrough);
  scheduledThrough = startsAt + MIN_REQUEST_INTERVAL_MS;
  try {
    if (startsAt > now)
      await new Promise((resolve) => setTimeout(resolve, startsAt - now));
  } finally {
    release();
  }
}

const pumpFunUserSchema = z
  .object({
    address: z.string(),
    userId: z.string().optional(),
    is_pump_user: z.boolean().optional(),
    is_banned: z.boolean().optional(),
    username: z.string().nullable().optional(),
    profile_image: z.string().nullable().optional(),
    header_image_url: z.string().nullable().optional(),
    bio: z.string().nullable().optional(),
    followers: z.number().nullable().optional(),
    following: z.number().nullable().optional(),
    x_username: z.string().nullable().optional(),
    canonical_svm_wallet: z.string().nullable().optional(),
    canonical_evm_wallet: z.string().nullable().optional(),
    wallet_label: z.string().nullable().optional(),
    kind: z.string().optional(),
  })
  .passthrough();

const pumpFunTradeSchema = z.object({
  tx: z.string(),
  isBuy: z.boolean(),
  timestamp: z.string().nullable(),
  amountUsd: z.number().nullable(),
  baseAmount: z.number().nullable(),
  priceUsd: z.number().nullable(),
  mint: z.string(),
  chainId: z.number().nullable(),
  walletAddress: z.string(),
  slotIndexId: z.string(),
  amountSol: z.number().nullable(),
}).passthrough();

const pumpFunTradePageSchema = z.object({
  trades: z.array(pumpFunTradeSchema),
  coins: z.array(z.object({
    mint: z.string(),
    chainId: z.number().nullable(),
    name: z.string().nullable().optional(),
    symbol: z.string().nullable().optional(),
  }).passthrough()).optional(),
  nextCursor: z.string().nullable().optional(),
}).passthrough();

const pumpFunPositionSchema = z.object({
  coinMint: z.string(),
  walletAddress: z.string().nullable().optional(),
  amountHeld: z.number(),
  costBasisUsd: z.number().nullable().optional(),
  valueUsd: z.number().nullable().optional(),
  realizedPnlUsd: z.number().nullable().optional(),
  pnlUsd: z.number().nullable().optional(),
  updatedAt: z.string().nullable().optional(),
}).passthrough();

const pumpFunPositionsResponseSchema = z.object({
  positions: z.array(pumpFunPositionSchema),
}).passthrough();

export type PumpFunUser = z.infer<typeof pumpFunUserSchema>;
export type PumpFunApiTrade = z.infer<typeof pumpFunTradeSchema>;
export type PumpFunApiTradePage = z.infer<typeof pumpFunTradePageSchema>;
export type PumpFunApiPosition = z.infer<typeof pumpFunPositionSchema>;

export function isPumpFunApiConfigured() {
  return Boolean(process.env.PUMP_API_KEY?.trim());
}

function apiBase() {
  const value = process.env.PUMP_API_BASE_URL?.trim() || API_BASE_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ProviderError('Pump.fun API base URL is invalid.', 503, undefined, false);
  }
  if (url.protocol !== 'https:' || !API_HOSTS.has(url.hostname))
    throw new ProviderError(
      'Pump.fun API base URL must use an official HTTPS endpoint.',
      503,
      undefined,
      false,
    );
  return url.toString().replace(/\/$/, '');
}

function retryAfterMs(response: Response, payload: unknown) {
  if (typeof payload === 'object' && payload !== null && 'retryAfterMs' in payload) {
    const value = Number(payload.retryAfterMs);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  const value = response.headers.get('retry-after');
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function postponeRequests(delayMs: number | undefined) {
  if (delayMs === undefined) return;
  scheduledThrough = Math.max(scheduledThrough, Date.now() + delayMs);
}

async function pumpFunGet(path: string, fetcher: typeof fetch = fetch): Promise<unknown> {
  const apiKey = process.env.PUMP_API_KEY?.trim();
  if (!apiKey)
    throw new ProviderError(
      'PUMP_API_KEY is not configured. Pump.fun Developer API access requires an approved key.',
      503,
      undefined,
      false,
    );
  const base = apiBase();
  return withRetry(async () => {
    await waitForRateSlot();
    let response: Response;
    try {
      response = await fetcher(`${base}${path.startsWith('/') ? path : `/${path}`}`, {
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
      });
    } catch (error) {
      const timeout = error instanceof Error && error.name === 'TimeoutError';
      throw new ProviderError(
        timeout ? 'Pump.fun Developer API request timed out.' : 'Pump.fun Developer API could not be reached.',
        timeout ? 504 : 502,
      );
    }
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const retryDelay = retryAfterMs(response, payload);
      if (response.status === 429 || response.status === 503)
        postponeRequests(retryDelay);
      const errorCode =
        typeof payload === 'object' && payload !== null && 'error' in payload &&
        typeof payload.error === 'string'
          ? payload.error
          : null;
      throw new ProviderError(
        `Pump.fun Developer API returned HTTP ${response.status}${errorCode ? ` (${errorCode})` : ''}.`,
        response.status,
        retryDelay,
        response.status === 429 || response.status >= 500,
      );
    }
    return payload;
  }, 3, 500);
}

export async function searchPumpFunUsers(
  searchTerm: string,
  limit = 20,
  offset = 0,
  fetcher: typeof fetch = fetch,
): Promise<PumpFunUser[]> {
  const params = new URLSearchParams({
    searchTerm,
    offset: String(Math.max(0, offset)),
    limit: String(Math.min(100, Math.max(1, limit))),
    includeLabelledWallets: 'true',
  });
  const raw = await pumpFunGet(`/users/search-v2?${params}`, fetcher);
  const parsed = z.array(pumpFunUserSchema).safeParse(raw);
  if (!parsed.success)
    throw new ProviderError(
      'Pump.fun profile search response did not match the documented schema.',
      502,
      undefined,
      false,
    );
  return parsed.data.filter((user) => !user.is_banned);
}

export async function getPumpFunUserByWallet(
  identifier: string,
  fetcher: typeof fetch = fetch,
): Promise<PumpFunUser | null> {
  try {
    const raw = await pumpFunGet(`/users/${encodeURIComponent(identifier)}`, fetcher);
    const parsed = pumpFunUserSchema.safeParse(raw);
    if (!parsed.success)
      throw new ProviderError(
        'Pump.fun profile response did not match the documented schema.',
        502,
        undefined,
        false,
      );
    return parsed.data.is_banned ? null : parsed.data;
  } catch (error) {
    if (error instanceof ProviderError && error.statusCode === 404) return null;
    throw error;
  }
}

export async function getPumpFunUserTrades(
  identifier: string,
  options: { limit?: number; cursor?: string | null; mint?: string } = {},
  fetcher: typeof fetch = fetch,
): Promise<PumpFunApiTradePage> {
  const params = new URLSearchParams({
    limit: String(Math.min(200, Math.max(1, options.limit ?? 50))),
  });
  if (options.cursor) params.set('cursor', options.cursor);
  if (options.mint) params.set('mint', options.mint);
  const raw = await pumpFunGet(
    `/user-trades/${encodeURIComponent(identifier)}?${params}`,
    fetcher,
  );
  const parsed = pumpFunTradePageSchema.safeParse(raw);
  if (!parsed.success)
    throw new ProviderError(
      'Pump.fun trade response did not match the documented schema.',
      502,
      undefined,
      false,
    );
  return parsed.data;
}

export async function getPumpFunUserPositions(
  identifier: string,
  mints: string[],
  fetcher: typeof fetch = fetch,
): Promise<PumpFunApiPosition[]> {
  if (!mints.length || mints.length > 200)
    throw new ProviderError('Pump.fun positions require between 1 and 200 mints.', 400, undefined, false);
  const params = new URLSearchParams({ mints: mints.join(',') });
  const raw = await pumpFunGet(
    `/user-positions/${encodeURIComponent(identifier)}?${params}`,
    fetcher,
  );
  const parsed = pumpFunPositionsResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ProviderError(
      'Pump.fun positions response did not match the documented schema.',
      502,
      undefined,
      false,
    );
  return parsed.data.positions;
}
