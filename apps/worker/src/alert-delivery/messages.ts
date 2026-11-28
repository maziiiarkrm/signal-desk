import { z } from 'zod';
import { normalizeImageUrl, overlapNoticeSchema } from '@cti/shared';

const ruleSchema = z.object({
  holderMode: z.enum(['any', 'all', 'k_of_n']),
  holderK: z.number().int().positive().nullable().optional(),
  holderCount: z.number().int().positive(),
  holders: z.array(z.string()),
  coinMode: z.enum(['any', 'all', 'k_of_n']),
  coinK: z.number().int().positive().nullable().optional(),
  coinCount: z.number().int().positive(),
  coins: z.array(z.string()),
  coinDetails: z.array(z.object({ name: z.string(), imageUrl: z.string().nullable().optional() })).optional(),
  notificationFrequency: z.enum(['once', 'every_check', 'limited']),
  notificationLimit: z.number().int().positive().nullable().optional(),
});

const payloadSchema = z.object({
  template: z.enum(['email_verification', 'holder_activity', 'combo_event']),
  verificationCode: z.string().regex(/^\d{8}$/).optional(),
  expiresAt: z.string().datetime().optional(),
  holderLabel: z.string().max(128).optional(),
  holderAvatarUrl: z.string().nullable().optional(),
  holderKind: z.enum(['person', 'wallet']).optional(),
  side: z.enum(['buy', 'sell']).optional(),
  amount: z.string().max(128).optional(),
  coinName: z.string().max(191).nullable().optional(),
  coinImageUrl: z.string().nullable().optional(),
  coinAddress: z.string().max(128).optional(),
  network: z.enum(['solana', 'robinhood']).optional(),
  walletAddress: z.string().max(128).optional(),
  occurredAt: z.string().datetime().optional(),
  comboName: z.string().max(64).optional(),
  eventType: z.enum(['qualified', 'reactivated', 'qualification_reminder', 'activity', 'deactivated']).optional(),
  details: z.unknown().optional(),
  rule: ruleSchema.optional(),
});

const comboDetailsSchema = z.object({
  matchedCoinCount: z.number().int().nonnegative().optional(),
  matchedCoins: z.array(z.object({
    coinName: z.string().nullable().optional(),
    coinSymbol: z.string().nullable().optional(),
    coinImageUrl: z.string().nullable().optional(),
    network: z.enum(['solana', 'robinhood']),
    tokenAddress: z.string().optional(),
    qualifies: z.boolean().optional(),
    holders: z.array(z.object({
      holderName: z.string(),
      holderAvatarUrl: z.string().nullable().optional(),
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

function emailAvatar(url: string | null | undefined, name: string) {
  const imageUrl = normalizeImageUrl(url);
  if (!imageUrl) return '';
  return `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(name)}" width="28" height="28" style="width:28px;height:28px;border-radius:50%;object-fit:cover;vertical-align:middle;margin-right:8px;" />`;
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

function ruleSummary(rule: z.infer<typeof ruleSchema>) {
  const holderRequired = rule.holderMode === 'all' ? rule.holderCount : rule.holderMode === 'k_of_n' ? rule.holderK ?? 1 : 1;
  const coinRequired = rule.coinMode === 'all' ? rule.coinCount : rule.coinMode === 'k_of_n' ? rule.coinK ?? 1 : 1;
  return [
    `At least ${holderRequired} of ${rule.holderCount} selected holders must hold the same coin.`,
    `At least ${coinRequired} of ${rule.coinCount} selected coins must meet that holder rule.`,
    `Notices: ${rule.notificationFrequency === 'every_check' ? 'Every qualifying check' : rule.notificationFrequency === 'limited' ? `First ${rule.notificationLimit ?? 1} qualifying checks` : 'Once per qualifying streak'}.`,
  ];
}

function readableTime(value: string) {
  return `${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value))} UTC`;
}

function compactAddress(value: string) {
  return value.length > 16 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;
}

function traderWalletLink(name: string, address: string, network: 'solana' | 'robinhood') {
  const valid = network === 'solana'
    ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
    : /^0x[a-fA-F0-9]{40}$/.test(address);
  const label = `<b>${escapeHtml(name)}</b>`;
  if (!valid) return label;
  const origin = network === 'solana' ? 'https://solscan.io/account/' : 'https://rh-scan.com/address/';
  return `<a href="${origin}${encodeURIComponent(address)}">${label}</a>`;
}

function readableBalance(value: string) {
  if (!/^\d+(\.\d+)?$/.test(value)) return value;
  const [whole = '', fraction = ''] = value.split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction ? `.${fraction}` : ''}`;
}

function renderComboEvent(comboName: string, eventType: string | undefined, occurredAt: string | undefined, rawDetails: unknown, rule?: z.infer<typeof ruleSchema>) {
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
  if (rule) lines.push('', 'Your alert rule', ...ruleSummary(rule), `Selected holders: ${rule.holders.join(', ')}`, `Selected coins: ${rule.coins.join(', ')}`);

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
  if (occurredAt) lines.push('', `Observed: ${readableTime(occurredAt)}`);
  const text = lines.join('\n');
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
        <td style="padding:10px 8px;border-top:1px solid #e8ecea;color:#1e2a24;font-size:13px;">${emailAvatar(holder.holderAvatarUrl, holderLabel)}${escapeHtml(holderLabel)}</td>
        <td style="padding:10px 8px;border-top:1px solid #e8ecea;color:#1e2a24;font-size:13px;white-space:nowrap;">${escapeHtml(holder.quantity)} ${escapeHtml(coin.coinSymbol || coinLabel)}</td>
        <td style="padding:10px 8px;border-top:1px solid #e8ecea;color:#53615a;font-family:monospace;font-size:11px;word-break:break-all;">${escapeHtml(holder.walletAddress)}</td>
      </tr>`;
    }).join('');
    const thresholdNote = coin.qualifies === false
      ? '<span style="color:#9a6814;">Below holder threshold</span>'
      : '<span style="color:#19805a;">Meets holder threshold</span>';
    return `<section style="margin:16px 0 0;padding:16px;border:1px solid #e2e8e4;border-radius:10px;background:#fbfcfb;">
      <p style="margin:0 0 5px;color:#67756d;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;">${escapeHtml(prettyNetwork(coin.network))} · ${thresholdNote}</p>
      <h2 style="margin:0 0 12px;color:#17211d;font-size:17px;">${emailAvatar(coin.coinImageUrl, coinLabel)}${escapeHtml(coinLabel + symbolSuffix)}</h2>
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
    ? `<p style="margin:18px 0 0;color:#7b8780;font-size:11px;">Observed: ${escapeHtml(readableTime(occurredAt))}</p>`
    : '';
  const ruleCard = rule ? `<section style="margin:16px 0;padding:16px;border:1px solid #dce8d1;border-radius:10px;background:#f6f9f1;">
    <h2 style="margin:0 0 10px;color:#25825f;font-size:15px;">Your alert rule</h2>
    ${ruleSummary(rule).map((line) => `<p style="margin:5px 0;color:#33483b;font-size:13px;line-height:1.6;">${escapeHtml(line)}</p>`).join('')}
    <p style="margin:10px 0 4px;color:#53615a;font-size:12px;line-height:1.6;"><b>Selected holders:</b> ${escapeHtml(rule.holders.join(', '))}</p>
    <p style="margin:4px 0;color:#53615a;font-size:12px;line-height:1.6;"><b>Selected coins:</b> ${rule.coinDetails?.length ? rule.coinDetails.map((coin) => `${emailAvatar(coin.imageUrl, coin.name)}${escapeHtml(coin.name)}`).join(', ') : escapeHtml(rule.coins.join(', '))}</p>
  </section>` : '';
  const html = `<div style="margin:0;padding:24px;background:#f2f5f3;color:#17211d;font-family:Arial,Helvetica,sans-serif;">
    <div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8e4;border-radius:14px;">
      <p style="margin:0 0 8px;color:#25825f;font-size:10px;font-weight:700;letter-spacing:.12em;">SIGNAL DESK · WATCHLIST ALERT</p>
      <h1 style="margin:0 0 14px;font-size:23px;line-height:1.3;">${escapeHtml(title)}</h1>
      ${summary}${ruleCard}${coinCards}${observed}
    </div>
  </div>`;
  return { subject: title, text, html };
}

export function renderEmail(payload: unknown): RenderedEmail {
  const overlap = overlapNoticeSchema.safeParse(payload);
  if (overlap.success) {
    const p = overlap.data, coin = p.coinName || p.coinAddress;
    const subject = `${p.alertName}: ${coin} ${p.eventType === 'matched' ? 'matches' : 'no longer matches'}`;
    const text = [subject, `${prettyNetwork(p.network)} · ${p.coinAddress}`,
      `Requires ${p.required} Traders · ${p.acquisition === 'any' ? 'Buy or incoming transfer' : p.acquisition === 'buy' ? 'Buy only' : 'Transfer only'}`,
      `Qualifying Traders: ${p.traders.join(', ') || 'None'}`,
      p.unknownTraders.length ? `Unknown acquisition source (counts for either filter): ${p.unknownTraders.join(', ')}` : '',
      `Observed: ${readableTime(p.occurredAt)}`].filter(Boolean).join('\n');
    return { subject, text, html: `<div style="font-family:Arial,sans-serif;padding:24px">${emailAvatar(p.coinImageUrl, coin)}<h2>${escapeHtml(subject)}</h2><p style="white-space:pre-line">${escapeHtml(text)}</p></div>` };
  }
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
    html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#17211d;padding:24px;">${emailAvatar(input.holderAvatarUrl, holder)}<b>${escapeHtml(holder)}</b><p>${emailAvatar(input.coinImageUrl, coin)}${escapeHtml(coin)}</p><p style="white-space:pre-line;line-height:1.6;">${escapeHtml(text)}</p></div>`;
  } else {
    const comboName = input.comboName || 'Your combo';
    const rendered = renderComboEvent(
      comboName,
      input.eventType,
      input.occurredAt,
      input.details,
      input.rule,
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
  const overlap = overlapNoticeSchema.safeParse(payload);
  if (overlap.success) {
    const message = renderEmail(overlap.data).text;
    let escaped = escapeHtml(message);
    if (escaped.length > 3800) {
      // Escape after truncation so HTML entities are never cut in half.
      let length = Math.min(message.length, 1500);
      while (escapeHtml(message.slice(0, length)).length > 3700) length -= 100;
      escaped = `${escapeHtml(message.slice(0, length))}\n… See Alerts for all Traders.`;
    }
    return escaped;
  }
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
  const parts = [
    `🔔 <b>${escapeHtml(comboName)}</b>\n${escapeHtml(event.toUpperCase())} · SignalDesk`,
  ];
  let currentLength = parts[0]?.length ?? 0;
  let truncated = false;
  const addBlock = (block: string) => {
    if (currentLength + block.length + 2 > 3_800) {
      truncated = true;
      return false;
    }
    parts.push(block);
    currentLength += block.length + 2;
    return true;
  };

  if (details?.matchedCoinCount !== undefined) {
    addBlock(`<b>Result:</b> ${details.matchedCoinCount} qualifying ${details.matchedCoinCount === 1 ? 'coin' : 'coins'}`);
  }
  if (input.occurredAt) {
    addBlock(`<i>Observed ${escapeHtml(readableTime(input.occurredAt))}</i>`);
  }
  if (input.rule) {
    const shortList = (values: string[]) => {
      const text = values.slice(0, 6).map((value) =>
        /^(0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(value) ? compactAddress(value) : value,
      ).join(', ');
      return text + (values.length > 6 ? ` + ${values.length - 6} more` : '');
    };
    addBlock(`<b>YOUR ALERT RULE</b>\n${ruleSummary(input.rule).map(escapeHtml).join('\n')}\n\n<b>Watching:</b> ${escapeHtml(shortList(input.rule.holders))}\n<b>Coins:</b> ${escapeHtml(shortList(input.rule.coins))}`);
  }

  for (const coin of coins) {
    const coinName = coin.coinName || coin.coinSymbol || coin.tokenAddress || 'Selected coin';
    const symbol = coin.coinSymbol && coin.coinSymbol !== coinName
      ? ` <code>${escapeHtml(coin.coinSymbol)}</code>`
      : '';
    const qualificationNote = coin.qualifies === false ? '\n<i>This coin does not currently qualify.</i>' : '';
    if (!addBlock(`<b>${escapeHtml(coinName)}</b>${symbol} · ${escapeHtml(prettyNetwork(coin.network))}${qualificationNote}`)) break;

    for (const [index, holder] of (coin.holders ?? []).entries()) {
      const holderName = holder.holderKind === 'person'
        ? `Trader ${holder.holderName}`
        : holder.holderName;
      const amount = `${readableBalance(holder.quantity)} ${coin.coinSymbol || coinName}`;
      if (!addBlock(`${index + 1}. ${traderWalletLink(holderName, holder.walletAddress, coin.network)}\nBalance: <b>${escapeHtml(amount)}</b>`)) break;
    }
    if (truncated) break;
  }

  if (truncated) parts.push('… Additional holdings omitted to fit Telegram’s message limit.');
  return parts.join('\n\n');
}
