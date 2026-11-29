import { randomUUID } from 'node:crypto';
import { Prisma, type TraderOverlapEvent } from '@prisma/client';
import { acquisitionLotSchema, evaluateTraderTokenMatches, type OverlapAcquisitionFilter, type TraderTokenHolding } from '@cti/shared';
import { enqueueEnabledChannels } from '../delivery/outbox.js';
import { json } from './repository.js';

export async function evaluateTraderOverlapObservation(tx: Prisma.TransactionClient, alertIds?: string[]): Promise<TraderOverlapEvent[]> {
  const candidates = await tx.traderOverlapAlert.findMany({ where: { enabled: true, ...(alertIds ? { id: { in: alertIds } } : {}) }, select: { id: true }, orderBy: { id: 'asc' } });
  const events: TraderOverlapEvent[] = [];
  for (const { id } of candidates) {
    await tx.$queryRaw`SELECT "id" FROM "TraderOverlapAlert" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const rule = await tx.traderOverlapAlert.findUnique({ where: { id }, include: { traders: { include: { person: { include: { wallets: true } } } }, states: true } });
    if (!rule?.enabled || rule.traders.length < 2) continue;
    const wallets = rule.traders.flatMap(t => t.person.wallets.map(w => ({ ...w, traderId: t.personId })));
    const indexes = wallets.length ? await tx.walletActivityCursor.findMany({ where: { OR: wallets.map(w => ({ network: w.network, walletAddress: w.normalizedAddress })) }, include: { holdings: true } }) : [];
    const byWallet = new Map(indexes.map(i => [`${i.network}:${i.walletAddress}`, i]));
    const now = new Date();
    const fresh = (i: (typeof indexes)[number] | undefined) => Boolean(i?.observedAt && now.getTime() - i.observedAt.getTime() <= 15 * 60_000 && i.observedAt <= now);
    const holdings: TraderTokenHolding[] = [];
    for (const wallet of wallets) {
      const index = byWallet.get(`${wallet.network}:${wallet.normalizedAddress}`);
      if (!fresh(index)) continue;
      for (const h of index!.holdings) holdings.push({ traderId: wallet.traderId, network: wallet.network, tokenAddress: h.tokenAddress, lots: acquisitionLotSchema.array().parse(h.lots) });
    }
    const completeFor = (network?: string) => wallets.filter(w => !network || w.network === network).every(w => {
      const index = byWallet.get(`${w.network}:${w.normalizedAddress}`);
      return fresh(index) && index?.balancesComplete && index.backfillComplete;
    });
    const matches = evaluateTraderTokenMatches({ traderIds: rule.traders.map(t => t.personId), mode: rule.mode, k: rule.k,
      acquisition: rule.acquisition as OverlapAcquisitionFilter, holdings });
    const matchesByToken = new Map(matches.map(m => [`${m.network}:${m.tokenAddress}`, m]));
    const statesByToken = new Map(rule.states.map(s => [`${s.network}:${s.tokenAddress}`, s]));
    for (const key of new Set([...statesByToken.keys(), ...matchesByToken.keys()])) {
      const prior = statesByToken.get(key), match = matchesByToken.get(key);
      const network = match?.network ?? prior!.network, tokenAddress = match?.tokenAddress ?? prior!.tokenAddress;
      const qualifies = match?.qualifies ?? false;
      if (!qualifies && !completeFor(network)) continue;
      if ((prior?.isActive ?? false) === qualifies) continue;
      const names = new Map(rule.traders.map(t => [t.personId, t.person.name]));
      const version = (prior?.version ?? 0) + 1;
      const eventId = randomUUID(), type = qualifies ? 'matched' : 'lost';
      const payload = json({ template: 'trader_overlap_event', alertId: id, eventId, alertName: rule.name, eventType: type,
        network, coinAddress: tokenAddress, coinName: null, coinImageUrl: null,
        traders: (match?.traderIds ?? []).map(t => names.get(t)!), unknownTraders: (match?.unknownTraderIds ?? []).map(t => names.get(t)!),
        required: rule.mode === 'all' ? rule.traders.length : rule.mode === 'any' ? 1 : rule.k!, acquisition: rule.acquisition, occurredAt: now.toISOString() });
      await tx.traderOverlapTokenState.upsert({ where: { alertId_network_tokenAddress: { alertId: id, network, tokenAddress } },
        create: { alertId: id, network, tokenAddress, isActive: qualifies, version, payload }, update: { isActive: qualifies, version, payload } });
      const event = await tx.traderOverlapEvent.create({ data: { id: eventId, alertId: id, network, tokenAddress, version, type, payload } });
      events.push(event);
      await enqueueEnabledChannels(tx, { userId: rule.userId, workspaceId: rule.workspaceId, sourceType: 'trader_overlap_event', sourceId: id,
        eventKey: `overlap:${event.id}`, emailEnabled: rule.emailEnabled, telegramEnabled: rule.telegramEnabled, payload });
    }
    const missing = wallets.some(w => !fresh(byWallet.get(`${w.network}:${w.normalizedAddress}`)));
    await tx.traderOverlapAlert.update({ where: { id }, data: { lastEvaluatedAt: now,
      scanStatus: missing ? 'waiting_for_data' : completeFor() ? 'ready' : 'scanning' } });
  }
  return events;
}
