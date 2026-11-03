// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DashboardAuthGate } from './dashboard-auth-gate.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('DashboardAuthGate', () => {
  it('shows the sign-in screen instead of dashboard content when signed out', async () => {
    window.history.replaceState({}, '', '/settings');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })));
    render(
      <DashboardAuthGate>
        <div>Private dashboard</div>
      </DashboardAuthGate>,
    );

    expect(await screen.findByRole('button', { name: /Continue with X/ })).toBeTruthy();
    expect(screen.queryByText('Private dashboard')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Sign in to continue' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Back to home/ }).getAttribute('href')).toBe('/');
  });

  it('shows the public landing page at the root when signed out', async () => {
    window.history.replaceState({}, '', '/');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })));
    render(
      <DashboardAuthGate>
        <div>Private dashboard</div>
      </DashboardAuthGate>,
    );

    expect(await screen.findByRole('heading', { name: /Watch the wallets.*Catch the signal/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('#landing-top');
    expect(screen.getAllByRole('link', { name: /Open your workspace/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: /Follow activity across the chains you use/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /More research sources.*Still your rules/ })).toBeTruthy();
    expect(screen.getAllByText('COMING SOON')).toHaveLength(2);
    expect(screen.queryByText('Private dashboard')).toBeNull();
  });

  it('reveals dashboard content after the session is confirmed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ data: { user: { id: 'user-1' } } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )));
    render(
      <DashboardAuthGate>
        <div>Private dashboard</div>
      </DashboardAuthGate>,
    );

    expect(await screen.findByText('Private dashboard')).toBeTruthy();
  });

  it('hides dashboard content immediately after a sign-out event', async () => {
    window.history.replaceState({}, '', '/settings');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ data: { user: { id: 'user-1' } } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )));
    render(
      <DashboardAuthGate>
        <div>Private dashboard</div>
      </DashboardAuthGate>,
    );
    expect(await screen.findByText('Private dashboard')).toBeTruthy();

    window.dispatchEvent(new Event('signaldesk:signed-out'));
    await waitFor(() => expect(screen.queryByText('Private dashboard')).toBeNull());
    expect(screen.getByRole('button', { name: /Continue with X/ })).toBeTruthy();
  });
});
