'use client';

import { useState, type FormEvent } from 'react';
import {
  MOD_REASON_CATEGORIES,
  MOD_REASON_LABELS,
  type ModReasonCategory
} from '@streamline/types';
import { Modal } from './primitives';

export type ModActionKind = 'warn' | 'timeout' | 'ban';

export const TIMEOUTS: [number, string][] = [
  [60, '1 minute'],
  [300, '5 minutes'],
  [600, '10 minutes'],
  [1800, '30 minutes'],
  [3600, '1 hour'],
  [86400, '1 day'],
  [604800, '1 week'],
  [1209600, '2 weeks']
];

export interface ModActionInput {
  kind: ModActionKind;
  seconds?: number;
  category: ModReasonCategory;
  reason?: string;
}

const COPY: Record<ModActionKind, { title: string; button: string; help: string }> = {
  warn: {
    title: 'Warn',
    button: 'Send warning',
    help: 'They can’t chat until they acknowledge the warning. Nothing else changes.'
  },
  timeout: {
    title: 'Time out',
    button: 'Time out',
    help: 'Their messages are removed and they can’t chat until the timeout ends.'
  },
  ban: {
    title: 'Ban',
    button: 'Ban from chat',
    help: 'Their messages are removed and they can’t chat in this channel until unbanned. They can request an unban.'
  }
};

/**
 * Warn / time out / ban with a stated ground. The user receives the reason in a notification
 * (a "statement of reasons"), so a category is always required.
 */
export function ModActionDialog({
  username,
  initial = 'timeout',
  onSubmit,
  onClose
}: {
  username: string;
  initial?: ModActionKind;
  onSubmit: (input: ModActionInput) => Promise<boolean>;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<ModActionKind>(initial);
  const [seconds, setSeconds] = useState(600);
  const [category, setCategory] = useState<ModReasonCategory>('spam');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const copy = COPY[kind];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await onSubmit({
      kind,
      seconds: kind === 'timeout' ? seconds : undefined,
      category,
      reason: reason.trim() || undefined
    });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`Moderate @${username}`} width={460}>
      <form onSubmit={submit} className="sl-modact">
        <div className="sl-seg" role="radiogroup" aria-label="Action">
          {(['warn', 'timeout', 'ban'] as ModActionKind[]).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              className={kind === k ? 'on' : ''}
              onClick={() => setKind(k)}
            >
              {COPY[k].title}
            </button>
          ))}
        </div>
        <p className="sl-modact-help">{copy.help}</p>
        {kind === 'timeout' && (
          <label className="sl-field">
            <span>Duration</span>
            <select
              className="sl-input"
              value={seconds}
              onChange={(e) => setSeconds(Number(e.target.value))}
            >
              {TIMEOUTS.map(([s, label]) => (
                <option key={s} value={s}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="sl-field">
          <span>Reason</span>
          <select
            className="sl-input"
            value={category}
            onChange={(e) => setCategory(e.target.value as ModReasonCategory)}
          >
            {MOD_REASON_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {MOD_REASON_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="sl-field">
          <span>Note to the user (optional)</span>
          <input
            className="sl-input"
            value={reason}
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Please keep links out of chat"
          />
        </label>
        <p className="sl-modact-foot">
          @{username} will be told the reason{kind === 'timeout' ? ' and duration' : ''}.
        </p>
        <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="sl-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className={`sl-btn ${kind === 'warn' ? 'sl-btn-primary' : 'sl-btn-danger-solid'}`}
            disabled={busy}
          >
            {busy ? 'Working…' : copy.button}
          </button>
        </div>
      </form>
    </Modal>
  );
}
