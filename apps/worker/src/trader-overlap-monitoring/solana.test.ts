import { afterEach, describe, expect, it, vi } from 'vitest';
import { scanSolanaWallet, decodeSolanaActivity } from './solana.js';
const wallet = '11111111111111111111111111111111';
const mint = 'So11111111111111111111111111111111111111112';
const program = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const balance = (amount: string) => ({ accountIndex: 1, owner: wallet, mint, uiTokenAmount: { amount, decimals: 9 } });
function transaction(before: string, after: string, programId = program) {
  return { slot: 5, meta: { err: null, fee: 5000, preBalances: [1000000000], postBalances: [500000000], preTokenBalances: [balance(before)], postTokenBalances: [balance(after)], innerInstructions: [] },
    transaction: { message: { accountKeys: [{ pubkey: wallet }], instructions: [{ programId, parsed: { type: 'transfer', info: {} } }] } } };
}
afterEach(() => vi.unstubAllEnvs());
describe('direct Solana overlap scanning', () => {
  it('classifies plain movements, recognized swaps, and unknown program arrivals separately', () => {
    expect(decodeSolanaActivity(transaction('0', '100'), wallet, 'a', 0)[0]).toMatchObject({ amount: '100', source: 'transfer' });
    expect(decodeSolanaActivity(transaction('100', '0'), wallet, 'b', 0)[0]?.amount).toBe('-100');
    const swap = transaction('0', '100', 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4');
    expect(decodeSolanaActivity(swap, wallet, 'c', 0)[0]?.source).toBe('buy');
    expect(decodeSolanaActivity(transaction('0', '100', 'unrecognized'), wallet, 'd', 0)[0]?.source).toBe('unknown');
  });
  it('enumerates both token programs and deduplicates token-account and owner history', async () => {
    vi.stubEnv('HELIUS_API_KEY', 'must-not-be-used');
    vi.stubEnv('SOLANA_RPC_URL', '');
    const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      expect(String(url)).toBe('https://api.mainnet-beta.solana.com');
      const { method, params } = JSON.parse(String(init?.body));
      const result = method === 'getTokenAccountsByOwner' ? { value: params[1].programId === program ? [{ pubkey: 'token-account', account: { data: { parsed: { info: { mint, tokenAmount: { amount: '100', decimals: 9 } } } } } }] : [] }
        : method === 'getSignaturesForAddress' ? [{ signature: 'sig', slot: 5, err: null }]
        : method === 'getTransaction' ? transaction('0', '100')
        : method === 'getBlock' ? { signatures: ['sig'] } : null;
      return Response.json({ jsonrpc: '2.0', id: 1, result });
    });
    const result = await scanSolanaWallet({ network: 'solana', walletAddress: wallet, revision: 0, cursor: {}, knownTokens: [] }, fetcher);
    expect(result.balances).toEqual([{ tokenAddress: mint, quantity: '100', decimals: 9 }]);
    expect(result.activities).toHaveLength(1);
    expect(result.backfillComplete).toBe(true);
  });
  it('does not consume a cursor when a historical transaction RPC error is transient', async () => {
    const fetcher = async (_: URL | RequestInfo, init?: RequestInit) => {
      const { method } = JSON.parse(String(init?.body));
      if (method === 'getTokenAccountsByOwner') return Response.json({ result: { value: [] } });
      if (method === 'getSignaturesForAddress') return Response.json({ result: [{ signature: 'retry', slot: 5, err: null }] });
      if (method === 'getTransaction') return Response.json({ error: { code: -32005, message: 'Node is unhealthy' } });
      return Response.json({ result: null });
    };
    await expect(scanSolanaWallet({ network: 'solana', walletAddress: wallet, revision: 0, cursor: {}, knownTokens: [] }, fetcher)).rejects.toThrow();
  });
  it('advances across permanently unavailable transaction history and keeps later readable activity', async () => {
    const fetcher = async (_: URL | RequestInfo, init?: RequestInit) => {
      const { method, params } = JSON.parse(String(init?.body));
      if (method === 'getTokenAccountsByOwner') return Response.json({ result: { value: [] } });
      if (method === 'getSignaturesForAddress') return Response.json({ result: [
        { signature: 'unavailable', slot: 6, err: null }, { signature: 'readable', slot: 5, err: null },
      ] });
      if (method === 'getTransaction' && params[0] === 'unavailable') return Response.json({ error: { code: -32011, message: 'Transaction history is not available from this node' } });
      if (method === 'getTransaction') return Response.json({ result: transaction('0', '100') });
      if (method === 'getBlock') return Response.json({ result: { signatures: ['readable'] } });
      return Response.json({ result: null });
    };
    const result = await scanSolanaWallet({ network: 'solana', walletAddress: wallet, revision: 0, cursor: {}, knownTokens: [] }, fetcher);
    expect(result.activities.map(activity => activity.id)).toEqual(['readable:' + mint]);
    expect(result.backfillComplete).toBe(true);
    expect(result.historyVerified).toBe(false);
  });
  it('continues with unknown history coverage when an old block is permanently unavailable', async () => {
    const fetcher = async (_: URL | RequestInfo, init?: RequestInit) => {
      const { method } = JSON.parse(String(init?.body));
      if (method === 'getTokenAccountsByOwner') return Response.json({ result: { value: [] } });
      if (method === 'getSignaturesForAddress') return Response.json({ result: [{ signature: 'missing-block', slot: 5, err: null }] });
      if (method === 'getTransaction') return Response.json({ result: transaction('0', '100') });
      if (method === 'getBlock') return Response.json({ error: { code: -32001, message: 'Block cleaned up' } });
      return Response.json({ result: null });
    };
    const result = await scanSolanaWallet({ network: 'solana', walletAddress: wallet, revision: 0, cursor: {}, knownTokens: [] }, fetcher);
    expect(result.backfillComplete).toBe(true);
    expect(result.historyVerified).toBe(false);
    expect(result.activities).toHaveLength(1);
  });
  it('retries an unavailable signature page without completing historical coverage', async () => {
    let signatureCalls = 0;
    const fetcher = async (_: URL | RequestInfo, init?: RequestInit) => {
      const { method } = JSON.parse(String(init?.body));
      if (method === 'getTokenAccountsByOwner') return Response.json({ result: { value: [] } });
      if (method === 'getSignaturesForAddress') { signatureCalls++; return Response.json({ error: { code: -32011, message: 'Transaction history is not available from this node' } }); }
      return Response.json({ result: null });
    };
    const first = await scanSolanaWallet({ network: 'solana', walletAddress: wallet, revision: 0, cursor: {}, knownTokens: [] }, fetcher);
    expect(first.backfillComplete).toBe(false);
    expect(first.historyVerified).toBe(false);
    const retry = await scanSolanaWallet({ network: 'solana', walletAddress: wallet, revision: 1, cursor: first.cursor, knownTokens: [] }, fetcher);
    expect(retry.backfillComplete).toBe(false);
    expect(signatureCalls).toBe(2);
  });
  it('marks missing transaction history unknown without presenting it as verified', async () => {
    const fetcher = async (_: URL | RequestInfo, init?: RequestInit) => {
      const { method } = JSON.parse(String(init?.body));
      return Response.json({ result: method === 'getTokenAccountsByOwner' ? { value: [] } : method === 'getSignaturesForAddress' ? [{ signature: 'pruned', err: null }] : null });
    };
    const result = await scanSolanaWallet({ network: 'solana', walletAddress: wallet, revision: 0, cursor: {}, knownTokens: [] }, fetcher);
    expect(result.historyVerified).toBe(false);
    expect(result.backfillComplete).toBe(true);
  });
});
