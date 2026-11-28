import { Prisma } from '@prisma/client';
import { overlapActivitySchema, rebuildAcquisitionLots, type WalletActivityBatch } from '@cti/shared';

export function json(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }

/** Cursor CAS and wallet lock make duplicate/concurrent worker batches harmless. */
export async function ingestWalletActivity(tx: Prisma.TransactionClient, batch: WalletActivityBatch): Promise<boolean> {
  await tx.walletActivityCursor.upsert({ where: { network_walletAddress: { network: batch.network, walletAddress: batch.walletAddress } },
    create: { network: batch.network, walletAddress: batch.walletAddress }, update: {} });
  await tx.$queryRaw`SELECT "id" FROM "WalletActivityCursor" WHERE "network"::text = ${batch.network} AND "walletAddress" = ${batch.walletAddress} FOR UPDATE`;
  const index = await tx.walletActivityCursor.findUniqueOrThrow({ where: { network_walletAddress: { network: batch.network, walletAddress: batch.walletAddress } } });
  if (index.revision !== batch.revision || (index.observedAt && new Date(batch.observedAt) < index.observedAt)) return false;
  await tx.walletActivityEvent.createMany({ data: batch.activities.map(event => ({ indexId: index.id, eventKey: event.id, payload: json(event) })), skipDuplicates: true });
  const events = (await tx.walletActivityEvent.findMany({ where: { indexId: index.id } })).map(e => overlapActivitySchema.parse(e.payload));
  const perToken = new Map<string, typeof events>();
  for (const event of events) { const rows = perToken.get(event.tokenAddress) ?? []; rows.push(event); perToken.set(event.tokenAddress, rows); }
  if (batch.balancesComplete) await tx.walletTokenAcquisitionLot.updateMany({ where: { indexId: index.id, tokenAddress: { notIn: batch.balances.map(b => b.tokenAddress) } }, data: { quantity: '0', lots: [] } });
  for (const balance of batch.balances) {
    const data = { quantity: balance.quantity, decimals: balance.decimals,
      lots: json(rebuildAcquisitionLots(perToken.get(balance.tokenAddress) ?? [], balance.quantity, batch.historyVerified)) };
    await tx.walletTokenAcquisitionLot.upsert({ where: { indexId_tokenAddress: { indexId: index.id, tokenAddress: balance.tokenAddress } },
      create: { indexId: index.id, tokenAddress: balance.tokenAddress, ...data }, update: data });
  }
  await tx.walletActivityCursor.update({ where: { id: index.id }, data: {
    revision: { increment: 1 }, cursor: json(batch.cursor), observedAt: batch.observedAt,
    balancesComplete: batch.balancesComplete, backfillComplete: batch.backfillComplete, historyVerified: batch.historyVerified,
  } });
  return true;
}
