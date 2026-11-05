// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminDashboard from './admin-dashboard.js';
import { metadata } from '../app/admin/page.js';

const accountId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';

function response(data: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => status === 404 ? { error: { message: 'Not found.' } } : { data } };
}

function apiResponse(payload: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

describe('private admin dashboard', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('uses noindex metadata and loads authorized business data directly', async () => {
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).includes('/overview')
      ? response({ accounts: { total: 0, signups: 0 }, workspaces: { total: 0 }, resources: { watchedCoins: 0, traders: 0, standaloneWallets: 0 }, alerts: { saved: 0, enabled: 0, active: 0, events: 0 }, adoption: {}, windowStart: '2026-01-01T00:00:00.000Z', notTracked: [] })
      : response({ worker: { status: 'unknown', reason: 'not_configured', data: null }, providers: {}, sync: { aggregates: [], states: [] }, ingestion: [], delivery: { outbox: [], attempts: [] }, definitions: {} }));
    vi.stubGlobal('fetch', fetcher);
    render(<AdminDashboard />);
    expect(await screen.findByRole('heading', { name: 'Business overview' })).toBeTruthy();
    expect(screen.getByText('Not tracked (no estimates shown)')).toBeTruthy();
    expect(fetcher).toHaveBeenCalledWith('/backend/api/v1/admin/overview?window=7d', { cache: 'no-store' });
  });

  it('shows a non-disclosing denied state on direct access for a non-admin account', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(null, 404)));
    render(<AdminDashboard />);
    expect(await screen.findByText('Access unavailable')).toBeTruthy();
    expect(screen.getByText('Admin access is not available for this account.')).toBeTruthy();
  });

  it('searches accounts, pages bounded results, and opens an approved usage summary', async () => {
    let accountRequests = 0;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/overview')) return response({ accounts: {}, workspaces: {}, resources: {}, alerts: {}, adoption: {}, windowStart: '2026-01-01T00:00:00.000Z' });
      if (url.includes('/operations')) return response({ worker: {}, providers: {}, sync: {}, delivery: {}, definitions: {} });
      if (url.includes('/accounts?')) {
        accountRequests += 1;
        if (url.includes('cursor=')) return apiResponse({ data: [], pagination: { nextCursor: null } });
        return apiResponse({ data: [
          { id: accountId, email: 'alice@example.test', createdAt: '2026-01-01T00:00:00.000Z', xUsername: 'alice', xDisplayName: 'Alice', workspace: { id: 'workspace-1', createdAt: '2026-01-01T00:00:00.000Z', notificationEmailVerified: true, telegramLinked: true, telegramUsername: 'alice_telegram' }, resources: { coins: 0, traders: 0, standaloneWallets: 0 }, alerts: { saved: 0, events: 0 } },
          { id: otherId, email: 'bob@example.test', createdAt: '2026-01-02T00:00:00.000Z', xUsername: null, xDisplayName: null, workspace: { id: 'workspace-2', createdAt: '2026-01-02T00:00:00.000Z', notificationEmailVerified: false, telegramLinked: false, telegramUsername: null }, resources: { coins: 0, traders: 0, standaloneWallets: 0 }, alerts: { saved: 0, events: 0 } },
        ], pagination: { nextCursor: accountId } });
      }
      return response({ id: accountId, createdAt: '2026-01-01T00:00:00.000Z', usage: { coins: 0, traders: 0 } });
    });
    vi.stubGlobal('fetch', fetcher);
    render(<AdminDashboard />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Accounts' }));
    expect(await screen.findByText('@alice')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '@alice' })).toBeNull();
    expect(screen.getByText('@alice_telegram')).toBeTruthy();
    expect(screen.getByText('Not verified')).toBeTruthy();
    expect(screen.getByText('Not linked')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'X username' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Workspace / Telegram' })).toBeNull();
    const masked = screen.getByText('a***@example.test');
    expect(masked.getAttribute('title')).toBe('alice@example.test');
    const search = screen.getByRole('textbox', { name: 'Search by account UUID or X username' });
    fireEvent.change(search, { target: { value: 'alice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('accounts?limit=25&search=alice'), { cache: 'no-store' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Load more accounts' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(expect.stringContaining(`cursor=${accountId}`), { cache: 'no-store' }));
    expect(accountRequests).toBe(3);
    fireEvent.click(screen.getByRole('button', { name: 'View details for @alice' }));
    expect(await screen.findByText('Account usage summary')).toBeTruthy();
    expect(screen.queryByText(/private@example/)).toBeNull();
  });

  it('puts founder adoption and stale delivery warnings first in Operations', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/overview')) return response({
        accounts: { total: 12, signups: 2 }, workspaces: { total: 12 }, resources: { watchedCoins: 20, traders: 8, standaloneWallets: 3 }, alerts: { saved: 6, enabled: 5, active: 2, events: 3 }, adoption: {}, currentAdmin: { workspaceCount: 1 }, windowStart: '2026-01-01T00:00:00.000Z',
      });
      if (url.includes('/operations')) return response({
        founder: { accountsWithAlertRules: 4, accountsWithMultipleAlertRules: 2 },
        worker: { status: 'unknown', reason: 'not_configured', data: null }, providers: {}, sync: { aggregates: [], states: [], recentRuns: [] }, ingestion: [],
        delivery: { queue: { pendingCount: 2, processingCount: 0, blockedCount: 0, oldestPendingAgeSeconds: 1800, oldestPendingOverdueSeconds: 1800, oldestProcessingAgeSeconds: null, lastOutboxActivityAt: '2026-01-01T11:30:00.000Z', lastDeliveryAttemptAt: '2026-01-01T11:30:00.000Z', staleThresholdSeconds: 900, stale: true, staleStatus: 'pending', staleAgeSeconds: 1800 }, outbox: [], attempts: [] },
        definitions: { source: 'Persisted records', privacy: 'Payloads are omitted' },
      });
      return response({ data: [], pagination: { nextCursor: null } });
    });
    vi.stubGlobal('fetch', fetcher);
    render(<AdminDashboard />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Operations' }));
    expect(await screen.findByRole('heading', { name: 'Founder overview' })).toBeTruthy();
    expect(screen.getByText('Accounts with 2+ rules')).toBeTruthy();
    expect(screen.getByText('Attention needed')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('15m');
    expect(screen.getByText(/Last outbox update:/)).toBeTruthy();
    expect(screen.getByText('Technical diagnostics · sync, ingestion, and providers')).toBeTruthy();
  });
});
