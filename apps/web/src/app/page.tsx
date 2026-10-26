import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  ChevronDown,
  Compass,
  ExternalLink,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import WatchlistGraph from '../components/watchlist-graph-client';

const metrics = [
  { label: 'Tracked traders', value: '—', note: 'No profiles connected',    icon: Compass,      tone: 'violet' },
  { label: 'Wallets watched',  value: '—', note: 'Add wallets to watchlist', icon: Wallet,       tone: 'blue'   },
  { label: 'Trades today',     value: '—', note: 'Waiting for provider',     icon: Activity,     tone: 'teal'   },
  { label: 'Realized PnL',     value: '—', note: 'No verified data yet',     icon: ArrowUpRight, tone: 'amber'  },
] as const;

const activityBarHeights = [18, 32, 25, 48, 36, 58, 45, 68, 55, 72, 62];
const activityBarDurs    = [2.1, 1.8, 2.5, 1.9, 2.3, 2.0, 1.7, 2.4, 2.6, 1.9, 2.1];

export default function Home() {
  return (
    <section className="main-area">
      {/* Topbar */}
        <header className="topbar">
          <div className="topbar-user">
            <div className="topbar-avatar">R</div>
            <div className="topbar-user-info">
              <div className="topbar-user-name">Researcher</div>
              <div className="topbar-user-sub">researcher@workspace.local</div>
            </div>
            <ChevronDown size={14} className="topbar-chevron" />
          </div>
          <div className="top-actions">
            <div className="search">
              <Search size={14} />
              <span>Search traders, wallets…</span>
              <kbd>⌘ K</kbd>
            </div>
            <Link className="icon-button" href="/feed" aria-label="Live feed">
              <Bell size={17} />
              <i>2</i>
            </Link>
          </div>
        </header>

        {/* Content */}
        <div className="content">
          {/* Page heading */}
          <div className="page-heading-block">
            <div>
              <h1>Trader Overview</h1>
              <p>Track the traders and wallets that matter to you.</p>
            </div>
            <div className="page-heading-date">
              <span>25 Oct, 2026</span>
              <button className="date-pill">
                Today <ChevronDown size={13} />
              </button>
            </div>
          </div>

          {/* Provider alert */}
          <div className="provider-alert" id="connections">
            <div className="alert-icon">
              <ShieldCheck size={18} />
            </div>
            <div>
              <b>Public market data not available yet</b>
              <p>Provider adapters required before this dashboard can display verified activity.</p>
            </div>
            <Link href="/settings">
              Set up connections <ExternalLink size={13} />
            </Link>
          </div>

          {/* Metric grid */}
          <div className="metric-grid">
            {metrics.map((item, i) => (
              <article
                className="metric-card"
                key={item.label}
                style={{ '--anim-delay': `${0.08 + i * 0.08}s` } as CSSProperties}
              >
                <div className="metric-top">
                  <span>
                    <i className={`metric-icon ${item.tone}`}>
                      <item.icon size={15} />
                    </i>
                    {item.label}
                  </span>
                  <button className="metric-menu" aria-label="Options">⋯</button>
                </div>
                <strong>{item.value}</strong>
                <small>{item.note}</small>
              </article>
            ))}
          </div>

          {/* Activity + top performers */}
          <div className="section-grid">
            <section className="panel activity-panel">
              <div className="panel-heading">
                <div>
                  <h2>
                    <span className="ph-icon"><Activity size={14} /></span>
                    Market activity
                  </h2>
                  <p>Verified trades across your watchlist</p>
                </div>
                <Link className="subtle-button" href="/trades">
                  View history <ArrowDownRight size={14} />
                </Link>
              </div>
              <div className="chart-empty">
                <div className="chart-art-live" aria-hidden="true">
                  {activityBarHeights.map((h, i) => (
                    <span
                      key={i}
                      style={{ height: `${h}%`, '--dur': `${activityBarDurs[i]}s`, '--del': `${i * 0.13}s` } as CSSProperties}
                    />
                  ))}
                </div>
                <div className="empty-mark"><Activity size={18} /></div>
                <b>Activity will appear here</b>
                <p>Connect a public data source to see verified trader activity.</p>
              </div>
              <div className="chart-axis">
                <span>7 days ago</span>
                <span>Today</span>
              </div>
            </section>

            <section className="panel movers-panel">
              <div className="panel-heading">
                <div>
                  <h2>
                    <span className="ph-icon"><ArrowUpRight size={14} /></span>
                    Top performers
                  </h2>
                  <p>By realized PnL · 7 days</p>
                </div>
                <span className="dots" aria-hidden="true">⋯</span>
              </div>
              <div className="mover-skeleton">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="skeleton-row" style={{ '--sk-delay': `${i * 0.12}s` } as CSSProperties}>
                    <div className="sk-avatar" />
                    <div className="sk-body">
                      <div className="sk-line sk-wide" />
                      <div className="sk-line sk-narrow" />
                    </div>
                    <div className="sk-value" />
                  </div>
                ))}
              </div>
              <p className="skeleton-label">Connect a provider to compare traders</p>
            </section>
          </div>

          {/* Watchlist map */}
          <section className="panel watch-panel">
            <div className="panel-heading">
              <div>
                <h2>
                  <span className="ph-icon"><Compass size={14} /></span>
                  Watchlist map
                </h2>
                <p>Holdings graph — members as nodes, shared coins as shared nodes</p>
              </div>
              <Link className="subtle-button" href="/watchlist">
                Manage watchlist <ArrowDownRight size={14} />
              </Link>
            </div>
            <WatchlistGraph />
          </section>

          <footer>
            <span>Data is read-only and sourced from public providers.</span>
            <span>
              <i className="green-dot" /> All systems operational
            </span>
          </footer>
        </div>
      </section>
  );
}
