'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { ComboWatchlists } from './combo-watchlists';
import { TraderAvatar } from './trader-avatar';
import { CoinIcon } from './coin-icon';
import { TraderOverlapAlerts } from './trader-overlap-alerts';

type AlertRecord = {
  id: string;
  platform: string;
  walletAddress: string | null;
  tokenAddress: string;
  side: string;
  occurredAt: string;
  readAt: string | null;
  payload: unknown;
};

type ComboEventRecord = {
  id: string;
  type: string;
  occurredAt: string | null;
  createdAt: string;
  payload: unknown;
  combo: { name: string };
};

type HistoryEntry = {
  key: string;
  title: string;
  label: string;
  description: string;
  occurredAt: string;
  readAt: string | null;
  alert: AlertRecord | null;
  avatars: Array<{ name: string; url: string }>;
  coins: Array<{ name: string; url: string | null }>;
};

type HistoryCursors = { alerts: string | null; comboEvents: string | null };

type LoadState = 'loading' | 'ready' | 'error';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(payload: unknown, fallback: string) {
  if (
    isRecord(payload) &&
    isRecord(payload.error) &&
    typeof payload.error.message === 'string'
  )
    return payload.error.message;
  return fallback;
}

function isAlertRecord(value: unknown): value is AlertRecord {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.platform === 'string' &&
    typeof value.tokenAddress === 'string' &&
    typeof value.side === 'string' &&
    typeof value.occurredAt === 'string' &&
    (typeof value.walletAddress === 'string' || value.walletAddress === null) &&
    (typeof value.readAt === 'string' || value.readAt === null)
  );
}

function isComboEventRecord(value: unknown): value is ComboEventRecord {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.type === 'string' &&
    (typeof value.occurredAt === 'string' || value.occurredAt === null) &&
    typeof value.createdAt === 'string' &&
    isRecord(value.combo) &&
    typeof value.combo.name === 'string'
  );
}

function alertTitle(alert: AlertRecord) {
  const payload = isRecord(alert.payload) ? alert.payload : {};
  const token = isRecord(payload.token) ? payload.token : {};
  return typeof token.symbol === 'string' ? token.symbol : alert.tokenAddress;
}

function comboEventTitle(event: ComboEventRecord) {
  const labels: Record<string, string> = {
    qualified: 'Alert qualified',
    reactivated: 'Alert reactivated',
    qualification_reminder: 'Qualification reminder',
    deactivated: 'Alert deactivated',
    activity: 'Holder activity',
  };
  return `${labels[event.type] ?? 'Alert updated'} · ${event.combo.name}`;
}

function comboEventDescription(event: ComboEventRecord) {
  const payload = isRecord(event.payload) ? event.payload : {};
  const count = typeof payload.matchedCoinCount === 'number'
    ? `${payload.matchedCoinCount} qualifying ${payload.matchedCoinCount === 1 ? 'coin' : 'coins'}`
    : '';
  const matchedCoins = Array.isArray(payload.matchedCoins)
    ? payload.matchedCoins.filter(isRecord)
    : [];
  const coinSummaries = matchedCoins.map((coin) => {
    const name = typeof coin.coinName === 'string'
      ? coin.coinName
      : typeof coin.coinSymbol === 'string'
        ? coin.coinSymbol
        : 'Selected coin';
    const symbol = typeof coin.coinSymbol === 'string' && coin.coinSymbol !== name
      ? ` (${coin.coinSymbol})`
      : '';
    const holders = Array.isArray(coin.holders)
      ? [...new Set(coin.holders.filter(isRecord).flatMap((holder) =>
          typeof holder.holderName === 'string' ? [holder.holderName] : [],
        ))]
      : [];
    return `${name}${symbol}${holders.length ? ` · ${holders.join(', ')}` : ''}`;
  });
  if (count && coinSummaries.length) return `${count} · ${coinSummaries.join('  |  ')}`;
  if (count) return count;
  if (event.type === 'activity') return 'New activity matched this saved alert.';
  return 'Saved alert status changed.';
}

function toHistoryEntries(alertRows: unknown[], eventRows: unknown[]) {
  const entries: HistoryEntry[] = [
    ...alertRows.filter(isAlertRecord).map((alert) => ({
      key: `alert:${alert.id}`,
      title: `${alert.side} · ${alertTitle(alert)}`,
      label: alert.platform,
      description: alert.walletAddress
        ? `Wallet ${alert.walletAddress}`
        : alert.tokenAddress,
      occurredAt: alert.occurredAt,
      readAt: alert.readAt,
      alert,
      avatars: historyAvatars(alert.payload),
      coins: historyCoins(alert.payload, alertTitle(alert)),
    })),
    ...eventRows.filter(isComboEventRecord).map((event) => ({
      key: `combo-event:${event.id}`,
      title: comboEventTitle(event),
      label: 'Saved alert',
      description: comboEventDescription(event),
      occurredAt: event.occurredAt ?? event.createdAt,
      readAt: null,
      alert: null,
      avatars: historyAvatars(event.payload),
      coins: historyCoins(event.payload),
    })),
  ];
  return sortHistoryEntries(entries);
}

function historyAvatars(raw: unknown) {
  if (!isRecord(raw)) return [];
  const holders = Array.isArray(raw.matchedCoins)
    ? raw.matchedCoins.filter(isRecord).flatMap((coin) => Array.isArray(coin.holders) ? coin.holders.filter(isRecord) : [])
    : [raw];
  return [...new Map(holders.flatMap((holder) => {
    const name = holder.holderName ?? holder.holderLabel;
    const url = holder.holderAvatarUrl;
    return typeof name === 'string' && typeof url === 'string' ? [[`${name}:${url}`, { name, url }] as const] : [];
  })).values()];
}

function historyCoins(raw: unknown, fallbackName?: string) {
  if (!isRecord(raw)) return fallbackName ? [{ name: fallbackName, url: null }] : [];
  if (Array.isArray(raw.matchedCoins)) return raw.matchedCoins.filter(isRecord).map((coin) => ({
    name: typeof coin.coinName === 'string' ? coin.coinName : typeof coin.coinSymbol === 'string' ? coin.coinSymbol : 'Selected coin',
    url: typeof coin.coinImageUrl === 'string' ? coin.coinImageUrl : null,
  }));
  const token = isRecord(raw.token) ? raw.token : {};
  const name = typeof raw.coinName === 'string' ? raw.coinName : fallbackName;
  return name ? [{ name, url: typeof raw.coinImageUrl === 'string' ? raw.coinImageUrl : typeof token.imageUrl === 'string' ? token.imageUrl : null }] : [];
}

function sortHistoryEntries(entries: HistoryEntry[]) {
  return [...new Map(entries.map((entry) => [entry.key, entry])).values()].sort((a, b) => {
    const timeDifference = new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
    return timeDifference || b.key.localeCompare(a.key);
  });
}

export function AlertsInbox({ initialFilters }: { initialFilters?: { coinId?: string; traderId?: string } }) {
  const [view, setView] = useState<'saved' | 'traders' | 'history'>('saved');
  const [filters, setFilters] = useState(initialFilters ?? {});
  useEffect(() => { setFilters(initialFilters ?? {}); }, [initialFilters?.coinId, initialFilters?.traderId]);

  return (
    <div className="alerts-page">
      <div className="provider-tabs lookup-mode-tabs alerts-view-tabs" role="group" aria-label="Alerts view">
        <button
          type="button"
          className={`provider-tab${view === 'saved' ? ' active' : ''}`}
          aria-pressed={view === 'saved'}
          onClick={() => setView('saved')}
        >
          Saved alerts
        </button>
        <button type="button" className={`provider-tab${view === 'traders' ? ' active' : ''}`} aria-pressed={view === 'traders'} onClick={() => setView('traders')}>
          Trader alerts
        </button>
        <button
          type="button"
          className={`provider-tab${view === 'history' ? ' active' : ''}`}
          aria-pressed={view === 'history'}
          onClick={() => setView('history')}
        >
          History
        </button>
      </div>
      {view === 'saved' ? <ComboWatchlists initialFilters={filters} onFiltersChange={setFilters} /> : view === 'traders' ? <TraderOverlapAlerts /> : <AlertHistory />}
    </div>
  );
}

function AlertHistory() {
  const [alerts, setAlerts] = useState<HistoryEntry[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState('');
  const [busyAlert, setBusyAlert] = useState<string | null>(null);
  const [nextCursors, setNextCursors] = useState<HistoryCursors>({ alerts: null, comboEvents: null });
  const [loadingMore, setLoadingMore] = useState(false);

  const loadAlerts = useCallback(async (
    signal?: AbortSignal,
    cursors?: HistoryCursors,
    append = false,
  ) => {
    if (append) setLoadingMore(true);
    else setState('loading');
    setError('');
    try {
      const alertParams = new URLSearchParams({ limit: '25' });
      const eventParams = new URLSearchParams({ limit: '25' });
      if (cursors?.alerts) alertParams.set('cursor', cursors.alerts);
      if (cursors?.comboEvents) eventParams.set('cursor', cursors.comboEvents);
      const shouldFetchAlerts = !append || Boolean(cursors?.alerts);
      const shouldFetchEvents = !append || Boolean(cursors?.comboEvents);
      const [alertResponse, eventResponse] = await Promise.all([
        shouldFetchAlerts
          ? fetch(`/backend/api/v1/alerts?${alertParams}`, { signal })
          : Promise.resolve(null),
        shouldFetchEvents
          ? fetch(`/backend/api/v1/watchlist/combo-events?${eventParams}`, { signal })
          : Promise.resolve(null),
      ]);
      const [alertPayload, eventPayload]: unknown[] = await Promise.all([
        alertResponse?.json() ?? Promise.resolve({ data: [], pagination: { nextCursor: null } }),
        eventResponse?.json() ?? Promise.resolve({ data: [], pagination: { nextCursor: null } }),
      ]);
      if (alertResponse && !alertResponse.ok)
        throw new Error(errorMessage(alertPayload, `Could not load alert history (${alertResponse.status})`));
      if (eventResponse && !eventResponse.ok)
        throw new Error(errorMessage(eventPayload, `Could not load saved-alert history (${eventResponse.status})`));
      const alertRows = isRecord(alertPayload) && Array.isArray(alertPayload.data) ? alertPayload.data : [];
      const eventRows = isRecord(eventPayload) && Array.isArray(eventPayload.data) ? eventPayload.data : [];
      const alertPagination = isRecord(alertPayload) && isRecord(alertPayload.pagination)
        ? alertPayload.pagination
        : {};
      const eventPagination = isRecord(eventPayload) && isRecord(eventPayload.pagination)
        ? eventPayload.pagination
        : {};
      const nextItems = toHistoryEntries(alertRows, eventRows);
      setAlerts((current) => append
        ? sortHistoryEntries([...current, ...nextItems])
        : nextItems);
      setNextCursors({
        alerts: typeof alertPagination.nextCursor === 'string' ? alertPagination.nextCursor : null,
        comboEvents: typeof eventPagination.nextCursor === 'string' ? eventPagination.nextCursor : null,
      });
      setState('ready');
    } catch (cause) {
      if (signal?.aborted) return;
      setError(cause instanceof Error ? cause.message : 'Could not load alert history.');
      if (!append) setState('error');
    } finally {
      if (append) setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadAlerts(controller.signal);
    return () => controller.abort();
  }, [loadAlerts]);

  async function markRead(alert: AlertRecord) {
    setBusyAlert(alert.id);
    setError('');
    try {
      const csrfResponse = await fetch('/backend/api/v1/auth/csrf');
      const csrfPayload: unknown = await csrfResponse.json();
      const csrfToken =
        isRecord(csrfPayload) &&
        isRecord(csrfPayload.data) &&
        typeof csrfPayload.data.csrfToken === 'string'
          ? csrfPayload.data.csrfToken
          : null;
      if (!csrfResponse.ok || !csrfToken)
        throw new Error(errorMessage(csrfPayload, 'Sign in to update alert status.'));
      const response = await fetch(
        `/backend/api/v1/alerts/${encodeURIComponent(alert.id)}/read`,
        { method: 'PATCH', headers: { 'x-csrf-token': csrfToken } },
      );
      const payload: unknown = await response.json();
      if (!response.ok)
        throw new Error(errorMessage(payload, `Could not update alert (${response.status})`));
      const readAt = new Date().toISOString();
      setAlerts((current) => current.map((item) =>
        item.alert?.id === alert.id
          ? { ...item, readAt, alert: { ...item.alert, readAt } }
          : item,
      ));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update alert.');
    } finally {
      setBusyAlert(null);
    }
  }

  return (
    <section className="alerts-inbox panel" aria-label="Alert history">
      <div className="alerts-inbox-heading">
        <div>
          <h2>History</h2>
          <p>Events from saved alerts and wallet activity.</p>
        </div>
        <button
          className="text-button alerts-refresh"
          type="button"
          onClick={() => void loadAlerts()}
          disabled={state === 'loading'}
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {error && <p className="input-error" role="alert">{error}</p>}
      {state === 'loading' ? (
        <p className="alerts-message" role="status">Loading alert history…</p>
      ) : state === 'error' ? (
        <p className="alerts-message">Alert history could not be loaded. Refresh to try again.</p>
      ) : alerts.length === 0 ? (
        <p className="alerts-message">No alert history yet. Matching activity will appear here.</p>
      ) : (
        <ul className="alerts-list">
          {alerts.map((entry) => {
            const isRead = !entry.alert || Boolean(entry.readAt);
            const date = new Date(entry.occurredAt);
            return (
              <li className={`alert-item${entry.alert ? (isRead ? ' is-read' : ' is-unread') : ' is-event'}`} key={entry.key}>
                <span className="alert-unread-mark" aria-hidden="true" />
                <div className="alert-item-main">
                  <div className="alert-item-title">
                    {entry.coins.map((coin, index) => <CoinIcon key={`${coin.name}-${index}`} name={coin.name} imageUrl={coin.url} size={24} />)}
                    <b>{entry.title}</b>
                    <span className="alert-platform">{entry.label}</span>
                  </div>
                  <p>{entry.avatars.map((avatar) => <span key={`${avatar.name}:${avatar.url}`} title={avatar.name}><TraderAvatar name={avatar.name} avatarUrl={avatar.url} size={23} />{' '}</span>)}{entry.description}</p>
                  <time dateTime={entry.occurredAt}>
                    {Number.isNaN(date.getTime()) ? entry.occurredAt : date.toLocaleString()}
                  </time>
                </div>
                {entry.alert && !isRead && (
                  <button
                    className="alert-read-button"
                    type="button"
                    onClick={() => void markRead(entry.alert!)}
                    disabled={busyAlert === entry.alert.id}
                    aria-label={`Mark ${alertTitle(entry.alert)} alert as read`}
                  >
                    <Check size={14} />
                    {busyAlert === entry.alert.id ? 'Saving…' : 'Mark read'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {state === 'ready' && (nextCursors.alerts || nextCursors.comboEvents) && (
        <button
          className="alerts-load-more"
          type="button"
          onClick={() => void loadAlerts(undefined, nextCursors, true)}
          disabled={loadingMore}
        >
          {loadingMore ? 'Loading…' : 'Load more history'}
        </button>
      )}
    </section>
  );
}
