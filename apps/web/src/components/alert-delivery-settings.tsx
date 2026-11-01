'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ExternalLink, LoaderCircle, Pencil, RefreshCw, Trash2, Unlink } from 'lucide-react';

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
  email: {
    address: string | null;
    verified: boolean;
    configured: boolean;
    verificationPending: boolean;
    canRemove?: boolean;
  };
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

export function AlertDeliverySettings() {
  const [settings, setSettings] = useState<DeliverySettings | null>(null);
  const [telegramLinkUrl, setTelegramLinkUrl] = useState('');
  const [telegramLinkPending, setTelegramLinkPending] = useState(false);
  const telegramPollGeneration = useRef(0);
  const [emailDraft, setEmailDraft] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [editingEmail, setEditingEmail] = useState(false);
  const [confirmRemovingEmail, setConfirmRemovingEmail] = useState(false);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const settingsResponse = await fetch('/backend/api/v1/delivery/preferences');
      if (!settingsResponse.ok) throw new Error(await readError(settingsResponse));
      const settingsPayload = (await settingsResponse.json()) as { data: DeliverySettings };
      setSettings(settingsPayload.data);
      setEmailDraft(settingsPayload.data.email.address ?? '');
      if (settingsPayload.data.telegram.linked) {
        telegramPollGeneration.current += 1;
        setTelegramLinkUrl('');
        setTelegramLinkPending(false);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load delivery settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      telegramPollGeneration.current += 1;
    };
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
      setMessage('A new verification code was sent. Check your inbox.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not request verification.');
    } finally {
      setBusy(false);
    }
  }

  async function saveNotificationEmail() {
    const email = emailDraft.trim();
    if (!email) return;
    if (settings?.email.verified && email.toLowerCase() === settings.email.address?.toLowerCase()) {
      setEditingEmail(false);
      setEmailDraft(settings.email.address ?? '');
      setMessage('No changes made. Your verified contact email is unchanged.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const result = await mutate('/backend/api/v1/auth/email', 'PATCH', { email }) as {
        data?: { status?: string; verificationPending?: boolean };
      };
      setVerificationCode('');
      setEditingEmail(false);
      setConfirmRemovingEmail(false);
      setMessage(
        result.data?.status === 'verification_code_pending'
          ? `A verification code is already pending for ${email}. Check your inbox and enter it below.`
          : result.data?.verificationPending
            ? `A verification code was sent to ${email}.`
            : 'Email saved. Configure the email sender in the server .env, then send a verification code.',
      );
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not send a verification code.');
    } finally {
      setBusy(false);
    }
  }

  async function removeNotificationEmail() {
    setBusy(true);
    setMessage('');
    try {
      await mutate('/backend/api/v1/auth/email', 'DELETE');
      setEmailDraft('');
      setVerificationCode('');
      setEditingEmail(false);
      setConfirmRemovingEmail(false);
      setMessage('Contact email removed. Email alert subscriptions are now off.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not remove the contact email.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyNotificationEmail() {
    const code = verificationCode.trim();
    if (!/^\d{8}$/.test(code)) return;
    setBusy(true);
    setMessage('');
    try {
      await mutate('/backend/api/v1/auth/email/verify', 'POST', { code });
      setVerificationCode('');
      setMessage('Email verified. Email alerts are ready.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not verify the code.');
    } finally {
      setBusy(false);
    }
  }

  async function waitForTelegramLink(expiresAt: string) {
    const generation = telegramPollGeneration.current + 1;
    telegramPollGeneration.current = generation;
    const expiresAtMs = new Date(expiresAt).getTime();
    setTelegramLinkPending(true);

    while (Date.now() < expiresAtMs && generation === telegramPollGeneration.current) {
      await new Promise((resolve) => window.setTimeout(resolve, 3_000));
      if (generation !== telegramPollGeneration.current) return;
      try {
        const response = await fetch('/backend/api/v1/telegram/link');
        if (!response.ok) continue;
        const payload = (await response.json()) as { data?: { linked?: boolean } };
        if (payload.data?.linked) {
          setTelegramLinkUrl('');
          setTelegramLinkPending(false);
          setMessage('Telegram linked successfully.');
          await load();
          return;
        }
      } catch {
        // Continue checking until the challenge expires or the component closes.
      }
    }

    if (generation === telegramPollGeneration.current) {
      setTelegramLinkUrl('');
      setTelegramLinkPending(false);
      setMessage('Telegram link expired. Create a new link and press Start in the private bot chat.');
    }
  }

  async function linkTelegram() {
    let telegramWindow: Window | null = null;
    try {
      telegramWindow = window.open('about:blank', '_blank');
      if (telegramWindow) telegramWindow.opener = null;
    } catch {
      telegramWindow = null;
    }
    setBusy(true);
    setMessage('');
    try {
      const response = await mutate('/backend/api/v1/telegram/link-challenges', 'POST', {}) as {
        data: { deepLink: string; expiresAt: string };
      };
      if (telegramWindow) {
        telegramWindow.location.replace(response.data.deepLink);
        setTelegramLinkUrl('');
        setMessage('Telegram opened in a new tab. Press Start there; SignalDesk will confirm the link automatically.');
      } else {
        setTelegramLinkUrl(response.data.deepLink);
        setMessage('Open the private bot link and press Start. SignalDesk will confirm the link automatically.');
      }
      void waitForTelegramLink(response.data.expiresAt);
    } catch (error) {
      telegramWindow?.close();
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
      telegramPollGeneration.current += 1;
      setTelegramLinkUrl('');
      setTelegramLinkPending(false);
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
            <section className="delivery-email-card">
              <div className="delivery-card-heading">
                <div>
                  <h3>Email alerts</h3>
                  <p>Choose where to receive watchlist alerts. X remains your sign-in.</p>
                </div>
                {!editingEmail && (
                  <span className={`monitoring-status ${settings.email.verified ? 'monitoring-live' : 'monitoring-degraded'}`}>
                    {settings.email.verified
                      ? 'Verified'
                      : settings.email.address
                        ? 'Verification required'
                        : 'Not configured'}
                  </span>
                )}
              </div>

              {editingEmail || !settings.email.address ? (
                <div className="delivery-email-edit-form">
                  <label className="delivery-email-field" htmlFor="delivery-contact-email">
                    <span>{settings.email.address ? 'New contact email' : 'Contact email'}</span>
                    <input
                      id="delivery-contact-email"
                      type="email"
                      autoComplete="email"
                      maxLength={320}
                      placeholder="you@example.com"
                      value={emailDraft}
                      onChange={(event) => setEmailDraft(event.target.value)}
                      disabled={busy || loading}
                    />
                  </label>
                  {!settings.email.address && (
                    <p className="delivery-email-hint">
                      X doesn’t share your sign-in email. Add a contact address for alerts.
                    </p>
                  )}
                  {settings.email.address && (
                    <p className="delivery-email-hint">Changing this address will require verification.</p>
                  )}
                  <div className="delivery-email-actions">
                    <button
                      className="subtle-button"
                      type="button"
                      onClick={() => void saveNotificationEmail()}
                      disabled={busy || loading || !emailDraft.trim()}
                    >
                      {settings.email.configured ? 'Save and send code' : 'Save email'}
                    </button>
                    {settings.email.address && (
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => {
                          setEditingEmail(false);
                          setEmailDraft(settings.email.address ?? '');
                        }}
                        disabled={busy}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="delivery-email-current">
                  <div className="delivery-email-address">
                    <div className="delivery-email-address-copy">
                      <span>Contact email</span>
                      <strong>{settings.email.address}</strong>
                    </div>
                    {!confirmRemovingEmail && (
                      <div className="delivery-email-address-tools">
                        <button
                          className="delivery-email-icon-button"
                          type="button"
                          aria-label="Change contact email"
                          title="Change contact email"
                          onClick={() => {
                            setEmailDraft(settings.email.address ?? '');
                            setEditingEmail(true);
                          }}
                          disabled={busy || loading}
                        >
                          <Pencil size={15} />
                        </button>
                        {settings.email.canRemove && (
                          <button
                            className="delivery-email-icon-button delivery-email-icon-danger"
                            type="button"
                            aria-label="Remove contact email"
                            title="Remove contact email"
                            onClick={() => setConfirmRemovingEmail(true)}
                            disabled={busy || loading}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {!settings.email.verified && settings.email.verificationPending && (
                    <div className="delivery-email-verify-form">
                      <label className="delivery-email-field" htmlFor="delivery-verification-code">
                        <span>Verification code</span>
                        <input
                          id="delivery-verification-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          pattern="[0-9]{8}"
                          maxLength={8}
                          placeholder="8-digit code"
                          value={verificationCode}
                          onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
                          disabled={busy || loading}
                        />
                      </label>
                      <p className="delivery-email-hint">Enter the code we emailed you. It expires in 10 minutes.</p>
                      <div className="delivery-email-actions">
                        <button
                          className="subtle-button"
                          type="button"
                          onClick={() => void verifyNotificationEmail()}
                          disabled={busy || loading || !/^\d{8}$/.test(verificationCode)}
                        >
                          Verify email
                        </button>
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => void resendVerification()}
                          disabled={busy || loading || !settings.email.configured}
                        >
                          Resend code
                        </button>
                      </div>
                    </div>
                  )}

                  {!settings.email.verified && !settings.email.verificationPending && (
                    <div className="delivery-email-actions">
                      <button
                        className="subtle-button"
                        type="button"
                        onClick={() => void resendVerification()}
                        disabled={busy || loading || !settings.email.configured}
                      >
                        Send verification code
                      </button>
                    </div>
                  )}

                </div>
              )}

              {!settings.email.configured && (
                <p className="delivery-email-config-note">
                  To send verification codes, configure Gmail or an HTTP email sender on the server.
                </p>
              )}
              {settings.email.address && settings.email.canRemove && confirmRemovingEmail && (
                <div className="delivery-email-remove-confirm">
                  <p>Remove this contact email? Email alert subscriptions will be turned off.</p>
                  <div className="delivery-email-actions">
                    <button className="subtle-button delivery-email-remove-action" type="button" onClick={() => void removeNotificationEmail()} disabled={busy}>
                      Confirm removal
                    </button>
                    <button className="text-button" type="button" onClick={() => setConfirmRemovingEmail(false)} disabled={busy}>
                      Keep email
                    </button>
                  </div>
                </div>
              )}
            </section>
            <section className="delivery-telegram-card">
              <div className="delivery-card-heading">
                <div>
                  <h3>Telegram alerts</h3>
                  <p>Connect a private Telegram chat to receive watchlist alerts.</p>
                </div>
                <span className={`monitoring-status ${settings.telegram.linked ? 'monitoring-live' : 'monitoring-unconfigured'}`}>
                  {settings.telegram.linked ? 'Linked' : settings.telegram.configured ? 'Not linked' : 'Not configured'}
                </span>
              </div>

              {settings.telegram.linked ? (
                <div className="delivery-email-address">
                  <div className="delivery-email-address-copy">
                    <span>Private Telegram chat</span>
                    <strong>{settings.telegram.username ? `@${settings.telegram.username}` : 'Connected'}</strong>
                  </div>
                  <button
                    className="delivery-email-icon-button"
                    type="button"
                    aria-label="Unlink Telegram"
                    title="Unlink Telegram"
                    onClick={() => void unlinkTelegram()}
                    disabled={busy}
                  >
                    <Unlink size={15} />
                  </button>
                </div>
              ) : (
                <>
                  {!settings.telegram.configured && (
                    <p className="delivery-email-config-note">
                      Configure TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME for the API and worker, set the same WORKER_INGEST_TOKEN in both, and enable ALERT_DELIVERY_ENABLED=true.
                    </p>
                  )}
                  <div className="delivery-email-actions">
                    <button className="subtle-button" type="button" onClick={() => void linkTelegram()} disabled={busy || telegramLinkPending || !settings.telegram.configured}>
                      {telegramLinkPending ? <LoaderCircle className="telegram-link-button-spinner" size={14} /> : <Bell size={14} />}
                      {telegramLinkPending ? 'Waiting for Telegram' : 'Open Telegram to link'}
                    </button>
                  </div>
                  {telegramLinkPending && (
                    <span className="telegram-link-waiting" role="status">
                      <LoaderCircle size={14} /> Press Start in Telegram. SignalDesk will confirm automatically.
                    </span>
                  )}
                  {telegramLinkUrl && (
                    <a href={telegramLinkUrl} target="_blank" rel="noreferrer">
                      Open private bot chat <ExternalLink size={12} />
                    </a>
                  )}
                </>
              )}
            </section>
          </div>

          <div className="delivery-channel-lists">
            {settings.people.length > 0 && (
              <section>
                <h3>Private traders</h3>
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

        </>
      )}
    </section>
  );
}
