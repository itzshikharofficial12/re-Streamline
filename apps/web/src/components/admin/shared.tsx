'use client';

import { useState, type FormEvent } from 'react';
import {
  PLATFORM_REASON_CATEGORIES,
  PLATFORM_REASON_LABELS,
  type AdminAuditEntryLite,
  type PlatformReasonCategory,
  type ReportPriority
} from '@streamline/types';
import { ApiError } from '@/lib/api';
import { Modal } from '@/components/app/primitives';

export const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

export function ago(iso: string | null | undefined): string {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 60) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

/** Age of an open item, coloured by how long it has waited. */
export function waitTone(iso: string): 'ok' | 'warn' | 'bad' {
  const h = (Date.now() - new Date(iso).getTime()) / 3600_000;
  return h >= 24 ? 'bad' : h >= 4 ? 'warn' : 'ok';
}

export const REPORT_REASON_LABELS: Record<string, string> = {
  spam: 'Spam',
  harassment: 'Harassment',
  hate: 'Hate speech',
  sexual: 'Sexual content',
  violence: 'Violence',
  self_harm: 'Self-harm',
  other: 'Other'
};

export const PRIORITY_LABEL: Record<ReportPriority, string> = {
  URGENT: 'Urgent',
  HIGH: 'High',
  NORMAL: 'Normal',
  LOW: 'Low'
};

export function PriorityBadge({ p }: { p: ReportPriority }) {
  return <span className={`sl-prio sl-prio-${p.toLowerCase()}`}>{PRIORITY_LABEL[p]}</span>;
}

const ROLE: Record<string, string> = { USER: 'user', ADMIN: 'admin', SUPER_ADMIN: 'super admin' };
const reasonText = (d: Record<string, unknown>) => {
  const c = d.category as PlatformReasonCategory | undefined;
  const label = c && c in PLATFORM_REASON_LABELS ? PLATFORM_REASON_LABELS[c] : null;
  return [label, d.reason ? `“${String(d.reason)}”` : null].filter(Boolean).join(' · ');
};

/** Plain-language description of an audit entry. */
export function describeAudit(e: {
  action: string;
  targetLabel?: string | null;
  targetId?: string | null;
  details: Record<string, unknown> | null;
}): { text: string; detail: string | null } {
  const t = e.targetLabel ?? e.targetId ?? '';
  const d = e.details ?? {};
  switch (e.action) {
    case 'user.suspend':
      return {
        text: `suspended ${t}${d.until ? ` until ${new Date(String(d.until)).toLocaleString()}` : ''}`,
        detail: reasonText(d) || null
      };
    case 'user.unsuspend':
      return { text: `unsuspended ${t}`, detail: null };
    case 'user.sessions_revoke':
      return { text: `signed ${t} out everywhere`, detail: `${String(d.revoked ?? 0)} sessions` };
    case 'user.verify_email':
      return { text: `verified ${t}'s email`, detail: null };
    case 'stream.end':
      return {
        text: `force-ended “${t}”${d.creator ? ` by ${String(d.creator)}` : ''}`,
        detail: reasonText(d) || null
      };
    case 'report.resolve':
      return { text: 'resolved a report', detail: d.resolution ? String(d.resolution) : null };
    case 'report.dismiss':
      return { text: 'dismissed a report', detail: d.resolution ? String(d.resolution) : null };
    case 'report.bulk_resolve':
      return { text: `resolved ${t}`, detail: d.resolution ? String(d.resolution) : null };
    case 'report.bulk_dismiss':
      return { text: `dismissed ${t}`, detail: d.resolution ? String(d.resolution) : null };
    case 'report.priority':
      return { text: `set a report to ${String(d.priority).toLowerCase()} priority`, detail: null };
    case 'message.delete':
      return {
        text: `removed a chat message by ${t}`,
        detail: d.excerpt ? `“${String(d.excerpt)}”` : null
      };
    case 'appeal.approve':
      return { text: `approved ${t}'s appeal`, detail: d.resolution ? String(d.resolution) : null };
    case 'appeal.deny':
      return { text: `denied ${t}'s appeal`, detail: d.resolution ? String(d.resolution) : null };
    case 'settings.update':
      return {
        text: 'changed platform settings',
        detail: Array.isArray(d.changed) ? (d.changed as string[]).join(', ') : null
      };
    case 'staff.invite':
      return { text: `invited ${t} as ${ROLE[String(d.role)] ?? String(d.role)}`, detail: null };
    case 'staff.invite.cancel':
      return { text: `cancelled the invite for ${t}`, detail: null };
    case 'staff.role':
      return {
        text:
          String(d.to) === 'USER'
            ? `removed ${t} from staff`
            : `changed ${t} from ${ROLE[String(d.from)]} to ${ROLE[String(d.to)]}`,
        detail: null
      };
    case 'category.create':
      return { text: `created category “${t}”`, detail: null };
    case 'category.update':
      return { text: `renamed category “${String(d.from ?? '')}” to “${t}”`, detail: null };
    case 'category.delete':
      return { text: `deleted category “${t}”`, detail: null };
    default:
      return { text: `${e.action} ${t}`, detail: null };
  }
}

export function auditTone(action: string): 'bad' | 'ok' | 'warn' | 'info' {
  if (/suspend$|stream\.end|message\.delete|appeal\.deny|dismiss/.test(action)) return 'bad';
  if (/unsuspend|appeal\.approve|resolve|verify/.test(action)) return 'ok';
  if (/settings|staff|priority|sessions/.test(action)) return 'warn';
  return 'info';
}

export function ActivityList({
  entries,
  compact
}: {
  entries: AdminAuditEntryLite[];
  compact?: boolean;
}) {
  if (entries.length === 0)
    return (
      <p className="sl-muted" style={{ margin: 0 }}>
        No activity yet.
      </p>
    );
  return (
    <ul className={`sl-log${compact ? ' sl-log-compact' : ''}`}>
      {entries.map((e) => {
        const { text, detail } = describeAudit(e);
        return (
          <li key={e.id} className={`tone-${auditTone(e.action)}`}>
            <span className="sl-log-dot" aria-hidden="true" />
            <div>
              <p>
                <b>{e.actorName}</b> {text}
              </p>
              {detail && <small>{detail}</small>}
            </div>
            <time dateTime={e.createdAt} title={new Date(e.createdAt).toLocaleString()}>
              {ago(e.createdAt)}
            </time>
          </li>
        );
      })}
    </ul>
  );
}

const DURATIONS: [number | null, string][] = [
  [24, '24 hours'],
  [72, '3 days'],
  [168, '7 days'],
  [720, '30 days'],
  [null, 'Until lifted']
];

export interface ActionInput {
  category: PlatformReasonCategory;
  reason?: string;
  durationHours?: number;
  resolveReports?: boolean;
}

/**
 * Suspend an account or end a stream with a stated ground. The user receives the reason by
 * email and notification (statement of reasons), so a category is required.
 */
export function PlatformActionDialog({
  kind,
  subject,
  openReports = 0,
  initialCategory = 'other',
  onSubmit,
  onClose
}: {
  kind: 'suspend' | 'end_stream';
  subject: string;
  openReports?: number;
  initialCategory?: PlatformReasonCategory;
  onSubmit: (input: ActionInput) => Promise<boolean>;
  onClose: () => void;
}) {
  const [category, setCategory] = useState<PlatformReasonCategory>(initialCategory);
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState<string>('168');
  const [resolveReports, setResolveReports] = useState(true);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await onSubmit({
      category,
      reason: reason.trim() || undefined,
      durationHours: kind === 'suspend' && duration !== 'null' ? Number(duration) : undefined,
      resolveReports: kind === 'suspend' && openReports > 0 ? resolveReports : false
    });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={kind === 'suspend' ? `Suspend ${subject}` : `End “${subject}”`}
      description={
        kind === 'suspend'
          ? 'They are signed out everywhere, live streams end, and they cannot sign in until the suspension ends. They get an email with the reason and can request a review.'
          : 'The stream stops for every viewer. The creator gets a notification and email with the reason.'
      }
      width={480}
    >
      <form onSubmit={submit} className="sl-modact">
        <label className="sl-field">
          <span>Reason</span>
          <select
            className="sl-input"
            value={category}
            onChange={(e) => setCategory(e.target.value as PlatformReasonCategory)}
          >
            {PLATFORM_REASON_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {PLATFORM_REASON_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        {kind === 'suspend' && (
          <div className="sl-field">
            <span>Duration</span>
            <div className="sl-seg sl-seg-wrap" role="radiogroup" aria-label="Duration">
              {DURATIONS.map(([h, label]) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={duration === String(h)}
                  className={duration === String(h) ? 'on' : ''}
                  onClick={() => setDuration(String(h))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="sl-field">
          <span>Note to the user (optional)</span>
          <textarea
            className="sl-input"
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Explain what happened. This is sent to them."
          />
        </label>
        {kind === 'suspend' && openReports > 0 && (
          <label className="sl-check">
            <input
              type="checkbox"
              checked={resolveReports}
              onChange={(e) => setResolveReports(e.target.checked)}
            />
            Also resolve {openReports} open report{openReports === 1 ? '' : 's'} against them
          </label>
        )}
        <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="sl-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="sl-btn sl-btn-danger-solid" disabled={busy}>
            {busy ? 'Working…' : kind === 'suspend' ? 'Suspend account' : 'End stream'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Small text prompt (resolution notes etc.). */
export function NoteDialog({
  title,
  description,
  confirmLabel,
  danger,
  placeholder,
  onSubmit,
  onClose
}: {
  title: string;
  description?: string;
  confirmLabel: string;
  danger?: boolean;
  placeholder?: string;
  onSubmit: (note: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={title} description={description}>
      <form
        className="sl-modact"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const ok = await onSubmit(note.trim());
          setBusy(false);
          if (ok) onClose();
        }}
      >
        <textarea
          className="sl-input"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={placeholder ?? 'Note (optional)'}
          aria-label="Note"
        />
        <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="sl-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className={`sl-btn ${danger ? 'sl-btn-danger-solid' : 'sl-btn-primary'}`}
            disabled={busy}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
