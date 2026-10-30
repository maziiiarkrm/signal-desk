// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { redirect } from 'next/navigation';
import WalletsPage from './wallets/page.js';
import TradesPage from './trades/page.js';
import PositionsPage from './positions/page.js';
import FeedPage from './feed/page.js';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

describe('legacy page redirects', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends the retired wallet list to wallet lookup mode', () => {
    WalletsPage();
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/discover?mode=wallet');
  });

  it('sends retired trade and positions pages to Lookup', () => {
    TradesPage();
    PositionsPage();
    expect(vi.mocked(redirect).mock.calls).toEqual([['/discover'], ['/discover']]);
  });

  it('sends the old feed route to Alerts', () => {
    FeedPage();
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/alerts');
  });
});
