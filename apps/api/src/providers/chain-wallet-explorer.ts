import type { WatchlistNetwork } from '@prisma/client';
import { normalizeWatchlistAddress } from '@cti/shared';
import { TokenMetadataResolver } from './token-metadata.js';
import { WalletMarketDataResolver } from './wallet-market-data.js';
import { getPumpFomoCoin, isPumpFomoConfigured } from './pumpfomo-client.js';

type Fetcher = typeof fetch;

const SOLANA_TOKEN_PROGRAMS = [
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
];
const SOLANA_WRAPPED_SOL = 'So11111111111111111111111111111111111111112';
const ROBINHOOD_CHAIN_ID = '0x1237';

export interface WalletExplorerHolding {
  address: string;
  symbol: string | null;
  imageUrl?: string | null;
  quantity: string;
  decimals: number;
  usdPrice: number | null;
  usdValue: number | null;
  priceSource: string | null;
  priceObservedAt: string | null;
}

export interface WalletExplorerBalance {
  symbol: string;
  imageUrl?: string | null;
  quantity: string;
  usdPrice: number | null;
  usdValue: number | null;
  priceSource: string | null;
  priceObservedAt: string | null;
}

export interface WalletExplorerValuation {
  status: 'available' | 'partial' | 'unavailable';
  totalUsdValue: number | null;
  pricedAssetCount: number;
  unpricedAssetCount: number;
  tokenBalancesComplete: boolean;
  checkedAt: string;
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
  nativeBalance: WalletExplorerBalance | null;
  tokenHoldings: WalletExplorerHolding[];
  valuation: WalletExplorerValuation;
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

function usdValue(quantity: string, priceUsd: number | null) {
  const amount = Number(quantity);
  if (priceUsd === null || !Number.isFinite(amount) || amount < 0) return null;
  const value = amount * priceUsd;
  return Number.isFinite(value) ? value : null;
}

function attachQuote(
  asset: Omit<WalletExplorerHolding, 'usdPrice' | 'usdValue' | 'priceSource' | 'priceObservedAt'>,
  quote: {
    symbol: string | null;
    imageUrl?: string | null;
    priceUsd: number | null;
    source: string | null;
    observedAt: string | null;
  } | undefined,
): WalletExplorerHolding {
  const priceUsd = quote?.priceUsd ?? null;
  return {
    ...asset,
    symbol: quote?.symbol ?? asset.symbol,
    imageUrl: quote?.imageUrl ?? asset.imageUrl ?? null,
    usdPrice: priceUsd,
    usdValue: usdValue(asset.quantity, priceUsd),
    priceSource: priceUsd === null ? null : quote?.source ?? null,
    priceObservedAt: priceUsd === null ? null : quote?.observedAt ?? null,
  };
}

function attachNativeQuote(
  symbol: string,
  quantity: string,
  quote:
    | {
        priceUsd: number | null;
        source: string | null;
        observedAt: string | null;
        imageUrl?: string | null;
      }
    | undefined,
): WalletExplorerBalance {
  const priceUsd = quote?.priceUsd ?? null;
  return {
    symbol,
    imageUrl: quote?.imageUrl ?? null,
    quantity,
    usdPrice: priceUsd,
    usdValue: usdValue(quantity, priceUsd),
    priceSource: priceUsd === null ? null : quote?.source ?? null,
    priceObservedAt: priceUsd === null ? null : quote?.observedAt ?? null,
  };
}

function summarizeValuation(
  nativeBalance: WalletExplorerBalance | null,
  tokenHoldings: WalletExplorerHolding[],
  tokenBalancesComplete: boolean,
  checkedAt: string,
): WalletExplorerValuation {
  const assets = [nativeBalance, ...tokenHoldings].filter(
    (asset): asset is WalletExplorerBalance | WalletExplorerHolding =>
      asset !== null && Number(asset.quantity) > 0,
  );
  const priced = assets.filter((asset) => asset.usdValue !== null);
  const total = priced.reduce((sum, asset) => sum + asset.usdValue!, 0);
  const unpricedAssetCount = assets.length - priced.length;
  return {
    status:
      priced.length === 0
        ? 'unavailable'
        : !tokenBalancesComplete || unpricedAssetCount > 0
          ? 'partial'
          : 'available',
    totalUsdValue: priced.length > 0 && Number.isFinite(total) ? total : null,
    pricedAssetCount: priced.length,
    unpricedAssetCount,
    tokenBalancesComplete,
    checkedAt,
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await mapper(items[index]!);
      }
    }),
  );
  return results;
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
  return {
    url: 'https://rpc.mainnet.chain.robinhood.com',
    provider: 'robinhood-public-rpc',
  };
}

export class ChainWalletExplorer {
  private readonly metadataResolver: TokenMetadataResolver;
  private readonly marketDataResolver: WalletMarketDataResolver;

  constructor(private readonly fetcher: Fetcher = fetch) {
    this.metadataResolver = new TokenMetadataResolver(fetcher);
    this.marketDataResolver = new WalletMarketDataResolver(fetcher);
  }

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
        valuation: {
          status: 'unavailable',
          totalUsdValue: null,
          pricedAssetCount: 0,
          unpricedAssetCount: 0,
          tokenBalancesComplete: false,
          checkedAt: observedAt,
        },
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
        { limit: 100, commitment: 'confirmed' },
      ]),
      ...SOLANA_TOKEN_PROGRAMS.map((programId) =>
        this.rpc(endpoint.url, 'getTokenAccountsByOwner', [
          address,
          { programId },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ]),
      ),
    ]);

    let nativeQuantity: string | null = null;
    let nativeStatus: ChainWalletExplorerResult['capabilities']['nativeBalance'] = 'unavailable';
    let errorCode: string | null = null;
    if (balanceResult.status === 'fulfilled') {
      const result = asRecord(balanceResult.value);
      const lamports = result?.value;
      if (typeof lamports === 'number' && Number.isSafeInteger(lamports) && lamports >= 0) {
        nativeQuantity = decimalUnits(String(lamports), 9) ?? '0';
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
    const rawTokenHoldings = [...totals.entries()]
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

    const marketQuotes = await this.marketDataResolver.solanaQuotes(
      rawTokenHoldings.map((holding) => holding.address),
    );
    const missingSymbols = rawTokenHoldings
      .filter((holding) => !marketQuotes.get(holding.address.toLowerCase())?.symbol)
      .slice(0, 24);
    const metadata = await mapWithConcurrency(missingSymbols, 6, (holding) =>
      this.metadataResolver.resolve('solana', holding.address, { includePumpFomo: false }),
    );
    for (const [index, result] of metadata.entries()) {
      const holding = missingSymbols[index];
      if (!holding || !result.symbol) continue;
      const key = holding.address.toLowerCase();
      const current = marketQuotes.get(key);
      marketQuotes.set(key, {
        symbol: result.symbol,
        imageUrl: current?.imageUrl ?? result.imageUrl ?? null,
        priceUsd: current?.priceUsd ?? null,
        source: current?.source ?? null,
        observedAt: current?.observedAt ?? null,
      });
    }
    const nativeBalance =
      nativeQuantity === null
        ? null
        : attachNativeQuote(
            'SOL',
            nativeQuantity,
            marketQuotes.get(SOLANA_WRAPPED_SOL.toLowerCase()),
          );
    const tokenHoldings = rawTokenHoldings.map((holding) =>
      attachQuote(holding, marketQuotes.get(holding.address.toLowerCase())),
    );
    const valuation = summarizeValuation(
      nativeBalance,
      tokenHoldings,
      tokenStatus === 'supported',
      observedAt,
    );

    // Balance and quote data for every asset is needed to calculate the total
    // and rank holdings, but spendable PumpFomo logo lookups are limited to the
    // five rows the Wallet Explorer actually displays.
    const topHoldings = [...tokenHoldings].sort((left, right) => {
      if (left.usdValue === null) return right.usdValue === null ? 0 : 1;
      if (right.usdValue === null) return -1;
      return right.usdValue - left.usdValue;
    }).slice(0, 5);
    if (isPumpFomoConfigured()) {
      const missingTopLogos = topHoldings.filter((holding) => !holding.imageUrl);
      const logoResults = await mapWithConcurrency(missingTopLogos, 1, async (holding) => {
        try { return await getPumpFomoCoin(holding.address, this.fetcher); }
        catch { return null; }
      });
      for (const [index, logo] of logoResults.entries()) {
        const holding = missingTopLogos[index];
        if (holding && logo?.imageUrl) holding.imageUrl = logo.imageUrl;
      }
    }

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
      tokenHoldings: tokenHoldings.map((holding) => topHoldings.some((top) => top.address === holding.address)
        ? holding
        : { ...holding, imageUrl: null }),
      valuation,
      recentActivity,
      capabilities: {
        nativeBalance: nativeStatus,
        tokenHoldings: tokenStatus,
        recentActivity: activityStatus,
        swapClassification: 'unsupported',
      },
      errorCode,
      message:
        'SOL is priced from Coinbase spot; SPL-token quotes use Helius DAS when configured and may be cached for up to ten minutes. Unpriced assets are excluded from the estimate. Recent signatures are not parsed buy/sell activity.',
    };
  }

  private async inspectRobinhood(
    address: string,
    endpoint: { url: string; provider: string },
    observedAt: string,
  ): Promise<ChainWalletExplorerResult> {
    let nativeQuantity: string | null = null;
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
      nativeQuantity = decimalUnits(BigInt(balance).toString(), 18) ?? '0';
      status = 'partial';
      nativeStatus = 'supported';
    } catch (error) {
      errorCode = error instanceof Error ? error.message : 'RPC_UNAVAILABLE';
    }

    let tokenHoldings: WalletExplorerHolding[] = [];
    let tokenStatus: ChainWalletExplorerResult['capabilities']['tokenHoldings'] =
      'unsupported';
    if (nativeStatus === 'supported') {
      const indexed = await this.robinhoodTokenBalances(endpoint.url, address);
      tokenStatus = indexed.status;
      tokenHoldings = indexed.holdings;
    }

    const marketQuotes = await this.marketDataResolver.robinhoodQuotes(
      tokenHoldings.map((holding) => holding.address),
    );
    const nativeBalance =
      nativeQuantity === null
        ? null
        : attachNativeQuote('ETH', nativeQuantity, marketQuotes.get('native'));
    tokenHoldings = tokenHoldings.map((holding) =>
      attachQuote(holding, marketQuotes.get(holding.address.toLowerCase())),
    );
    const valuation = summarizeValuation(
      nativeBalance,
      tokenHoldings,
      tokenStatus === 'supported',
      observedAt,
    );

    return {
      network: 'robinhood',
      address,
      provider: endpoint.provider,
      status,
      observedAt,
      nativeBalance,
      tokenHoldings,
      valuation,
      recentActivity: [],
      capabilities: {
        nativeBalance: nativeStatus,
        tokenHoldings: tokenStatus,
        recentActivity: 'unsupported',
        swapClassification: 'unsupported',
      },
      errorCode,
      message:
        tokenStatus === 'unsupported'
          ? 'This RPC reports native ETH but cannot enumerate ERC-20 balances. Configure a Robinhood Chain indexed RPC that supports alchemy_getTokenBalances to include token holdings.'
          : tokenStatus === 'partial'
            ? 'Token balances were only partially read or token metadata was unavailable. Unknown assets are excluded from the estimated total.'
            : 'ETH uses a Coinbase spot reference; Robinhood stock-token quotes use the official Robinhood API and token multiplier. Other assets may be unpriced. Estimates do not account for sell-side slippage.',
    };
  }

  private async robinhoodTokenBalances(
    url: string,
    address: string,
  ): Promise<{
    holdings: WalletExplorerHolding[];
    status: 'supported' | 'partial' | 'unsupported';
  }> {
    const rawBalances: Record<string, unknown>[] = [];
    let pageKey: string | null = null;
    let enumerationComplete = false;
    try {
      for (let page = 0; page < 5; page += 1) {
        const params: unknown[] = [
          address,
          'erc20',
          { maxCount: 100, ...(pageKey ? { pageKey } : {}) },
        ];
        const result = asRecord(
          await this.rpc(url, 'alchemy_getTokenBalances', params),
        );
        if (!Array.isArray(result?.tokenBalances))
          return { holdings: [], status: 'unsupported' };
        rawBalances.push(
          ...result.tokenBalances.map(asRecord).filter(
            (item): item is Record<string, unknown> => item !== null,
          ),
        );
        pageKey = typeof result.pageKey === 'string' ? result.pageKey : null;
        if (!pageKey) {
          enumerationComplete = true;
          break;
        }
      }
    } catch {
      return { holdings: [], status: 'unsupported' };
    }

    const nonzeroBalances = rawBalances.filter((item) => {
      const value = item.tokenBalance;
      if (typeof value !== 'string' || !/^0x[0-9a-f]+$/i.test(value)) return false;
      return BigInt(value) > 0n;
    });
    let metadataComplete = rawBalances.every(
      (item) =>
        typeof item.contractAddress === 'string' &&
        /^0x[0-9a-f]{40}$/i.test(item.contractAddress) &&
        typeof item.tokenBalance === 'string' &&
        /^0x[0-9a-f]+$/i.test(item.tokenBalance),
    );
    const prepared = await mapWithConcurrency(
      nonzeroBalances,
      8,
      async (item): Promise<WalletExplorerHolding | null> => {
        const tokenAddress =
          typeof item.contractAddress === 'string' &&
          /^0x[0-9a-f]{40}$/i.test(item.contractAddress)
            ? item.contractAddress
            : null;
        const rawAmount =
          typeof item.tokenBalance === 'string' && /^0x[0-9a-f]+$/i.test(item.tokenBalance)
            ? BigInt(item.tokenBalance).toString()
            : null;
        if (!tokenAddress || !rawAmount) {
          metadataComplete = false;
          return null;
        }
        const metadata = await this.robinhoodTokenMetadata(url, tokenAddress);
        if (metadata.decimals === null) {
          metadataComplete = false;
          return null;
        }
        const quantity = decimalUnits(rawAmount, metadata.decimals);
        if (quantity === null) {
          metadataComplete = false;
          return null;
        }
        return {
          address: tokenAddress,
          symbol: metadata.symbol,
          imageUrl: metadata.imageUrl,
          quantity,
          decimals: metadata.decimals,
          usdPrice: null,
          usdValue: null,
          priceSource: null,
          priceObservedAt: null,
        };
      },
    );
    if (!enumerationComplete || !metadataComplete)
      return {
        holdings: prepared.filter(
          (holding): holding is WalletExplorerHolding => holding !== null,
        ),
        status: 'partial',
      };
    return {
      holdings: prepared.filter(
        (holding): holding is WalletExplorerHolding => holding !== null,
      ),
      status: 'supported',
    };
  }

  private async robinhoodTokenMetadata(
    url: string,
    address: string,
  ): Promise<{ symbol: string | null; decimals: number | null; imageUrl?: string | null }> {
    try {
      const result = asRecord(
        await this.rpc(url, 'alchemy_getTokenMetadata', [address]),
      );
      const decimals = result?.decimals;
      if (
        result &&
        typeof decimals === 'number' &&
        Number.isInteger(decimals) &&
        decimals >= 0 &&
        decimals <= 36
      )
        return {
          symbol: typeof result.symbol === 'string' ? result.symbol.trim() || null : null,
          imageUrl: typeof result.logo === 'string' ? result.logo : null,
          decimals,
        };
    } catch {
      // Fall back to standard ERC-20 read-only calls on compatible RPCs.
    }

    const [symbolResult, decimalsResult] = await Promise.allSettled([
      this.rpc(url, 'eth_call', [{ to: address, data: '0x95d89b41' }, 'latest']),
      this.rpc(url, 'eth_call', [{ to: address, data: '0x313ce567' }, 'latest']),
    ]);
    const symbol =
      symbolResult.status === 'fulfilled'
        ? decodeEvmString(symbolResult.value)
        : null;
    const rawDecimals =
      decimalsResult.status === 'fulfilled' ? decimalsResult.value : null;
    if (typeof rawDecimals !== 'string' || !/^0x[0-9a-f]+$/i.test(rawDecimals))
      return { symbol, decimals: null };
    const decimals = Number(BigInt(rawDecimals));
    return {
      symbol,
      decimals:
        Number.isInteger(decimals) && decimals >= 0 && decimals <= 36
          ? decimals
          : null,
    };
  }
}

function decodeEvmString(value: unknown): string | null {
  if (typeof value !== 'string' || !/^0x[0-9a-f]*$/i.test(value)) return null;
  const bytes = Buffer.from(value.slice(2), 'hex');
  if (!bytes.length) return null;
  if (bytes.length >= 64) {
    const offset = Number(BigInt(`0x${bytes.subarray(0, 32).toString('hex')}`));
    if (Number.isSafeInteger(offset) && offset + 32 <= bytes.length) {
      const length = Number(BigInt(`0x${bytes.subarray(offset, offset + 32).toString('hex')}`));
      if (Number.isSafeInteger(length) && length <= bytes.length - offset - 32) {
        const decoded = bytes.subarray(offset + 32, offset + 32 + length).toString('utf8').trim();
        if (decoded) return decoded;
      }
    }
  }
  return bytes.subarray(0, 32).toString('utf8').replace(/\0+$/, '').trim() || null;
}
