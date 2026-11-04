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
  email: {
    address: 'person@example.test',
    verified: false,
    configured: false,
    verificationPending: true,
    canRemove: true,
  },
  telegram: { configured: true, linked: false },
};
type TestSettings = Omit<typeof settings, 'email'> & {
  email: {
    address: string | null;
    verified: boolean;
    configured: boolean;
    verificationPending: boolean;
    canRemove?: boolean;
  };
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AlertDeliverySettings', () => {
  it('shows the verification form and configuration guidance without delivery history', async () => {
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

    expect(await screen.findByText('Verification required')).toBeTruthy();
    expect(screen.getByText(/To send verification codes/)).toBeTruthy();
    expect(screen.getByText('Not linked')).toBeTruthy();
    expect(screen.getByLabelText('Verification code')).toBeTruthy();
    expect(screen.queryByText('Recent external delivery status')).toBeNull();
  });

  it('does not expose an X-only account internal placeholder as its email', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL | RequestInfo) => {
        if (String(input) === '/backend/api/v1/delivery/preferences')
          return response({
            data: {
              ...settings,
              email: {
                address: null,
                verified: false,
                configured: false,
                verificationPending: false,
              },
            },
          });
        if (String(input) === '/backend/api/v1/delivery/status')
          return response({ data: [] });
        return response({ data: {} });
      }),
    );
    render(<AlertDeliverySettings />);

    expect(await screen.findByText('Not configured')).toBeTruthy();
    expect(screen.getByText(/X doesn’t share your sign-in email/)).toBeTruthy();
    expect(screen.queryByText(/accounts\.signaldesk\.invalid/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save email' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send verification link' })).toBeNull();
  });

  it('lets an X-only user save a contact email when the sender is not configured', async () => {
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/backend/api/v1/delivery/preferences')
        return response({
          data: {
            ...settings,
            email: {
              address: null,
              verified: false,
              configured: false,
              verificationPending: false,
            },
          },
        });
      if (url === '/backend/api/v1/delivery/status') return response({ data: [] });
      if (url === '/backend/api/v1/auth/csrf')
        return response({ data: { csrfToken: 'csrf-delivery' } });
      if (url === '/backend/api/v1/auth/email' && init?.method === 'PATCH')
        return response({ data: { email: 'contact@example.test', verificationPending: false } });
      return response({ data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertDeliverySettings />);

    fireEvent.change(await screen.findByLabelText('Contact email'), {
      target: { value: 'contact@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save email' }));

    expect(await screen.findByText(/Email saved\. Configure an email sender for the API and worker/)).toBeTruthy();
    const patch = fetchMock.mock.calls.find(
      ([url, init]) => String(url) === '/backend/api/v1/auth/email' && init?.method === 'PATCH',
    );
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ email: 'contact@example.test' });
  });

  it('shows the verification code input after an enabled sender accepts a code request', async () => {
    const configuredSettings = { ...settings, email: { ...settings.email, configured: true, verificationPending: false } };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/backend/api/v1/delivery/preferences') return response({ data: configuredSettings });
      if (url.endsWith('/auth/csrf')) return response({ data: { csrfToken: 'csrf-delivery' } });
      if (url.endsWith('/auth/email/verification') && init?.method === 'POST') {
        configuredSettings.email.verificationPending = true;
        return response({ data: { verificationPending: true } });
      }
      return response({ data: [] });
    }));
    render(<AlertDeliverySettings />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send verification code' }));
    expect(await screen.findByLabelText('Verification code')).toBeTruthy();
  });

  it('shows code entry when saving the same unverified contact email', async () => {
    const configuredSettings = {
      ...settings,
      email: { ...settings.email, configured: true, verificationPending: true },
    };
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/backend/api/v1/delivery/preferences')
        return response({ data: configuredSettings });
      if (url === '/backend/api/v1/delivery/status') return response({ data: [] });
      if (url === '/backend/api/v1/auth/csrf')
        return response({ data: { csrfToken: 'csrf-delivery' } });
      if (url === '/backend/api/v1/auth/email' && init?.method === 'PATCH')
        return response({
          data: {
            email: 'person@example.test',
            status: 'verification_code_pending',
            verificationPending: true,
          },
        });
      return response({ data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertDeliverySettings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Change contact email' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and send code' }));

    expect(await screen.findByText(/A verification code is already pending/)).toBeTruthy();
    expect(screen.getByLabelText('Verification code')).toBeTruthy();
  });

  it('closes edit mode when the verified email has not changed', async () => {
    const verifiedSettings = {
      ...settings,
      email: { ...settings.email, verified: true, configured: true, verificationPending: false },
    };
    const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url === '/backend/api/v1/delivery/preferences') return response({ data: verifiedSettings });
      if (url === '/backend/api/v1/delivery/status') return response({ data: [] });
      if (url === '/backend/api/v1/auth/csrf') return response({ data: { csrfToken: 'csrf-delivery' } });
      return response({ data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertDeliverySettings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Change contact email' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and send code' }));

    expect(await screen.findByText(/No changes made/)).toBeTruthy();
    expect(screen.getByText('person@example.test')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/backend/api/v1/auth/email')).toBe(false);
  });

  it('removes a contact email after confirmation', async () => {
    let currentSettings: TestSettings = {
      ...settings,
      email: { ...settings.email, verified: true, canRemove: true },
    };
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/backend/api/v1/delivery/preferences') return response({ data: currentSettings });
      if (url === '/backend/api/v1/delivery/status') return response({ data: [] });
      if (url === '/backend/api/v1/auth/csrf') return response({ data: { csrfToken: 'csrf-delivery' } });
      if (url === '/backend/api/v1/auth/email' && init?.method === 'DELETE') {
        currentSettings = {
          ...currentSettings,
          email: { ...currentSettings.email, address: null, verified: false, verificationPending: false },
        };
        return response({ data: { emailRemoved: true } });
      }
      return response({ data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertDeliverySettings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Remove contact email' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));

    expect(await screen.findByText(/Contact email removed/)).toBeTruthy();
    expect(await screen.findByLabelText('Contact email')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url, init]) => String(url) === '/backend/api/v1/auth/email' && init?.method === 'DELETE')).toBe(true);
  });

  it('keeps saved-alert delivery out of Settings and provides a private Telegram link', async () => {
    vi.stubGlobal('open', vi.fn(() => null));
    const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url === '/backend/api/v1/delivery/preferences')
        return response({ data: settings });
      if (url === '/backend/api/v1/delivery/status') return response({ data: [] });
      if (url === '/backend/api/v1/auth/csrf')
        return response({ data: { csrfToken: 'csrf-delivery' } });
      if (url === '/backend/api/v1/telegram/link-challenges')
        return response({ data: { deepLink: 'https://t.me/AppBot?start=challenge', expiresAt: '2099-10-31T12:10:00.000Z' } }, 201);
      return response({ data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AlertDeliverySettings />);
    expect(await screen.findByRole('heading', { name: 'Email alerts' })).toBeTruthy();
    expect(screen.queryByLabelText('Email alerts for Ada grouping')).toBeNull();
    expect(screen.queryByText('Two coins')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open Telegram to link' }));
    const privateLink = await screen.findByRole('link', { name: /Open private bot chat/ });
    expect(privateLink.getAttribute('href')).toBe('https://t.me/AppBot?start=challenge');
    expect(screen.getByRole('button', { name: 'Waiting for Telegram' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/Press Start in Telegram/)).toBeTruthy();
  });
});
