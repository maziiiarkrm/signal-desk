// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlertsInbox } from './alerts-inbox.js';

const emptyCatalog = { people: [], wallets: [], coins: [], legacyWallets: [], existingEntries: [] };

function savedAlertsBootstrap(url: string) {
  if (url === '/backend/api/v1/watchlist/catalog')
    return { ok: true, json: async () => ({ data: emptyCatalog }) };
  if (url === '/backend/api/v1/watchlist/combos')
    return { ok: true, json: async () => ({ data: [] }) };
  if (url === '/backend/api/v1/watchlist/trader-overlap-alerts')
    return { ok: true, json: async () => ({ data: [] }) };
  return null;
}

describe('AlertsInbox', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('loads account alerts and marks an unread alert read using the CSRF-protected endpoint', async () => {
    const alert = {
      id: '8b3eafc2-b979-4f33-932e-f98f8515a702',
      platform: 'pumpfun',
      walletAddress: 'So11111111111111111111111111111111111111112',
      tokenAddress: 'TokenMint123',
      side: 'buy',
      occurredAt: '2026-10-30T10:00:00.000Z',
      readAt: null,
      payload: { token: { symbol: 'SIGNAL' } },
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const savedAlertsResponse = savedAlertsBootstrap(url);
      if (savedAlertsResponse) return savedAlertsResponse;
      if (url.includes('/auth/csrf')) {
        return { ok: true, json: async () => ({ data: { csrfToken: 'csrf-token' } }) };
      }
      if (init?.method === 'PATCH') {
        return { ok: true, json: async () => ({ data: { id: alert.id, read: true } }) };
      }
      return { ok: true, json: async () => ({ data: [alert] }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertsInbox />);

    expect(await screen.findByText('No saved alerts yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByText(/buy · SIGNAL/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mark SIGNAL alert as read' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Mark SIGNAL alert as read' })).toBeNull());

    expect(fetchMock).toHaveBeenCalledWith(
      `/backend/api/v1/alerts/${alert.id}/read`,
      expect.objectContaining({
        method: 'PATCH',
        headers: { 'x-csrf-token': 'csrf-token' },
      }),
    );
  });

  it('shows a useful empty state when there are no alerts', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: URL | RequestInfo) => {
      return savedAlertsBootstrap(String(input)) ?? {
        ok: true,
        json: async () => ({ data: [] }),
      };
    }));
    render(<AlertsInbox />);
    expect(await screen.findByText(/No saved alerts yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByText(/No alert history yet/)).toBeTruthy();
  });

  it('opens the Trader-only alert builder separately from selected-coin alerts and history', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: URL | RequestInfo) => savedAlertsBootstrap(String(input)) ?? { ok: true, json: async () => ({ data: [] }) }));
    render(<AlertsInbox />);
    expect(await screen.findByText('No saved alerts yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trader alerts' }));
    expect(await screen.findByText('No Trader alerts yet')).toBeTruthy();
    expect(screen.getByText('Shared token alerts')).toBeTruthy();
    expect(screen.queryByText('Select Traders, not coins.')).toBeNull();
  });

  it('separates saved alert rules from their generated history', async () => {
    const oldAlert = {
      id: '8b3eafc2-b979-4f33-932e-f98f8515a702',
      platform: 'fomo',
      walletAddress: null,
      tokenAddress: 'OldTokenMint',
      side: 'buy',
      occurredAt: '2026-10-30T10:00:00.000Z',
      readAt: null,
      payload: { token: { symbol: 'OLD' } },
    };
    const combo = {
      id: 'combo-1',
      name: 'Large SOL buys',
      holderThresholdMode: 'any',
      holderThresholdK: null,
      coinThresholdMode: 'all',
      coinThresholdK: null,
      isActive: true,
      evaluationStatus: 'determinate',
      evaluationError: null,
      freshness: 'fresh',
      matchedCoinCount: 1,
      matchCounts: null,
      lastFreshObservationAt: null,
      people: [{ person: { id: 'person-1', name: 'Trader One' } }],
      wallets: [],
      coins: [{ coin: { id: 'coin-1', network: 'solana', alias: 'SOL', metadataName: null, metadataSymbol: 'SOL' } }],
      events: [],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/catalog')
        return { ok: true, json: async () => ({ data: {
          ...emptyCatalog,
          people: [{ id: 'person-1', name: 'Trader One', wallets: [] }],
          coins: [{ id: 'coin-1', network: 'solana', alias: 'SOL', metadataName: null, metadataSymbol: 'SOL', address: 'So11111111111111111111111111111111111111112' }],
        } }) };
      if (url === '/backend/api/v1/watchlist/combos')
        return { ok: true, json: async () => ({ data: [combo] }) };
      if (url.startsWith('/backend/api/v1/alerts?'))
        return { ok: true, json: async () => ({ data: [oldAlert] }) };
      if (url.startsWith('/backend/api/v1/watchlist/combo-events?'))
        return { ok: true, json: async () => ({ data: [] }) };
      return { ok: false, status: 404, json: async () => ({ error: { message: 'Not found' } }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertsInbox />);

    expect(await screen.findByText('Large SOL buys')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create alert' })).toBeTruthy();
    expect(screen.queryByText(/buy · OLD/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByText(/buy · OLD/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Saved alerts' }));
    expect(await screen.findByText('Large SOL buys')).toBeTruthy();
  });

  it('shows saved-alert qualification events in History', async () => {
    const event = {
      id: 'dd26b81d-c36a-4dcc-8d93-e50ff7a10836',
      type: 'qualified',
      occurredAt: '2026-11-02T13:33:07.606Z',
      createdAt: '2026-11-02T13:33:07.606Z',
      payload: {
        matchedCoinCount: 1,
        matchedCoins: [{
          coinName: 'Pump',
          coinSymbol: 'PUMP',
          holders: [{ holderName: 'Trader Wroyca' }],
        }],
      },
      combo: { name: 'Pump Alert' },
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const savedAlertsResponse = savedAlertsBootstrap(url);
      if (savedAlertsResponse) return savedAlertsResponse;
      if (url.startsWith('/backend/api/v1/alerts?'))
        return { ok: true, json: async () => ({ data: [] }) };
      if (url.startsWith('/backend/api/v1/watchlist/combo-events?'))
        return { ok: true, json: async () => ({ data: [event] }) };
      return { ok: false, status: 404, json: async () => ({ error: { message: 'Not found' } }) };
    }));
    render(<AlertsInbox />);

    fireEvent.click(await screen.findByRole('button', { name: 'History' }));
    expect(await screen.findByText('Alert qualified · Pump Alert')).toBeTruthy();
    expect(screen.getByText(/1 qualifying coin · Pump \(PUMP\) · Trader Wroyca/)).toBeTruthy();
  });

  it('loads subsequent pages using the alert API cursor', async () => {
    const firstPage = {
      id: '8b3eafc2-b979-4f33-932e-f98f8515a702',
      platform: 'fomo',
      walletAddress: null,
      tokenAddress: 'TokenOne',
      side: 'buy',
      occurredAt: '2026-10-30T10:00:00.000Z',
      readAt: '2026-10-30T10:01:00.000Z',
      payload: null,
    };
    const secondPage = { ...firstPage, id: '9c4fafd3-c080-4f44-843f-a9f962626813', tokenAddress: 'TokenTwo' };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const savedAlertsResponse = savedAlertsBootstrap(url);
      if (savedAlertsResponse) return savedAlertsResponse;
      if (url.startsWith('/backend/api/v1/watchlist/combo-events?'))
        return { ok: true, json: async () => ({ data: [], pagination: { nextCursor: null } }) };
      if (url.includes('cursor=')) {
        return { ok: true, json: async () => ({ data: [secondPage], pagination: { nextCursor: null } }) };
      }
      return {
        ok: true,
        json: async () => ({
          data: [firstPage],
          pagination: { hasMore: true, nextCursor: firstPage.id },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertsInbox />);

    fireEvent.click(await screen.findByRole('button', { name: 'History' }));
    expect((await screen.findAllByText(/TokenOne/)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Load more history' }));
    expect((await screen.findAllByText(/TokenTwo/)).length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledWith(
      `/backend/api/v1/alerts?limit=25&cursor=${firstPage.id}`,
      expect.anything(),
    );
  });
});
