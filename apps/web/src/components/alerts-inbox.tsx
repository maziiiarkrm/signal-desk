'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';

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

type LoadState = 'loading' | 'ready' | 'error';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(payload: unknown, fallback: string) {
  if (
    isRecord(payload) &&
    isRecord(payload.error) &&
    typeof payload.error.message === 'string'
  ) {
    return payload.error.message;
  }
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

function alertTitle(alert: AlertRecord) {
  const payload = isRecord(alert.payload) ? alert.payload : {};
  const token = isRecord(payload.token) ? payload.token : {};
  return typeof token.symbol === 'string' ? token.symbol : alert.tokenAddress;
}

export function AlertsInbox() {
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState('');
  const [busyAlert, setBusyAlert] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadAlerts = useCallback(async (
    signal?: AbortSignal,
    cursor?: string,
    append = false,
  ) => {
    if (append) setLoadingMore(true);
    else setState('loading');
    setError('');
    try {
      const params = new URLSearchParams({ limit: '50' });
      if (cursor) params.set('cursor', cursor);
      const response = await fetch(`/backend/api/v1/alerts?${params}`, { signal });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(errorMessage(payload, `Could not load alerts (${response.status})`));
      }
      const rows = isRecord(payload) && Array.isArray(payload.data) ? payload.data : [];
      const pagination = isRecord(payload) && isRecord(payload.pagination)
        ? payload.pagination
        : {};
      setAlerts((current) => append
        ? [...current, ...rows.filter(isAlertRecord)]
        : rows.filter(isAlertRecord));
      setNextCursor(
        typeof pagination.nextCursor === 'string' ? pagination.nextCursor : null,
      );
      setState('ready');
    } catch (cause) {
      if (signal?.aborted) return;
      setError(cause instanceof Error ? cause.message : 'Could not load alerts.');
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
      if (!csrfResponse.ok || !csrfToken) {
        throw new Error(errorMessage(csrfPayload, 'Sign in to update alert status.'));
      }
      const response = await fetch(
        `/backend/api/v1/alerts/${encodeURIComponent(alert.id)}/read`,
        { method: 'PATCH', headers: { 'x-csrf-token': csrfToken } },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(errorMessage(payload, `Could not update alert (${response.status})`));
      }
      setAlerts((current) =>
        current.map((item) =>
          item.id === alert.id ? { ...item, readAt: new Date().toISOString() } : item,
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update alert.');
    } finally {
      setBusyAlert(null);
    }
  }

  return (
    <section className="alerts-inbox panel" aria-label="Alerts inbox">
      <div className="alerts-inbox-heading">
        <div>
          <h2>Your alerts</h2>
          <p>Account alerts from configured public data sources.</p>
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
        <p className="alerts-message" role="status">Loading alerts…</p>
      ) : state === 'error' ? (
        <p className="alerts-message">Alerts could not be loaded. Refresh to try again.</p>
      ) : alerts.length === 0 ? (
        <p className="alerts-message">No alerts yet. New account alerts will appear here.</p>
      ) : (
        <ul className="alerts-list">
          {alerts.map((alert) => {
            const isRead = Boolean(alert.readAt);
            const date = new Date(alert.occurredAt);
            return (
              <li className={`alert-item${isRead ? ' is-read' : ' is-unread'}`} key={alert.id}>
                <span className="alert-unread-mark" aria-hidden="true" />
                <div className="alert-item-main">
                  <div className="alert-item-title">
                    <b>{alert.side} · {alertTitle(alert)}</b>
                    <span className="alert-platform">{alert.platform}</span>
                  </div>
                  <p>
                    {alert.walletAddress ? `Wallet ${alert.walletAddress}` : alert.tokenAddress}
                  </p>
                  <time dateTime={alert.occurredAt}>
                    {Number.isNaN(date.getTime()) ? alert.occurredAt : date.toLocaleString()}
                  </time>
                </div>
                {!isRead && (
                  <button
                    className="alert-read-button"
                    type="button"
                    onClick={() => void markRead(alert)}
                    disabled={busyAlert === alert.id}
                    aria-label={`Mark ${alertTitle(alert)} alert as read`}
                  >
                    <Check size={14} />
                    {busyAlert === alert.id ? 'Saving…' : 'Mark read'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {state === 'ready' && nextCursor && (
        <button
          className="alerts-load-more"
          type="button"
          onClick={() => void loadAlerts(undefined, nextCursor, true)}
          disabled={loadingMore}
        >
          {loadingMore ? 'Loading…' : 'Load more alerts'}
        </button>
      )}
    </section>
  );
}
