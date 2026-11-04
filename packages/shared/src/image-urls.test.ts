import { expect, it } from 'vitest';
import { normalizeImageUrl } from './image-urls.js';

const cid = 'bafkreibyb3hcn7gglvdqpmklfev3fut3eqv3kje54l3to3xzxxbgpt5wjm';

it('uses the same IPFS content on the working gateway for existing URLs and native IPFS URIs', () => {
  const expected = `https://gateway.pinata.cloud/ipfs/${cid}`;
  expect(normalizeImageUrl(`https://ipfs.io/ipfs/${cid}`)).toBe(expected);
  expect(normalizeImageUrl(`ipfs://${cid}`)).toBe(expected);
  expect(normalizeImageUrl(`ipfs://ipfs/${cid}`)).toBe(expected);
  expect(normalizeImageUrl(`https://ipfs.io/ipfs/${cid}/logo.png?width=64`)).toBe(`${expected}/logo.png?width=64`);
  const alonCid = 'QmavnBN2FbwW8o43KYBEQSnjYyGrRZKXbEN6N598dkFCLz';
  expect(normalizeImageUrl(`https://cf-ipfs.com/ipfs/${alonCid}`)).toBe(`https://gateway.pinata.cloud/ipfs/${alonCid}`);
});

it('preserves ordinary image URLs and rejects unsafe or malformed URLs', () => {
  expect(normalizeImageUrl('https://example.test/logo.png')).toBe('https://example.test/logo.png');
  for (const value of [null, '', 'not-a-url', 'javascript:alert(1)', 'https://secret@example.test/logo', 'ipfs://invalid', 'https://example.test/' + 'a'.repeat(2048)])
    expect(normalizeImageUrl(value)).toBeNull();
});
