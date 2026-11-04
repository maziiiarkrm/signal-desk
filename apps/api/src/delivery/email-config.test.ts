import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasEmailProviderCredentials, isEmailSenderConfigured } from './email-config.js';

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => vi.stubEnv('RESEND_API_KEY', ''));

describe('email sender configuration', () => {
  it('recognizes Resend with an explicit sender and the delivery switch enabled', () => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'resend');
    vi.stubEnv('RESEND_API_KEY', 're_server_only_test');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'SignalDesk <onboarding@resend.dev>');
    vi.stubEnv('ALERT_DELIVERY_ENABLED', 'true');
    expect(hasEmailProviderCredentials()).toBe(true);
    expect(isEmailSenderConfigured()).toBe(true);
  });

  it.each(['key', 'sender', 'switch'])('requires the Resend %s setting', (missing) => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'resend');
    vi.stubEnv('RESEND_API_KEY', missing === 'key' ? '' : 're_server_only_test');
    vi.stubEnv('EMAIL_FROM_ADDRESS', missing === 'sender' ? '' : 'onboarding@resend.dev');
    vi.stubEnv('ALERT_DELIVERY_ENABLED', missing === 'switch' ? 'false' : 'true');
    expect(isEmailSenderConfigured()).toBe(false);
  });

  it('auto-detects Resend when a key is present but keeps explicit Gmail selection', () => {
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', '');
    vi.stubEnv('RESEND_API_KEY', 're_server_only_test');
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'onboarding@resend.dev');
    vi.stubEnv('ALERT_DELIVERY_ENABLED', 'true');
    expect(isEmailSenderConfigured()).toBe(true);
    vi.stubEnv('EMAIL_DELIVERY_PROVIDER', 'gmail');
    vi.stubEnv('GMAIL_USER', 'sender@gmail.com');
    vi.stubEnv('GMAIL_APP_PASSWORD', '');
    expect(isEmailSenderConfigured()).toBe(false);
  });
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
