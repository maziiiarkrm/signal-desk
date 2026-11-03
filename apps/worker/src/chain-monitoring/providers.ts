import {
  normalizeWatchlistAddress,
  type ChainCapabilityStatus,
  type ChainHoldingObservation,
  type ChainMonitoringNetwork,
  type ChainTradeObservation,
} from '@cti/shared';
import { setTimeout as delay } from 'node:timers/promises';

const SOLANA_TOKEN_PROGRAMS = [
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
];
const ROBINHOOD_CHAIN_ID = '0x1237';
const RPC_TIMEOUT_MS = 10_000;
const API_TIMEOUT_MS = 20_000;
const MAX_HELIUS_PAGES_PER_WALLET = 5;
const MAX_BITQUERY_TRADES_PER_WALLET = 1_000;

export interface TrackedCoin {
  address: string;
  symbol?: string | null;
}

export interface WalletObservation {
  provider: 'helius' | 'bitquery';
  network: ChainMonitoringNetwork;
  walletAddress: string;
  observedAt: string;
  cursor: string | null;
  capabilities: {
    holdings: ChainCapabilityStatus;
    trades: ChainCapabilityStatus;
  };
  errorCode: string | null;
  holdings: ChainHoldingObservation[];
  trades: ChainTradeObservation[];
}

export class ChainProviderError extends Error {
  constructor(
    readonly code: string,
    readonly retryAfterMs?: number,
    readonly retryable = false,
  ) {
    super(code);
    this.name = 'ChainProviderError';
  }
}

type Fetcher = typeof fetch;
type Waiter = (milliseconds: number) => Promise<void>;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function getRetryAfterMs(response: Response) {
  const value = response.headers.get('retry-after');
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function decimalFromUnits(rawAmount: string, decimals: number): string | null {
  if (!/^\d+$/.test(rawAmount) || !Number.isInteger(decimals) || decimals < 0)
    return null;
  if (decimals > 18) return null;
  const value = BigInt(rawAmount);
  if (decimals === 0) return value.toString();
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const fraction = (value % base)
    .toString()
    .padStart(decimals, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function toDecimalString(value: unknown): string | null {
  const stringValue = asString(value);
  if (!stringValue) return null;
  if (/^\d+(?:\.\d+)?$/.test(stringValue)) return stringValue;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    const fixed = value.toFixed(18).replace(/0+$/, '').replace(/\.$/, '');
    return /^\d+(?:\.\d+)?$/.test(fixed) ? fixed : null;
  }
  return null;
}

async function postJson(
  fetcher: Fetcher,
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
  timeoutMs = RPC_TIMEOUT_MS,
  wait: Waiter = delay,
) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetcher(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok)
        throw new ChainProviderError(
          response.status === 429
            ? 'PROVIDER_RATE_LIMITED'
            : 'PROVIDER_HTTP_ERROR',
          getRetryAfterMs(response),
          response.status === 429 || response.status >= 500,
        );
      const payload: unknown = await response.json().catch(() => null);
      if (!payload || typeof payload !== 'object' || Array.isArray(payload))
        throw new ChainProviderError('PROVIDER_INVALID_RESPONSE');
      const rpcError = asRecord((payload as Record<string, unknown>).error);
      if (rpcError) {
        const message = asString(rpcError.message)?.toLowerCase() ?? '';
        if (
          rpcError.code === -32005 ||
          /rate.?limit|too many requests/.test(message)
        )
          throw new ChainProviderError(
            'PROVIDER_RATE_LIMITED',
            undefined,
            true,
          );
        throw new ChainProviderError('PROVIDER_RPC_ERROR');
      }
      return payload as Record<string, unknown>;
    } catch (error) {
      const providerError =
        error instanceof ChainProviderError
          ? error
          : new ChainProviderError('PROVIDER_UNREACHABLE', undefined, true);
      if (!providerError.retryable || attempt === 2) throw providerError;
      await wait(
        Math.min(providerError.retryAfterMs ?? 250 * 2 ** attempt, 30_000),
      );
    }
  }
  throw new ChainProviderError('PROVIDER_UNREACHABLE');
}

function rpcUrlFor(network: ChainMonitoringNetwork) {
  if (network === 'solana') {
    if (process.env.SOLANA_RPC_URL?.trim())
      return process.env.SOLANA_RPC_URL.trim();
    const key = process.env.HELIUS_API_KEY;
    return key
      ? `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(key)}`
      : 'https://api.mainnet-beta.solana.com';
  }
  if (process.env.ROBINHOOD_RPC_URL?.trim())
    return process.env.ROBINHOOD_RPC_URL.trim();
  return 'https://rpc.mainnet.chain.robinhood.com';
}

export function isHoldingsRpcConfigured(network: ChainMonitoringNetwork) {
  return Boolean(rpcUrlFor(network));
}

async function jsonRpc(
  fetcher: Fetcher,
  url: string,
  method: string,
  params: unknown[],
  wait: Waiter,
) {
  const payload = await postJson(
    fetcher,
    url,
    { jsonrpc: '2.0', id: 1, method, params },
    {},
    RPC_TIMEOUT_MS,
    wait,
  );
  return payload.result as unknown;
}

function initialObservation(
  provider: WalletObservation['provider'],
  network: ChainMonitoringNetwork,
  walletAddress: string,
): WalletObservation {
  return {
    provider,
    network,
    walletAddress,
    observedAt: new Date().toISOString(),
    cursor: null,
    capabilities: { holdings: 'unconfigured', trades: 'unconfigured' },
    errorCode: null,
    holdings: [],
    trades: [],
  };
}

function parseSolanaHoldings(
  values: unknown[],
  trackedCoins: TrackedCoin[],
  sourceTimestamp: string,
  includeMissingZeroes: boolean,
) {
  const tracked = new Map(
    trackedCoins.map((coin) => [
      normalizeWatchlistAddress('solana', coin.address),
      {
        symbol: coin.symbol ?? null,
        decimals: null as number | null,
        amount: 0n,
      },
    ]),
  );
  let invalidAccount = false;
  for (const rawValue of values) {
    const value = asRecord(rawValue);
    const account = asRecord(value?.account);
    const data = asRecord(account?.data);
    const parsed = asRecord(data?.parsed);
    const info = asRecord(parsed?.info);
    const mint = asString(info?.mint);
    if (!mint) continue;
    const existing = tracked.get(mint);
    if (!existing) continue;
    const tokenAmount = asRecord(info?.tokenAmount);
    const rawAmount = asString(tokenAmount?.amount);
    const decimals = Number(tokenAmount?.decimals);
    if (!rawAmount || !Number.isInteger(decimals) || decimals > 18) {
      invalidAccount = true;
      continue;
    }
    if (existing.decimals !== null && existing.decimals !== decimals) {
      invalidAccount = true;
      continue;
    }
    existing.decimals = decimals;
    existing.amount += BigInt(rawAmount);
  }
  const holdings = Array.from(tracked, ([tokenAddress, holding]) => {
    if (holding.decimals === null && !includeMissingZeroes) return null;
    return {
      tokenAddress,
      tokenSymbol: holding.symbol,
      quantity:
        holding.decimals === null
          ? '0'
          : (decimalFromUnits(holding.amount.toString(), holding.decimals) ??
            '0'),
      sourceTimestamp,
    };
  }).filter(
    (holding): holding is NonNullable<typeof holding> => holding !== null,
  );
  return { holdings, invalidAccount };
}

function transferAmountForMint(
  parsed: Record<string, unknown>,
  walletAddress: string,
  mint: string,
  direction: 'in' | 'out',
) {
  const transfers = Array.isArray(parsed.tokenTransfers)
    ? parsed.tokenTransfers
    : [];
  let amount = 0n;
  let decimals: number | null = null;
  for (const rawTransfer of transfers) {
    const transfer = asRecord(rawTransfer);
    if (transfer?.mint !== mint) continue;
    const accountField =
      direction === 'in' ? 'toUserAccount' : 'fromUserAccount';
    if (transfer[accountField] !== walletAddress) continue;
    const rawTokenAmount = asRecord(transfer.rawTokenAmount);
    const rawAmount = asString(
      rawTokenAmount?.tokenAmount ?? transfer.rawTokenAmount,
    );
    const scale = Number(rawTokenAmount?.decimals ?? transfer.decimals);
    if (!rawAmount || !Number.isInteger(scale) || scale < 0 || scale > 18)
      continue;
    if (decimals !== null && decimals !== scale) continue;
    decimals = scale;
    amount += BigInt(rawAmount);
  }
  return decimals === null
    ? null
    : decimalFromUnits(amount.toString(), decimals);
}

function normalizeHeliusTransactions(
  records: unknown[],
  walletAddress: string,
  trackedCoins: TrackedCoin[],
) {
  const tokens = new Map(
    trackedCoins.map((coin) => [
      normalizeWatchlistAddress('solana', coin.address),
      coin.symbol ?? null,
    ]),
  );
  const trades: ChainTradeObservation[] = [];
  let partial = false;
  let latestSignature: string | null = null;
  for (const rawRecord of records) {
    const record = asRecord(rawRecord);
    const signature = asString(record?.signature);
    const parsed = asRecord(record?.parsed);
    if (!signature || !parsed || record?.parserStatus === 'ERROR') {
      partial = true;
      continue;
    }
    latestSignature = signature;
    const summary = asRecord(parsed.summary);
    const parsedData = asRecord(summary?.parsedData);
    const inputMint = asString(parsedData?.input_mint);
    const outputMint = asString(parsedData?.output_mint);
    const timestamp = Number(parsed.blockTime);
    if (!inputMint || !outputMint || !Number.isFinite(timestamp)) continue;
    const tradedAt = new Date(timestamp * 1_000).toISOString();
    for (const [mint, side, direction] of [
      [outputMint, 'buy', 'in'],
      [inputMint, 'sell', 'out'],
    ] as const) {
      if (!tokens.has(mint)) continue;
      const amount = transferAmountForMint(
        parsed,
        walletAddress,
        mint,
        direction,
      );
      if (!amount || amount === '0') {
        partial = true;
        continue;
      }
      const providerTradeId = `${signature}:${mint}:${side}`;
      trades.push({
        externalId: `helius:${providerTradeId}`,
        providerTradeId,
        transactionId: signature,
        tokenAddress: mint,
        tokenSymbol: tokens.get(mint) ?? null,
        side,
        amount,
        tradedAt,
        sourceTimestamp: tradedAt,
      });
    }
  }
  return { trades, partial, latestSignature };
}

export class ChainMonitoringProviders {
  private readonly decimalsCache = new Map<string, number>();

  constructor(
    private readonly fetcher: Fetcher = fetch,
    private readonly wait: Waiter = delay,
  ) {}

  async observeSolanaWallet(
    walletAddress: string,
    trackedCoins: TrackedCoin[],
    cursor: string | null,
  ): Promise<WalletObservation> {
    const wallet = normalizeWatchlistAddress('solana', walletAddress);
    const coins = trackedCoins.filter((coin) => {
      try {
        normalizeWatchlistAddress('solana', coin.address);
        return true;
      } catch {
        return false;
      }
    });
    const observation = initialObservation('helius', 'solana', wallet);
    const apiKey = process.env.HELIUS_API_KEY;
    const rpcUrl = rpcUrlFor('solana');
    if (!rpcUrl) {
      observation.capabilities.holdings = 'unconfigured';
      observation.errorCode = 'SOLANA_RPC_UNCONFIGURED';
      return observation;
    }

    const accountReads = await Promise.allSettled(
      SOLANA_TOKEN_PROGRAMS.map((programId) =>
        jsonRpc(
          this.fetcher,
          rpcUrl,
          'getTokenAccountsByOwner',
          [
            wallet,
            { programId },
            { encoding: 'jsonParsed', commitment: 'confirmed' },
          ],
          this.wait,
        ),
      ),
    );
    const successfulAccounts: unknown[] = [];
    const successfulReadCount = accountReads.filter(
      (result) => result.status === 'fulfilled',
    ).length;
    for (const result of accountReads) {
      if (result.status === 'fulfilled') {
        const value = asRecord(result.value);
        if (Array.isArray(value?.value))
          successfulAccounts.push(...value.value);
        else observation.capabilities.holdings = 'partial';
      }
    }
    observation.capabilities.holdings =
      successfulReadCount === SOLANA_TOKEN_PROGRAMS.length
        ? 'supported'
        : successfulReadCount > 0
          ? 'partial'
          : 'provider_error';
    if (successfulReadCount > 0) {
      const parsed = parseSolanaHoldings(
        successfulAccounts,
        coins,
        observation.observedAt,
        successfulReadCount === SOLANA_TOKEN_PROGRAMS.length,
      );
      observation.holdings = parsed.holdings;
      if (parsed.invalidAccount) observation.capabilities.holdings = 'partial';
    }

    if (!apiKey) {
      observation.capabilities.trades = 'unconfigured';
      observation.errorCode ??= 'HELIUS_UNCONFIGURED';
      return observation;
    }

    try {
      const history = await this.getHeliusHistory(wallet, cursor);
      const normalized = normalizeHeliusTransactions(
        history.records,
        wallet,
        coins,
      );
      observation.trades = normalized.trades;
      observation.cursor = normalized.latestSignature ?? cursor;
      observation.capabilities.trades = normalized.partial
        ? 'partial'
        : 'supported';
      if (history.hasMore) observation.capabilities.trades = 'partial';
    } catch (error) {
      observation.capabilities.trades = 'provider_error';
      observation.errorCode =
        error instanceof ChainProviderError
          ? error.code
          : 'HELIUS_HISTORY_ERROR';
      observation.cursor = cursor;
    }

    if (
      observation.capabilities.holdings === 'provider_error' &&
      observation.capabilities.trades === 'provider_error'
    )
      observation.errorCode ??= 'HELIUS_PROVIDER_ERROR';
    return observation;
  }

  async observeRobinhoodWallet(
    walletAddress: string,
    trackedCoins: TrackedCoin[],
    cursor: string | null,
  ): Promise<WalletObservation> {
    const wallet = normalizeWatchlistAddress('robinhood', walletAddress);
    const coins = trackedCoins.filter((coin) => {
      try {
        normalizeWatchlistAddress('robinhood', coin.address);
        return true;
      } catch {
        return false;
      }
    });
    const observation = initialObservation('bitquery', 'robinhood', wallet);
    const rpcUrl = rpcUrlFor('robinhood');
    const bitqueryToken = process.env.BITQUERY_API_TOKEN;
    if (!rpcUrl) {
      observation.capabilities.holdings = 'unconfigured';
      observation.errorCode = 'ROBINHOOD_RPC_UNCONFIGURED';
    } else {
      try {
        const chainId = await this.rpc(rpcUrl, 'eth_chainId', []);
        if (
          typeof chainId !== 'string' ||
          BigInt(chainId).toString(16).toLowerCase() !==
            ROBINHOOD_CHAIN_ID.slice(2)
        )
          throw new ChainProviderError('ROBINHOOD_CHAIN_ID_MISMATCH');
        const holdings: ChainHoldingObservation[] = [];
        let partial = false;
        for (const coin of coins) {
          try {
            const tokenAddress = normalizeWatchlistAddress(
              'robinhood',
              coin.address,
            );
            const decimals = await this.getRobinhoodDecimals(
              rpcUrl,
              tokenAddress,
            );
            const balanceHex = await this.rpc(rpcUrl, 'eth_call', [
              {
                to: tokenAddress,
                data: `0x70a08231${wallet.slice(2).padStart(64, '0')}`,
              },
              'latest',
            ]);
            if (
              typeof balanceHex !== 'string' ||
              !/^0x[0-9a-f]+$/i.test(balanceHex)
            )
              throw new ChainProviderError('ROBINHOOD_BALANCE_INVALID');
            const quantity = decimalFromUnits(
              BigInt(balanceHex).toString(),
              decimals,
            );
            if (quantity === null) {
              partial = true;
              continue;
            }
            holdings.push({
              tokenAddress,
              tokenSymbol: coin.symbol ?? null,
              quantity,
              sourceTimestamp: observation.observedAt,
            });
          } catch {
            partial = true;
          }
        }
        observation.holdings = holdings;
        observation.capabilities.holdings = partial ? 'partial' : 'supported';
        if (partial) observation.errorCode = 'ROBINHOOD_BALANCE_PARTIAL';
      } catch (error) {
        observation.capabilities.holdings = 'provider_error';
        observation.errorCode =
          error instanceof ChainProviderError
            ? error.code
            : 'ROBINHOOD_RPC_ERROR';
      }
    }

    if (!bitqueryToken) {
      observation.capabilities.trades = 'unconfigured';
      observation.errorCode ??= 'BITQUERY_UNCONFIGURED';
    } else {
      try {
        const result = await this.getBitqueryTrades(wallet, coins, cursor);
        observation.trades = result.trades;
        observation.cursor = result.cursor;
        observation.capabilities.trades = result.partial
          ? 'partial'
          : 'supported';
        if (result.partial) observation.errorCode ??= 'BITQUERY_RESULT_LIMIT';
      } catch (error) {
        observation.capabilities.trades = 'provider_error';
        observation.errorCode ??=
          error instanceof ChainProviderError
            ? error.code
            : 'BITQUERY_QUERY_ERROR';
        observation.cursor = cursor;
      }
    }
    return observation;
  }

  private async rpc(url: string, method: string, params: unknown[]) {
    // Stay below common public/provider RPC limits; Bitquery has its own interval below.
    await this.wait(100);
    return jsonRpc(this.fetcher, url, method, params, this.wait);
  }

  private async getRobinhoodDecimals(url: string, tokenAddress: string) {
    const cached = this.decimalsCache.get(tokenAddress);
    if (cached !== undefined) return cached;
    const response = await this.rpc(url, 'eth_call', [
      { to: tokenAddress, data: '0x313ce567' },
      'latest',
    ]);
    if (typeof response !== 'string' || !/^0x[0-9a-f]+$/i.test(response))
      throw new ChainProviderError('ROBINHOOD_DECIMALS_UNAVAILABLE');
    const decimals = Number(BigInt(response));
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18)
      throw new ChainProviderError('ROBINHOOD_DECIMALS_UNSUPPORTED');
    this.decimalsCache.set(tokenAddress, decimals);
    return decimals;
  }

  private async getHeliusHistory(walletAddress: string, cursor: string | null) {
    const apiKey = process.env.HELIUS_API_KEY;
    if (!apiKey) throw new ChainProviderError('HELIUS_UNCONFIGURED');
    const base = (
      process.env.HELIUS_API_BASE_URL ?? 'https://mainnet.helius-rpc.com'
    ).replace(/\/$/, '');
    const url = new URL(`${base}/v1/parsed-events/transaction-history`);
    url.searchParams.set('api-key', apiKey);
    const records: unknown[] = [];
    let paginationToken: string | null = null;
    let latestSignature: string | null = null;
    let pages = 0;
    do {
      const body: Record<string, unknown> = {
        address: walletAddress,
        limit: 100,
        sortOrder: 'asc',
        commitment: 'confirmed',
        status: 'succeeded',
        tokenAccounts: 'balanceChanged',
      };
      if (paginationToken) body.paginationToken = paginationToken;
      else if (cursor) body.afterSignature = cursor;
      else body.time = { gte: Math.floor(Date.now() / 1_000) - 300 };
      const payload = await postJson(
        this.fetcher,
        url.toString(),
        body,
        {},
        API_TIMEOUT_MS,
        this.wait,
      );
      const page = Array.isArray(payload.data) ? payload.data : null;
      if (!page) throw new ChainProviderError('HELIUS_HISTORY_INVALID');
      records.push(...page);
      const last = asRecord(page.at(-1));
      if (typeof last?.signature === 'string') latestSignature = last.signature;
      paginationToken = asString(payload.paginationToken);
      pages += 1;
    } while (paginationToken && pages < MAX_HELIUS_PAGES_PER_WALLET);
    return {
      records,
      latestSignature,
      hasMore: paginationToken !== null,
    };
  }

  private async getBitqueryTrades(
    walletAddress: string,
    trackedCoins: TrackedCoin[],
    cursor: string | null,
  ) {
    const token = process.env.BITQUERY_API_TOKEN;
    if (!token) throw new ChainProviderError('BITQUERY_UNCONFIGURED');
    const endpoint =
      process.env.BITQUERY_GRAPHQL_URL ??
      'https://streaming.bitquery.io/graphql';
    const since =
      cursor && Number.isFinite(Date.parse(cursor))
        ? new Date(Date.parse(cursor) - 120_000).toISOString()
        : new Date(Date.now() - 300_000).toISOString();
    const query = `query RobinhoodWalletTrades {
      Trading {
        Trades(
          limit: { count: ${MAX_BITQUERY_TRADES_PER_WALLET} }
          orderBy: { ascending: Block_Time }
          where: {
            Block: { Time: { since: ${JSON.stringify(since)} } }
            Trader: { Address: { is: ${JSON.stringify(walletAddress)} } }
            Pair: { Market: { NetworkBid: { is: "bid:robinhood" } } }
          }
        ) {
          Block { Time }
          Trader { Address }
          Amounts { Base Quote }
          AmountsInUsd { Base }
          Pair {
            Token { Address Symbol }
            QuoteToken { Address Symbol }
          }
          Side
          TransactionHeader { Hash }
        }
      }
    }`;
    const payload = await postJson(
      this.fetcher,
      endpoint,
      { query },
      { authorization: `Bearer ${token}`, accept: 'application/json' },
      API_TIMEOUT_MS,
      this.wait,
    );
    if (Array.isArray(payload.errors) && payload.errors.length) {
      const firstError = asRecord(payload.errors[0]);
      const message = asString(firstError?.message)?.toLowerCase() ?? '';
      if (/rate.?limit|too many requests/.test(message))
        throw new ChainProviderError('PROVIDER_RATE_LIMITED', undefined, true);
      throw new ChainProviderError('BITQUERY_GRAPHQL_ERROR');
    }
    const data = asRecord(payload.data);
    const trading = asRecord(data?.Trading);
    if (!Array.isArray(trading?.Trades))
      throw new ChainProviderError('BITQUERY_RESPONSE_INVALID');

    const tokenSet = new Set(
      trackedCoins.map((coin) =>
        normalizeWatchlistAddress('robinhood', coin.address),
      ),
    );
    const symbols = new Map(
      trackedCoins.map((coin) => [
        normalizeWatchlistAddress('robinhood', coin.address),
        coin.symbol ?? null,
      ]),
    );
    const trades: ChainTradeObservation[] = [];
    let latestTime: string | null = null;
    for (const rawTrade of trading.Trades) {
      const trade = asRecord(rawTrade);
      const block = asRecord(trade?.Block);
      const trader = asRecord(trade?.Trader);
      const pair = asRecord(trade?.Pair);
      const baseToken = asRecord(pair?.Token);
      const quoteToken = asRecord(pair?.QuoteToken);
      const amounts = asRecord(trade?.Amounts);
      const amountUsd = asRecord(trade?.AmountsInUsd);
      const header = asRecord(trade?.TransactionHeader);
      const timestamp = asString(block?.Time);
      const signature = asString(header?.Hash);
      const traderAddress = asString(trader?.Address);
      const sideRaw = asString(trade?.Side);
      const baseAddressRaw = asString(baseToken?.Address);
      const quoteAddressRaw = asString(quoteToken?.Address);
      if (
        !timestamp ||
        !signature ||
        !traderAddress ||
        !sideRaw ||
        !baseAddressRaw ||
        !quoteAddressRaw
      )
        continue;
      let baseAddress: string | null = null;
      let quoteAddress: string | null = null;
      try {
        baseAddress = normalizeWatchlistAddress('robinhood', baseAddressRaw);
      } catch {
        // The non-token side can be native ETH or an unlisted pseudo-address.
      }
      try {
        quoteAddress = normalizeWatchlistAddress('robinhood', quoteAddressRaw);
      } catch {
        // The non-token side can be native ETH or an unlisted pseudo-address.
      }
      if (!baseAddress && !quoteAddress) continue;
      const trackedToken =
        baseAddress && tokenSet.has(baseAddress)
          ? baseAddress
          : quoteAddress && tokenSet.has(quoteAddress)
            ? quoteAddress
            : null;
      if (!trackedToken) continue;
      const side = sideRaw.toLowerCase() === 'buy' ? 'buy' : 'sell';
      const tokenIsBase = trackedToken === baseAddress;
      const normalizedSide = tokenIsBase
        ? side
        : side === 'buy'
          ? 'sell'
          : 'buy';
      const amount = toDecimalString(
        tokenIsBase ? amounts?.Base : amounts?.Quote,
      );
      if (!amount) continue;
      const tradedAt = new Date(timestamp);
      if (!Number.isFinite(tradedAt.getTime())) continue;
      const providerTradeId = `${signature}:${trackedToken}:${normalizedSide}`;
      if (
        latestTime === null ||
        tradedAt.getTime() > new Date(latestTime).getTime()
      )
        latestTime = tradedAt.toISOString();
      trades.push({
        externalId: `bitquery:${providerTradeId}`,
        providerTradeId,
        transactionId: signature,
        tokenAddress: trackedToken,
        tokenSymbol:
          symbols.get(trackedToken) ??
          asString(tokenIsBase ? baseToken?.Symbol : quoteToken?.Symbol),
        side: normalizedSide,
        amount,
        usdValue: toDecimalString(amountUsd?.Base),
        tradedAt: tradedAt.toISOString(),
        sourceTimestamp: tradedAt.toISOString(),
      });
    }
    return {
      trades,
      cursor: latestTime ?? cursor ?? new Date().toISOString(),
      partial: trading.Trades.length >= MAX_BITQUERY_TRADES_PER_WALLET,
    };
  }
}
