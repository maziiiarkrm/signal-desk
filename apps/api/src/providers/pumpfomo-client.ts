import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { normalizeWatchlistAddress, normalizeImageUrl, type NormalizedProfile } from '@cti/shared';
import { ProviderError } from './provider-error.js';

export type TraderPlatform = 'fomo' | 'pumpfun';

const nullableString = z.string().nullable().optional();
const nullableNumber = z.number().finite().nullable().optional();
const fomoProfileSchema = z.object({
  id: nullableString,
  userHandle: z.string().trim().min(1),
  displayName: nullableString,
  profilePictureLink: nullableString,
  description: nullableString,
  address: nullableString,
  evmAddress: nullableString,
  twitter: nullableString,
  verified: z.boolean().nullable().optional(),
  followers: nullableNumber,
  numTrades: nullableNumber,
  totalVolume: nullableNumber,
  pnl24h: nullableNumber,
});
const pumpProfileSchema = z.object({
  userId: nullableString,
  address: z.string().trim().min(1),
  username: nullableString,
  profile_image: nullableString,
  bio: nullableString,
  x_username: nullableString,
  canonical_svm_wallet: nullableString,
  canonical_evm_wallet: nullableString,
  followers: nullableNumber,
});

export function isPumpFomoConfigured() {
  return Boolean(process.env.PUMPFOMO_API_KEY?.trim());
}

function walletAddress(network: 'solana' | 'robinhood', address: string | null | undefined) {
  if (!address) return null;
  try { return normalizeWatchlistAddress(network, address); }
  catch { return null; }
}

function avatarUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function normalizePumpFomoProfile(platform: TraderPlatform, row: unknown): NormalizedProfile | null {
  if (platform === 'fomo') {
    const parsed = fomoProfileSchema.safeParse(row);
    if (!parsed.success) return null;
    const user = parsed.data;
    return {
      platform, providerHandle: user.userHandle, externalId: user.id ?? null,
      displayName: user.displayName ?? null, avatarUrl: avatarUrl(user.profilePictureLink),
      bio: user.description ?? null, xHandle: user.twitter?.replace(/^@/, '') ?? null,
      verified: user.verified ?? null,
      wallets: { solana: walletAddress('solana', user.address), evm: walletAddress('robinhood', user.evmAddress) },
      stats: { followers: user.followers ?? null, trades: user.numTrades ?? null, volumeUsd: user.totalVolume ?? null, pnl24hUsd: user.pnl24h ?? null },
    };
  }
  const parsed = pumpProfileSchema.safeParse(row);
  if (!parsed.success) return null;
  const user = parsed.data;
  return {
    platform, providerHandle: user.username?.trim() || user.address, externalId: user.userId || user.address,
    displayName: user.username ?? null, avatarUrl: avatarUrl(user.profile_image),
    bio: user.bio ?? null, xHandle: user.x_username?.replace(/^@/, '') ?? null, verified: null,
    wallets: {
      solana: walletAddress('solana', user.canonical_svm_wallet) ?? walletAddress('solana', user.address),
      evm: walletAddress('robinhood', user.canonical_evm_wallet) ?? walletAddress('robinhood', user.address),
    },
    stats: { followers: user.followers ?? null },
  };
}

// Both platforms share one free key's 2 req/s allowance. Pace request starts
// across lookups, but bound the queue so a burst cannot hang the web proxy.
let nextRequestAt = 0;
async function reserveRequest() {
  const now = Date.now();
  const waitMs = Math.max(0, nextRequestAt - now);
  if (waitMs > 5_000)
    throw new ProviderError('Trader lookup is busy. Please try again in a few seconds.', 429, 1_000, false);
  nextRequestAt = Math.max(now, nextRequestAt) + 500;
  if (waitMs) await delay(waitMs);
}

function retryAfterMs(value: string | null) {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

async function getData(path: string, platform: TraderPlatform, fetcher: typeof fetch = fetch): Promise<unknown> {
  const key = process.env.PUMPFOMO_API_KEY?.trim();
  if (!key)
    throw new ProviderError('Configure PUMPFOMO_API_KEY with read:fomo and read:pump scopes to search Trader profiles.', 503, undefined, false);
  await reserveRequest();
  let response: Response;
  try {
    response = await fetcher(`https://api.pumpfomo.com${path}`, {
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    const timeout = error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name);
    throw new ProviderError(timeout ? 'PumpFomo Trader lookup timed out. Please try again.' : 'PumpFomo could not be reached.', timeout ? 504 : 502, undefined, false);
  }
  if (!response.ok) {
    const scope = platform === 'fomo' ? 'read:fomo' : 'read:pump';
    const message = response.status === 401 ? 'PumpFomo rejected PUMPFOMO_API_KEY. Check that the key is active.'
      : response.status === 403 ? `PumpFomo denied access. Check that your key includes ${scope}.`
      : response.status === 402 ? 'PumpFomo credits are exhausted. Check your account usage.'
      : response.status === 404 ? 'Trader profile not found.'
      : response.status === 429 ? 'PumpFomo rate limit reached. Please wait before trying again.'
      : response.status === 503 ? 'PumpFomo’s upstream provider is temporarily unavailable. Please try again later.'
      : response.status === 400 ? 'PumpFomo could not accept this Trader search or identifier.'
      : 'PumpFomo returned an unsuccessful response. Please try again later.';
    throw new ProviderError(message, response.status >= 500 ? 502 : response.status, retryAfterMs(response.headers.get('retry-after')), false);
  }
  let body: unknown;
  try { body = await response.json(); }
  catch { throw new ProviderError('PumpFomo returned invalid JSON.', 502, undefined, false); }
  const envelope = z.object({ data: z.unknown() }).refine((value) => 'data' in value).safeParse(body);
  if (!envelope.success)
    throw new ProviderError('PumpFomo returned an invalid response.', 502, undefined, false);
  return envelope.data.data;
}

export async function getPumpFomoCoin(mint: string, fetcher: typeof fetch = fetch) {
  const address = normalizeWatchlistAddress('solana', mint);
  let data: unknown;
  try { data = await getData(`/v1/pump/coins/${encodeURIComponent(address)}`, 'pumpfun', fetcher); }
  catch (error) {
    if (error instanceof ProviderError && error.statusCode === 404) return null;
    throw error;
  }
  if (data === null) return null;
  const parsed = z.object({
    mint: z.string(), name: nullableString, symbol: nullableString, image_uri: nullableString,
    chain_id: nullableString,
  }).safeParse(data);
  if (!parsed.success || parsed.data.mint !== address ||
    (parsed.data.chain_id && !parsed.data.chain_id.startsWith('solana:') && parsed.data.chain_id !== 'solana'))
    throw new ProviderError('PumpFomo returned metadata for an invalid or different coin.', 502, undefined, false);
  const coin = parsed.data;
  const image = normalizeImageUrl(coin.image_uri);
  return {
    name: coin.name?.trim().slice(0, 191) || null,
    symbol: coin.symbol?.trim().slice(0, 64) || null,
    imageUrl: image && image.length <= 2048 ? image : null,
  };
}

export async function searchPumpFomoProfiles(platform: TraderPlatform, query: string): Promise<NormalizedProfile[]> {
  const term = z.string().trim().min(1).max(platform === 'fomo' ? 30 : 64).parse(query.trim().replace(/^@/, ''));
  const params = new URLSearchParams({ q: term });
  const data = await getData(platform === 'fomo' ? `/v1/fomo/search?${params}` : `/v1/pump/search/users?${params}`, platform);
  const parsed = (platform === 'fomo' ? z.object({ users: z.array(z.unknown()) }).transform((value) => value.users) : z.array(z.unknown())).safeParse(data);
  if (!parsed.success)
    throw new ProviderError('PumpFomo search response did not match the expected schema.', 502, undefined, false);
  const profiles = parsed.data.map((row) => normalizePumpFomoProfile(platform, row)).filter((profile) => profile !== null);
  if (parsed.data.length && !profiles.length)
    throw new ProviderError('PumpFomo search returned invalid Trader profiles.', 502, undefined, false);
  const seen = new Set<string>();
  const uniqueProfiles = profiles.filter((profile) => {
    const id = profile.externalId || profile.providerHandle.toLowerCase();
    if (seen.has(id)) return false;
    seen.add(id); return true;
  });
  // Upstream search also returns fuzzy suggestions. Do not present those as
  // matches when the user entered a complete handle or wallet address.
  const foldedTerm = term.toLowerCase();
  const isWalletQuery = platform === 'pumpfun' && Boolean(walletAddress('solana', term) || walletAddress('robinhood', term));
  const walletMatches = (address: string | null | undefined, exact: boolean) => {
    if (!address) return false;
    const value = address.startsWith('0x') ? address.toLowerCase() : address;
    const queryValue = address.startsWith('0x') ? foldedTerm : term;
    return exact ? value === queryValue : value.includes(queryValue);
  };
  const exactMatches = uniqueProfiles.filter((profile) => isWalletQuery
    ? walletMatches(profile.wallets?.solana, true) || walletMatches(profile.wallets?.evm, true)
    : profile.providerHandle.trim().replace(/^@/, '').toLowerCase() === foldedTerm,
  );
  if (exactMatches.length || isWalletQuery) return exactMatches.slice(0, 20);
  return uniqueProfiles.filter((profile) =>
    (platform === 'pumpfun' && walletAddress('solana', profile.providerHandle)
      ? walletMatches(profile.providerHandle, false)
      : profile.providerHandle.toLowerCase().includes(foldedTerm)) ||
    profile.displayName?.toLowerCase().includes(foldedTerm) ||
    (platform === 'pumpfun' && (walletMatches(profile.wallets?.solana, false) || walletMatches(profile.wallets?.evm, false))),
  ).slice(0, 20);
}

export async function getPumpFomoProfile(platform: TraderPlatform, identifier: string): Promise<NormalizedProfile | null> {
  const value = identifier.trim().replace(/^@/, '');
  if (platform === 'fomo') z.string().regex(/^[A-Za-z0-9_.]{1,32}$/, 'Enter a FOMO Trader handle.').parse(value);
  else if (!z.string().uuid().safeParse(value).success && !walletAddress('solana', value) && !walletAddress('robinhood', value))
    throw new ProviderError('Load a Pump.fun profile using its returned user ID or wallet address.', 400, undefined, false);
  let data: unknown;
  try { data = await getData(`/v1/${platform === 'fomo' ? 'fomo' : 'pump'}/users/${encodeURIComponent(value)}`, platform); }
  catch (error) {
    if (error instanceof ProviderError && error.statusCode === 404) return null;
    throw error;
  }
  if (data === null) return null;
  const profile = normalizePumpFomoProfile(platform, data);
  if (!profile)
    throw new ProviderError('PumpFomo profile response did not match the expected schema.', 502, undefined, false);
  return profile;
}
