'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, ApiError } from '../../../lib/api';
import { Alert } from '../../../components/app/ui';
import { AuthCard } from '../../../components/app/AuthCard';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setSent((await api.account.forgotPassword(email.trim())).message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="Forgot your password?"
      subtitle="Enter your email and we'll send you a link to choose a new one."
    >
      {sent ? (
        <Alert kind="ok">{sent} Check your inbox (and spam folder).</Alert>
      ) : (
        <form onSubmit={submit}>
          {error && <Alert kind="error">{error}</Alert>}
          <div className="sl-field">
            <label className="sl-label" htmlFor="fp-email">
              Email
            </label>
            <input
              id="fp-email"
              className="sl-input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className="sl-btn sl-btn-primary sl-btn-block"
            disabled={busy || !email.trim()}
          >
            {busy ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
      <p className="sl-muted" style={{ marginTop: 18, textAlign: 'center' }}>
        <Link href="/login" style={{ color: 'var(--primary)', fontWeight: 600 }}>
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  );
}
