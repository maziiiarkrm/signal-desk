import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { requireUser } from '../auth.js';

type TraderGraphNode = {
  id: string;
  type: 'trader';
  label: string;
  avatarUrl: string | null;
  platform: string;
};

type TokenGraphNode = {
  id: string;
  type: 'token';
  label: string;
  tokenAddress: string;
  imageUrl: string | null;
  totalValueUsd: number;
};

type GraphLink = {
  source: string;
  target: string;
  valueUsd: number;
};

export function registerGraphRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get('/api/v1/graph/watchlist', async (request, reply) => {
    const user = await requireUser(request, reply, prisma);
    if (!user) return;

    const entries = await prisma.watchlistEntry.findMany({
      where: { workspaceId: user.workspace.id },
    });

    if (entries.length === 0) return { nodes: [], links: [] };

    const fomoEntries = entries.filter((e) => e.kind === 'fomo');
    const pumpfunEntries = entries.filter((e) => e.kind === 'pumpfun');
    const walletEntries = entries.filter((e) => e.kind === 'wallet');

    // Fetch trader profiles for fomo/pumpfun entries
    const profileConditions = [
      ...fomoEntries.map((e) => ({ platform: 'fomo', handle: e.subject })),
      ...pumpfunEntries.map((e) => ({ platform: 'pumpfun', handle: e.subject })),
    ];
    const profiles =
      profileConditions.length > 0
        ? await prisma.traderProfile.findMany({
            where: { OR: profileConditions },
          })
        : [];

    // Fetch standalone wallets for kind='wallet' entries
    const standaloneWallets =
      walletEntries.length > 0
        ? await prisma.wallet.findMany({
            where: {
              normalizedAddress: {
                in: walletEntries.map((e) => e.subject.toLowerCase()),
              },
            },
          })
        : [];

    const profileIds = profiles.map((p) => p.id);
    const walletIds = standaloneWallets.map((w) => w.id);

    // Latest snapshot per (traderProfileId, tokenAddress)
    const profilePositions =
      profileIds.length > 0
        ? await prisma.positionSnapshot.findMany({
            where: { traderProfileId: { in: profileIds } },
            orderBy: [
              { traderProfileId: 'asc' },
              { tokenAddress: 'asc' },
              { observedAt: 'desc' },
            ],
            distinct: ['traderProfileId', 'tokenAddress'],
          })
        : [];

    // Latest snapshot per (walletId, tokenAddress)
    const walletPositions =
      walletIds.length > 0
        ? await prisma.positionSnapshot.findMany({
            where: { walletId: { in: walletIds } },
            orderBy: [
              { walletId: 'asc' },
              { tokenAddress: 'asc' },
              { observedAt: 'desc' },
            ],
            distinct: ['walletId', 'tokenAddress'],
          })
        : [];

    // --- Build graph ---
    const nodes: Array<TraderGraphNode | TokenGraphNode> = [];
    const links: GraphLink[] = [];
    const tokenMap = new Map<string, { symbol: string | null; totalValueUsd: number }>();
    const seenLinks = new Set<string>();

    // Profile → node id
    const profileNodeId = new Map<string, string>();
    for (const profile of profiles) {
      const nodeId = `trader:${profile.id}`;
      profileNodeId.set(profile.id, nodeId);
      nodes.push({
        id: nodeId,
        type: 'trader',
        label: profile.displayName ?? profile.handle,
        avatarUrl: profile.avatarUrl,
        platform: profile.platform,
      });
    }

    // Standalone wallet → node id
    const walletNodeId = new Map<string, string>();
    for (const wallet of standaloneWallets) {
      const entry = walletEntries.find(
        (e) => e.subject.toLowerCase() === wallet.normalizedAddress,
      );
      const nodeId = `wallet:${wallet.normalizedAddress}`;
      walletNodeId.set(wallet.id, nodeId);
      if (!nodes.some((n) => n.id === nodeId)) {
        nodes.push({
          id: nodeId,
          type: 'trader',
          label: entry?.subject ?? `${wallet.address.slice(0, 6)}…`,
          avatarUrl: null,
          platform: 'wallet',
        });
      }
    }

    function addLink(
      traderId: string,
      tokenAddress: string,
      symbol: string | null,
      valueUsd: number,
    ) {
      const tokenId = `token:${tokenAddress}`;
      const key = `${traderId}||${tokenId}`;
      if (seenLinks.has(key)) return;
      seenLinks.add(key);
      links.push({ source: traderId, target: tokenId, valueUsd });
      const prev = tokenMap.get(tokenAddress);
      tokenMap.set(tokenAddress, {
        symbol: symbol ?? prev?.symbol ?? null,
        totalValueUsd: (prev?.totalValueUsd ?? 0) + valueUsd,
      });
    }

    for (const pos of profilePositions) {
      if (!pos.traderProfileId) continue;
      const traderId = profileNodeId.get(pos.traderProfileId);
      if (!traderId) continue;
      addLink(traderId, pos.tokenAddress, pos.tokenSymbol, Number(pos.markValue ?? 0));
    }

    for (const pos of walletPositions) {
      if (!pos.walletId) continue;
      const traderId = walletNodeId.get(pos.walletId);
      if (!traderId) continue;
      addLink(traderId, pos.tokenAddress, pos.tokenSymbol, Number(pos.markValue ?? 0));
    }

    const watchedCoins = tokenMap.size ? await prisma.watchedCoin.findMany({
      where: { workspaceId: user.workspace.id, address: { in: [...tokenMap.keys()] } },
      select: { address: true, network: true, metadataImageUrl: true },
    }) : [];
    // Token nodes (only those referenced by at least one link)
    for (const [addr, { symbol, totalValueUsd }] of tokenMap) {
      nodes.push({
        id: `token:${addr}`,
        type: 'token',
        label: symbol ?? `${addr.slice(0, 6)}…`,
        tokenAddress: addr,
        imageUrl: watchedCoins.find((coin) => coin.address === addr && coin.network === (addr.startsWith('0x') ? 'robinhood' : 'solana'))?.metadataImageUrl ?? null,
        totalValueUsd,
      });
    }

    return { nodes, links };
  });
}
