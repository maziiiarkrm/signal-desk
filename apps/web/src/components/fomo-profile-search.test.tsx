// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FomoProfileSearch, TraderProfileSearch } from './fomo-profile-search';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('names the saved Trader owning a duplicate profile wallet and does not report a successful import', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).includes('/fomo/profiles?')) return Response.json({ data: [{ providerHandle: 'new_trader', wallets: { solana: '11111111111111111111111111111111' } }] });
    if (String(input).endsWith('/auth/csrf')) return Response.json({ data: { csrfToken: 'csrf' } });
    return Response.json({ error: { code: 'WALLET_ASSIGNED_TO_TRADER', message: 'This profile can’t be added because a wallet is already saved under “Maziar” (FOMO). Each wallet can belong to only one Trader.' } }, { status: 409 });
  }));
  render(<FomoProfileSearch />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'new_trader' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add Trader + wallets' }));
  expect((await screen.findByRole('alert')).textContent).toContain('“Maziar” (FOMO)');
  expect(screen.getByRole('alert').classList.contains('inline-error-banner')).toBe(true);
  expect(screen.getByText('Wallet already saved')).toBeTruthy();
  expect(screen.queryByText('Trader + wallets saved')).toBeNull();
});

it('searches Pump.fun, loads profile details, and saves the returned avatar and wallet like FOMO', async () => {
  const profile = { externalId: 'pump-user', providerHandle: 'alice', displayName: 'Alice', avatarUrl: 'https://example.test/pump.png', wallets: { solana: '11111111111111111111111111111111' } };
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/pumpfun/profiles?')) return Response.json({ data: [profile] });
    if (url.includes('/pumpfun/profiles/')) return Response.json({ data: profile });
    if (url.endsWith('/auth/csrf')) return Response.json({ data: { csrfToken: 'csrf' } });
    return Response.json({ data: {} });
  });
  vi.stubGlobal('fetch', fetcher);
  const { container } = render(<TraderProfileSearch platform="pumpfun" />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Search Pump.fun trader handle' }), { target: { value: '@alice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByText('Alice')).toBeTruthy();
  expect(fetcher).toHaveBeenCalledWith('/backend/api/v1/pumpfun/profiles?q=alice');
  expect(container.querySelector('.fomo-profile-avatar img')?.getAttribute('src')).toBe(profile.avatarUrl);
  fireEvent.click(screen.getByRole('button', { name: /Load profile/ }));
  await screen.findByRole('link', { name: /Solana wallet/ });
  expect(fetcher).toHaveBeenCalledWith('/backend/api/v1/pumpfun/profiles/pump-user');
  fireEvent.click(screen.getByRole('button', { name: 'Add Trader + wallets' }));
  expect(await screen.findByText('Trader + wallets saved')).toBeTruthy();
  expect(fetcher).toHaveBeenCalledWith('/backend/api/v1/watchlist/people/import', expect.objectContaining({
    body: JSON.stringify({ name: 'Alice', wallets: [{ network: 'solana', address: profile.wallets.solana }], avatarUrl: profile.avatarUrl, profile: { platform: 'pumpfun', handle: 'alice', externalId: 'pump-user', displayName: 'Alice', bio: null } }),
  }));
});

it('explains the shared PumpFomo key requirement when profile search is unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'Configure PUMPFOMO_API_KEY with read:fomo and read:pump scopes.' } }, { status: 503 })));
  render(<TraderProfileSearch platform="pumpfun" />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'alice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect((await screen.findByRole('alert')).textContent).toContain('PUMPFOMO_API_KEY');
  expect(screen.queryByText(/No Pump.fun Traders found/)).toBeNull();
});

it('searches FOMO and resolves profile wallets only on explicit request', async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).includes('?q=')
    ? Response.json({ data: [{ externalId: 'user-a', providerHandle: 'alice', displayName: 'Alice' }] })
    : Response.json({ data: { externalId: 'user-a', providerHandle: 'alice', displayName: 'Alice', wallets: { solana: '11111111111111111111111111111111' } } }));
  vi.stubGlobal('fetch', fetcher);
  render(<FomoProfileSearch />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '@alice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByText('Alice')).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith('/backend/api/v1/fomo/profiles?q=alice');
  fireEvent.click(screen.getByRole('button', { name: /Load profile/ }));
  expect((await screen.findByRole('link', { name: /Solana wallet/ })).getAttribute('href')).toBe('/wallets/11111111111111111111111111111111?chain=svm');
  expect(fetcher).toHaveBeenCalledWith('/backend/api/v1/fomo/profiles/alice');
});

it('surfaces missing credentials rather than pretending there are no traders', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'Configure FOMO_API_KEY.' } }, { status: 503 })));
  render(<FomoProfileSearch />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'alice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Configure FOMO_API_KEY.');
});

it('shows provider avatars and saves the Trader and both wallets with CSRF protection', async () => {
  const solana = '11111111111111111111111111111111';
  const evm = `0x${'a'.repeat(40)}`;
  const onSaved = vi.fn();
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/fomo/profiles?')) return Response.json({ data: [{
      externalId: 'user-a', providerHandle: 'alice', displayName: 'Alice',
      avatarUrl: 'https://example.test/alice.png', wallets: { solana, evm },
    }] });
    if (url.endsWith('/auth/csrf')) return Response.json({ data: { csrfToken: 'csrf' } });
    return Response.json({ data: {} });
  });
  vi.stubGlobal('fetch', fetcher);
  const { container } = render(<FomoProfileSearch onSaved={onSaved} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'alice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByText('Alice')).toBeTruthy();
  expect(container.querySelector('.fomo-profile-avatar img')?.getAttribute('src')).toBe('https://example.test/alice.png');
  expect(screen.queryByText(/Search via fomoapi.io/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add Trader + wallets' }));
  expect(await screen.findByText('Trader + wallets saved')).toBeTruthy();
  expect(fetcher).toHaveBeenCalledWith('/backend/api/v1/watchlist/people/import', expect.objectContaining({
    method: 'POST', headers: expect.objectContaining({ 'x-csrf-token': 'csrf' }),
    body: JSON.stringify({ name: 'Alice', wallets: [{ network: 'solana', address: solana }, { network: 'robinhood', address: evm }], avatarUrl: 'https://example.test/alice.png', profile: { platform: 'fomo', handle: 'alice', externalId: 'user-a', displayName: 'Alice', bio: null } }),
  }));
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it('saves a wallet individually without importing or reassigning the Trader', async () => {
  const address = '11111111111111111111111111111111';
  const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).includes('/fomo/profiles?')
    ? Response.json({ data: [{ providerHandle: 'alice', wallets: { solana: address } }] })
    : String(input).endsWith('/auth/csrf') ? Response.json({ data: { csrfToken: 'csrf' } }) : Response.json({ data: {} }));
  vi.stubGlobal('fetch', fetcher);
  render(<FomoProfileSearch />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'alice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add Solana wallet to watchlist' }));
  expect(await screen.findByText('Saved')).toBeTruthy();
  expect(fetcher).toHaveBeenCalledWith('/backend/api/v1/watchlist/wallets', expect.objectContaining({ method: 'POST' }));
});

it('asks before attaching already saved standalone wallets to a Trader', async () => {
  const address = '11111111111111111111111111111111';
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/fomo/profiles?')) return Response.json({ data: [{ providerHandle: 'alice', wallets: { solana: address } }] });
    if (url.endsWith('/auth/csrf')) return Response.json({ data: { csrfToken: 'csrf' } });
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    return body.reuseExistingWallets ? Response.json({ data: {} }) : Response.json({ error: { code: 'REUSE_STANDALONE_WALLETS', message: 'Wallet already saved.' } }, { status: 409 });
  }));
  render(<FomoProfileSearch />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'alice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add Trader + wallets' }));
  expect(await screen.findByText('Reuse your saved wallets?')).toBeTruthy();
  expect(requests).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Reuse wallets & add Trader' }));
  expect(await screen.findByText('Trader + wallets saved')).toBeTruthy();
  expect(requests[1]?.reuseExistingWallets).toBe(true);
});
