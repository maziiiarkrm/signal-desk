import { z } from 'zod';

const payloadSchema = z.object({
  template: z.enum(['email_verification', 'holder_activity', 'combo_event']),
  verificationCode: z.string().regex(/^\d{8}$/).optional(),
  expiresAt: z.string().datetime().optional(),
  holderLabel: z.string().max(128).optional(),
  holderKind: z.enum(['person', 'wallet']).optional(),
  side: z.enum(['buy', 'sell']).optional(),
  amount: z.string().max(128).optional(),
  coinName: z.string().max(191).nullable().optional(),
  coinAddress: z.string().max(128).optional(),
  network: z.enum(['solana', 'robinhood']).optional(),
  walletAddress: z.string().max(128).optional(),
  occurredAt: z.string().datetime().optional(),
  comboName: z.string().max(64).optional(),
  eventType: z.enum(['qualified', 'reactivated', 'qualification_reminder', 'activity', 'deactivated']).optional(),
  details: z.unknown().optional(),
});

const comboDetailsSchema = z.object({
  matchedCoinCount: z.number().int().nonnegative().optional(),
  matchedCoins: z.array(z.object({
    coinName: z.string().nullable().optional(),
    coinSymbol: z.string().nullable().optional(),
    network: z.enum(['solana', 'robinhood']),
    tokenAddress: z.string().optional(),
    qualifies: z.boolean().optional(),
    holders: z.array(z.object({
      holderName: z.string(),
      holderKind: z.enum(['person', 'wallet']),
      walletAddress: z.string(),
      quantity: z.string(),
    })).optional(),
  })).optional(),
}).passthrough();

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function prettyNetwork(network: 'solana' | 'robinhood') {
  return network === 'solana' ? 'Solana' : 'Robinhood Chain';
}

function eventLabel(type: string | undefined) {
  switch (type) {
    case 'qualified':
      return 'qualified';
    case 'reactivated':
      return 'reactivated';
    case 'qualification_reminder':
      return 'still qualifies';
    case 'deactivated':
      return 'deactivated';
    default:
      return 'updated';
  }
}

function renderComboEvent(comboName: string, eventType: string | undefined, occurredAt: string | undefined, rawDetails: unknown) {
  const parsedDetails = comboDetailsSchema.safeParse(rawDetails);
  const details = parsedDetails.success ? parsedDetails.data : undefined;
  const coins = details?.matchedCoins ?? [];
  const matchedCoinCount = details?.matchedCoinCount;
  const title = `${comboName} ${eventLabel(eventType)}`;
  const lines = [
    `${title}.`,
    matchedCoinCount === undefined
      ? ''
      : `${matchedCoinCount} qualifying ${matchedCoinCount === 1 ? 'coin' : 'coins'}`,
  ];

  if (coins.length) {
    lines.push('', 'Matched holdings');
    for (const coin of coins) {
      const coinLabel = coin.coinName || coin.coinSymbol || coin.tokenAddress || 'Selected coin';
      const symbolSuffix = coin.coinSymbol && coin.coinSymbol !== coinLabel
        ? ` (${coin.coinSymbol})`
        : '';
      lines.push(
        `• ${prettyNetwork(coin.network)} · ${coinLabel}${symbolSuffix}${coin.qualifies === false ? ' · below holder threshold' : ''}`,
      );
      for (const holder of coin.holders ?? []) {
        const holderLabel = holder.holderKind === 'person'
          ? `Trader ${holder.holderName}`
          : holder.holderName;
        const amountLabel = `${holder.quantity} ${coin.coinSymbol || coinLabel}`;
        lines.push(`  ${holderLabel} · ${amountLabel} · Wallet: ${holder.walletAddress}`);
      }
    }
  }
  if (occurredAt) lines.push('', `Observed: ${new Date(occurredAt).toISOString()}`);
  const text = lines.filter(Boolean).join('\n');
  const coinCards = coins.map((coin) => {
    const coinLabel = coin.coinName || coin.coinSymbol || coin.tokenAddress || 'Selected coin';
    const symbolSuffix = coin.coinSymbol && coin.coinSymbol !== coinLabel
      ? ` (${coin.coinSymbol})`
      : '';
    const rows = (coin.holders ?? []).map((holder) => {
      const holderLabel = holder.holderKind === 'person'
        ? `Trader ${holder.holderName}`
        : holder.holderName;
      return `<tr>
        <td style="padding:10px 8px;border-top:1px solid #e8ecea;color:#1e2a24;font-size:13px;">${escapeHtml(holderLabel)}</td>
        <td style="padding:10px 8px;border-top:1px solid #e8ecea;color:#1e2a24;font-size:13px;white-space:nowrap;">${escapeHtml(holder.quantity)} ${escapeHtml(coin.coinSymbol || coinLabel)}</td>
        <td style="padding:10px 8px;border-top:1px solid #e8ecea;color:#53615a;font-family:monospace;font-size:11px;word-break:break-all;">${escapeHtml(holder.walletAddress)}</td>
      </tr>`;
    }).join('');
    const thresholdNote = coin.qualifies === false
      ? '<span style="color:#9a6814;">Below holder threshold</span>'
      : '<span style="color:#19805a;">Meets holder threshold</span>';
    return `<section style="margin:16px 0 0;padding:16px;border:1px solid #e2e8e4;border-radius:10px;background:#fbfcfb;">
      <p style="margin:0 0 5px;color:#67756d;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;">${escapeHtml(prettyNetwork(coin.network))} · ${thresholdNote}</p>
      <h2 style="margin:0 0 12px;color:#17211d;font-size:17px;">${escapeHtml(coinLabel + symbolSuffix)}</h2>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;text-align:left;">
        <thead><tr>
          <th style="padding:7px 8px;color:#748078;font-size:10px;text-transform:uppercase;">Trader / wallet</th>
          <th style="padding:7px 8px;color:#748078;font-size:10px;text-transform:uppercase;">Balance</th>
          <th style="padding:7px 8px;color:#748078;font-size:10px;text-transform:uppercase;">Address</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
  }).join('');
  const summary = matchedCoinCount === undefined
    ? ''
    : `<p style="margin:0 0 12px;color:#53615a;font-size:14px;">${matchedCoinCount} qualifying ${matchedCoinCount === 1 ? 'coin' : 'coins'}</p>`;
  const observed = occurredAt
    ? `<p style="margin:18px 0 0;color:#7b8780;font-size:11px;">Observed: ${escapeHtml(new Date(occurredAt).toISOString())}</p>`
    : '';
  const html = `<div style="margin:0;padding:24px;background:#f2f5f3;color:#17211d;font-family:Arial,Helvetica,sans-serif;">
    <div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8e4;border-radius:14px;">
      <p style="margin:0 0 8px;color:#25825f;font-size:10px;font-weight:700;letter-spacing:.12em;">SIGNAL DESK · WATCHLIST ALERT</p>
      <h1 style="margin:0 0 14px;font-size:23px;line-height:1.3;">${escapeHtml(title)}</h1>
      ${summary}${coinCards}${observed}
    </div>
  </div>`;
  return { subject: title, text, html };
}

export function renderEmail(payload: unknown): RenderedEmail {
  const input = payloadSchema.parse(payload);
  let subject: string;
  let text: string;
  let html: string | undefined;

  if (input.template === 'email_verification') {
    if (!input.verificationCode) throw new Error('EMAIL_TEMPLATE_DATA_MISSING');
    subject = 'Your Signal Desk verification code';
    text = [
      'Confirm your email address',
      '',
      'Enter this code in Settings > Alert delivery to confirm this address and enable email alerts:',
      '',
      input.verificationCode,
      '',
      'This code expires in 10 minutes. Do not share it with anyone.',
      "If you didn't request this, you can safely ignore this email.",
      '',
      'Signal Desk · Automated message',
    ].join('\n');
    html = renderVerificationHtml(input.verificationCode);
  } else if (input.template === 'holder_activity') {
    const action = input.side === 'sell' ? 'sold' : 'bought';
    const coin = input.coinName || input.coinAddress || 'a selected coin';
    const holder = input.holderLabel || 'A watched holder';
    const network = input.network ? ` on ${prettyNetwork(input.network)}` : '';
    subject = `${holder} ${action} ${coin}`;
    text = [
      `${holder} ${action} ${input.amount ?? ''} ${coin}${network}.`.replace(/\s+/g, ' '),
      input.occurredAt ? `Observed: ${new Date(input.occurredAt).toISOString()}` : '',
      input.walletAddress ? `Watched wallet: ${input.walletAddress}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  } else {
    const comboName = input.comboName || 'Your combo';
    const rendered = renderComboEvent(
      comboName,
      input.eventType,
      input.occurredAt,
      input.details,
    );
    subject = rendered.subject;
    text = rendered.text;
    html = rendered.html;
  }

  return {
    subject,
    text,
    html: html ?? `<div style="font-family: sans-serif; white-space: pre-line"><p>${escapeHtml(text)}</p></div>`,
  };
}

function renderVerificationHtml(code: string) {
  const safeCode = escapeHtml(code);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Your Signal Desk verification code</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f3f5f4;color:#17211d;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f3f5f4;">
      <tr>
        <td align="center" style="padding:36px 16px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e3e8e4;border-radius:12px;">
            <tr>
              <td style="padding:24px 32px;border-bottom:1px solid #edf0ed;">
                <p style="margin:0;color:#17211d;font-size:15px;font-weight:700;letter-spacing:1.2px;">SIGNAL DESK</p>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 10px;color:#5b7664;font-size:11px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;">Email verification</p>
                <h1 style="margin:0 0 14px;color:#17211d;font-size:25px;line-height:1.3;font-weight:650;">Confirm your email address</h1>
                <p style="margin:0 0 22px;color:#53615a;font-size:15px;line-height:1.65;">Enter this code in <strong>Settings &rsaquo; Alert delivery</strong> to confirm this address and enable email alerts.</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px;background-color:#f3f7ed;border:1px solid #e2ebd7;border-radius:8px;">
                  <tr>
                    <td align="center" style="padding:20px 12px;color:#263b2c;font-family:Arial,Helvetica,sans-serif;font-size:32px;font-weight:700;letter-spacing:8px;line-height:1.2;">${safeCode}</td>
                  </tr>
                </table>
                <p style="margin:0 0 8px;color:#53615a;font-size:13px;line-height:1.6;">This code expires in <strong>10 minutes</strong>. For your security, do not share it with anyone.</p>
                <p style="margin:0;color:#6e7973;font-size:13px;line-height:1.6;">If you didn&rsquo;t request this, you can safely ignore this email.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;border-top:1px solid #edf0ed;color:#87918b;font-size:11px;line-height:1.5;">Signal Desk &middot; Automated account security message</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function renderTelegramMessage(payload: unknown) {
  const input = payloadSchema.parse(payload);
  if (input.template !== 'combo_event') {
    const email = renderEmail(input);
    return escapeHtml(`${email.subject}\n\n${email.text}`);
  }

  const comboName = input.comboName || 'Your combo';
  const detailsResult = comboDetailsSchema.safeParse(input.details);
  const details = detailsResult.success ? detailsResult.data : undefined;
  const coins = details?.matchedCoins ?? [];
  const event = eventLabel(input.eventType);
  const eventIcon = input.eventType === 'deactivated'
    ? '⚠️'
    : input.eventType === 'activity' || input.eventType === 'qualification_reminder'
      ? '🔔'
      : '✅';
  const parts = [
    `🔔 <b>${escapeHtml(comboName)} · ${escapeHtml(event.toUpperCase())}</b>`,
  ];
  let currentLength = parts[0]?.length ?? 0;
  let truncated = false;
  const addBlock = (block: string) => {
    if (currentLength + block.length + 1 > 3_800) {
      truncated = true;
      return false;
    }
    parts.push(block);
    currentLength += block.length + 1;
    return true;
  };

  if (details?.matchedCoinCount !== undefined) {
    addBlock(`${eventIcon} <b>${details.matchedCoinCount} qualifying ${details.matchedCoinCount === 1 ? 'coin' : 'coins'}</b>`);
  }
  if (input.occurredAt) {
    const observed = new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date(input.occurredAt));
    addBlock(`🕒 <i>Observed ${escapeHtml(observed)} UTC</i>`);
  }

  for (const coin of coins) {
    const coinName = coin.coinName || coin.coinSymbol || coin.tokenAddress || 'Selected coin';
    const symbol = coin.coinSymbol && coin.coinSymbol !== coinName
      ? ` <code>${escapeHtml(coin.coinSymbol)}</code>`
      : '';
    const threshold = coin.qualifies === false
      ? '⚪ Below holder threshold'
      : '🟢 Meets holder threshold';
    if (!addBlock(`\n🪙 <b>${escapeHtml(coinName)}</b>${symbol}\n🌐 ${escapeHtml(prettyNetwork(coin.network))} · ${threshold}`)) break;

    for (const holder of coin.holders ?? []) {
      const holderName = holder.holderKind === 'person'
        ? `Trader ${holder.holderName}`
        : holder.holderName;
      const amount = `${holder.quantity} ${coin.coinSymbol || coinName}`;
      if (!addBlock(`👤 <b>${escapeHtml(holderName)}</b>\n💰 ${escapeHtml(amount)}\n👛 <code>${escapeHtml(holder.walletAddress)}</code>`)) break;
    }
    if (truncated) break;
  }

  if (truncated) parts.push('… Additional holdings omitted to fit Telegram’s message limit.');
  return parts.join('\n');
}
