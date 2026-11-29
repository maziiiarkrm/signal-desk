'use client';

import React, { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bell, LoaderCircle, Plus, RefreshCw, Search, Trash2, TriangleAlert } from 'lucide-react';
import { CoinIcon } from './coin-icon';
import { TraderAvatar } from './trader-avatar';
import { UiDropdown } from './ui-dropdown';

type Person = { id: string; name: string; avatarUrl?: string | null; wallets?: Array<{ network: 'solana' | 'robinhood' }> };
type Event = { id: string; type: 'matched' | 'lost'; createdAt: string; payload: Record<string, unknown> };
type Rule = { id: string; name: string; mode: 'any' | 'all' | 'k_of_n'; k: number | null; acquisition: 'buy' | 'transfer' | 'any'; enabled: boolean; scanStatus: string; emailEnabled: boolean; telegramEnabled: boolean; traders: Array<{ person: Person }>; events?: Event[] };
type Catalog = { people: Person[] };
type LoadState = 'loading' | 'ready' | 'error';

function record(value: unknown): Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function message(value: unknown) { const error = record(record(value).error); return typeof error.message === 'string' ? error.message : 'Request failed.'; }
async function csrf() {
  const response = await fetch('/backend/api/v1/auth/csrf');
  const data = record(record(await response.json()).data);
  if (!response.ok || typeof data.csrfToken !== 'string') throw new Error('Sign in before changing Trader alerts.');
  return data.csrfToken;
}

export function TraderOverlapAlerts() {
  const [people, setPeople] = useState<Person[]>([]), [rules, setRules] = useState<Rule[]>([]);
  const [status, setStatus] = useState<LoadState>('loading'), [error, setError] = useState('');
  const [creating, setCreating] = useState(false), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const [name, setName] = useState(''), [selected, setSelected] = useState<string[]>([]), [traderSearch, setTraderSearch] = useState('');
  const [mode, setMode] = useState<'any' | 'all' | 'k_of_n'>('any'), [k, setK] = useState('1');
  const [acquisition, setAcquisition] = useState<'buy' | 'transfer' | 'any'>('any');
  const [emailEnabled, setEmailEnabled] = useState(false), [telegramEnabled, setTelegramEnabled] = useState(false);
  const visiblePeople = people.filter(person => person.name.toLowerCase().includes(traderSearch.trim().toLowerCase()));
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

  async function mutate(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) {
    const token = await csrf();
    const response = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': token }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (!response.ok) throw new Error(message(await response.json().catch(() => null)));
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    const threshold = mode === 'k_of_n' ? Number(k) : null;
    if (!name.trim() || !selected.length || (mode === 'k_of_n' && (!Number.isInteger(threshold) || threshold! < 1 || threshold! > selected.length))) {
      setError('Enter a name, select Traders, and choose a valid threshold.'); return;
    }
    setBusy(true);
    try {
      await mutate('/backend/api/v1/watchlist/trader-overlap-alerts', 'POST', { name: name.trim(), traderIds: selected, mode, k: threshold, acquisition, emailEnabled, telegramEnabled });
      setName(''); setSelected([]); setCreating(false); setNotice('Trader alert saved. Scanning existing holdings.'); await load(false);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save Trader alert.'); }
    finally { setBusy(false); }
  }
  async function toggle(rule: Rule) {
    setBusy(true);
    try { await mutate(`/backend/api/v1/watchlist/trader-overlap-alerts/${rule.id}`, 'PATCH', { enabled: !rule.enabled }); await load(false); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update Trader alert.'); }
    finally { setBusy(false); }
  }
  async function remove(rule: Rule) {
    if (!window.confirm(`Delete Trader alert “${rule.name}” and its history?`)) return;
    setBusy(true);
    try { await mutate(`/backend/api/v1/watchlist/trader-overlap-alerts/${rule.id}`, 'DELETE'); await load(false); setNotice('Trader alert deleted.'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not delete Trader alert.'); }
    finally { setBusy(false); }
  }
  const filterDescription = (value: string) => value === 'buy' ? 'Buy only' : value === 'transfer' ? 'Transfer only' : 'Any buy or incoming transfer';
  return <section className="trader-overlap-alerts" aria-label="Trader overlap alerts">
    <header className="catalog-header"><div><span className="eyebrow">Trader overlap</span><h2>Shared token alerts</h2><p>Select Traders, not coins. We’ll notify you when enough of them hold the same token.</p></div>
      <button type="button" className="btn btn-primary" onClick={() => setCreating(v => !v)}><Plus size={16}/>{creating ? 'Cancel' : rules.length ? 'Create Trader alert' : 'Create your first Trader alert'}</button>
    </header>
    {notice && <p role="status" className="catalog-notice">{notice}</p>}{error && <p role="alert" className="error-message">{error}</p>}
    {creating && <form className="catalog-form trader-alert-form" onSubmit={create}>
      <label>Alert name<input aria-label="Alert name" value={name} onChange={e => setName(e.target.value)} maxLength={64} required /></label>
      <fieldset className="combo-selector trader-alert-trader-selector"><legend>Select Traders</legend>{people.length ? <>
        <label className="combo-selector-search"><Search size={14} aria-hidden="true"/><input type="search" aria-label="Search Traders by name" placeholder="Search Traders…" value={traderSearch} onChange={event => setTraderSearch(event.target.value)}/></label>
        <div className="combo-options-list" aria-label="Saved Traders">{visiblePeople.map(person => <label key={person.id} className="combo-option">
          <input type="checkbox" checked={selected.includes(person.id)} onChange={event => setSelected(current => event.target.checked ? [...current, person.id] : current.filter(id => id !== person.id))}/>
          <TraderAvatar name={person.name} avatarUrl={person.avatarUrl} size={28}/>
          <span><b>{person.name}</b><small>Trader · {person.wallets?.length ?? 0} wallet(s)</small></span>
        </label>)}{visiblePeople.length === 0 && <span className="catalog-empty">No Traders match this search.</span>}</div>
      </> : <p>Save Traders in Watchlist before creating this alert.</p>}</fieldset>
      <label>Holder threshold<UiDropdown
        ariaLabel="Holder threshold"
        value={mode}
        onChange={value => setMode(value as typeof mode)}
        options={[
          { value: 'any', label: 'Any selected Trader' },
          { value: 'all', label: 'All selected Traders' },
          { value: 'k_of_n', label: 'At least K selected Traders' },
        ]}
      /></label>
      {mode === 'k_of_n' && <label>Required matching Traders<input aria-label="Required matching Traders" type="number" min="1" max={selected.length || 1} value={k} onChange={e => setK(e.target.value)} /></label>}
      <label>Acquisition filter<select aria-label="Acquisition filter" value={acquisition} onChange={e => setAcquisition(e.target.value as typeof acquisition)}><option value="buy">Buy only</option><option value="transfer">Transfer only</option><option value="any">Any of these (buy or transfer)</option></select></label>
      <fieldset><legend>Notification channels</legend><label><input type="checkbox" checked={emailEnabled} onChange={e => setEmailEnabled(e.target.checked)}/> Email</label><label><input type="checkbox" checked={telegramEnabled} onChange={e => setTelegramEnabled(e.target.checked)}/> Telegram</label></fieldset>
      <p className="form-note">Native SOL and ETH are excluded. The first scan checks existing holdings; incomplete source history counts as unknown.</p>
      <button type="submit" className="btn btn-primary" disabled={busy || !people.length}>{busy ? 'Saving…' : 'Save alert'}</button>
    </form>}
    {status === 'loading' && <p role="status">Loading Trader alerts…</p>}
    {status === 'error' && <button type="button" className="btn btn-secondary" onClick={() => void load()}><RefreshCw size={15}/>Retry</button>}
    {status === 'ready' && !rules.length && !creating && <div className="catalog-empty-state"><Bell size={24}/><h3>No Trader alerts yet</h3><p>Find shared holdings across your saved Traders without picking tokens first.</p></div>}
    {rules.map(rule => <article className="trader-overlap-rule" key={rule.id}>
      <header><div><h3>{rule.name}</h3><p>{rule.mode === 'all' ? `All ${rule.traders.length}` : rule.mode === 'any' ? 'At least 1' : `At least ${rule.k}`} of {rule.traders.length} Traders · {filterDescription(rule.acquisition)}</p></div><span className={`status-pill ${rule.enabled ? 'is-active' : ''}`}>{rule.enabled ? 'Enabled' : 'Disabled'}</span></header>
      {rule.scanStatus !== 'ready' && rule.enabled && <p role="status" className="scan-status"><LoaderCircle size={14}/> {rule.scanStatus === 'waiting_for_data' ? 'Waiting for fresh wallet data' : 'Scanning existing holdings'}</p>}
      <div className="trader-overlap-members">{rule.traders.map(({ person }) => <span key={person.id}><TraderAvatar name={person.name} avatarUrl={person.avatarUrl} size={20}/>{person.name}</span>)}</div>
      <div className="trader-overlap-events" aria-label={`Token history for ${rule.name}`}>
        {(rule.events ?? []).map(event => { const p = event.payload, coin = typeof p.coinName === 'string' ? p.coinName : String(p.coinAddress ?? 'Token'); const matched = event.type === 'matched'; const names = Array.isArray(p.traders) ? p.traders.filter((value): value is string => typeof value === 'string').join(', ') : 'No Traders'; const unknownNames = Array.isArray(p.unknownTraders) ? p.unknownTraders.filter((value): value is string => typeof value === 'string') : []; return <div className="trader-overlap-event" key={event.id}><CoinIcon name={coin} imageUrl={typeof p.coinImageUrl === 'string' ? p.coinImageUrl : null} size={30}/><div><b>{coin}</b><p>{matched ? 'Matched' : 'No longer matches'} · {typeof p.network === 'string' ? p.network : 'Chain'} · {names}</p>{unknownNames.length > 0 && <small><TriangleAlert size={12}/> Unknown acquisition source: {unknownNames.join(', ')} (counts for either filter)</small>}</div></div>; })}
        {!rule.events?.length && <p>No shared tokens matched yet.</p>}
      </div>
      <footer><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void toggle(rule)}>{rule.enabled ? 'Disable alert' : 'Enable alert'}</button><button type="button" className="btn btn-danger" disabled={busy} aria-label={`Delete alert ${rule.name}`} onClick={() => void remove(rule)}><Trash2 size={15}/>Delete</button></footer>
    </article>)}
  </section>;
}
