import { describe, expect, it } from 'vitest';
import { renderEmail, renderTelegramMessage } from './messages.js';

describe('alert delivery message templates', () => {
  it('renders an eight-digit email verification code with its deadline', () => {
    const message = renderEmail({
      template: 'email_verification',
      verificationCode: '00421873',
      expiresAt: '2026-10-31T13:00:00.000Z',
    });
    expect(message.subject).toContain('verification code');
    expect(message.text).toContain('00421873');
    expect(message.text).toContain('Do not share it with anyone');
    expect(message.html).toContain('Confirm your email address');
    expect(message.html).toContain('00421873');
    expect(message.html).toContain('10 minutes');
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
