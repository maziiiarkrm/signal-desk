import { z } from 'zod';

export type OverlapAcquisitionFilter = 'buy' | 'transfer' | 'any';
export type OverlapAcquisitionSource = 'buy' | 'transfer' | 'unknown';
export type OverlapNetwork = 'solana' | 'robinhood';
const rawQuantity = z.string().regex(/^\d+$/).max(100);
export const acquisitionLotSchema = z.object({ source: z.enum(['buy', 'transfer', 'unknown']), quantity: rawQuantity });
export type AcquisitionLot = z.infer<typeof acquisitionLotSchema>;
export const overlapActivitySchema = z.object({
  id: z.string().min(1).max(255), tokenAddress: z.string().min(1).max(128),
  position: rawQuantity, amount: z.string().regex(/^-?\d+$/).max(101),
  source: z.enum(['buy', 'transfer', 'unknown']),
});
export type OverlapActivity = z.infer<typeof overlapActivitySchema>;
export const tokenBalanceSchema = z.object({ tokenAddress: z.string().min(1).max(128), quantity: rawQuantity, decimals: z.number().int().min(0).max(255) });
export type OverlapBalance = z.infer<typeof tokenBalanceSchema>;
export const walletActivityBatchSchema = z.object({
  network: z.enum(['solana', 'robinhood']), walletAddress: z.string().min(1).max(128),
  revision: z.number().int().nonnegative(), observedAt: z.string().datetime(),
  cursor: z.record(z.unknown()), balances: z.array(tokenBalanceSchema).max(10000),
  activities: z.array(overlapActivitySchema).max(20000),
  balancesComplete: z.boolean(), backfillComplete: z.boolean(), historyVerified: z.boolean(),
});
export type WalletActivityBatch = z.infer<typeof walletActivityBatchSchema>;
export interface WalletScanInput {
  network: OverlapNetwork; walletAddress: string; revision: number;
  cursor: Record<string, unknown>; knownTokens: string[];
}
export const overlapDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(64), traderIds: z.array(z.string().uuid()).min(2).max(100),
  mode: z.enum(['all', 'k_of_n']), k: z.number().int().positive().nullable().default(null),
  acquisition: z.enum(['buy', 'transfer', 'any']),
  emailEnabled: z.boolean().default(false), telegramEnabled: z.boolean().default(false),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.traderIds).size !== value.traderIds.length)
    ctx.addIssue({ code: 'custom', path: ['traderIds'], message: 'Select each Trader once.' });
  if (value.mode === 'k_of_n' ? !value.k || value.k < 2 || value.k > value.traderIds.length : value.k !== null)
    ctx.addIssue({ code: 'custom', path: ['k'], message: 'Threshold must fit the selected Traders.' });
});
export type OverlapDefinition = z.infer<typeof overlapDefinitionSchema>;
export const overlapNoticeSchema = z.object({
  template: z.literal('trader_overlap_event'), alertId: z.string().optional(), eventId: z.string().optional(),
  alertName: z.string(), eventType: z.enum(['matched', 'lost']), network: z.enum(['solana', 'robinhood']),
  coinAddress: z.string(), coinName: z.string().nullable().optional(), coinImageUrl: z.string().nullable().optional(),
  traders: z.array(z.string()), unknownTraders: z.array(z.string()), required: z.number().int().positive(),
  acquisition: z.enum(['buy', 'transfer', 'any']), occurredAt: z.string().datetime(),
});

/** Raw integer units avoid rounding even for 256-bit EVM balances. */
export function rebuildAcquisitionLots(events: OverlapActivity[], currentBalance: string, historyVerified = true): AcquisitionLot[] {
  const balance = BigInt(currentBalance);
  if (balance === 0n) return [];
  if (!historyVerified) return [{ source: 'unknown', quantity: balance.toString() }];
  const lots: Array<{ source: OverlapAcquisitionSource; quantity: bigint }> = [];
  function consume(amount: bigint) {
    for (const lot of lots) {
      const used = amount < lot.quantity ? amount : lot.quantity;
      lot.quantity -= used; amount -= used;
      if (!amount) break;
    }
  }
  const ordered = [...new Map(events.map(e => [e.id, e])).values()].sort((a, b) =>
    BigInt(a.position) < BigInt(b.position) ? -1 : BigInt(a.position) > BigInt(b.position) ? 1 : a.id.localeCompare(b.id));
  for (const event of ordered) {
    const amount = BigInt(event.amount);
    if (amount > 0n) lots.push({ source: event.source, quantity: amount });
    else consume(-amount);
  }
  const accounted = lots.reduce((sum, lot) => sum + lot.quantity, 0n);
  if (accounted > balance) consume(accounted - balance);
  if (accounted < balance) lots.push({ source: 'unknown', quantity: balance - accounted });
  return lots.filter(lot => lot.quantity > 0n).map(lot => ({ ...lot, quantity: lot.quantity.toString() }));
}

export function eligibleQuantity(lots: AcquisitionLot[], filter: OverlapAcquisitionFilter): string {
  return lots.reduce((sum, lot) => sum + (filter === 'any' || lot.source === 'unknown' || lot.source === filter ? BigInt(lot.quantity) : 0n), 0n).toString();
}

export interface TraderTokenHolding {
  traderId: string; network: OverlapNetwork; tokenAddress: string; lots: AcquisitionLot[];
}
export function evaluateTraderTokenMatches(input: {
  traderIds: string[]; mode: 'any' | 'all' | 'k_of_n'; k: number | null;
  acquisition: OverlapAcquisitionFilter; holdings: TraderTokenHolding[];
}) {
  const required = input.mode === 'all' ? input.traderIds.length : input.mode === 'any' ? 1 : input.k ?? 0;
  if (required < 1 || required > input.traderIds.length) throw new Error('Invalid Trader threshold');
  const matches = new Map<string, { network: OverlapNetwork; tokenAddress: string; traders: Set<string>; unknown: Set<string> }>();
  for (const holding of input.holdings) {
    if (!input.traderIds.includes(holding.traderId) || BigInt(eligibleQuantity(holding.lots, input.acquisition)) === 0n) continue;
    const key = `${holding.network}:${holding.tokenAddress}`;
    const match = matches.get(key) ?? { network: holding.network, tokenAddress: holding.tokenAddress, traders: new Set<string>(), unknown: new Set<string>() };
    match.traders.add(holding.traderId);
    if (holding.lots.some(lot => lot.source === 'unknown' && BigInt(lot.quantity) > 0n)) match.unknown.add(holding.traderId);
    matches.set(key, match);
  }
  return [...matches.values()].map(match => ({ network: match.network, tokenAddress: match.tokenAddress,
    traderIds: [...match.traders], unknownTraderIds: [...match.unknown], qualifies: match.traders.size >= required }));
}
