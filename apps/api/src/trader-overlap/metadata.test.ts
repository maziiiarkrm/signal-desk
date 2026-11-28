import { afterEach, expect, it, vi } from 'vitest';
import { TokenMetadataResolver } from '../providers/token-metadata.js';
import { enrichOverlapNotice } from './metadata.js';
afterEach(() => vi.unstubAllEnvs());
it('fetches names and logos without a Helius fallback and retains address on failure', async () => {
  vi.stubEnv('HELIUS_API_KEY', 'forbidden'); vi.stubEnv('PUMPFOMO_API_KEY', 'metadata-key'); vi.stubEnv('SOLANA_RPC_URL', '');
  const mint = 'So11111111111111111111111111111111111111112';
  const calls: string[] = [];
  const fetcher = async (url: URL | RequestInfo) => { calls.push(String(url)); return Response.json({ data: { mint, name: 'Wrapped SOL', symbol: 'WSOL', image_uri: 'https://example.test/wsol.png' } }); };
  const input = { template: 'trader_overlap_event', alertName: 'Rule', eventType: 'matched', network: 'solana', coinAddress: mint, traders: [], unknownTraders: [], required: 1, acquisition: 'any', occurredAt: new Date().toISOString() };
  const enriched = await enrichOverlapNotice(input, new TokenMetadataResolver(fetcher, { directRpcOnly: true }));
  expect(enriched).toMatchObject({ coinName: 'Wrapped SOL', coinImageUrl: 'https://example.test/wsol.png' });
  expect(calls.every(url => !url.includes('helius') && !url.includes('bitquery'))).toBe(true);
  vi.stubEnv('PUMPFOMO_API_KEY', '');
  const failed = await enrichOverlapNotice(input, new TokenMetadataResolver(async url => { expect(String(url)).not.toContain('helius'); throw new Error('offline'); }, { directRpcOnly: true }));
  expect(failed).toMatchObject({ coinAddress: mint, coinName: null, coinImageUrl: null });
});
