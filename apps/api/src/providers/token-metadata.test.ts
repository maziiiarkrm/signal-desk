import { PublicKey } from '@solana/web3.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TokenMetadataResolver } from './token-metadata.js';

const metadataProgram = new PublicKey(
  'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s',
);

function jsonResponse(result: unknown) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function abiString(value: string) {
  const text = Buffer.from(value, 'utf8');
  const paddedLength = Math.ceil(text.length / 32) * 32;
  const word = (number: number) =>
    BigInt(number).toString(16).padStart(64, '0');
  return `0x${word(32)}${word(text.length)}${text.toString('hex').padEnd(paddedLength * 2, '0')}`;
}

function borshString(value: string) {
  const text = Buffer.from(value, 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32LE(text.length);
  return Buffer.concat([length, text]);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('TokenMetadataResolver', () => {
  it('reads PumpFomo names/logos, deduplicates concurrent lookup/save requests, and caches metadata', async () => {
    vi.stubEnv('PUMPFOMO_API_KEY', 'pumpfomo-test-key');
    const mint = '11111111111111111111111111111111';
    const fetcher = vi.fn(async () => Response.json({ data: { mint, name: 'Pump', symbol: 'PUMP', image_uri: 'https://example.test/pump.png' } }));
    const resolver = new TokenMetadataResolver(fetcher);
    const [first, second] = await Promise.all([resolver.resolve('solana', mint), resolver.resolve('solana', mint)]);
    expect(first).toMatchObject({ name: 'Pump', symbol: 'PUMP', imageUrl: 'https://example.test/pump.png', source: 'pumpfomo.com', status: 'resolved' });
    expect(second).toEqual(first);
    await resolver.resolve('solana', mint);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await resolver.resolve('solana', mint, { refresh: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('falls back to RPC names when optional PumpFomo logo enrichment fails', async () => {
    vi.stubEnv('PUMPFOMO_API_KEY', 'pumpfomo-test-key');
    vi.stubEnv('SOLANA_RPC_URL', 'https://rpc.example.test/solana');
    const mint = '11111111111111111111111111111111';
    const accountData = Buffer.concat([Buffer.from([4]), Buffer.alloc(64), borshString('RPC coin'), borshString('RPC'), borshString('https://unused.example.test/metadata')]);
    const fetcher = vi.fn(async (input: URL | RequestInfo) => String(input).includes('pumpfomo.com')
      ? Response.json({ error: { code: 'scope_missing' } }, { status: 403 })
      : jsonResponse({ value: { owner: metadataProgram.toBase58(), data: [accountData.toString('base64'), 'base64'] } }));
    expect(await new TokenMetadataResolver(fetcher).resolve('solana', mint)).toMatchObject({ name: 'RPC coin', symbol: 'RPC', imageUrl: null, status: 'resolved' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('resolves Robinhood ERC-20 metadata only after verifying chain ID', async () => {
    vi.stubEnv('ROBINHOOD_RPC_URL', 'https://rpc.example.test/rh');
    const requests: Array<{ url: string; method: string; params: unknown[] }> =
      [];
    const fetcher = vi.fn(
      async (input: URL | RequestInfo, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as {
          method: string;
          params: unknown[];
        };
        requests.push({ url: String(input), ...body });
        if (body.method === 'eth_chainId') return jsonResponse('0x1237');
        if (body.method === 'eth_call') {
          const call = body.params[0] as { data: string };
          return jsonResponse(
            call.data === '0x06fdde03'
              ? abiString('Robinhood Token')
              : abiString('RHT'),
          );
        }
        throw new Error(`Unexpected RPC method: ${body.method}`);
      },
    ) as unknown as typeof fetch;

    const result = await new TokenMetadataResolver(fetcher).resolve(
      'robinhood',
      `0x${'ab'.repeat(20)}`,
    );

    expect(result).toMatchObject({
      name: 'Robinhood Token',
      symbol: 'RHT',
      source: 'robinhood-erc20-rpc',
      status: 'resolved',
    });
    expect(requests).toHaveLength(3);
    expect(requests.map((request) => request.method)).toEqual([
      'eth_chainId',
      'eth_call',
      'eth_call',
    ]);
    expect(
      requests.every(
        (request) => request.url === 'https://rpc.example.test/rh',
      ),
    ).toBe(true);
  });

  it('does not query token metadata through a non-Robinhood EVM endpoint', async () => {
    vi.stubEnv('ROBINHOOD_RPC_URL', 'https://wrong-chain.example.test');
    const fetcher = vi.fn(async () =>
      jsonResponse('0x1'),
    ) as unknown as typeof fetch;

    const result = await new TokenMetadataResolver(fetcher).resolve(
      'robinhood',
      `0x${'ab'.repeat(20)}`,
    );

    expect(result.status).toBe('provider_error');
    expect(result.name).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reads Solana Metaplex name and symbol from the metadata PDA', async () => {
    vi.stubEnv('SOLANA_RPC_URL', 'https://rpc.example.test/solana');
    const mint = 'So11111111111111111111111111111111111111112';
    const [metadataAddress] = PublicKey.findProgramAddressSync(
      [
        Buffer.from('metadata'),
        metadataProgram.toBuffer(),
        new PublicKey(mint).toBuffer(),
      ],
      metadataProgram,
    );
    const accountData = Buffer.concat([
      Buffer.from([4]),
      Buffer.alloc(64),
      borshString('Example Solana Coin'),
      borshString('ESC'),
      borshString('https://metadata.example.test/coin.json'),
    ]);
    const fetcher = vi.fn(async () =>
      jsonResponse({
        value: {
          owner: metadataProgram.toBase58(),
          data: [accountData.toString('base64'), 'base64'],
        },
      }),
    ) as unknown as typeof fetch;

    const result = await new TokenMetadataResolver(fetcher).resolve(
      'solana',
      mint,
    );

    expect(result).toMatchObject({
      name: 'Example Solana Coin',
      symbol: 'ESC',
      source: 'solana-metaplex-rpc',
      status: 'resolved',
    });
    const request = JSON.parse(
      String(vi.mocked(fetcher).mock.calls[0]?.[1]?.body),
    ) as {
      params: [string];
    };
    expect(request.params[0]).toBe(metadataAddress.toBase58());
  });

  it('returns unresolved when a valid Solana mint has no Metaplex metadata account', async () => {
    vi.stubEnv('SOLANA_RPC_URL', 'https://rpc.example.test/solana');
    const fetcher = vi.fn(async () =>
      jsonResponse({ value: null }),
    ) as unknown as typeof fetch;

    const result = await new TokenMetadataResolver(fetcher).resolve(
      'solana',
      'So11111111111111111111111111111111111111112',
    );

    expect(result).toMatchObject({
      name: null,
      symbol: null,
      source: 'solana-metaplex-rpc',
      status: 'unresolved',
    });
  });

  it('resolves Token-2022 mint-extension ticker metadata when no Metaplex PDA exists', async () => {
    vi.stubEnv('SOLANA_RPC_URL', 'https://rpc.example.test/solana');
    const mint = '7vyJZqYnbYEVcmptsvf57iUfLtVkrWZisNKtPTvhpump';
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ value: null }))
      .mockResolvedValueOnce(
        jsonResponse({
          value: {
            owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
            data: {
              parsed: {
                type: 'mint',
                info: {
                  mint,
                  extensions: [
                    {
                      extension: 'tokenMetadata',
                      state: { mint, name: 'Fly Aura', symbol: 'FLYAURA' },
                    },
                  ],
                },
              },
            },
          },
        }),
      ) as unknown as typeof fetch;

    const result = await new TokenMetadataResolver(fetcher).resolve('solana', mint);

    expect(result).toMatchObject({
      name: 'Fly Aura',
      symbol: 'FLYAURA',
      source: 'solana-token-2022-rpc',
      status: 'resolved',
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('uses the public Robinhood RPC for coin metadata in production when no override is configured', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    delete process.env.ROBINHOOD_RPC_URL;
    const requests: string[] = [];
    const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      requests.push(String(input));
      const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
      expect(String(input)).toBe('https://rpc.mainnet.chain.robinhood.com');
      if (body.method === 'eth_chainId') return jsonResponse('0x1237');
      if (body.method === 'eth_call') {
        const call = body.params[0] as { data: string };
        return jsonResponse(call.data === '0x06fdde03' ? abiString('Public RH token') : abiString('PRH'));
      }
      throw new Error(`Unexpected method ${body.method}`);
    }) as unknown as typeof fetch;

    const result = await new TokenMetadataResolver(fetcher).resolve(
      'robinhood',
      `0x${'ab'.repeat(20)}`,
    );

    expect(result).toMatchObject({ name: 'Public RH token', symbol: 'PRH', status: 'resolved', source: 'robinhood-erc20-rpc' });
    expect(requests).toHaveLength(3);
  });
});
