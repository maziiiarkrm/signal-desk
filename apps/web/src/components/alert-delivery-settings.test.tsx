// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlertDeliverySettings } from './alert-delivery-settings.js';

function response(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const settings = {
  email: { address: 'person@example.test', verified: false, configured: false },
  telegram: { configured: true, linked: false },
  people: [
    {
      id: 'person-1',
      name: 'Ada grouping',
      emailEnabled: false,
      telegramEnabled: false,
    },
  ],
  wallets: [],
  combos: [
    {
      id: 'combo-1',
      name: 'Two coins',
      emailEnabled: true,
      telegramEnabled: false,
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AlertDeliverySettings', () => {
  it('shows verification/configuration gates and recent delivery failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL | RequestInfo) => {
        if (String(input) === '/backend/api/v1/delivery/preferences')
          return response({ data: settings });
        if (String(input) === '/backend/api/v1/delivery/status')
          return response({
            data: [
              {
                id: 'delivery-1',
                channel: 'email',
                sourceType: 'combo_event',
                status: 'blocked',
                attemptCount: 0,
                lastErrorCode: 'UNVERIFIED_EMAIL',
                createdAt: '2026-10-31T12:00:00.000Z',
                deliveredAt: null,
              },
            ],
          });
        return response({ data: {} });
      }),
    );
    render(<AlertDeliverySettings />);

    expect(await screen.findByText('verification required')).toBeTruthy();
    expect(screen.getByText(/Email sender is not configured/)).toBeTruthy();
    expect(screen.getByText('not linked')).toBeTruthy();
    expect(screen.getByText('email · combo event')).toBeTruthy();
    expect(screen.getByText('unverified email')).toBeTruthy();
  });

  it('does not expose an X-only account internal placeholder as its email', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL | RequestInfo) => {
        if (String(input) === '/backend/api/v1/delivery/preferences')
          return response({
            data: {
              ...settings,
              email: { address: null, verified: false, configured: false },
            },
          });
        if (String(input) === '/backend/api/v1/delivery/status')
          return response({ data: [] });
        return response({ data: {} });
      }),
    );
    render(<AlertDeliverySettings />);

    expect(await screen.findByText('No notification email configured')).toBeTruthy();
    expect(screen.getByText(/Email alerts are unavailable for X-only accounts/)).toBeTruthy();
    expect(screen.queryByText(/accounts\.signaldesk\.invalid/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send verification link' })).toBeNull();
  });

  it('updates independent holder settings and provides a private Telegram link', async () => {
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/backend/api/v1/delivery/preferences')
        return response({ data: settings });
      if (url === '/backend/api/v1/delivery/status') return response({ data: [] });
      if (url === '/backend/api/v1/auth/csrf')
        return response({ data: { csrfToken: 'csrf-delivery' } });
      if (url === '/backend/api/v1/telegram/link-challenges')
        return response({ data: { deepLink: 'https://t.me/AppBot?start=challenge', expiresAt: '2026-10-31T12:10:00.000Z' } }, 201);
      if (url === '/backend/api/v1/delivery/holders/person/person-1' && init?.method === 'PATCH')
        return response({ data: {} });
      return response({ data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertDeliverySettings />);
    const emailToggle = await screen.findByLabelText('Email alerts for Ada grouping');
    fireEvent.click(emailToggle);
    await screen.findByText('Delivery preferences updated.');
    const patch = fetchMock.mock.calls.find(
      ([url, init]) => String(url) === '/backend/api/v1/delivery/holders/person/person-1' && init?.method === 'PATCH',
    );
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ emailEnabled: true });
    expect(new Headers(patch?.[1]?.headers).get('x-csrf-token')).toBe('csrf-delivery');

    fireEvent.click(screen.getByRole('button', { name: 'Link Telegram' }));
    const privateLink = await screen.findByRole('link', { name: /Open private bot chat/ });
    expect(privateLink.getAttribute('href')).toBe('https://t.me/AppBot?start=challenge');
  });
});
