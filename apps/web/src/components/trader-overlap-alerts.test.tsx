// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { TraderOverlapAlerts } from './trader-overlap-alerts.js';
function response(payload: unknown, status = 200) { return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } }); }
const readyDelivery = () => response({ data: { email: { verified: true, configured: true }, telegram: { linked: true, configured: true } } });
const catalog = { data: { people: [{ id: 'a', name: 'Trader A', wallets: [] }, { id: 'b', name: 'Trader B', wallets: [] }, { id: 'c', name: 'Trader C', wallets: [] }], coins: [], wallets: [] } };
const stylesheet = document.createElement('style');
const savedRule = {
  id: 'alert-1', name: 'Alpha overlap', mode: 'k_of_n' as const, k: 2, acquisition: 'transfer' as const,
  enabled: true, scanStatus: 'ready', emailEnabled: true, telegramEnabled: false,
  traders: [{ person: catalog.data.people[0] }, { person: catalog.data.people[1] }], events: [],
};
beforeAll(() => {
  stylesheet.textContent = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../app/globals.css'), 'utf8');
  document.head.appendChild(stylesheet);
});
afterAll(() => { stylesheet.remove(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/alerts'); });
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
  it('groups alert settings on the left and the Trader picker on the right', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/watchlist/catalog') ? response(catalog) : response({ data: [] })));
    const { container } = render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));

    const form = container.querySelector('form.trader-alert-form') as HTMLFormElement;
    const settings = form.querySelector('.trader-alert-settings');
    const traderPicker = form.querySelector('.trader-alert-trader-selector');
    expect(settings).not.toBeNull();
    expect(traderPicker).not.toBeNull();
    expect(settings?.parentElement).toBe(form);
    expect(traderPicker?.parentElement).toBe(form);

    expect(within(settings as HTMLElement).getByRole('textbox', { name: 'Alert name' })).toBeTruthy();
    expect(within(settings as HTMLElement).getByRole('combobox', { name: 'Holder threshold' })).toBeTruthy();
    expect(within(settings as HTMLElement).getByRole('combobox', { name: 'Acquisition filter' })).toBeTruthy();
    expect(within(settings as HTMLElement).getByRole('group', { name: /NOTIFICATION CHANNELS/i })).toBeTruthy();
    expect(within(settings as HTMLElement).getByText(/Native SOL and ETH are excluded/)).toBeTruthy();
    expect(within(settings as HTMLElement).getByRole('button', { name: 'Save alert' })).toBeTruthy();
    expect(within(traderPicker as HTMLElement).getByRole('searchbox', { name: 'Search Traders by name' })).toBeTruthy();
    const traderCheckbox = within(traderPicker as HTMLElement).getByRole('checkbox', { name: /^Trader A/ }) as HTMLInputElement;
    const traderRow = traderCheckbox.closest('label') as HTMLElement;
    expect(window.getComputedStyle(traderRow).display).toBe('flex');
    expect(window.getComputedStyle(traderRow).justifyContent).toBe('flex-start');
    expect(window.getComputedStyle(traderCheckbox).width).toBe('auto');
    expect(window.getComputedStyle(traderCheckbox).marginRight).toBe('4px');

    const formStyles = window.getComputedStyle(form);
    expect(formStyles.display).toBe('grid');
    expect(formStyles.gridTemplateColumns).not.toBe('none');
  });
  it('filters saved Trader alerts by included Trader and clears the filter', async () => {
    const onFiltersChange = vi.fn();
    const rule = (id: string, name: string, traderIds: string[]) => ({
      ...savedRule, id, name,
      traders: traderIds.map(personId => ({ person: catalog.data.people.find(person => person.id === personId)! })),
    });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/delivery/preferences')) return readyDelivery();
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [
        rule('alert-a', 'Trader A only', ['a']),
        rule('alert-b', 'Trader B only', ['b']),
        rule('alert-ab', 'Trader A and B', ['a', 'b']),
      ] });
      return response({ data: {} });
    }));
    render(<TraderOverlapAlerts onFiltersChange={onFiltersChange} />);

    expect(await screen.findByRole('button', { name: 'Edit alert Trader A only' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Filter alerts by Trader' }).textContent).toContain('All Traders');
    expect(screen.queryByRole('combobox', { name: 'Filter alerts by coin' })).toBeNull();
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter alerts by Trader' }));
    fireEvent.click(screen.getByRole('option', { name: /Trader B/ }));

    expect(screen.queryByRole('heading', { name: 'Trader A only' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Trader B only' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Trader A and B' })).toBeTruthy();
    expect(screen.getByText('2 of 3 saved alerts shown')).toBeTruthy();
    expect(new URL(window.location.href).searchParams.get('traderId')).toBe('b');
    expect(onFiltersChange).toHaveBeenLastCalledWith({ traderId: 'b' });

    fireEvent.click(screen.getByRole('combobox', { name: 'Filter alerts by Trader' }));
    fireEvent.click(screen.getByRole('option', { name: /Trader C/ }));
    expect(await screen.findByText('No alerts use this Trader')).toBeTruthy();
    expect(screen.getByText('“Trader C” isn’t included in any saved alert.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all alerts' }));
    expect(screen.getByText('3 of 3 saved alerts shown')).toBeTruthy();
    expect(new URL(window.location.href).searchParams.has('traderId')).toBe(false);
    expect(onFiltersChange).toHaveBeenLastCalledWith({ traderId: undefined });
  });
  it('defaults new Trader alerts to All selected Traders, including after cancel', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/watchlist/catalog') ? response(catalog) : response({ data: [] })));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));
    expect(screen.getByRole('combobox', { name: 'Holder threshold' }).textContent).toContain('All selected Traders');
    expect(screen.queryByRole('spinbutton', { name: 'Required matching Traders' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create your first Trader alert' }));
    expect(screen.getByRole('combobox', { name: 'Holder threshold' }).textContent).toContain('All selected Traders');
  });
  it('shows Combo-style card actions and keeps Trader deletion behind confirmation', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let currentRule = { ...savedRule };
    let deleted = false;
    const confirmMock = vi.fn().mockReturnValue(false);
    vi.stubGlobal('confirm', confirmMock);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push({ url, init });
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/auth/csrf')) return response({ data: { csrfToken: 'csrf' } });
      if (url.endsWith('/alert-1') && init?.method === 'PATCH') {
        currentRule = { ...currentRule, ...JSON.parse(String(init.body)) };
        return response({ data: currentRule });
      }
      if (url.endsWith('/alert-1') && init?.method === 'DELETE') {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: deleted ? [] : [currentRule] });
      return response({ error: { message: 'Unexpected request' } }, 404);
    }));

    render(<TraderOverlapAlerts />);
    const editButton = await screen.findByRole('button', { name: 'Edit alert Alpha overlap' });
    const card = editButton.closest('article') as HTMLElement;
    const actions = card.querySelector('.combo-alert-actions') as HTMLElement;
    expect(within(actions).getByRole('switch', { name: 'Enable alert Alpha overlap' })).toBeTruthy();
    expect(within(actions).getByRole('button', { name: 'Delete alert Alpha overlap' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Disable alert' })).toBeNull();

    fireEvent.click(within(actions).getByRole('switch', { name: 'Enable alert Alpha overlap' }));
    await waitFor(() => expect(calls.some(call => call.init?.method === 'PATCH' && call.url.endsWith('/alert-1'))).toBe(true));
    const toggleCall = calls.find(call => call.init?.method === 'PATCH' && call.url.endsWith('/alert-1'));
    expect(JSON.parse(String(toggleCall?.init?.body))).toEqual({ enabled: false });

    fireEvent.click(screen.getByRole('button', { name: 'Delete alert Alpha overlap' }));
    expect(confirmMock).toHaveBeenCalledWith('Delete Trader alert “Alpha overlap” and its history?');
    expect(calls.some(call => call.init?.method === 'DELETE')).toBe(false);

    confirmMock.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete alert Alpha overlap' }));
    expect(await screen.findByText('No Trader alerts yet')).toBeTruthy();
    expect(calls.some(call => call.init?.method === 'DELETE' && call.url.endsWith('/alert-1'))).toBe(true);
  });
  it('lets users enable Email and Telegram from a saved Trader alert card', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let currentRule = { ...savedRule, emailEnabled: false, telegramEnabled: false };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push({ url, init });
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/delivery/preferences')) return readyDelivery();
      if (url.endsWith('/auth/csrf')) return response({ data: { csrfToken: 'csrf-delivery' } });
      if (url.endsWith('/alert-1') && init?.method === 'PATCH') {
        currentRule = { ...currentRule, ...JSON.parse(String(init.body)) };
        return response({ data: currentRule });
      }
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [currentRule] });
      return response({ error: { message: 'Unexpected request' } }, 404);
    }));

    render(<TraderOverlapAlerts />);
    const notifications = await screen.findByRole('region', { name: 'Notification channels for Alpha overlap' });
    const email = within(notifications).getByRole('checkbox', { name: 'Email alerts for Alpha overlap' }) as HTMLInputElement;
    const telegram = within(notifications).getByRole('checkbox', { name: 'Telegram alerts for Alpha overlap' }) as HTMLInputElement;
    expect(email.checked).toBe(false);
    expect(telegram.checked).toBe(false);

    fireEvent.click(email);
    await waitFor(() => expect(calls.some(call => call.init?.method === 'PATCH' && JSON.parse(String(call.init.body)).emailEnabled === true)).toBe(true));
    expect(email.checked).toBe(true);
    const emailPatch = calls.find(call => call.init?.method === 'PATCH' && JSON.parse(String(call.init.body)).emailEnabled === true);
    expect(JSON.parse(String(emailPatch?.init?.body))).toEqual({ emailEnabled: true });
    expect(emailPatch?.init?.headers).toMatchObject({ 'x-csrf-token': 'csrf-delivery' });

    fireEvent.click(telegram);
    await waitFor(() => expect(calls.some(call => call.init?.method === 'PATCH' && JSON.parse(String(call.init.body)).telegramEnabled === true)).toBe(true));
    expect(telegram.checked).toBe(true);
    expect(await screen.findByText('Active: Email · Telegram')).toBeTruthy();
  });
  it('prefills and PATCHes the full Trader alert definition when editing', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let currentRule = { ...savedRule, telegramEnabled: true };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push({ url, init });
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/delivery/preferences')) return response({ data: { email: { verified: true, configured: true }, telegram: { linked: false, configured: true } } });
      if (url.endsWith('/auth/csrf')) return response({ data: { csrfToken: 'csrf-edit' } });
      if (url.endsWith('/alert-1') && init?.method === 'PATCH') {
        currentRule = { ...currentRule, ...JSON.parse(String(init.body)) };
        return response({ data: currentRule });
      }
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [currentRule] });
      return response({ error: { message: 'Unexpected request' } }, 404);
    }));

    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit alert Alpha overlap' }));
    expect((screen.getByRole('textbox', { name: 'Alert name' }) as HTMLInputElement).value).toBe('Alpha overlap');
    expect((screen.getByRole('checkbox', { name: /^Trader A/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: /^Trader B/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: /^Trader C/ }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole('combobox', { name: 'Holder threshold' }).textContent).toContain('At least K selected Traders');
    expect((screen.getByRole('spinbutton', { name: 'Required matching Traders' }) as HTMLInputElement).value).toBe('2');
    expect(screen.getByRole('combobox', { name: 'Acquisition filter' }).textContent).toContain('Transfer only');
    expect((screen.getByRole('checkbox', { name: 'Email notifications' }) as HTMLInputElement).checked).toBe(true);
    const telegram = screen.getByRole('checkbox', { name: 'Telegram notifications' }) as HTMLInputElement;
    expect(telegram.checked).toBe(true);
    expect(telegram.disabled).toBe(true);

    fireEvent.change(screen.getByRole('textbox', { name: 'Alert name' }), { target: { value: 'Renamed overlap' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/alert-1') && call.init?.method === 'PATCH')).toBe(true));
    const update = calls.find(call => call.url.endsWith('/alert-1') && call.init?.method === 'PATCH');
    expect(JSON.parse(String(update?.init?.body))).toEqual({
      name: 'Renamed overlap', traderIds: ['a', 'b'], mode: 'k_of_n', k: 2,
      acquisition: 'transfer', emailEnabled: true, telegramEnabled: true,
    });
    expect(update?.init?.headers).toMatchObject({ 'x-csrf-token': 'csrf-edit' });
    expect(await screen.findByText('Trader alert updated.')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Alert name' })).toBeNull();
  });
  it('edits a legacy any-holder alert as a two-Trader threshold', async () => {
    const legacyRule = { ...savedRule, mode: 'any' as const, k: null };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/delivery/preferences')) return readyDelivery();
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [legacyRule] });
      return response({ data: {} });
    }));

    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit alert Alpha overlap' }));

    expect(screen.getByRole('combobox', { name: 'Holder threshold' }).textContent).toContain('At least K selected Traders');
    expect((screen.getByRole('spinbutton', { name: 'Required matching Traders' }) as HTMLInputElement).value).toBe('2');
  });
  it('cancels Trader alert editing without sending a PATCH', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push({ url, init });
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [savedRule] });
      return response({ data: { csrfToken: 'csrf' } });
    }));

    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit alert Alpha overlap' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Alert name' }), { target: { value: 'Discarded name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel edit' }));

    expect(screen.queryByRole('textbox', { name: 'Alert name' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Create Trader alert' })).toBeTruthy();
    expect(calls.some(call => call.init?.method === 'PATCH')).toBe(false);
  });
  it('creates a trader-only 2-of-3 rule without a one-Trader threshold', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push({ url, init });
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/delivery/preferences')) return readyDelivery();
      if (url.endsWith('/trader-overlap-alerts') && init?.method === 'POST') return response({ data: { id: 'rule-1', name: 'Alpha overlap', scanStatus: 'scanning', traders: [] } }, 201);
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [] });
      if (url.endsWith('/auth/csrf')) return response({ data: { csrfToken: 'csrf' } });
      return response({ data: {} });
    }));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Alert name' }), { target: { value: 'Alpha overlap' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /^Trader A/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Trader B/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Trader C/ }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Holder threshold' }));
    expect(screen.queryByRole('option', { name: 'Any selected Trader' })).toBeNull();
    expect(screen.getByRole('option', { name: 'All selected Traders' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'At least K selected Traders' }));
    expect((screen.getByRole('spinbutton', { name: 'Required matching Traders' }) as HTMLInputElement).min).toBe('2');
    expect((screen.getByRole('spinbutton', { name: 'Required matching Traders' }) as HTMLInputElement).max).toBe('3');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Required matching Traders' }), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Acquisition filter' }));
    expect(screen.getByRole('option', { name: 'Buy only' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Transfer only' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Any of these (buy or transfer)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'Transfer only' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Email notifications' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save alert' }));
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/trader-overlap-alerts') && call.init?.method === 'POST')).toBe(true));
    const sent = JSON.parse(String(calls.find(call => call.url.endsWith('/trader-overlap-alerts') && call.init?.method === 'POST')?.init?.body));
    expect(sent).toMatchObject({ name: 'Alpha overlap', traderIds: ['a', 'b', 'c'], mode: 'k_of_n', k: 2, acquisition: 'transfer', emailEnabled: true });
    expect(calls.find(call => call.init?.method === 'POST' && call.url.includes('trader-overlap-alerts'))?.init?.headers).toMatchObject({ 'x-csrf-token': 'csrf' });
    expect(screen.queryByText('SOL')).toBeNull();
  });
  it('prevents saving an alert with only one selected Trader', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input); calls.push(url);
      return url.endsWith('/watchlist/catalog') ? response(catalog) : response({ data: [] });
    }));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Alert name' }), { target: { value: 'Single holder' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /^Trader A/ }));

    expect(screen.getByText('Select at least two Traders to create a shared-token alert.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save alert' }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some(url => url.endsWith('/auth/csrf'))).toBe(false);
  });
  it('searches saved Trader rows without losing selections or showing standalone wallets', async () => {
    const traderCatalog = { data: {
      people: [
        { id: 'a', name: 'Alpha Trader', avatarUrl: 'https://example.test/alpha.png', wallets: [{ network: 'solana' as const }] },
        { id: 'b', name: 'Beta Trader', wallets: [{ network: 'solana' as const }, { network: 'robinhood' as const }] },
        { id: 'c', name: 'Gamma Trader', wallets: [] },
      ],
      coins: [],
      wallets: [{ id: 'wallet-1', label: 'Standalone wallet', address: 'wallet-address', network: 'solana' }],
    } };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/watchlist/catalog') ? response(traderCatalog) : response({ data: [] })));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));

    const traderPicker = screen.getByRole('group', { name: 'Select Traders' });
    const rows = within(traderPicker).getAllByRole('checkbox');
    expect(rows).toHaveLength(3);
    const alphaCheckbox = screen.getByRole('checkbox', { name: /^Alpha Trader/ });
    const alphaRow = alphaCheckbox.closest('label');
    expect(alphaRow?.querySelector('.trader-avatar img')?.getAttribute('src')).toBe('https://example.test/alpha.png');
    expect(within(alphaRow as HTMLElement).getByText((_, element) => element?.tagName === 'SMALL' && element.textContent?.replace(/\s+/g, ' ').trim() === 'Trader · 1 wallet(s)')).toBeTruthy();
    const betaCheckbox = screen.getByRole('checkbox', { name: /^Beta Trader/ });
    expect(within(betaCheckbox.closest('label') as HTMLElement).getByText((_, element) => element?.tagName === 'SMALL' && element.textContent?.replace(/\s+/g, ' ').trim() === 'Trader · 2 wallet(s)')).toBeTruthy();
    expect(screen.queryByLabelText('Standalone wallet')).toBeNull();
    expect(screen.queryByText(/standalone wallet/i)).toBeNull();

    fireEvent.click(alphaCheckbox);
    const search = screen.getByRole('searchbox', { name: 'Search Traders by name' });
    fireEvent.change(search, { target: { value: 'beta' } });
    const filteredBetaCheckbox = screen.getByRole('checkbox', { name: /^Beta Trader/ });
    expect(filteredBetaCheckbox).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /^Alpha Trader/ })).toBeNull();
    fireEvent.click(filteredBetaCheckbox);
    fireEvent.change(search, { target: { value: '' } });
    expect((screen.getByRole('checkbox', { name: /^Alpha Trader/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: /^Beta Trader/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: /^Gamma Trader/ }) as HTMLInputElement).checked).toBe(false);

    fireEvent.change(search, { target: { value: 'no matching trader' } });
    expect(screen.getByText('No Traders match this search.')).toBeTruthy();
    expect(within(traderPicker).queryAllByRole('checkbox')).toHaveLength(0);
  });
  it('shows Watchlist guidance and disables submit when the saved Trader catalog is empty', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/watchlist/catalog') ? response({ data: { people: [], coins: [], wallets: [] } }) : response({ data: [] })));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));
    expect(screen.getByText('Save Traders in Watchlist before creating this alert.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save alert' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('keeps a disabled legacy single-Trader alert editable but prevents re-enabling it', async () => {
    const legacyRule = {
      ...savedRule, mode: 'any' as const, k: null, enabled: false,
      traders: [{ person: catalog.data.people[0] }],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/watchlist/catalog') ? response(catalog) : response({ data: [legacyRule] })));
    render(<TraderOverlapAlerts />);

    const editButton = await screen.findByRole('button', { name: 'Edit alert Alpha overlap' });
    const card = editButton.closest('article') as HTMLElement;
    expect((within(card).getByRole('switch', { name: 'Enable alert Alpha overlap' }) as HTMLInputElement).disabled).toBe(true);
    expect(within(card).getByText(/Needs a 2\+ Trader threshold/)).toBeTruthy();
    expect(within(card).getByText('Edit this alert to use a threshold that requires at least two Traders before enabling it.')).toBeTruthy();
    expect((editButton as HTMLButtonElement).disabled).toBe(false);
  });
  it.each([
    {
      label: 'unverified Email',
      email: { verified: false, configured: true },
      telegram: { linked: true, configured: true },
      disabled: 'Email notifications',
      enabled: 'Telegram notifications',
      reason: /Verify your contact email/,
    },
    {
      label: 'unconfigured Email',
      email: { verified: true, configured: false },
      telegram: { linked: true, configured: true },
      disabled: 'Email notifications',
      enabled: 'Telegram notifications',
      reason: /Email delivery is not configured/,
    },
    {
      label: 'unlinked Telegram',
      email: { verified: true, configured: true },
      telegram: { linked: false, configured: true },
      disabled: 'Telegram notifications',
      enabled: 'Email notifications',
      reason: /Link Telegram in/,
    },
    {
      label: 'unconfigured Telegram',
      email: { verified: true, configured: true },
      telegram: { linked: true, configured: false },
      disabled: 'Telegram notifications',
      enabled: 'Email notifications',
      reason: /Telegram delivery is not configured/,
    },
  ])('disables $label and keeps a ready channel selectable', async ({ email, telegram, disabled, enabled, reason }) => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/delivery/preferences')) return response({ data: { email, telegram } });
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [] });
      return response({ data: {} });
    }));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));

    expect(await screen.findByText(reason)).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: disabled }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: enabled }) as HTMLInputElement).disabled).toBe(false);
  });
  it('keeps both notification controls disabled while readiness is loading or unavailable', async () => {
    let resolvePreferences!: (value: Response) => void;
    const pendingPreferences = new Promise<Response>((resolve) => { resolvePreferences = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/delivery/preferences')) return pendingPreferences;
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [] });
      return response({ data: {} });
    }));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));
    expect((screen.getByRole('checkbox', { name: 'Email notifications' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Telegram notifications' }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('Checking notification setup…')).toBeTruthy();

    resolvePreferences(readyDelivery());
    await waitFor(() => {
      expect((screen.getByRole('checkbox', { name: 'Email notifications' }) as HTMLInputElement).disabled).toBe(false);
      expect((screen.getByRole('checkbox', { name: 'Telegram notifications' }) as HTMLInputElement).disabled).toBe(false);
    });
  });
  it('keeps notification controls disabled and directs users to Settings if readiness cannot be checked', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/delivery/preferences')) return response({ error: { message: 'Unavailable' } }, 503);
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [] });
      return response({ data: {} });
    }));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));

    expect(await screen.findByText(/Could not verify channel setup/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Email notifications' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Telegram notifications' }) as HTMLInputElement).disabled).toBe(true);
  });
  it('treats malformed successful readiness responses as unverifiable setup', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/watchlist/catalog')) return response(catalog);
      if (url.endsWith('/delivery/preferences')) return response({ data: { email: { verified: true }, telegram: { linked: false, configured: true } } });
      if (url.endsWith('/trader-overlap-alerts')) return response({ data: [] });
      return response({ data: {} });
    }));
    render(<TraderOverlapAlerts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first Trader alert' }));

    expect(await screen.findByText(/Could not verify channel setup/)).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Email notifications' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Telegram notifications' }) as HTMLInputElement).disabled).toBe(true);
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
