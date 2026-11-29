'use client';

import React, { useEffect, useState } from 'react';
import { ComboWatchlists } from './combo-watchlists';
import { TraderOverlapAlerts } from './trader-overlap-alerts';

type AlertFilters = { coinId?: string; traderId?: string };

export function AlertsInbox({ initialFilters }: { initialFilters?: AlertFilters }) {
  const [view, setView] = useState<'coins' | 'traders'>('coins');
  const [filters, setFilters] = useState(initialFilters ?? {});
  useEffect(() => { setFilters(initialFilters ?? {}); }, [initialFilters?.coinId, initialFilters?.traderId]);

  return (
    <div className="alerts-page">
      <div className="provider-tabs lookup-mode-tabs alerts-view-tabs" role="group" aria-label="Alerts view">
        <button
          type="button"
          className={`provider-tab${view === 'coins' ? ' active' : ''}`}
          aria-pressed={view === 'coins'}
          onClick={() => setView('coins')}
        >
          Coin alerts
        </button>
        <button
          type="button"
          className={`provider-tab${view === 'traders' ? ' active' : ''}`}
          aria-pressed={view === 'traders'}
          onClick={() => setView('traders')}
        >
          Trader alerts
        </button>
      </div>
      {view === 'coins'
        ? <ComboWatchlists initialFilters={filters} onFiltersChange={setFilters} />
        : <TraderOverlapAlerts
            initialFilters={{ traderId: filters.traderId }}
            onFiltersChange={({ traderId }) => setFilters(current => ({ ...current, traderId }))}
          />}
    </div>
  );
}
