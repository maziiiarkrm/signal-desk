import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { Keypair } from '@solana/web3.js';
import { evaluateTraderOverlapObservation } from './evaluator.js';
import { ingestWalletActivity } from './repository.js';
import type { WalletActivityBatch } from '@cti/shared';
const db = new PrismaClient();
const userId = randomUUID(), workspaceId = randomUUID();
const wallets = [Keypair.generate().publicKey.toBase58(), Keypair.generate().publicKey.toBase58()];
const tokens = [Keypair.generate().publicKey.toBase58(), Keypair.generate().publicKey.toBase58()];
describe('Trader overlap evaluator minimum', () => {
  it('does not evaluate an enabled legacy alert with fewer than two Traders', async () => {
    const update = vi.fn();
    const tx = {
      traderOverlapAlert: {
        findMany: vi.fn().mockResolvedValue([{ id: 'alert-1' }]),
        findUnique: vi.fn().mockResolvedValue({
          id: 'alert-1', enabled: true, mode: 'any', k: null, acquisition: 'any',
          name: 'Legacy alert', userId: 'user-1', workspaceId: 'workspace-1',
          traders: [{ personId: 'trader-1', person: { wallets: [] } }], states: [],
        }),
        update,
      },
      $queryRaw: vi.fn().mockResolvedValue([]),
      walletActivityCursor: { findMany: vi.fn() },
    } as never;

    expect(await evaluateTraderOverlapObservation(tx)).toEqual([]);
    expect(update).not.toHaveBeenCalled();
  });
});
describe.skipIf(process.env.RUN_DB_INTEGRATION !== 'true')('Trader token transition delivery', () => {
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: userId } });
    await db.walletActivityCursor.deleteMany({ where: { walletAddress: { in: wallets } } }); await db.$disconnect();
  });
  it('notifies each token once, defers losses on incomplete/stale data, and reactivates independently', async () => {
    await db.user.create({ data: { id: userId, email: `${userId}@example.test`, passwordHash: 'test', workspace: { create: { id: workspaceId } } } });
    const people = [];
    for (const [i, address] of wallets.entries()) people.push(await db.watchlistPerson.create({ data: { userId, workspaceId, name: `Trader ${i}`, normalizedName: `trader ${i}`, wallets: { create: { workspaceId, network: 'solana', address, normalizedAddress: address } } } }));
    const rule = await db.traderOverlapAlert.create({ data: { userId, workspaceId, name: 'Overlap', acquisition: 'buy', mode: 'all', emailEnabled: true, traders: { create: people.map(p => ({ personId: p.id })) } } });
    const revisions = [0, 0];
    async function observe(index: number, owned: string[], complete = true) {
      const batch: WalletActivityBatch = { network: 'solana', walletAddress: wallets[index]!, revision: revisions[index]!,
        observedAt: new Date().toISOString(), cursor: {}, balances: tokens.map(tokenAddress => ({ tokenAddress, quantity: owned.includes(tokenAddress) ? '5' : '0', decimals: 6 })),
        activities: [], balancesComplete: true, backfillComplete: complete, historyVerified: false };
      await db.$transaction(async tx => { await ingestWalletActivity(tx, batch); await evaluateTraderOverlapObservation(tx, [rule.id]); });
      revisions[index]!++;
    }
    await observe(0, tokens, false);
    expect(await db.traderOverlapEvent.count({ where: { alertId: rule.id } })).toBe(0);
    await observe(1, tokens, false);
    expect(await db.traderOverlapEvent.count({ where: { alertId: rule.id, type: 'matched' } })).toBe(2);
    const first = await db.traderOverlapEvent.findFirstOrThrow({ where: { alertId: rule.id } });
    expect(first.payload).toMatchObject({ unknownTraders: ['Trader 0', 'Trader 1'] });
    await observe(0, [], false);
    expect(await db.traderOverlapEvent.count({ where: { alertId: rule.id } })).toBe(2);
    await observe(0, [], true); await observe(1, tokens, true);
    expect(await db.traderOverlapEvent.count({ where: { alertId: rule.id, type: 'lost' } })).toBe(2);
    await observe(0, [tokens[0]!]); await observe(0, [tokens[0]!]);
    expect(await db.traderOverlapEvent.count({ where: { alertId: rule.id, type: 'matched' } })).toBe(3);
    await db.walletActivityCursor.updateMany({ where: { walletAddress: wallets[1] }, data: { observedAt: new Date(0) } });
    await observe(0, []);
    expect(await db.traderOverlapEvent.count({ where: { alertId: rule.id, type: 'lost' } })).toBe(2);
    expect(await db.deliveryOutbox.count({ where: { sourceId: rule.id } })).toBe(5);
    expect((await db.traderOverlapAlert.findUniqueOrThrow({ where: { id: rule.id } })).enabled).toBe(true);
  });
});
