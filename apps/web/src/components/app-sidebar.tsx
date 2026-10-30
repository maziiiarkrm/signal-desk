'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import React from 'react';
import {
  Activity,
  Bell,
  Compass,
  LayoutDashboard,
  Search,
  Settings,
  ShieldCheck,
  UserRound,
} from 'lucide-react';

const navItems = [
  { href: '/',          icon: LayoutDashboard, label: 'Overview'       },
  { href: '/discover',  icon: Compass,          label: 'Lookup'         },
  { href: '/watchlist', icon: ShieldCheck,      label: 'Watchlist'      },
  { href: '/leaderboard', icon: Activity,       label: 'Leaderboard'    },
  { href: '/alerts',    icon: Bell,             label: 'Alerts'         },
];

export default function AppSidebar() {
  const pathname = usePathname();
  const isActive = (href: string) =>
    pathname === href ||
    (href === '/discover' &&
      (pathname.startsWith('/wallets/') || pathname.startsWith('/traders/')));

  return (
    <header className="sidebar app-navigation">
      <Link href="/" className="sidebar-brand brand-link">
        <div className="sidebar-brand-icon">
          <Activity size={17} />
        </div>
        <span className="sidebar-brand-name">signaldesk</span>
      </Link>

      <nav className="sidebar-nav" aria-label="Main navigation">
        {navItems.map(({ href, icon: Icon, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={isActive(href) ? 'page' : undefined}
            className={`nav-item${isActive(href) ? ' active' : ''}`}
          >
            <Icon size={17} />
            <span className="nav-item-label">{label}</span>
          </Link>
        ))}

        <span className="nav-separator" aria-hidden="true" />
        <Link
          href="/settings"
          aria-current={pathname === '/settings' ? 'page' : undefined}
          className={`nav-item${pathname === '/settings' ? ' active' : ''}`}
        >
          <Settings size={17} />
          <span className="nav-item-label">Settings</span>
        </Link>
      </nav>

      <div className="global-actions">
        <Link href="/discover" className="global-search" aria-label="Search traders and wallets">
          <Search size={17} />
          <span>Search traders, wallets…</span>
          <kbd>⌘ K</kbd>
        </Link>
        <Link href="/alerts" className="icon-button" aria-label="Notifications and alerts">
          <Bell size={18} />
        </Link>
        <Link href="/settings" className="icon-button account-action" aria-label="Account and settings">
          <UserRound size={18} />
        </Link>
      </div>
    </header>
  );
}
