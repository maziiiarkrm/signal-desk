import type { WatchlistNetwork } from '@prisma/client';
import { normalizeWatchlistAddress } from '@cti/shared';

type Fetcher = typeof fetch;

const SOLANA_TOKEN_PROGRAMS = [
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
];
const ROBINHOOD_CHAIN_ID = '0x1237';

export interface WalletExplorerHolding {
  address: string;
  symbol: string | null;
  quantity: string;
  decimals: number;
}

export interface WalletExplorerActivity {
  signature: string;
  observedAt: string | null;
  successful: boolean;
}

export interface ChainWalletExplorerResult {
  network: WatchlistNetwork;
  address: string;
  provider: string;
  status: 'available' | 'partial' | 'unconfigured' | 'unavailable';
  observedAt: string;
  nativeBalance: { symbol: string; quantity: string } | null;
  tokenHoldings: WalletExplorerHolding[];
  recentActivity: WalletExplorerActivity[];
  capabilities: {
    nativeBalance: 'supported' | 'unavailable' | 'unconfigured';
    tokenHoldings:
      | 'supported'
      | 'partial'
      | 'unavailable'
      | 'unconfigured'
      | 'unsupported';
    recentActivity: 'supported' | 'unavailable' | 'unconfigured' | 'unsupported';
    swapClassification: 'unsupported';
  };
  errorCode: string | null;
  message: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function decimalUnits(value: string, decimals: number): string | null {
  if (!/^\d+$/.test(value) || !Number.isInteger(decimals) || decimals < 0 || decimals > 36)
    return null;
  const raw = BigInt(value);
  if (!decimals) return raw.toString();
  const divisor = 10n ** BigInt(decimals);
  const whole = raw / divisor;
  const fractional = (raw % divisor)
    .toString()
    .padStart(decimals, '0')
    .replace(/0+$/, '');
  return fractional ? `${whole}.${fractional}` : whole.toString();
}

function publicErrorCode(error: unknown) {
  if (
    error instanceof Error &&
    ['RPC_TIMEOUT', 'RPC_RATE_LIMITED', 'RPC_UNAVAILABLE'].includes(error.message)
  )
    return error.message;
  if (error instanceof Error && error.name === 'TimeoutError')
    return 'RPC_TIMEOUT';
  return 'RPC_UNAVAILABLE';
}

function endpointFor(network: WatchlistNetwork) {
  if (network === 'solana') {
    if (process.env.SOLANA_RPC_URL?.trim())
      return { url: process.env.SOLANA_RPC_URL.trim(), provider: 'configured-solana-rpc' };
    if (process.env.HELIUS_API_KEY)
      return {
        url: `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(process.env.HELIUS_API_KEY)}`,
        provider: 'helius-rpc',
      };
    if (process.env.NODE_ENV === 'production') return null;
    return {
      url: 'https://api.mainnet-beta.solana.com',
      provider: 'solana-public-rpc',
    };
  }
  if (process.env.ROBINHOOD_RPC_URL?.trim())
    return {
      url: process.env.ROBINHOOD_RPC_URL.trim(),
      provider: 'configured-robinhood-rpc',
    };
  if (process.env.NODE_ENV === 'production') return null;
  return {
    url: 'https://rpc.mainnet.chain.robinhood.com',
    provider: 'robinhood-public-rpc',
  };
}

export class ChainWalletExplorer {
  constructor(private readonly fetcher: Fetcher = fetch) {}

  async inspect(
    network: WatchlistNetwork,
    suppliedAddress: string,
  ): Promise<ChainWalletExplorerResult> {
    const address = normalizeWatchlistAddress(network, suppliedAddress);
    const observedAt = new Date().toISOString();
    const endpoint = endpointFor(network);
    if (!endpoint)
      return {
        network,
        address,
        provider: network === 'solana' ? 'solana-rpc' : 'robinhood-rpc',
        status: 'unconfigured',
        observedAt,
        nativeBalance: null,
        tokenHoldings: [],
        recentActivity: [],
        capabilities: {
          nativeBalance: 'unconfigured',
          tokenHoldings: 'unconfigured',
          recentActivity: 'unconfigured',
          swapClassification: 'unsupported',
        },
        errorCode: null,
        message: 'Configure a server-side RPC endpoint to inspect this wallet.',
      };
    return network === 'solana'
      ? this.inspectSolana(address, endpoint, observedAt)
      : this.inspectRobinhood(address, endpoint, observedAt);
  }

  private async rpc(url: string, method: string, params: unknown[]) {
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new Error(publicErrorCode(error));
    }
    if (response.status === 429) throw new Error('RPC_RATE_LIMITED');
    if (!response.ok) throw new Error('RPC_UNAVAILABLE');
    const payload: unknown = await response.json().catch(() => null);
    const record = asRecord(payload);
    if (!record || record.error) throw new Error('RPC_UNAVAILABLE');
    return record.result;
  }

  private async inspectSolana(
    address: string,
    endpoint: { url: string; provider: string },
    observedAt: string,
  ): Promise<ChainWalletExplorerResult> {
    const [balanceResult, signatureResult, ...tokenResults] = await Promise.allSettled([
      this.rpc(endpoint.url, 'getBalance', [address, { commitment: 'confirmed' }]),
      this.rpc(endpoint.url, 'getSignaturesForAddress', [
        address,
        { limit: 10, commitment: 'confirmed' },
      ]),
      ...SOLANA_TOKEN_PROGRAMS.map((programId) =>
        this.rpc(endpoint.url, 'getTokenAccountsByOwner', [
          address,
          { programId },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ]),
      ),
    ]);

    let nativeBalance: ChainWalletExplorerResult['nativeBalance'] = null;
    let nativeStatus: ChainWalletExplorerResult['capabilities']['nativeBalance'] = 'unavailable';
    let errorCode: string | null = null;
    if (balanceResult.status === 'fulfilled') {
      const result = asRecord(balanceResult.value);
      const lamports = result?.value;
      if (typeof lamports === 'number' && Number.isSafeInteger(lamports) && lamports >= 0) {
        nativeBalance = {
          symbol: 'SOL',
          quantity: decimalUnits(String(lamports), 9) ?? '0',
        };
        nativeStatus = 'supported';
      } else errorCode = 'RPC_RESPONSE_INVALID';
    } else errorCode = publicErrorCode(balanceResult.reason);

    const totals = new Map<string, { amount: bigint; decimals: number }>();
    let tokenSuccesses = 0;
    for (const result of tokenResults) {
      if (result.status !== 'fulfilled') {
        errorCode ??= publicErrorCode(result.reason);
        continue;
      }
      const value = asRecord(result.value);
      if (!Array.isArray(value?.value)) {
        errorCode ??= 'RPC_RESPONSE_INVALID';
        continue;
      }
      tokenSuccesses += 1;
      for (const item of value.value) {
        const account = asRecord(asRecord(item)?.account);
        const data = asRecord(asRecord(account?.data)?.parsed);
        const info = asRecord(data?.info);
        const mint = typeof info?.mint === 'string' ? info.mint : null;
        const amount = asRecord(info?.tokenAmount);
        const rawAmount = typeof amount?.amount === 'string' ? amount.amount : null;
        const decimals = amount?.decimals;
        if (
          !mint ||
          !rawAmount ||
          !/^\d+$/.test(rawAmount) ||
          typeof decimals !== 'number' ||
          !Number.isInteger(decimals)
        ) {
          errorCode ??= 'TOKEN_ACCOUNT_INVALID';
          continue;
        }
        const previous = totals.get(mint);
        if (previous && previous.decimals !== decimals) {
          errorCode ??= 'TOKEN_DECIMALS_MISMATCH';
          continue;
        }
        totals.set(mint, {
          amount: (previous?.amount ?? 0n) + BigInt(rawAmount),
          decimals,
        });
      }
    }
    const tokenHoldings = [...totals.entries()]
      .map(([mint, item]) => ({
        address: mint,
        symbol: null,
        quantity: decimalUnits(item.amount.toString(), item.decimals) ?? '0',
        decimals: item.decimals,
      }))
      .filter((holding) => holding.quantity !== '0');
    const tokenStatus =
      tokenSuccesses === SOLANA_TOKEN_PROGRAMS.length
        ? 'supported'
        : tokenSuccesses > 0
          ? 'partial'
          : 'unavailable';

    let recentActivity: WalletExplorerActivity[] = [];
    let activityStatus: 'supported' | 'unavailable' = 'unavailable';
    if (signatureResult.status === 'fulfilled' && Array.isArray(signatureResult.value)) {
      activityStatus = 'supported';
      recentActivity = signatureResult.value.flatMap((item) => {
        const signature = asRecord(item);
        if (typeof signature?.signature !== 'string') return [];
        return [{
          signature: signature.signature,
          observedAt:
            typeof signature.blockTime === 'number'
              ? new Date(signature.blockTime * 1000).toISOString()
              : null,
          successful: signature.err === null,
        }];
      });
    } else if (signatureResult.status === 'rejected') {
      errorCode ??= publicErrorCode(signatureResult.reason);
    }

    const supported = nativeStatus === 'supported' || tokenSuccesses > 0 || activityStatus === 'supported';
    const allSupported = nativeStatus === 'supported' && tokenStatus === 'supported' && activityStatus === 'supported';
    return {
      network: 'solana',
      address,
      provider: endpoint.provider,
      status: !supported ? 'unavailable' : allSupported ? 'available' : 'partial',
      observedAt,
      nativeBalance,
      tokenHoldings,
      recentActivity,
      capabilities: {
        nativeBalance: nativeStatus,
        tokenHoldings: tokenStatus,
        recentActivity: activityStatus,
        swapClassification: 'unsupported',
      },
      errorCode,
      message:
        'Public RPC lookup: recent signatures are transaction references, not parsed buy/sell activity. Swap classification requires an indexed provider.',
    };
  }

  private async inspectRobinhood(
    address: string,
    endpoint: { url: string; provider: string },
    observedAt: string,
  ): Promise<ChainWalletExplorerResult> {
    let nativeBalance: ChainWalletExplorerResult['nativeBalance'] = null;
    let status: ChainWalletExplorerResult['status'] = 'unavailable';
    let nativeStatus: ChainWalletExplorerResult['capabilities']['nativeBalance'] = 'unavailable';
    let errorCode: string | null = null;
    try {
      const chainId = await this.rpc(endpoint.url, 'eth_chainId', []);
      if (
        typeof chainId !== 'string' ||
        BigInt(chainId) !== BigInt(ROBINHOOD_CHAIN_ID)
      )
        throw new Error('ROBINHOOD_CHAIN_ID_MISMATCH');
      const balance = await this.rpc(endpoint.url, 'eth_getBalance', [address, 'latest']);
      if (typeof balance !== 'string' || !/^0x[0-9a-f]+$/i.test(balance))
        throw new Error('RPC_RESPONSE_INVALID');
      nativeBalance = {
        symbol: 'ETH',
        quantity: decimalUnits(BigInt(balance).toString(), 18) ?? '0',
      };
      status = 'partial';
      nativeStatus = 'supported';
    } catch (error) {
      errorCode = error instanceof Error ? error.message : 'RPC_UNAVAILABLE';
    }
    return {
      network: 'robinhood',
      address,
      provider: endpoint.provider,
      status,
      observedAt,
      nativeBalance,
      tokenHoldings: [],
      recentActivity: [],
      capabilities: {
        nativeBalance: nativeStatus,
        tokenHoldings: 'unsupported',
        recentActivity: 'unsupported',
        swapClassification: 'unsupported',
      },
      errorCode,
      message:
        'Read-only RPC lookup: this endpoint reports native balance only. Token listings and parsed swaps require indexed or saved-coin monitoring.',
    };
  }
}
