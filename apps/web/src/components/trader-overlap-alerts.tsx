'use client';

import React, { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Bell, BellRing, LoaderCircle, Pencil, Plus, RefreshCw, Search, Trash2, TriangleAlert, Users } from 'lucide-react';
import { CoinIcon } from './coin-icon';
import { TraderAvatar } from './trader-avatar';
import { UiDropdown } from './ui-dropdown';

type Person = { id: string; name: string; avatarUrl?: string | null; wallets?: Array<{ network: 'solana' | 'robinhood' }> };
type Event = { id: string; type: 'matched' | 'lost'; createdAt: string; payload: Record<string, unknown> };
type Rule = { id: string; name: string; mode: 'any' | 'all' | 'k_of_n'; k: number | null; acquisition: 'buy' | 'transfer' | 'any'; enabled: boolean; scanStatus: string; emailEnabled: boolean; telegramEnabled: boolean; traders: Array<{ person: Person }>; events?: Event[] };
type Catalog = { people: Person[] };
type DeliveryReadiness = { loading: boolean; error: boolean; emailVerified: boolean; emailConfigured: boolean; telegramLinked: boolean; telegramConfigured: boolean };
type LoadState = 'loading' | 'ready' | 'error';

function record(value: unknown): Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function message(value: unknown) { const error = record(record(value).error); return typeof error.message === 'string' ? error.message : 'Request failed.'; }
async function csrf() {
  const response = await fetch('/backend/api/v1/auth/csrf');
  const data = record(record(await response.json()).data);
  if (!response.ok || typeof data.csrfToken !== 'string') throw new Error('Sign in before changing Trader alerts.');
  return data.csrfToken;
}

export function TraderOverlapAlerts({ initialFilters, onFiltersChange }: {
  initialFilters?: { traderId?: string };
  onFiltersChange?: (filters: { traderId?: string }) => void;
} = {}) {
  const [people, setPeople] = useState<Person[]>([]), [rules, setRules] = useState<Rule[]>([]);
  const [status, setStatus] = useState<LoadState>('loading'), [error, setError] = useState('');
  const [creating, setCreating] = useState(false), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filterTraderId, setFilterTraderId] = useState(initialFilters?.traderId ?? '');
  const [name, setName] = useState(''), [selected, setSelected] = useState<string[]>([]), [traderSearch, setTraderSearch] = useState('');
  const [mode, setMode] = useState<'all' | 'k_of_n'>('all'), [k, setK] = useState('2');
  const [acquisition, setAcquisition] = useState<'buy' | 'transfer' | 'any'>('any');
  const [emailEnabled, setEmailEnabled] = useState(false), [telegramEnabled, setTelegramEnabled] = useState(false);
  const [deliveryReadiness, setDeliveryReadiness] = useState<DeliveryReadiness>({ loading: true, error: false, emailVerified: false, emailConfigured: false, telegramLinked: false, telegramConfigured: false });
  const visiblePeople = people.filter(person => person.name.toLowerCase().includes(traderSearch.trim().toLowerCase()));
  const emailAvailable = deliveryReadiness.emailVerified && deliveryReadiness.emailConfigured;
  const telegramAvailable = deliveryReadiness.telegramLinked && deliveryReadiness.telegramConfigured;
  const selectedFilterTrader = people.find(person => person.id === filterTraderId);
  const filteredRules = rules.filter(rule => !filterTraderId || rule.traders.some(({ person }) => person.id === filterTraderId));
  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setStatus('loading');
    try {
      const [catalogResponse, rulesResponse] = await Promise.all([
        fetch('/backend/api/v1/watchlist/catalog'), fetch('/backend/api/v1/watchlist/trader-overlap-alerts'),
      ]);
      const catalogPayload = await catalogResponse.json(), rulesPayload = await rulesResponse.json();
      if (!catalogResponse.ok) throw new Error(message(catalogPayload));
      if (!rulesResponse.ok) throw new Error(message(rulesPayload));
      const catalog = record(record(catalogPayload).data) as Catalog;
      const ruleData = record(rulesPayload);
      setPeople(Array.isArray(catalog.people) ? catalog.people : []);
      setRules(Array.isArray(ruleData.data) ? ruleData.data as Rule[] : []);
      setStatus('ready'); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load Trader alerts.'); setStatus('error'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setFilterTraderId(initialFilters?.traderId ?? ''); }, [initialFilters?.traderId]);
  useEffect(() => {
    let active = true;
    fetch('/backend/api/v1/delivery/preferences')
      .then(async response => {
        if (!response.ok) throw new Error('Could not check notification setup.');
        const payload = record(await response.json());
        const data = record(payload.data);
        const email = record(data.email), telegram = record(data.telegram);
        if (typeof email.verified !== 'boolean' || typeof email.configured !== 'boolean' ||
          typeof telegram.linked !== 'boolean' || typeof telegram.configured !== 'boolean')
          throw new Error('Notification setup response is incomplete.');
        if (active) setDeliveryReadiness({
          loading: false,
          error: false,
          emailVerified: Boolean(email.verified),
          emailConfigured: Boolean(email.configured),
          telegramLinked: Boolean(telegram.linked),
          telegramConfigured: Boolean(telegram.configured),
        });
      })
      .catch(() => {
        if (active) setDeliveryReadiness(current => ({ ...current, loading: false, error: true }));
      });
    return () => { active = false; };
  }, []);

  async function mutate(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) {
    const token = await csrf();
    const response = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': token }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (!response.ok) throw new Error(message(await response.json().catch(() => null)));
  }
  function resetForm() {
    setCreating(false); setEditingId(null); setName(''); setSelected([]); setTraderSearch('');
    setMode('all'); setK('2'); setAcquisition('any'); setEmailEnabled(false); setTelegramEnabled(false); setError('');
  }
  function editRule(rule: Rule) {
    setEditingId(rule.id); setCreating(true); setName(rule.name);
    setSelected(rule.traders.map(({ person }) => person.id)); setTraderSearch('');
    setMode(rule.mode === 'any' ? 'k_of_n' : rule.mode); setK(rule.mode === 'any' ? '2' : String(rule.k ?? 2)); setAcquisition(rule.acquisition);
    setEmailEnabled(rule.emailEnabled); setTelegramEnabled(rule.telegramEnabled); setError(''); setNotice('');
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    const threshold = mode === 'k_of_n' ? Number(k) : null;
    if (!name.trim() || selected.length < 2 || (mode === 'k_of_n' && (!Number.isInteger(threshold) || threshold! < 2 || threshold! > selected.length))) {
      setError(selected.length < 2 ? 'Select at least two Traders to create a shared-token alert.' : 'Enter a name and choose a valid threshold.'); return;
    }
    setBusy(true);
    const wasEditing = editingId !== null;
    try {
      await mutate(editingId ? `/backend/api/v1/watchlist/trader-overlap-alerts/${editingId}` : '/backend/api/v1/watchlist/trader-overlap-alerts', wasEditing ? 'PATCH' : 'POST', { name: name.trim(), traderIds: selected, mode, k: threshold, acquisition, emailEnabled, telegramEnabled });
      resetForm(); setNotice(wasEditing ? 'Trader alert updated.' : 'Trader alert saved. Scanning existing holdings.'); await load(false);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save Trader alert.'); }
    finally { setBusy(false); }
  }
  async function toggle(rule: Rule) {
    setBusy(true);
    try { await mutate(`/backend/api/v1/watchlist/trader-overlap-alerts/${rule.id}`, 'PATCH', { enabled: !rule.enabled }); await load(false); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update Trader alert.'); }
    finally { setBusy(false); }
  }
  async function updateDelivery(rule: Rule, channel: 'email' | 'telegram', enabled: boolean) {
    const field = channel === 'email' ? 'emailEnabled' : 'telegramEnabled';
    setBusy(true); setError('');
    try {
      await mutate(`/backend/api/v1/watchlist/trader-overlap-alerts/${rule.id}`, 'PATCH', { [field]: enabled });
      setRules(current => current.map(item => item.id === rule.id ? { ...item, [field]: enabled } : item));
      setNotice(`${channel === 'email' ? 'Email' : 'Telegram'} notifications ${enabled ? 'enabled' : 'disabled'} for ${rule.name}.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update notification channels.'); }
    finally { setBusy(false); }
  }
  function updateTraderFilter(traderId: string) {
    setFilterTraderId(traderId);
    onFiltersChange?.({ traderId: traderId || undefined });
    const url = new URL(window.location.href);
    if (traderId) url.searchParams.set('traderId', traderId);
    else url.searchParams.delete('traderId');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }
  async function remove(rule: Rule) {
    if (!window.confirm(`Delete Trader alert “${rule.name}” and its history?`)) return;
    setBusy(true);
    try {
      await mutate(`/backend/api/v1/watchlist/trader-overlap-alerts/${rule.id}`, 'DELETE');
      if (editingId === rule.id) resetForm();
      await load(false); setNotice('Trader alert deleted.');
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not delete Trader alert.'); }
    finally { setBusy(false); }
  }
  const filterDescription = (value: string) => value === 'buy' ? 'Buy only' : value === 'transfer' ? 'Transfer only' : 'Any buy or incoming transfer';
  return <section className="trader-overlap-alerts" aria-label="Trader overlap alerts">
    <header className="catalog-header"><div><span className="eyebrow">Trader overlap</span><h2>Shared token alerts</h2><p>Select Traders, not coins. We’ll notify you when enough of them hold the same token.</p></div>
      <button type="button" className="btn btn-primary" onClick={() => { if (creating) resetForm(); else { setNotice(''); setError(''); setCreating(true); } }}><Plus size={16}/>{creating ? editingId ? 'Cancel edit' : 'Cancel' : rules.length ? 'Create Trader alert' : 'Create your first Trader alert'}</button>
    </header>
    {notice && <p role="status" className="catalog-notice">{notice}</p>}{error && <p role="alert" className="error-message">{error}</p>}
    {status === 'ready' && (rules.length > 0 || filterTraderId) && <div className="saved-alert-filters trader-alert-filters" role="group" aria-label="Filter saved Trader alerts">
      <label>
        <span>Trader included in alert</span>
        <UiDropdown
          className="saved-alert-filter-dropdown"
          ariaLabel="Filter alerts by Trader"
          leading={selectedFilterTrader ? <TraderAvatar name={selectedFilterTrader.name} avatarUrl={selectedFilterTrader.avatarUrl} size={24}/> : <Users className="saved-alert-filter-leading-icon" size={17}/>}
          value={filterTraderId}
          disabled={busy || status !== 'ready'}
          onChange={updateTraderFilter}
          options={[
            { value: '', label: 'All Traders' },
            ...(filterTraderId && !selectedFilterTrader ? [{ value: filterTraderId, label: 'Selected Trader (not in Watchlist)' }] : []),
            ...people.map(person => ({ value: person.id, label: person.name })),
          ]}
        />
      </label>
      <div className="saved-alert-filter-footer">
        {rules.length > 0 && <span className="saved-alert-filter-count" role="status">{filteredRules.length} of {rules.length} saved alerts shown</span>}
        {filterTraderId && <button className="text-button" type="button" disabled={busy} onClick={() => updateTraderFilter('')}>Clear filters</button>}
      </div>
    </div>}
    {creating && <form className="catalog-form trader-alert-form" onSubmit={create}>
      <div className="trader-alert-settings">
        <label>Alert name<input aria-label="Alert name" value={name} onChange={e => setName(e.target.value)} maxLength={64} required /></label>
        <label>Holder threshold<UiDropdown
          ariaLabel="Holder threshold"
          value={mode}
          onChange={value => setMode(value as typeof mode)}
          options={[
            { value: 'all', label: 'All selected Traders' },
            { value: 'k_of_n', label: 'At least K selected Traders' },
          ]}
        /></label>
        {mode === 'k_of_n' && <label>Required matching Traders<input aria-label="Required matching Traders" type="number" min="2" max={selected.length || 2} value={k} onChange={e => setK(e.target.value)} /></label>}
        <label>Acquisition filter<UiDropdown
          ariaLabel="Acquisition filter"
          value={acquisition}
          onChange={value => setAcquisition(value as typeof acquisition)}
          options={[
            { value: 'buy', label: 'Buy only' },
            { value: 'transfer', label: 'Transfer only' },
            { value: 'any', label: 'Any of these (buy or transfer)' },
          ]}
        /></label>
        <fieldset className="combo-channel-selector trader-alert-channel-selector">
          <legend>NOTIFICATION CHANNELS</legend>
          <p>Choose where this alert should notify you when it matches.</p>
          <div className="combo-delivery-controls">
            <label className={!emailAvailable || deliveryReadiness.loading ? 'is-disabled' : ''}>
              <input type="checkbox" aria-label="Email notifications" checked={emailEnabled} disabled={deliveryReadiness.loading || !emailAvailable} onChange={event => setEmailEnabled(event.target.checked)} />
              Email
            </label>
            <label className={!telegramAvailable || deliveryReadiness.loading ? 'is-disabled' : ''}>
              <input type="checkbox" aria-label="Telegram notifications" checked={telegramEnabled} disabled={deliveryReadiness.loading || !telegramAvailable} onChange={event => setTelegramEnabled(event.target.checked)} />
              Telegram
            </label>
          </div>
          {deliveryReadiness.loading ? (
            <p className="combo-delivery-reason">Checking notification setup…</p>
          ) : deliveryReadiness.error ? (
            <p className="combo-delivery-reason">Could not verify channel setup. Review <Link href="/settings">Settings</Link>.</p>
          ) : (
            <div className="combo-delivery-reasons">
              {!emailAvailable && <p className="combo-delivery-reason">Email is unavailable. {!deliveryReadiness.emailVerified ? <>Verify your contact email in <Link href="/settings">Settings</Link>.</> : <>Email delivery is not configured; see <Link href="/settings">Settings</Link>.</>}</p>}
              {!telegramAvailable && <p className="combo-delivery-reason">Telegram is unavailable. {!deliveryReadiness.telegramLinked ? <>Link Telegram in <Link href="/settings">Settings</Link>.</> : <>Telegram delivery is not configured; see <Link href="/settings">Settings</Link>.</>}</p>}
            </div>
          )}
        </fieldset>
        <p className="form-note">Native SOL and ETH are excluded. The first scan checks existing holdings; incomplete source history counts as unknown.</p>
        {selected.length < 2 && <p role="status" className="form-note">Select at least two Traders to create a shared-token alert.</p>}
        <button type="submit" className="btn btn-primary" disabled={busy || !people.length || selected.length < 2}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Save alert'}</button>
      </div>
      <fieldset className="combo-selector trader-alert-trader-selector"><legend>Select Traders</legend>{people.length ? <>
        <label className="combo-selector-search"><Search size={14} aria-hidden="true"/><input type="search" aria-label="Search Traders by name" placeholder="Search Traders…" value={traderSearch} onChange={event => setTraderSearch(event.target.value)}/></label>
        <div className="combo-options-list" aria-label="Saved Traders">{visiblePeople.map(person => <label key={person.id} className="combo-option">
          <input type="checkbox" checked={selected.includes(person.id)} onChange={event => setSelected(current => event.target.checked ? [...current, person.id] : current.filter(id => id !== person.id))}/>
          <TraderAvatar name={person.name} avatarUrl={person.avatarUrl} size={28}/>
          <span><b>{person.name}</b><small>Trader · {person.wallets?.length ?? 0} wallet(s)</small></span>
        </label>)}{visiblePeople.length === 0 && <span className="catalog-empty">No Traders match this search.</span>}</div>
        </> : <p>Save Traders in Watchlist before creating this alert.</p>}</fieldset>
    </form>}
    {status === 'loading' && <p role="status">Loading Trader alerts…</p>}
    {status === 'error' && <button type="button" className="btn btn-secondary" onClick={() => void load()}><RefreshCw size={15}/>Retry</button>}
    {status === 'ready' && filterTraderId && !filteredRules.length && <div className="combo-empty-state panel saved-alert-filter-empty" role="status">
      <span className="combo-empty-icon"><Users size={22}/></span>
      <div className="combo-empty-copy"><b>No alerts use this Trader</b><p>“{selectedFilterTrader?.name || 'The selected Trader'}” isn’t included in any saved alert.</p></div>
      <button className="subtle-button" type="button" onClick={() => updateTraderFilter('')}>Show all alerts</button>
    </div>}
    {status === 'ready' && !rules.length && !filterTraderId && !creating && <div className="catalog-empty-state"><Bell size={24}/><h3>No Trader alerts yet</h3><p>Find shared holdings across your saved Traders without picking tokens first.</p></div>}
    {filteredRules.map(rule => {
      const needsSharedThreshold = rule.traders.length < 2 || rule.mode === 'any' || (rule.mode === 'k_of_n' && (rule.k ?? 0) < 2);
      const emailEnabled = Boolean(rule.emailEnabled), telegramEnabled = Boolean(rule.telegramEnabled);
      const hasSelectedDelivery = emailEnabled || telegramEnabled;
      const hasActiveDelivery = (emailEnabled && emailAvailable) || (telegramEnabled && telegramAvailable);
      return <article className="trader-overlap-rule" key={rule.id}>
      <header><div><h3>{rule.name}</h3><p>{needsSharedThreshold ? 'Needs a 2+ Trader threshold' : rule.mode === 'all' ? `All ${rule.traders.length}` : `At least ${rule.k}`} · {filterDescription(rule.acquisition)}</p></div>
        <div className="combo-alert-actions">
          <label className="combo-enabled-switch"><input type="checkbox" role="switch" aria-label={`Enable alert ${rule.name}`} checked={rule.enabled} disabled={busy || needsSharedThreshold} onChange={() => void toggle(rule)}/><span>{rule.enabled ? 'Enabled' : 'Disabled'}</span></label>
          <button type="button" className="combo-edit-alert-button" disabled={busy} aria-label={`Edit alert ${rule.name}`} onClick={() => editRule(rule)}><Pencil size={14}/>Edit alert</button>
          <button type="button" className="combo-delete-alert-button" disabled={busy} aria-label={`Delete alert ${rule.name}`} onClick={() => void remove(rule)}><Trash2 size={14}/>Delete alert</button>
        </div>
      </header>
      {needsSharedThreshold && <p role="status" className="scan-status">Edit this alert to use a threshold that requires at least two Traders before enabling it.</p>}
      {rule.scanStatus !== 'ready' && rule.enabled && <p role="status" className="scan-status"><LoaderCircle size={14}/> {rule.scanStatus === 'waiting_for_data' ? 'Waiting for fresh wallet data' : 'Scanning existing holdings'}</p>}
      <div className="trader-overlap-members">{rule.traders.map(({ person }) => <span key={person.id}><TraderAvatar name={person.name} avatarUrl={person.avatarUrl} size={20}/>{person.name}</span>)}</div>
      <section className="combo-delivery-panel" aria-label={`Notification channels for ${rule.name}`}>
        <div className="combo-delivery-heading">
          <b>Notifications</b>
          {hasActiveDelivery
            ? <span className="combo-delivery-active">Active: {[emailEnabled && emailAvailable ? 'Email' : null, telegramEnabled && telegramAvailable ? 'Telegram' : null].filter(Boolean).join(' · ')}</span>
            : <span className="combo-delivery-warning"><TriangleAlert size={14}/>{hasSelectedDelivery ? 'Selected channel unavailable' : 'No channels selected'}</span>}
        </div>
        {!hasSelectedDelivery && <div className="combo-no-channel-alert" role="status"><span className="combo-no-channel-icon"><TriangleAlert size={18}/></span><span className="combo-no-channel-copy"><b>No notification channel configured</b><small>This alert can still match, but it won’t send you a notification. Turn on Email or Telegram below.</small></span></div>}
        <div className="combo-delivery-controls">
          <label className={!emailAvailable || deliveryReadiness.loading ? 'is-disabled' : ''}><input type="checkbox" aria-label={`Email alerts for ${rule.name}`} checked={emailEnabled} disabled={busy || deliveryReadiness.loading || !emailAvailable} onChange={event => void updateDelivery(rule, 'email', event.target.checked)}/>Email</label>
          <label className={!telegramAvailable || deliveryReadiness.loading ? 'is-disabled' : ''}><input type="checkbox" aria-label={`Telegram alerts for ${rule.name}`} checked={telegramEnabled} disabled={busy || deliveryReadiness.loading || !telegramAvailable} onChange={event => void updateDelivery(rule, 'telegram', event.target.checked)}/>Telegram</label>
        </div>
        {deliveryReadiness.loading ? <p className="combo-delivery-reason">Checking notification setup…</p> : deliveryReadiness.error
          ? <p className="combo-delivery-reason">Could not verify notification setup. Review <Link href="/settings">Settings</Link>.</p>
          : <div className="combo-delivery-reasons">
            {!emailAvailable && <p className="combo-delivery-reason">Email is unavailable. {!deliveryReadiness.emailVerified ? <>Verify your contact email in <Link href="/settings">Settings</Link>.</> : <>Email delivery is not configured; see <Link href="/settings">Settings</Link>.</>}</p>}
            {!telegramAvailable && <p className="combo-delivery-reason">Telegram is unavailable. {!deliveryReadiness.telegramLinked ? <>Link Telegram in <Link href="/settings">Settings</Link>.</> : <>Telegram delivery is not configured; see <Link href="/settings">Settings</Link>.</>}</p>}
          </div>}
      </section>
      <div className="trader-overlap-events" aria-label={`Token history for ${rule.name}`}>
        {(rule.events ?? []).map(event => { const p = event.payload, coin = typeof p.coinName === 'string' ? p.coinName : String(p.coinAddress ?? 'Token'); const matched = event.type === 'matched'; const names = Array.isArray(p.traders) ? p.traders.filter((value): value is string => typeof value === 'string').join(', ') : 'No Traders'; const unknownNames = Array.isArray(p.unknownTraders) ? p.unknownTraders.filter((value): value is string => typeof value === 'string') : []; return <div className="trader-overlap-event" key={event.id}><CoinIcon name={coin} imageUrl={typeof p.coinImageUrl === 'string' ? p.coinImageUrl : null} size={30}/><div><b>{coin}</b><p>{matched ? 'Matched' : 'No longer matches'} · {typeof p.network === 'string' ? p.network : 'Chain'} · {names}</p>{unknownNames.length > 0 && <small><TriangleAlert size={12}/> Unknown acquisition source: {unknownNames.join(', ')} (counts for either filter)</small>}</div></div>; })}
        {!rule.events?.length && <p>No shared tokens matched yet.</p>}
      </div>
    </article>;
    })}
  </section>;
}
