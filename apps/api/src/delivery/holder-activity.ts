import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { enqueueDeliveries } from './outbox.js';

type Transaction = Prisma.TransactionClient;

interface TrackedWallet {
  id: string;
  userId: string;
  workspaceId: string;
  network: 'solana' | 'robinhood';
  address: string;
  normalizedAddress: string;
  label: string | null;
  personId: string | null;
  person: { name: string; avatarUrl?: string | null } | null;
}

interface TrackedCoin {
  id: string;
  userId: string;
  workspaceId: string;
  network: 'solana' | 'robinhood';
  address: string;
  normalizedAddress: string;
  alias: string | null;
  metadataName: string | null;
  metadataSymbol: string | null;
  metadataImageUrl?: string | null;
}

export interface HolderObservedTrade {
  network: 'solana' | 'robinhood';
  tokenAddress: string;
  externalId: string;
  side: 'buy' | 'sell';
  amount: string;
  tradedAt: Date;
  tokenSymbol: string | null;
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export async function recordHolderActivity(
  transaction: Transaction,
  input: {
    wallets: TrackedWallet[];
    coins: TrackedCoin[];
    trades: HolderObservedTrade[];
  },
) {
  const alerts: Prisma.AlertCreateManyInput[] = [];
  const outbox = [];

  for (const wallet of input.wallets) {
    const holderId = wallet.personId ?? wallet.id;
    const holderKind = wallet.personId ? 'person' : 'wallet';
    const holderLabel = wallet.person?.name ?? wallet.label ?? 'Watched wallet';
    const preference = wallet.personId
      ? await transaction.personDeliveryPreference.findUnique({
          where: {
            userId_personId: { userId: wallet.userId, personId: wallet.personId },
          },
        })
      : await transaction.walletDeliveryPreference.findUnique({
          where: { userId_walletId: { userId: wallet.userId, walletId: wallet.id } },
        });

    for (const trade of input.trades) {
      if (trade.network !== wallet.network) continue;
      const coin = input.coins.find(
        (candidate) =>
          candidate.userId === wallet.userId &&
          candidate.network === trade.network &&
          candidate.normalizedAddress === trade.tokenAddress,
      );
      if (!coin) continue;
      const eventHash = digest(`${trade.network}:${trade.externalId}`);
      const externalId = `chain:${eventHash}`;
      const payload = {
        kind: 'holder_activity',
        holderId,
        holderKind,
        holderLabel,
        holderAvatarUrl: wallet.person?.avatarUrl ?? null,
        walletAddress: wallet.normalizedAddress,
        coinId: coin.id,
        coinAddress: coin.normalizedAddress,
        coinName: coin.alias ?? coin.metadataName ?? coin.metadataSymbol,
        coinImageUrl: coin.metadataImageUrl ?? null,
        network: trade.network,
        side: trade.side,
        amount: trade.amount,
        tokenSymbol: trade.tokenSymbol ?? coin.metadataSymbol,
        occurredAt: trade.tradedAt.toISOString(),
      };
      alerts.push({
        userId: wallet.userId,
        workspaceId: wallet.workspaceId,
        externalId,
        platform: 'onchain',
        walletAddress: wallet.normalizedAddress,
        tokenAddress: coin.normalizedAddress,
        side: trade.side,
        occurredAt: trade.tradedAt,
        sourceTimestamp: trade.tradedAt,
        dataMode: 'polled',
        payload,
      });
      if (preference?.emailEnabled)
        outbox.push({
          userId: wallet.userId,
          workspaceId: wallet.workspaceId,
          channel: 'email' as const,
          sourceType: 'holder_activity' as const,
          sourceId: holderId,
          eventKey: `holder:${eventHash}`,
          payload: { template: 'holder_activity', ...payload },
        });
      if (preference?.telegramEnabled)
        outbox.push({
          userId: wallet.userId,
          workspaceId: wallet.workspaceId,
          channel: 'telegram' as const,
          sourceType: 'holder_activity' as const,
          sourceId: holderId,
          eventKey: `holder:${eventHash}`,
          payload: { template: 'holder_activity', ...payload },
        });
    }
  }

  if (alerts.length)
    await transaction.alert.createMany({ data: alerts, skipDuplicates: true });
  await enqueueDeliveries(transaction, outbox);
  return alerts.length;
}
