/**
 * Identity resolution service.
 *
 * Accepts a raw X handle, normalizes it, searches indexed IdentityEvidence
 * records for an exact normalized-handle match, and then queries the configured
 * trading-platform provider when no DB record exists.
 *
 * Match rules
 * ─────────────────────────────────────────────────────────────────────────────
 * - Only exact normalized-handle matches are accepted.
 * - A match via display-name similarity alone is never returned.
 * - All evidence rows are preserved, including conflicting ones.
 * - The result type explicitly distinguishes no-match from provider failure
 *   so callers can surface the correct UI state.
 *
 * Evidence status values
 * ─────────────────────────────────────────────────────────────────────────────
 * platform-linked     Provider explicitly maps the FOMO handle to this X handle.
 * cross-linked        Two provider records independently point to the same handle.
 * user-submitted      User asserted the link without cryptographic proof.
 * ownership-verified  Reserved; requires a supported crypto-verification flow.
 *                     This status is NEVER assigned by this module.
 * unverified          Handle appears in provider data but confidence is low.
 *
 * X API note: broad X-account discovery (bio, follower counts, verification)
 * requires X_API_BEARER_TOKEN. Without it, metadata that the trading platform
 * already supplies (handle, avatar) is returned; X-only fields remain absent.
 */

import { PrismaClient } from '@prisma/client';
import {
  FomoProvider,
  ProviderError,
  isFomoConfigured,
} from './providers/fomo.js';

// ── Evidence status constants ─────────────────────────────────────────────────

export const EvidenceStatus = {
  PLATFORM_LINKED: 'platform-linked',
  CROSS_LINKED: 'cross-linked',
  USER_SUBMITTED: 'user-submitted',
  OWNERSHIP_VERIFIED: 'ownership-verified',
  UNVERIFIED: 'unverified',
} as const;

export type EvidenceStatus = (typeof EvidenceStatus)[keyof typeof EvidenceStatus];

// ── Handle normalization ──────────────────────────────────────────────────────

/** Strip leading @, trim whitespace, lowercase. */
export function normalizeXHandle(raw: string): string {
  return raw.replace(/^@/, '').trim().toLowerCase();
}

// ── Result types ──────────────────────────────────────────────────────────────

export interface ResolvedProfile {
  id: string;
  platform: string;
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  wallets: { id: string; chain: string; address: string; normalizedAddress: string }[];
}

export interface ResolvedEvidence {
  id: string;
  profileId: string;
  xHandle: string;
  normalizedXHandle: string;
  source: string;
  evidenceType: string;
  confidence: string | null;
  evidenceUrl: string | null;
  observedAt: Date;
}

export type IdentityResolutionResult =
  | {
      status: 'found';
      handle: string;
      normalizedHandle: string;
      profiles: ResolvedProfile[];
      evidence: ResolvedEvidence[];
      /** true when the result was freshly fetched from a provider (not cached). */
      fromProvider: boolean;
    }
  | {
      status: 'not_found';
      handle: string;
      normalizedHandle: string;
    }
  | {
      status: 'provider_error';
      handle: string;
      normalizedHandle: string;
      /** HTTP status code or internal error code as a string. */
      code: string;
      message: string;
    }
  | {
      status: 'unconfigured';
      handle: string;
      normalizedHandle: string;
      message: string;
    };

// ── Resolution logic ──────────────────────────────────────────────────────────

/**
 * Resolve an X handle to one or more trading-platform profiles.
 *
 * Step 1: exact normalized-handle lookup in the local IdentityEvidence table.
 * Step 2: if no DB hits, query the FOMO provider and persist any matches.
 *
 * Conflicting evidence rows (e.g. two providers disagreeing) are returned as-is
 * and labelled with their source so the caller can inspect them.
 */
export async function resolveXHandle(
  rawHandle: string,
  prisma: PrismaClient,
): Promise<IdentityResolutionResult> {
  const normalizedHandle = normalizeXHandle(rawHandle);
  if (!normalizedHandle) {
    return { status: 'not_found', handle: rawHandle, normalizedHandle };
  }

  // ── Step 1: DB lookup ─────────────────────────────────────────────────────
  const dbEvidence = await prisma.identityEvidence.findMany({
    where: { normalizedXHandle: normalizedHandle },
    orderBy: { observedAt: 'desc' },
    include: {
      profile: { include: { wallets: true } },
    },
  });

  if (dbEvidence.length > 0) {
    const profileMap = new Map<string, ResolvedProfile>();
    for (const row of dbEvidence) {
      const p = row.profile;
      if (!profileMap.has(p.id)) {
        profileMap.set(p.id, {
          id: p.id,
          platform: p.platform,
          handle: p.handle,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl,
          wallets: row.profile.wallets,
        });
      }
    }
    return {
      status: 'found',
      handle: rawHandle,
      normalizedHandle,
      profiles: [...profileMap.values()],
      evidence: dbEvidence.map(evidenceToResult),
      fromProvider: false,
    };
  }

  // ── Step 2: provider lookup ───────────────────────────────────────────────
  if (!isFomoConfigured()) {
    return {
      status: 'unconfigured',
      handle: rawHandle,
      normalizedHandle,
      message:
        'No indexed profiles found for this handle. ' +
        'Configure FOMO_API_KEY to search provider records. ' +
        (process.env.X_API_BEARER_TOKEN
          ? ''
          : 'X_API_BEARER_TOKEN is also absent; X-only metadata (bio, verification) is unavailable.'),
    };
  }

  try {
    const candidates = await FomoProvider.searchProfile!(normalizedHandle);
    const matched: ResolvedProfile[] = [];
    const newEvidence: ResolvedEvidence[] = [];

    for (const candidate of candidates) {
      const providerXHandle = candidate.xHandle;
      // Only accept if provider explicitly reports this exact X handle.
      // Display-name similarity is never sufficient.
      if (
        !providerXHandle ||
        providerXHandle.toLowerCase() !== normalizedHandle
      ) {
        continue;
      }

      const profile = await prisma.traderProfile.upsert({
        where: {
          platform_handle: {
            platform: candidate.platform,
            handle: candidate.providerHandle,
          },
        },
        update: {
          ...(candidate.displayName != null
            ? { displayName: candidate.displayName }
            : {}),
          ...(candidate.avatarUrl != null
            ? { avatarUrl: candidate.avatarUrl }
            : {}),
        },
        create: {
          platform: candidate.platform,
          handle: candidate.providerHandle,
          externalProfileId: candidate.externalId ?? null,
          displayName: candidate.displayName ?? null,
          avatarUrl: candidate.avatarUrl ?? null,
        },
        include: { wallets: true },
      });

      const sourceRecordId = `${candidate.externalId ?? candidate.providerHandle}:${normalizedHandle}`;
      const evidence = await prisma.identityEvidence.upsert({
        where: {
          source_sourceRecordId: { source: 'fomo-profile', sourceRecordId },
        },
        update: {
          xHandle: providerXHandle,
          normalizedXHandle: normalizedHandle,
          observedAt: new Date(),
        },
        create: {
          profileId: profile.id,
          xHandle: providerXHandle,
          normalizedXHandle: normalizedHandle,
          source: 'fomo-profile',
          evidenceType: EvidenceStatus.PLATFORM_LINKED,
          sourceRecordId,
          evidenceUrl: `https://x.com/${encodeURIComponent(providerXHandle)}`,
          confidence: 0.9,
        },
      });

      matched.push({
        id: profile.id,
        platform: profile.platform,
        handle: profile.handle,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        wallets: profile.wallets,
      });
      newEvidence.push(evidenceToResult(evidence));
    }

    if (matched.length > 0) {
      return {
        status: 'found',
        handle: rawHandle,
        normalizedHandle,
        profiles: matched,
        evidence: newEvidence,
        fromProvider: true,
      };
    }

    return { status: 'not_found', handle: rawHandle, normalizedHandle };
  } catch (error) {
    if (error instanceof ProviderError) {
      return {
        status: 'provider_error',
        handle: rawHandle,
        normalizedHandle,
        code: String(error.statusCode),
        message: error.message,
      };
    }
    throw error;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function evidenceToResult(
  row: {
    id: string;
    profileId: string;
    xHandle: string;
    normalizedXHandle: string;
    source: string;
    evidenceType: string;
    confidence: { toString(): string } | null;
    evidenceUrl: string | null;
    observedAt: Date;
  },
): ResolvedEvidence {
  return {
    id: row.id,
    profileId: row.profileId,
    xHandle: row.xHandle,
    normalizedXHandle: row.normalizedXHandle,
    source: row.source,
    evidenceType: row.evidenceType,
    confidence: row.confidence?.toString() ?? null,
    evidenceUrl: row.evidenceUrl,
    observedAt: row.observedAt,
  };
}
