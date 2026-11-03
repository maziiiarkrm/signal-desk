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

  it('shows matched coins, Traders, wallet addresses, and balances in combo alerts', () => {
    const payload = {
      template: 'combo_event',
      comboName: 'Pump Alert',
      eventType: 'qualified',
      occurredAt: '2026-11-02T13:33:07.606Z',
      details: {
        matchedCoinCount: 1,
        matchedCoins: [
          {
            coinName: 'Example Token',
            coinSymbol: 'EXM',
            network: 'solana',
            tokenAddress: 'So11111111111111111111111111111111111111112',
            qualifies: true,
            holders: [
              {
                holderName: '<Trader One>',
                holderKind: 'person',
                walletAddress: '11111111111111111111111111111111',
                quantity: '42.5',
              },
            ],
          },
        ],
      },
    } as const;
    const email = renderEmail(payload);
    const telegram = renderTelegramMessage(payload);

    expect(email.text).toContain('1 qualifying coin');
    expect(email.text).toContain('Example Token (EXM)');
    expect(email.text).toContain('Trader <Trader One> · 42.5 EXM');
    expect(email.text).toContain('Wallet: 11111111111111111111111111111111');
    expect(email.html).toContain('&lt;Trader One&gt;');
    expect(email.html).not.toContain('<Trader One>');
    expect(telegram).toContain('<b>Example Token</b>');
    expect(telegram).toContain('<code>EXM</code>');
    expect(telegram).toContain('42.5 EXM');
    expect(telegram).toContain('11111111111111111111111111111111');
    expect(telegram).toContain('&lt;Trader One&gt;');
    expect(telegram).not.toContain('<Trader One>');
  });

  it('renders qualification reminders as repeat notices', () => {
    const message = renderEmail({
      template: 'combo_event',
      comboName: 'Pump Alert',
      eventType: 'qualification_reminder',
      details: { matchedCoinCount: 1 },
    });
    expect(message.subject).toBe('Pump Alert still qualifies');
    expect(message.text).toContain('Pump Alert still qualifies.');
    expect(renderTelegramMessage({
      template: 'combo_event',
      comboName: 'Pump Alert',
      eventType: 'qualification_reminder',
      details: { matchedCoinCount: 1 },
    })).toContain('STILL QUALIFIES');
  });
});
