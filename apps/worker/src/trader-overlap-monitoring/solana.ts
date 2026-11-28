import { normalizeWatchlistAddress, type OverlapActivity, type OverlapBalance, type WalletActivityBatch, type WalletScanInput } from '@cti/shared';
import { JsonRpcError, list, record, rpc } from './rpc.js';

const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
const PLAIN_PROGRAMS = new Set([...TOKEN_PROGRAMS, '11111111111111111111111111111111', 'ComputeBudget111111111111111111111111111111', 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr']);
const JUPITER = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';

export function decodeSolanaActivity(raw: unknown, wallet: string, signature: string, transactionIndex: number): OverlapActivity[] {
  const tx = record(raw), meta = record(tx.meta), message = record(record(tx.transaction).message);
  if (meta.err !== null || typeof tx.slot !== 'number') return [];
  const quantities = (rows: unknown) => {
    const result = new Map<string, bigint>();
    for (const item of list(rows)) {
      const row = record(item), amount = record(row.uiTokenAmount).amount;
      if (row.owner === wallet && typeof row.mint === 'string' && typeof amount === 'string')
        result.set(row.mint, (result.get(row.mint) ?? 0n) + BigInt(amount));
    }
    return result;
  };
  const before = quantities(meta.preTokenBalances), after = quantities(meta.postTokenBalances);
  const instructions = list(message.instructions).map(record);
  const programs = instructions.map(i => String(i.programId));
  const walletIndex = list(message.accountKeys).findIndex(k => k === wallet || record(k).pubkey === wallet);
  const nativeSpent = walletIndex >= 0 && Number(list(meta.preBalances)[walletIndex]) - Number(list(meta.postBalances)[walletIndex]) > Number(meta.fee ?? 0);
  const tokenSpent = [...before].some(([mint, amount]) => amount > (after.get(mint) ?? 0n));
  const swap = programs.includes(JUPITER) && (nativeSpent || tokenSpent);
  const plain = programs.length > 0 && programs.every(p => PLAIN_PROGRAMS.has(p)) && instructions.some(i => {
    const parsed = record(i.parsed);
    return TOKEN_PROGRAMS.includes(String(i.programId)) && ['transfer', 'transferChecked'].includes(String(parsed.type));
  });
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((mint, index) => {
    const amount = (after.get(mint) ?? 0n) - (before.get(mint) ?? 0n);
    if (!amount) return [];
    return [{ id: `${signature}:${mint}`, tokenAddress: mint,
      position: (BigInt(tx.slot as number) * 1_000_000_000n + BigInt(transactionIndex) * 10000n + BigInt(index)).toString(),
      amount: amount.toString(), source: swap && amount > 0n ? 'buy' as const : plain ? 'transfer' as const : 'unknown' as const }];
  });
}

interface Stream { head?: string; before?: string; stop?: string; pendingHead?: string; complete?: boolean }
const PERMANENT_HISTORY_GAP_CODES = new Set([-32001, -32007, -32009, -32011, -32015]);
function isPermanentHistoryGap(error: unknown): error is JsonRpcError {
  return error instanceof JsonRpcError && PERMANENT_HISTORY_GAP_CODES.has(error.code);
}

export async function scanSolanaWallet(input: WalletScanInput, fetcher: typeof fetch = fetch): Promise<WalletActivityBatch> {
  const wallet = normalizeWatchlistAddress('solana', input.walletAddress);
  const url = process.env.SOLANA_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com';
  const balances = new Map<string, OverlapBalance>();
  const streams = JSON.parse(JSON.stringify(record(input.cursor.streams))) as Record<string, Stream>;
  streams[wallet] ??= {};
  for (const programId of TOKEN_PROGRAMS) {
    const response = record(await rpc(url, 'getTokenAccountsByOwner', [wallet, { programId }, { encoding: 'jsonParsed', commitment: 'finalized' }], fetcher));
    if (!Array.isArray(response.value)) throw new Error('INVALID_TOKEN_ACCOUNTS');
    for (const item of response.value) {
      const account = record(item), info = record(record(record(record(account.account).data).parsed).info);
      const amount = record(info.tokenAmount);
      if (typeof info.mint !== 'string' || typeof amount.amount !== 'string' || !/^\d+$/.test(amount.amount) || !Number.isInteger(amount.decimals)) throw new Error('INVALID_TOKEN_BALANCE');
      const previous = balances.get(info.mint);
      balances.set(info.mint, { tokenAddress: info.mint, decimals: Number(amount.decimals), quantity: (BigInt(previous?.quantity ?? '0') + BigInt(amount.amount)).toString() });
      if (typeof account.pubkey === 'string') streams[account.pubkey] ??= {};
    }
  }
  const signatures = new Set<string>();
  let historyVerified = input.cursor.historyVerified !== false;
  let allCaughtUp = true;
  // Rotate stream work so wallets with many token accounts make bounded progress.
  const addresses = Object.keys(streams);
  const offset = Number(input.cursor.offset ?? 0) % addresses.length;
  const selected = addresses.slice(offset, offset + 20);
  for (const address of selected) {
    const state = streams[address]!;
    if (state.before) allCaughtUp = false;
    if (state.complete) { state.stop = state.head; state.complete = false; }
    let page: unknown;
    try {
      page = await rpc(url, 'getSignaturesForAddress', [address, { limit: 50, commitment: 'finalized', ...(state.before ? { before: state.before } : {}), ...(state.stop ? { until: state.stop } : {}) }], fetcher);
    } catch (error) {
      if (!isPermanentHistoryGap(error)) throw error;
      historyVerified = false;
      allCaughtUp = false;
      continue;
    }
    if (!Array.isArray(page)) throw new Error('INVALID_SIGNATURE_PAGE');
    const rows = page.map(record);
    if (!state.before && rows.length) state.pendingHead = String(rows[0]!.signature);
    for (const row of rows) if (row.err === null && typeof row.signature === 'string') signatures.add(row.signature);
    if (rows.length < 50) {
      state.head = state.pendingHead ?? state.head; delete state.before; delete state.pendingHead; delete state.stop; state.complete = true;
    } else {
      const before = String(rows.at(-1)!.signature);
      if (before === state.before) throw new Error('SIGNATURE_CURSOR_STALLED');
      state.before = before;
    }
  }
  const activities: OverlapActivity[] = [];
  const blocks = new Map<number, string[] | null>();
  for (const signature of signatures) {
    let tx: unknown;
    try {
      tx = await rpc(url, 'getTransaction', [signature, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }], fetcher);
    } catch (error) {
      if (!isPermanentHistoryGap(error)) throw error;
      historyVerified = false;
      continue;
    }
    if (tx === null) { historyVerified = false; continue; }
    const slot = Number(record(tx).slot);
    if (!blocks.has(slot)) {
      try {
        const block = record(await rpc(url, 'getBlock', [slot, { transactionDetails: 'signatures', rewards: false, commitment: 'finalized', maxSupportedTransactionVersion: 0 }], fetcher));
        if (!Array.isArray(block.signatures)) { historyVerified = false; blocks.set(slot, null); }
        else blocks.set(slot, block.signatures as string[]);
      } catch (error) {
        if (!isPermanentHistoryGap(error)) throw error;
        historyVerified = false;
        blocks.set(slot, null);
      }
    }
    const signaturesInBlock = blocks.get(slot);
    if (signaturesInBlock === null) {
      activities.push(...decodeSolanaActivity(tx, wallet, signature, 0).map(activity => ({ ...activity, source: 'unknown' as const })));
      continue;
    }
    const index = signaturesInBlock!.indexOf(signature);
    if (index < 0) { historyVerified = false; continue; }
    activities.push(...decodeSolanaActivity(tx, wallet, signature, index));
  }
  const backfillComplete = Object.values(streams).every(s => s.complete);
  return { network: 'solana', walletAddress: wallet, revision: input.revision, observedAt: new Date().toISOString(),
    cursor: { streams, offset: (offset + selected.length) % addresses.length, historyVerified },
    balances: [...balances.values()], activities, balancesComplete: true, backfillComplete,
    historyVerified: historyVerified && backfillComplete && allCaughtUp && selected.length === addresses.length };
}
