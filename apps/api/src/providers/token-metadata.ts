import { PublicKey } from '@solana/web3.js';
import type { WatchlistNetwork } from '@cti/shared';
import { getPumpFomoCoin, isPumpFomoConfigured } from './pumpfomo-client.js';

export type TokenMetadataStatus =
  | 'resolved'
  | 'unresolved'
  | 'unconfigured'
  | 'provider_error';

export interface TokenMetadataResult {
  name: string | null;
  symbol: string | null;
  imageUrl?: string | null;
  source: string | null;
  status: TokenMetadataStatus;
  fetchedAt: Date;
}

const METADATA_PROGRAM_ID = new PublicKey(
  'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s',
);
const ROBINHOOD_CHAIN_ID = '0x1237';
const DEVELOPMENT_RPC_URLS: Record<WatchlistNetwork, string> = {
  solana: 'https://api.mainnet-beta.solana.com',
  robinhood: 'https://rpc.mainnet.chain.robinhood.com',
};

type Fetcher = typeof fetch;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export class TokenMetadataResolver {
  private readonly cache = new Map<string, { result: TokenMetadataResult; expiresAt: number }>();
  private readonly inFlight = new Map<string, Promise<TokenMetadataResult>>();
  constructor(private readonly fetcher: Fetcher = fetch, private readonly options: { directRpcOnly?: boolean } = {}) {}

  async resolve(
    network: WatchlistNetwork,
    address: string,
    options: { refresh?: boolean; includePumpFomo?: boolean } = {},
  ): Promise<TokenMetadataResult> {
    const includePumpFomo = options.includePumpFomo !== false;
    const key = `${network}:${address}:${includePumpFomo ? 'provider' : 'rpc-only'}`;
    const saved = this.cache.get(key);
    if (!options.refresh && saved && saved.expiresAt > Date.now()) return saved.result;
    const pending = this.inFlight.get(key);
    if (pending) return pending;
    const request = this.resolveUncached(network, address, includePumpFomo).then((result) => {
      if (this.cache.size >= 5_000) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, { result, expiresAt: Date.now() + (result.status === 'resolved' ? 600_000 : 60_000) });
      return result;
    }).finally(() => { this.inFlight.delete(key); });
    this.inFlight.set(key, request);
    return request;
  }

  private async resolveUncached(network: WatchlistNetwork, address: string, includePumpFomo: boolean): Promise<TokenMetadataResult> {
    let coin: Awaited<ReturnType<typeof getPumpFomoCoin>> = null;
    if (includePumpFomo && network === 'solana' && isPumpFomoConfigured()) {
      try { coin = await getPumpFomoCoin(address, this.fetcher); }
      catch { /* Optional logo enrichment must not prevent RPC lookup or saving. */ }
      if (coin?.name && coin.symbol)
        return { ...coin, source: 'pumpfomo.com', status: 'resolved', fetchedAt: new Date() };
    }
    const rpc = await this.resolveRpc(network, address);
    if (!coin) return { ...rpc, imageUrl: null };
    const name = rpc.name || coin.name;
    const symbol = rpc.symbol || coin.symbol;
    return {
      ...rpc, name, symbol, imageUrl: coin.imageUrl,
      source: coin.imageUrl || coin.name || coin.symbol ? 'pumpfomo.com' : rpc.source,
      status: name || symbol ? 'resolved' : rpc.status,
    };
  }

  private async resolveRpc(network: WatchlistNetwork, address: string): Promise<TokenMetadataResult> {
    const fetchedAt = new Date();
    const rpcUrl = this.rpcUrl(network);
    if (!rpcUrl)
      return {
        name: null,
        symbol: null,
        source: null,
        status: 'unconfigured',
        fetchedAt,
      };

    try {
      const metadata: {
        name: string | null;
        symbol: string | null;
        source?: string;
      } =
        network === 'solana'
          ? await this.resolveSolana(rpcUrl, address)
          : await this.resolveRobinhood(rpcUrl, address);
      return {
        ...metadata,
        source:
          metadata.source ??
          (network === 'solana' ? 'solana-metaplex-rpc' : 'robinhood-erc20-rpc'),
        status: metadata.name || metadata.symbol ? 'resolved' : 'unresolved',
        fetchedAt,
      };
    } catch {
      // Provider URLs and payloads may contain secrets; return a safe status only.
      return {
        name: null,
        symbol: null,
        source: null,
        status: 'provider_error',
        fetchedAt,
      };
    }
  }

  private rpcUrl(network: WatchlistNetwork): string | null {
    const configured =
      network === 'solana'
        ? process.env.SOLANA_RPC_URL
        : process.env.ROBINHOOD_RPC_URL;
    if (configured?.trim()) return configured.trim();
    if (!this.options.directRpcOnly && network === 'solana' && process.env.HELIUS_API_KEY)
      return `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(process.env.HELIUS_API_KEY)}`;
    return DEVELOPMENT_RPC_URLS[network];
  }

  private async rpc(url: string, method: string, params: unknown[]) {
    const response = await this.fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error('RPC request failed');
    const payload: unknown = await response.json();
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('result' in payload) ||
      'error' in payload
    )
      throw new Error('Invalid RPC response');
    return (payload as { result: unknown }).result;
  }

  private async resolveSolana(
    url: string,
    mint: string,
  ): Promise<{ name: string | null; symbol: string | null; source?: string }> {
    const [metadataAddress] = PublicKey.findProgramAddressSync(
      [
        Buffer.from('metadata'),
        METADATA_PROGRAM_ID.toBuffer(),
        new PublicKey(mint).toBuffer(),
      ],
      METADATA_PROGRAM_ID,
    );
    const result = await this.rpc(url, 'getAccountInfo', [
      metadataAddress.toBase58(),
      { encoding: 'base64', commitment: 'confirmed' },
    ]);
    if (typeof result !== 'object' || result === null || !('value' in result))
      throw new Error('Invalid Solana account response');
    const value = (result as { value: unknown }).value;
    let metadata = { name: null, symbol: null } as {
      name: string | null;
      symbol: string | null;
      source?: string;
    };
    if (value !== null) {
      if (typeof value !== 'object' || !('data' in value))
        throw new Error('Invalid Solana metadata account');
      const account = value as { owner?: unknown; data: unknown };
      if (account.owner === METADATA_PROGRAM_ID.toBase58()) {
        if (
          !Array.isArray(account.data) ||
          typeof account.data[0] !== 'string' ||
          account.data[1] !== 'base64'
        )
          throw new Error('Unsupported Solana account encoding');
        metadata = parseMetaplexMetadata(Buffer.from(account.data[0], 'base64'));
      }
    }
    if (metadata.name || metadata.symbol) return metadata;

    // Pump.fun mints commonly store their ticker in the Token-2022 mint extension
    // instead of a Metaplex metadata PDA.
    const mintResult = await this.rpc(url, 'getAccountInfo', [
      mint,
      { encoding: 'jsonParsed', commitment: 'confirmed' },
    ]);
    if (
      typeof mintResult !== 'object' ||
      mintResult === null ||
      !('value' in mintResult)
    )
      return metadata;
    const mintValue = (mintResult as { value: unknown }).value;
    if (typeof mintValue !== 'object' || mintValue === null || !('data' in mintValue))
      return metadata;
    const parsed = asRecord((mintValue as { data: unknown }).data);
    const parsedData = asRecord(parsed?.parsed);
    const info = asRecord(parsedData?.info);
    if (!Array.isArray(info?.extensions)) return metadata;
    const tokenMetadata = info.extensions
      .map(asRecord)
      .find((extension) => extension?.extension === 'tokenMetadata');
    const state = asRecord(tokenMetadata?.state);
    if (state?.mint !== mint) return metadata;
    const name = typeof state?.name === 'string' ? state.name.trim() || null : null;
    const symbol =
      typeof state?.symbol === 'string' ? state.symbol.trim() || null : null;
    if (name || symbol)
      return { name, symbol, source: 'solana-token-2022-rpc' };
    return metadata;
  }

  private async resolveRobinhood(url: string, address: string) {
    const chainId = await this.rpc(url, 'eth_chainId', []);
    if (
      typeof chainId !== 'string' ||
      BigInt(chainId).toString(16).toLowerCase() !== ROBINHOOD_CHAIN_ID.slice(2)
    )
      throw new Error('Configured RPC is not Robinhood Chain mainnet');
    const [nameResult, symbolResult] = await Promise.all([
      this.rpc(url, 'eth_call', [
        { to: address, data: '0x06fdde03' },
        'latest',
      ]),
      this.rpc(url, 'eth_call', [
        { to: address, data: '0x95d89b41' },
        'latest',
      ]),
    ]);
    return {
      name: decodeEvmString(nameResult),
      symbol: decodeEvmString(symbolResult),
    };
  }
}

function parseMetaplexMetadata(data: Buffer) {
  // Metadata account: key, update authority, mint, then Borsh strings name/symbol/URI.
  let offset = 1 + 32 + 32;
  const readString = () => {
    if (offset + 4 > data.length) throw new Error('Truncated metadata account');
    const length = data.readUInt32LE(offset);
    offset += 4;
    if (length > data.length - offset)
      throw new Error('Invalid metadata string length');
    const value = data
      .subarray(offset, offset + length)
      .toString('utf8')
      .replaceAll('\0', '')
      .trim();
    offset += length;
    return value || null;
  };
  return { name: readString(), symbol: readString() };
}

function decodeEvmString(value: unknown): string | null {
  if (typeof value !== 'string' || !/^0x[0-9a-f]*$/i.test(value)) return null;
  const bytes = Buffer.from(value.slice(2), 'hex');
  if (bytes.length === 0) return null;

  // Standard ABI dynamic string: offset word, length word, UTF-8 bytes.
  if (bytes.length >= 64) {
    const offset = Number(BigInt(`0x${bytes.subarray(0, 32).toString('hex')}`));
    if (Number.isSafeInteger(offset) && offset + 32 <= bytes.length) {
      const length = Number(
        BigInt(`0x${bytes.subarray(offset, offset + 32).toString('hex')}`),
      );
      if (
        Number.isSafeInteger(length) &&
        length <= bytes.length - offset - 32
      ) {
        const decoded = bytes
          .subarray(offset + 32, offset + 32 + length)
          .toString('utf8')
          .trim();
        if (decoded) return decoded;
      }
    }
  }

  // Some older contracts return bytes32 rather than a dynamic string.
  const decoded = bytes
    .subarray(0, 32)
    .toString('utf8')
    .replace(/\0+$/, '')
    .trim();
  return decoded || null;
}
