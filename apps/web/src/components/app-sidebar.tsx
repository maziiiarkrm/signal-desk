'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import {
  Activity,
  Compass,
  Crosshair,
  LayoutDashboard,
  List,
  Settings,
  ShieldCheck,
  Wallet,
  Zap,
} from 'lucide-react';

const navItems = [
  { href: '/',          icon: LayoutDashboard, label: 'Overview'       },
  { href: '/discover',  icon: Compass,          label: 'Discover'       },
  { href: '/trades',    icon: List,             label: 'Trade History'  },
  { href: '/watchlist', icon: ShieldCheck,      label: 'Watchlist'      },
  { href: '/wallets',   icon: Wallet,           label: 'Wallets'        },
  { href: '/positions', icon: Crosshair,        label: 'Positions & PnL'},
  { href: '/feed',      icon: Zap,              label: 'Live Feed',  badge: 'live' as const },
];

export default function AppSidebar() {
  const pathname = usePathname();

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="sidebar-brand-icon">
          <Activity size={17} />
        </div>
        <span className="sidebar-brand-name">signaldesk</span>
      </div>

      <nav className="sidebar-nav">
        {navItems.map(({ href, icon: Icon, label, badge }) => (
          <Link
            key={href}
            href={href}
            className={`nav-item${pathname === href ? ' active' : ''}`}
          >
            <Icon size={17} />
            <span className="nav-item-label">{label}</span>
            {badge === 'live' && <span className="nav-badge">●</span>}
          </Link>
        ))}

        <div style={{ marginTop: 8, borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 8 }}>
          <Link
            href="/settings"
            className={`nav-item${pathname === '/settings' ? ' active' : ''}`}
          >
            <Settings size={17} />
            <span className="nav-item-label">Settings</span>
          </Link>
        </div>
      </nav>

      <div className="sidebar-promo">
        <strong>Connect Providers</strong>
        <p>Link FOMO and Pump.fun data sources to start tracking traders.</p>
        <Link href="/settings" className="sidebar-promo-btn">Configure Now</Link>
      </div>
    </aside>
  );
}
