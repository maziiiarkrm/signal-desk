import Link from 'next/link';

export default function VerifyEmailPage() {
  return (
    <main className="panel verify-email-panel" role="status">
      <h1>Verify your notification email</h1>
      <p>Verification now uses an eight-digit code. Open Settings, go to Alert delivery, and enter the code from your email.</p>
      <Link href="/settings">Open Settings</Link>
    </main>
  );
}
