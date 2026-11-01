'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Bell, ExternalLink, RefreshCw, Unlink } from 'lucide-react';

type HolderPreference = {
  id: string;
  name?: string;
  label?: string | null;
  normalizedAddress?: string;
  network?: 'solana' | 'robinhood';
  emailEnabled: boolean;
  telegramEnabled: boolean;
};

type DeliverySettings = {
  email: { address: string | null; verified: boolean; configured: boolean };
  telegram: {
    configured: boolean;
    linked: boolean;
    username?: string | null;
    linkedAt?: string | null;
  };
  people: HolderPreference[];
  wallets: HolderPreference[];
  combos: Array<{
    id: string;
    name: string;
    emailEnabled: boolean;
    telegramEnabled: boolean;
  }>;
};

type DeliveryItem = {
  id: string;
  channel: 'email' | 'telegram';
  sourceType: string;
  status: string;
  attemptCount: number;
  lastErrorCode: string | null;
  createdAt: string;
  deliveredAt: string | null;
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

async function mutate(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
) {
  const csrfResponse = await fetch('/backend/api/v1/auth/csrf');
  if (!csrfResponse.ok) throw new Error('Sign in before changing alert delivery.');
  const csrf = (await csrfResponse.json()) as { data?: { csrfToken?: string } };
  if (!csrf.data?.csrfToken) throw new Error('Sign in again to continue.');
  const response = await fetch(path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrf.data.csrfToken,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(await readError(response));
  return response.status === 204 ? null : response.json();
}

function prettyStatus(status: string) {
  return status.replaceAll('_', ' ').toLowerCase();
}

export function AlertDeliverySettings() {
  const [settings, setSettings] = useState<DeliverySettings | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryItem[]>([]);
  const [telegramLinkUrl, setTelegramLinkUrl] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsResponse, statusResponse] = await Promise.all([
        fetch('/backend/api/v1/delivery/preferences'),
        fetch('/backend/api/v1/delivery/status'),
      ]);
      if (!settingsResponse.ok) throw new Error(await readError(settingsResponse));
      if (!statusResponse.ok) throw new Error(await readError(statusResponse));
      const settingsPayload = (await settingsResponse.json()) as { data: DeliverySettings };
      const statusPayload = (await statusResponse.json()) as { data: DeliveryItem[] };
      setSettings(settingsPayload.data);
      setDeliveries(statusPayload.data);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load delivery settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function updatePreference(path: string, body: unknown) {
    setBusy(true);
    setMessage('');
    try {
      await mutate(path, 'PATCH', body);
      setMessage('Delivery preferences updated.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update preferences.');
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    setBusy(true);
    setMessage('');
    try {
      await mutate('/backend/api/v1/auth/email/verification', 'POST', {});
      setMessage('Verification email queued. Check your inbox.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not request verification.');
    } finally {
      setBusy(false);
    }
  }

  async function linkTelegram() {
    setBusy(true);
    setMessage('');
    try {
      const response = await mutate('/backend/api/v1/telegram/link-challenges', 'POST', {}) as {
        data: { deepLink: string; expiresAt: string };
      };
      setTelegramLinkUrl(response.data.deepLink);
      setMessage(`Open the bot and press Start. This link expires at ${new Date(response.data.expiresAt).toLocaleTimeString()}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not start Telegram linking.');
    } finally {
      setBusy(false);
    }
  }

  async function unlinkTelegram() {
    setBusy(true);
    setMessage('');
    try {
      await mutate('/backend/api/v1/telegram/link', 'DELETE');
      setTelegramLinkUrl('');
      setMessage('Telegram unlinked.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not unlink Telegram.');
    } finally {
      setBusy(false);
    }
  }

  function renderChannels(
    type: 'person' | 'wallet' | 'combo',
    item: HolderPreference | DeliverySettings['combos'][number],
  ) {
    const title = type === 'person'
      ? (item as HolderPreference).name ?? 'Person'
      : type === 'wallet'
        ? (item as HolderPreference).label ??
          (item as HolderPreference).normalizedAddress ??
          'Standalone wallet'
        : (item as DeliverySettings['combos'][number]).name;
    const itemId = item.id;
    const path = type === 'combo'
      ? `/backend/api/v1/watchlist/combos/${itemId}/delivery`
      : `/backend/api/v1/delivery/holders/${type}/${itemId}`;
    return (
      <li key={`${type}-${itemId}`}>
        <span>{title}</span>
        <label>
          <input
            type="checkbox"
            aria-label={`Email alerts for ${title}`}
            checked={item.emailEnabled}
            disabled={busy || loading || !settings?.email.address}
            onChange={(event) => void updatePreference(path, { emailEnabled: event.target.checked })}
          />
          Email
        </label>
        <label>
          <input
            type="checkbox"
            aria-label={`Telegram alerts for ${title}`}
            checked={item.telegramEnabled}
            disabled={busy || loading}
            onChange={(event) => void updatePreference(path, { telegramEnabled: event.target.checked })}
          />
          Telegram
        </label>
      </li>
    );
  }

  return (
    <section className="delivery-settings panel" aria-busy={busy || loading}>
      <header className="catalog-section-heading">
        <div className="delivery-heading-copy">
          <h2>Alert delivery</h2>
          <p>External delivery is separate for each holder and combo. In-app history stays on.</p>
        </div>
        <button className="subtle-button" type="button" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </button>
      </header>
      {message && <p className="catalog-message" role="status">{message}</p>}
      {!settings ? (
        <p className="catalog-empty">{loading ? 'Loading delivery settings…' : 'Sign in to configure delivery.'}</p>
      ) : (
        <>
          <div className="delivery-connection-grid">
            <section>
              <h3>Email</h3>
              <p>{settings.email.address ?? 'No notification email configured'}</p>
              <span className={`monitoring-status ${settings.email.verified ? 'monitoring-live' : 'monitoring-degraded'}`}>
                {settings.email.verified ? 'verified' : settings.email.address ? 'verification required' : 'not configured'}
              </span>
              {!settings.email.address && (
                <small>Email alerts are unavailable for X-only accounts; sign-in does not request your email.</small>
              )}
              {settings.email.address && !settings.email.configured && <small>Email sender is not configured; delivery remains queued.</small>}
              {settings.email.address && !settings.email.verified && (
                <button className="subtle-button" type="button" onClick={() => void resendVerification()} disabled={busy}>
                  Send verification link
                </button>
              )}
            </section>
            <section>
              <h3>Telegram</h3>
              <span className={`monitoring-status ${settings.telegram.linked ? 'monitoring-live' : 'monitoring-unconfigured'}`}>
                {settings.telegram.linked ? `linked${settings.telegram.username ? ` · @${settings.telegram.username}` : ''}` : 'not linked'}
              </span>
              {!settings.telegram.configured && <small>App bot is not configured.</small>}
              {settings.telegram.linked ? (
                <button className="subtle-button" type="button" onClick={() => void unlinkTelegram()} disabled={busy}>
                  <Unlink size={14} /> Unlink
                </button>
              ) : (
                <button className="subtle-button" type="button" onClick={() => void linkTelegram()} disabled={busy || !settings.telegram.configured}>
                  <Bell size={14} /> Link Telegram
                </button>
              )}
              {telegramLinkUrl && (
                <a href={telegramLinkUrl} target="_blank" rel="noreferrer">
                  Open private bot chat <ExternalLink size={12} />
                </a>
              )}
            </section>
          </div>

          <div className="delivery-channel-lists">
            {settings.people.length > 0 && (
              <section>
                <h3>Private people</h3>
                <ul>{settings.people.map((person) => renderChannels('person', person))}</ul>
              </section>
            )}
            {settings.wallets.length > 0 && (
              <section>
                <h3>Standalone wallets</h3>
                <ul>{settings.wallets.map((wallet) => renderChannels('wallet', wallet))}</ul>
              </section>
            )}
            {settings.combos.length > 0 && (
              <section>
                <h3>Combos</h3>
                <ul>{settings.combos.map((combo) => renderChannels('combo', combo))}</ul>
              </section>
            )}
          </div>

          <section className="delivery-history">
            <h3>Recent external delivery status</h3>
            {deliveries.length ? (
              <ul>
                {deliveries.slice(0, 12).map((delivery) => (
                  <li key={delivery.id}>
                    <span>{delivery.channel} · {delivery.sourceType.replaceAll('_', ' ')}</span>
                    <span className="monitoring-status">{prettyStatus(delivery.status)}</span>
                    {delivery.lastErrorCode && <small>{prettyStatus(delivery.lastErrorCode)}</small>}
                  </li>
                ))}
              </ul>
            ) : <span className="catalog-empty">No external deliveries queued.</span>}
          </section>
        </>
      )}
    </section>
  );
}
