import { describe, expect, it } from 'vitest';
import { chainObservationIngestSchema } from './chain-monitoring.js';

describe('chain observation contract', () => {
  const observation = {
    provider: 'helius',
    network: 'solana',
    walletAddress: 'So11111111111111111111111111111111111111112',
    observedAt: '2026-10-30T12:00:00.000Z',
    cursor: 'signature-cursor',
    capabilities: { holdings: 'supported', trades: 'partial' },
    holdings: [
      {
        tokenAddress: 'So11111111111111111111111111111111111111112',
        tokenSymbol: 'WSOL',
        quantity: '1.25',
      },
    ],
    trades: [
      {
        externalId: 'helius:signature:mint:buy',
        providerTradeId: 'signature:mint:buy',
        transactionId: 'signature',
        tokenAddress: 'So11111111111111111111111111111111111111112',
        side: 'buy',
        amount: '1.25',
        tradedAt: '2026-10-30T11:59:00.000Z',
      },
    ],
  };

  it('accepts normalized observations and capability-specific partial status', () => {
    expect(chainObservationIngestSchema.parse(observation)).toMatchObject({
      provider: 'helius',
      network: 'solana',
      capabilities: { holdings: 'supported', trades: 'partial' },
      holdings: [{ quantity: '1.25' }],
      trades: [{ side: 'buy', amount: '1.25' }],
    });
  });

  it('rejects unknown network/provider names and malformed decimal amounts', () => {
    expect(() =>
      chainObservationIngestSchema.parse({
        ...observation,
        network: 'ethereum',
      }),
    ).toThrow();
    expect(() =>
      chainObservationIngestSchema.parse({
        ...observation,
        trades: [{ ...observation.trades[0], amount: 'not-a-number' }],
      }),
    ).toThrow();
  });
});
