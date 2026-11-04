'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import type { NormalizedProfile } from '@cti/shared';
import { ArrowUpRight, Check, Plus, Search, UserRound } from 'lucide-react';
import { RobinhoodChainLogo, SolLogo } from './network-logos';
import { ErrorBanner } from './error-banner';

async function requestProfile(path: string) {
  const response = await fetch(path);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message || 'Trader lookup failed. Please try again.');
  return payload.data;
}

class WatchlistSaveError extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}

async function saveToWatchlist(path: string, body: unknown) {
  const csrfResponse = await fetch('/backend/api/v1/auth/csrf');
  const csrf = await csrfResponse.json();
  if (!csrfResponse.ok || !csrf.data?.csrfToken) throw new Error('Sign in before saving to your watchlist.');
  const response = await fetch(`/backend/api/v1/watchlist/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': csrf.data.csrfToken },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) throw new WatchlistSaveError(payload.error?.message || 'Could not save to your watchlist.', payload.error?.code);
}

export function FomoProfileSearch({ onSaved }: { onSaved?: () => void }) {
  return <TraderProfileSearch platform="fomo" onSaved={onSaved} />;
}

export function TraderProfileSearch({ platform, onSaved }: { platform: 'fomo' | 'pumpfun'; onSaved?: () => void }) {
  const providerName = platform === 'fomo' ? 'FOMO' : 'Pump.fun';
  const [query, setQuery] = useState('');
  const [profiles, setProfiles] = useState<NormalizedProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    const term = query.trim().replace(/^@/, '');
    if (!term) { setError(`Enter a ${providerName} handle or display name.`); return; }
    const maxLength = platform === 'fomo' ? 30 : 64;
    if (term.length > maxLength) { setError(`${providerName} search supports up to ${maxLength} characters.`); return; }
    const id = ++generation.current;
    setBusy(true); setError(''); setProfiles([]); setSearched(false);
    try {
      const results = await requestProfile(`/backend/api/v1/${platform}/profiles?q=${encodeURIComponent(term)}`);
      if (id === generation.current) { setProfiles(results); setSearched(true); }
    } catch (cause) {
      if (id === generation.current) setError(cause instanceof Error ? cause.message : `${providerName} lookup failed.`);
    } finally { if (id === generation.current) setBusy(false); }
  }

  return <section className="fomo-profile-search" aria-label={`${providerName} profile search`}>
    <form className="fomo-search-form" onSubmit={search}>
      <Search size={18} aria-hidden="true" />
      <input aria-label={`Search ${providerName} trader handle`} placeholder={`${providerName} handle or display name…`} maxLength={platform === 'fomo' ? 31 : 65} value={query} onChange={(event) => setQuery(event.target.value)} />
      <button type="submit" disabled={busy}>{busy ? 'Searching…' : 'Search'}</button>
    </form>
    {error && <p className="input-error" role="alert">{error}</p>}
    {searched && !profiles.length && <p role="status">No {providerName} Traders found. Try another handle or name.</p>}
    <div className="fomo-search-results">
      {profiles.map((profile) => <TraderProfileCard key={profile.externalId || profile.providerHandle} platform={platform} initialProfile={profile} onSaved={onSaved} />)}
    </div>
  </section>;
}

function TraderProfileCard({ platform, initialProfile, onSaved }: { platform: 'fomo' | 'pumpfun'; initialProfile: NormalizedProfile; onSaved?: () => void }) {
  const [profile, setProfile] = useState(initialProfile);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorTitle, setErrorTitle] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [saved, setSaved] = useState<Set<string>>(() => new Set());
  const [reuseRequest, setReuseRequest] = useState<Record<string, unknown> | null>(null);
  const wallets = [
    profile.wallets?.solana ? { network: 'solana' as const, address: profile.wallets.solana } : null,
    profile.wallets?.evm ? { network: 'robinhood' as const, address: profile.wallets.evm } : null,
  ].filter((wallet) => wallet !== null);
  const avatarUrl = profile.avatarUrl && /^https?:\/\//.test(profile.avatarUrl) ? profile.avatarUrl : null;

  async function resolve() {
    setBusy(true); setError(''); setReuseRequest(null);
    try {
      const identifier = platform === 'fomo' ? profile.providerHandle : profile.externalId || profile.providerHandle;
      setProfile(await requestProfile(`/backend/api/v1/${platform}/profiles/${encodeURIComponent(identifier)}`));
      setAvatarFailed(false);
    } catch (cause) { setErrorTitle('Could not load this profile'); setError(cause instanceof Error ? cause.message : 'Profile lookup failed.'); }
    finally { setBusy(false); }
  }

  async function save(key: string, path: string, body: unknown) {
    setBusy(true); setError('');
    try {
      await saveToWatchlist(path, body);
      setSaved((current) => new Set([...current, key]));
      setReuseRequest(null);
      onSaved?.();
    } catch (cause) {
      if (cause instanceof WatchlistSaveError && cause.code === 'REUSE_STANDALONE_WALLETS' && key === 'trader')
        setReuseRequest(body as Record<string, unknown>);
      else {
        setReuseRequest(null);
        setErrorTitle(cause instanceof WatchlistSaveError && cause.code === 'WALLET_ASSIGNED_TO_TRADER' ? 'Wallet already saved' : key === 'trader' ? 'Could not add this Trader' : 'Could not save this wallet');
        setError(cause instanceof Error ? cause.message : 'Could not save.');
      }
    }
    finally { setBusy(false); }
  }

  return <article className="fomo-search-result">
    <header className="fomo-profile-header">
      <span className="fomo-profile-avatar">
        {avatarUrl && !avatarFailed
          ? <img src={avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setAvatarFailed(true)} />
          : <UserRound size={25} />}
      </span>
      <div className="fomo-profile-identity"><h3>{profile.displayName || profile.providerHandle}</h3><span>@{profile.providerHandle}</span></div>
      <button className="fomo-profile-refresh" type="button" disabled={busy} onClick={() => void resolve()}>Load profile &amp; wallets</button>
    </header>
    {profile.bio && <p className="fomo-profile-bio">{profile.bio}</p>}
    <div className="fomo-profile-wallets">
      {wallets.map((wallet) => {
        const walletSaved = saved.has('trader') || saved.has(wallet.network);
        return <div className="fomo-wallet-card" key={wallet.network}>
          <div className="fomo-wallet-title">{wallet.network === 'solana' ? <SolLogo size={22} /> : <RobinhoodChainLogo size={22} />}<b>{wallet.network === 'solana' ? 'Solana wallet' : 'EVM wallet'}</b></div>
          <code>{wallet.address}</code>
          <div className="fomo-wallet-actions">
            <Link href={`/wallets/${encodeURIComponent(wallet.address)}?chain=${wallet.network === 'solana' ? 'svm' : 'evm'}`} aria-label={`Explore ${wallet.network === 'solana' ? 'Solana wallet' : 'EVM wallet on Robinhood Chain'}`}>Explore wallet <ArrowUpRight size={14} /></Link>
            <button type="button" disabled={busy || walletSaved} onClick={() => void save(wallet.network, 'wallets', { network: wallet.network, address: wallet.address, label: `${profile.providerHandle} · ${wallet.network === 'solana' ? 'Solana' : 'EVM'}`.slice(0, 64) })} aria-label={`Add ${wallet.network === 'solana' ? 'Solana' : 'EVM'} wallet to watchlist`}>
              {walletSaved ? <Check size={14} /> : <Plus size={14} />}{walletSaved ? 'Saved' : 'Add wallet'}
            </button>
          </div>
        </div>;
      })}
      {!wallets.length && <p>Wallet addresses aren’t available yet. Load the profile to resolve them.</p>}
    </div>
    <footer className="fomo-profile-save">
      <span>{wallets.length} {wallets.length === 1 ? 'wallet' : 'wallets'} available</span>
      <button type="button" className="fomo-save-trader" disabled={busy || !wallets.length || saved.has('trader') || Boolean(reuseRequest)} onClick={() => void save('trader', 'people/import', {
        name: (profile.displayName || profile.providerHandle).slice(0, 64), wallets, ...(avatarUrl ? { avatarUrl } : {}),
        profile: { platform, handle: profile.providerHandle, externalId: profile.externalId ?? null, displayName: profile.displayName ?? null, bio: profile.bio ?? null },
      })}>
        {saved.has('trader') ? <Check size={15} /> : <Plus size={15} />}{saved.has('trader') ? 'Trader + wallets saved' : 'Add Trader + wallets'}
      </button>
    </footer>
    {reuseRequest && <div className="fomo-reuse-wallets" role="status">
      <b>Reuse your saved wallets?</b>
      <p>These wallets are already saved as standalone items. Attach them to this Trader without creating duplicates. Their history is preserved; standalone labels are replaced by the Trader grouping.</p>
      <div>
        <button className="fomo-save-trader" type="button" disabled={busy} onClick={() => void save('trader', 'people/import', { ...reuseRequest, reuseExistingWallets: true })}>Reuse wallets &amp; add Trader</button>
        <button className="fomo-profile-refresh" type="button" disabled={busy} onClick={() => setReuseRequest(null)}>Cancel</button>
      </div>
    </div>}
    {error && <ErrorBanner title={errorTitle} message={error} />}
  </article>;
}
