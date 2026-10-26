import { z } from 'zod';
import { Prisma, type PrismaClient } from '@prisma/client';
import { normalizeWalletAddress } from '@cti/shared';
import { getFomoDossier, isFomoConfigured } from '../providers/fomo-client.js';
import { ProviderError } from '../providers/provider-error.js';
import { ApiError } from '../errors.js';

const balancesSchema = z
  .object({
    holdings: z
      .array(
        z
          .object({
            token: z
              .object({
                address: z.string(),
                networkId: z.number().nullable().optional(),
                symbol: z.string().nullable().optional(),
              })
              .passthrough(),
            amount: z.number(),
            costBasisUsd: z.number().nullable().optional(),
            valueUsd: z.number().nullable().optional(),
            realizedPnlUsd: z.number().nullable().optional(),
            unrealizedPnlUsd: z.number().nullable().optional(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

export async function findTraderProfile(
  prisma: PrismaClient,
  identifier: string,
  platform?: string,
) {
  identifier = z.string().trim().min(1).max(128).parse(identifier);
  const parsedId = z.string().uuid().safeParse(identifier);
  if (parsedId.success)
    return prisma.traderProfile.findUnique({
      where: { id: parsedId.data },
      include: {
        wallets: true,
        evidence: {
          orderBy: { observedAt: 'desc' },
          take: 25,
          include: { xProfile: true },
        },
      },
    });
  const matches = await prisma.traderProfile.findMany({
    where: { handle: identifier, ...(platform ? { platform } : {}) },
    take: 2,
    include: {
      wallets: true,
      evidence: {
        orderBy: { observedAt: 'desc' },
        take: 25,
        include: { xProfile: true },
      },
    },
  });
  if (matches.length > 1)
    throw new ApiError(
      'AMBIGUOUS_PROFILE',
      409,
      'Multiple platform profiles share this handle. Supply a profile UUID or platform.',
    );
  if (matches[0]) return matches[0];
  if ((!platform || platform === 'fomo') && isFomoConfigured()) {
    const dossier = await getFomoDossier(identifier);
    const profileId = await persistDossier(prisma, dossier);
    return prisma.traderProfile.findUnique({
      where: { id: profileId },
      include: {
        wallets: true,
        evidence: {
          orderBy: { observedAt: 'desc' },
          take: 25,
          include: { xProfile: true },
        },
      },
    });
  }
  return null;
}

export async function persistDossier(
  prisma: PrismaClient,
  dossier: Awaited<ReturnType<typeof getFomoDossier>>,
) {
  const profile = dossier.profile;
  const traderProfile = await prisma.traderProfile.upsert({
    where: { platform_handle: { platform: 'fomo', handle: profile.handle } },
    update: {
      ...(profile.displayName != null
        ? { displayName: profile.displayName }
        : {}),
      ...(profile.bio != null ? { bio: profile.bio } : {}),
      ...(profile.avatarUrl != null ? { avatarUrl: profile.avatarUrl } : {}),
      ...(profile.verified != null ? { verified: profile.verified } : {}),
      ...(profile.fomoUserId != null
        ? { externalProfileId: profile.fomoUserId }
        : {}),
      ...(dossier.sourceTimestamp
        ? { sourceUpdatedAt: dossier.sourceTimestamp }
        : {}),
    },
    create: {
      platform: 'fomo',
      handle: profile.handle,
      externalProfileId: profile.fomoUserId ?? null,
      displayName: profile.displayName ?? null,
      bio: profile.bio ?? null,
      avatarUrl: profile.avatarUrl ?? null,
      verified: profile.verified ?? null,
      sourceUpdatedAt: dossier.sourceTimestamp,
    },
  });
  if (profile.twitter) {
    const xHandle = profile.twitter.replace(/^@/, '');
    const sourceRecordId = `${profile.fomoUserId ?? profile.handle}:${xHandle.toLowerCase()}`;
    await prisma.identityEvidence.upsert({
      where: {
        source_sourceRecordId: { source: 'fomo-profile', sourceRecordId },
      },
      update: {
        xHandle,
        normalizedXHandle: xHandle.toLowerCase(),
        observedAt: new Date(),
      },
      create: {
        profileId: traderProfile.id,
        xHandle,
        normalizedXHandle: xHandle.toLowerCase(),
        source: 'fomo-profile',
        evidenceType: 'provider-reported-social-handle',
        sourceRecordId,
        evidenceUrl: `https://x.com/${encodeURIComponent(xHandle)}`,
      },
    });
  }
  const walletRows = new Map<string, { id: string; address: string }>();
  for (const address of Object.values(profile.wallets ?? {})) {
    if (!address) continue;
    const chain = address.startsWith('0x') ? 'evm' : 'solana';
    const normalizedAddress = normalizeWalletAddress(chain, address);
    const wallet = await prisma.wallet.upsert({
      where: { chain_normalizedAddress: { chain, normalizedAddress } },
      update: { address, platform: 'fomo', profileId: traderProfile.id },
      create: {
        address,
        normalizedAddress,
        chain,
        platform: 'fomo',
        profileId: traderProfile.id,
      },
    });
    walletRows.set(chain, { id: wallet.id, address: wallet.address });
  }
  const balances = balancesSchema.safeParse(dossier.balances);
  const observedAt = dossier.sourceTimestamp ?? new Date();
  for (const holding of balances.success
    ? (balances.data.holdings ?? [])
    : []) {
    const networkId = holding.token.networkId;
    const chain =
      networkId === 1399811149
        ? 'solana'
        : networkId !== undefined &&
            networkId !== null &&
            [1, 56, 8453, 143, 4663, 5042].includes(networkId)
          ? 'evm'
          : undefined;
    const wallet = chain ? walletRows.get(chain) : undefined;
    if (!chain || !wallet || !Number.isFinite(holding.amount)) continue;
    const walletAddress = normalizeWalletAddress(chain, wallet.address);
    await prisma.positionSnapshot.upsert({
      where: {
        walletId_tokenAddress_observedAt: {
          walletId: wallet.id,
          tokenAddress: holding.token.address,
          observedAt,
        },
      },
      update: {},
      create: {
        walletId: wallet.id,
        traderProfileId: traderProfile.id,
        walletAddress,
        platform: 'fomo',
        tokenAddress: holding.token.address,
        tokenSymbol: holding.token.symbol ?? null,
        quantity: holding.amount,
        costBasis: holding.costBasisUsd ?? null,
        markValue: holding.valueUsd ?? null,
        realizedPnl: holding.realizedPnlUsd ?? null,
        unrealizedPnl: holding.unrealizedPnlUsd ?? null,
        observedAt,
        sourceTimestamp: dossier.sourceTimestamp,
        dataMode: 'polled',
      },
    });
    if (
      holding.realizedPnlUsd !== undefined ||
      holding.unrealizedPnlUsd !== undefined
    ) {
      await prisma.pnlSnapshot.create({
        data: {
          walletAddress,
          tokenAddress: holding.token.address,
          platform: 'fomo',
          period: 'provider-position',
          realizedPnl: holding.realizedPnlUsd ?? null,
          unrealizedPnl: holding.unrealizedPnlUsd ?? null,
          pnlBasis: 'provider-reported',
          observedAt,
        },
      });
    }
  }
  return traderProfile.id;
}

export async function persistWalletResolution(
  prisma: PrismaClient,
  value: unknown,
) {
  const parsed = z
    .object({
      address: z.string(),
      chainKey: z.string().optional(),
      user: z
        .object({
          handle: z.string(),
          displayName: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .passthrough()
    .safeParse(value);
  if (!parsed.success)
    throw new ProviderError(
      'FOMO wallet resolution did not match the expected schema.',
    );
  let profileId: string | undefined;
  if (parsed.data.user?.handle) {
    const dossier = await getFomoDossier(parsed.data.user.handle);
    profileId = await persistDossier(prisma, dossier);
  }
  const chain =
    parsed.data.chainKey?.toLowerCase().includes('evm') ||
    parsed.data.address.startsWith('0x')
      ? 'evm'
      : 'solana';
  const normalizedAddress = normalizeWalletAddress(chain, parsed.data.address);
  await prisma.wallet.upsert({
    where: { chain_normalizedAddress: { chain, normalizedAddress } },
    update: {
      address: parsed.data.address,
      platform: 'fomo',
      ...(profileId ? { profileId } : {}),
    },
    create: {
      address: parsed.data.address,
      normalizedAddress,
      chain,
      platform: 'fomo',
      profileId: profileId ?? null,
    },
  });
  return {
    handle: parsed.data.user?.handle ?? null,
    chain,
    normalizedAddress,
  };
}

export async function persistFomoTrades(
  prisma: PrismaClient,
  rows: unknown[],
  wallets: { solana?: string | null; evm?: string | null },
  traderProfileId?: string,
  sourceTimestamp?: Date | null,
) {
  let inserted = 0;
  for (const value of rows) {
    const row = z
      .object({
        id: z.string(),
        side: z.string(),
        token: z
          .object({
            address: z.string().nullable(),
            networkId: z.number().nullable().optional(),
          })
          .passthrough(),
        usdValue: z.number().nullable().optional(),
        in: z
          .object({
            address: z.string().nullable().optional(),
            humanAmount: z.number().nullable(),
          })
          .passthrough()
          .optional(),
        out: z
          .object({
            address: z.string().nullable().optional(),
            humanAmount: z.number().nullable(),
          })
          .passthrough()
          .optional(),
        createdAt: z.string().nullable().optional(),
      })
      .passthrough()
      .safeParse(value);
    if (!row.success || !row.data.token.address || !row.data.createdAt)
      continue;
    const networkId = row.data.token.networkId;
    const chain =
      networkId === 1399811149
        ? 'solana'
        : networkId !== undefined &&
            networkId !== null &&
            [1, 56, 8453, 143, 4663, 5042].includes(networkId)
          ? 'evm'
          : undefined;
    const address =
      chain === 'solana'
        ? wallets.solana
        : chain === 'evm'
          ? wallets.evm
          : null;
    if (!chain || !address) continue;
    const normalizedAddress = normalizeWalletAddress(chain, address);
    const wallet = await prisma.wallet.upsert({
      where: { chain_normalizedAddress: { chain, normalizedAddress } },
      update: { profileId: traderProfileId ?? undefined },
      create: {
        address,
        normalizedAddress,
        chain,
        platform: 'fomo',
        profileId: traderProfileId ?? null,
      },
    });
    const tradedAt = new Date(row.data.createdAt);
    if (!Number.isFinite(tradedAt.getTime())) continue;
    const amount =
      row.data.in?.address === row.data.token.address
        ? row.data.in.humanAmount
        : row.data.out?.address === row.data.token.address
          ? row.data.out.humanAmount
          : undefined;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0)
      continue;
    const price =
      row.data.usdValue !== null &&
      row.data.usdValue !== undefined &&
      amount > 0
        ? row.data.usdValue / amount
        : null;
    const externalId = `fomo:${row.data.id}`;
    const existing = await prisma.trade.findUnique({ where: { externalId } });
    await prisma.trade.upsert({
      where: { externalId },
      update: {},
      create: {
        externalId,
        provider: 'fomo',
        providerTradeId: row.data.id,
        chain,
        walletId: wallet.id,
        traderProfileId: traderProfileId ?? null,
        walletAddress: wallet.normalizedAddress,
        platform: 'fomo',
        tokenAddress: row.data.token.address,
        side: row.data.side,
        amount,
        price,
        tradedAt,
        sourceTimestamp: sourceTimestamp ?? tradedAt,
        dataMode: 'historical',
      },
    });
    if (!existing) inserted += 1;
  }
  return inserted;
}

// Re-export Prisma.Decimal for callers that need decimal arithmetic
export { Prisma };
