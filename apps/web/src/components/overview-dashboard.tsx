'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { TraderAvatar } from './trader-avatar';
import { CoinLabel, CoinIcon } from './coin-icon';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Clock3,
  RefreshCw,
  ShieldCheck,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

type Network = 'solana' | 'robinhood';
type OverviewCombo = {
  id: string;
  name: string;
  enabled?: boolean;
  isActive: boolean;
  evaluationStatus: 'determinate' | 'indeterminate';
  evaluationError: string | null;
  freshness: 'fresh' | 'stale' | 'unavailable';
  matchedCoinCount: number;
  matchCounts: Array<{ coinId: string; matchedHolders: number; qualifies: boolean }> | null;
  lastFreshObservationAt: string | null;
  emailEnabled: boolean;
  telegramEnabled: boolean;
  notificationFrequency?: 'once' | 'every_check' | 'limited';
  notificationLimit?: number | null;
  people: Array<{ person: { id: string; name: string } }>;
  wallets: Array<{ wallet: { id: string; label: string | null; address: string } }>;
  coins: Array<{ coin: {
    id: string;
    network: Network;
    address: string;
    alias: string | null;
    metadataName: string | null;
    metadataSymbol: string | null;
    metadataImageUrl?: string | null;
  } }>;
  events: Array<{ id: string; type: string; occurredAt: string | null; createdAt: string; payload: unknown }>;
};

type OverviewEvent = {
  id: string;
  type: string;
  occurredAt: string | null;
  createdAt: string;
  payload: unknown;
  combo: { name: string };
};

type MonitoringNetwork = {
  network: Network;
  status: string;
  walletCount: number;
  coinCount: number;
  lastSuccessfulSyncAt: string | null;
  lastRun: { finishedAt: string | null; startedAt: string } | null;
};

type OverviewData = {
  combos: OverviewCombo[];
  events: OverviewEvent[];
  monitoring: MonitoringNetwork[];
  traderCount: number;
  walletCount: number;
  coinCount: number;
  emailReady: boolean;
  telegramReady: boolean;
  checkIntervalMs: number;
};

type LoadState = 'loading' | 'ready' | 'error';

const emptyData: OverviewData = {
  combos: [],
  events: [],
  monitoring: [],
  traderCount: 0,
  walletCount: 0,
  coinCount: 0,
  emailReady: false,
  telegramReady: false,
  checkIntervalMs: 60_000,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function arrayFrom(payload: unknown) {
  return isRecord(payload) && Array.isArray(payload.data) ? payload.data : [];
}

function errorText(payload: unknown, fallback: string) {
  if (isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === 'string')
    return payload.error.message;
  return fallback;
}

function coinLabel(coin: OverviewCombo['coins'][number]['coin']) {
  return coin.alias || coin.metadataName || coin.metadataSymbol || coin.address;
}

function networkLabel(network: Network) {
  return network === 'solana' ? 'Solana' : 'Robinhood Chain';
}

function formatInterval(intervalMs: number) {
  const minutes = intervalMs / 60_000;
  const value = Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1);
  return `${value} min`;
}

function notificationFrequencyLabel(
  frequency: OverviewCombo['notificationFrequency'],
  limit: number | null | undefined,
  intervalMs: number,
) {
  if (frequency === 'every_check') return `Every check · ${formatInterval(intervalMs)}`;
  if (frequency === 'limited') return `First ${limit ?? 1} checks`;
  return 'Once per match';
}

function formatAge(value: string | null | undefined) {
  if (!value) return 'No successful check yet';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'Checked just now';
  if (seconds < 3600) return `Checked ${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `Checked ${Math.floor(seconds / 3600)} hr ago`;
  return `Checked ${Math.floor(seconds / 86_400)} days ago`;
}

function eventLabel(type: string) {
  if (type === 'qualified') return 'Qualified';
  if (type === 'reactivated') return 'Reactivated';
  if (type === 'qualification_reminder') return 'Still qualifying';
  if (type === 'deactivated') return 'No longer qualifies';
  if (type === 'activity') return 'Holder activity';
  return 'Alert updated';
}

function eventCoinSummary(payload: unknown) {
  if (!isRecord(payload)) return '';
  const count = typeof payload.matchedCoinCount === 'number'
    ? `${payload.matchedCoinCount} qualifying ${payload.matchedCoinCount === 1 ? 'coin' : 'coins'}`
    : '';
  const matchedCoins = Array.isArray(payload.matchedCoins)
    ? payload.matchedCoins.filter(isRecord)
    : [];
  const labels = matchedCoins.map((coin) => {
    const name = typeof coin.coinName === 'string'
      ? coin.coinName
      : typeof coin.coinSymbol === 'string'
        ? coin.coinSymbol
        : 'Selected coin';
    return typeof coin.coinSymbol === 'string' && coin.coinSymbol !== name
      ? `${name} (${coin.coinSymbol})`
      : name;
  });
  return [count, labels.join(', ')].filter(Boolean).join(' · ');
}

function eventTypeClass(type: string) {
  if (type === 'qualified' || type === 'reactivated') return 'is-positive';
  if (type === 'deactivated') return 'is-warning';
  return 'is-neutral';
}

function eventObservedAt(event: OverviewEvent) {
  return event.occurredAt ?? event.createdAt;
}

function hasDeliveryGap(combo: OverviewCombo, emailReady: boolean, telegramReady: boolean) {
  return (!combo.emailEnabled && !combo.telegramEnabled) ||
    (combo.emailEnabled && !emailReady) ||
    (combo.telegramEnabled && !telegramReady);
}

function deliveryGapDescription(combo: OverviewCombo, emailReady: boolean, telegramReady: boolean) {
  if (!combo.emailEnabled && !combo.telegramEnabled) return 'No notification channel selected';
  const missing = [
    combo.emailEnabled && !emailReady ? 'Email setup incomplete' : null,
    combo.telegramEnabled && !telegramReady ? 'Telegram is not ready' : null,
  ].filter(Boolean);
  return missing.join(' · ') || 'Review notification setup';
}

function matchesForCombo(combo: OverviewCombo): Array<Record<string, unknown>> {
  const recentMatch = combo.events.find((event) =>
    ['qualified', 'reactivated', 'qualification_reminder'].includes(event.type),
  );
  const payload = isRecord(recentMatch?.payload) ? recentMatch.payload : null;
  const matchedCoins = payload && Array.isArray(payload.matchedCoins)
    ? payload.matchedCoins.filter(isRecord)
    : [];
  if (matchedCoins.length) return matchedCoins.map((matched) => ({
    ...matched,
    coinImageUrl: typeof matched.coinImageUrl === 'string' ? matched.coinImageUrl : combo.coins.find(({ coin }) => coin.id === matched.coinId)?.coin.metadataImageUrl ?? null,
  }));
  const qualifyingIds = new Set(
    (combo.matchCounts ?? []).filter((match) => match.qualifies).map((match) => match.coinId),
  );
  return combo.coins
    .filter(({ coin }) => qualifyingIds.has(coin.id))
    .map(({ coin }) => ({
      coinName: coin.alias || coin.metadataName || null,
      coinSymbol: coin.metadataSymbol,
      coinImageUrl: coin.metadataImageUrl ?? null,
      network: coin.network,
      qualifies: true,
      holders: [],
    }));
}

function monitoringState(status: string) {
  const labels: Record<string, string> = {
    live: 'Live',
    syncing: 'Checking wallets',
    'waiting-for-first-sync': 'First check pending',
    'waiting-for-watchlist': 'No wallet/coin pairs',
    'waiting-for-credentials': 'Waiting for setup',
    delayed: 'Delayed',
    degraded: 'Partial data',
    provider_error: 'Provider error',
    unavailable: 'Unavailable',
    unconfigured: 'Public RPC unavailable',
  };
  return labels[status] ?? status.replaceAll('-', ' ');
}

export function OverviewDashboard() {
  const [data, setData] = useState<OverviewData>(emptyData);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setState('loading');
    setError('');
    try {
      const [combosResponse, eventsResponse, catalogResponse, monitoringResponse, deliveryResponse] = await Promise.all([
        fetch('/backend/api/v1/watchlist/combos'),
        fetch('/backend/api/v1/watchlist/combo-events?limit=12'),
        fetch('/backend/api/v1/watchlist/catalog'),
        fetch('/backend/api/v1/watchlist/monitoring'),
        fetch('/backend/api/v1/delivery/preferences'),
      ]);
      const [combosPayload, eventsPayload, catalogPayload, monitoringPayload, deliveryPayload]: unknown[] = await Promise.all([
        combosResponse.json(),
        eventsResponse.json(),
        catalogResponse.json(),
        monitoringResponse.json(),
        deliveryResponse.json(),
      ]);
      const failedResponse = [combosResponse, eventsResponse, catalogResponse, monitoringResponse, deliveryResponse]
        .find((response) => !response.ok);
      if (failedResponse) {
        const payload = failedResponse === combosResponse
          ? combosPayload
          : failedResponse === eventsResponse
            ? eventsPayload
            : failedResponse === catalogResponse
              ? catalogPayload
              : failedResponse === monitoringResponse
                ? monitoringPayload
                : deliveryPayload;
        throw new Error(errorText(payload, `Could not load workspace overview (${failedResponse.status}).`));
      }
      const catalog = isRecord(catalogPayload) && isRecord(catalogPayload.data)
        ? catalogPayload.data
        : {};
      const delivery = isRecord(deliveryPayload) && isRecord(deliveryPayload.data)
        ? deliveryPayload.data
        : {};
      const email = isRecord(delivery.email) ? delivery.email : {};
      const telegram = isRecord(delivery.telegram) ? delivery.telegram : {};
      const intervalMs = isRecord(combosPayload) && typeof combosPayload.checkIntervalMs === 'number'
        ? combosPayload.checkIntervalMs
        : 60_000;
      setData({
        combos: arrayFrom(combosPayload) as OverviewCombo[],
        events: arrayFrom(eventsPayload) as OverviewEvent[],
        monitoring: arrayFrom(monitoringPayload) as MonitoringNetwork[],
        traderCount: Array.isArray(catalog.people) ? catalog.people.length : 0,
        walletCount: Array.isArray(catalog.wallets) ? catalog.wallets.length : 0,
        coinCount: Array.isArray(catalog.coins) ? catalog.coins.length : 0,
        emailReady: Boolean(email.verified && email.configured),
        telegramReady: Boolean(telegram.linked && telegram.configured),
        checkIntervalMs: intervalMs,
      });
      setState('ready');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your workspace overview.');
      setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeCombos = data.combos.filter((combo) =>
    combo.enabled !== false && combo.evaluationStatus === 'determinate' && combo.isActive,
  );
  const attentionCombos = data.combos.filter((combo) => combo.enabled !== false && combo.evaluationStatus === 'indeterminate');
  const deliveryGapCombos = data.combos.filter((combo) =>
    combo.enabled !== false && hasDeliveryGap(combo, data.emailReady, data.telegramReady),
  );
  const trackedItems = data.traderCount + data.walletCount + data.coinCount;
  const matchingCount = activeCombos.length;
  const activeNetworkChecks = data.monitoring.filter((item) => item.walletCount > 0 && item.coinCount > 0);

  return (
    <section className="main-area overview-page" aria-busy={state === 'loading'}>
      <div className="content overview-content">
        <header className="overview-heading">
          <div>
            <span className="overview-eyebrow">YOUR PRIVATE WORKSPACE</span>
            <h1>Overview</h1>
            <p>Your saved signals, recent matches, and monitoring health.</p>
          </div>
          <div className="overview-actions">
            <button className="subtle-button" type="button" onClick={() => void load()} disabled={state === 'loading'}>
              <RefreshCw size={14} className={state === 'loading' ? 'overview-refreshing' : ''} /> Refresh
            </button>
            <Link className="combo-create-alert-button" href="/alerts">View alerts <ArrowUpRight size={14} /></Link>
          </div>
        </header>

        {error && <p className="overview-error" role="alert">{error}</p>}

        <div className="overview-metrics" aria-label="Workspace summary">
          <MetricCard
            label="Matching alerts"
            value={state === 'ready' ? matchingCount : '—'}
            note={state === 'loading' ? 'Loading workspace data…' : state === 'error' ? 'Unavailable' : matchingCount === 1 ? '1 rule currently qualifies' : 'Rules currently qualifying'}
            icon={Activity}
            tone="lime"
          />
          <MetricCard
            label="Needs fresh data"
            value={state === 'ready' ? attentionCombos.length : '—'}
            note={state === 'ready' ? 'Rules waiting on usable holdings' : state === 'loading' ? 'Loading workspace data…' : 'Unavailable'}
            icon={Clock3}
            tone={attentionCombos.length ? 'amber' : 'teal'}
          />
          <MetricCard
            label="Delivery gaps"
            value={state === 'ready' ? deliveryGapCombos.length : '—'}
            note={state === 'ready' ? 'Rules that can’t currently notify you' : state === 'loading' ? 'Loading workspace data…' : 'Unavailable'}
            icon={Bell}
            tone={deliveryGapCombos.length ? 'amber' : 'teal'}
          />
          <MetricCard
            label="Watchlist items"
            value={state === 'ready' ? trackedItems : '—'}
            note={state === 'ready' ? `${data.traderCount} Traders · ${data.walletCount} wallets · ${data.coinCount} coins` : state === 'loading' ? 'Loading workspace data…' : 'Unavailable'}
            icon={Wallet}
            tone="blue"
          />
        </div>

        <div className="overview-main-grid">
          <section className="panel overview-signals-panel" aria-labelledby="overview-signals-title">
            <div className="overview-panel-heading">
              <div>
                <span className="overview-section-kicker">LIVE WORKSPACE STATE</span>
                <h2 id="overview-signals-title">Matching now</h2>
                <p>Saved alerts that currently meet their rules.</p>
              </div>
              <span className="overview-count-pill">{activeCombos.length} active</span>
            </div>

            {state === 'loading' ? (
              <p className="overview-empty" role="status">Loading current matches…</p>
            ) : state === 'error' ? (
              <p className="overview-empty">Current matches are unavailable until the workspace data loads.</p>
            ) : activeCombos.length ? (
              <ul className="overview-match-list">
                {activeCombos.slice(0, 5).map((combo) => (
                  <CurrentMatchCard
                    key={combo.id}
                    combo={combo}
                    intervalMs={data.checkIntervalMs}
                    emailReady={data.emailReady}
                    telegramReady={data.telegramReady}
                  />
                ))}
              </ul>
            ) : (
              <div className="overview-empty-state">
                <span className="overview-empty-icon"><Activity size={17} /></span>
                <div>
                  <b>{data.combos.length ? 'No alerts currently qualify' : 'No saved alerts yet'}</b>
                  <p>{data.combos.length
                    ? 'When a rule matches fresh wallet holdings, it will appear here.'
                    : 'Build a rule from your Traders, wallets, and coins to start tracking signals.'}</p>
                </div>
                <Link href="/alerts">{data.combos.length ? 'Review alerts' : 'Create an alert'} <ArrowUpRight size={13} /></Link>
              </div>
            )}
          </section>

          <aside className="overview-side-column">
            <section className="panel overview-monitoring-panel" aria-labelledby="overview-monitoring-title">
              <div className="overview-panel-heading compact">
                <div>
                  <span className="overview-section-kicker">DATA FRESHNESS</span>
                  <h2 id="overview-monitoring-title">Wallet checks</h2>
                </div>
                <span className="overview-interval"><Clock3 size={12} /> {formatInterval(data.checkIntervalMs)}</span>
              </div>
              {state === 'error' ? (
                <p className="overview-monitoring-empty">Monitoring status is unavailable right now.</p>
              ) : activeNetworkChecks.length ? (
                <ul className="overview-network-list">
                  {activeNetworkChecks.map((network) => {
                    const lastChecked = network.lastSuccessfulSyncAt ?? network.lastRun?.finishedAt ?? null;
                    const healthy = network.status === 'live';
                    return (
                      <li key={network.network}>
                        <span className={`overview-network-dot ${healthy ? 'is-live' : 'is-warning'}`} />
                        <div className="overview-network-copy">
                          <b>{networkLabel(network.network)}</b>
                          <small>{network.walletCount} wallets · {network.coinCount} coins · {formatAge(lastChecked)}</small>
                        </div>
                        <span className={`overview-network-status ${healthy ? 'is-live' : 'is-warning'}`}>
                          {monitoringState(network.status)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="overview-monitoring-empty">Add a wallet and a coin on the same network to start balance checks.</p>
              )}
              <p className="overview-monitoring-footnote">Checks run after each cycle completes; public RPCs may occasionally be delayed.</p>
            </section>

            {(attentionCombos.length > 0 || deliveryGapCombos.length > 0) && (
              <section className="panel overview-attention-panel" aria-labelledby="overview-attention-title">
                <div className="overview-panel-heading compact">
                  <div>
                    <span className="overview-section-kicker">ACTION NEEDED</span>
                    <h2 id="overview-attention-title">Needs attention</h2>
                  </div>
                  <AlertTriangle size={16} className="overview-attention-icon" />
                </div>
                <ul className="overview-attention-list">
                  {attentionCombos.slice(0, 2).map((combo) => (
                    <li key={`freshness-${combo.id}`}>
                      <span className="overview-attention-mark"><Clock3 size={13} /></span>
                      <span><b>{combo.name}</b><small>{combo.freshness === 'stale' ? 'Holdings are stale' : 'Waiting for supported holdings'}</small></span>
                    </li>
                  ))}
                  {deliveryGapCombos.slice(0, 2).map((combo) => (
                    <li key={`channel-${combo.id}`}>
                      <span className="overview-attention-mark"><Bell size={13} /></span>
                      <span><b>{combo.name}</b><small>{deliveryGapDescription(combo, data.emailReady, data.telegramReady)}</small></span>
                    </li>
                  ))}
                </ul>
                <Link className="overview-panel-link" href="/alerts">Review saved alerts <ArrowDownRight size={13} /></Link>
              </section>
            )}
          </aside>
        </div>

        <section className="panel overview-events-panel" aria-labelledby="overview-events-title">
          <div className="overview-panel-heading">
            <div>
              <span className="overview-section-kicker">WHAT CHANGED</span>
              <h2 id="overview-events-title">Recent alert activity</h2>
              <p>Qualification changes and activity from your saved rules.</p>
            </div>
            <Link className="overview-panel-link" href="/alerts">Full history <ArrowDownRight size={13} /></Link>
          </div>
          {state === 'loading' ? (
            <p className="overview-empty" role="status">Loading recent activity…</p>
          ) : state === 'error' ? (
            <p className="overview-empty">Recent activity is unavailable right now.</p>
          ) : data.events.length ? (
            <ul className="overview-event-list">
              {data.events.slice(0, 6).map((event) => {
                const occurredAt = eventObservedAt(event);
                return (
                  <li key={event.id}>
                    <span className={`overview-event-icon ${eventTypeClass(event.type)}`}>
                      {event.type === 'qualified' || event.type === 'reactivated'
                        ? <CheckCircle2 size={14} />
                        : event.type === 'deactivated'
                          ? <AlertTriangle size={14} />
                          : <Activity size={14} />}
                    </span>
                    <div className="overview-event-copy">
                      <b>{eventLabel(event.type)} <span>·</span> {event.combo.name}</b>
                      <small>{isRecord(event.payload) && Array.isArray(event.payload.matchedCoins) && event.payload.matchedCoins.filter(isRecord).map((coin, index) => <CoinIcon key={index}
                        name={typeof coin.coinName === 'string' ? coin.coinName : 'Selected coin'} imageUrl={typeof coin.coinImageUrl === 'string' ? coin.coinImageUrl : null} size={20}
                      />)}{' '}{eventCoinSummary(event.payload) || (event.type === 'activity' ? 'A watched holder traded a selected coin.' : 'Saved alert status changed.')}</small>
                    </div>
                    <time dateTime={occurredAt}>{formatAge(occurredAt)}</time>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="overview-empty-state slim">
              <span className="overview-empty-icon"><Bell size={16} /></span>
              <div><b>No alert activity yet</b><p>Qualification changes and watched activity will appear here.</p></div>
              <Link href="/alerts">View saved alerts <ArrowUpRight size={13} /></Link>
            </div>
          )}
        </section>

        <footer className="overview-footer">
          <span><ShieldCheck size={13} /> Private to your workspace</span>
          <span>Balances reflect the latest successful wallet check, not a live stream.</span>
        </footer>
      </div>
    </section>
  );
}

function MetricCard({
  label,
  value,
  note,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number | string;
  note: string;
  icon: LucideIcon;
  tone: string;
}) {
  return (
    <article className="overview-metric-card">
      <div className="overview-metric-top">
        <span className={`overview-metric-icon ${tone}`}><Icon size={15} /></span>
        <span>{label}</span>
      </div>
      <b>{value}</b>
      <small>{note}</small>
    </article>
  );
}

function CurrentMatchCard({
  combo,
  intervalMs,
  emailReady,
  telegramReady,
}: {
  combo: OverviewCombo;
  intervalMs: number;
  emailReady: boolean;
  telegramReady: boolean;
}) {
  const observedCoins = matchesForCombo(combo);
  const selectedCoinNames = combo.coins.map(({ coin }) => coinLabel(coin));
  const noChannelSelected = !combo.emailEnabled && !combo.telegramEnabled;
  const deliveryGap = hasDeliveryGap(combo, emailReady, telegramReady);
  const channelSummary = [
    combo.emailEnabled ? (emailReady ? 'Email' : 'Email needs setup') : null,
    combo.telegramEnabled ? (telegramReady ? 'Telegram' : 'Telegram needs setup') : null,
  ].filter(Boolean).join(' · ');
  return (
    <li className="overview-match-card">
      <div className="overview-match-heading">
        <span className="overview-match-live"><i /> MATCHING</span>
        <Link href="/alerts" aria-label={`Open ${combo.name} alert`}><ArrowUpRight size={14} /></Link>
      </div>
      <h3>{combo.name}</h3>
      <p className="overview-match-rule">{combo.matchedCoinCount} qualifying {combo.matchedCoinCount === 1 ? 'coin' : 'coins'} · {notificationFrequencyLabel(combo.notificationFrequency, combo.notificationLimit, intervalMs)}</p>
      {deliveryGap && (
        <div className="overview-match-delivery-gap" role="status">
          <span className="overview-match-delivery-icon"><AlertTriangle size={16} /></span>
          <span className="overview-match-delivery-copy">
            <b>{noChannelSelected ? 'No notification channel selected' : 'Notification setup incomplete'}</b>
            <small>{noChannelSelected
              ? 'This alert can match, but it cannot notify you.'
              : deliveryGapDescription(combo, emailReady, telegramReady)}</small>
          </span>
          <Link href={noChannelSelected ? '/alerts' : '/settings'}>
            {noChannelSelected ? 'Choose channel' : 'Fix setup'} <ArrowUpRight size={13} />
          </Link>
        </div>
      )}
      {observedCoins.length ? (
        <div className="overview-observed-matches">
          {observedCoins.slice(0, 3).map((coin, index) => {
            const name = typeof coin.coinName === 'string' ? coin.coinName : 'Selected coin';
            const symbol = typeof coin.coinSymbol === 'string' ? coin.coinSymbol : '';
            const holders = Array.isArray(coin.holders) ? coin.holders.filter(isRecord) : [];
            const holderDetails = [...new Set(holders.flatMap((holder) => {
              if (typeof holder.holderName !== 'string') return [];
              const quantity = typeof holder.quantity === 'string' ? holder.quantity : null;
              const amount = quantity ? ` · ${quantity} ${symbol || name}` : '';
              return [`${holder.holderName}${amount}`];
            }))];
            const network = coin.network === 'solana' || coin.network === 'robinhood'
              ? networkLabel(coin.network)
              : null;
            return (
              <div className="overview-observed-match" key={`${name}-${index}`}>
                <span className="overview-match-coin">
                  <CoinLabel name={`${name}${symbol && symbol !== name ? ` (${symbol})` : ''}`} imageUrl={typeof coin.coinImageUrl === 'string' ? coin.coinImageUrl : null} />
                  {network && <small>{network}</small>}
                </span>
                <span className="overview-match-holder-copy">
                  {holderDetails.length
                    ? holderDetails.slice(0, 3).map((detail) => {
                      const holder = holders.find((item) => typeof item.holderName === 'string' && detail.startsWith(item.holderName));
                      return <span className="overview-holder-with-avatar" key={detail}>
                        <TraderAvatar name={typeof holder?.holderName === 'string' ? holder.holderName : detail} avatarUrl={typeof holder?.holderAvatarUrl === 'string' ? holder.holderAvatarUrl : null} size={23} />
                        <span>{detail}</span>
                      </span>;
                    })
                    : selectedCoinNames.length ? `${combo.people.length + combo.wallets.length} selected holders` : 'Selected holders'}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overview-selected-coins">Selected coins: {combo.coins.slice(0, 3).map(({ coin }) => <CoinLabel key={coin.id} name={coinLabel(coin)} imageUrl={coin.metadataImageUrl} />)}{!combo.coins.length && 'None'}</div>
      )}
      <div className="overview-match-footer">
        <span>{formatAge(combo.lastFreshObservationAt)}</span>
        <span className={channelSummary ? 'has-channel' : 'no-channel'}>
          {channelSummary || 'No channel'}
        </span>
      </div>
    </li>
  );
}
