'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React from 'react';
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  Activity,
  Bell,
  ExternalLink,
  Search,
  ShieldCheck,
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
  | 'leaderboard'
  | 'settings';
const sections: Record<
  Section,
  { title: string; subtitle: string; description: string; placeholder: string }
> = {
  discover: {
    title: 'Lookup',
    subtitle: 'Find traders and wallets',
    description:
      'Search public trader profiles or inspect an on-chain wallet.',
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
  leaderboard: {
    title: 'Leaderboard',
    subtitle: 'Trader performance',
    description:
      'Rank traders using verified provider data over a selected time period.',
    placeholder: 'Search leaderboard',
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
  initialLookupMode?: 'trader' | 'wallet';
}) {
  const router = useRouter();
  const [search, setSearch] = useState(identifier ?? '');
  const [searchError, setSearchError] = useState('');
  const [lookupMode, setLookupMode] = useState<'trader' | 'wallet'>(
    initialLookupMode ?? 'trader',
  );
  const [selectedProvider, setSelectedProvider] = useState<'fomo' | 'pumpfun'>('fomo');
  const [selectedWalletChain, setSelectedWalletChain] = useState<'svm' | 'evm'>(
    walletChain ?? (identifier?.startsWith('0x') ? 'evm' : 'svm'),
  );
  const [resource, setResource] = useState<{
    status: 'idle' | 'loading' | 'ready' | 'error';
    payload?: unknown;
    error?: string;
  }>({ status: 'idle' });
  const [searchResults, setSearchResults] = useState<{
    status: 'idle' | 'loading' | 'ready' | 'error';
    payload?: unknown;
    error?: string;
  }>({ status: 'idle' });
  const searchController = useRef<AbortController | null>(null);
  const details = sections[section];
  const isSearchView = ['discover', 'trader', 'wallet'].includes(section);
  const endpoint =
    section === 'trader' && identifier
      ? `/backend/api/v1/traders/${encodeURIComponent(identifier)}`
      : section === 'wallet' && identifier
        ? `/backend/api/v1/wallet-explorer/${selectedWalletChain === 'svm' ? 'solana' : 'robinhood'}/${encodeURIComponent(identifier)}`
        : section === 'leaderboard'
          ? '/backend/api/v1/leaderboard'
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
  useEffect(() => () => searchController.current?.abort(), []);
  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = search.trim().replace(/^@/, '');
    if (!value) {
      setSearchError(
        lookupMode === 'wallet'
          ? 'Enter a wallet address.'
          : 'Enter a trader search term.',
      );
      return;
    }
    if (section === 'discover' && lookupMode === 'trader') {
      if (value.length > 100) {
        setSearchError('Search terms must be 100 characters or fewer.');
        return;
      }
      setSearchError('');
      searchController.current?.abort();
      const controller = new AbortController();
      searchController.current = controller;
      setSearchResults({ status: 'loading' });
      fetch('/backend/api/v1/traders/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: value, platform: selectedProvider }),
        signal: controller.signal,
      })
        .then(async (response) => {
          const payload: unknown = await response.json();
          if (!response.ok)
            throw new Error(
              isRecord(payload) &&
              isRecord(payload.error) &&
              typeof payload.error.message === 'string'
                ? payload.error.message
                : `Search failed (${response.status})`,
            );
          return payload;
        })
        .then((payload) => {
          if (!controller.signal.aborted) setSearchResults({ status: 'ready', payload });
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            setSearchResults({
              status: 'error',
              error: error instanceof Error ? error.message : 'Search failed',
            });
          }
        });
      return;
    }
    const isBase58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
    const isEvmAddr = /^0x[0-9a-fA-F]{40}$/.test(value);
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
                {section === 'discover' ? 'TRADER AND WALLET LOOKUP' : details.subtitle.toUpperCase()}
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
                    <div
                      className="provider-tabs lookup-mode-tabs"
                      role="group"
                      aria-label="Search by"
                    >
                      <button
                        type="button"
                        className={`provider-tab${lookupMode === 'trader' ? ' active' : ''}`}
                        aria-pressed={lookupMode === 'trader'}
                        onClick={() => {
                          searchController.current?.abort();
                          setLookupMode('trader');
                          setSearch('');
                          setSearchError('');
                          setSearchResults({ status: 'idle' });
                        }}
                      >
                        Trader profile
                      </button>
                      <button
                        type="button"
                        className={`provider-tab${lookupMode === 'wallet' ? ' active' : ''}`}
                        aria-pressed={lookupMode === 'wallet'}
                        onClick={() => {
                          searchController.current?.abort();
                          setLookupMode('wallet');
                          setSearch('');
                          setSearchError('');
                          setSearchResults({ status: 'idle' });
                        }}
                      >
                        Wallet address
                      </button>
                    </div>
                    {lookupMode === 'trader' ? (
                      <>
                        <div className="provider-tabs source-tabs">
                          <button
                            type="button"
                            className={`provider-tab${selectedProvider === 'fomo' ? ' active' : ''}`}
                            onClick={() => {
                              searchController.current?.abort();
                              setSelectedProvider('fomo');
                              setSearchResults({ status: 'idle' });
                              setSearchError('');
                            }}
                          >
                            <img src="/fomo-logo.png" alt="" className="provider-tab-logo" />
                            FOMO
                          </button>
                          <button
                            type="button"
                            className={`provider-tab${selectedProvider === 'pumpfun' ? ' active' : ''}`}
                            onClick={() => {
                              searchController.current?.abort();
                              setSelectedProvider('pumpfun');
                              setSearchResults({ status: 'idle' });
                              setSearchError('');
                            }}
                          >
                            <img src="/pumpfun-logo.png" alt="" className="provider-tab-logo" />
                            Pump.fun
                          </button>
                        </div>
                        <form className="discover-search-form" onSubmit={submitSearch}>
                          <Search size={16} />
                          <input
                            aria-label={selectedProvider === 'fomo' ? 'Search FOMO trader handle' : 'Search Pump.fun trader handle'}
                            placeholder={selectedProvider === 'fomo' ? 'Search FOMO trader handle…' : 'Search Pump.fun trader handle…'}
                            value={search}
                            onChange={(event) => {
                              setSearch(event.target.value);
                              setSearchError('');
                            }}
                          />
                          <button type="submit">Search</button>
                        </form>
                        {searchError && (
                          <p className="input-error discover-search-error" role="alert">
                            {searchError}
                          </p>
                        )}
                      </>
                    ) : (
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
                    )}
                  </div>
                ) : section === 'wallet' ? (
                  <div className="discover-search-card panel">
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
              {section === 'wallet' && identifier && (
                <SaveResearchButton subject={identifier} kind="wallet" initialChain={selectedWalletChain} />
              )}
              {section === 'watchlist' ? (
                <>
                  <WatchlistCatalog />
                  <ComboWatchlists />
                </>
              ) : section === 'alerts' ? (
                <AlertsInbox />
              ) : section === 'discover' && lookupMode === 'trader' && searchResults.status !== 'idle' ? (
                <ProviderDataState
                  state={searchResults}
                  title="Trader search results"
                />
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
              {section === 'discover' ? (
                <div className="lookup-guidance">
                  <ShieldCheck size={15} aria-hidden="true" />
                  <span>
                    {lookupMode === 'wallet'
                      ? 'Read-only lookup · no wallet connection required'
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

function SettingsPanel() {
  return (
    <div className="settings-grid">
      <AccountPanel />
      <AlertDeliverySettings />
      <section className="panel settings-card">
        <div className="settings-title">
          <div className="metric-icon teal">
            <ShieldCheck size={16} />
          </div>
          <div>
            <h2>Public data providers</h2>
            <p>Provider connections run on the server only.</p>
          </div>
        </div>
        <ProviderStatus />
        <p className="settings-note">
          FOMO API and Bitquery use metered provider plans. Add keys only to the
          server-side <code>.env</code>. The worker stream and recurring sync
          stay disabled unless explicitly enabled there.
        </p>
      </section>
      <section className="panel settings-card">
        <div className="settings-title">
          <div className="metric-icon blue">
            <ShieldCheck size={16} />
          </div>
          <div>
            <h2>Read-only safeguards</h2>
            <p>Designed for analysis, not transaction execution.</p>
          </div>
        </div>
        <ul className="safeguards">
          <li>No transaction signing or trading endpoints</li>
          <li>No private-key or seed phrase collection</li>
          <li>Public wallet addresses are treated as research identifiers</li>
        </ul>
      </section>
    </div>
  );
}

function AccountPanel() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [account, setAccount] = useState<{ email: string; emailVerified: boolean } | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [message, setMessage] = useState('Checking account…');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/backend/api/v1/auth/me')
      .then(async (response) => {
        if (!response.ok) throw new Error('Signed out');
        return response.json() as Promise<{
          data: { user: { email: string; emailVerified: boolean } };
        }>;
      })
      .then((payload) => {
        if (!active) return;
        setAccount(payload.data.user);
        setMessage('');
      })
      .catch(() => {
        if (active) {
          setAccount(null);
          setMessage('Sign in to use a private watchlist and alerts.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`/backend/api/v1/auth/${mode}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await response.json()) as {
        data?: { user: { email: string; emailVerified: boolean } };
        error?: { message?: string };
      };
      if (!response.ok || !payload.data)
        throw new Error(payload.error?.message ?? 'Account request failed');
      setAccount(payload.data.user);
      setPassword('');
      setMessage(
        payload.data.user.emailVerified
          ? 'Signed in. Private workspace data is now available.'
          : 'Account created. Verify your email before email alerts can be delivered.',
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Account request failed',
      );
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      const csrf = (await fetch('/backend/api/v1/auth/csrf').then((response) =>
        response.json(),
      )) as { data: { csrfToken: string } };
      await fetch('/backend/api/v1/auth/logout', {
        method: 'POST',
        headers: { 'x-csrf-token': csrf.data.csrfToken },
      });
      setAccount(null);
      setMessage('Signed out.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel settings-card account-card">
      <div className="settings-title">
        <div className="metric-icon blue">
          <ShieldCheck size={16} />
        </div>
        <div>
          <h2>Local account</h2>
          <p>Private watchlist and alerts are tied to this account.</p>
        </div>
      </div>
      {account ? (
        <div className="account-state">
          <b>{account.email}</b>
          {!account.emailVerified && <small>Email verification required for email alerts.</small>}
          <button className="subtle-button" onClick={signOut} disabled={busy}>
            Sign out
          </button>
        </div>
      ) : (
        <form className="account-form" onSubmit={submit}>
          <label>
            Email
            <input
              type="email"
              required
              maxLength={320}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              minLength={12}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <div className="account-actions">
            <button type="submit" className="subtle-button" disabled={busy}>
              {busy
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
            >
              {mode === 'login' ? 'Create account' : 'Use existing account'}
            </button>
          </div>
        </form>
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
  const [chain, setChain] = useState<'svm' | 'evm'>(
    initialChain ?? (subject.startsWith('0x') ? 'evm' : 'svm'),
  );
  const [label, setLabel] = useState('');

  async function save() {
    setStatus('saving');
    try {
      const body: Record<string, string> = { subject, kind };
      if (kind === 'wallet') {
        body.chain = chain;
        if (label.trim()) body.label = label.trim();
      }
      const response = await fetchWithCsrf('/backend/api/v1/watchlist', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error();
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  }

  if (kind === 'fomo') {
    return (
      <div className="save-row">
        <button className="subtle-button" onClick={save} disabled={status === 'saving'}>
          {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved to watchlist' : 'Add to watchlist'}
        </button>
        {status === 'error' && <span role="alert">Could not save. Check database setup.</span>}
      </div>
    );
  }

  return (
    <div className="save-wallet-form">
      <div className="chain-picker">
        <button
          type="button"
          className={`chain-btn${chain === 'svm' ? ' active' : ''}`}
          onClick={() => setChain('svm')}
        >
          <SolLogo size={18} />
          SVM · Solana
        </button>
        <button
          type="button"
          className={`chain-btn${chain === 'evm' ? ' active' : ''}`}
          onClick={() => setChain('evm')}
        >
          <RobinhoodChainLogo size={18} />
          EVM · Robinhood Chain
        </button>
      </div>
      <input
        className="wallet-label-input"
        type="text"
        placeholder="Label (optional)"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        maxLength={64}
        disabled={status === 'saved'}
      />
      <button
        className="subtle-button"
        onClick={save}
        disabled={status === 'saving' || status === 'saved'}
      >
        {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : 'Add to watchlist'}
      </button>
      {status === 'error' && <span role="alert">Could not save. Check database setup.</span>}
    </div>
  );
}

async function fetchWithCsrf(input: RequestInfo | URL, init: RequestInit = {}) {
  const tokenResponse = await fetch('/backend/api/v1/auth/csrf');
  if (!tokenResponse.ok)
    throw new Error('Sign in before changing private workspace data.');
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
