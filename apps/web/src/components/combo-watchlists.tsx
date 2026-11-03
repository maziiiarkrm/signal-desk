'use client';

import React, { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { BellRing, Filter, Pencil, Plus, RefreshCw, Search, Trash2, TriangleAlert, X } from 'lucide-react';
import { RobinhoodChainLogo, SolLogo } from './network-logos';

type Network = 'solana' | 'robinhood';
type ThresholdMode = 'any' | 'all' | 'k_of_n';
type NotificationFrequency = 'once' | 'every_check' | 'limited';

type WalletRecord = {
  id: string;
  network: Network;
  address: string;
  normalizedAddress: string;
  label: string | null;
};

type PersonRecord = {
  id: string;
  name: string;
  wallets: WalletRecord[];
};

type CoinRecord = {
  id: string;
  network: Network;
  address: string;
  normalizedAddress: string;
  alias: string | null;
  metadataName: string | null;
  metadataSymbol: string | null;
};

type Catalog = {
  people: PersonRecord[];
  wallets: WalletRecord[];
  coins: CoinRecord[];
};

type MatchCount = {
  coinId: string;
  matchedHolders: number;
  requiredHolders: number;
  qualifies: boolean;
};

type ComboEvent = {
  id: string;
  type: 'qualified' | 'reactivated' | 'qualification_reminder' | 'activity' | 'deactivated';
  occurredAt: string | null;
  createdAt: string;
  payload: Record<string, unknown>;
};

type ComboRecord = {
  id: string;
  name: string;
  holderThresholdMode: ThresholdMode;
  holderThresholdK: number | null;
  coinThresholdMode: ThresholdMode;
  coinThresholdK: number | null;
  isActive: boolean;
  evaluationStatus: 'determinate' | 'indeterminate';
  evaluationError: string | null;
  freshness: 'fresh' | 'stale' | 'unavailable';
  matchedCoinCount: number;
  matchCounts: MatchCount[] | null;
  lastFreshObservationAt: string | null;
  emailEnabled: boolean;
  telegramEnabled: boolean;
  notificationFrequency?: NotificationFrequency;
  notificationLimit?: number | null;
  notificationCount?: number;
  people: Array<{ person: Pick<PersonRecord, 'id' | 'name'> }>;
  wallets: Array<{ wallet: WalletRecord }>;
  coins: Array<{ coin: CoinRecord }>;
  events: ComboEvent[];
};

type DeliveryReadiness = {
  loading: boolean;
  error: boolean;
  emailVerified: boolean;
  emailConfigured: boolean;
  telegramLinked: boolean;
  telegramConfigured: boolean;
};

const emptyCatalog: Catalog = { people: [], wallets: [], coins: [] };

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

async function mutateCombo(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
) {
  const csrfResponse = await fetch('/backend/api/v1/auth/csrf');
  if (!csrfResponse.ok) throw new Error('Sign in before changing saved alerts.');
  const csrfPayload = (await csrfResponse.json()) as {
    data?: { csrfToken?: string };
  };
  const csrfToken = csrfPayload.data?.csrfToken;
  if (!csrfToken)
    throw new Error('Could not verify the request. Sign in again.');
  const response = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(await readError(response));
}

function networkName(network: Network) {
  return network === 'solana' ? 'Solana' : 'Robinhood Chain';
}

function displayCoinLabel(coin: CoinRecord) {
  return coin.alias || coin.metadataName || coin.metadataSymbol || coin.address;
}

function intervalLabel(intervalMs: number) {
  const minutes = intervalMs / 60_000;
  const display = Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1);
  return `${display} min`;
}

function notificationFrequencyLabel(
  frequency: NotificationFrequency | undefined,
  limit: number | null | undefined,
  intervalMs: number,
) {
  if (frequency === 'every_check') return `Every check · ${intervalLabel(intervalMs)}`;
  if (frequency === 'limited') return `First ${limit ?? 1} checks`;
  return 'Once per match';
}

function comboEventLabel(
  event: ComboEvent,
  holderNames: Map<string, string>,
  combo: ComboRecord,
) {
  const matchedCoinCount = Number(event.payload.matchedCoinCount ?? 0);
  if (event.type === 'qualified')
    return `Alert matched · ${matchedCoinCount}/${combo.coins.length} coins`;
  if (event.type === 'reactivated')
    return `Alert reactivated · ${matchedCoinCount}/${combo.coins.length} coins`;
  if (event.type === 'qualification_reminder')
    return `Still qualifies · ${matchedCoinCount}/${combo.coins.length} coins`;
  if (event.type === 'deactivated')
    return `Alert paused · ${matchedCoinCount}/${combo.coins.length} coins qualify`;
  const holderId = String(event.payload.holderId ?? '');
  const holder = holderNames.get(holderId) ?? 'A selected holder';
  const side = event.payload.side === 'sell' ? 'sold' : 'bought';
  const coinId = String(event.payload.coinId ?? '');
  const coin = combo.coins.find(({ coin: item }) => item.id === coinId)?.coin;
  return `${holder} ${side} ${coin ? displayCoinLabel(coin) : 'a selected coin'}`;
}

export function ComboWatchlists() {
  const [catalog, setCatalog] = useState<Catalog>(emptyCatalog);
  const [combos, setCombos] = useState<ComboRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [walletIds, setWalletIds] = useState<string[]>([]);
  const [coinIds, setCoinIds] = useState<string[]>([]);
  const [holderSearch, setHolderSearch] = useState('');
  const [coinSearch, setCoinSearch] = useState('');
  const [coinNetwork, setCoinNetwork] = useState<'all' | Network>('all');
  const [holderMode, setHolderMode] = useState<ThresholdMode>('any');
  const [holderK, setHolderK] = useState('1');
  const [coinMode, setCoinMode] = useState<ThresholdMode>('any');
  const [coinK, setCoinK] = useState('1');
  const [notificationFrequency, setNotificationFrequency] = useState<NotificationFrequency>('once');
  const [notificationLimit, setNotificationLimit] = useState('3');
  const [checkIntervalMs, setCheckIntervalMs] = useState(60_000);
  const [createEmailEnabled, setCreateEmailEnabled] = useState(false);
  const [createTelegramEnabled, setCreateTelegramEnabled] = useState(false);
  const [deliveryReadiness, setDeliveryReadiness] = useState<DeliveryReadiness>({
    loading: true,
    error: false,
    emailVerified: false,
    emailConfigured: false,
    telegramLinked: false,
    telegramConfigured: false,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [catalogResponse, combosResponse] = await Promise.all([
        fetch('/backend/api/v1/watchlist/catalog'),
        fetch('/backend/api/v1/watchlist/combos'),
      ]);
      if (!catalogResponse.ok)
        throw new Error(await readError(catalogResponse));
      if (!combosResponse.ok) throw new Error(await readError(combosResponse));
      const catalogPayload = (await catalogResponse.json()) as {
        data: Catalog;
      };
      const combosPayload = (await combosResponse.json()) as {
        data: ComboRecord[];
        checkIntervalMs?: number;
      };
      setCatalog({ ...emptyCatalog, ...catalogPayload.data });
      setCombos(combosPayload.data);
      if (typeof combosPayload.checkIntervalMs === 'number' && combosPayload.checkIntervalMs >= 60_000)
        setCheckIntervalMs(combosPayload.checkIntervalMs);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not load saved alerts.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    fetch('/backend/api/v1/delivery/preferences')
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not check notification setup.');
        const payload = (await response.json()) as {
          data?: {
            email?: { verified?: boolean; configured?: boolean };
            telegram?: { linked?: boolean; configured?: boolean };
          };
        };
        if (!active) return;
        setDeliveryReadiness({
          loading: false,
          error: false,
          emailVerified: Boolean(payload.data?.email?.verified),
          emailConfigured: Boolean(payload.data?.email?.configured),
          telegramLinked: Boolean(payload.data?.telegram?.linked),
          telegramConfigured: Boolean(payload.data?.telegram?.configured),
        });
      })
      .catch(() => {
        if (active) setDeliveryReadiness((current) => ({ ...current, loading: false, error: true }));
      });
    return () => { active = false; };
  }, []);

  function resetForm() {
    setEditingId(null);
    setShowForm(false);
    setName('');
    setPersonIds([]);
    setWalletIds([]);
    setCoinIds([]);
    setHolderSearch('');
    setCoinSearch('');
    setCoinNetwork('all');
    setHolderMode('any');
    setHolderK('1');
    setCoinMode('any');
    setCoinK('1');
    setNotificationFrequency('once');
    setNotificationLimit('3');
    setCreateEmailEnabled(false);
    setCreateTelegramEnabled(false);
  }

  function editCombo(combo: ComboRecord) {
    setEditingId(combo.id);
    setShowForm(true);
    setName(combo.name);
    setPersonIds(combo.people.map(({ person }) => person.id));
    setWalletIds(combo.wallets.map(({ wallet }) => wallet.id));
    setCoinIds(combo.coins.map(({ coin }) => coin.id));
    setHolderSearch('');
    setCoinSearch('');
    setCoinNetwork('all');
    setHolderMode(combo.holderThresholdMode);
    setHolderK(String(combo.holderThresholdK ?? 1));
    setCoinMode(combo.coinThresholdMode);
    setCoinK(String(combo.coinThresholdK ?? 1));
    setNotificationFrequency(combo.notificationFrequency ?? 'once');
    setNotificationLimit(String(combo.notificationLimit ?? 3));
    setMessage('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    const body = {
      name,
      personIds,
      walletIds,
      coinIds,
      holderThreshold: {
        mode: holderMode,
        ...(holderMode === 'k_of_n' ? { k: Number(holderK) } : {}),
      },
      coinThreshold: {
        mode: coinMode,
        ...(coinMode === 'k_of_n' ? { k: Number(coinK) } : {}),
      },
      notificationFrequency,
      notificationLimit: notificationFrequency === 'limited'
        ? Number(notificationLimit)
        : null,
      ...(!editingId ? {
        emailEnabled: createEmailEnabled,
        telegramEnabled: createTelegramEnabled,
      } : {}),
    };
    try {
      await mutateCombo(
        editingId
          ? `/backend/api/v1/watchlist/combos/${editingId}`
          : '/backend/api/v1/watchlist/combos',
        editingId ? 'PATCH' : 'POST',
        body,
      );
      setMessage(editingId ? 'Alert updated.' : 'Saved alert created.');
      resetForm();
      await load();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Alert update failed.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteCombo(combo: ComboRecord) {
    setBusy(true);
    setMessage('');
    try {
      await mutateCombo(
        `/backend/api/v1/watchlist/combos/${combo.id}`,
        'DELETE',
      );
      if (editingId === combo.id) resetForm();
      setMessage('Saved alert deleted.');
      await load();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not delete alert.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function updateComboDelivery(
    combo: ComboRecord,
    channel: 'email' | 'telegram',
    enabled: boolean,
  ) {
    const field = channel === 'email' ? 'emailEnabled' : 'telegramEnabled';
    setBusy(true);
    setMessage('');
    try {
      await mutateCombo(
        `/backend/api/v1/watchlist/combos/${combo.id}/delivery`,
        'PATCH',
        { [field]: enabled },
      );
      setCombos((current) => current.map((item) =>
        item.id === combo.id ? { ...item, [field]: enabled } : item,
      ));
      setMessage(`${channel === 'email' ? 'Email' : 'Telegram'} alerts ${enabled ? 'enabled' : 'disabled'} for ${combo.name}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update alert delivery.');
    } finally {
      setBusy(false);
    }
  }

  function toggle(
    id: string,
    selected: string[],
    setSelected: (value: string[]) => void,
  ) {
    setSelected(
      selected.includes(id)
        ? selected.filter((value) => value !== id)
        : [...selected, id],
    );
  }

  const holderNames = (combo: ComboRecord) =>
    new Map([
      ...combo.people.map(({ person }) => [person.id, person.name] as const),
      ...combo.wallets.map(
        ({ wallet }) =>
          [wallet.id, wallet.label ?? wallet.normalizedAddress] as const,
      ),
    ]);

  const holderQuery = holderSearch.trim().toLowerCase();
  const visiblePeople = catalog.people.filter((person) => person.name.toLowerCase().includes(holderQuery));
  const visibleWallets = catalog.wallets.filter((wallet) =>
    `${wallet.label ?? ''} ${wallet.address}`.toLowerCase().includes(holderQuery),
  );
  const coinQuery = coinSearch.trim().toLowerCase();
  const emailAvailable = deliveryReadiness.emailVerified && deliveryReadiness.emailConfigured;
  const telegramAvailable = deliveryReadiness.telegramLinked && deliveryReadiness.telegramConfigured;
  const visibleCoins = catalog.coins.filter((coin) => {
    const label = `${displayCoinLabel(coin)} ${coin.metadataSymbol ?? ''}`.toLowerCase();
    return (coinNetwork === 'all' || coin.network === coinNetwork) && label.includes(coinQuery);
  });

  return (
    <section className="combo-workspace" aria-busy={busy || loading}>
      <header className="catalog-section-heading">
        <div className="combo-workspace-heading-copy">
          <h2>Saved alerts</h2>
          <span>Track activity across selected Traders, wallets, and coins.</span>
        </div>
        <div className="combo-header-actions">
          <button
            className={`combo-create-alert-button${showForm ? ' is-cancel' : ''}`}
            type="button"
            onClick={() => {
              if (showForm) resetForm();
              else setShowForm(true);
            }}
            disabled={busy || loading}
          >
            {showForm ? <X size={14} /> : <Plus size={14} />}
            {showForm ? 'Cancel' : 'Create alert'}
          </button>
          <button
            className="text-button combo-refresh-button"
            type="button"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </header>

      {message && (
        <p className="catalog-message" role="status">
          {message}
        </p>
      )}

      {showForm && <form
        className="combo-form panel"
        onSubmit={(event) => void submit(event)}
      >
        <header className="catalog-section-heading">
          <h3>{editingId ? 'Edit alert' : 'Create an alert'}</h3>
          {editingId && (
            <button className="subtle-button" type="button" onClick={resetForm}>
              <X size={14} /> Cancel edit
            </button>
          )}
        </header>
        <label className="combo-name-field">
          Alert name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={64}
            required
          />
        </label>

        <div className="combo-selectors">
          <fieldset className="combo-selector">
            <legend>TRADERS &amp; WALLETS</legend>
            <p>Select private traders and/or standalone wallets.</p>
            <label className="combo-selector-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search Traders and wallets by name"
                placeholder="Search Traders and wallets…"
                value={holderSearch}
                onChange={(event) => setHolderSearch(event.target.value)}
              />
            </label>
            <div className="combo-options-list" aria-label="Traders and standalone wallets">
              {visiblePeople.map((person) => (
                <label key={person.id} className="combo-option">
                  <input
                    type="checkbox"
                    checked={personIds.includes(person.id)}
                    onChange={() => toggle(person.id, personIds, setPersonIds)}
                  />
                  <span>
                    <b>{person.name}</b>
                    <small>Trader · {person.wallets.length} wallet(s)</small>
                  </span>
                </label>
              ))}
              {visibleWallets.map((wallet) => (
                <label key={wallet.id} className="combo-option">
                  <input
                    type="checkbox"
                    checked={walletIds.includes(wallet.id)}
                    onChange={() => toggle(wallet.id, walletIds, setWalletIds)}
                  />
                  <span>
                    <b>{wallet.label ?? wallet.address}</b>
                    <small className="combo-holder-network">
                      {wallet.network === 'solana' ? <SolLogo size={14} /> : <RobinhoodChainLogo size={14} />}
                      {networkName(wallet.network)} · standalone wallet
                    </small>
                  </span>
                </label>
              ))}
              {!catalog.people.length && !catalog.wallets.length ? (
                <span className="catalog-empty">Add Traders or standalone wallets in Watchlist first.</span>
              ) : visiblePeople.length + visibleWallets.length === 0 ? (
                <span className="catalog-empty">No Traders or wallets match this search.</span>
              ) : null}
            </div>
          </fieldset>

          <fieldset className="combo-selector">
            <legend>COINS</legend>
            <p>Select saved coins to monitor.</p>
            <div className="combo-coin-tools">
              <label className="combo-selector-search">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search coins by name"
                  placeholder="Search coins…"
                  value={coinSearch}
                  onChange={(event) => setCoinSearch(event.target.value)}
                />
              </label>
              <label className="combo-chain-filter">
                <Filter size={13} aria-hidden="true" />
                <select aria-label="Filter coins by chain" value={coinNetwork} onChange={(event) => setCoinNetwork(event.target.value as 'all' | Network)}>
                  <option value="all">All chains</option>
                  <option value="solana">Solana</option>
                  <option value="robinhood">Robinhood Chain</option>
                </select>
              </label>
            </div>
            <div className="combo-options-list" aria-label="Saved coins">
              {visibleCoins.map((coin) => (
                <label key={coin.id} className="combo-option">
                  <input
                    type="checkbox"
                    checked={coinIds.includes(coin.id)}
                    onChange={() => toggle(coin.id, coinIds, setCoinIds)}
                  />
                  <span className="combo-coin-option-copy">
                    <b className="combo-coin-option-name">{displayCoinLabel(coin)}</b>
                    <small className="combo-coin-network">
                      {coin.network === 'solana' ? <SolLogo size={14} /> : <RobinhoodChainLogo size={14} />}
                      {networkName(coin.network)}{coin.metadataSymbol ? ` · ${coin.metadataSymbol}` : ''}
                    </small>
                  </span>
                </label>
              ))}
              {!catalog.coins.length ? (
                <span className="catalog-empty">Save a coin in Watchlist first.</span>
              ) : visibleCoins.length === 0 ? (
                <span className="catalog-empty">No coins match these filters.</span>
              ) : null}
            </div>
          </fieldset>
        </div>

        <div className="combo-thresholds">
          <div className="combo-threshold-field">
            <label>
              Holder threshold
              <select
                value={holderMode}
                onChange={(event) => setHolderMode(event.target.value as ThresholdMode)}
              >
                <option value="any">Any selected Trader or wallet</option>
                <option value="all">All selected Traders and wallets</option>
                <option value="k_of_n">At least K selected Traders/wallets</option>
              </select>
            </label>
            {holderMode === 'k_of_n' && (
              <label className="combo-k-field">
                Required matching Traders/wallets
                <input
                  aria-label="Holder K"
                  type="number"
                  min={1}
                  max={personIds.length + walletIds.length}
                  value={holderK}
                  onChange={(event) => setHolderK(event.target.value)}
                />
              </label>
            )}
          </div>
          <div className="combo-threshold-field">
            <label>
              Coin threshold
              <select
                value={coinMode}
                onChange={(event) => setCoinMode(event.target.value as ThresholdMode)}
              >
                <option value="any">Any selected coin</option>
                <option value="all">All selected coins</option>
                <option value="k_of_n">At least K selected coins</option>
              </select>
            </label>
            {coinMode === 'k_of_n' && (
              <label className="combo-k-field">
                Required matching coins
                <input
                  aria-label="Coin K"
                  type="number"
                  min={1}
                  max={coinIds.length}
                  value={coinK}
                  onChange={(event) => setCoinK(event.target.value)}
                />
              </label>
            )}
          </div>
        </div>
        <fieldset className="combo-frequency-selector">
          <legend>QUALIFYING NOTIFICATION FREQUENCY</legend>
          <label>
            How often should this alert notify you?
            <select
              aria-label="Notification frequency"
              value={notificationFrequency}
              onChange={(event) => setNotificationFrequency(event.target.value as NotificationFrequency)}
            >
              <option value="once">Once per qualifying streak</option>
              <option value="every_check">Every scheduler check (about {intervalLabel(checkIntervalMs)})</option>
              <option value="limited">First N qualifying checks</option>
            </select>
          </label>
          {notificationFrequency === 'limited' && (
            <label className="combo-frequency-limit">
              Number of checks to notify
              <input
                aria-label="Notification limit"
                type="number"
                min={1}
                max={100}
                required
                value={notificationLimit}
                onChange={(event) => setNotificationLimit(event.target.value)}
              />
            </label>
          )}
          <p className="combo-frequency-help">
            {notificationFrequency === 'once'
              ? 'Send one notice when the alert first matches; a later reactivation starts a new streak.'
              : notificationFrequency === 'every_check'
                ? `Send a reminder on every scheduler check while the alert remains matched (${intervalLabel(checkIntervalMs)}).`
                : `Send on the first ${notificationLimit || 'N'} qualifying checks per streak. The initial match counts as check 1.`}
            {' '}Trade-activity and deactivation notices remain separate.
          </p>
        </fieldset>
        <p className="catalog-private-note">
          A trader counts once per coin, using only wallets on that coin’s
          network. Stale holdings make the result indeterminate.
        </p>
        {!editingId && (
          <fieldset className="combo-channel-selector">
            <legend>NOTIFICATION CHANNELS</legend>
            <p>Choose where this alert should notify you when it matches.</p>
            <div className="combo-delivery-controls">
              <label className={!emailAvailable || deliveryReadiness.loading ? 'is-disabled' : ''}>
                <input
                  type="checkbox"
                  aria-label="Email notifications"
                  checked={createEmailEnabled}
                  disabled={deliveryReadiness.loading || !emailAvailable}
                  onChange={(event) => setCreateEmailEnabled(event.target.checked)}
                />
                Email
              </label>
              <label className={!telegramAvailable || deliveryReadiness.loading ? 'is-disabled' : ''}>
                <input
                  type="checkbox"
                  aria-label="Telegram notifications"
                  checked={createTelegramEnabled}
                  disabled={deliveryReadiness.loading || !telegramAvailable}
                  onChange={(event) => setCreateTelegramEnabled(event.target.checked)}
                />
                Telegram
              </label>
            </div>
            {deliveryReadiness.loading ? (
              <p className="combo-delivery-reason">Checking notification setup…</p>
            ) : deliveryReadiness.error ? (
              <p className="combo-delivery-reason">Could not verify channel setup. Review <Link href="/settings">Settings</Link>.</p>
            ) : (
              <div className="combo-delivery-reasons">
                {!emailAvailable && (
                  <p className="combo-delivery-reason">
                    Email is unavailable. {!deliveryReadiness.emailVerified
                      ? <>Verify your contact email in <Link href="/settings">Settings</Link>.</>
                      : <>Email delivery is not configured; see <Link href="/settings">Settings</Link>.</>}
                  </p>
                )}
                {!telegramAvailable && (
                  <p className="combo-delivery-reason">
                    Telegram is unavailable. {!deliveryReadiness.telegramLinked
                      ? <>Link Telegram in <Link href="/settings">Settings</Link>.</>
                      : <>Telegram delivery is not configured; see <Link href="/settings">Settings</Link>.</>}
                  </p>
                )}
              </div>
            )}
          </fieldset>
        )}
        <div className="catalog-actions">
          <button
            className="combo-submit-button"
            type="submit"
            disabled={busy || loading}
          >
            <Plus size={14} /> {editingId ? 'Save alert' : 'Create alert'}
          </button>
          {editingId && (
            <button className="subtle-button" type="button" onClick={resetForm}>
              Cancel
            </button>
          )}
        </div>
      </form>}

      <section className="combo-list" aria-label="Your saved alerts">
        {loading && <p className="catalog-empty">Loading saved alerts…</p>}
        {!loading && combos.length === 0 && (
          <div className="combo-empty-state panel">
            <span className="combo-empty-icon"><BellRing size={19} /></span>
            <div className="combo-empty-copy">
              <b>No saved alerts yet</b>
              <p>Create an alert to track activity across your selected Traders, wallets, and coins.</p>
            </div>
            <button className="combo-create-alert-button" type="button" onClick={() => setShowForm(true)}>
              <Plus size={14} /> Create your first alert
            </button>
          </div>
        )}
        {combos.map((combo) => {
          const names = holderNames(combo);
          const emailEnabled = Boolean(combo.emailEnabled);
          const telegramEnabled = Boolean(combo.telegramEnabled);
          const hasSelectedDelivery = emailEnabled || telegramEnabled;
          const hasActiveDelivery = (emailEnabled && emailAvailable) || (telegramEnabled && telegramAvailable);
          return (
            <article className="combo-card panel" key={combo.id}>
              <header className="combo-card-header">
                <div>
                  <h3>{combo.name}</h3>
                  <span
                    className={`monitoring-status ${combo.evaluationStatus === 'indeterminate' ? 'monitoring-degraded' : combo.isActive ? 'monitoring-live' : ''}`}
                  >
                    {combo.evaluationStatus === 'indeterminate'
                      ? combo.freshness === 'stale'
                        ? `Stale holdings · last match ${combo.isActive ? 'active' : 'inactive'}`
                        : 'Waiting for supported holdings'
                      : combo.isActive
                        ? 'Active'
                        : 'Inactive'}
                  </span>
                </div>
                <div className="combo-alert-actions">
                  <button
                    className="combo-edit-alert-button"
                    type="button"
                    onClick={() => editCombo(combo)}
                    disabled={busy}
                    aria-label={`Edit alert ${combo.name}`}
                  >
                    <Pencil size={14} /> Edit alert
                  </button>
                  <button
                    className="combo-delete-alert-button"
                    type="button"
                    onClick={() => void deleteCombo(combo)}
                    disabled={busy}
                    aria-label={`Delete alert ${combo.name}`}
                  >
                    <Trash2 size={14} /> Delete alert
                  </button>
                </div>
              </header>
              <div className="combo-alert-preview">
                <div className="combo-alert-preview-group">
                  <span className="combo-alert-preview-label">TRADERS</span>
                  <div className="combo-alert-preview-items">
                    {combo.people.map(({ person }) => (
                      <span className="combo-alert-preview-chip" key={person.id}>{person.name}</span>
                    ))}
                    {combo.wallets.length > 0 && (
                      <span className="combo-alert-preview-chip">
                        {combo.wallets.length} standalone {combo.wallets.length === 1 ? 'wallet' : 'wallets'}
                      </span>
                    )}
                    {!combo.people.length && !combo.wallets.length && <span className="catalog-empty">No holders selected</span>}
                  </div>
                </div>
                <div className="combo-alert-preview-group">
                  <span className="combo-alert-preview-label">COINS</span>
                  <div className="combo-alert-preview-items">
                    {combo.coins.map(({ coin }) => (
                      <span className="combo-alert-preview-chip" key={coin.id}>{displayCoinLabel(coin)}</span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="combo-alert-parameters">
                  <div className="combo-alert-criteria">
                    <div>
                      <small>Holder match</small>
                      <b>{combo.holderThresholdMode === 'k_of_n'
                        ? `${combo.holderThresholdK} of ${combo.people.length + combo.wallets.length}`
                        : combo.holderThresholdMode === 'any' ? 'Any selected' : 'All selected'}</b>
                    </div>
                    <div>
                      <small>Coin match</small>
                      <b>{combo.coinThresholdMode === 'k_of_n'
                        ? `${combo.coinThresholdK} of ${combo.coins.length}`
                        : combo.coinThresholdMode === 'any' ? 'Any selected' : 'All selected'}</b>
                    </div>
                    <div>
                      <small>Qualifying notices</small>
                      <b>{notificationFrequencyLabel(
                        combo.notificationFrequency,
                        combo.notificationLimit,
                        checkIntervalMs,
                      )}</b>
                    </div>
                  </div>
                  <p className="combo-count-summary">
                    {combo.evaluationStatus === 'indeterminate'
                      ? combo.freshness === 'stale'
                        ? 'Wallet holdings are older than 15 minutes. Matching is unknown until fresh data arrives.'
                        : <>Fresh holdings aren’t available for every selected wallet yet, so this alert has not been evaluated. Check provider setup in <Link href="/settings">Settings</Link>.</>
                      : <>
                          {combo.matchedCoinCount} of {combo.coins.length} selected coins meet the holder threshold.
                          {combo.lastFreshObservationAt && <> Last updated {new Date(combo.lastFreshObservationAt).toLocaleString()}.</>}
                        </>}
                  </p>
                  {combo.matchCounts?.length ? (
                    <ul className="combo-match-list">
                      {combo.matchCounts.map((match) => {
                        const coin = combo.coins.find(({ coin: item }) => item.id === match.coinId)?.coin;
                        return <li key={match.coinId}>{coin ? displayCoinLabel(coin) : 'Selected coin'}: {match.matchedHolders}/{match.requiredHolders} holders</li>;
                      })}
                    </ul>
                  ) : null}
              </div>
              <section className="combo-delivery-panel" aria-label={`Notification channels for ${combo.name}`}>
                <div className="combo-delivery-heading">
                  <b>Notifications</b>
                  {hasActiveDelivery ? (
                    <span className="combo-delivery-active">
                      Active: {[emailEnabled && emailAvailable ? 'Email' : null, telegramEnabled && telegramAvailable ? 'Telegram' : null].filter(Boolean).join(' · ')}
                    </span>
                  ) : (
                    <span className="combo-delivery-warning"><TriangleAlert size={14} />
                      {hasSelectedDelivery ? 'Selected channel unavailable' : 'No channels selected'}
                    </span>
                  )}
                </div>
                {!hasSelectedDelivery && (
                  <div className="combo-no-channel-alert" role="status">
                    <span className="combo-no-channel-icon"><TriangleAlert size={18} /></span>
                    <span className="combo-no-channel-copy">
                      <b>No notification channel configured</b>
                      <small>This alert can still match, but it won’t send you a notification. Turn on Email or Telegram below.</small>
                    </span>
                  </div>
                )}
                <div className="combo-delivery-controls">
                  <label className={!emailAvailable || deliveryReadiness.loading ? 'is-disabled' : ''}>
                    <input
                      type="checkbox"
                      aria-label={`Email alerts for ${combo.name}`}
                      checked={emailEnabled}
                      disabled={busy || deliveryReadiness.loading || !emailAvailable}
                      onChange={(event) => void updateComboDelivery(combo, 'email', event.target.checked)}
                    />
                    Email
                  </label>
                  <label className={!telegramAvailable || deliveryReadiness.loading ? 'is-disabled' : ''}>
                    <input
                      type="checkbox"
                      aria-label={`Telegram alerts for ${combo.name}`}
                      checked={telegramEnabled}
                      disabled={busy || deliveryReadiness.loading || !telegramAvailable}
                      onChange={(event) => void updateComboDelivery(combo, 'telegram', event.target.checked)}
                    />
                    Telegram
                  </label>
                </div>
                {deliveryReadiness.loading ? (
                  <p className="combo-delivery-reason">Checking notification setup…</p>
                ) : deliveryReadiness.error ? (
                  <p className="combo-delivery-reason">Could not verify notification setup. Review <Link href="/settings">Settings</Link>.</p>
                ) : (
                  <div className="combo-delivery-reasons">
                    {!emailAvailable && (
                      <p className="combo-delivery-reason">
                        Email is disabled. {!deliveryReadiness.emailVerified
                          ? <>Verify your contact email in <Link href="/settings">Settings</Link>.</>
                          : <>Email delivery is not configured; see <Link href="/settings">Settings</Link>.</>}
                      </p>
                    )}
                    {!telegramAvailable && (
                      <p className="combo-delivery-reason">
                        Telegram is disabled. {!deliveryReadiness.telegramLinked
                          ? <>Link Telegram in <Link href="/settings">Settings</Link>.</>
                          : <>Telegram delivery is not configured; see <Link href="/settings">Settings</Link>.</>}
                      </p>
                    )}
                  </div>
                )}
              </section>
              <div className="combo-history">
                <b>Recent history</b>
                {combo.events.length ? (
                  <ul>
                    {combo.events.slice(0, 10).map((event) => (
                      <li key={event.id}>
                        <span>{comboEventLabel(event, names, combo)}</span>
                        <time dateTime={event.occurredAt ?? event.createdAt}>
                          {new Date(
                            event.occurredAt ?? event.createdAt,
                          ).toLocaleString()}
                        </time>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="catalog-empty">
                    No qualification or activity events yet.
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </section>
  );
}
