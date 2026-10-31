'use client';

import React, { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';

type Network = 'solana' | 'robinhood';
type ThresholdMode = 'any' | 'all' | 'k_of_n';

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
  type: 'qualified' | 'reactivated' | 'activity' | 'deactivated';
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
  people: Array<{ person: Pick<PersonRecord, 'id' | 'name'> }>;
  wallets: Array<{ wallet: WalletRecord }>;
  coins: Array<{ coin: CoinRecord }>;
  events: ComboEvent[];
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
  if (!csrfResponse.ok) throw new Error('Sign in before changing combos.');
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

function comboEventLabel(
  event: ComboEvent,
  holderNames: Map<string, string>,
  combo: ComboRecord,
) {
  const matchedCoinCount = Number(event.payload.matchedCoinCount ?? 0);
  if (event.type === 'qualified')
    return `Combo qualified · ${matchedCoinCount}/${combo.coins.length} coins`;
  if (event.type === 'reactivated')
    return `Combo reactivated · ${matchedCoinCount}/${combo.coins.length} coins`;
  if (event.type === 'deactivated')
    return `Combo deactivated · ${matchedCoinCount}/${combo.coins.length} coins qualify`;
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
  const [name, setName] = useState('');
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [walletIds, setWalletIds] = useState<string[]>([]);
  const [coinIds, setCoinIds] = useState<string[]>([]);
  const [holderMode, setHolderMode] = useState<ThresholdMode>('any');
  const [holderK, setHolderK] = useState('1');
  const [coinMode, setCoinMode] = useState<ThresholdMode>('any');
  const [coinK, setCoinK] = useState('1');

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
      };
      setCatalog({ ...emptyCatalog, ...catalogPayload.data });
      setCombos(combosPayload.data);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not load combos.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function resetForm() {
    setEditingId(null);
    setName('');
    setPersonIds([]);
    setWalletIds([]);
    setCoinIds([]);
    setHolderMode('any');
    setHolderK('1');
    setCoinMode('any');
    setCoinK('1');
  }

  function editCombo(combo: ComboRecord) {
    setEditingId(combo.id);
    setName(combo.name);
    setPersonIds(combo.people.map(({ person }) => person.id));
    setWalletIds(combo.wallets.map(({ wallet }) => wallet.id));
    setCoinIds(combo.coins.map(({ coin }) => coin.id));
    setHolderMode(combo.holderThresholdMode);
    setHolderK(String(combo.holderThresholdK ?? 1));
    setCoinMode(combo.coinThresholdMode);
    setCoinK(String(combo.coinThresholdK ?? 1));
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
    };
    try {
      await mutateCombo(
        editingId
          ? `/backend/api/v1/watchlist/combos/${editingId}`
          : '/backend/api/v1/watchlist/combos',
        editingId ? 'PATCH' : 'POST',
        body,
      );
      setMessage(editingId ? 'Combo updated.' : 'Combo created.');
      resetForm();
      await load();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Combo update failed.',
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
      setMessage('Combo deleted.');
      await load();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not delete combo.',
      );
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

  return (
    <section className="combo-workspace" aria-busy={busy || loading}>
      <header className="catalog-section-heading">
        <div>
          <h2>Combo watchlists</h2>
          <span>Combine HOLDERS and COINS with independent thresholds.</span>
        </div>
        <button
          className="subtle-button"
          type="button"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </header>

      {message && (
        <p className="catalog-message" role="status">
          {message}
        </p>
      )}

      <form
        className="combo-form panel"
        onSubmit={(event) => void submit(event)}
      >
        <header className="catalog-section-heading">
          <h3>{editingId ? 'Edit combo' : 'Create a combo'}</h3>
          {editingId && (
            <button className="subtle-button" type="button" onClick={resetForm}>
              <X size={14} /> Cancel edit
            </button>
          )}
        </header>
        <label className="combo-name-field">
          Combo name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={64}
            required
          />
        </label>

        <div className="combo-selectors">
          <fieldset className="combo-selector">
            <legend>HOLDERS</legend>
            <p>Select private people and/or standalone wallets.</p>
            {catalog.people.map((person) => (
              <label key={person.id} className="combo-option">
                <input
                  type="checkbox"
                  checked={personIds.includes(person.id)}
                  onChange={() => toggle(person.id, personIds, setPersonIds)}
                />
                <span>
                  {person.name}{' '}
                  <small>
                    Person grouping · {person.wallets.length} wallet(s)
                  </small>
                </span>
              </label>
            ))}
            {catalog.wallets.map((wallet) => (
              <label key={wallet.id} className="combo-option">
                <input
                  type="checkbox"
                  checked={walletIds.includes(wallet.id)}
                  onChange={() => toggle(wallet.id, walletIds, setWalletIds)}
                />
                <span>
                  {wallet.label ?? wallet.address}{' '}
                  <small>
                    {networkName(wallet.network)} · standalone wallet
                  </small>
                </span>
              </label>
            ))}
            {!catalog.people.length && !catalog.wallets.length && (
              <span className="catalog-empty">
                Add people or standalone wallets in your watchlist first.
              </span>
            )}
          </fieldset>

          <fieldset className="combo-selector">
            <legend>COINS</legend>
            <p>Select saved coins to monitor.</p>
            {catalog.coins.map((coin) => (
              <label key={coin.id} className="combo-option">
                <input
                  type="checkbox"
                  checked={coinIds.includes(coin.id)}
                  onChange={() => toggle(coin.id, coinIds, setCoinIds)}
                />
                <span>
                  {displayCoinLabel(coin)}{' '}
                  <small>{networkName(coin.network)}</small>
                </span>
              </label>
            ))}
            {!catalog.coins.length && (
              <span className="catalog-empty">
                Save a coin in your watchlist first.
              </span>
            )}
          </fieldset>
        </div>

        <div className="combo-thresholds">
          <label>
            Holder threshold
            <select
              value={holderMode}
              onChange={(event) =>
                setHolderMode(event.target.value as ThresholdMode)
              }
            >
              <option value="any">ANY selected holder</option>
              <option value="all">ALL selected holders</option>
              <option value="k_of_n">K of selected holders</option>
            </select>
          </label>
          {holderMode === 'k_of_n' && (
            <label>
              Holder K
              <input
                type="number"
                min={1}
                max={personIds.length + walletIds.length}
                value={holderK}
                onChange={(event) => setHolderK(event.target.value)}
              />
            </label>
          )}
          <label>
            Coin threshold
            <select
              value={coinMode}
              onChange={(event) =>
                setCoinMode(event.target.value as ThresholdMode)
              }
            >
              <option value="any">ANY selected coin</option>
              <option value="all">ALL selected coins</option>
              <option value="k_of_n">K of selected coins</option>
            </select>
          </label>
          {coinMode === 'k_of_n' && (
            <label>
              Coin K
              <input
                type="number"
                min={1}
                max={coinIds.length}
                value={coinK}
                onChange={(event) => setCoinK(event.target.value)}
              />
            </label>
          )}
        </div>
        <p className="catalog-private-note">
          A person counts once per coin, using only wallets on that coin’s
          network. Stale holdings make the result indeterminate.
        </p>
        <div className="catalog-actions">
          <button
            className="primary-button"
            type="submit"
            disabled={busy || loading}
          >
            <Plus size={14} /> {editingId ? 'Save combo' : 'Create combo'}
          </button>
          {editingId && (
            <button className="subtle-button" type="button" onClick={resetForm}>
              Cancel
            </button>
          )}
        </div>
      </form>

      <section className="combo-list" aria-label="Your combos">
        {loading && <p className="catalog-empty">Loading combos…</p>}
        {!loading && combos.length === 0 && (
          <p className="catalog-empty">No combo watchlists yet.</p>
        )}
        {combos.map((combo) => {
          const names = holderNames(combo);
          return (
            <article className="combo-card panel" key={combo.id}>
              <header className="combo-card-header">
                <div>
                  <h3>{combo.name}</h3>
                  <span
                    className={`monitoring-status ${combo.evaluationStatus === 'indeterminate' ? 'monitoring-degraded' : combo.isActive ? 'monitoring-live' : ''}`}
                  >
                    {combo.evaluationStatus === 'indeterminate'
                      ? `Indeterminate · last known ${combo.isActive ? 'active' : 'inactive'}`
                      : combo.isActive
                        ? 'Active'
                        : 'Inactive'}
                  </span>
                </div>
                <div className="catalog-actions">
                  <button
                    className="subtle-button"
                    type="button"
                    onClick={() => editCombo(combo)}
                    disabled={busy}
                    aria-label={`Edit ${combo.name}`}
                  >
                    <Pencil size={14} /> Edit
                  </button>
                  <button
                    className="subtle-button danger-text"
                    type="button"
                    onClick={() => void deleteCombo(combo)}
                    disabled={busy}
                    aria-label={`Delete ${combo.name}`}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                </div>
              </header>
              <p className="combo-threshold-summary">
                HOLDERS:{' '}
                {combo.holderThresholdMode === 'k_of_n'
                  ? `${combo.holderThresholdK} of ${combo.people.length + combo.wallets.length}`
                  : combo.holderThresholdMode.toUpperCase()}{' '}
                · COINS:{' '}
                {combo.coinThresholdMode === 'k_of_n'
                  ? `${combo.coinThresholdK} of ${combo.coins.length}`
                  : combo.coinThresholdMode.toUpperCase()}
              </p>
              <p className="combo-count-summary">
                {combo.evaluationStatus === 'indeterminate'
                  ? 'Match counts are unavailable until holdings are fresh.'
                  : `${combo.matchedCoinCount} of ${combo.coins.length} selected coin(s) meet the holder threshold.`}{' '}
                Freshness: {combo.freshness}.
                {combo.lastFreshObservationAt && (
                  <>
                    {' '}
                    Last fresh holdings:{' '}
                    {new Date(combo.lastFreshObservationAt).toLocaleString()}.
                  </>
                )}
              </p>
              {combo.matchCounts?.length ? (
                <ul className="combo-match-list">
                  {combo.matchCounts.map((match) => {
                    const coin = combo.coins.find(
                      ({ coin: item }) => item.id === match.coinId,
                    )?.coin;
                    return (
                      <li key={match.coinId}>
                        {coin ? displayCoinLabel(coin) : 'Selected coin'}:{' '}
                        {match.matchedHolders}/{match.requiredHolders} holders
                      </li>
                    );
                  })}
                </ul>
              ) : null}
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
