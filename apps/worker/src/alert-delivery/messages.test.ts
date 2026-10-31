import { describe, expect, it } from 'vitest';
import { renderEmail, renderTelegramMessage } from './messages.js';

describe('alert delivery message templates', () => {
  it('renders a one-time email verification link with its deadline', () => {
    const message = renderEmail({
      template: 'email_verification',
      verificationUrl: 'https://app.example/verify-email#one-time-token',
      expiresAt: '2026-10-31T13:00:00.000Z',
    });
    expect(message.subject).toContain('Verify');
    expect(message.text).toContain('one-time-token');
    expect(message.html).toContain('expires in one hour');
  });

  it('escapes holder-provided display values before rendering HTML', () => {
    const message = renderEmail({
      template: 'holder_activity',
      holderLabel: '<img src=x onerror=alert(1)>',
      side: 'buy',
      amount: '10',
      coinName: '<token>',
      network: 'solana',
      occurredAt: '2026-10-31T12:00:00.000Z',
    });
    expect(message.subject).toContain('<img');
    expect(message.html).not.toContain('<img');
    expect(message.html).toContain('&lt;img');
    expect(renderTelegramMessage({
      template: 'combo_event',
      comboName: 'Holder + coin',
      eventType: 'deactivated',
      details: { matchedCoinCount: 0 },
    })).toContain('0 qualifying coin');
  });
});
