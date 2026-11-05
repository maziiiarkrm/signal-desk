import React from 'react';
import Link from 'next/link';
import { CoinLabel } from './coin-icon';

type RequestState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  payload?: unknown;
  error?: string;
};

type ExplorerHolding = {
  address: string;
  symbol: string | null;
  imageUrl?: string | null;
  quantity: string;
  decimals: number;
  usdPrice: number | null;
  usdValue: number | null;
  priceSource: string | null;
  priceObservedAt: string | null;
};

type ExplorerBalance = {
  symbol: string;
  imageUrl?: string | null;
  quantity: string;
  usdPrice: number | null;
  usdValue: number | null;
  priceSource: string | null;
  priceObservedAt: string | null;
};

type ExplorerActivity = {
  signature: string;
  observedAt: string | null;
  successful: boolean;
};

type ExplorerData = {
  network: 'solana' | 'robinhood';
  address: string;
  provider: string;
  status: 'available' | 'partial' | 'unconfigured' | 'unavailable';
  observedAt: string;
  nativeBalance: ExplorerBalance | null;
  tokenHoldings: ExplorerHolding[];
  valuation: {
    status: 'available' | 'partial' | 'unavailable';
    totalUsdValue: number | null;
    pricedAssetCount: number;
    unpricedAssetCount: number;
    tokenBalancesComplete: boolean;
    checkedAt: string;
  };
  recentActivity: ExplorerActivity[];
  capabilities: {
    nativeBalance: string;
    tokenHoldings: string;
    recentActivity: string;
    swapClassification: string;
  };
  errorCode: string | null;
  message: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseExplorerData(payload: unknown): ExplorerData | null {
  if (!isRecord(payload) || !isRecord(payload.data)) return null;
  const data = payload.data;
  if (
    (data.network !== 'solana' && data.network !== 'robinhood') ||
    typeof data.address !== 'string' ||
    typeof data.status !== 'string' ||
    typeof data.provider !== 'string' ||
    !Array.isArray(data.tokenHoldings) ||
    !Array.isArray(data.recentActivity) ||
    !isRecord(data.valuation) ||
    !isRecord(data.capabilities) ||
    typeof data.message !== 'string'
  )
    return null;
  return data as unknown as ExplorerData;
}

function formatUsd(value: number | null) {
  if (value === null || !Number.isFinite(value)) return 'Unpriced';
  const digits = value === 0 ? 2 : value < 0.01 ? 8 : value < 1 ? 4 : 2;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Math.min(digits, 2),
    maximumFractionDigits: digits,
  }).format(value);
}

function formatUnitPrice(value: number | null) {
  if (value === null || !Number.isFinite(value)) return 'No reliable quote';
  return `${new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumSignificantDigits: 6,
  }).format(value)} each`;
}

function shortAddress(address: string) {
  return address.length > 18 ? `${address.slice(0, 8)}…${address.slice(-6)}` : address;
}

function priceSourceLabel(source: string | null) {
  switch (source) {
    case 'coinbase-spot':
      return 'Coinbase spot';
    case 'helius-das':
      return 'Helius DAS';
    case 'robinhood-stock-token-api':
      return 'Robinhood quote';
    default:
      return source;
  }
}

export function WalletExplorerDataState({ state }: { state: RequestState }) {
  if (state.status === 'loading')
    return (
      <section className="panel wallet-explorer-state" role="status">
        Checking public chain data…
      </section>
    );
  if (state.status === 'error')
    return (
      <section className="panel request-state error-state" role="alert">
        <b>Could not load wallet explorer</b>
        <p>{state.error}</p>
      </section>
    );
  if (state.status !== 'ready') return null;
  const data = parseExplorerData(state.payload);
  if (!data)
    return (
      <section className="panel request-state error-state" role="alert">
        <b>Wallet explorer returned an invalid response</b>
        <p>Try refreshing. No wallet activity has been inferred.</p>
      </section>
    );

  const topHoldings = [...data.tokenHoldings].sort((left, right) => {
    if (left.usdValue === null) return right.usdValue === null ? 0 : 1;
    if (right.usdValue === null) return -1;
    return right.usdValue - left.usdValue;
  }).slice(0, 5);
  const recentTransactions = data.recentActivity.slice(0, 5);

  return (
    <section className="wallet-explorer-results" aria-label="Wallet balances and activity">
      <div className="wallet-explorer-summary">
        <article className="panel">
          <small>Known wallet value · {data.valuation.status}</small>
          <b>{formatUsd(data.valuation.totalUsdValue)}</b>
          <span>
            {data.valuation.pricedAssetCount} priced
            {data.valuation.unpricedAssetCount
              ? ` · ${data.valuation.unpricedAssetCount} without a quote`
              : ''}
            {!data.valuation.tokenBalancesComplete ? ' · token list incomplete' : ''}
          </span>
        </article>
        <article className="panel">
          <small>Native balance · {data.capabilities.nativeBalance}</small>
          <b>
            {data.nativeBalance
              ? <CoinLabel name={`${data.nativeBalance.quantity} ${data.nativeBalance.symbol}`} imageUrl={data.nativeBalance.imageUrl} size={28} />
              : 'Unavailable'}
          </b>
          {data.nativeBalance && (
            <span>
              {formatUsd(data.nativeBalance.usdValue)} · {formatUnitPrice(data.nativeBalance.usdPrice)}
                  {data.nativeBalance.priceSource
                    ? ` · ${priceSourceLabel(data.nativeBalance.priceSource)}`
                    : ''}
            </span>
          )}
        </article>
        <article className="panel">
          <small>Token holdings · {data.capabilities.tokenHoldings}</small>
          <b>{data.tokenHoldings.length} tokens with a balance</b>
        </article>
      </div>
      <section className="panel wallet-explorer-section">
        <h3>Token holdings · ticker, quantity, and estimated value</h3>
        {data.tokenHoldings.length ? (
          <>
          <ul>
            {topHoldings.map((holding) => (
              <li key={holding.address}>
                <div className="wallet-holding-identity">
                  <b><CoinLabel name={holding.symbol || shortAddress(holding.address)} imageUrl={holding.imageUrl} size={28} /></b>
                  <code>{holding.address}</code>
                </div>
                <div className="wallet-holding-estimate">
                  <b>{formatUsd(holding.usdValue)}</b>
                  <span>{holding.quantity} {holding.symbol || 'tokens'}</span>
                  <small>
                    {formatUnitPrice(holding.usdPrice)}
                    {holding.priceSource ? ` · ${priceSourceLabel(holding.priceSource)}` : ''}
                  </small>
                </div>
              </li>
            ))}
          </ul>
          <p className="wallet-explorer-list-note">
            {data.tokenHoldings.length > 5
              ? `Showing the 5 highest-value holdings of ${data.tokenHoldings.length} returned · ${data.tokenHoldings.length - 5} more not shown.`
              : `Showing all ${data.tokenHoldings.length} holdings returned.`}
            {!data.valuation.tokenBalancesComplete ? ' The provider reported an incomplete token list.' : ''}
          </p>
          </>
        ) : <p className="catalog-empty">No token holdings were returned.</p>}
      </section>
      <section className="panel wallet-explorer-section">
        <h3>Recent transactions · {data.capabilities.recentActivity}</h3>
        {data.recentActivity.length ? (
          <>
          <ul>
            {recentTransactions.map((activity) => (
              <li key={activity.signature}>
                <code>{activity.signature}</code>
                <span>{activity.successful ? 'Confirmed' : 'Failed'}</span>
                <time>{activity.observedAt ? new Date(activity.observedAt).toLocaleString() : 'Time unavailable'}</time>
              </li>
            ))}
          </ul>
          <p className="wallet-explorer-list-note">
            {data.recentActivity.length > 5
              ? `Showing the 5 newest of ${data.recentActivity.length} transactions returned · ${data.recentActivity.length - 5} more not shown${data.recentActivity.length === 100 ? '. The RPC result is capped at 100.' : '.'}`
              : `Showing all ${data.recentActivity.length} recent transactions returned.`}
          </p>
          </>
        ) : <p className="catalog-empty">No recent transaction signatures were returned.</p>}
      </section>
      <p className="wallet-explorer-note">
        {data.message} Valuation checked {new Date(data.valuation.checkedAt).toLocaleString()}.
      </p>
      {data.status === 'unconfigured' && <Link href="/settings">Review RPC settings</Link>}
    </section>
  );
}
