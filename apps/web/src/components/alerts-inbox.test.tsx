// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

  it('opens Coin alerts by default, hides global History, and passes initial filters to saved coin rules', async () => {
    const coin = (id: string, alias: string) => ({ id, network: 'solana', alias, metadataName: null, metadataSymbol: alias, address: `${id}-address` });
    const combo = (id: string, name: string, coinId: string, alias: string) => ({
      id,
      name,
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
      people: [],
      wallets: [],
      coins: [{ coin: { id: coinId, network: 'solana', alias, metadataName: null, metadataSymbol: alias } }],
      events: [],
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/catalog')
        return { ok: true, json: async () => ({ data: { ...emptyCatalog, coins: [coin('coin-1', 'SOL'), coin('coin-2', 'PUMP')] } }) };
      if (url === '/backend/api/v1/watchlist/combos')
        return { ok: true, json: async () => ({ data: [combo('combo-1', 'SOL alert', 'coin-1', 'SOL'), combo('combo-2', 'PUMP alert', 'coin-2', 'PUMP')] }) };
      return savedAlertsBootstrap(url) ?? { ok: true, json: async () => ({ data: [] }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AlertsInbox initialFilters={{ coinId: 'coin-1' }} />);

    expect(await screen.findByRole('button', { name: 'Coin alerts' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Trader alerts' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'History' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Coin alerts' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Expand alert SOL alert' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Expand alert PUMP alert' })).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('/backend/api/v1/watchlist/combos');
  });

  it('shows saved Trader-only rules and their recent token events only in Trader alerts', async () => {
    const rule = {
      id: 'trader-rule-1',
      name: 'Ada and Grace overlap',
      mode: 'any',
      k: null,
      acquisition: 'any',
      enabled: true,
      scanStatus: 'ready',
      emailEnabled: false,
      telegramEnabled: false,
      traders: [{ person: { id: 'person-1', name: 'Ada' } }, { person: { id: 'person-2', name: 'Grace' } }],
      events: [{
        id: 'event-1',
        type: 'matched',
        createdAt: '2026-11-28T10:00:00.000Z',
        payload: { coinName: 'Recent Token', network: 'solana', traders: ['Ada', 'Grace'] },
      }],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/catalog')
        return { ok: true, json: async () => ({ data: { ...emptyCatalog, people: [{ id: 'person-1', name: 'Ada' }, { id: 'person-2', name: 'Grace' }] } }) };
      if (url === '/backend/api/v1/watchlist/trader-overlap-alerts')
        return { ok: true, json: async () => ({ data: [rule] }) };
      return savedAlertsBootstrap(url) ?? { ok: true, json: async () => ({ data: [] }) };
    }));
    render(<AlertsInbox />);

    expect(await screen.findByText('No saved alerts yet')).toBeTruthy();
    expect(screen.queryByText('Ada and Grace overlap')).toBeNull();
    expect(screen.queryByText('Recent Token')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Trader alerts' }));
    expect(await screen.findByText('Ada and Grace overlap')).toBeTruthy();
    expect(screen.getByText('Recent Token')).toBeTruthy();
    expect(screen.getByLabelText('Token history for Ada and Grace overlap')).toBeTruthy();
  });
  it('passes an initial Trader filter into Trader alerts without a coin filter', async () => {
    const ada = { id: 'person-1', name: 'Ada' };
    const grace = { id: 'person-2', name: 'Grace' };
    const base = { mode: 'all', k: null, acquisition: 'any', enabled: true, scanStatus: 'ready', emailEnabled: false, telegramEnabled: false, events: [] };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/backend/api/v1/watchlist/catalog')
        return { ok: true, json: async () => ({ data: { ...emptyCatalog, people: [ada, grace] } }) };
      if (url === '/backend/api/v1/watchlist/combos')
        return { ok: true, json: async () => ({ data: [] }) };
      if (url === '/backend/api/v1/watchlist/trader-overlap-alerts')
        return { ok: true, json: async () => ({ data: [
          { ...base, id: 'rule-ada', name: 'Ada alert', traders: [{ person: ada }] },
          { ...base, id: 'rule-grace', name: 'Grace alert', traders: [{ person: grace }] },
        ] }) };
      return { ok: true, json: async () => ({ data: { email: { verified: true, configured: true }, telegram: { linked: true, configured: true } } }) };
    }));
    render(<AlertsInbox initialFilters={{ traderId: 'person-2' }} />);

    await screen.findByText('No alerts use this Trader');
    fireEvent.click(screen.getByRole('button', { name: 'Trader alerts' }));
    expect(await screen.findByRole('button', { name: 'Edit alert Grace alert' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit alert Ada alert' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Filter alerts by Trader' }).textContent).toContain('Grace');
    expect(screen.queryByRole('combobox', { name: 'Filter alerts by coin' })).toBeNull();
  });

  it('opens the Trader-only alert builder separately from Coin alerts', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: URL | RequestInfo) => savedAlertsBootstrap(String(input)) ?? { ok: true, json: async () => ({ data: [] }) }));
    render(<AlertsInbox />);
    expect(await screen.findByText('No saved alerts yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trader alerts' }));
    expect(await screen.findByText('No Trader alerts yet')).toBeTruthy();
    expect(screen.getByText('Shared token alerts')).toBeTruthy();
    expect(screen.queryByText('Select Traders, not coins.')).toBeNull();
  });
});
