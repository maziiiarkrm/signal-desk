import { describe, expect, it } from 'vitest';
import { getFomoTrader } from './fomo.js';
import { PumpFunDataProvider } from './bitquery.js';

const enabled =
  process.env.RUN_PROVIDER_INTEGRATION === 'true' &&
  Boolean(process.env.FOMO_API_KEY) &&
  Boolean(process.env.PROVIDER_INTEGRATION_HANDLE);

describe.runIf(enabled)('opt-in live provider integration', () => {
  it('looks up the configured FOMO trader handle', async () => {
    const profile = await getFomoTrader(
      process.env.PROVIDER_INTEGRATION_HANDLE!,
    );
    expect(profile.handle.toLowerCase()).toBe(
      process.env.PROVIDER_INTEGRATION_HANDLE!.replace(/^@/, '').toLowerCase(),
    );
  });
});

const bitqueryEnabled =
  process.env.RUN_PROVIDER_INTEGRATION === 'true' &&
  Boolean(process.env.BITQUERY_API_TOKEN) &&
  Boolean(process.env.PROVIDER_INTEGRATION_WALLET);

describe.runIf(bitqueryEnabled)('opt-in Bitquery integration', () => {
  it('reads the latest Pump.fun wallet trades', async () => {
    const page = await PumpFunDataProvider.getHistoricalTrades({
      wallet: process.env.PROVIDER_INTEGRATION_WALLET,
      limit: 1,
    });
    expect(page.trades.length).toBeLessThanOrEqual(1);
    expect(page.nextCursor).toBeNull();
  });
});
