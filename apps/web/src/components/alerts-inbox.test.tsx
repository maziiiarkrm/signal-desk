// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlertsInbox } from './alerts-inbox.js';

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
      if (String(input).includes('/auth/csrf')) {
        return { ok: true, json: async () => ({ data: { csrfToken: 'csrf-token' } }) };
      }
      if (init?.method === 'PATCH') {
        return { ok: true, json: async () => ({ data: { id: alert.id, read: true } }) };
      }
      return { ok: true, json: async () => ({ data: [alert] }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertsInbox />);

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
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: [] }),
    })));
    render(<AlertsInbox />);
    expect(await screen.findByText(/No alerts yet/)).toBeTruthy();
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
      if (String(input).includes('cursor=')) {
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

    expect((await screen.findAllByText(/TokenOne/)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Load more alerts' }));
    expect((await screen.findAllByText(/TokenTwo/)).length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/backend/api/v1/alerts?limit=50&cursor=${firstPage.id}`,
      expect.anything(),
    );
  });
});
