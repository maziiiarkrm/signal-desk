import { normalizeWatchlistAddress, type OverlapActivity, type OverlapBalance, type WalletActivityBatch, type WalletScanInput } from '@cti/shared';
import { list, record, rpc } from './rpc.js';

export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const SWAP_TOPICS = new Set(['0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822', '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67']);
const hex = (value: bigint) => `0x${value.toString(16)}`;
const addr = (value: unknown) => String(value).toLowerCase();

export function decodeEvmMovement(raw: unknown, wallet: string): OverlapActivity | null {
  const log = record(raw), topics = list(log.topics).map(addr);
  if (log.removed || topics.length !== 3 || topics[0] !== TRANSFER_TOPIC || !/^0x[0-9a-fA-F]{64}$/.test(String(log.data))) return null;
  const from = `0x${topics[1]!.slice(-40)}`, to = `0x${topics[2]!.slice(-40)}`;
  if (from === to || (from !== wallet && to !== wallet)) return null;
  return { id: `${log.transactionHash}:${log.logIndex}`, tokenAddress: addr(log.address),
    position: (BigInt(String(log.blockNumber)) * 1_000_000_000n + BigInt(String(log.transactionIndex)) * 100000n + BigInt(String(log.logIndex))).toString(),
    amount: (BigInt(String(log.data)) * (to === wallet ? 1n : -1n)).toString(), source: 'unknown' };
}

export async function scanRobinhoodWallet(input: WalletScanInput, fetcher: typeof fetch = fetch): Promise<WalletActivityBatch> {
  const wallet = normalizeWatchlistAddress('robinhood', input.walletAddress);
  const url = process.env.ROBINHOOD_RPC_URL?.trim() || 'https://rpc.mainnet.chain.robinhood.com';
  if (BigInt(String(await rpc(url, 'eth_chainId', [], fetcher))) !== 4663n) throw new Error('ROBINHOOD_CHAIN_ID_MISMATCH');
  // Finalized blocks avoid notifying on short-lived fork activity.
  const block = record(await rpc(url, 'eth_getBlockByNumber', ['finalized', false], fetcher));
  const latest = BigInt(String(block.number));
  const priorHead = input.cursor.head === undefined ? null : BigInt(String(input.cursor.head));
  let historyEnd = input.cursor.historyEnd === undefined ? latest : BigInt(String(input.cursor.historyEnd));
  let head = priorHead ?? latest;
  const topic = `0x${wallet.slice(2).padStart(64, '0')}`;
  const logs: unknown[] = [];
  async function range(from: bigint, to: bigint, backwards: boolean) {
    let lo = from, hi = to;
    for (;;) {
      try {
        const responses = await Promise.all([[TRANSFER_TOPIC, null, topic], [TRANSFER_TOPIC, topic]].map(topics =>
          rpc(url, 'eth_getLogs', [{ fromBlock: hex(lo), toBlock: hex(hi), topics }], fetcher)));
        for (const result of responses) {
          if (!Array.isArray(result)) throw new Error('INVALID_LOG_RESPONSE');
          logs.push(...result);
        }
        return { from: lo, to: hi };
      } catch (error) {
        if (lo === hi) throw error;
        const size = (hi - lo) / 2n;
        if (backwards) lo = hi - size; else hi = lo + size;
      }
    }
  }
  if (priorHead !== null && latest > priorHead) {
    const end = latest < priorHead + 2000n ? latest : priorHead + 2000n;
    head = (await range(priorHead + 1n, end, false)).to;
  }
  if (historyEnd >= 0n) {
    const start = historyEnd >= 1999n ? historyEnd - 1999n : 0n;
    historyEnd = (await range(start, historyEnd, true)).from - 1n;
  }
  const activities: OverlapActivity[] = [];
  const tokens = new Set(input.knownTokens.map(addr));
  const receipts = new Map<string, Record<string, unknown>>(), transactions = new Map<string, Record<string, unknown>>();
  let historyVerified = input.cursor.historyVerified !== false;
  for (const raw of new Map(logs.map(raw => { const l = record(raw); return [`${l.transactionHash}:${l.logIndex}`, raw]; })).values()) {
    const log = record(raw), movement = decodeEvmMovement(raw, wallet);
    if (!movement) continue;
    tokens.add(movement.tokenAddress);
    const hash = String(log.transactionHash);
    if (!receipts.has(hash)) {
      const [receipt, tx] = await Promise.all([
        rpc(url, 'eth_getTransactionReceipt', [hash], fetcher), rpc(url, 'eth_getTransactionByHash', [hash], fetcher),
      ]);
      if (receipt === null || tx === null) historyVerified = false;
      receipts.set(hash, record(receipt)); transactions.set(hash, record(tx));
    }
    const receipt = receipts.get(hash)!, tx = transactions.get(hash)!;
    if (receipt.status !== '0x1') { historyVerified = false; continue; }
    const sender = `0x${String(list(log.topics)[1]).slice(-40)}`.toLowerCase();
    const swapLog = list(receipt.logs).map(record).find(l => addr(l.address) === sender && SWAP_TOPICS.has(addr(list(l.topics)[0])));
    if (swapLog && BigInt(movement.amount) > 0n) {
      // Validate that the sending pool actually pairs this token; event names alone are insufficient.
      const pair = await Promise.all(['0x0dfe1681', '0xd21220a7'].map(data =>
        rpc(url, 'eth_call', [{ to: sender, data }, hex(latest)], fetcher).catch(() => null)));
      if (pair.some(value => typeof value === 'string' && value.length === 66 && `0x${value.slice(-40)}`.toLowerCase() === movement.tokenAddress)) movement.source = 'buy';
    } else if (addr(tx.to) === movement.tokenAddress && /^0x(a9059cbb|23b872dd)/.test(String(tx.input))) movement.source = 'transfer';
    activities.push(movement);
  }
  const balances: OverlapBalance[] = [];
  for (const tokenAddress of tokens) {
    const [quantity, decimals] = await Promise.all([
      rpc(url, 'eth_call', [{ to: tokenAddress, data: `0x70a08231${wallet.slice(2).padStart(64, '0')}` }, hex(latest)], fetcher),
      rpc(url, 'eth_call', [{ to: tokenAddress, data: '0x313ce567' }, hex(latest)], fetcher).catch(() => '0x0'),
    ]);
    const scale = Number(BigInt(String(decimals)));
    if (scale < 0 || scale > 255) throw new Error('INVALID_TOKEN_DECIMALS');
    balances.push({ tokenAddress, quantity: BigInt(String(quantity)).toString(), decimals: scale });
  }
  const backfillComplete = historyEnd < 0n && head >= latest;
  return { network: 'robinhood', walletAddress: wallet, revision: input.revision,
    cursor: { head: head.toString(), historyEnd: historyEnd.toString(), historyVerified },
    observedAt: new Date().toISOString(), activities, balances, balancesComplete: backfillComplete,
    backfillComplete, historyVerified: backfillComplete && historyVerified };
}
