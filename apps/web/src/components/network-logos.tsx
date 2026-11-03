import React, { useId } from 'react';

export function RobinhoodChainLogo({ size = 20 }: { size?: number }) {
  return (
    <img
      className="robinhood-chain-logo"
      src="/robinhood-chain-avatar.jpg"
      alt=""
      width={size}
      height={size}
    />
  );
}

export function SolLogo({ size = 20 }: { size?: number }) {
  const gradientId = useId().replaceAll(':', '');
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${gradientId}-sol-top`} x1="8" y1="58" x2="248" y2="58" gradientUnits="userSpaceOnUse">
          <stop stopColor="#6295ED" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
        <linearGradient id={`${gradientId}-sol-middle`} x1="8" y1="112" x2="248" y2="112" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9945FF" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
        <linearGradient id={`${gradientId}-sol-bottom`} x1="8" y1="200" x2="248" y2="200" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9945FF" />
          <stop offset="1" stopColor="#6295ED" />
        </linearGradient>
      </defs>
      <path d="M48 60h174c5 0 7.5 5.9 4 9.4L201 94H27c-5 0-7.5-5.9-4-9.4L48 60Z" fill={`url(#${gradientId}-sol-top)`} />
      <path d="M27 112h174l25 24.6c3.5 3.5 1 9.4-4 9.4H48l-25-24.6c-3.5-3.5-1-9.4 4-9.4Z" fill={`url(#${gradientId}-sol-middle)`} />
      <path d="M48 164h174c5 0 7.5 5.9 4 9.4L201 198H27c-5 0-7.5-5.9-4-9.4L48 164Z" fill={`url(#${gradientId}-sol-bottom)`} />
    </svg>
  );
}
