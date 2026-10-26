'use client';

import { useEffect, useState } from 'react';

type State = {
  status: 'loading' | 'ready' | 'error';
  providers?: Record<string, string>;
};

export function ProviderStatus({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    fetch('/backend/api/v1/status', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`API returned ${response.status}`);
        return response.json() as Promise<{
          providers?: Record<string, string>;
        }>;
      })
      .then((payload) =>
        setState({ status: 'ready', providers: payload.providers ?? {} }),
      )
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' });
      });
    return () => controller.abort();
  }, []);

  if (state.status === 'loading')
    return (
      <span className="provider-loading" role="status">
        Checking provider connections…
      </span>
    );
  if (state.status === 'error')
    return (
      <span className="provider-error" role="status">
        API status unavailable · retry by refreshing
      </span>
    );
  const connected = Object.values(state.providers ?? {}).filter(
    (value) => value === 'configured',
  ).length;
  if (compact)
    return (
      <span
        className={connected ? 'provider-connected' : 'provider-disconnected'}
        role="status"
      >
        {connected
          ? `${connected} provider connection${connected === 1 ? '' : 's'} configured`
          : 'No providers configured'}
      </span>
    );
  return (
    <>
      {(
        [
          ['FOMO', 'fomo'],
          ['Pump.fun', 'pumpfun'],
          ['X public profiles', 'x'],
        ] as const
      ).map(([name, key]) => {
        const available = state.providers?.[key] === 'configured';
        return (
          <div className="provider-row" key={key}>
            <div>
              <b>{name}</b>
              <small>
                {available ? 'Endpoint configured' : 'No endpoint configured'}
              </small>
            </div>
            <span
              className={available ? 'status-pill available' : 'status-pill'}
            >
              {available ? 'Configured' : 'Not connected'}
            </span>
          </div>
        );
      })}
    </>
  );
}
