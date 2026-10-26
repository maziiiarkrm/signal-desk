import { z } from 'zod';
import { ProviderError, withRetry } from './provider-error.js';

// Unofficial API used by the pump.fun web frontend. No auth required but
// Cloudflare protection is in place — browser-like headers are needed.
const PUMPFUN_API_BASE = 'https://frontend-api-v3.pump.fun';

const pumpFunUserSchema = z
  .object({
    address: z.string(),
    userId: z.string().optional(),
    is_pump_user: z.boolean().optional(),
    is_banned: z.boolean().optional(),
    username: z.string().nullable().optional(),
    profile_image: z.string().nullable().optional(),
    bio: z.string().nullable().optional(),
    followers: z.number().nullable().optional(),
    following: z.number().nullable().optional(),
    x_username: z.string().nullable().optional(),
    canonical_svm_wallet: z.string().nullable().optional(),
    canonical_evm_wallet: z.string().nullable().optional(),
    kind: z.string().optional(),
  })
  .passthrough();

export type PumpFunUser = z.infer<typeof pumpFunUserSchema>;

function pumpFunHeaders() {
  return {
    accept: 'application/json',
    'content-type': 'application/json',
    origin: 'https://pump.fun',
    referer: 'https://pump.fun/',
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'x-pump-platform': 'web',
    'x-pump-source': 'WEB',
  };
}

async function pumpFunGet(path: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${PUMPFUN_API_BASE}${path}`, {
      headers: pumpFunHeaders(),
      signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    throw new ProviderError(
      timeout
        ? 'Pump.fun API request timed out.'
        : 'Pump.fun API could not be reached.',
      timeout ? 504 : 502,
    );
  }
  if (response.status === 403) {
    // Cloudflare challenge — non-retryable from a server context
    throw new ProviderError(
      'Pump.fun API returned 403 (Cloudflare challenge).',
      403,
      undefined,
      false,
    );
  }
  if (response.status === 404) {
    throw new ProviderError('Pump.fun resource not found.', 404, undefined, false);
  }
  if (!response.ok) {
    const retryAfter = response.headers.get('retry-after');
    const retryAfterMs = retryAfter ? Math.max(0, Number(retryAfter) * 1000) : undefined;
    throw new ProviderError(
      `Pump.fun API returned HTTP ${response.status}.`,
      response.status,
      response.status === 429 ? retryAfterMs : undefined,
    );
  }
  return response.json();
}

export async function searchPumpFunUsers(
  searchTerm: string,
  limit = 20,
  offset = 0,
): Promise<PumpFunUser[]> {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
    includeLabelledWallets: 'true',
    searchTerm,
  });
  const raw = await withRetry(() => pumpFunGet(`/users/search-v2?${params}`));
  const parsed = z.array(pumpFunUserSchema).safeParse(raw);
  if (!parsed.success)
    throw new ProviderError(
      'Pump.fun user search response did not match the expected schema.',
      502,
      undefined,
      false,
    );
  return parsed.data.filter((u) => !u.is_banned);
}

export async function getPumpFunUserByWallet(
  walletAddress: string,
): Promise<PumpFunUser | null> {
  try {
    const raw = await withRetry(() =>
      pumpFunGet(`/users/${encodeURIComponent(walletAddress)}`),
    );
    const parsed = pumpFunUserSchema.safeParse(raw);
    if (!parsed.success) return null;
    return parsed.data.is_banned ? null : parsed.data;
  } catch (error) {
    if (error instanceof ProviderError && (error.statusCode === 404 || error.statusCode === 403))
      return null;
    throw error;
  }
}
