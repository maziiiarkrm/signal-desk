'use client';

import React, { useState } from 'react';
import { Coins } from 'lucide-react';
import { normalizeImageUrl } from '@cti/shared/image-urls';

export function CoinIcon({ name, imageUrl, size = 24 }: { name: string; imageUrl?: string | null; size?: number }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = normalizeImageUrl(imageUrl);
  return <span className="coin-icon" style={{ width: size, height: size }} title={`${name} logo`} aria-hidden="true">
    {url && failedUrl !== url
      ? <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedUrl(url)} />
      : <Coins size={Math.max(12, Math.round(size * .62))} />}
  </span>;
}

export function CoinLabel({ name, imageUrl, size = 22 }: { name: string; imageUrl?: string | null; size?: number }) {
  return <span className="coin-with-icon"><CoinIcon name={name} imageUrl={imageUrl} size={size} /><span>{name}</span></span>;
}
