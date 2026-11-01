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
  eventType: z.enum(['qualified', 'reactivated', 'activity', 'deactivated']).optional(),
  details: z.unknown().optional(),
});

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
    case 'deactivated':
      return 'deactivated';
    default:
      return 'updated';
  }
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
    subject = `${comboName} ${eventLabel(input.eventType)}`;
    const data = input.details as
      | { matchedCoinCount?: number; matchCounts?: unknown[] }
      | undefined;
    const matchedCoinCount =
      typeof data?.matchedCoinCount === 'number'
        ? `${data.matchedCoinCount} qualifying coin(s)`
        : '';
    text = [
      `${comboName} ${eventLabel(input.eventType)}.`,
      matchedCoinCount,
      input.occurredAt ? `Observed: ${new Date(input.occurredAt).toISOString()}` : '',
    ]
      .filter(Boolean)
      .join('\n');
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
  const email = renderEmail(payload);
  return `${email.subject}\n\n${email.text}`.slice(0, 4000);
}
