'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Alert } from '@/components/app/ui';
import { AuthCard } from '@/components/app/AuthCard';

function Verify() {
  const params = useSearchParams();
  const change = params.get('change') ?? '';
  const token = change || params.get('token') || '';
  const { user, setUser } = useSession();
  const [state, setState] = useState<'working' | 'ok' | 'error'>('working');
  const [message, setMessage] = useState('');
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    if (!token) {
      setState('error');
      setMessage('This verification link is incomplete.');
      return;
    }
    (change ? api.account.confirmEmailChange(token) : api.account.verifyEmail(token))
      .then(async () => {
        setState('ok');
        // An email change updates the address: reload the signed-in user.
        if (change) setUser(await api.auth.getMe().catch(() => null));
      })
      .catch((err) => {
        setState('error');
        setMessage(err instanceof ApiError ? err.message : 'Verification failed');
      });
  }, [token]);

  useEffect(() => {
    if (state === 'ok' && user && !user.emailVerified) setUser({ ...user, emailVerified: true });
  }, [state, user, setUser]);

  if (state === 'working') return <p className="sl-muted">Confirming your email…</p>;
  if (state === 'error')
    return <Alert kind="error">{message} You can request a new link from Settings.</Alert>;
  return (
    <>
      <Alert kind="ok">
        {change
          ? 'Your new email address is confirmed and saved.'
          : 'Your email is confirmed. Thanks!'}
      </Alert>
      <Link href="/discover" className="sl-btn sl-btn-primary sl-btn-block">
        Continue
      </Link>
    </>
  );
}

export default function VerifyEmailPage() {
  return (
    <AuthCard title="Confirm your email">
      <Suspense fallback={<p className="sl-muted">Loading…</p>}>
        <Verify />
      </Suspense>
    </AuthCard>
  );
}
