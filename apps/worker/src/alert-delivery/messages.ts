import { z } from 'zod';

const payloadSchema = z.object({
  template: z.enum(['email_verification', 'holder_activity', 'combo_event']),
  verificationUrl: z.string().url().optional(),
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

  if (input.template === 'email_verification') {
    if (!input.verificationUrl) throw new Error('EMAIL_TEMPLATE_DATA_MISSING');
    subject = 'Verify your Signal Desk email';
    text = `Verify this account email by opening the link below. It expires in one hour.\n\n${input.verificationUrl}`;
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
    html: `<div style="font-family: sans-serif; white-space: pre-line"><p>${escapeHtml(text)}</p></div>`,
  };
}

export function renderTelegramMessage(payload: unknown) {
  const email = renderEmail(payload);
  return `${email.subject}\n\n${email.text}`.slice(0, 4000);
}
