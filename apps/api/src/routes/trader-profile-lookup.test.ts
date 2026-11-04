import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiApp } from '../app.js';
import { PumpFunProvider } from '../providers/pumpfun.js';
import { FomoProvider } from '../providers/fomo.js';
import * as PumpFomo from '../providers/pumpfomo-client.js';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('PumpFomo Trader lookup routes', () => {
  const headers = { authorization: 'Bearer lookup-test-access' };
  it('requires the PumpFomo key, not a legacy FOMO, official Pump.fun or PumpDev key', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', 'lookup-test-access');
    vi.stubEnv('PUMPFOMO_API_KEY', '');
    vi.stubEnv('PUMP_API_KEY', 'legacy-official-key');
    vi.stubEnv('FOMO_API_KEY', 'legacy-fomo-key');
    vi.stubEnv('PUMPDEV_API_KEY', 'ws-key');
    const search = vi.spyOn(PumpFunProvider, 'searchProfile');
    const fomoSearch = vi.spyOn(FomoProvider, 'searchProfile');
    const app = await createApiApp();
    try {
      for (const url of ['/api/v1/pumpfun/profiles?q=alice', '/api/v1/pumpfun/profiles/11111111111111111111111111111111', '/api/v1/fomo/profiles?q=alice', '/api/v1/fomo/profiles/alice']) {
        const response = await app.inject({ method: 'GET', url, headers });
        expect(response.statusCode).toBe(503);
        expect(response.json().error.message).toContain('PUMPFOMO_API_KEY');
      }
      expect(search).not.toHaveBeenCalled();
      expect(fomoSearch).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });

  it('returns normalized profiles and resolves details without fetching holdings or history', async () => {
    vi.stubEnv('API_ACCESS_TOKEN', 'lookup-test-access');
    vi.stubEnv('PUMPFOMO_API_KEY', 'shared-test-key');
    const profile = { platform: 'pumpfun' as const, providerHandle: 'alice', externalId: 'user-a', avatarUrl: 'https://example.test/avatar.png', wallets: { solana: '11111111111111111111111111111111' } };
    const search = vi.spyOn(PumpFomo, 'searchPumpFomoProfiles').mockResolvedValue([profile]);
    const getProfile = vi.spyOn(PumpFomo, 'getPumpFomoProfile').mockResolvedValue(profile);
    const positions = vi.spyOn(PumpFunProvider, 'getPositions');
    const history = vi.spyOn(PumpFunProvider, 'getHistoricalTrades');
    const app = await createApiApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/api/v1/pumpfun/profiles?q=alice', headers });
      expect(response.statusCode).toBe(200);
      expect(response.json().data).toEqual([profile]);
      expect(response.json().source).toBe('pumpfomo.com');
      expect(search).toHaveBeenCalledWith('pumpfun', 'alice');
      const detail = await app.inject({ method: 'GET', url: '/api/v1/pumpfun/profiles/user-a', headers });
      expect(detail.json().data).toEqual(profile);
      expect(getProfile).toHaveBeenCalledWith('pumpfun', 'user-a');
      const fomo = { ...profile, platform: 'fomo' as const };
      search.mockResolvedValue([fomo]);
      getProfile.mockResolvedValue(fomo);
      const fomoSearch = await app.inject({ method: 'GET', url: '/api/v1/fomo/profiles?q=alice', headers });
      expect(fomoSearch.json()).toMatchObject({ data: [fomo], source: 'pumpfomo.com' });
      expect(search).toHaveBeenCalledWith('fomo', 'alice');
      const fomoDetail = await app.inject({ method: 'GET', url: '/api/v1/fomo/profiles/alice', headers });
      expect(fomoDetail.json().data).toEqual(fomo);
      expect(getProfile).toHaveBeenCalledWith('fomo', 'alice');
      expect(positions).not.toHaveBeenCalled();
      expect(history).not.toHaveBeenCalled();
      getProfile.mockResolvedValue(null);
      expect((await app.inject({ method: 'GET', url: '/api/v1/pumpfun/profiles/missing', headers })).statusCode).toBe(404);
    } finally { await app.close(); }
  });
});
