'use client';

import { useState } from 'react';
import Link from 'next/link';
import { PLATFORM_REASON_LABELS, type SuspensionInfo } from '@streamline/types';
import { api, ApiError } from '@/lib/api';

/**
 * Shown on the sign-in page when the account is suspended: the reason (statement of reasons),
 * how long it lasts, and a one-time request for review.
 */
export function SuspendedNotice({
  info: initial,
  email,
  password,
  onBack
}: {
  info: SuspensionInfo;
  email: string;
  password: string;
  onBack: () => void;
}) {
  const [info, setInfo] = useState(initial);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const appeal = info.appeal;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setInfo(await api.auth.appealSuspension(email, password, message.trim()));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send your request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-suspended" role="alert">
      <h2 className="auth-form-title">Your account is suspended</h2>
      <dl className="auth-suspended-facts">
        <div>
          <dt>Reason</dt>
          <dd>
            {info.category
              ? PLATFORM_REASON_LABELS[info.category]
              : 'Breaking the Terms of Service'}
          </dd>
        </div>
        {info.reason && (
          <div>
            <dt>Note from the StreamLine team</dt>
            <dd>“{info.reason}”</dd>
          </div>
        )}
        <div>
          <dt>Ends</dt>
          <dd>
            {info.until ? new Date(info.until).toLocaleString() : 'When the suspension is lifted'}
          </dd>
        </div>
      </dl>
      <p className="auth-suspended-help">
        While suspended you can&apos;t sign in, stream or chat. Read our{' '}
        <Link href="/docs/guidelines" target="_blank">
          Community Guidelines
        </Link>{' '}
        and{' '}
        <Link href="/docs/terms" target="_blank">
          Terms
        </Link>
        .
      </p>

      {appeal?.status === 'PENDING' ? (
        <div className="auth-suspended-status">
          <b>Review requested</b>
          <span>
            You asked for a review on {new Date(appeal.createdAt).toLocaleDateString()}. We&apos;ll
            email you the decision.
          </span>
        </div>
      ) : appeal?.status === 'DENIED' ? (
        <div className="auth-suspended-status">
          <b>Review completed: the suspension stays</b>
          {appeal.resolution && <span>“{appeal.resolution}”</span>}
          <span>
            If you still disagree, contact us using the details on the{' '}
            <Link href="/docs/legal" target="_blank">
              legal page
            </Link>
            .
          </span>
        </div>
      ) : (
        <form onSubmit={submit} className="auth-suspended-form">
          <label htmlFor="appeal">
            Think this is a mistake? Ask for a review (once per suspension).
          </label>
          <textarea
            id="appeal"
            rows={5}
            maxLength={2000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Explain what happened and why the suspension should be lifted."
          />
          {error && <p className="auth-suspended-error">{error}</p>}
          <button
            type="submit"
            className="auth-submit-btn"
            disabled={busy || message.trim().length < 20}
          >
            {busy ? 'Sending…' : 'Request a review'}
          </button>
          <small>
            {message.trim().length < 20
              ? `At least 20 characters (${message.trim().length}/20)`
              : ' '}
          </small>
        </form>
      )}
      <button type="button" className="auth-suspended-back" onClick={onBack}>
        ← Use a different account
      </button>
    </div>
  );
}
