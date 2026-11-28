import { describe, expect, it } from 'vitest';
import { renderEmail, renderTelegramMessage } from './messages.js';

describe('alert delivery message templates', () => {
  it('renders per-token overlap loss and unknown provenance with a logo and bounded Telegram text', () => {
    const payload = { template: 'trader_overlap_event', alertName: 'My Traders', eventType: 'lost', network: 'solana', coinAddress: 'token-X', coinName: '<Token>', coinImageUrl: 'https://example.test/token.png', traders: ['Alice'], unknownTraders: ['Alice'], required: 2, acquisition: 'buy', occurredAt: '2026-11-28T12:00:00.000Z' };
    const email = renderEmail(payload);
    expect(email.text).toContain('no longer matches');
    expect(email.text).toContain('Alice');
    expect(email.text).toContain('Unknown acquisition source');
    expect(email.html).toContain('&lt;Token&gt;');
    expect(email.html).toContain('src="https://example.test/token.png"');
    expect(renderTelegramMessage({ ...payload, traders: Array(100).fill('Long trader name '.repeat(8)) }).length).toBeLessThanOrEqual(4000);
  });
  it('includes saved coin logos in HTML emails while keeping Telegram text-only', () => {
    const payload = { template: 'combo_event', comboName: 'Pump alert', eventType: 'qualified', details: { matchedCoins: [{ coinName: 'Pump', coinSymbol: 'PUMP', coinImageUrl: 'https://example.test/pump.png', network: 'solana' }] } };
    expect(renderEmail(payload).html).toContain('src="https://example.test/pump.png"');
    expect(renderTelegramMessage(payload)).not.toContain('<img');
    const activity = renderEmail({ template: 'holder_activity', holderLabel: 'Trader', coinName: 'Pump', coinImageUrl: 'https://example.test/pump.png' });
    expect(activity.html).toContain('src="https://example.test/pump.png"');
  });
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

  it('includes the saved rule in email and links Telegram Trader names to their wallets', () => {
    const payload = {
      template: 'combo_event', comboName: 'PUMP holders', eventType: 'qualified',
      rule: {
        holderMode: 'k_of_n', holderK: 2, holderCount: 3,
        holders: ['Orange', 'Gainzy', '<Narc>'],
        coinMode: 'all', coinK: null, coinCount: 1, coins: ['Pump (PUMP)'],
        notificationFrequency: 'once', notificationLimit: null,
      },
      details: { matchedCoinCount: 1, matchedCoins: [{
        coinName: 'Pump', coinSymbol: 'PUMP', network: 'solana', qualifies: true,
        holders: [{ holderName: 'Orange', holderKind: 'person',
          holderAvatarUrl: 'https://example.test/orange.png',
          walletAddress: '11111111111111111111111111111111', quantity: '124241.81394' }],
      }] },
    };
    const email = renderEmail(payload);
    const telegram = renderTelegramMessage(payload);
    expect(email.html).toContain('Your alert rule');
    expect(email.html).toContain('src="https://example.test/orange.png"');
    expect(email.text).toContain('At least 2 of 3 selected holders must hold the same coin.');
    expect(email.text).toContain('At least 1 of 1 selected coins must meet that holder rule.');
    expect(email.html).toContain('&lt;Narc&gt;');
    expect(telegram).toContain('YOUR ALERT RULE');
    expect(telegram).toContain('Once per qualifying streak');
    expect(telegram).toContain('<b>Trader Orange</b></a>');
    expect(telegram).toContain('Balance: <b>124,241.81394 PUMP</b>');
    expect(telegram).toContain('https://solscan.io/account/11111111111111111111111111111111');
    expect(telegram).not.toContain('Wallet:');
    expect(telegram).not.toContain('Meets holder threshold');
    expect(telegram).not.toContain('Observed holdings');
    expect(telegram).not.toContain('👛');
  });

  it('keeps long Telegram messages bounded without cutting HTML tags', () => {
    const message = renderTelegramMessage({
      template: 'combo_event', comboName: 'Many holders', eventType: 'qualified',
      details: { matchedCoinCount: 1, matchedCoins: [{
        coinName: 'Pump', coinSymbol: 'PUMP', network: 'solana',
        holders: Array.from({ length: 100 }, (_, i) => ({
          holderName: `Holder ${i}`, holderKind: 'person',
          walletAddress: '11111111111111111111111111111111', quantity: '12345.67',
        })),
      }] },
    });
    expect(message.length).toBeLessThan(4096);
    expect(message).toContain('Additional holdings omitted');
    expect((message.match(/<a /g) ?? []).length).toBe((message.match(/<\/a>/g) ?? []).length);
  });
});
