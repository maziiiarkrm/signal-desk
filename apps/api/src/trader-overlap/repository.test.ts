import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { Keypair } from '@solana/web3.js';
import { ingestWalletActivity } from './repository.js';
import type { WalletActivityBatch } from '@cti/shared';
const db = new PrismaClient();
const walletAddress = Keypair.generate().publicKey.toBase58();
describe.skipIf(process.env.RUN_DB_INTEGRATION !== 'true')('overlap activity persistence', () => {
  afterAll(async () => { await db.walletActivityCursor.deleteMany({ where: { walletAddress } }); await db.$disconnect(); });
  it('atomically rejects replay/stale revisions and reconstructs source lots in event order', async () => {
    const observation: WalletActivityBatch = { network: 'solana', walletAddress, revision: 0,
      observedAt: new Date().toISOString(), cursor: { head: 'signature' }, balancesComplete: true, backfillComplete: true, historyVerified: true,
      balances: [{ tokenAddress: walletAddress, quantity: '4', decimals: 6 }],
      activities: [
        { id: 'buy', tokenAddress: walletAddress, amount: '10', position: '1', source: 'buy' },
        { id: 'sell', tokenAddress: walletAddress, amount: '-10', position: '2', source: 'unknown' },
        { id: 'receive', tokenAddress: walletAddress, amount: '4', position: '3', source: 'transfer' },
      ] };
    expect(await db.$transaction(tx => ingestWalletActivity(tx, observation))).toBe(true);
    expect(await db.$transaction(tx => ingestWalletActivity(tx, observation))).toBe(false);
    const saved = await db.walletActivityCursor.findUniqueOrThrow({ where: { network_walletAddress: { network: 'solana', walletAddress } }, include: { holdings: true, events: true } });
    expect(saved.revision).toBe(1);
    expect(saved.events).toHaveLength(3);
    expect(saved.holdings[0]?.lots).toEqual([{ source: 'transfer', quantity: '4' }]);
    expect(await db.$transaction(tx => ingestWalletActivity(tx, { ...observation, revision: 1, balances: [], activities: [] }))).toBe(true);
    expect((await db.walletTokenAcquisitionLot.findFirstOrThrow({ where: { indexId: saved.id } })).quantity).toBe('0');
  });
});
