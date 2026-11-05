// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppSidebar from './app-sidebar.js';

const pathname = vi.hoisted(() => ({ value: '/watchlist' }));
vi.mock('next/navigation', () => ({
  usePathname: () => pathname.value,
}));

describe('AppSidebar visual shell navigation', () => {
  afterEach(() => {
    cleanup();
    pathname.value = '/watchlist';
  });

  it('shows the retained destinations and the requested Lookup and Alerts tabs', () => {
    render(<AppSidebar />);
    expect(screen.getByText('SignalDesk')).toBeTruthy();
    const expectedLinks: Array<[string, string]> = [
      ['Home', '/'],
      ['Lookup', '/discover'],
      ['Watchlist', '/watchlist'],
      ['Alerts', '/alerts'],
      ['Settings', '/settings'],
    ];

    for (const [label, href] of expectedLinks) {
      expect(
        screen.getByRole('link', { name: new RegExp(label) }).getAttribute('href'),
      ).toBe(href);
    }
    expect(
      screen.getByRole('link', { name: /Watchlist/ }).getAttribute('aria-current'),
    ).toBe('page');
    expect(screen.queryByRole('link', { name: /Leaderboard/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /admin/i })).toBeNull();
  });

  it('keeps the visual utility actions mapped to existing routes', () => {
    render(<AppSidebar />);
    expect(
      screen
        .getByRole('link', { name: 'Search traders and wallets' })
        .getAttribute('href'),
    ).toBe('/discover');
    expect(
      screen
        .getByRole('link', { name: 'Notifications and alerts' })
        .getAttribute('href'),
    ).toBe('/alerts');
    expect(
      screen
        .getByRole('link', { name: 'Account and settings' })
        .getAttribute('href'),
    ).toBe('/settings');
  });

  it('keeps Lookup active on trader and wallet detail routes', () => {
    pathname.value = '/wallets/0x123';
    render(<AppSidebar />);
    expect(screen.getByRole('link', { name: 'Lookup' }).getAttribute('aria-current')).toBe('page');
  });
});
