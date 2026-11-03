'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ArrowLeft, ArrowUpRight, ShieldCheck } from 'lucide-react';
import { LandingPage } from './landing-page';

type AuthStatus = 'checking' | 'signed-in' | 'signed-out' | 'error';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function authResultMessage(result: string | null) {
  switch (result) {
    case 'cancelled':
      return 'X sign-in was cancelled. You can try again whenever you’re ready.';
    case 'unconfigured':
      return 'X sign-in is not configured on the server yet.';
    case 'invalid_state':
      return 'The sign-in session expired or did not match this browser. Please try again.';
    case 'failed':
      return 'X sign-in could not be completed. Please try again.';
    case 'token_exchange_failed':
      return 'X could not complete sign-in. Please try again or contact the workspace administrator.';
    case 'profile_lookup_failed':
      return 'X authorized SignalDesk, but we could not load your profile. Please try again.';
    case 'account_create_failed':
      return 'We could not create your SignalDesk account. Please try again shortly.';
    case 'success':
      return 'Sign-in completed, but your session could not be loaded. Please try again.';
    default:
      return '';
  }
}

function AuthHomeNavigation({ showBrand = true }: { showBrand?: boolean }) {
  return (
    <header className="auth-topbar">
      {showBrand && (
        <a className="auth-topbar-brand" href="/" aria-label="SignalDesk home">
          <span className="auth-brand-mark"><Activity size={19} /></span>
          <b>SignalDesk</b>
        </a>
      )}
      <a className="auth-home-link" href="/">
        <ArrowLeft size={15} /> Back to home
      </a>
    </header>
  );
}

export function DashboardAuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const startSignInRef = useRef<() => void>(() => {});
  const didAutoStart = useRef(false);

  const checkSession = useCallback(async () => {
    setStatus('checking');
    try {
      const response = await fetch('/backend/api/v1/auth/me', { cache: 'no-store' });
      if (response.status === 401) {
        setStatus('signed-out');
        return false;
      }
      if (!response.ok) throw new Error('Sign-in service is temporarily unavailable.');
      setStatus('signed-in');
      setMessage('');
      return true;
    } catch (error) {
      setStatus('error');
      setMessage(error instanceof Error ? error.message : 'Could not check your sign-in status.');
      return false;
    }
  }, []);

  const beginSignIn = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/backend/api/v1/auth/x/start');
      const payload: unknown = await response.json();
      const data = isRecord(payload) && isRecord(payload.data) ? payload.data : null;
      const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
      const authorizationUrl = data && typeof data.authorizationUrl === 'string'
        ? data.authorizationUrl
        : null;
      const callbackOrigin = data && typeof data.callbackOrigin === 'string'
        ? data.callbackOrigin
        : null;
      if (!response.ok || !authorizationUrl || !callbackOrigin)
        throw new Error(error && typeof error.message === 'string'
          ? error.message
          : 'Could not start X sign-in. Please try again.');
      if (window.location.origin !== callbackOrigin) {
        const callbackLogin = new URL('/', callbackOrigin);
        callbackLogin.searchParams.set('x_auth', 'host_redirect');
        window.location.assign(callbackLogin.toString());
        return;
      }
      window.location.assign(authorizationUrl);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not start X sign-in.');
      setBusy(false);
    }
  }, []);
  startSignInRef.current = () => void beginSignIn();

  useEffect(() => {
    let active = true;
    const authResult = new URLSearchParams(window.location.search).get('x_auth');
    void checkSession().then((signedIn) => {
      if (!active || signedIn) return;
      if (authResult === 'host_redirect') {
        if (!didAutoStart.current) {
          didAutoStart.current = true;
          startSignInRef.current();
        }
        return;
      }
      const resultMessage = authResultMessage(authResult);
      if (resultMessage) setMessage(resultMessage);
    });
    const handleSignedOut = () => {
      setStatus('signed-out');
      setMessage('You have been signed out. Sign in again to open your workspace.');
    };
    window.addEventListener('signaldesk:signed-out', handleSignedOut);
    return () => {
      active = false;
      window.removeEventListener('signaldesk:signed-out', handleSignedOut);
    };
  }, [checkSession]);

  if (status === 'signed-in') return <>{children}</>;

  if (status === 'checking') {
      return (
        <main className="auth-screen auth-checking" aria-live="polite">
        <AuthHomeNavigation showBrand={false} />
        <div className="auth-brand-mark"><Activity size={21} /></div>
        <b>SignalDesk</b>
        <span>Checking your secure session…</span>
      </main>
    );
  }

  if (status === 'signed-out' && typeof window !== 'undefined' && window.location.pathname === '/')
    return <LandingPage />;

  return (
    <main className="auth-screen">
      <div className="auth-orbit auth-orbit-one" aria-hidden="true" />
      <div className="auth-orbit auth-orbit-two" aria-hidden="true" />
      <AuthHomeNavigation />
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-intro">
          <span className="auth-eyebrow">PRIVATE ON-CHAIN RESEARCH</span>
          <h1 id="auth-title">Your signals.<br />Your workspace.</h1>
          <p>Sign in to manage your Traders, wallets, saved alerts, and private research.</p>
          <div className="auth-promise">
            <ShieldCheck size={17} />
            <span>Your watchlist and alerts are private to your account.</span>
          </div>
        </div>

        <section className="auth-card" aria-label="Sign in">
          <span className="auth-card-kicker">WELCOME BACK</span>
          <h2>Sign in to continue</h2>
          <p>Use your X account to securely access SignalDesk.</p>
          <button
            type="button"
            className="auth-x-button"
            onClick={() => void beginSignIn()}
            disabled={busy}
          >
            {busy ? 'Connecting to X…' : 'Continue with X'}
            {!busy && <ArrowUpRight size={16} />}
          </button>
          {message && (
            <p className={`auth-message${status === 'error' ? ' is-error' : ''}`} role="alert">
              {message}
            </p>
          )}
          {status === 'error' && (
            <button className="auth-retry-button" type="button" onClick={() => void checkSession()}>
              Retry connection
            </button>
          )}
          <div className="auth-card-foot"><ShieldCheck size={13} /> Secure authentication · No X password stored</div>
        </section>
      </section>
      <footer className="auth-footer">SIGNALDESK <span>·</span> PRIVATE RESEARCH WORKSPACE</footer>
    </main>
  );
}
