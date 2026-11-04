type Fetcher = typeof fetch;

export interface WalletMarketQuote {
  symbol: string | null;
  imageUrl?: string | null;
  priceUsd: number | null;
  source: string | null;
  observedAt: string | null;
}

interface RobinhoodAsset {
  tokenSymbol: string;
  currentMultiplier: number;
}

const SOLANA_WRAPPED_SOL = 'So11111111111111111111111111111111111111112';
const COINBASE_SPOT: Record<'SOL' | 'ETH', string> = {
  SOL: 'https://api.coinbase.com/v2/prices/SOL-USD/spot',
  ETH: 'https://api.coinbase.com/v2/prices/ETH-USD/spot',
};
const ROBINHOOD_ASSETS_URL = 'https://api.robinhood.com/rhj/assets';

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function positiveNumber(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function requestKey(address: string) {
  return address.toLowerCase();
}

export class WalletMarketDataResolver {
  private robinhoodAssets: Map<string, RobinhoodAsset> | null = null;
  private robinhoodAssetsExpiresAt = 0;
  private readonly solanaQuoteCache = new Map<
    string,
    { expiresAt: number; quote: WalletMarketQuote | null }
  >();
  private readonly coinbaseCache = new Map<
    'SOL' | 'ETH',
    { expiresAt: number; price: number | null }
  >();
  private readonly robinhoodQuoteCache = new Map<
    string,
    { expiresAt: number; quote: WalletMarketQuote | null }
  >();

  constructor(private readonly fetcher: Fetcher = fetch) {}

  async solanaQuotes(mints: string[]): Promise<Map<string, WalletMarketQuote>> {
    const quotes = new Map<string, WalletMarketQuote>();
    const observedAt = new Date().toISOString();
    const uniqueMints = [...new Set([SOLANA_WRAPPED_SOL, ...mints])];

    const apiKey = process.env.HELIUS_API_KEY?.trim();
    if (apiKey) {
      const uncachedMints = uniqueMints.filter((mint) => {
        const cached = this.solanaQuoteCache.get(requestKey(mint));
        if (!cached || cached.expiresAt <= Date.now()) return true;
        if (cached.quote) quotes.set(requestKey(mint), cached.quote);
        return false;
      });
      const endpoint = `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(apiKey)}`;
      for (let offset = 0; offset < uncachedMints.length; offset += 1_000) {
        const ids = uncachedMints.slice(offset, offset + 1_000);
        const batchQuotes = new Map<string, WalletMarketQuote>();
        try {
          const response = await this.fetcher(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 'wallet-market-data',
              method: 'getAssetBatch',
              params: { ids, options: { showFungible: true } },
            }),
            signal: AbortSignal.timeout(10_000),
          });
          if (!response.ok) continue;
          const payload: unknown = await response.json().catch(() => null);
          const result = asRecord(payload);
          if (!Array.isArray(result?.result)) continue;
          for (const item of result.result) {
            const asset = asRecord(item);
            if (!asset || typeof asset.id !== 'string') continue;
            const id = asset.id;
            const key = requestKey(id);
            const tokenInfo = asRecord(asset.token_info);
            const content = asRecord(asset.content);
            const metadata = asRecord(content?.metadata);
            const links = asRecord(content?.links);
            const imageUrl = typeof links?.image === 'string' ? links.image : null;
            const symbol =
              (typeof tokenInfo?.symbol === 'string' && tokenInfo.symbol.trim()) ||
              (typeof metadata?.symbol === 'string' && metadata.symbol.trim()) ||
              null;
            const priceInfo = asRecord(tokenInfo?.price_info);
            const currency =
              typeof priceInfo?.currency === 'string'
                ? priceInfo.currency.toUpperCase()
                : null;
            const priceUsd =
              currency === 'USD' ? positiveNumber(priceInfo?.price_per_token) : null;
            if (symbol || priceUsd || imageUrl) {
              batchQuotes.set(key, {
                symbol,
                imageUrl,
                priceUsd,
                source: priceUsd ? 'helius-das' : null,
                observedAt: priceUsd ? observedAt : null,
              });
            }
          }
        } catch {
          // Missing or stale market data is represented as unpriced, not as zero.
        }
        for (const id of ids) {
          const key = requestKey(id);
          const quote = batchQuotes.get(key) ?? null;
          this.solanaQuoteCache.set(key, {
            quote,
            expiresAt: Date.now() + 60_000,
          });
          if (quote) quotes.set(key, quote);
        }
      }
    }

    const solKey = requestKey(SOLANA_WRAPPED_SOL);
    if (!quotes.get(solKey)?.priceUsd) {
      const coinbase = await this.coinbaseSpot('SOL');
      if (coinbase)
        quotes.set(solKey, {
          symbol: 'SOL',
          priceUsd: coinbase,
          source: 'coinbase-spot',
          observedAt,
        });
    }
    return quotes;
  }

  async robinhoodQuotes(addresses: string[]): Promise<Map<string, WalletMarketQuote>> {
    const quotes = new Map<string, WalletMarketQuote>();
    const observedAt = new Date().toISOString();
    const ethPrice = await this.coinbaseSpot('ETH');
    if (ethPrice)
      quotes.set('native', {
        symbol: 'ETH',
        priceUsd: ethPrice,
        source: 'coinbase-spot',
        observedAt,
      });

    const uniqueAddresses = [...new Set(addresses.map(requestKey))];
    if (!uniqueAddresses.length) return quotes;
    const assets = await this.getRobinhoodAssets();
    if (!assets) return quotes;

    const matched = uniqueAddresses.flatMap((address) => {
      const asset = assets.get(address);
      return asset ? [{ address, asset }] : [];
    });
    const symbols = [...new Set(matched.map(({ asset }) => asset.tokenSymbol))];
    const quoteBySymbol = new Map<string, WalletMarketQuote | null>();
    for (let offset = 0; offset < symbols.length; offset += 8) {
      const batch = symbols.slice(offset, offset + 8);
      const results = await Promise.all(
        batch.map(async (symbol) => [symbol, await this.robinhoodStockQuote(symbol)] as const),
      );
      for (const [symbol, quote] of results) quoteBySymbol.set(symbol, quote);
    }

    for (const { address, asset } of matched) {
      const quote = quoteBySymbol.get(asset.tokenSymbol);
      quotes.set(
        address,
        quote
          ? { ...quote, symbol: asset.tokenSymbol }
          : {
              symbol: asset.tokenSymbol,
              priceUsd: null,
              source: null,
              observedAt: null,
            },
      );
    }
    return quotes;
  }

  private async coinbaseSpot(symbol: 'SOL' | 'ETH'): Promise<number | null> {
    const cached = this.coinbaseCache.get(symbol);
    if (cached && cached.expiresAt > Date.now()) return cached.price;
    let price: number | null = null;
    try {
      const response = await this.fetcher(COINBASE_SPOT[symbol], {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(8_000),
      });
      if (response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const data = asRecord(asRecord(payload)?.data);
        price = positiveNumber(data?.amount);
      }
    } catch {
      price = null;
    }
    this.coinbaseCache.set(symbol, { price, expiresAt: Date.now() + 15_000 });
    return price;
  }

  private async getRobinhoodAssets() {
    if (this.robinhoodAssets && this.robinhoodAssetsExpiresAt > Date.now())
      return this.robinhoodAssets;
    try {
      const response = await this.fetcher(ROBINHOOD_ASSETS_URL, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return null;
      const payload: unknown = await response.json().catch(() => null);
      const items = asRecord(payload)?.assets;
      if (!Array.isArray(items)) return null;
      const assets = new Map<string, RobinhoodAsset>();
      for (const item of items) {
        const asset = asRecord(item);
        if (
          typeof asset?.tokenSymbol !== 'string' ||
          !asset.tokenSymbol.trim() ||
          !Array.isArray(asset.deployments)
        )
          continue;
        const multiplier = positiveNumber(asset.currentMultiplier) ?? 1;
        for (const deployment of asset.deployments) {
          const record = asRecord(deployment);
          if (
            typeof record?.contractAddress === 'string' &&
            Number(record.chainId) === 4663
          )
            assets.set(requestKey(record.contractAddress), {
              tokenSymbol: asset.tokenSymbol,
              currentMultiplier: multiplier,
            });
        }
      }
      this.robinhoodAssets = assets;
      this.robinhoodAssetsExpiresAt = Date.now() + 5 * 60_000;
      return assets;
    } catch {
      return null;
    }
  }

  private async robinhoodStockQuote(
    symbol: string,
  ): Promise<WalletMarketQuote | null> {
    const cached = this.robinhoodQuoteCache.get(symbol);
    if (cached && cached.expiresAt > Date.now()) return cached.quote;
    const asset = this.robinhoodAssets;
    const multiplier =
      [...(asset?.values() ?? [])].find((item) => item.tokenSymbol === symbol)
        ?.currentMultiplier ?? 1;
    let quote: WalletMarketQuote | null = null;
    try {
      const response = await this.fetcher(
        `https://api.robinhood.com/rhj/prices/${encodeURIComponent(symbol)}`,
        {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const quotes = asRecord(payload)?.quotes;
        const first = Array.isArray(quotes) ? asRecord(quotes[0]) : null;
        if (
          first &&
          (typeof first.currency !== 'string' || first.currency.toUpperCase() === 'USD')
        ) {
          const bid =
            positiveNumber(first.tokenBid) ??
            ((positiveNumber(first.bid) ?? 0) * multiplier || null);
          const ask =
            positiveNumber(first.tokenAsk) ??
            ((positiveNumber(first.ask) ?? 0) * multiplier || null);
          const priceUsd = bid && ask ? (bid + ask) / 2 : bid ?? ask;
          if (priceUsd && Number.isFinite(priceUsd))
            quote = {
              symbol,
              priceUsd,
              source: 'robinhood-stock-token-api',
              observedAt:
                typeof first.generatedAt === 'string'
                  ? first.generatedAt
                  : new Date().toISOString(),
            };
        }
      }
    } catch {
      // An absent provider quote leaves the asset visibly unpriced.
    }
    this.robinhoodQuoteCache.set(symbol, { expiresAt: Date.now() + 15_000, quote });
    return quote;
  }
}
