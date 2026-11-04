import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { ProviderError, withRetry } from './provider-error.js';

export const traderSummarySchema = z
  .object({
    fomoUserId: z.string().optional(),
    handle: z.string(),
    displayName: z.string().nullable().optional(),
    twitter: z.string().nullable().optional(),
    avatarUrl: z.string().url().nullable().optional(),
    verified: z.boolean().nullable().optional(),
    followers: z.number().nullable().optional(),
    following: z.number().nullable().optional(),
    swapCount: z.number().nullable().optional(),
    numTrades: z.number().nullable().optional(),
    totalVolumeUsd: z.number().nullable().optional(),
    pnl24hUsd: z.number().nullable().optional(),
    wallets: z
      .object({ solana: z.string().nullable().optional(), evm: z.string().nullable().optional() })
      .nullable().optional(),
  })
  .passthrough();

const dossierSchema = z
  .object({
    handle: z.string(),
    profile: traderSummarySchema.extend({
      bio: z.string().nullable().optional(),
      createdAt: z.string().nullable().optional(),
    }),
    balances: z.unknown().nullable().optional(),
    positions: z.array(z.unknown()).nullable().optional(),
    partial: z.boolean().optional(),
    sources: z.array(z.unknown()).optional(),
  })
  .passthrough();

function parseList(data: unknown, label: string) {
  const parsed = z.array(z.unknown()).safeParse(data);
  if (!parsed.success)
    throw new ProviderError(
      `FOMO ${label} response did not match the expected schema.`,
      502,
      undefined,
      false,
    );
  return parsed.data;
}

export function isFomoConfigured() {
  return Boolean(process.env.FOMO_API_KEY?.trim());
}

function retryAfterMilliseconds(value: string | null) {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

// Support both flat provider bodies and the standard { data, meta } envelope.
export async function fomoGetEnvelope(path: string) {
  const key = process.env.FOMO_API_KEY?.trim();
  if (!key) throw new ProviderError('Configure a fomoapi.io FOMO_API_KEY to search Trader profiles.', 503, undefined, false);
  const requestId = randomUUID();
  const base = (
    process.env.FOMO_API_BASE_URL || 'https://api.fomoapi.io'
  ).replace(/\/$/, '');
  return withRetry(
    async () => {
      let response: Response;
      try {
        response = await fetch(`${base}${path}`, {
          headers: {
            authorization: `Bearer ${key}`,
            accept: 'application/json',
            'x-request-id': requestId,
          },
          redirect: 'error',
          signal: AbortSignal.timeout(5_000),
        });
      } catch (error) {
        const timeout = error instanceof Error && error.name === 'TimeoutError';
        throw new ProviderError(
          timeout
            ? 'FOMO provider request timed out.'
            : 'FOMO provider could not be reached.',
          timeout ? 504 : 502,
          undefined,
          false,
        );
      }
      if (!response.ok) {
        const retryAfter = retryAfterMilliseconds(
          response.headers.get('retry-after'),
        );
        throw new ProviderError(
          `FOMO provider returned HTTP ${response.status}.`,
          response.status,
          response.status === 429 || response.status === 503 ? retryAfter : undefined,
        );
      }
      const body: unknown = await response.json();
      if (typeof body !== 'object' || body === null || Array.isArray(body))
        throw new ProviderError(
          'FOMO provider returned an invalid response.',
          502,
          undefined,
          false,
        );
      const raw = body as Record<string, unknown>;
      const envelopeData = raw.data;
      const data =
        typeof envelopeData === 'object' && envelopeData !== null
          ? (envelopeData as Record<string, unknown>)
          : raw;
      const envelopeMeta =
        typeof raw.meta === 'object' && raw.meta !== null && !Array.isArray(raw.meta)
          ? (raw.meta as Record<string, unknown>)
          : raw;
      return {
        data,
        meta: {
          capturedAt:
            typeof envelopeMeta.capturedAt === 'string'
              ? envelopeMeta.capturedAt
              : undefined,
          nextCursor:
            typeof envelopeMeta.nextCursor === 'string'
              ? envelopeMeta.nextCursor
              : envelopeMeta.nextCursor === null
                ? null
                : undefined,
        },
      };
    },
    3,
    600,
  );
}

async function fomoGet(path: string): Promise<Record<string, unknown>> {
  return (await fomoGetEnvelope(path)).data;
}

// fomoapi.io uses different field names than what our schema expects; map them here.
function normalizeTraderFields(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    ...raw,
    fomoUserId: raw.userId ?? raw.fomoUserId,
    avatarUrl: raw.profilePictureLink || raw.avatar || raw.avatarUrl || null,
    bio: raw.description ?? raw.bio,
    handle: raw.handle ?? raw.userHandle,
    numTrades: typeof raw.trades === 'number' ? raw.trades : raw.numTrades,
    pnl24hUsd: raw.pnl24hUsd ?? (typeof raw.pnl === 'object' && raw.pnl !== null ? (raw.pnl as Record<string, unknown>)['24h'] : undefined),
    totalVolumeUsd: raw.volumeUsd ?? raw.totalVolumeUsd,
  };
}

export async function searchFomoTraders(query: string) {
  const params = new URLSearchParams({ q: query.trim().replace(/^@/, ''), type: 'traders', limit: '20' });
  const data = await fomoGet(`/v2/search?${params}`);
  const result = z
    .object({
      results: z.array(z.unknown()).optional(),
      traders: z.array(z.unknown()).optional(),
    })
    .passthrough()
    .safeParse(data);
  const rows = result.success
    ? (result.data.results ?? result.data.traders)
    : undefined;
  if (!rows)
    throw new ProviderError(
      'FOMO search response did not match the expected schema.',
      502,
      undefined,
      false,
    );
  return rows.flatMap((r) => {
    if (typeof r !== 'object' || r === null) return [];
    if ('type' in r && r.type !== 'trader') return [];
    const parsed = traderSummarySchema.safeParse(
      normalizeTraderFields(r as Record<string, unknown>),
    );
    return parsed.success ? [parsed.data] : [];
  });
}

export async function getFomoTrader(handle: string) {
  const identifier = handle.trim().replace(/^@/, '');
  const path = z.string().uuid().safeParse(identifier).success ? 'id/' : '';
  const data = await fomoGet(`/v2/users/${path}${encodeURIComponent(identifier)}`);
  const result = traderSummarySchema
    .extend({
      bio: z.string().nullable().optional(),
      createdAt: z.string().nullable().optional(),
      stats: z.record(z.unknown()).optional(),
    })
    .safeParse(normalizeTraderFields(data));
  if (!result.success)
    throw new ProviderError(
      'FOMO profile response did not match the expected schema.',
      502,
      undefined,
      false,
    );
  return result.data;
}

export async function getFomoDossier(handle: string) {
  const [profileEnvelope, balancesEnvelope] = await Promise.all([
    fomoGetEnvelope(`/v2/users/${encodeURIComponent(handle)}`),
    fomoGetEnvelope(`/v2/users/${encodeURIComponent(handle)}/balances`),
  ]);
  const profileData = profileEnvelope.data;
  const balancesData = balancesEnvelope.data;
  const profileRecord =
    typeof profileData.profile === 'object' && profileData.profile !== null
      ? (profileData.profile as Record<string, unknown>)
      : profileData;
  const parsed = dossierSchema.safeParse({
    handle,
    profile: normalizeTraderFields(profileRecord),
    balances:
      typeof balancesData.balances === 'object' && balancesData.balances !== null
        ? balancesData.balances
        : balancesData,
    positions: Array.isArray(profileData.positions)
      ? profileData.positions
      : null,
    partial: typeof profileData.partial === 'boolean' ? profileData.partial : false,
    sources: Array.isArray(profileData.sources) ? profileData.sources : [],
  });
  if (!parsed.success)
    throw new ProviderError(
      'FOMO dossier response did not match the expected schema.',
      502,
      undefined,
      false,
    );
  return {
    ...parsed.data,
    sourceTimestamp:
      balancesEnvelope.meta?.capturedAt
        ? new Date(balancesEnvelope.meta.capturedAt)
        : profileEnvelope.meta?.capturedAt
          ? new Date(profileEnvelope.meta.capturedAt)
          : null,
  };
}

export async function getFomoPositions(
  handle: string,
  limit = 50,
  cursor?: string,
) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  const data = await fomoGet(
    `/v2/users/${encodeURIComponent(handle)}/positions?${params}`,
  );
  return parseList(data.trades, 'positions');
}

export async function getFomoTradePage(
  handle: string,
  limit = 50,
  cursor?: string,
) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  const envelope = await fomoGetEnvelope(
    `/v2/users/${encodeURIComponent(handle)}/positions?${params}`,
  );
  // The positions endpoint may return a bare trade list or a named list field.
  const responseData = envelope.data as unknown;
  const rows = z.array(z.unknown()).safeParse(
    Array.isArray(responseData)
      ? responseData
      : envelope.data.swaps ?? envelope.data.trades ?? [],
  );
  if (!rows.success)
    throw new ProviderError(
      'FOMO historical swaps response did not match the expected schema.',
      502,
      undefined,
      false,
    );
  return {
    rows: rows.data,
    nextCursor: envelope.meta?.nextCursor ?? null,
    sourceTimestamp: envelope.meta?.capturedAt
      ? new Date(envelope.meta.capturedAt)
      : null,
  };
}

export async function getFomoWalletTradePage(
  address: string,
  limit = 50,
  cursor?: string,
) {
  const resolveData = await fomoGet(
    `/v2/wallets/owner/${encodeURIComponent(address)}`,
  );
  // fomoapi.io returns handle at the top level, not nested in user.handle
  const nestedUser =
    typeof resolveData.user === 'object' && resolveData.user !== null
      ? (resolveData.user as Record<string, unknown>)
      : null;
  const handle =
    typeof resolveData.handle === 'string'
      ? resolveData.handle
      : typeof nestedUser?.handle === 'string'
        ? nestedUser.handle
        : null;

  if (!handle) {
    return { address, handle: null, rows: [], nextCursor: null, sourceTimestamp: null };
  }

  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  const envelope = await fomoGetEnvelope(
    `/v2/users/${encodeURIComponent(handle)}/swaps?${params}`,
  );
  const responseData = envelope.data as unknown;
  const rows = z.array(z.unknown()).safeParse(
    Array.isArray(responseData)
      ? responseData
      : envelope.data.swaps ?? envelope.data.trades ?? [],
  );
  if (!rows.success)
    throw new ProviderError(
      'FOMO wallet history response did not match the expected schema.',
      502,
      undefined,
      false,
    );
  return {
    address,
    handle,
    rows: rows.data,
    nextCursor: envelope.meta?.nextCursor ?? null,
    sourceTimestamp: envelope.meta?.capturedAt
      ? new Date(envelope.meta.capturedAt)
      : null,
  };
}

export async function getFomoLeaderboard(window: string, limit = 50) {
  const params = new URLSearchParams({ limit: String(limit) });
  const data = await fomoGet(
    `/v2/leaderboard/${encodeURIComponent(window)}?${params}`,
  );
  return parseList(data.traders, 'leaderboard');
}

export async function getFomoAlerts(limit = 50, cursor?: string) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  const data = await fomoGet(`/v2/alerts?${params}`);
  return parseList(data.alerts, 'alerts');
}

export async function resolveFomoWallet(address: string) {
  const data = await fomoGet(`/v2/wallets/owner/${encodeURIComponent(address)}`);
  // Normalize to the shape persistWalletResolution expects:
  // { address, chainKey?, user: { handle, displayName? } | null }
  return {
    address: typeof data.address === 'string' ? data.address : address,
    chainKey: typeof data.chain === 'string' ? data.chain : undefined,
    user: typeof data.handle === 'string' ? { handle: data.handle } : null,
  };
}
