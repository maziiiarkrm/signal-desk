import { afterEach, expect, it, vi } from 'vitest';
import { scanRobinhoodWallet, decodeEvmMovement, TRANSFER_TOPIC } from './robinhood.js';
const wallet = `0x${'ab'.repeat(20)}`, sender = `0x${'cd'.repeat(20)}`, token = `0x${'ef'.repeat(20)}`;
const topic = (address: string) => `0x${address.slice(2).padStart(64, '0')}`;
const log = { address: token, topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', topic(sender), topic(wallet)], data: `0x${'64'.padStart(64, '0')}`, transactionHash: '0xtx', blockNumber: '0x5', transactionIndex: '0x1', logIndex: '0x2', removed: false };
afterEach(() => vi.unstubAllEnvs());
it('decodes ERC20 inbound/outbound amounts and excludes NFT/native and self transfers', () => {
  expect(decodeEvmMovement(log, wallet)).toMatchObject({ amount: '100', tokenAddress: token });
  expect(decodeEvmMovement(log, sender)?.amount).toBe('-100');
  expect(decodeEvmMovement({ ...log, topics: [...log.topics, topic(wallet)] }, wallet)).toBeNull();
  expect(decodeEvmMovement({ ...log, topics: [TRANSFER_TOPIC, topic(wallet), topic(wallet)] }, wallet)).toBeNull();
});
it('discovers ERC20s from direct logs and classifies a plain transfer with current balance', async () => {
  vi.stubEnv('BITQUERY_API_TOKEN', 'unused'); vi.stubEnv('ROBINHOOD_RPC_URL', '');
  const fetcher = async (url: URL | RequestInfo, init?: RequestInit) => {
    expect(String(url)).toBe('https://rpc.mainnet.chain.robinhood.com');
    const { method, params } = JSON.parse(String(init?.body));
    const result = method === 'eth_chainId' ? '0x1237' : method === 'eth_getBlockByNumber' ? { number: '0xa', hash: '0xblock' }
      : method === 'eth_getLogs' ? [log]
      : method === 'eth_getTransactionReceipt' ? { status: '0x1', logs: [log] }
      : method === 'eth_getTransactionByHash' ? { to: token, input: '0xa9059cbb' + topic(wallet).slice(2) + log.data.slice(2) }
      : method === 'eth_call' ? params[0].data === '0x313ce567' ? '0x6' : '0x64' : null;
    return Response.json({ result });
  };
  const result = await scanRobinhoodWallet({ network: 'robinhood', walletAddress: wallet, revision: 0, cursor: {}, knownTokens: [] }, fetcher);
  expect(result.activities).toHaveLength(1);
  expect(result.activities[0]?.source).toBe('transfer');
  expect(result.balances).toEqual([{ tokenAddress: token, quantity: '100', decimals: 6 }]);
  expect(result.backfillComplete).toBe(true);
});
it('rejects the wrong chain and does not return a cursor after a failed range', async () => {
  await expect(scanRobinhoodWallet({ network: 'robinhood', walletAddress: wallet, revision: 0, cursor: {}, knownTokens: [] }, async () => Response.json({ result: '0x1' }))).rejects.toThrow('CHAIN_ID');
});
it('shrinks rejected log ranges while retaining unscanned history', async () => {
  const ranges: Array<[number, number]> = [];
  const fetcher = async (_: URL | RequestInfo, init?: RequestInit) => {
    const { method, params } = JSON.parse(String(init?.body));
    if (method === 'eth_getLogs') {
      const from = Number(BigInt(params[0].fromBlock)), to = Number(BigInt(params[0].toBlock)); ranges.push([from, to]);
      return Response.json(to - from > 10 ? { error: { code: -32005 } } : { result: [] });
    }
    return Response.json({ result: method === 'eth_chainId' ? '0x1237' : { number: '0x100', hash: '0xblock' } });
  };
  const result = await scanRobinhoodWallet({ network: 'robinhood', walletAddress: wallet, revision: 0, cursor: {}, knownTokens: [] }, fetcher);
  expect(result.backfillComplete).toBe(false);
  expect(ranges.at(-1)![1] - ranges.at(-1)![0]).toBeLessThanOrEqual(10);
  expect(BigInt(String(result.cursor.historyEnd))).toBeGreaterThan(0n);
});
