import React from 'react';
import { TriangleAlert } from 'lucide-react';

export function ErrorBanner({ title, message }: { title: string; message: string }) {
  return <div className="inline-error-banner" role="alert">
    <TriangleAlert size={20} aria-hidden="true" />
    <div><b>{title}</b><p>{message}</p></div>
  </div>;
}
