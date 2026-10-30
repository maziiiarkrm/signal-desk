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

  it('preserves all existing sections and route destinations', () => {
    render(<AppSidebar />);
    const expectedLinks: Array<[string, string]> = [
      ['Overview', '/'],
      ['Discover', '/discover'],
      ['Trade History', '/trades'],
      ['Watchlist', '/watchlist'],
      ['Wallets', '/wallets'],
      ['Positions & PnL', '/positions'],
      ['Live Feed', '/feed'],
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
        .getByRole('link', { name: 'Notifications and live feed' })
        .getAttribute('href'),
    ).toBe('/feed');
    expect(
      screen
        .getByRole('link', { name: 'Account and settings' })
        .getAttribute('href'),
    ).toBe('/settings');
  });
});
