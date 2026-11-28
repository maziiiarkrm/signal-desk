import { expect, it } from 'vitest';
import { runTraderOverlapCycle } from './sync.js';
import type { WalletActivityBatch, WalletScanInput } from '@cti/shared';
it('refreshes resources every cycle and preserves cursors on failed scans', async () => {
  const saved: WalletActivityBatch[] = [], seen: WalletScanInput[] = [];
  let resources: WalletScanInput[] = [
    { network: 'solana', walletAddress: 'a', revision: 3, cursor: { head: 'old' }, knownTokens: [] },
    { network: 'robinhood', walletAddress: 'b', revision: 1, cursor: {}, knownTokens: [] },
  ];
  const dependencies = {
    resources: async () => resources,
    scan: async (input: WalletScanInput): Promise<WalletActivityBatch> => {
      seen.push(input);
      if (input.walletAddress === 'a') throw new Error('RPC unavailable');
      return { ...input, observedAt: new Date().toISOString(), balances: [], activities: [], backfillComplete: false, balancesComplete: false, historyVerified: false };
    },
    save: async (batch: WalletActivityBatch) => { saved.push(batch); }, wait: async () => {}, stopped: () => false,
  };
  expect(await runTraderOverlapCycle(dependencies)).toEqual({ scanned: 1, failed: 1 });
  expect(saved.map(b => b.walletAddress)).toEqual(['b']);
  expect(seen[0]?.cursor).toEqual({ head: 'old' });
  resources = [{ network: 'solana', walletAddress: 'c', revision: 0, cursor: {}, knownTokens: [] }];
  await runTraderOverlapCycle(dependencies);
  expect(saved.map(b => b.walletAddress)).toEqual(['b', 'c']);
});
it('does not submit a fabricated observation if persistence fails', async () => {
  const calls: string[] = [];
  const input: WalletScanInput = { network: 'solana', walletAddress: 'a', revision: 7, cursor: {}, knownTokens: [] };
  const result = await runTraderOverlapCycle({ resources: async () => [input], scan: async () => ({ ...input, observedAt: new Date().toISOString(), activities: [], balances: [], backfillComplete: true, balancesComplete: true, historyVerified: true }),
    save: async () => { calls.push('save'); throw new Error('timeout'); }, wait: async () => {}, stopped: () => false });
  expect(result).toEqual({ scanned: 0, failed: 1 }); expect(calls).toEqual(['save']);
});
