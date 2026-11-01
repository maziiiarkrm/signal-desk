'use client';

import React, { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Trash2, UserRound, Wallet } from 'lucide-react';

type Network = 'solana' | 'robinhood';
type ApiState = 'loading' | 'ready' | 'error';

type WalletRecord = {
  id: string;
  network: Network;
  address: string;
  label: string | null;
  personId: string | null;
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
  alias: string | null;
  metadataName: string | null;
  metadataSymbol: string | null;
  metadataSource: string | null;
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

type MonitoringStatus = {
  network: Network;
  provider: string;
  status: string;
  capabilities: { holdings: string; trades: string };
  walletCount: number;
  coinCount: number;
  lastSuccessfulSyncAt: string | null;
};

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

async function mutateCatalog(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
) {
  const csrfResponse = await fetch('/backend/api/v1/auth/csrf');
  if (!csrfResponse.ok)
    throw new Error('Sign in before changing your watchlist.');
  const csrfPayload = (await csrfResponse.json()) as {
    data?: { csrfToken?: string };
  };
  const csrfToken = csrfPayload.data?.csrfToken;
  if (!csrfToken)
    throw new Error('Could not verify the request. Sign in again.');
  const response = await fetch(path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(await readError(response));
}

function networkLabel(network: Network) {
  return network === 'solana' ? 'Solana' : 'Robinhood Chain';
}

function shortAddress(address: string) {
  return address.length > 20
    ? `${address.slice(0, 8)}…${address.slice(-6)}`
    : address;
}

function NetworkSelect({
  value,
  onChange,
  required = true,
  includePrompt = false,
}: {
  value: Network | '';
  onChange: (value: Network | '') => void;
  required?: boolean;
  includePrompt?: boolean;
}) {
  return (
    <select
      aria-label="Chain"
      value={value}
      required={required}
      onChange={(event) => onChange(event.target.value as Network | '')}
    >
      {includePrompt && <option value="">Confirm chain…</option>}
      <option value="solana">Solana</option>
      <option value="robinhood">Robinhood Chain</option>
    </select>
  );
}

export function WatchlistCatalog() {
  const [catalog, setCatalog] = useState<Catalog>(emptyCatalog);
  const [monitoring, setMonitoring] = useState<MonitoringStatus[]>([]);
  const [state, setState] = useState<ApiState>('loading');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const loadCatalog = useCallback(async () => {
    setState('loading');
    void fetch('/backend/api/v1/watchlist/monitoring')
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { data: MonitoringStatus[] };
      })
      .then((payload) => setMonitoring(payload?.data ?? []))
      .catch(() => setMonitoring([]));
    try {
      const response = await fetch('/backend/api/v1/watchlist/catalog');
      if (!response.ok) throw new Error(await readError(response));
      const payload = (await response.json()) as { data: Catalog };
      setCatalog({ ...emptyCatalog, ...payload.data });
      setState('ready');
    } catch (error) {
      setState('error');
      setMessage(
        error instanceof Error ? error.message : 'Could not load watchlist.',
      );
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  async function submitMutation(
    event: FormEvent<HTMLFormElement>,
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body: unknown,
    success: string,
  ) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await mutateCatalog(path, method, body);
      setMessage(success);
      await loadCatalog();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Watchlist update failed.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function runMutation(
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body: unknown,
    success: string,
  ) {
    setBusy(true);
    setMessage('');
    try {
      await mutateCatalog(path, method, body);
      setMessage(success);
      await loadCatalog();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Watchlist update failed.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="catalog-workspace" aria-busy={busy || state === 'loading'}>
      {message && (
        <p className="catalog-message" role="status">
          {message}
        </p>
      )}
      {state === 'ready' && <MonitoringSection statuses={monitoring} />}
      {state === 'loading' ? (
        <section className="panel" role="status">
          Loading your private watchlist…
        </section>
      ) : state === 'error' ? (
        <section className="panel request-state error-state" role="alert">
          <b>Could not load your watchlist</b>
          <p>{message}</p>
          <button
            type="button"
            className="subtle-button"
            onClick={() => void loadCatalog()}
          >
            Retry
          </button>
        </section>
      ) : (
        <>
          <section className="catalog-forms">
            <PersonCreateForm
              disabled={busy}
              onSubmit={(event, body) =>
                submitMutation(
                  event,
                  '/backend/api/v1/watchlist/people',
                  'POST',
                  body,
                  'Trader added.',
                )
              }
            />
            <WalletCreateForm
              disabled={busy}
              onSubmit={(event, body) =>
                submitMutation(
                  event,
                  '/backend/api/v1/watchlist/wallets',
                  'POST',
                  body,
                  'Wallet added.',
                )
              }
            />
            <CoinCreateForm
              disabled={busy}
              onSubmit={(event, body) =>
                submitMutation(
                  event,
                  '/backend/api/v1/watchlist/coins',
                  'POST',
                  body,
                  'Coin saved. Metadata may take a moment or remain unresolved.',
                )
              }
            />
          </section>

          <section className="catalog-section">
            <header className="catalog-section-heading">
              <div>
                <UserRound size={18} />
                <h2>Traders</h2>
              </div>
              <span>Private trader entries; identities are not verified</span>
            </header>
            {catalog.people.length === 0 ? (
              <p className="catalog-empty">
                No traders yet. Wallets added from Lookup appear here with their
                selected chain and name.
              </p>
            ) : (
              <div className="catalog-grid">
                {catalog.people.map((person) => (
                  <PersonCard
                    key={person.id}
                    person={person}
                    busy={busy}
                    onRename={(event, name) =>
                      submitMutation(
                        event,
                        `/backend/api/v1/watchlist/people/${person.id}`,
                        'PATCH',
                        { name },
                        'Trader renamed.',
                      )
                    }
                    onDelete={(event, walletLabels) =>
                      submitMutation(
                        event,
                        `/backend/api/v1/watchlist/people/${person.id}`,
                        'DELETE',
                        { walletLabels },
                        'Trader removed; wallets are standalone again.',
                      )
                    }
                    onDetach={(event, walletId, label) =>
                      submitMutation(
                        event,
                        `/backend/api/v1/watchlist/wallets/${walletId}`,
                        'PATCH',
                        { personId: null, label },
                        'Wallet detached.',
                      )
                    }
                  />
                ))}
              </div>
            )}
          </section>

          <section className="catalog-section">
            <header className="catalog-section-heading">
              <div>
                <Wallet size={18} />
                <h2>Standalone wallets</h2>
              </div>
              <span>A wallet assigned to a trader uses that trader’s name</span>
            </header>
            {catalog.wallets.length === 0 ? (
              <p className="catalog-empty">No standalone wallets.</p>
            ) : (
              <div className="catalog-grid">
                {catalog.wallets.map((wallet) => (
                  <StandaloneWalletCard
                    key={wallet.id}
                    wallet={wallet}
                    people={catalog.people}
                    busy={busy}
                    onUpdate={(event, body) =>
                      submitMutation(
                        event,
                        `/backend/api/v1/watchlist/wallets/${wallet.id}`,
                        'PATCH',
                        body,
                        'Wallet updated.',
                      )
                    }
                    onDelete={() =>
                      void runMutation(
                        `/backend/api/v1/watchlist/wallets/${wallet.id}`,
                        'DELETE',
                        undefined,
                        'Wallet removed.',
                      )
                    }
                  />
                ))}
              </div>
            )}
          </section>

          <section className="catalog-section">
            <header className="catalog-section-heading">
              <div>
                <span className="catalog-coin-mark">◈</span>
                <h2>Coins</h2>
              </div>
              <span>Network + contract/mint address is the identifier</span>
            </header>
            {catalog.coins.length === 0 ? (
              <p className="catalog-empty">No coins saved.</p>
            ) : (
              <div className="catalog-grid">
                {catalog.coins.map((coin) => (
                  <CoinCard
                    key={coin.id}
                    coin={coin}
                    busy={busy}
                    onUpdate={(event, alias) =>
                      submitMutation(
                        event,
                        `/backend/api/v1/watchlist/coins/${coin.id}`,
                        'PATCH',
                        { alias },
                        'Coin alias updated.',
                      )
                    }
                    onRefresh={() =>
                      void runMutation(
                        `/backend/api/v1/watchlist/coins/${coin.id}/refresh-metadata`,
                        'POST',
                        {},
                        'Metadata refreshed.',
                      )
                    }
                    onDelete={() =>
                      void runMutation(
                        `/backend/api/v1/watchlist/coins/${coin.id}`,
                        'DELETE',
                        undefined,
                        'Coin removed.',
                      )
                    }
                  />
                ))}
              </div>
            )}
          </section>

          {catalog.legacyWallets.length > 0 && (
            <LegacyWalletSection
              entries={catalog.legacyWallets}
              busy={busy}
              onConvert={(event, entryId, body) =>
                submitMutation(
                  event,
                  `/backend/api/v1/watchlist/legacy-wallets/${entryId}/convert`,
                  'POST',
                  body,
                  'Legacy wallet converted.',
                )
              }
              onRemove={(entryId) =>
                void runMutation(
                  `/backend/api/v1/watchlist/${entryId}`,
                  'DELETE',
                  undefined,
                  'Legacy wallet removed.',
                )
              }
            />
          )}

          {catalog.existingEntries.length > 0 && (
            <section className="catalog-section">
              <header className="catalog-section-heading">
                <div>
                  <h2>Other existing watchlist items</h2>
                </div>
                <span>Preserved from the previous watchlist</span>
              </header>
              <div className="catalog-grid">
                {catalog.existingEntries.map((entry) => (
                  <article className="panel catalog-card" key={entry.id}>
                    <div>
                      <b>{entry.label || entry.subject}</b>
                      <small>{entry.kind}</small>
                    </div>
                    <button
                      type="button"
                      className="text-button"
                      disabled={busy}
                      onClick={() =>
                        void runMutation(
                          `/backend/api/v1/watchlist/${entry.id}`,
                          'DELETE',
                          undefined,
                          'Watchlist item removed.',
                        )
                      }
                    >
                      Remove
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function MonitoringSection({ statuses }: { statuses: MonitoringStatus[] }) {
  if (!statuses.length) return null;
  return (
    <section
      className="panel catalog-monitoring"
      aria-label="Chain monitoring status"
    >
      <div className="catalog-monitoring-heading">
        <b>Scheduled chain checks</b>
        <small>
          Target interval: 5 minutes · availability depends on provider coverage
        </small>
      </div>
      <div className="catalog-monitoring-grid">
        {statuses.map((item) => (
          <article key={item.network} className="catalog-monitoring-network">
            <div className="catalog-card-title">
              <b>{networkLabel(item.network)}</b>
              <span className={`monitoring-status monitoring-${item.status}`}>
                {item.status.replaceAll('-', ' ')}
              </span>
            </div>
            <small>
              {item.walletCount} wallets · {item.coinCount} coins ·{' '}
              {item.provider}
            </small>
            <small>
              Holdings: {item.capabilities.holdings} · swaps:{' '}
              {item.capabilities.trades}
            </small>
            <small>
              Last successful check:{' '}
              {item.lastSuccessfulSyncAt
                ? new Date(item.lastSuccessfulSyncAt).toLocaleString()
                : 'not yet observed'}
            </small>
            {item.status === 'unconfigured' && (
              <small>
                Configure server-side{' '}
                {item.network === 'solana'
                  ? 'HELIUS_API_KEY'
                  : 'BITQUERY_API_TOKEN and ROBINHOOD_RPC_URL'}
                .
              </small>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function PersonCreateForm({
  disabled,
  onSubmit,
}: {
  disabled: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>, body: unknown) => void;
}) {
  const [name, setName] = useState('');
  return (
    <form
      className="panel catalog-form"
      onSubmit={(event) => {
        onSubmit(event, { name });
        setName('');
      }}
    >
      <h2>Add a trader</h2>
      <p>Create a private trader entry and group their wallets.</p>
      <label>
        Trader name
        <input
          aria-label="Trader name"
          required
          maxLength={64}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button className="subtle-button" type="submit" disabled={disabled}>
        Create trader
      </button>
    </form>
  );
}

function WalletCreateForm({
  disabled,
  onSubmit,
}: {
  disabled: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>, body: unknown) => void;
}) {
  const [network, setNetwork] = useState<Network | ''>('solana');
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  return (
    <form
      className="panel catalog-form"
      onSubmit={(event) => {
        onSubmit(event, { network, address, label });
        setAddress('');
        setLabel('');
      }}
    >
      <h2>Add a standalone wallet</h2>
      <p>Choose its network and give it a name.</p>
      <label>
        Network
        <NetworkSelect value={network} onChange={setNetwork} />
      </label>
      <label>
        Address
        <input
          aria-label="Wallet address"
          required
          maxLength={128}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
      </label>
      <label>
        Name
        <input
          aria-label="Wallet name"
          required
          maxLength={64}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
      </label>
      <button className="subtle-button" type="submit" disabled={disabled}>
        Add wallet
      </button>
    </form>
  );
}

function CoinCreateForm({
  disabled,
  onSubmit,
}: {
  disabled: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>, body: unknown) => void;
}) {
  const [network, setNetwork] = useState<Network | ''>('solana');
  const [address, setAddress] = useState('');
  const [alias, setAlias] = useState('');
  return (
    <form
      className="panel catalog-form"
      onSubmit={(event) => {
        onSubmit(event, {
          network,
          address,
          ...(alias.trim() ? { alias } : {}),
        });
        setAddress('');
        setAlias('');
      }}
    >
      <h2>Add a coin</h2>
      <p>
        Metadata is resolved when available; the address remains the identifier.
      </p>
      <label>
        Network
        <NetworkSelect value={network} onChange={setNetwork} />
      </label>
      <label>
        Contract / mint address
        <input
          aria-label="Coin address"
          required
          maxLength={128}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
      </label>
      <label>
        Private alias (optional)
        <input
          aria-label="Coin alias"
          maxLength={64}
          value={alias}
          onChange={(event) => setAlias(event.target.value)}
        />
      </label>
      <button className="subtle-button" type="submit" disabled={disabled}>
        Save coin
      </button>
    </form>
  );
}

function PersonCard({
  person,
  busy,
  onRename,
  onDelete,
  onDetach,
}: {
  person: PersonRecord;
  busy: boolean;
  onRename: (event: FormEvent<HTMLFormElement>, name: string) => void;
  onDelete: (
    event: FormEvent<HTMLFormElement>,
    labels: Record<string, string>,
  ) => void;
  onDetach: (
    event: FormEvent<HTMLFormElement>,
    walletId: string,
    label: string,
  ) => void;
}) {
  const [name, setName] = useState(person.name);
  const [deleting, setDeleting] = useState(false);
  const [labels, setLabels] = useState<Record<string, string>>({});
  return (
    <article className="panel catalog-card catalog-person-card">
      <form onSubmit={(event) => onRename(event, name)}>
        <label>
          Trader name
          <input
            aria-label={`Rename ${person.name}`}
            required
            maxLength={64}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button className="text-button" type="submit" disabled={busy}>
          Save name
        </button>
      </form>
      <p className="catalog-private-note">
        Trader entry · identity not verified
      </p>
      {person.wallets.length === 0 ? (
        <p className="catalog-empty">No wallets attached.</p>
      ) : (
        <ul className="catalog-wallet-list">
          {person.wallets.map((wallet) => (
            <li key={wallet.id}>
              <div>
                <small>{networkLabel(wallet.network)}</small>
                <code>{shortAddress(wallet.address)}</code>
              </div>
              <form
                onSubmit={(event) =>
                  onDetach(
                    event,
                    wallet.id,
                    String(
                      new FormData(event.currentTarget).get('label') ?? '',
                    ),
                  )
                }
              >
                <input
                  aria-label={`New label for ${shortAddress(wallet.address)}`}
                  name="label"
                  required
                  maxLength={64}
                  placeholder="New standalone label"
                />
                <button className="text-button" type="submit" disabled={busy}>
                  Detach
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      {!deleting ? (
        <button
          className="text-button danger-text"
          type="button"
          disabled={busy}
          onClick={() => setDeleting(true)}
        >
          Delete trader
        </button>
      ) : (
        <form
          className="catalog-delete-form"
          onSubmit={(event) => onDelete(event, labels)}
        >
          <b>Give each attached wallet a new standalone name</b>
          {person.wallets.map((wallet) => (
            <label key={wallet.id}>
              {networkLabel(wallet.network)} · {shortAddress(wallet.address)}
              <input
                required
                maxLength={64}
                value={labels[wallet.id] ?? ''}
                onChange={(event) =>
                  setLabels({ ...labels, [wallet.id]: event.target.value })
                }
              />
            </label>
          ))}
          <div className="catalog-actions">
            <button className="subtle-button" type="submit" disabled={busy}>
              Delete and detach
            </button>
            <button
              className="text-button"
              type="button"
              onClick={() => setDeleting(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </article>
  );
}

function StandaloneWalletCard({
  wallet,
  people,
  busy,
  onUpdate,
  onDelete,
}: {
  wallet: WalletRecord;
  people: PersonRecord[];
  busy: boolean;
  onUpdate: (event: FormEvent<HTMLFormElement>, body: unknown) => void;
  onDelete: () => void;
}) {
  const [label, setLabel] = useState(wallet.label ?? '');
  const [personId, setPersonId] = useState('');
  return (
    <article className="panel catalog-card">
      <div className="catalog-card-title">
        <b>{wallet.label}</b>
        <span className="chain-badge">{networkLabel(wallet.network)}</span>
      </div>
      <code>{shortAddress(wallet.address)}</code>
      <form onSubmit={(event) => onUpdate(event, { label })}>
        <label>
          Wallet name
          <input
            aria-label={`Wallet label ${wallet.label}`}
            required
            maxLength={64}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <button className="text-button" type="submit" disabled={busy}>
          Save label
        </button>
      </form>
      {people.length > 0 && (
        <form onSubmit={(event) => onUpdate(event, { personId })}>
          <label>
            Assign to trader
            <select
              aria-label={`Assign ${wallet.label} to trader`}
              required
              value={personId}
              onChange={(event) => setPersonId(event.target.value)}
            >
              <option value="">Choose a trader…</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="text-button"
            type="submit"
            disabled={busy || !personId}
          >
            Assign
          </button>
        </form>
      )}
      <button
        className="text-button danger-text"
        type="button"
        disabled={busy}
        onClick={onDelete}
      >
        <Trash2 size={14} /> Remove wallet
      </button>
    </article>
  );
}

function CoinCard({
  coin,
  busy,
  onUpdate,
  onRefresh,
  onDelete,
}: {
  coin: CoinRecord;
  busy: boolean;
  onUpdate: (event: FormEvent<HTMLFormElement>, alias: string | null) => void;
  onRefresh: () => void;
  onDelete: () => void;
}) {
  const [alias, setAlias] = useState(coin.alias ?? '');
  const title =
    coin.alias ||
    coin.metadataName ||
    coin.metadataSymbol ||
    'Metadata unresolved';
  return (
    <article className="panel catalog-card">
      <div className="catalog-card-title">
        <b>{title}</b>
        <span className="chain-badge">{networkLabel(coin.network)}</span>
      </div>
      <code>{shortAddress(coin.address)}</code>
      {coin.metadataStatus === 'resolved' ? (
        <small>
          Provider metadata
          {coin.metadataSymbol ? ` · ${coin.metadataSymbol}` : ''}
          {coin.metadataSource ? ` · ${coin.metadataSource}` : ''}
        </small>
      ) : (
        <small role="status">
          {coin.metadataStatus === 'unconfigured'
            ? 'Metadata provider not configured'
            : coin.metadataStatus === 'provider_error'
              ? 'Metadata lookup failed'
              : 'Token metadata unavailable'}
        </small>
      )}
      <form onSubmit={(event) => onUpdate(event, alias.trim() || null)}>
        <label>
          Private alias
          <input
            aria-label={`Alias for ${title}`}
            maxLength={64}
            value={alias}
            onChange={(event) => setAlias(event.target.value)}
          />
        </label>
        <button className="text-button" type="submit" disabled={busy}>
          Save alias
        </button>
      </form>
      <div className="catalog-actions">
        <button
          className="text-button"
          type="button"
          disabled={busy}
          onClick={onRefresh}
        >
          <RefreshCw size={14} /> Refresh metadata
        </button>
        <button
          className="text-button danger-text"
          type="button"
          disabled={busy}
          onClick={onDelete}
        >
          Remove
        </button>
      </div>
    </article>
  );
}

function LegacyWalletSection({
  entries,
  busy,
  onConvert,
  onRemove,
}: {
  entries: LegacyRecord[];
  busy: boolean;
  onConvert: (
    event: FormEvent<HTMLFormElement>,
    entryId: string,
    body: unknown,
  ) => void;
  onRemove: (entryId: string) => void;
}) {
  return (
    <section className="catalog-section">
      <header className="catalog-section-heading">
        <div>
          <h2>Wallets from the previous watchlist</h2>
        </div>
        <span>
          The old records did not save a reliable chain; confirm it to convert
        </span>
      </header>
      <div className="catalog-grid">
        {entries.map((entry) => (
          <LegacyWalletCard
            key={entry.id}
            entry={entry}
            busy={busy}
            onConvert={onConvert}
            onRemove={onRemove}
          />
        ))}
      </div>
    </section>
  );
}

function LegacyWalletCard({
  entry,
  busy,
  onConvert,
  onRemove,
}: {
  entry: LegacyRecord;
  busy: boolean;
  onConvert: (
    event: FormEvent<HTMLFormElement>,
    entryId: string,
    body: unknown,
  ) => void;
  onRemove: (entryId: string) => void;
}) {
  const [network, setNetwork] = useState<Network | ''>('');
  const [label, setLabel] = useState('');
  return (
    <article className="panel catalog-card">
      <b>{entry.label || shortAddress(entry.subject)}</b>
      <code>{shortAddress(entry.subject)}</code>
      <form
        onSubmit={(event) => onConvert(event, entry.id, { network, label })}
      >
        <label>
          Confirm network
          <NetworkSelect value={network} onChange={setNetwork} includePrompt />
        </label>
        <label>
          New wallet name
          <input
            aria-label={`New name for ${shortAddress(entry.subject)}`}
            required
            maxLength={64}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <button
          className="subtle-button"
          type="submit"
          disabled={busy || !network}
        >
          Convert wallet
        </button>
      </form>
      <button
        className="text-button danger-text"
        type="button"
        disabled={busy}
        onClick={() => onRemove(entry.id)}
      >
        Remove legacy entry
      </button>
    </article>
  );
}
