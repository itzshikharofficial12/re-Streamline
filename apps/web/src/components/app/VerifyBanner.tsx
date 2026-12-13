'use client';

import { useState } from 'react';
import { api } from '../../lib/api';
import { Icon } from './Icon';

/** Email-verification prompt, shown in Settings → Profile while the address is unconfirmed. */
export function VerifyBanner({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const resend = async () => {
    setState('sending');
    try {
      await api.account.resendVerification();
      setState('sent');
    } catch {
      setState('error');
    }
  };
  return (
    <div className="sl-banner" role="status" style={{ marginBottom: 16 }}>
      <Icon name="bell" size={16} />
      <span style={{ flex: 1 }}>
        Confirm your email address. We sent a link to <b>{email}</b>.
      </span>
      {state === 'sent' ? (
        <span className="sl-muted">Sent — check your inbox</span>
      ) : (
        <button
          type="button"
          className="sl-btn sl-btn-sm"
          onClick={resend}
          disabled={state === 'sending'}
        >
          {state === 'error' ? 'Try again' : state === 'sending' ? 'Sending…' : 'Resend email'}
        </button>
      )}
    </div>
  );
}
