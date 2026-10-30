import { PublicKey } from '@solana/web3.js';
import type { WatchlistNetwork } from '@cti/shared';

export type TokenMetadataStatus =
  | 'resolved'
  | 'unresolved'
  | 'unconfigured'
  | 'provider_error';

export interface TokenMetadataResult {
  name: string | null;
  symbol: string | null;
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

export class TokenMetadataResolver {
  constructor(private readonly fetcher: Fetcher = fetch) {}

  async resolve(
    network: WatchlistNetwork,
    address: string,
  ): Promise<TokenMetadataResult> {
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
      const metadata =
        network === 'solana'
          ? await this.resolveSolana(rpcUrl, address)
          : await this.resolveRobinhood(rpcUrl, address);
      return {
        ...metadata,
        source:
          network === 'solana' ? 'solana-metaplex-rpc' : 'robinhood-erc20-rpc',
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
    if (network === 'solana' && process.env.HELIUS_API_KEY)
      return `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(process.env.HELIUS_API_KEY)}`;
    if (process.env.NODE_ENV === 'production') return null;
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

  private async resolveSolana(url: string, mint: string) {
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
    if (value === null) return { name: null, symbol: null };
    if (typeof value !== 'object' || value === null || !('data' in value))
      throw new Error('Invalid Solana metadata account');
    const account = value as { owner?: unknown; data: unknown };
    if (account.owner !== METADATA_PROGRAM_ID.toBase58())
      return { name: null, symbol: null };
    if (
      !Array.isArray(account.data) ||
      typeof account.data[0] !== 'string' ||
      account.data[1] !== 'base64'
    )
      throw new Error('Unsupported Solana account encoding');
    return parseMetaplexMetadata(Buffer.from(account.data[0], 'base64'));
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
