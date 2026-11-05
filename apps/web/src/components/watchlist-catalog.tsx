'use client';

import React, { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Check, ChevronLeft, ChevronRight, Coins, Filter, Pencil, Plus, Search, Trash2, TriangleAlert, UserRound, Wallet, X } from 'lucide-react';
import { RobinhoodChainLogo, SolLogo } from './network-logos';
import { TraderAvatar } from './trader-avatar';
import { CoinLabel } from './coin-icon';
import { UiDropdown } from './ui-dropdown';

type Network = 'solana' | 'robinhood';

type WalletRecord = {
  id: string;
  network: Network;
  address: string;
  label: string | null;
};

type PersonRecord = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  source?: 'manual' | 'fomo' | 'pumpfun' | null;
  providerHandle?: string | null;
  providerProfileId?: string | null;
  providerDisplayName?: string | null;
  providerBio?: string | null;
  wallets: WalletRecord[];
};

type CoinRecord = {
  id: string;
  network: Network;
  address: string;
  alias: string | null;
  metadataName: string | null;
  metadataSymbol: string | null;
  metadataImageUrl?: string | null;
  metadataStatus: string;
};

type LegacyRecord = {
  id: string;
  subject: string;
  kind: string;
  label: string | null;
};

type Catalog = {
  people: PersonRecord[];
  wallets: WalletRecord[];
  coins: CoinRecord[];
  legacyWallets: LegacyRecord[];
  existingEntries: LegacyRecord[];
};

type CatalogState =
  | { status: 'loading' }
  | { status: 'ready'; catalog: Catalog }
  | { status: 'error'; message: string };
type CatalogCategory = 'coins' | 'traders' | 'wallets';
type ChainFilter = 'all' | Network | 'unknown';

const emptyCatalog: Catalog = {
  people: [],
  wallets: [],
  coins: [],
  legacyWallets: [],
  existingEntries: [],
};

async function readError(response: Response) {
  const payload: unknown = await response.json().catch(() => null);
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'error' in payload &&
    typeof payload.error === 'object' &&
    payload.error !== null &&
    'message' in payload.error &&
    typeof payload.error.message === 'string'
  )
    return payload.error.message;
  return `Request failed (${response.status})`;
}

type ErrorAction = { label: string; href: string };
class CatalogMutationError extends Error {
  constructor(message: string, readonly action?: ErrorAction) { super(message); }
}

function networkLabel(network: Network) {
  return network === 'solana' ? 'Solana' : 'Robinhood Chain';
}

function traderSourceLabel(source?: string | null) {
  return source === 'fomo' ? 'FOMO' : source === 'pumpfun' ? 'Pump.fun' : source === 'manual' ? 'Manual' : 'Saved';
}

function TraderSourceMark({ source }: { source?: string | null }) {
  if (source === 'fomo' || source === 'pumpfun')
    return <img className="watchlist-trader-platform-logo" src={source === 'fomo' ? '/fomo-logo.png' : '/pumpfun-logo.png'} alt={traderSourceLabel(source)} title={traderSourceLabel(source)} />;
  return <span className="watchlist-entry-type">manually saved</span>;
}

async function mutateCatalog(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
) {
  const csrfResponse = await fetch('/backend/api/v1/auth/csrf');
  if (!csrfResponse.ok) throw new Error('Sign in before changing your watchlist.');
  const csrfPayload = (await csrfResponse.json()) as { data?: { csrfToken?: string } };
  const csrfToken = csrfPayload.data?.csrfToken;
  if (!csrfToken) throw new Error('Could not verify the request. Sign in again.');
  const response = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: { message?: string; action?: ErrorAction } } | null;
    const action = payload?.error?.action;
    const safeAction = action && typeof action.label === 'string' && typeof action.href === 'string' && /^\/alerts\?(coinId|traderId)=[a-f0-9-]{36}$/i.test(action.href) ? action : undefined;
    throw new CatalogMutationError(typeof payload?.error?.message === 'string' ? payload.error.message : `Request failed (${response.status})`, safeAction);
  }
}

export function WatchlistCatalog() {
  const [state, setState] = useState<CatalogState>({ status: 'loading' });
  const [activeCategory, setActiveCategory] = useState<CatalogCategory>('coins');
  const [coinSearch, setCoinSearch] = useState('');
  const [coinChain, setCoinChain] = useState<ChainFilter>('all');
  const [traderSearch, setTraderSearch] = useState('');
  const [walletSearch, setWalletSearch] = useState('');
  const [walletChain, setWalletChain] = useState<ChainFilter>('all');
  const [showCreateTrader, setShowCreateTrader] = useState(false);
  const [newTraderName, setNewTraderName] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; message: string; action?: ErrorAction } | null>(null);

  const loadCatalog = useCallback(async (showLoading = true) => {
    if (showLoading) setState({ status: 'loading' });
    try {
      const response = await fetch('/backend/api/v1/watchlist/catalog');
      if (!response.ok) throw new Error(await readError(response));
      const payload = (await response.json()) as { data?: Partial<Catalog> };
      setState({
        status: 'ready',
        catalog: { ...emptyCatalog, ...payload.data },
      });
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'Could not load your watchlist.',
      });
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  async function runMutation(
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body: unknown,
    successMessage: string,
  ) {
    setBusy(true);
    setNotice(null);
    try {
      await mutateCatalog(path, method, body);
      await loadCatalog();
      setNotice({ kind: 'success', message: successMessage });
      return true;
    } catch (error) {
      if (method === 'DELETE') throw error;
      setNotice({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Watchlist update failed.',
        action: error instanceof CatalogMutationError ? error.action : undefined,
      });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createTrader(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newTraderName.trim();
    if (!name) return;
    if (await runMutation(
      '/backend/api/v1/watchlist/people',
      'POST',
      { name },
      'Trader added.',
    )) {
      setNewTraderName('');
      setShowCreateTrader(false);
      setTraderSearch('');
    }
  }

  if (state.status === 'loading')
    return (
      <div className="catalog-workspace" aria-busy="true">
        <section className="panel" role="status">Loading your watchlist…</section>
      </div>
    );

  if (state.status === 'error')
    return (
      <div className="catalog-workspace">
        <section className="panel request-state error-state" role="alert">
          <b>Could not load your watchlist</b>
          <p>{state.message}</p>
          <button type="button" className="subtle-button" onClick={() => void loadCatalog()}>
            Retry
          </button>
        </section>
      </div>
    );

  const { catalog } = state;
  const legacyProfiles = catalog.existingEntries.filter((entry) => entry.kind !== 'wallet');
  const categories: Array<{ id: CatalogCategory; label: string; count?: number }> = [
    { id: 'coins', label: 'Coins', count: catalog.coins.length },
    { id: 'traders', label: 'Traders', count: catalog.people.length + legacyProfiles.length },
    { id: 'wallets', label: 'Wallets', count: catalog.wallets.length + catalog.legacyWallets.length },
  ];
  const normalizedCoinSearch = coinSearch.trim().toLowerCase();
  const filteredCoins = catalog.coins.filter((coin) => {
    const name = `${coin.alias ?? ''} ${coin.metadataName ?? ''} ${coin.metadataSymbol ?? ''}`.toLowerCase();
    return (coinChain === 'all' || coin.network === coinChain) &&
      (!normalizedCoinSearch || name.includes(normalizedCoinSearch));
  });
  const normalizedTraderSearch = traderSearch.trim().replace(/^@/, '').toLowerCase();
  const filteredPeople = catalog.people.filter((person) =>
    `${person.name} ${person.providerHandle ?? ''} ${person.providerDisplayName ?? ''}`.toLowerCase().includes(normalizedTraderSearch),
  );
  const filteredLegacyProfiles = legacyProfiles.filter((entry) =>
    `${entry.label ?? ''} ${entry.subject}`.toLowerCase().includes(normalizedTraderSearch),
  );
  const normalizedWalletSearch = walletSearch.trim().toLowerCase();
  const filteredWallets = catalog.wallets.filter((wallet) =>
    (walletChain === 'all' || wallet.network === walletChain) &&
    `${wallet.address} ${wallet.label ?? ''}`.toLowerCase().includes(normalizedWalletSearch),
  );
  const filteredLegacyWallets = catalog.legacyWallets.filter((wallet) =>
    (walletChain === 'all' || walletChain === 'unknown') &&
    `${wallet.subject} ${wallet.label ?? ''}`.toLowerCase().includes(normalizedWalletSearch),
  );

  return (
    <div className="catalog-workspace watchlist-readonly" aria-busy={busy}>
      {notice && (
        <p className={`catalog-message${notice.kind === 'error' ? ' catalog-message-error' : ''}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          {notice.message}
          {notice.action && <Link className="subtle-button watchlist-error-action" href={notice.action.href}>{notice.action.label}</Link>}
        </p>
      )}
      <div className="provider-tabs lookup-mode-tabs watchlist-category-tabs" role="group" aria-label="Watchlist category">
        {categories.map((category) => (
          <button
            key={category.id}
            type="button"
            className={`provider-tab${activeCategory === category.id ? ' active' : ''}`}
            aria-pressed={activeCategory === category.id}
            onClick={() => setActiveCategory(category.id)}
          >
            <span>{category.label}</span>
            {category.count !== undefined && (
              <span className="watchlist-tab-count">{category.count}</span>
            )}
          </button>
        ))}
      </div>
      {activeCategory === 'coins' && (
      <section className="catalog-section" aria-labelledby="watchlist-coins-heading">
        <header className="catalog-section-heading">
          <div><Coins size={18} /><h2 id="watchlist-coins-heading">Coins</h2></div>
          <span>{filteredCoins.length === catalog.coins.length ? `${catalog.coins.length} saved` : `${filteredCoins.length} shown`}</span>
        </header>
        <div className="watchlist-filter-bar">
          <label className="watchlist-search-field">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search coins by name"
              placeholder="Search coins by name…"
              value={coinSearch}
              onChange={(event) => setCoinSearch(event.target.value)}
            />
          </label>
          <label className="watchlist-filter-select">
            <Filter size={14} aria-hidden="true" />
            <UiDropdown
              className="watchlist-filter-dropdown"
              ariaLabel="Filter coins by chain"
              value={coinChain}
              onChange={(value) => setCoinChain(value as ChainFilter)}
              options={[
                { value: 'all', label: 'All chains' },
                { value: 'solana', label: 'Solana' },
                { value: 'robinhood', label: 'Robinhood Chain' },
              ]}
            />
          </label>
        </div>
        {filteredCoins.length ? (
          <div className="catalog-grid">
            {filteredCoins.map((coin) => (
              <article className="panel catalog-card watchlist-readonly-card" key={coin.id}>
                <div className="watchlist-card-content watchlist-coin-content">
                  <div className="watchlist-coin-identity">
                    <div className="catalog-card-title">
                      <b><CoinLabel name={coin.metadataSymbol || coin.alias || coin.metadataName || 'Metadata unavailable'} imageUrl={coin.metadataImageUrl} size={32} /></b>
                    </div>
                    {metadataStatusLabel(coin.metadataStatus) && (
                      <small className="watchlist-coin-status">{metadataStatusLabel(coin.metadataStatus)}</small>
                    )}
                  </div>
                  <div className="watchlist-coin-chain">
                    <ChainLogo network={coin.network} />
                    <span>{networkLabel(coin.network)}</span>
                  </div>
                  <div className="watchlist-address-detail">
                    <span>Contract / mint</span>
                    <code className="watchlist-full-address" title={coin.address}>{coin.address}</code>
                  </div>
                </div>
                <div className="watchlist-card-actions">
                  <DeleteControl
                    label="Delete coin"
                    confirmation="Remove this coin from your watchlist?"
                    busy={busy}
                    onConfirm={() => runMutation(
                      `/backend/api/v1/watchlist/coins/${coin.id}`,
                      'DELETE',
                      undefined,
                      'Coin removed from your watchlist.',
                    )}
                  />
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="catalog-empty">
            {catalog.coins.length ? 'No coins match these filters.' : 'No coins saved yet. Add one from Lookup.'}
          </p>
        )}
      </section>
      )}

      {activeCategory === 'traders' && (
      <>
      <section className="catalog-section" aria-labelledby="watchlist-traders-heading">
        <header className="catalog-section-heading">
          <div><UserRound size={18} /><h2 id="watchlist-traders-heading">Traders</h2></div>
          <span>{traderSearch.trim() ? `${filteredPeople.length + filteredLegacyProfiles.length} of ${catalog.people.length + legacyProfiles.length} shown` : `${catalog.people.length + legacyProfiles.length} saved`}</span>
        </header>
        {showCreateTrader && (
          <form className="watchlist-add-trader-form" onSubmit={(event) => void createTrader(event)}>
            <label htmlFor="watchlist-new-trader-name">Trader name</label>
            <input
              id="watchlist-new-trader-name"
              aria-label="New Trader name"
              autoFocus
              required
              maxLength={64}
              placeholder="Enter a name"
              value={newTraderName}
              onChange={(event) => setNewTraderName(event.target.value)}
              disabled={busy}
            />
            <div className="watchlist-item-actions">
              <button className="watchlist-add-trader-button" type="submit" disabled={busy || !newTraderName.trim()}>
                <Plus size={15} /> {busy ? 'Adding…' : 'Create Trader'}
              </button>
              <button className="text-button" type="button" onClick={() => { setShowCreateTrader(false); setNewTraderName(''); }} disabled={busy}>
                Cancel
              </button>
            </div>
          </form>
        )}
        <div className="watchlist-filter-bar">
          <label className="watchlist-search-field">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search saved Traders by name or handle"
              placeholder="Search saved Traders by name or handle…"
              value={traderSearch}
              onChange={(event) => setTraderSearch(event.target.value)}
            />
          </label>
          <Link className="subtle-button watchlist-find-trader" href="/discover?mode=trader">Find a Trader</Link>
          {!showCreateTrader && (
            <button
              type="button"
              className="watchlist-add-trader-button"
              onClick={() => { setShowCreateTrader(true); setNotice(null); }}
              disabled={busy}
            >
              <Plus size={15} /> Add Trader
            </button>
          )}
        </div>
        {filteredPeople.length ? (
          <div className="catalog-grid">
            {filteredPeople.map((person) => (
              <TraderCard
                key={person.id}
                person={person}
                busy={busy}
                onRename={(name) => runMutation(
                  `/backend/api/v1/watchlist/people/${person.id}`,
                  'PATCH',
                  { name },
                  'Trader name updated.',
                )}
                onDelete={() => runMutation(
                  `/backend/api/v1/watchlist/people/${person.id}`,
                  'DELETE',
                  {},
                  'Trader and linked wallets removed from your watchlist.',
                )}
                onDeleteWallet={(wallet) => runMutation(
                  `/backend/api/v1/watchlist/wallets/${wallet.id}`,
                  'DELETE',
                  undefined,
                  'Wallet removed from your watchlist.',
                )}
              />
            ))}
          </div>
        ) : !filteredLegacyProfiles.length ? (
          <p className="catalog-empty">
            {catalog.people.length + legacyProfiles.length
              ? 'No Traders match this search.'
              : 'No Traders saved yet. Find a profile in Lookup or create a Trader by name.'}
          </p>
        ) : null}
      </section>

      {filteredLegacyProfiles.length > 0 && (
        <section className="catalog-section" aria-labelledby="watchlist-legacy-heading">
          <header className="catalog-section-heading">
            <div><h2 id="watchlist-legacy-heading">Previously saved profiles</h2></div>
            <span>Preserved from the previous watchlist</span>
          </header>
          <div className="catalog-grid">
            {filteredLegacyProfiles.map((entry) => (
              <article className="panel catalog-card watchlist-readonly-card" key={entry.id}>
                <div className="watchlist-card-content">
                  <div className="catalog-card-title">
                    <b>{entry.label || entry.subject}</b>
                    <TraderSourceMark source={entry.kind} />
                  </div>
                  <div className="watchlist-address-detail">
                    <span>Profile</span>
                    <code title={entry.subject}>{entry.subject}</code>
                  </div>
                </div>
                <div className="watchlist-card-actions">
                  <DeleteControl
                    label="Delete profile"
                    confirmation="Remove this saved profile from your watchlist?"
                    busy={busy}
                    onConfirm={() => runMutation(
                      `/backend/api/v1/watchlist/${entry.id}`,
                      'DELETE',
                      undefined,
                      'Profile removed from your watchlist.',
                    )}
                  />
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      </>
      )}

      {activeCategory === 'wallets' && (
      <section className="catalog-section" aria-labelledby="watchlist-standalone-heading">
        <header className="catalog-section-heading">
          <div><Wallet size={18} /><h2 id="watchlist-standalone-heading">Standalone wallets</h2></div>
          <span>{filteredWallets.length + filteredLegacyWallets.length === catalog.wallets.length + catalog.legacyWallets.length
            ? `${catalog.wallets.length + catalog.legacyWallets.length} saved`
            : `${filteredWallets.length + filteredLegacyWallets.length} shown`}</span>
        </header>
        <div className="watchlist-filter-bar">
          <label className="watchlist-search-field">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search wallets by address"
              placeholder="Search wallets by address…"
              value={walletSearch}
              onChange={(event) => setWalletSearch(event.target.value)}
            />
          </label>
          <label className="watchlist-filter-select">
            <Filter size={14} aria-hidden="true" />
            <UiDropdown
              className="watchlist-filter-dropdown"
              ariaLabel="Filter wallets by chain"
              value={walletChain}
              onChange={(value) => setWalletChain(value as ChainFilter)}
              options={[
                { value: 'all', label: 'All chains' },
                { value: 'solana', label: 'Solana' },
                { value: 'robinhood', label: 'Robinhood Chain' },
                { value: 'unknown', label: 'Chain not recorded' },
              ]}
            />
          </label>
        </div>
        {filteredWallets.length || filteredLegacyWallets.length ? (
          <div className="catalog-grid">
            {filteredWallets.map((wallet) => (
              <article className="panel catalog-card watchlist-readonly-card" key={wallet.id}>
                <div className="watchlist-card-content watchlist-wallet-content">
                  <div className="catalog-card-title">
                    <b title={wallet.label === wallet.address || !wallet.label ? wallet.address : undefined}>
                      {wallet.label && wallet.label !== wallet.address ? wallet.label : wallet.address}
                    </b>
                  </div>
                  <div className="watchlist-wallet-inline watchlist-wallet-chain-column">
                    <ChainLogo network={wallet.network} />
                    <span className="watchlist-wallet-network">{networkLabel(wallet.network)}</span>
                    {wallet.label && wallet.label !== wallet.address && (
                      <code className="watchlist-full-address" title={wallet.address}>{wallet.address}</code>
                    )}
                  </div>
                </div>
                <div className="watchlist-card-actions">
                  <AssignWalletControl
                    wallet={wallet}
                    people={catalog.people}
                    busy={busy}
                    onAssign={(body) => runMutation(
                      `/backend/api/v1/watchlist/wallets/${wallet.id}/assign-trader`,
                      'POST',
                      body,
                      'Wallet assigned to Trader.',
                    )}
                    onDelete={() => runMutation(
                      `/backend/api/v1/watchlist/wallets/${wallet.id}`,
                      'DELETE',
                      undefined,
                      'Wallet removed from your watchlist.',
                    )}
                  />
                </div>
              </article>
            ))}
            {filteredLegacyWallets.map((wallet) => (
              <article className="panel catalog-card watchlist-readonly-card" key={`legacy-${wallet.id}`}>
                <div className="watchlist-card-content">
                  <div className="catalog-card-title">
                    <b>{wallet.label || wallet.subject}</b>
                    <span className="chain-badge">Chain not recorded</span>
                  </div>
                  <div className="watchlist-address-detail">
                    <span>Wallet address</span>
                    <code title={wallet.subject}>{wallet.subject}</code>
                  </div>
                  <small>Saved before chain selection was available</small>
                </div>
                <div className="watchlist-card-actions">
                  <DeleteControl
                    label="Delete wallet"
                    confirmation="Permanently remove this legacy wallet from your watchlist?"
                    busy={busy}
                    onConfirm={() => runMutation(
                      `/backend/api/v1/watchlist/${wallet.id}`,
                      'DELETE',
                      undefined,
                      'Wallet removed from your watchlist.',
                    )}
                  />
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="catalog-empty">
            {catalog.wallets.length + catalog.legacyWallets.length
              ? 'No wallets match these filters.'
              : 'No standalone wallets saved yet.'}
          </p>
        )}
      </section>
      )}

    </div>
  );
}

function TraderCard({
  person,
  busy,
  onRename,
  onDelete,
  onDeleteWallet,
}: {
  person: PersonRecord;
  busy: boolean;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  onDeleteWallet: (wallet: WalletRecord) => Promise<boolean>;
}) {
  const [editingName, setEditingName] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [name, setName] = useState(person.name);

  async function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onRename(name.trim())) setEditingName(false);
  }

  return (
    <article className="panel catalog-card watchlist-readonly-card watchlist-trader-card">
      <div className="watchlist-card-content">
        <div className="watchlist-trader-heading">
          <div className="catalog-card-title">
            <TraderAvatar name={person.name} avatarUrl={person.avatarUrl} size={34} />
            <b>{person.name}</b>
            <TraderSourceMark source={person.source} />
          </div>
          {!editingName && !confirmingDelete && (
            <div className="watchlist-trader-actions">
              <button
                className="watchlist-icon-action"
                type="button"
                onClick={() => { setName(person.name); setEditingName(true); }}
                disabled={busy}
                aria-label="Change name"
                title="Change name"
              >
                <Pencil size={16} />
              </button>
              <button
                className="watchlist-icon-action watchlist-icon-action-danger"
                type="button"
                onClick={() => setConfirmingDelete(true)}
                disabled={busy}
                aria-label="Delete trader"
                title="Delete trader"
              >
                <Trash2 size={16} />
              </button>
            </div>
          )}
        </div>
        {person.providerHandle && <div className="watchlist-provider-handle">
          <span>{traderSourceLabel(person.source)} handle</span>
          <code>@{person.providerHandle}</code>
        </div>}
        {editingName && (
          <form className="watchlist-rename-form" onSubmit={(event) => void submitRename(event)}>
            <label htmlFor={`rename-trader-${person.id}`}>Trader name</label>
            <input
              id={`rename-trader-${person.id}`}
              aria-label={`New name for ${person.name}`}
              autoFocus
              required
              maxLength={64}
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={busy}
            />
            <div className="watchlist-rename-actions">
              <button className="watchlist-rename-save" type="submit" disabled={busy || !name.trim()}>
                <Check size={14} /> Save name
              </button>
              <button
                className="watchlist-rename-cancel"
                type="button"
                onClick={() => { setName(person.name); setEditingName(false); }}
                disabled={busy}
              >
                <X size={14} /> Cancel
              </button>
            </div>
          </form>
        )}
        {confirmingDelete && (
          <DeleteConfirmation label="Delete trader" confirmation="Permanently remove this Trader and all its linked wallets from your watchlist?" busy={busy} onConfirm={onDelete} onClose={() => setConfirmingDelete(false)} />
        )}
        {person.wallets.length ? (
          <div className="watchlist-linked-wallets">
            <div className="watchlist-linked-wallets-heading">
              <b>Wallets</b>
              <span>{person.wallets.length} linked</span>
            </div>
            <ul className="catalog-wallet-list watchlist-wallet-list">
              {person.wallets.map((wallet) => (
                <li key={wallet.id}>
                  <div className="watchlist-wallet-inline">
                    <ChainLogo network={wallet.network} />
                    <span className="watchlist-wallet-network">{networkLabel(wallet.network)}</span>
                    <code title={wallet.address}>{wallet.address}</code>
                  </div>
                  <DeleteControl
                    label="Delete wallet"
                    confirmation="Permanently remove this wallet from your watchlist?"
                    busy={busy}
                    onConfirm={() => onDeleteWallet(wallet)}
                  />
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="catalog-empty watchlist-no-wallets">No wallets linked to this Trader.</p>
        )}
      </div>
    </article>
  );
}

function DeleteControl({
  label,
  confirmation,
  busy,
  onConfirm,
}: {
  label: string;
  confirmation: string;
  busy: boolean;
  onConfirm: () => Promise<boolean>;
}) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming)
    return (
      <button
        className="watchlist-icon-action watchlist-icon-action-danger"
        type="button"
        onClick={() => setConfirming(true)}
        disabled={busy}
        aria-label={label}
        title={label}
      >
        <Trash2 size={16} />
      </button>
    );

  return <DeleteConfirmation label={label} confirmation={confirmation} busy={busy} onConfirm={onConfirm} onClose={() => setConfirming(false)} />;
}

function AssignWalletControl({ wallet, people, busy, onAssign, onDelete }: {
  wallet: WalletRecord;
  people: PersonRecord[];
  busy: boolean;
  onAssign: (body: { personId: string } | { name: string }) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [traderFilter, setTraderFilter] = useState('');
  const [name, setName] = useState('');
  const filteredPeople = people.filter((person) =>
    person.name.toLowerCase().includes(traderFilter.trim().toLowerCase()),
  );

  async function createAndAssign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    if (await onAssign({ name: name.trim() })) {
      setOpen(false);
      setCreating(false);
      setTraderFilter('');
      setName('');
    }
  }

  if (!open)
    return <>
      <button className="watchlist-add-trader-button" type="button" disabled={busy}
        aria-label={`Convert wallet to Trader ${wallet.address}`}
        onClick={() => { setOpen(true); setCreating(false); setTraderFilter(''); }}>
        <UserRound size={14} /> Convert to Trader
      </button>
      <DeleteControl
        label="Delete wallet"
        confirmation="Permanently remove this wallet from your watchlist?"
        busy={busy}
        onConfirm={onDelete}
      />
    </>;

  return <div className="wallet-convert-panel" role="group" aria-label={`Convert wallet ${wallet.address} to Trader`}>
    {!creating ? <div className="wallet-save-subview">
      <div className="wallet-save-subview-heading">
        <button type="button" className="wallet-save-back" aria-label="Close Trader picker" disabled={busy} onClick={() => setOpen(false)}>
          <ChevronLeft size={16} />
        </button>
        <div>
          <h4>Choose a Trader</h4>
          <p>Select an existing Trader or create a new one.</p>
        </div>
      </div>
      {people.length > 0 && <label className="wallet-save-trader-search">
        <Search size={15} aria-hidden="true" />
        <input type="search" aria-label="Search Traders to assign wallet" placeholder="Search by Trader name…" value={traderFilter} onChange={(event) => setTraderFilter(event.target.value)} />
      </label>}
      {filteredPeople.length > 0 ? <div className="wallet-save-trader-list" aria-label="Saved Traders">
        {filteredPeople.map((person) => (
          <button key={person.id} type="button" className="wallet-save-trader-option" aria-label={`Add wallet to ${person.name}`} disabled={busy} onClick={async () => { if (await onAssign({ personId: person.id })) setOpen(false); }}>
            <span className="wallet-save-trader-avatar" aria-hidden="true"><TraderAvatar name={person.name} avatarUrl={person.avatarUrl} size={30} /></span>
            <span className="wallet-save-trader-copy">
              <strong title={person.name}>{person.name}</strong>
              <small>{person.wallets.length} {person.wallets.length === 1 ? 'wallet' : 'wallets'}</small>
            </span>
            <span className="wallet-save-trader-cta">{busy ? 'Adding…' : 'Add wallet'}<ChevronRight size={15} /></span>
          </button>
        ))}
      </div> : <div className="wallet-save-empty-traders">
        <span className="wallet-save-empty-icon"><UserRound size={17} /></span>
        <div>
          <strong>{people.length ? 'No matching Traders' : 'No Traders yet'}</strong>
          <small>{people.length ? 'Try another name or create a new Trader.' : 'Create one to keep this wallet organized.'}</small>
        </div>
      </div>}
      <button type="button" className="wallet-save-create-link" disabled={busy} onClick={() => setCreating(true)}>
        <Plus size={16} /> Create a new Trader
      </button>
    </div> : <form className="wallet-save-create-form" onSubmit={(event) => void createAndAssign(event)}>
      <div className="wallet-save-subview-heading">
        <button type="button" className="wallet-save-back" aria-label="Back to Trader picker" disabled={busy} onClick={() => setCreating(false)}>
          <ChevronLeft size={16} />
        </button>
        <div>
          <h4>New Trader</h4>
          <p>This wallet will be added as their first address.</p>
        </div>
      </div>
      <label htmlFor={`new-wallet-trader-${wallet.id}`}>Trader name</label>
      <input id={`new-wallet-trader-${wallet.id}`} className="wallet-label-input" aria-label="New Trader name for wallet" placeholder="Enter a name for this Trader" required maxLength={64} value={name} onChange={(event) => setName(event.target.value)} disabled={busy} />
      <div className="wallet-save-form-actions">
        <button className="wallet-save-submit" type="submit" disabled={busy || !name.trim()}>{busy ? 'Creating Trader…' : 'Create Trader & Add Wallet'}<ChevronRight size={15} /></button>
      </div>
    </form>}
  </div>;
}

function DeleteConfirmation({ label, confirmation, busy, onConfirm, onClose }: {
  label: string; confirmation: string; busy: boolean; onConfirm: () => Promise<boolean>; onClose: () => void;
}) {
  const [error, setError] = useState<Error | null>(null);
  const action = error instanceof CatalogMutationError ? error.action : undefined;
  const resource = label === 'Delete trader' ? 'Trader' : label.replace(/^Delete /, '');
  async function confirm() {
    setError(null);
    try { if (await onConfirm()) onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause : new Error('Please try again.')); }
  }
  return (
    <div className={`watchlist-delete-confirm${label === 'Delete trader' ? ' watchlist-trader-delete-confirm' : ''}${error ? ' has-error' : ''}`} role="group" aria-label={`Confirm ${label.toLowerCase()}`}>
      {error ? <div className="delete-confirm-error" role="alert">
        <TriangleAlert size={20} aria-hidden="true" />
        <div><b>Can’t delete this {resource}</b><p>{error.message}</p></div>
      </div> : <small>{confirmation}</small>}
      <div className="watchlist-item-actions">
        {action ? <Link className="delete-alerts-link" href={action.href}>{action.label}</Link> : (
        <button
          className="text-button danger-text"
          type="button"
          onClick={() => void confirm()}
          disabled={busy}
        >
          {busy ? 'Deleting…' : 'Confirm delete'}
        </button>
        )}
        <button className="text-button" type="button" onClick={onClose} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function ChainLogo({ network }: { network: Network }) {
  return network === 'solana'
    ? <SolLogo size={18} />
    : <RobinhoodChainLogo size={18} />;
}

function metadataStatusLabel(status: string): string | null {
  if (status === 'resolved') return null;
  if (status === 'unconfigured') return 'Metadata provider not configured';
  if (status === 'provider_error') return 'Metadata lookup failed';
  return 'Token metadata unavailable';
}
