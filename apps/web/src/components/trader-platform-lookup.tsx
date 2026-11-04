'use client';

import React, { useState } from 'react';
import { TraderProfileSearch } from './fomo-profile-search';

export function TraderPlatformLookup({ onSaved }: { onSaved?: () => void }) {
  const [platform, setPlatform] = useState<'fomo' | 'pumpfun'>('fomo');

  return <>
    <div className="provider-tabs network-tabs trader-provider-tabs" role="group" aria-label="Trader platforms">
      <button type="button" className={`provider-tab${platform === 'fomo' ? ' active' : ''}`} aria-pressed={platform === 'fomo'} onClick={() => setPlatform('fomo')}>
        <img src="/fomo-logo.png" alt="" className="provider-tab-logo" />
        <span className="network-option-copy"><b>FOMO</b><small>Trader profiles</small></span>
      </button>
      <button type="button" className={`provider-tab${platform === 'pumpfun' ? ' active' : ''}`} aria-pressed={platform === 'pumpfun'} onClick={() => setPlatform('pumpfun')}>
        <img src="/pumpfun-logo.png" alt="" className="provider-tab-logo" />
        <span className="network-option-copy"><b>Pump.fun</b><small>Trader profiles</small></span>
      </button>
    </div>
    <TraderProfileSearch key={platform} platform={platform} onSaved={onSaved} />
  </>;
}
