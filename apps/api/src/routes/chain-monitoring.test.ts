import { describe, expect, it } from 'vitest';
import { resolveNetworkMonitoringState } from './chain-monitoring.js';

describe('per-network monitoring status', () => {
  const now = new Date('2026-10-30T12:00:00.000Z');

  it('reports each capability independently when one provider feed is partial', () => {
    const result = resolveNetworkMonitoringState({
      configured: true,
      walletCount: 3,
      coinCount: 2,
      latestRunStatus: 'degraded',
      syncStates: [
        {
          lastSuccessfulSyncAt: new Date('2026-10-30T11:59:00.000Z'),
          holdingsStatus: 'supported',
          tradesStatus: 'partial',
        },
      ],
      now,
    });
    expect(result).toMatchObject({
      status: 'degraded',
      capabilities: { holdings: 'supported', trades: 'partial' },
      lastSuccessfulSyncAt: new Date('2026-10-30T11:59:00.000Z'),
    });
  });

  it('does not call a configured provider live before its first observation', () => {
    const result = resolveNetworkMonitoringState({
      configured: true,
      walletCount: 1,
      coinCount: 1,
      syncStates: [],
      now,
    });
    expect(result.status).toBe('waiting-for-first-sync');
    expect(result.capabilities).toEqual({
      holdings: 'unavailable',
      trades: 'unavailable',
    });
    expect(result.lastSuccessfulSyncAt).toBeNull();
  });

  it('reports unconfigured when the provider has no credentials', () => {
    const result = resolveNetworkMonitoringState({
      configured: false,
      walletCount: 1,
      coinCount: 1,
      syncStates: [],
      now,
    });
    expect(result.status).toBe('unconfigured');
    expect(result.capabilities).toEqual({
      holdings: 'unconfigured',
      trades: 'unconfigured',
    });
  });

  it('marks an old successful observation as delayed', () => {
    const result = resolveNetworkMonitoringState({
      configured: true,
      walletCount: 1,
      coinCount: 1,
      syncStates: [
        {
          lastSuccessfulSyncAt: new Date('2026-10-30T11:30:00.000Z'),
          holdingsStatus: 'supported',
          tradesStatus: 'supported',
        },
      ],
      now,
    });
    expect(result.status).toBe('delayed');
  });
});
