import React from 'react';
import { expect, it, vi } from 'vitest';
import AlertsPage from './page';

vi.mock('@/components/research-workspace', () => ({ ResearchWorkspace: () => null }));

it('passes coin and Trader query filters into the Alerts workspace', async () => {
  const coinId = '00000000-0000-4000-8000-000000000001';
  const traderId = '00000000-0000-4000-8000-000000000002';
  const page = await AlertsPage({ searchParams: Promise.resolve({ coinId, traderId }) });
  expect(React.isValidElement(page)).toBe(true);
  expect(page.props.initialAlertFilters).toEqual({ coinId, traderId });
});

it('ignores malformed or repeated filter identifiers', async () => {
  const page = await AlertsPage({ searchParams: Promise.resolve({ coinId: 'not-a-uuid', traderId: ['one', 'two'] }) });
  expect(page.props.initialAlertFilters).toEqual({ coinId: undefined, traderId: undefined });
});
