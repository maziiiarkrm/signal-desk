// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OverviewDashboard } from './overview-dashboard.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('OverviewDashboard', () => {
  it('summarizes current matches, observed holders, recent events, and monitoring health', async () => {
    const time = '2026-11-03T12:00:00.000Z';
    const combo = {
      id: 'combo-active',
      name: 'Pump Alert',
      isActive: true,
      evaluationStatus: 'determinate',
      evaluationError: null,
      freshness: 'fresh',
      matchedCoinCount: 1,
      matchCounts: [{ coinId: 'coin-pump', matchedHolders: 1, qualifies: true }],
      lastFreshObservationAt: time,
      emailEnabled: false,
      telegramEnabled: false,
      notificationFrequency: 'every_check',
      notificationLimit: null,
      people: [{ person: { id: 'trader-1', name: 'Trader Wroyca' } }],
      wallets: [],
      coins: [{ coin: {
        id: 'coin-pump', network: 'solana', address: 'mint', alias: null,
        metadataName: 'Pump', metadataSymbol: 'PUMP',
      } }],
      events: [{
        id: 'event-reminder',
        type: 'qualification_reminder',
        occurredAt: time,
        createdAt: time,
        payload: {
          matchedCoinCount: 1,
          matchedCoins: [{
            coinName: 'Pump', coinSymbol: 'PUMP', coinImageUrl: 'https://example.test/pump.png', network: 'solana',
            holders: [{ holderName: 'Trader Wroyca', quantity: '42.5' }],
          }],
        },
      }],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/combos')
        return Response.json({ data: [combo], checkIntervalMs: 60_000 });
      if (url.startsWith('/backend/api/v1/watchlist/combo-events'))
        return Response.json({ data: [{
          id: 'event-reminder',
          type: 'qualification_reminder',
          occurredAt: time,
          createdAt: time,
          payload: { matchedCoinCount: 1, matchedCoins: [{ coinName: 'Pump', coinSymbol: 'PUMP' }] },
          combo: { name: 'Pump Alert' },
        }] });
      if (url === '/backend/api/v1/watchlist/catalog')
        return Response.json({ data: { people: [{}], wallets: [{}], coins: [{}] } });
      if (url === '/backend/api/v1/watchlist/monitoring')
        return Response.json({ data: [{
          network: 'solana', status: 'live', walletCount: 1, coinCount: 1,
          lastSuccessfulSyncAt: time, lastRun: { finishedAt: time, startedAt: time },
        }] });
      if (url === '/backend/api/v1/delivery/preferences')
        return Response.json({ data: {
          email: { verified: true, configured: true },
          telegram: { linked: true, configured: true },
        } });
      return Response.json({ data: {} });
    }));
    const { container } = render(<OverviewDashboard />);

    expect((await screen.findAllByText('Pump Alert')).length).toBeGreaterThan(0);
    expect(screen.getByText('Matching alerts')).toBeTruthy();
    expect(screen.getByText('1 qualifying coin · Every check · 1 min')).toBeTruthy();
    expect(screen.getByText('Pump (PUMP)')).toBeTruthy();
    expect(container.querySelector('.overview-match-coin .coin-icon img')?.getAttribute('src')).toBe('https://example.test/pump.png');
    expect(screen.getByText(/Trader Wroyca · 42.5 PUMP/)).toBeTruthy();
    expect(screen.getByText('This alert can match, but it cannot notify you.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Choose channel/ })).toBeTruthy();
    expect(screen.getByText(/Still qualifying/)).toBeTruthy();
    expect(screen.getByText('Live')).toBeTruthy();
    expect(screen.queryByText('Realized PnL')).toBeNull();
  });

  it('surfaces indeterminate alerts and delivery gaps as actionable attention', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/combos')
        return Response.json({ data: [{
          id: 'combo-needs-attention', name: 'Stale rule', isActive: false,
          evaluationStatus: 'indeterminate', evaluationError: 'STALE_HOLDINGS',
          freshness: 'stale', matchedCoinCount: 0, matchCounts: null,
          lastFreshObservationAt: null, emailEnabled: false, telegramEnabled: false,
          notificationFrequency: 'once', notificationLimit: null,
          people: [], wallets: [], coins: [], events: [],
        }] });
      if (url.startsWith('/backend/api/v1/watchlist/combo-events')) return Response.json({ data: [] });
      if (url === '/backend/api/v1/watchlist/catalog') return Response.json({ data: { people: [], wallets: [], coins: [] } });
      if (url === '/backend/api/v1/watchlist/monitoring') return Response.json({ data: [] });
      if (url === '/backend/api/v1/delivery/preferences') return Response.json({ data: {} });
      return Response.json({ data: {} });
    }));
    render(<OverviewDashboard />);

    expect((await screen.findAllByText('Stale rule')).length).toBeGreaterThan(0);
    expect(screen.getByText('Needs fresh data')).toBeTruthy();
    expect(screen.getByText('Delivery gaps')).toBeTruthy();
    expect(screen.getByText('Holdings are stale')).toBeTruthy();
    expect(screen.getByText('No notification channel selected')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Review saved alerts' })).toBeTruthy();
  });
});
