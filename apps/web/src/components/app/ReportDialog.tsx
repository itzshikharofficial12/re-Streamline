'use client';

import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import { Alert } from './ui';

const REASONS: [string, string][] = [
  ['spam', 'Spam or scam'],
  ['harassment', 'Harassment or bullying'],
  ['hate', 'Hate speech'],
  ['sexual', 'Sexual content'],
  ['violence', 'Violence or threats'],
  ['self_harm', 'Self-harm'],
  ['other', 'Something else']
];

export type ReportTarget =
  | { targetType: 'STREAM'; streamId: string; label: string }
  | { targetType: 'MESSAGE'; messageId: string; label: string }
  | { targetType: 'USER'; username: string; label: string };

/** Modal for reporting a stream, chat message or user to the platform admins. */
export function ReportDialog({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState('sending');
    setError(null);
    try {
      const ref =
        target.targetType === 'STREAM'
          ? { targetType: target.targetType, streamId: target.streamId }
          : target.targetType === 'MESSAGE'
            ? { targetType: target.targetType, messageId: target.messageId }
            : { targetType: target.targetType, username: target.username };
      await api.reports.create({ ...ref, reason, details: details.trim() || undefined });
      setState('sent');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send the report');
      setState('idle');
    }
  };

  return (
    <div
      className="sl-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Report ${target.label}`}
      onClick={onClose}
    >
      <div className="sl-card sl-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sl-card-head">
          Report {target.label}
          <button type="button" className="sl-btn sl-btn-sm" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="sl-card-body">
          {state === 'sent' ? (
            <>
              <Alert kind="ok">Thanks. Our moderators will review this report.</Alert>
              <button type="button" className="sl-btn sl-btn-block" onClick={onClose}>
                Close
              </button>
            </>
          ) : (
            <form onSubmit={submit}>
              {error && <Alert kind="error">{error}</Alert>}
              <fieldset style={{ border: 0, padding: 0, margin: '0 0 14px' }}>
                <legend className="sl-label">What&apos;s wrong?</legend>
                {REASONS.map(([value, text]) => (
                  <label key={value} className="sl-radio">
                    <input
                      type="radio"
                      name="reason"
                      value={value}
                      checked={reason === value}
                      onChange={() => setReason(value)}
                    />
                    {text}
                  </label>
                ))}
              </fieldset>
              <div className="sl-field">
                <label className="sl-label" htmlFor="rp-details">
                  Details (optional)
                </label>
                <textarea
                  id="rp-details"
                  className="sl-input"
                  rows={3}
                  maxLength={500}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="sl-btn sl-btn-danger sl-btn-block"
                disabled={state === 'sending'}
              >
                {state === 'sending' ? 'Sending…' : 'Send report'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
