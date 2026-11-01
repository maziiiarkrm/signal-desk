'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React from 'react';
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  ArrowRight,
  Activity,
  AtSign,
  Bell,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wallet,
} from 'lucide-react';
import { ProviderStatus } from './provider-status';
import { WatchlistCatalog } from './watchlist-catalog';
import { ComboWatchlists } from './combo-watchlists';
import { AlertDeliverySettings } from './alert-delivery-settings';
import { WalletExplorerDataState } from './wallet-explorer-data-state';
import { AlertsInbox } from './alerts-inbox';

type Section =
  | 'discover'
  | 'trader'
  | 'wallet'
  | 'alerts'
  | 'watchlist'
  | 'settings';
type LookupMode = 'trader' | 'wallet' | 'coin';
type CoinLookupResult = {
  network: 'solana' | 'robinhood';
  address: string;
  metadataName: string | null;
  metadataSymbol: string | null;
  metadataSource: string | null;
  metadataStatus: string;
  metadataFetchedAt: string;
};
type CoinLookupState =
  | { status: 'loading' }
  | { status: 'ready'; data: CoinLookupResult }
  | { status: 'error'; message: string };
const sections: Record<
  Section,
  { title: string; subtitle: string; description: string; placeholder: string }
> = {
  discover: {
    title: 'Lookup',
    subtitle: 'Find wallets, traders, and coins',
    description:
      'Inspect a wallet or smart contract, or search a public trader profile.',
    placeholder: 'Search by X handle',
  },
  trader: {
    title: 'Trader profile',
    subtitle: 'Profile research',
    description:
      'Review public identity details, linked wallets, recent trades, and portfolio performance.',
    placeholder: 'Enter a public X handle',
  },
  wallet: {
    title: 'Wallet explorer',
    subtitle: 'On-chain research',
    description:
      'Inspect public chain balances, token accounts, and recent transaction references. Parsed swaps require an indexed provider.',
    placeholder: 'Paste a public wallet address',
  },
  alerts: {
    title: 'Alerts',
    subtitle: 'Your notifications',
    description:
      'Review alerts generated for your account and mark them as read.',
    placeholder: '',
  },
  watchlist: {
    title: 'Watchlist',
    subtitle: 'Your saved research',
    description:
      'Keep public trader profiles and wallet addresses together for ongoing research.',
    placeholder: 'Search your watchlist',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Workspace configuration',
    description:
      'Configure server-side data providers and review this workspace’s privacy boundaries.',
    placeholder: '',
  },
};

export function ResearchWorkspace({
  section,
  identifier,
  walletChain,
  initialLookupMode,
}: {
  section: Section;
  identifier?: string;
  walletChain?: 'svm' | 'evm';
  initialLookupMode?: LookupMode;
}) {
  const router = useRouter();
  const [search, setSearch] = useState(identifier ?? '');
  const [searchError, setSearchError] = useState('');
  const [lookupMode, setLookupMode] = useState<LookupMode>(
    initialLookupMode ?? (section === 'discover' ? 'coin' : 'wallet'),
  );
  const [selectedWalletChain, setSelectedWalletChain] = useState<'svm' | 'evm'>(
    walletChain ?? (identifier?.startsWith('0x') ? 'evm' : 'svm'),
  );
  const [selectedCoinNetwork, setSelectedCoinNetwork] = useState<'solana' | 'robinhood'>('solana');
  const [coinLookup, setCoinLookup] = useState<CoinLookupState | null>(null);
  const [coinSaveStatus, setCoinSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [coinSaveError, setCoinSaveError] = useState('');
  const [resource, setResource] = useState<{
    status: 'idle' | 'loading' | 'ready' | 'error';
    payload?: unknown;
    error?: string;
  }>({ status: 'idle' });
  const details = sections[section];
  const isSearchView = ['discover', 'trader', 'wallet'].includes(section);
  const endpoint =
    section === 'trader' && identifier
      ? `/backend/api/v1/traders/${encodeURIComponent(identifier)}`
      : section === 'wallet' && identifier
        ? `/backend/api/v1/wallet-explorer/${selectedWalletChain === 'svm' ? 'solana' : 'robinhood'}/${encodeURIComponent(identifier)}`
        : null;
  useEffect(() => {
    if (!endpoint) {
      setResource({ status: 'idle' });
      return;
    }
    const controller = new AbortController();
    setResource({ status: 'loading' });
    fetch(endpoint, { signal: controller.signal })
      .then(async (response) => {
        const payload: unknown = await response.json();
        if (!response.ok) {
          const message =
            isRecord(payload) &&
            isRecord(payload.error) &&
            typeof payload.error.message === 'string'
              ? payload.error.message
              : `Request failed (${response.status})`;
          throw new Error(message);
        }
        return payload;
      })
      .then((payload) => setResource({ status: 'ready', payload }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setResource({
            status: 'error',
            error: error instanceof Error ? error.message : 'Request failed',
          });
      });
    return () => controller.abort();
  }, [endpoint]);
  async function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (section === 'discover' && lookupMode === 'trader') return;
    const value = search.trim().replace(/^@/, '');
    if (!value) {
      setSearchError(
        lookupMode === 'coin'
          ? 'Enter a smart-contract or mint address.'
          : lookupMode === 'wallet'
            ? 'Enter a wallet address.'
            : 'Enter a trader search term.',
      );
      return;
    }
    const isBase58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
    const isEvmAddr = /^0x[0-9a-fA-F]{40}$/.test(value);
    if (section === 'discover' && lookupMode === 'coin') {
      if (selectedCoinNetwork === 'robinhood' && !isEvmAddr) {
        setSearchError('Enter a valid Robinhood Chain contract address (0x…).');
        return;
      }
      if (selectedCoinNetwork === 'solana' && !isBase58) {
        setSearchError('Enter a valid Solana mint address (base58).');
        return;
      }
      setSearchError('');
      setCoinLookup({ status: 'loading' });
      setCoinSaveStatus('idle');
      setCoinSaveError('');
      try {
        const response = await fetch(
          `/backend/api/v1/coins/lookup/${selectedCoinNetwork}/${encodeURIComponent(value)}`,
        );
        if (!response.ok) {
          const error = await readApiError(response);
          throw new Error(error.message ?? `Coin lookup failed (HTTP ${response.status}).`);
        }
        const payload = (await response.json()) as { data: CoinLookupResult };
        setCoinLookup({ status: 'ready', data: payload.data });
      } catch (error) {
        setCoinLookup({
          status: 'error',
          message: error instanceof Error ? error.message : 'Coin lookup failed.',
        });
      }
      return;
    }
    if (section === 'discover' && lookupMode === 'wallet') {
      if (selectedWalletChain === 'evm') {
        if (!isEvmAddr) { setSearchError('Enter a valid Robinhood Chain address (0x…).'); return; }
      } else {
        if (!isBase58) { setSearchError('Enter a valid Solana (base58) wallet address.'); return; }
      }
      setSearchError('');
      router.push(`/wallets/${encodeURIComponent(value)}?chain=${selectedWalletChain}`);
      return;
    }
    if (section === 'wallet') {
      if (selectedWalletChain === 'evm' && !isEvmAddr) {
        setSearchError('Enter a valid Robinhood Chain address (0x…).');
        return;
      }
      if (selectedWalletChain === 'svm' && !isBase58) {
        setSearchError('Enter a valid Solana (base58) wallet address.');
        return;
      }
      router.push(`/wallets/${encodeURIComponent(value)}?chain=${selectedWalletChain}`);
      return;
    }
    if (!/^[A-Za-z0-9_]{1,15}$/.test(value)) {
      setSearchError(
        'Enter a public X handle with up to 15 letters, numbers, or underscores.',
      );
      return;
    }
    router.push(`/traders/${encodeURIComponent(value)}`);
  }
  function selectLookupMode(mode: LookupMode) {
    if (section === 'wallet') {
      if (mode === 'trader') router.push('/discover?mode=trader');
      if (mode === 'coin') router.push('/discover?mode=coin');
      return;
    }
    setLookupMode(mode);
    setSearch('');
    setSearchError('');
    setCoinLookup(null);
    setCoinSaveStatus('idle');
    setCoinSaveError('');
    if (mode === 'coin')
      setSelectedCoinNetwork(selectedWalletChain === 'svm' ? 'solana' : 'robinhood');
  }

  async function saveCoinToWatchlist() {
    if (coinLookup?.status !== 'ready') return;
    setCoinSaveStatus('saving');
    setCoinSaveError('');
    try {
      const response = await fetchWithCsrf('/backend/api/v1/watchlist/coins', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          network: coinLookup.data.network,
          address: coinLookup.data.address,
        }),
      });
      if (!response.ok) {
        const error = await readApiError(response);
        throw new Error(error.message ?? `Could not add coin (HTTP ${response.status}).`);
      }
      setCoinSaveStatus('saved');
    } catch (error) {
      setCoinSaveStatus('error');
      setCoinSaveError(error instanceof Error ? error.message : 'Could not add coin to the watchlist.');
    }
  }
  return (
    <section className="main-area">
      <header className="topbar">
        <div className="breadcrumbs">
          <Link href="/">Workspace</Link>
          <span>/</span>
          <b>{details.title}</b>
        </div>
        <div className="top-actions">
          <Link className="icon-button" href="/alerts" aria-label="Alerts">
            <Bell size={17} />
          </Link>
          <div className="top-avatar">R</div>
        </div>
      </header>
        <div className="content workspace-content" key={section}>
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                <span className={section === 'discover' ? 'green-dot pulse-dot' : 'green-dot'} />
                {section === 'discover' ? 'COIN, WALLET AND TRADER LOOKUP' : details.subtitle.toUpperCase()}
              </div>
              <h1>{details.title}</h1>
              <p>{details.description}</p>
            </div>
          </div>
          {section === 'settings' ? (
            <SettingsPanel />
          ) : (
            <>
              {isSearchView && (
                section === 'discover' ? (
                  <div className="discover-search-card panel">
                    <LookupModeTabs selected={lookupMode} onSelect={selectLookupMode} />
                    {lookupMode === 'coin' ? (
                      <>
                        <div className="provider-tabs network-tabs coin-network-tabs" role="group" aria-label="Select coin chain">
                          <button
                            type="button"
                            className={`provider-tab${selectedCoinNetwork === 'solana' ? ' active' : ''}`}
                            aria-pressed={selectedCoinNetwork === 'solana'}
                            onClick={() => {
                              setSelectedCoinNetwork('solana');
                              setSearch('');
                              setSearchError('');
                              setCoinLookup(null);
                              setCoinSaveStatus('idle');
                            }}
                          >
                            <SolLogo size={28} />
                            <span className="network-option-copy">
                              <b>Solana</b>
                              <small>Solana network</small>
                            </span>
                          </button>
                          <button
                            type="button"
                            className={`provider-tab${selectedCoinNetwork === 'robinhood' ? ' active' : ''}`}
                            aria-pressed={selectedCoinNetwork === 'robinhood'}
                            onClick={() => {
                              setSelectedCoinNetwork('robinhood');
                              setSearch('');
                              setSearchError('');
                              setCoinLookup(null);
                              setCoinSaveStatus('idle');
                            }}
                          >
                            <RobinhoodChainLogo size={28} />
                            <span className="network-option-copy">
                              <b>Robinhood Chain</b>
                              <small>EVM network</small>
                            </span>
                          </button>
                        </div>
                        <form className="discover-search-form" onSubmit={submitSearch}>
                          <Search size={16} />
                          <input
                            aria-label="Smart contract address"
                            placeholder="Paste smart contract address…"
                            value={search}
                            onChange={(event) => {
                              setSearch(event.target.value);
                              setSearchError('');
                              setCoinLookup(null);
                              setCoinSaveStatus('idle');
                            }}
                          />
                          <button type="submit" disabled={coinLookup?.status === 'loading'}>
                            {coinLookup?.status === 'loading' ? 'Looking up…' : 'Look up coin'}
                          </button>
                        </form>
                        {searchError && (
                          <p className="input-error discover-search-error" role="alert">
                            {searchError}
                          </p>
                        )}
                        {coinLookup?.status === 'loading' && (
                          <p className="coin-lookup-state" role="status">Checking public token metadata…</p>
                        )}
                        {coinLookup?.status === 'error' && (
                          <p className="input-error coin-lookup-state" role="alert">{coinLookup.message}</p>
                        )}
                        {coinLookup?.status === 'ready' && (
                          <section className="coin-lookup-result">
                            <div className="coin-lookup-result-heading">
                              <div>
                                <span className="lookup-result-network">{coinLookup.data.network === 'solana' ? 'Solana token' : 'Robinhood Chain token'}</span>
                                <h2>{coinLookup.data.metadataName || coinLookup.data.metadataSymbol || 'Token metadata unavailable'}</h2>
                                {coinLookup.data.metadataName && coinLookup.data.metadataSymbol && (
                                  <span className="lookup-result-symbol">{coinLookup.data.metadataSymbol}</span>
                                )}
                              </div>
                              <span className="monitoring-status">{coinLookup.data.metadataStatus.replaceAll('_', ' ')}</span>
                            </div>
                            <div className="coin-lookup-address">
                              <span>Smart contract</span>
                              <code>{coinLookup.data.address}</code>
                            </div>
                            <div className="coin-lookup-actions">
                              <button
                                className="subtle-button"
                                type="button"
                                onClick={() => void saveCoinToWatchlist()}
                                disabled={coinSaveStatus === 'saving' || coinSaveStatus === 'saved'}
                              >
                                {coinSaveStatus === 'saving' ? 'Saving…' : coinSaveStatus === 'saved' ? 'Added to watchlist' : 'Add coin to watchlist'}
                              </button>
                              {coinSaveStatus === 'error' && <span role="alert">{coinSaveError}</span>}
                            </div>
                          </section>
                        )}
                      </>
                    ) : lookupMode === 'trader' ? (
                      <>
                        <div className="provider-tabs network-tabs trader-provider-tabs">
                          <button
                            type="button"
                            className="provider-tab"
                            disabled
                          >
                            <img src="/fomo-logo.png" alt="" className="provider-tab-logo" />
                            <span className="network-option-copy">
                              <b>FOMO</b>
                              <small>Trader profiles</small>
                            </span>
                            <span className="provider-soon-badge">Soon</span>
                          </button>
                          <button
                            type="button"
                            className="provider-tab"
                            disabled
                          >
                            <img src="/pumpfun-logo.png" alt="" className="provider-tab-logo" />
                            <span className="network-option-copy">
                              <b>Pump.fun</b>
                              <small>Trader profiles</small>
                            </span>
                            <span className="provider-soon-badge">Soon</span>
                          </button>
                        </div>
                        <form className="discover-search-form" onSubmit={submitSearch}>
                          <Search size={16} />
                          <input
                            aria-label="Search FOMO trader handle"
                            placeholder="Search FOMO trader handle…"
                            value={search}
                            disabled
                            onChange={(event) => {
                              setSearch(event.target.value);
                              setSearchError('');
                            }}
                          />
                          <button type="submit" disabled>
                            Search
                          </button>
                        </form>
                        <div className="lookup-coming-soon" role="status">
                          <div className="lookup-coming-soon-icon">
                            <Sparkles size={18} />
                          </div>
                          <div className="lookup-coming-soon-copy">
                            <span className="lookup-coming-soon-kicker">Coming soon</span>
                            <h2>Trader discovery is on the way</h2>
                            <p>
                              FOMO and Pump.fun profile search will be available here. Wallet lookup is ready now.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="lookup-coming-soon-action"
                            onClick={() => selectLookupMode('wallet')}
                          >
                            <Wallet size={15} />
                            <span>Look up a wallet</span>
                            <ArrowRight size={15} />
                          </button>
                        </div>
                      </>
                    ) : lookupMode === 'wallet' ? (
                      <>
                        <div className="provider-tabs network-tabs" role="group" aria-label="Select network">
                          <button
                            type="button"
                            className={`provider-tab${selectedWalletChain === 'svm' ? ' active' : ''}`}
                            aria-pressed={selectedWalletChain === 'svm'}
                            onClick={() => {
                              setSelectedWalletChain('svm');
                              setSearch('');
                              setSearchError('');
                            }}
                          >
                            <SolLogo size={28} />
                            <span className="network-option-copy">
                              <b>Solana</b>
                              <small>Solana network</small>
                            </span>
                          </button>
                          <button
                            type="button"
                            className={`provider-tab${selectedWalletChain === 'evm' ? ' active' : ''}`}
                            aria-pressed={selectedWalletChain === 'evm'}
                            onClick={() => {
                              setSelectedWalletChain('evm');
                              setSearch('');
                              setSearchError('');
                            }}
                          >
                            <RobinhoodChainLogo size={28} />
                            <span className="network-option-copy">
                              <b>Robinhood Chain</b>
                              <small>EVM network</small>
                            </span>
                          </button>
                        </div>
                        <form className="discover-search-form" onSubmit={submitSearch}>
                          <Search size={16} />
                          <input
                            aria-label={selectedWalletChain === 'svm' ? 'Paste Solana wallet address' : 'Paste Robinhood Chain wallet address'}
                            placeholder={selectedWalletChain === 'svm' ? 'Paste Solana wallet address…' : 'Paste Robinhood Chain address (0x…)'}
                            value={search}
                            onChange={(event) => {
                              setSearch(event.target.value);
                              setSearchError('');
                            }}
                          />
                          <button type="submit">Look up</button>
                        </form>
                        {searchError && (
                          <p className="input-error discover-search-error" role="alert">
                            {searchError}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="provider-tabs network-tabs coin-network-tabs" role="group" aria-label="Select coin chain">
                          <button
                            type="button"
                            className={`provider-tab${selectedCoinNetwork === 'solana' ? ' active' : ''}`}
                            aria-pressed={selectedCoinNetwork === 'solana'}
                            onClick={() => {
                              setSelectedCoinNetwork('solana');
                              setSearch('');
                              setSearchError('');
                              setCoinLookup(null);
                              setCoinSaveStatus('idle');
                            }}
                          >
                            <SolLogo size={28} />
                            <span className="network-option-copy">
                              <b>Solana</b>
                              <small>Solana network</small>
                            </span>
                          </button>
                          <button
                            type="button"
                            className={`provider-tab${selectedCoinNetwork === 'robinhood' ? ' active' : ''}`}
                            aria-pressed={selectedCoinNetwork === 'robinhood'}
                            onClick={() => {
                              setSelectedCoinNetwork('robinhood');
                              setSearch('');
                              setSearchError('');
                              setCoinLookup(null);
                              setCoinSaveStatus('idle');
                            }}
                          >
                            <RobinhoodChainLogo size={28} />
                            <span className="network-option-copy">
                              <b>Robinhood Chain</b>
                              <small>EVM network</small>
                            </span>
                          </button>
                        </div>
                        <form className="discover-search-form" onSubmit={submitSearch}>
                          <Search size={16} />
                          <input
                            aria-label="Smart contract address"
                            placeholder={selectedCoinNetwork === 'solana' ? 'Paste Solana token mint…' : 'Paste Robinhood Chain contract (0x…)'}
                            value={search}
                            onChange={(event) => {
                              setSearch(event.target.value);
                              setSearchError('');
                              setCoinLookup(null);
                              setCoinSaveStatus('idle');
                            }}
                          />
                          <button type="submit" disabled={coinLookup?.status === 'loading'}>
                            {coinLookup?.status === 'loading' ? 'Looking up…' : 'Look up coin'}
                          </button>
                        </form>
                        {searchError && (
                          <p className="input-error discover-search-error" role="alert">
                            {searchError}
                          </p>
                        )}
                        {coinLookup?.status === 'loading' && (
                          <p className="coin-lookup-state" role="status">Checking public token metadata…</p>
                        )}
                        {coinLookup?.status === 'error' && (
                          <p className="input-error coin-lookup-state" role="alert">{coinLookup.message}</p>
                        )}
                        {coinLookup?.status === 'ready' && (
                          <section className="coin-lookup-result">
                            <div className="coin-lookup-result-heading">
                              <div>
                                <span className="lookup-result-network">{coinLookup.data.network === 'solana' ? 'Solana token' : 'Robinhood Chain token'}</span>
                                <h2>{coinLookup.data.metadataName || coinLookup.data.metadataSymbol || 'Token metadata unavailable'}</h2>
                                {coinLookup.data.metadataName && coinLookup.data.metadataSymbol && (
                                  <span className="lookup-result-symbol">{coinLookup.data.metadataSymbol}</span>
                                )}
                              </div>
                              <span className="monitoring-status">{coinLookup.data.metadataStatus.replaceAll('_', ' ')}</span>
                            </div>
                            <div className="coin-lookup-address">
                              <span>Smart contract</span>
                              <code>{coinLookup.data.address}</code>
                            </div>
                            <div className="coin-lookup-actions">
                              <button
                                className="subtle-button"
                                type="button"
                                onClick={() => void saveCoinToWatchlist()}
                                disabled={coinSaveStatus === 'saving' || coinSaveStatus === 'saved'}
                              >
                                {coinSaveStatus === 'saving' ? 'Saving…' : coinSaveStatus === 'saved' ? 'Added to watchlist' : 'Add coin to watchlist'}
                              </button>
                              {coinSaveStatus === 'error' && <span role="alert">{coinSaveError}</span>}
                            </div>
                          </section>
                        )}
                      </>
                    )}
                  </div>
                ) : section === 'wallet' ? (
                  <div className="discover-search-card panel">
                    <LookupModeTabs selected="wallet" onSelect={selectLookupMode} />
                    <div className="provider-tabs network-tabs" role="group" aria-label="Select network">
                      <button
                        type="button"
                        className={`provider-tab${selectedWalletChain === 'svm' ? ' active' : ''}`}
                        aria-pressed={selectedWalletChain === 'svm'}
                        onClick={() => { setSelectedWalletChain('svm'); setSearch(''); setSearchError(''); }}
                      >
                        <SolLogo size={24} />
                        <span className="network-option-copy">
                          <b>Solana</b>
                          <small>Solana network</small>
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`provider-tab${selectedWalletChain === 'evm' ? ' active' : ''}`}
                        aria-pressed={selectedWalletChain === 'evm'}
                        onClick={() => { setSelectedWalletChain('evm'); setSearch(''); setSearchError(''); }}
                      >
                        <RobinhoodChainLogo size={24} />
                        <span className="network-option-copy">
                          <b>Robinhood Chain</b>
                          <small>EVM network</small>
                        </span>
                      </button>
                    </div>
                    <form className="discover-search-form" onSubmit={submitSearch}>
                      <Search size={16} />
                      <input
                        aria-label={selectedWalletChain === 'svm' ? 'Paste Solana wallet address' : 'Paste Robinhood Chain wallet address'}
                        placeholder={selectedWalletChain === 'svm' ? 'Paste Solana wallet address…' : 'Paste Robinhood Chain address (0x…)'}
                        value={search}
                        onChange={(event) => { setSearch(event.target.value); setSearchError(''); }}
                      />
                      <button type="submit">Look up</button>
                    </form>
                    {searchError && (
                      <p className="input-error discover-search-error" role="alert">
                        {searchError}
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    <form className="research-search" onSubmit={submitSearch}>
                      <Search size={16} />
                      <input
                        aria-label={details.placeholder}
                        placeholder={details.placeholder}
                        value={search}
                        onChange={(event) => {
                          setSearch(event.target.value);
                          setSearchError('');
                        }}
                      />
                      <button type="submit">Search</button>
                    </form>
                    {searchError && (
                      <p className="input-error" role="alert">
                        {searchError}
                      </p>
                    )}
                  </>
                )
              )}
              {section === 'trader' && identifier && (
                <SaveResearchButton
                  subject={profileHandle(resource, identifier)}
                  kind="fomo"
                />
              )}
              {section === 'watchlist' ? (
                <>
                  <WatchlistCatalog />
                  <ComboWatchlists />
                </>
              ) : section === 'alerts' ? (
                <AlertsInbox />
              ) : section === 'discover' ? null : (
                endpoint ? (
                  section === 'wallet' ? (
                    <WalletExplorerDataState state={resource} />
                  ) : (
                    <ProviderDataState state={resource} title={details.title} />
                  )
                ) : (
                  <section className="panel research-empty">
                    <div className="empty-mark">
                      {section === 'wallet' ? <Wallet size={20} /> : <Activity size={20} />}
                    </div>
                    <h2>No provider data available</h2>
                    <p>Connect a public data provider in Settings. This view will show verified records only.</p>
                    <Link href="/settings">
                      Review provider setup <ExternalLink size={13} />
                    </Link>
                  </section>
                )
              )}
              {section === 'wallet' && identifier && (
                <SaveResearchButton subject={identifier} kind="wallet" initialChain={selectedWalletChain} />
              )}
              {section === 'discover' ? (
                <div className="lookup-guidance">
                  <ShieldCheck size={15} aria-hidden="true" />
                  <span>
                    {lookupMode === 'wallet'
                      ? 'Read-only lookup · no wallet connection required'
                      : lookupMode === 'coin'
                        ? 'Read-only contract lookup · public metadata only'
                        : 'Search public profiles · read-only research'}
                  </span>
                </div>
              ) : section !== 'alerts' ? (
                <section className="panel provenance">
                  <b>Data integrity</b>
                  <span>
                    Empty state · no sample activity or estimated performance is
                    shown.
                  </span>
                </section>
              ) : null}
            </>
          )}
          <footer>
            <span>Read-only research · Public data sources</span>
            <ProviderStatus compact />
          </footer>
        </div>
      </section>
  );
}

function LookupModeTabs({
  selected,
  onSelect,
}: {
  selected: LookupMode;
  onSelect: (mode: LookupMode) => void;
}) {
  return (
    <div className="provider-tabs lookup-mode-tabs" role="group" aria-label="Search by">
      <button
        type="button"
        className={`provider-tab${selected === 'coin' ? ' active' : ''}`}
        aria-pressed={selected === 'coin'}
        onClick={() => onSelect('coin')}
      >
        Coin
      </button>
      <button
        type="button"
        className={`provider-tab${selected === 'wallet' ? ' active' : ''}`}
        aria-pressed={selected === 'wallet'}
        onClick={() => onSelect('wallet')}
      >
        Wallet address
      </button>
      <button
        type="button"
        className={`provider-tab${selected === 'trader' ? ' active' : ''}`}
        aria-pressed={selected === 'trader'}
        onClick={() => onSelect('trader')}
      >
        <span>Trader profile</span>
        <span className="lookup-mode-soon" aria-hidden="true">Coming soon</span>
      </button>
    </div>
  );
}

function SettingsPanel() {
  return (
    <div className="settings-grid">
      <AccountPanel />
      <AlertDeliverySettings />
    </div>
  );
}

function AccountPanel() {
  const [account, setAccount] = useState<{
    authProvider: 'x' | 'email';
    xUsername: string | null;
    displayName: string | null;
    email: string | null;
    emailVerified: boolean;
  } | null>(null);
  const [message, setMessage] = useState('Checking account…');
  const [busy, setBusy] = useState(false);
  const beginXSignInRef = useRef<() => void>(() => {});
  const didAutoStartX = useRef(false);

  useEffect(() => {
    let active = true;
    const authResult = new URLSearchParams(window.location.search).get('x_auth');
    fetch('/backend/api/v1/auth/me')
      .then(async (response) => {
        if (!response.ok) throw new Error('Signed out');
        return response.json() as Promise<{
          data: {
            user: {
              authProvider: 'x' | 'email';
              xUsername: string | null;
              displayName: string | null;
              email: string | null;
              emailVerified: boolean;
            };
          };
        }>;
      })
      .then((payload) => {
        if (!active) return;
        setAccount(payload.data.user);
        setMessage(
          authResult === 'success'
            ? 'Signed in with X. Your private workspace is ready.'
            : '',
        );
      })
      .catch(() => {
        if (active) {
          setAccount(null);
          if (authResult === 'host_redirect') {
            if (!didAutoStartX.current) {
              didAutoStartX.current = true;
              beginXSignInRef.current();
            }
            return;
          }
          setMessage(
            authResult === 'cancelled'
              ? 'X sign-in was cancelled.'
              : authResult === 'unconfigured'
                ? 'X sign-in is not configured on the server.'
                : authResult === 'host_redirect'
                  ? 'You were moved to the registered callback host. Continue X sign-in from this page.'
                : authResult === 'invalid_state'
                  ? 'X sign-in did not match this browser session. For local testing, open http://127.0.0.1:3000/settings and try again.'
                : authResult === 'failed'
                  ? 'X sign-in could not be completed. Check the OAuth 2.0 Client ID, Client Secret, and callback URL.'
                  : authResult === 'token_exchange_failed'
                    ? 'X rejected the OAuth code exchange. Verify the OAuth 2.0 Client ID, rotated Client Secret, and exact callback URL.'
                    : authResult === 'profile_lookup_failed'
                      ? 'X authorized the app, but the users.read profile lookup failed. Check that scope and available X API credits.'
                      : authResult === 'account_create_failed'
                        ? 'X sign-in succeeded, but Signal Desk could not create your account. Check the API database migration and logs.'
                  : authResult === 'success'
                    ? 'X authorized the app, but the Signal Desk session did not load. Reload and try again.'
                    : 'Sign in with X to use a private watchlist and alerts.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function beginXSignIn() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/backend/api/v1/auth/x/start');
      const payload = (await response.json()) as {
        data?: { authorizationUrl: string; callbackOrigin: string };
        error?: { message?: string };
      };
      if (
        !response.ok ||
        !payload.data?.authorizationUrl ||
        !payload.data.callbackOrigin
      )
        throw new Error(payload.error?.message ?? 'Could not start X sign-in.');
      if (window.location.origin !== payload.data.callbackOrigin) {
        const callbackSettings = new URL('/settings', payload.data.callbackOrigin);
        callbackSettings.searchParams.set('x_auth', 'host_redirect');
        window.location.assign(callbackSettings.toString());
        return;
      }
      window.location.assign(payload.data.authorizationUrl);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not start X sign-in.',
      );
    } finally {
      setBusy(false);
    }
  }
  beginXSignInRef.current = () => void beginXSignIn();

  async function signOut() {
    setBusy(true);
    try {
      const csrf = (await fetch('/backend/api/v1/auth/csrf').then((response) =>
        response.json(),
      )) as { data: { csrfToken: string } };
      const response = await fetch('/backend/api/v1/auth/logout', {
        method: 'POST',
        headers: { 'x-csrf-token': csrf.data.csrfToken },
      });
      if (!response.ok) throw new Error('Could not sign out. Please try again.');
      setAccount(null);
      setMessage('Signed out.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel settings-card account-card">
      <div className="settings-title">
        <div className="metric-icon blue">
          <AtSign size={16} />
        </div>
        <div>
          <h2>Sign in with X</h2>
          <p>Your X account is used only to authenticate this private workspace.</p>
        </div>
      </div>
      {account ? (
        <div className="account-state">
          <b>
            {account.authProvider === 'x'
              ? account.displayName || `@${account.xUsername ?? 'X user'}`
              : account.email}
          </b>
          {account.authProvider === 'x' && account.xUsername && (
            <small>@{account.xUsername} · Signed in with X</small>
          )}
          {account.email && !account.emailVerified && (
            <small>Email verification is required for email alerts.</small>
          )}
          <button className="subtle-button" onClick={signOut} disabled={busy}>
            Sign out
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="subtle-button x-sign-in-button"
          onClick={() => void beginXSignIn()}
          disabled={busy}
        >
          {busy ? 'Connecting to X…' : 'Continue with X'}
        </button>
      )}
      {message && (
        <p className="settings-note" role="status">
          {message}
        </p>
      )}
    </section>
  );
}

type RequestState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  payload?: unknown;
  error?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function displayText(value: unknown) {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : null;
}

function unwrapData(payload: unknown): unknown {
  if (!isRecord(payload)) return payload;
  let data: unknown = payload.data;
  if (isRecord(data) && 'data' in data) data = data.data;
  return data;
}

function profileHandle(state: RequestState, fallback: string) {
  const data = unwrapData(state.payload);
  return isRecord(data) ? (displayText(data.handle) ?? fallback) : fallback;
}

function recordsFrom(payload: unknown): Record<string, unknown>[] {
  const data = unwrapData(payload);
  if (Array.isArray(data)) return data.filter(isRecord);
  if (!isRecord(data)) return [];
  if (Array.isArray(data.traders)) return data.traders.filter(isRecord);
  if (Array.isArray(data.alerts)) return data.alerts.filter(isRecord);
  if (Array.isArray(data.DEXTrades)) return data.DEXTrades.filter(isRecord);
  if (Array.isArray(data.DEXTradeByTokens))
    return data.DEXTradeByTokens.filter(isRecord);
  if (Array.isArray(data.trades)) return data.trades.filter(isRecord);
  return [data];
}

function ProviderDataState({
  state,
  title,
}: {
  state: RequestState;
  title: string;
}) {
  if (state.status === 'loading')
    return (
      <section className="provider-records search-loading" role="status" aria-live="polite">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="panel result-skeleton"
            style={{ '--sk-delay': `${i * 0.07}s` } as CSSProperties}
          >
            <div className="sk-avatar" />
            <div className="sk-body">
              <div className="sk-line sk-wide" />
              <div className="sk-line sk-narrow" />
            </div>
            <div className="sk-value" />
          </div>
        ))}
      </section>
    );
  if (state.status === 'error')
    return (
      <section className="panel request-state error-state" role="alert">
        <b>Could not load {title.toLowerCase()}</b>
        <p>{state.error}</p>
        <Link href="/settings">Review provider settings</Link>
      </section>
    );
  if (state.status !== 'ready') return null;
  const data = unwrapData(state.payload);
  if (isRecord(data) && isRecord(data.profile)) {
    const profile = data.profile;
    const wallets = isRecord(profile.wallets) ? profile.wallets : {};
    const balances = isRecord(data.balances) ? data.balances : {};
    const holdings = Array.isArray(balances.holdings)
      ? balances.holdings.filter(isRecord)
      : [];
    const positions = Array.isArray(data.positions)
      ? data.positions.filter(isRecord)
      : [];
    const stats = isRecord(profile.stats) ? profile.stats : {};
    const statsToDisplay: Array<[string, unknown]> = [
      ['Followers', stats.followers],
      ['Trades', stats.numTrades],
      ['Volume', stats.totalVolumeUsd],
    ];
    const statValues = statsToDisplay.filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number',
    );
    return (
      <section className="provider-records">
        <article className="panel trader-card">
          <div className="trader-card-avatar">
            <Activity size={19} />
          </div>
          <div className="trader-card-main">
            <h2>
              {displayText(profile.displayName) ??
                displayText(profile.handle) ??
                'Trader'}
            </h2>
            <p>
              @
              {displayText(profile.twitter) ??
                displayText(profile.handle) ??
                'unknown'}
            </p>
            {displayText(profile.bio) && (
              <p className="trader-bio">{displayText(profile.bio)}</p>
            )}
          </div>
          <span className="source-badge">FOMO provider</span>
        </article>
        {statValues.length > 0 && (
          <div className="trader-stats">
            {statValues.map(([label, value]) => (
              <article className="panel" key={String(label)}>
                <small>{label}</small>
                <b>
                  {label === 'Volume'
                    ? `$${Number(value).toLocaleString()}`
                    : Number(value).toLocaleString()}
                </b>
              </article>
            ))}
          </div>
        )}
        <div className="wallet-cards">
          {(
            [
              ['Solana wallet', wallets.solana],
              ['Robinhood Chain wallet', wallets.evm],
            ] as const
          ).map(([label, address]) => (
            <article className="panel wallet-card" key={String(label)}>
              <small>{label}</small>
              <b>{displayText(address) ?? 'No linked wallet reported'}</b>
            </article>
          ))}
        </div>
        {holdings.length > 0 && (
          <section className="panel provider-table">
            <h3>Open positions · {holdings.length} holdings returned</h3>
            {holdings.map((row, index) => (
              <ProviderRecord
                key={
                  displayText(row.tokenAddress) ??
                  displayText(row.symbol) ??
                  String(index)
                }
                row={row}
                index={index}
              />
            ))}
          </section>
        )}
        {positions.length > 0 && (
          <section className="panel provider-table">
            <h3>Recent trades · {positions.length} trades returned</h3>
            {positions.map((row, index) => (
              <ProviderRecord
                key={displayText(row.id) ?? String(index)}
                row={row}
                index={index}
              />
            ))}
          </section>
        )}
      </section>
    );
  }
  const rows = recordsFrom(state.payload);
  if (!rows.length) {
    const backendMessage =
      isRecord(state.payload) && typeof state.payload.message === 'string'
        ? state.payload.message
        : null;
    const isUnconfigured =
      isRecord(state.payload) && state.payload.providerStatus === 'unconfigured';
    return (
      <section className="panel research-empty">
        <div className="empty-mark">
          <Activity size={19} />
        </div>
        <h2>{isUnconfigured ? 'Provider not configured' : 'No records returned'}</h2>
        <p>
          {backendMessage ??
            'The provider returned an empty result for this query.'}
        </p>
        {isUnconfigured && (
          <Link href="/settings">
            Review provider settings <ExternalLink size={13} />
          </Link>
        )}
      </section>
    );
  }
  return (
    <section className="provider-records">
      <div className="provider-list-heading">
        <b>
          {rows.length} provider record{rows.length === 1 ? '' : 's'}
        </b>
        <span>Values shown only when supplied by the source</span>
      </div>
      {rows.map((row, index) => (
        <ProviderRecord
          key={
            displayText(row.id) ?? displayText(row.signature) ?? String(index)
          }
          row={row}
          index={index}
        />
      ))}
    </section>
  );
}

function ProviderRecord({ row, index = 0 }: { row: Record<string, unknown>; index?: number }) {
  const token = isRecord(row.token) ? row.token : {};
  const transaction = isRecord(row.Transaction)
    ? row.Transaction
    : isRecord(row.transaction)
      ? row.transaction
      : {};
  const trade = isRecord(row.Trade)
    ? row.Trade
    : isRecord(row.trade)
      ? row.trade
      : {};
  const label =
    displayText(row.handle) ??
    displayText(row.subject) ??
    displayText(token.symbol) ??
    displayText(token.address) ??
    displayText(row.tokenAddress) ??
    displayText(transaction.Signature) ??
    displayText(row.id) ??
    'Provider record';
  const subtitle =
    displayText(row.displayName) ??
    displayText(row.type) ??
    displayText(row.side) ??
    displayText(row.kind) ??
    displayText(row.platform) ??
    displayText(trade.Dex);
  const metric = [
    'pnlUsd',
    'pnl24hUsd',
    'realizedPnlUsd',
    'unrealizedPnlUsd',
    'usdValue',
    'valueUsd',
    'totalVolumeUsd',
  ]
    .map((key) => [key, row[key]] as const)
    .find(([, value]) => typeof value === 'number');
  return (
    <article className="panel provider-record" style={{ '--idx': index } as CSSProperties}>
      <div className="provider-record-avatar">
        {typeof row.avatarUrl === 'string' ? (
          <img src={row.avatarUrl} alt="" width={32} height={32} />
        ) : (
          <Activity size={16} />
        )}
      </div>
      <div>
        {typeof row.handle === 'string' ? (
          <Link
            href={`/traders/${encodeURIComponent(
              displayText(row.id) ?? row.handle,
            )}`}
          >
            <b>{label}</b>
          </Link>
        ) : (
          <b>{label}</b>
        )}
        <small>{subtitle ?? 'Verified provider record'}</small>
      </div>
      {metric && (
        <strong>
          {metric[0].toLowerCase().includes('pnl') ? 'PnL ' : ''}$
          {Number(metric[1]).toLocaleString(undefined, {
            maximumFractionDigits: 2,
          })}
        </strong>
      )}
    </article>
  );
}

function RobinhoodChainLogo({ size = 20 }: { size?: number }) {
  return (
    <img
      className="robinhood-chain-logo"
      src="/robinhood-chain-avatar.jpg"
      alt=""
      width={size}
      height={size}
    />
  );
}

function SolLogo({ size = 20 }: { size?: number }) {
  const gradientId = useId().replaceAll(':', '');
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${gradientId}-sol-top`} x1="8" y1="58" x2="248" y2="58" gradientUnits="userSpaceOnUse">
          <stop stopColor="#6295ED" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
        <linearGradient id={`${gradientId}-sol-middle`} x1="8" y1="112" x2="248" y2="112" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9945FF" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
        <linearGradient id={`${gradientId}-sol-bottom`} x1="8" y1="200" x2="248" y2="200" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9945FF" />
          <stop offset="1" stopColor="#6295ED" />
        </linearGradient>
      </defs>
      <path d="M48 60h174c5 0 7.5 5.9 4 9.4L201 94H27c-5 0-7.5-5.9-4-9.4L48 60Z" fill={`url(#${gradientId}-sol-top)`} />
      <path d="M27 112h174l25 24.6c3.5 3.5 1 9.4-4 9.4H48l-25-24.6c-3.5-3.5-1-9.4 4-9.4Z" fill={`url(#${gradientId}-sol-middle)`} />
      <path d="M48 164h174c5 0 7.5 5.9 4 9.4L201 198H27c-5 0-7.5-5.9-4-9.4L48 164Z" fill={`url(#${gradientId}-sol-bottom)`} />
    </svg>
  );
}

function SaveResearchButton({
  subject,
  kind,
  initialChain,
}: {
  subject: string;
  kind: 'fomo' | 'wallet';
  initialChain?: 'svm' | 'evm';
}) {
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [walletSaveView, setWalletSaveView] = useState<'choices' | 'traders' | 'create'>('choices');
  const [traders, setTraders] = useState<Array<{ id: string; name: string; walletCount: number }>>([]);
  const [tradersLoading, setTradersLoading] = useState(false);
  const [traderName, setTraderName] = useState('');
  const chain: 'svm' | 'evm' =
    initialChain ?? (subject.startsWith('0x') ? 'evm' : 'svm');

  async function saveWallet(path: string, body: Record<string, unknown>) {
    setStatus('saving');
    setErrorMessage('');
    try {
      const response = await fetchWithCsrf(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const error = await readApiError(response);
        throw new Error(
          response.status >= 500
            ? `The API could not save this item. Check that the database is running and migrations are applied${error.requestId ? ` (request ${error.requestId})` : ''}.`
            : error.message ?? `Could not save this item (HTTP ${response.status}).`,
        );
      }
      setStatus('saved');
    } catch (error) {
      setStatus('error');
      setErrorMessage(error instanceof Error ? error.message : 'Could not save this item.');
    }
  }

  async function loadTraders() {
    setWalletSaveView('traders');
    setTradersLoading(true);
    setErrorMessage('');
    try {
      const response = await fetch('/backend/api/v1/watchlist/catalog');
      if (!response.ok) {
        const error = await readApiError(response);
        throw new Error(error.message ?? `Could not load traders (HTTP ${response.status}).`);
      }
      const payload = (await response.json()) as {
        data?: { people?: Array<{ id: string; name: string; wallets?: unknown[] }> };
      };
      setTraders((payload.data?.people ?? []).map((trader) => ({
        id: trader.id,
        name: trader.name,
        walletCount: trader.wallets?.length ?? 0,
      })));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not load traders.');
    } finally {
      setTradersLoading(false);
    }
  }

  async function save() {
    setStatus('saving');
    setErrorMessage('');
    try {
      const path = '/backend/api/v1/watchlist';
      const body: Record<string, unknown> = { subject, kind };
      const response = await fetchWithCsrf(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const error = await readApiError(response);
        throw new Error(
          response.status >= 500
            ? `The API could not save this item. Check that the database is running and migrations are applied${error.requestId ? ` (request ${error.requestId})` : ''}.`
            : error.message ?? `Could not save this item (HTTP ${response.status}).`,
        );
      }
      setStatus('saved');
    } catch (error) {
      setStatus('error');
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not save this item.',
      );
    }
  }

  if (kind === 'fomo') {
    return (
      <div className="save-row">
        <button className="subtle-button" onClick={save} disabled={status === 'saving'}>
          {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved to watchlist' : 'Add to watchlist'}
        </button>
        {status === 'error' && (
          <span role="alert">
            {errorMessage}{' '}
            {errorMessage.toLowerCase().includes('sign in') && (
              <Link href="/settings">Open Settings</Link>
            )}
          </span>
        )}
      </div>
    );
  }

  const wallet = {
    network: chain === 'svm' ? 'solana' : 'robinhood',
    address: subject,
  };

  return (
    <section className="wallet-save-card" aria-label="Save wallet to watchlist">
      <header className="wallet-save-heading">
        <span className="wallet-save-heading-icon" aria-hidden="true">
          {status === 'saved' ? <Check size={18} /> : <BookmarkPlus size={18} />}
        </span>
        <div className="wallet-save-heading-copy">
          <span className="wallet-save-eyebrow">YOUR WATCHLIST</span>
          <h3>{status === 'saved' ? 'Wallet saved' : 'Save this wallet'}</h3>
          <p role={status === 'saved' ? 'status' : undefined}>
            {status === 'saved'
              ? walletSaveView === 'choices'
                ? 'Added to your standalone wallets.'
                : walletSaveView === 'create'
                  ? 'Trader created and wallet added.'
                  : 'Added to the selected trader.'
              : 'Choose how you want to organize this address.'}
          </p>
        </div>
        <span className="wallet-save-chain">
          {chain === 'svm' ? 'Solana' : 'Robinhood Chain'}
        </span>
      </header>

      {status !== 'saved' && walletSaveView === 'choices' && (
        <div className="wallet-save-option-grid">
          <button
            type="button"
            className="wallet-save-option"
            onClick={() => void saveWallet('/backend/api/v1/watchlist/wallets', {
              ...wallet,
              label: subject,
            })}
            disabled={status === 'saving'}
          >
            <span className="wallet-save-option-icon"><Wallet size={17} /></span>
            <span className="wallet-save-option-copy">
              <strong>{status === 'saving' ? 'Saving wallet…' : 'Standalone wallet'}</strong>
              <small>Keep it separate from your Traders</small>
            </span>
            <ChevronRight className="wallet-save-option-arrow" size={17} />
          </button>
          <button
            type="button"
            className="wallet-save-option"
            onClick={() => void loadTraders()}
            disabled={status === 'saving' || tradersLoading}
          >
            <span className="wallet-save-option-icon"><UserRound size={17} /></span>
            <span className="wallet-save-option-copy">
              <strong>{tradersLoading ? 'Loading Traders…' : 'Add to a Trader'}</strong>
              <small>Group this wallet with a saved Trader</small>
            </span>
            <ChevronRight className="wallet-save-option-arrow" size={17} />
          </button>
        </div>
      )}

      {status !== 'saved' && walletSaveView === 'traders' && (
        <div className="wallet-save-subview">
          <div className="wallet-save-subview-heading">
            <button
              type="button"
              className="wallet-save-back"
              aria-label="Back to save options"
              onClick={() => { setWalletSaveView('choices'); setErrorMessage(''); }}
            >
              <ChevronLeft size={16} />
            </button>
            <div>
              <h4>Choose a Trader</h4>
              <p>Select an existing Trader or create a new one.</p>
            </div>
          </div>
          {tradersLoading ? (
            <div className="wallet-save-loading" role="status">Loading your Traders…</div>
          ) : (
            <>
              {traders.length > 0 ? (
                <div className="wallet-save-trader-list" aria-label="Saved Traders">
                  {traders.map((trader) => (
                    <button
                      key={trader.id}
                      type="button"
                      className="wallet-save-trader-option"
                      disabled={status === 'saving'}
                      onClick={() => void saveWallet('/backend/api/v1/watchlist/people', {
                        name: trader.name,
                        wallet,
                      })}
                    >
                      <span className="wallet-save-trader-avatar" aria-hidden="true">
                        {trader.name.trim().slice(0, 1).toUpperCase() || <UserRound size={16} />}
                      </span>
                      <span className="wallet-save-trader-copy">
                        <strong title={trader.name}>{trader.name}</strong>
                        <small>{trader.walletCount} {trader.walletCount === 1 ? 'wallet' : 'wallets'}</small>
                      </span>
                      <span className="wallet-save-trader-cta">
                        {status === 'saving' ? 'Adding…' : 'Add wallet'}
                        <ChevronRight size={15} />
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="wallet-save-empty-traders">
                  <span className="wallet-save-empty-icon"><UserRound size={17} /></span>
                  <div><strong>No Traders yet</strong><small>Create one to keep this wallet organized.</small></div>
                </div>
              )}
              <button
                type="button"
                className="wallet-save-create-link"
                onClick={() => { setWalletSaveView('create'); setErrorMessage(''); }}
                disabled={status === 'saving'}
              >
                <Plus size={16} /> Create a new Trader
              </button>
            </>
          )}
        </div>
      )}

      {status !== 'saved' && walletSaveView === 'create' && (
        <form
          className="wallet-save-create-form"
          onSubmit={(event) => {
            event.preventDefault();
            void saveWallet('/backend/api/v1/watchlist/people', {
              ...(traderName.trim() ? { name: traderName.trim() } : {}),
              wallet,
            });
          }}
        >
          <div className="wallet-save-subview-heading">
            <button
              type="button"
              className="wallet-save-back"
              aria-label="Back to Traders"
              onClick={() => setWalletSaveView('traders')}
            >
              <ChevronLeft size={16} />
            </button>
            <div>
              <h4>New Trader</h4>
              <p>This wallet will be added as their first address.</p>
            </div>
          </div>
          <label htmlFor="lookup-new-trader-name">Trader name <span>Optional</span></label>
          <input
            id="lookup-new-trader-name"
            className="wallet-label-input"
            type="text"
            placeholder="Defaults to wallet address"
            value={traderName}
            onChange={(event) => setTraderName(event.target.value)}
            maxLength={64}
            disabled={status === 'saving'}
          />
          <div className="wallet-save-form-actions">
            <button
              className="wallet-save-submit"
              type="submit"
              disabled={status === 'saving'}
            >
              {status === 'saving' ? 'Creating Trader…' : 'Create Trader & Add Wallet'}
              <ArrowRight size={15} />
            </button>
            <button
              type="button"
              className="wallet-save-cancel"
              onClick={() => setWalletSaveView('traders')}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {status === 'error' && (
        <p className="wallet-save-error" role="alert">
          {errorMessage}{' '}
          {errorMessage.toLowerCase().includes('sign in') && (
            <Link href="/settings">Open Settings</Link>
          )}
        </p>
      )}
    </section>
  );
}

async function fetchWithCsrf(input: RequestInfo | URL, init: RequestInit = {}) {
  const tokenResponse = await fetch('/backend/api/v1/auth/csrf');
  if (!tokenResponse.ok) {
    const error = await readApiError(tokenResponse);
    if (tokenResponse.status === 401 && error.code !== 'UNAUTHORIZED')
      throw new Error('Sign in before changing private workspace data.');
    if (tokenResponse.status >= 500)
      throw new Error(
        `The API could not verify this request. Check the database connection and migrations${error.requestId ? ` (request ${error.requestId})` : ''}.`,
      );
    throw new Error(error.message ?? `Could not verify this request (HTTP ${tokenResponse.status}).`);
  }
  const payload = (await tokenResponse.json()) as {
    data?: { csrfToken?: string };
  };
  const csrfToken = payload.data?.csrfToken;
  if (!csrfToken)
    throw new Error('Could not verify this request. Sign in again.');
  const headers = new Headers(init.headers);
  headers.set('x-csrf-token', csrfToken);
  return fetch(input, { ...init, headers });
}

async function readApiError(response: Response) {
  const payload: unknown = await response.json().catch(() => null);
  const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
  return {
    code: typeof error?.code === 'string' ? error.code : null,
    message: typeof error?.message === 'string' ? error.message : null,
    requestId: typeof error?.requestId === 'string' ? error.requestId : null,
  };
}
