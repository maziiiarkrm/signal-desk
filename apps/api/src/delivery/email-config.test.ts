import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasEmailProviderCredentials, isEmailSenderConfigured } from './email-config.js';

afterEach(() => vi.unstubAllEnvs());

describe('email sender configuration', () => {
  it('recognizes Gmail SMTP credentials when delivery is enabled', () => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'gmail');
    vi.stubEnv('GMAIL_USER', 'sender@gmail.com');
    vi.stubEnv('GMAIL_APP_PASSWORD', 'app-password');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'sender@gmail.com');
    vi.stubEnv('ALERT_DELIVERY_ENABLED', 'true');

    expect(hasEmailProviderCredentials()).toBe(true);
    expect(isEmailSenderConfigured()).toBe(true);
  });

  it('requires both Gmail credentials and the global delivery switch', () => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'gmail');
    vi.stubEnv('GMAIL_USER', 'sender@gmail.com');
    vi.stubEnv('GMAIL_APP_PASSWORD', '');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'sender@gmail.com');
    vi.stubEnv('ALERT_DELIVERY_ENABLED', 'false');

    expect(isEmailSenderConfigured()).toBe(false);
  });

  it('continues to support the HTTP gateway configuration', () => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'http');
    vi.stubEnv('EMAIL_DELIVERY_ENDPOINT', 'https://mailer.example.test/send');
    vi.stubEnv('EMAIL_DELIVERY_TOKEN', 'server-token');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'alerts@example.test');
    vi.stubEnv('ALERT_DELIVERY_ENABLED', 'true');

    expect(isEmailSenderConfigured()).toBe(true);
  });

  it('does not silently fall back to HTTP when Gmail credentials are partially set', () => {
    vi.stubEnv('EMAIL_DELIVERY_ENDPOINT', 'https://mailer.example.test/send');
    vi.stubEnv('EMAIL_DELIVERY_TOKEN', 'server-token');
    vi.stubEnv('GMAIL_USER', 'sender@gmail.com');
    vi.stubEnv('GMAIL_APP_PASSWORD', '');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'alerts@example.test');
    vi.stubEnv('ALERT_DELIVERY_ENABLED', 'true');

    expect(isEmailSenderConfigured()).toBe(false);
  });
});
