'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';

export default function VerifyEmailPage() {
  const [message, setMessage] = useState('Verifying your email…');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    const token = window.location.hash.slice(1);
    window.history.replaceState(null, '', window.location.pathname);
    if (!token) {
      setMessage('This verification link is missing its token. Request a new link from Settings.');
      return;
    }
    void fetch('/backend/api/v1/auth/email/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        if (!response.ok)
          throw new Error(payload?.error?.message ?? 'Email verification failed.');
        setSuccess(true);
        setMessage('Your account email is verified. Email alerts can now be delivered.');
      })
      .catch((error: unknown) => {
        setMessage(error instanceof Error ? error.message : 'Email verification failed.');
      });
  }, []);

  return (
    <main className="panel verify-email-panel" role={success ? 'status' : 'alert'}>
      <h1>{success ? 'Email verified' : 'Verify email'}</h1>
      <p>{message}</p>
      <Link href="/settings">Return to Settings</Link>
    </main>
  );
}
