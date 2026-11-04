'use client';

import React, { useState } from 'react';

export function TraderAvatar({ name, avatarUrl, size = 28 }: { name: string; avatarUrl?: string | null; size?: number }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const valid = avatarUrl && /^https?:\/\//i.test(avatarUrl) && failedUrl !== avatarUrl;
  return (
    <span className="trader-avatar" style={{ width: size, height: size }} aria-hidden="true">
      {valid ? <img src={avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedUrl(avatarUrl)} /> : name.trim().slice(0, 1).toUpperCase() || '?'}
    </span>
  );
}
