'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, Building2, Info, RefreshCw, Search, ShieldCheck, Users } from 'lucide-react';

type JsonRecord = Record<string, unknown>;
type WindowChoice = '24h' | '7d' | '30d';
type Section = 'Business' | 'Accounts' | 'Operations';
type Account = {
  id: string; email: string | null; createdAt: string; xUsername: string | null; xDisplayName: string | null;
  workspace: { id: string; createdAt: string; notificationEmailVerified: boolean; telegramLinked: boolean; telegramUsername: string | null } | null;
  resources: { coins: number; traders: number; standaloneWallets: number };
  alerts: { saved: number; events: number };
};

function record(value: unknown): JsonRecord { return typeof value === 'object' && value !== null ? value as JsonRecord : {}; }
function list(value: unknown): JsonRecord[] { return Array.isArray(value) ? value.map(record) : []; }
function valueAt(source: unknown, key: string) { return record(source)[key]; }
function numberAt(source: unknown, key: string) { const value = valueAt(source, key); return typeof value === 'number' ? value : 0; }
function text(value: unknown) { return typeof value === 'string' ? value : '—'; }
function date(value: unknown) { if (typeof value !== 'string') return '—'; const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString(undefined, { timeZone: 'UTC' }); }
function dateOr(value: unknown, fallback: string) { return typeof value === 'string' ? date(value) : fallback; }
function maskedEmail(value: string | null) {
  if (!value) return 'No email set';
  const separator = value.lastIndexOf('@');
  if (separator < 1) return 'Email unavailable';
  return `${value.slice(0, 1)}***${value.slice(separator)}`;
}
function pendingAge(value: unknown) {
  if (typeof value !== 'number') return 'No pending records';
  if (value < 60) return `${value}s`;
  if (value < 3600) return `${Math.floor(value / 60)}m`;
  if (value < 86_400) return `${Math.floor(value / 3600)}h`;
  return `${Math.floor(value / 86_400)}d`;
}
function percent(numerator: number, denominator: number) { return denominator ? `${Math.round(numerator / denominator * 100)}%` : '—'; }
function trendBuckets(value: unknown, windowStart: unknown, generatedAt: unknown, unit: unknown) {
  if (typeof windowStart !== 'string' || typeof generatedAt !== 'string') return [];
  const step: 'hour' | 'day' = unit === 'hour' ? 'hour' : 'day';
  const values = new Map(list(value).map((point) => [text(point.bucket), numberAt(point, 'count')]));
  const cursor = new Date(windowStart);
  const end = new Date(generatedAt);
  if (step === 'hour') cursor.setUTCMinutes(0, 0, 0);
  else cursor.setUTCHours(0, 0, 0, 0);
  const endBucket = new Date(end);
  if (step === 'hour') endBucket.setUTCMinutes(0, 0, 0);
  else endBucket.setUTCHours(0, 0, 0, 0);
  const points: Array<{ bucket: string; count: number }> = [];
  while (cursor <= endBucket && points.length < 32) {
    const key = cursor.toISOString();
    points.push({ bucket: key, count: values.get(key) ?? 0 });
    if (step === 'hour') cursor.setUTCHours(cursor.getUTCHours() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return points;
}

function channelReliability(rows: unknown, channel: 'email' | 'telegram') {
  const matches = list(rows).filter((row) => row.channel === channel);
  const count = (status: string) => matches.filter((row) => row.status === status).reduce((sum, row) => sum + numberAt(row, 'count'), 0);
  const delivered = count('delivered');
  const failed = count('retryable_failure') + count('permanent_failure');
  const completed = delivered + failed;
  return { delivered, failed, blocked: count('blocked'), processing: count('processing'), rate: completed ? `${Math.round(delivered / completed * 100)}%` : '—' };
}

function TrendChart({ title, points, unit }: { title: string; points: Array<{ bucket: string; count: number }>; unit: unknown }) {
  const maximum = Math.max(1, ...points.map((point) => point.count));
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  return <article className="admin-trend-panel"><h4>{title}</h4>{points.length ? <div className="admin-trend-chart" role="img" aria-label={`${title} trend`}>
    {points.map((point, index) => <div className="admin-trend-column" key={point.bucket} title={`${date(point.bucket)} · ${point.count}`}><span style={{ height: `${point.count ? Math.max(5, point.count / maximum * 100) : 0}%` }} />{index % labelEvery === 0 || index === points.length - 1 ? <small>{unit === 'hour' ? new Date(point.bucket).toLocaleTimeString(undefined, { hour: 'numeric', timeZone: 'UTC' }) : new Date(point.bucket).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric', timeZone: 'UTC' })}</small> : <small aria-hidden="true">&nbsp;</small>}</div>)}
  </div> : <p className="admin-empty">No events in this window.</p>}</article>;
}
function errorMessage(payload: unknown, status: number) {
  if (status === 404) return 'Admin access is not available for this account.';
  const error = record(valueAt(payload, 'error'));
  return typeof error.message === 'string' ? error.message : 'The admin dashboard could not be loaded.';
}

async function getData(path: string) {
  const response = await fetch(`/backend/api/v1/admin/${path}`, { cache: 'no-store' });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(errorMessage(payload, response.status)), { status: response.status });
  return record(valueAt(payload, 'data'));
}

async function getAccountsPage(url: string) {
  const response = await fetch(url, { cache: 'no-store' });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(errorMessage(payload, response.status)), { status: response.status });
  const body = record(payload);
  return {
    rows: Array.isArray(body.data) ? body.data as Account[] : [],
    nextCursor: typeof record(body.pagination).nextCursor === 'string' ? record(body.pagination).nextCursor as string : null,
  };
}

function Metric({ label, value, note }: { label: string; value: React.ReactNode; note: string }) {
  return <article className="admin-metric"><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return <div className="admin-section-heading"><div><h2>{title}</h2><p>{description}</p></div></div>;
}

export default function AdminDashboard() {
  const [section, setSection] = useState<Section>('Business');
  const [windowChoice, setWindowChoice] = useState<WindowChoice>('7d');
  const [overview, setOverview] = useState<JsonRecord | null>(null);
  const [operations, setOperations] = useState<JsonRecord | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<JsonRecord | null>(null);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [business, ops] = await Promise.all([getData(`overview?window=${windowChoice}`), getData(`operations?window=${windowChoice}`)]);
      setOverview(business);
      setOperations(ops);
    } catch (failure) {
      const cause = failure as Error & { status?: number };
      setError({ message: cause.message, status: cause.status });
    } finally { setLoading(false); }
  }, [windowChoice]);

  const loadAccounts = useCallback(async (cursor?: string, replace = true) => {
    const params = new URLSearchParams({ limit: '25' });
    if (search) params.set('search', search);
    if (cursor) params.set('cursor', cursor);
    const page = await getAccountsPage(`/backend/api/v1/admin/accounts?${params}`);
    const rows = page.rows;
    setAccounts((previous) => replace ? rows : [...previous, ...rows]);
    setNextCursor(page.nextCursor);
  }, [search]);

  const reloadActiveSection = useCallback(() => {
    if (section !== 'Accounts') {
      void loadSummary();
      return;
    }
    setAccountsLoading(true);
    setError(null);
    void loadAccounts().catch((failure: Error & { status?: number }) => setError({ message: failure.message, status: failure.status })).finally(() => setAccountsLoading(false));
  }, [loadAccounts, loadSummary, section]);

  useEffect(() => { void loadSummary(); }, [loadSummary]);
  useEffect(() => {
    if (section !== 'Accounts') return;
    setAccountsLoading(true); setError(null);
    void loadAccounts().catch((failure: Error & { status?: number }) => setError({ message: failure.message, status: failure.status })).finally(() => setAccountsLoading(false));
  }, [loadAccounts, section]);

  async function openAccount(id: string) {
    setSelectedAccount(null); setError(null); setDetailLoading(true);
    try { setSelectedAccount(await getData(`accounts/${encodeURIComponent(id)}`)); }
    catch (failure) { const cause = failure as Error & { status?: number }; setError({ message: cause.message, status: cause.status }); }
    finally { setDetailLoading(false); }
  }

  const accountsMetric = record(valueAt(overview, 'accounts'));
  const workspacesMetric = record(valueAt(overview, 'workspaces'));
  const currentAdmin = record(valueAt(overview, 'currentAdmin'));
  const resources = record(valueAt(overview, 'resources'));
  const alerts = record(valueAt(overview, 'alerts'));
  const adoption = record(valueAt(overview, 'adoption'));
  const worker = record(valueAt(operations, 'worker'));
  const workerData = record(valueAt(worker, 'data'));
  const workerQuotas = record(valueAt(workerData, 'pumpdevSubscriptions'));
  const founder = record(valueAt(operations, 'founder'));
  const growth = record(valueAt(operations, 'growth'));
  const growthCurrent = record(valueAt(growth, 'current'));
  const growthPrevious = record(valueAt(growth, 'previous'));
  const growthSeries = record(valueAt(growth, 'series'));
  const signupFunnel = record(valueAt(operations, 'signupFunnel'));
  const deliveryReliability = list(valueAt(founder, 'deliveryReliability'));
  const delivery = record(valueAt(operations, 'delivery'));
  const deliveryQueue = record(valueAt(delivery, 'queue'));
  const definitions = record(valueAt(operations, 'definitions'));

  return <main className="main-area admin-page">
    <div className="admin-topline"><div><span className="admin-eyebrow"><ShieldCheck size={14} /> Private operator view</span><h1>Operations dashboard</h1><p>Read-only account adoption and service health from persisted SignalDesk records.</p></div>
      <label className="admin-window">UTC window<select value={windowChoice} onChange={(event) => setWindowChoice(event.target.value as WindowChoice)}><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></select></label>
    </div>
    <div className="admin-toolbar"><div className="admin-tabs" role="tablist" aria-label="Admin dashboard sections">{(['Business', 'Accounts', 'Operations'] as Section[]).map((item) => <button key={item} type="button" role="tab" aria-selected={section === item} onClick={() => { if (item === 'Accounts') setAccountsLoading(true); setSection(item); }}>{item === 'Business' ? <Building2 size={15} /> : item === 'Accounts' ? <Users size={15} /> : <Activity size={15} />}{item}</button>)}</div>
      <button type="button" className="admin-refresh" onClick={reloadActiveSection} disabled={section === 'Accounts' ? accountsLoading : loading}><RefreshCw size={14} /> Refresh</button></div>

    {loading && section !== 'Accounts' && <div className="admin-state" role="status">Loading private dashboard data…</div>}
    {error && <div className={`admin-state admin-error${error.status === 404 ? ' admin-denied' : ''}`} role="alert"><AlertTriangle size={17} /><div><strong>{error.status === 404 ? 'Access unavailable' : 'Dashboard unavailable'}</strong><p>{error.message}</p><button type="button" onClick={reloadActiveSection}>Try again</button></div></div>}

    {!loading && !error && section === 'Business' && overview && <section role="tabpanel" aria-label="Business">
      <SectionHeading title="Business overview" description={`Current account and feature adoption · signups since ${date(valueAt(overview, 'windowStart'))} UTC`} />
      <div className="admin-context-note"><Info size={16} /><p><strong>These are database-wide totals, not just your account.</strong> Every SignalDesk signup automatically creates one account, one personal workspace, and a default notification-preferences row. Local databases can also contain leftover test/development accounts, which are counted here. Matching totals do not mean those workspaces belong to you or that each account has created an alert. Use the Accounts tab to review account creation dates and public X names where available.</p></div>
      <div className="admin-metrics-grid">
        <Metric label="Accounts" value={numberAt(accountsMetric, 'total')} note={`${numberAt(accountsMetric, 'signups')} signed up since the UTC date above`} />
        <Metric label="Personal workspaces" value={numberAt(workspacesMetric, 'total')} note="One is automatically created for each account · Workspace rows" />
        <Metric label="Your workspace" value={numberAt(currentAdmin, 'workspaceCount')} note="Workspace attached to the signed-in admin account only" />
        <Metric label="X-linked accounts" value={numberAt(accountsMetric, 'xLinked')} note="Accounts with an X OAuth identity · not an active-user count" />
        <Metric label="Verified notification emails" value={numberAt(accountsMetric, 'verifiedNotificationEmail')} note="Workspace notification address verified · address hidden" />
        <Metric label="Telegram-linked workspaces" value={numberAt(accountsMetric, 'telegramLinkedWorkspaces')} note="A Telegram account is linked to the workspace" />
        <Metric label="Saved Traders" value={numberAt(resources, 'traders')} note="Saved watchlist Trader entries · WatchlistPerson rows" />
        <Metric label="Standalone wallets" value={numberAt(resources, 'standaloneWallets')} note="Saved wallets not attached to a Trader" />
        <Metric label="Watched coins" value={numberAt(resources, 'watchedCoins')} note="Saved coin entries · WatchedCoin rows" />
        <Metric label="Alert rules: saved / enabled / matching" value={`${numberAt(alerts, 'saved')} / ${numberAt(alerts, 'enabled')} / ${numberAt(alerts, 'active')}`} note="ComboWatchlist rules · matching means currently qualifies, not active users" />
        <Metric label="Alert events" value={numberAt(alerts, 'events')} note="Alert history records · all time, not a rule count" />
        <Metric label="Enabled notification preferences" value={numberAt(alerts, 'enabledPreferences')} note="Default account-level settings · not saved alert rules" />
      </div>
      <div className="admin-panel"><h3>Current feature adoption</h3><p>Each ratio is the number of distinct accounts (or workspaces for alert rules) using that feature divided by all accounts (or workspaces). The count below each percentage is numerator / denominator.</p><div className="admin-adoption-grid">{[['Coins', adoption.coinAccounts], ['Traders', adoption.traderAccounts], ['Wallets', adoption.walletAccounts], ['Enabled alert rules', adoption.alertWorkspaces]].map(([label, value]) => { const rate = record(value); return <div key={String(label)}><span>{String(label)}</span><strong>{numberAt(rate, 'percentage')}%</strong><small>{numberAt(rate, 'numerator')} / {numberAt(rate, 'denominator')}</small></div>; })}</div></div>
      <div className="admin-not-tracked"><strong>Not tracked (no estimates shown)</strong><span>Revenue · billing/plans · provider spend · email engagement · reliable active-user or session recency</span></div>
    </section>}

    {!error && section === 'Accounts' && <section role="tabpanel" aria-label="Accounts">
      <SectionHeading title="Account directory" description="One page at a time. Email is masked in the table (hover to reveal); sessions, provider payloads, and wallet addresses are not shown." />
      <form className="admin-search" onSubmit={(event) => { event.preventDefault(); setSearch(searchText.trim()); setSelectedAccount(null); }}><Search size={16} /><input aria-label="Search by account UUID or X username" placeholder="Search account UUID or X username" value={searchText} onChange={(event) => setSearchText(event.target.value)} /><button type="submit">Search</button></form>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>X username</th><th>Email</th><th>Telegram</th><th>Created (UTC)</th><th>Resources</th><th>Alerts</th><th>Details</th></tr></thead><tbody>{accounts.map((account) => <tr key={account.id}><td><span className="admin-account-name">{account.xUsername ? `@${account.xUsername}` : 'No X username'}</span>{account.xDisplayName && <small>{account.xDisplayName}</small>}</td><td>{!account.email ? 'Not set' : !account.workspace?.notificationEmailVerified ? 'Not verified' : <span className="admin-email" title={account.email}>{maskedEmail(account.email)}</span>}</td><td>{account.workspace?.telegramLinked ? account.workspace.telegramUsername ? `@${account.workspace.telegramUsername}` : 'Linked (username unavailable)' : 'Not linked'}</td><td>{date(account.createdAt)}</td><td>{account.resources.coins} coins · {account.resources.traders} Traders · {account.resources.standaloneWallets} wallets</td><td>{account.alerts.saved} saved · {account.alerts.events} events</td><td><button className="admin-detail-button" type="button" aria-label={`View details for ${account.xUsername ? `@${account.xUsername}` : account.id}`} onClick={() => void openAccount(account.id)}>View</button></td></tr>)}</tbody></table>{!accounts.length && <p className="admin-empty">{accountsLoading ? 'Loading accounts…' : 'No matching accounts.'}</p>}</div>
      {accountsLoading && accounts.length > 0 && <p className="admin-loading-inline" role="status">Updating accounts…</p>}
      {nextCursor && <button type="button" className="admin-more" disabled={accountsLoading} onClick={() => { setAccountsLoading(true); void loadAccounts(nextCursor, false).catch((failure: Error & { status?: number }) => setError({ message: failure.message, status: failure.status })).finally(() => setAccountsLoading(false)); }}>{accountsLoading ? 'Loading…' : 'Load more accounts'}</button>}
      {detailLoading && <p className="admin-loading-inline" role="status">Loading account summary…</p>}
      {selectedAccount && <div className="admin-panel admin-account-detail"><h3>Account usage summary</h3><p>{text(selectedAccount.id)} · created {date(selectedAccount.createdAt)}</p><pre>{JSON.stringify(record(valueAt(selectedAccount, 'usage')), null, 2)}</pre><button type="button" onClick={() => setSelectedAccount(null)}>Close summary</button></div>}
    </section>}

    {!loading && !error && section === 'Operations' && operations && <section role="tabpanel" aria-label="Operations">
      <SectionHeading title="Founder overview" description={`Adoption, setup, and delivery · rolling ${windowChoice} UTC window; growth compares with the previous equal-length period`} />
      <div className="admin-metrics-grid">
        <Metric label="Accounts" value={numberAt(accountsMetric, 'total')} note={`${numberAt(growthCurrent, 'signups')} new · ${numberAt(growthPrevious, 'signups')} previous window`} />
        <Metric label="Saved coins" value={numberAt(resources, 'watchedCoins')} note={`${numberAt(growthCurrent, 'coins')} added · ${numberAt(growthPrevious, 'coins')} previous window`} />
        <Metric label="Saved Traders" value={numberAt(resources, 'traders')} note={`${numberAt(growthCurrent, 'traders')} added · ${numberAt(growthPrevious, 'traders')} previous window`} />
        <Metric label="Alert rules · saved / enabled / matching" value={`${numberAt(alerts, 'saved')} / ${numberAt(alerts, 'enabled')} / ${numberAt(alerts, 'active')}`} note="Matching means currently qualifies; not active users" />
        <Metric label="Accounts with alert rules" value={numberAt(founder, 'accountsWithAlertRules')} note="Distinct accounts with at least one saved rule" />
        <Metric label="Accounts with 2+ rules" value={numberAt(founder, 'accountsWithMultipleAlertRules')} note="Distinct accounts with more than one saved rule" />
        <Metric label="Successful deliveries" value={numberAt(growthCurrent, 'delivered')} note={`${numberAt(growthPrevious, 'delivered')} previous window · delivered attempts`} />
      </div>

      <div className="admin-panel admin-growth-panel"><h3>Growth trends</h3><p>Persisted additions and successful deliveries by UTC {text(valueAt(growth, 'unit'))}. Empty buckets are zero; these are event counts, not unique users.</p><div className="admin-growth-grid">{[['Signups', 'signups'], ['Coins added', 'coins'], ['Traders added', 'traders'], ['Alert rules created', 'alertRules'], ['Deliveries succeeded', 'delivered']].map(([title, metric]) => <TrendChart key={metric} title={String(title)} points={trendBuckets(valueAt(growthSeries, String(metric)), valueAt(operations, 'windowStart'), valueAt(operations, 'generatedAt'), valueAt(growth, 'unit'))} unit={valueAt(growth, 'unit')} />)}</div></div>

      <div className="admin-panel admin-funnel"><h3>Signup setup milestones</h3><p>Current setup status for accounts created in this window—not retention, activity, or time-to-conversion.</p><div className="admin-adoption-grid">{[['Signed up', signupFunnel.signups], ['Saved a resource', signupFunnel.withSavedResource], ['Created an alert rule', signupFunnel.withAlertRule], ['Set up delivery', signupFunnel.withDeliveryChannel]].map(([label, value]) => { const total = numberAt(signupFunnel, 'signups'); const count = typeof value === 'number' ? value : 0; return <div key={String(label)}><span>{String(label)}</span><strong>{count}</strong><small>{percent(count, total)} of {total} signups</small></div>; })}</div><small className="admin-definition">{text(valueAt(signupFunnel, 'definition'))}</small></div>

      <div className="admin-panel admin-reliability"><h3>Delivery reliability</h3><p>Attempt outcomes by channel in this window. Completion rate = delivered / (delivered + failed); blocked and in-progress attempts are separate.</p><div className="admin-reliability-grid">{(['email', 'telegram'] as const).map((channel) => { const stats = channelReliability(deliveryReliability, channel); return <div key={channel}><span>{channel}</span><strong>{stats.rate}</strong><small>{stats.delivered} delivered · {stats.failed} failed</small><small>{stats.blocked} blocked · {stats.processing} processing</small></div>; })}</div></div>

      <div className={`admin-delivery-health${valueAt(deliveryQueue, 'stale') === true ? ' is-stale' : numberAt(deliveryQueue, 'blockedCount') > 0 ? ' has-blocked' : ''}`}>
        <div className="admin-delivery-heading"><div><h3>Notification delivery</h3><p>Current queue status, independent of the selected reporting window</p></div><strong>{valueAt(deliveryQueue, 'stale') === true ? 'Attention needed' : numberAt(deliveryQueue, 'blockedCount') > 0 ? 'Blocked items' : 'Queue status'}</strong></div>
        {valueAt(deliveryQueue, 'stale') === true && <p className="admin-delivery-warning" role="alert"><AlertTriangle size={16} /> {valueAt(deliveryQueue, 'staleStatus') === 'pending' ? 'A due pending delivery is overdue' : 'A processing delivery has not updated'} for {pendingAge(valueAt(deliveryQueue, 'staleAgeSeconds'))} (alert threshold: {pendingAge(valueAt(deliveryQueue, 'staleThresholdSeconds'))}). Check the worker and delivery configuration.</p>}
        {numberAt(deliveryQueue, 'blockedCount') > 0 && <p className="admin-delivery-blocked">{numberAt(deliveryQueue, 'blockedCount')} deliveries are blocked and may need configuration or user action.</p>}
        <div className="admin-delivery-stats"><div><span>Pending</span><strong>{numberAt(deliveryQueue, 'pendingCount')}</strong></div><div><span>Processing</span><strong>{numberAt(deliveryQueue, 'processingCount')}</strong></div><div><span>Blocked</span><strong>{numberAt(deliveryQueue, 'blockedCount')}</strong></div><div><span>Oldest pending</span><strong>{pendingAge(valueAt(deliveryQueue, 'oldestPendingAgeSeconds'))}</strong></div></div>
        <div className="admin-delivery-timestamps"><span>Last outbox update: <b>{dateOr(valueAt(deliveryQueue, 'lastOutboxActivityAt'), 'No outbox updates recorded')}</b></span><span>Last delivery attempt: <b>{dateOr(valueAt(deliveryQueue, 'lastDeliveryAttemptAt'), 'No delivery attempts recorded')}</b></span></div>
        {valueAt(deliveryQueue, 'stale') !== true && numberAt(deliveryQueue, 'blockedCount') === 0 && <p className="admin-delivery-ok">{numberAt(deliveryQueue, 'pendingCount') === 0 && numberAt(deliveryQueue, 'processingCount') === 0 ? 'No pending deliveries.' : `Active queue is within the ${pendingAge(valueAt(deliveryQueue, 'staleThresholdSeconds'))} alert threshold.`}</p>}
      </div>

      <details className="admin-diagnostics"><summary>Technical diagnostics · sync, ingestion, and providers</summary>
        <div className="admin-panel admin-worker"><div><h3>Worker runtime</h3><p>Private health lookup · statuses and quotas only</p></div><strong className={`admin-status status-${text(valueAt(worker, 'status'))}`}>{text(valueAt(worker, 'status'))}</strong><small>{text(valueAt(worker, 'reason'))}</small>{Object.entries(record(valueAt(workerData, 'statuses'))).map(([key, value]) => <span key={key}>{key}: <b>{text(value)}</b></span>)}{typeof workerQuotas.limit === 'number' && <span>PumpDev quota: <b>{numberAt(workerQuotas, 'wallets')} wallets / {numberAt(workerQuotas, 'limit')} · {numberAt(workerQuotas, 'tokens')} tokens · {numberAt(workerQuotas, 'omitted')} omitted</b></span>}</div>
        <div className="admin-panel"><h3>Provider configuration</h3><div className="admin-inline-grid">{Object.entries(record(valueAt(operations, 'providers'))).map(([key, value]) => <span key={key}>{key}: <b>{value ? 'configured' : 'not configured'}</b></span>)}</div></div>
        <div className="admin-ops-grid">
          <div className="admin-panel"><h3>Provider sync runs</h3><p>{text(valueAt(definitions, 'source'))}</p>{list(record(valueAt(operations, 'sync')).aggregates).length ? list(record(valueAt(operations, 'sync')).aggregates).map((row, index) => <div className="admin-row" key={index}><span>{text(row.provider)} · {text(row.status)} · {text(row.errorCode)}</span><b>{numberAt(row, 'runs')} runs</b><small>{numberAt(row, 'recordsRead')} read / {numberAt(row, 'recordsWritten')} written</small></div>) : <p className="admin-empty">No sync runs in this window.</p>}</div>
          <div className="admin-panel"><h3>Provider sync state</h3>{list(record(valueAt(operations, 'sync')).states).length ? list(record(valueAt(operations, 'sync')).states).map((row, index) => <div className="admin-row" key={index}><span>{text(row.provider)} · {numberAt(row, 'resources')} resources</span><small>Holdings {text(row.holdingsStatus)} · trades {text(row.tradesStatus)} · {text(row.errorCode)}</small></div>) : <p className="admin-empty">No saved sync states.</p>}</div>
          <div className="admin-panel"><h3>Ingestion events</h3>{list(valueAt(operations, 'ingestion')).length ? list(valueAt(operations, 'ingestion')).map((row, index) => <div className="admin-row" key={index}><span>{text(row.provider)} · {text(row.eventType)} · {text(row.dataMode)}</span><b>{numberAt(row, 'count')}</b><small>Error code: {text(row.errorCode)}</small></div>) : <p className="admin-empty">No ingestion events in this window.</p>}</div>
          <div className="admin-panel"><h3>Outbox and attempts by reporting window</h3>{list(record(valueAt(operations, 'delivery')).outbox).length ? list(record(valueAt(operations, 'delivery')).outbox).map((row, index) => <div className="admin-row" key={`o${index}`}><span>Outbox · {text(row.channel)} · {text(row.status)} · {text(row.errorCode)}</span><b>{numberAt(row, 'count')}</b></div>) : <p className="admin-empty">No outbox changes in this window.</p>}{list(record(valueAt(operations, 'delivery')).attempts).map((row, index) => <div className="admin-row" key={`a${index}`}><span>Attempt · {text(row.status)} · {text(row.errorCode)}</span><b>{numberAt(row, 'count')}</b></div>)}</div>
        </div>
      </details>
      <div className="admin-not-tracked"><strong>Metric limitations</strong><span>{text(valueAt(definitions, 'privacy'))}. These are saved-record counts, not revenue or grant outcomes. Worker unknown/unavailable is not healthy.</span></div>
    </section>}
  </main>;
}
