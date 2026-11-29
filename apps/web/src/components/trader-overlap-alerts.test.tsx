// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TraderOverlapAlerts } from './trader-overlap-alerts.js';
function response(payload: unknown, status = 200) { return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } }); }
const catalog = { data: { people: [{ id: 'a', name: 'Trader A', wallets: [] }, { id: 'b', name: 'Trader B', wallets: [] }, { id: 'c', name: 'Trader C', wallets: [] }], coins: [], wallets: [] } };
const stylesheet = document.createElement('style');
beforeAll(() => {
  stylesheet.textContent = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../app/globals.css'), 'utf8');
  document.head.appendChild(stylesheet);
});
afterAll(() => { stylesheet.remove(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('Trader overlap alert builder', () => {
  it('renders saved Trader rules as bordered, padded, rounded cards', async () => {
    const alert = { id: 'rule-1', name: 'Alpha overlap', mode: 'all', k: null, acquisition: 'any', enabled: true, scanStatus: 'ready', emailEnabled: false, telegramEnabled: false, traders: [{ person: { id: 'a', name: 'Trader A' } }], events: [] };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/watchlist/catalog') ? response(catalog) : response({ data: [alert] })));
    const { container } = render(<TraderOverlapAlerts />);
    const rule = await waitFor(() => {
      const element = container.querySelector('.trader-overlap-rule');
      expect(element).not.toBeNull();
      return element as HTMLElement;
    });
    const styles = window.getComputedStyle(rule);
    expect(styles.borderTopWidth).toBe('1px');
    expect(styles.borderTopStyle).toBe('solid');
    expect(styles.paddingTop).toBe('18px');
    expect(styles.borderRadius).toBe('18px');
  });
  it('creates a trader-only 2-of-3 rule with an acquisition filter and CSRF', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push({ url, init });
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/trader-overlap-alerts') && init?.method === 'POST') return response({ data: { id: 'rule-1', name: 'Alpha overlap', scanStatus: 'scanning', traders: [] } }, 201);
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [] });
      if (url.endsWith('/auth/csrf')) return response({ data: { csrfToken: 'csrf' } });
      return response({ data: {} });
    }));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Alert name' }), { target: { value: 'Alpha overlap' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Trader A' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Trader B' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Trader C' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Holder threshold' }), { target: { value: 'k_of_n' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'K of selected Traders' }), { target: { value: '2' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Acquisition filter' }), { target: { value: 'transfer' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Email' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save alert' }));
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/trader-overlap-alerts') && call.init?.method === 'POST')).toBe(true));
    const sent = JSON.parse(String(calls.find(call => call.url.endsWith('/trader-overlap-alerts') && call.init?.method === 'POST')?.init?.body));
    expect(sent).toMatchObject({ name: 'Alpha overlap', traderIds: ['a', 'b', 'c'], mode: 'k_of_n', k: 2, acquisition: 'transfer', emailEnabled: true });
    expect(calls.find(call => call.init?.method === 'POST' && call.url.includes('trader-overlap-alerts'))?.init?.headers).toMatchObject({ 'x-csrf-token': 'csrf' });
    expect(screen.queryByText('SOL')).toBeNull();
  });
  it('renders per-token match/loss events, unknown source, scanning state, and metadata fallback', async () => {
    const alert = { id: 'rule-1', name: 'Alpha', mode: 'k_of_n', k: 2, acquisition: 'buy', enabled: true, scanStatus: 'scanning', emailEnabled: false, telegramEnabled: false,
      traders: [{ person: { id: 'a', name: 'Trader A' } }, { person: { id: 'b', name: 'Trader B' } }],
      events: [
        { id: 'lost', type: 'lost', createdAt: '2026-11-28T12:00:00.000Z', payload: { coinAddress: 'token-Y', coinName: null, eventType: 'lost', traders: [], unknownTraders: [], network: 'robinhood' } },
        { id: 'match', type: 'matched', createdAt: '2026-11-28T11:00:00.000Z', payload: { coinAddress: 'token-X', coinName: 'Token X', coinImageUrl: 'https://example.test/x.png', eventType: 'matched', traders: ['Trader A', 'Trader B'], unknownTraders: ['Trader B'], network: 'solana' } },
      ] };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/watchlist/catalog') ? response(catalog) : response({ data: [alert] })));
    render(<TraderOverlapAlerts />);
    expect(await screen.findByText(/Scanning existing holdings/)).toBeTruthy();
    expect(screen.getByText('Token X')).toBeTruthy();
    expect(screen.getByText(/Unknown acquisition source/)).toBeTruthy();
    expect(screen.getByText('token-Y')).toBeTruthy();
  });
});
