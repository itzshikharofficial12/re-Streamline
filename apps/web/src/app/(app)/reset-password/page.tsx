'use client';

import { Suspense, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api, ApiError } from '../../../lib/api';
import { Alert } from '../../../components/app/ui';
import { AuthCard } from '../../../components/app/AuthCard';

function ResetForm() {
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('The passwords do not match.');
    setBusy(true);
    try {
      await api.account.resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  if (!token) return <Alert kind="error">This reset link is incomplete. Request a new one.</Alert>;
  if (done) {
    return (
      <>
        <Alert kind="ok">Your password was changed. You were signed out on all devices.</Alert>
        <Link href="/login" className="sl-btn sl-btn-primary sl-btn-block">
          Sign in
        </Link>
      </>
    );
  }
  return (
    <form onSubmit={submit}>
      {error && <Alert kind="error">{error}</Alert>}
      <div className="sl-field">
        <label className="sl-label" htmlFor="rp-new">
          New password
        </label>
        <input
          id="rp-new"
          className="sl-input"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <div className="sl-field">
        <label className="sl-label" htmlFor="rp-confirm">
          Confirm new password
        </label>
        <input
          id="rp-confirm"
          className="sl-input"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </div>
      <button type="submit" className="sl-btn sl-btn-primary sl-btn-block" disabled={busy}>
        {busy ? 'Saving…' : 'Set new password'}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a new password" subtitle="At least 8 characters.">
      <Suspense fallback={<p className="sl-muted">Loading…</p>}>
        <ResetForm />
      </Suspense>
    </AuthCard>
  );
}
