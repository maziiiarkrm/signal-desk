'use client';

import dynamic from 'next/dynamic';
import type { CSSProperties } from 'react';

const WatchlistGraph = dynamic(
  () => import('./watchlist-graph'),
  {
    ssr: false,
    loading: () => (
      <div className="graph-loading">
        <div className="graph-loading-bars">
          {[...Array(5)].map((_, i) => (
            <span key={i} style={{ animationDelay: `${i * 0.15}s` } as CSSProperties} />
          ))}
        </div>
        <p>Building your watchlist map…</p>
      </div>
    ),
  },
);

export default function WatchlistGraphClient() {
  return <WatchlistGraph />;
}
