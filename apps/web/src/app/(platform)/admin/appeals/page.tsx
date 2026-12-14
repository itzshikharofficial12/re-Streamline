'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { PLATFORM_REASON_LABELS, type AccountAppealDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { ago, errText, waitTone } from '@/components/admin/shared';

function AppealCard({ a, onDone }: { a: AccountAppealDTO; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const resolve = async (approve: boolean) => {
    setBusy(true);
    try {
      await api.admin.resolveAppeal(a.id, approve, note.trim() || undefined);
      toast.success(
        approve ? `${a.user.username} restored and emailed.` : 'Appeal denied. They were emailed.'
      );
      onDone();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="sl-appeal sl-adm-appeal">
      <div className="sl-appeal-head">
        <Avatar name={a.user.username} size={38} />
        <div>
          <Link href={`/admin/users/${a.user.id}`} className="sl-linkish">
            {a.user.username}
          </Link>
          <small
            className={`sl-rq-wait wait-${a.status === 'PENDING' ? waitTone(a.createdAt) : 'ok'}`}
          >
            {' '}
            · {ago(a.createdAt)}
          </small>
          <div className="sl-muted" style={{ fontSize: 13 }}>
            {a.suspension
              ? `Suspended ${ago(a.suspension.at)} for ${a.suspension.category ? PLATFORM_REASON_LABELS[a.suspension.category] : 'no stated reason'}${a.suspension.reason ? ` — “${a.suspension.reason}”` : ''}${a.suspension.until ? ` · ends ${new Date(a.suspension.until).toLocaleDateString()}` : ''}`
              : 'No longer suspended'}
          </div>
        </div>
        {a.status !== 'PENDING' && (
          <span className={`sl-state ${a.status === 'APPROVED' ? 'sl-state-ok' : 'sl-state-bad'}`}>
            {a.status === 'APPROVED' ? 'Approved' : 'Denied'}
          </span>
        )}
      </div>
      <blockquote className="sl-appeal-msg">{a.message}</blockquote>
      {a.status === 'PENDING' ? (
        <div className="sl-appeal-actions">
          <input
            className="sl-input"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Answer to the user (sent by email)"
            aria-label="Answer"
          />
          <button
            type="button"
            className="sl-btn sl-btn-sm"
            disabled={busy}
            onClick={() => void resolve(true)}
          >
            <Check size={14} /> Restore account
          </button>
          <button
            type="button"
            className="sl-btn sl-btn-sm sl-btn-danger"
            disabled={busy}
            onClick={() => void resolve(false)}
          >
            <X size={14} /> Keep suspension
          </button>
        </div>
      ) : (
        <small className="sl-muted">
          {a.resolvedBy ? `By ${a.resolvedBy} ` : ''}
          {ago(a.resolvedAt)}
          {a.resolution ? ` · “${a.resolution}”` : ''}
        </small>
      )}
    </li>
  );
}

function Appeals() {
  const qc = useQueryClient();
  const [view, setView] = useState<'PENDING' | 'APPROVED' | 'DENIED'>('PENDING');
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'appeals', view],
    queryFn: () => api.admin.appeals(view),
    refetchInterval: 30_000
  });
  return (
    <div className="sl-content sl-adm">
      <header className="sl-dash-head">
        <div>
          <h1>Appeals</h1>
          <p>
            Suspended users can ask for a review from the sign-in page, once per suspension. Decide
            within days, not weeks: the answer is emailed to them and recorded in the audit log.
          </p>
        </div>
      </header>
      <section className="sl-panel">
        <div className="sl-filter-tabs" role="tablist" aria-label="Status">
          {(['PENDING', 'APPROVED', 'DENIED'] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={view === s}
              className={view === s ? 'on' : ''}
              onClick={() => setView(s)}
            >
              {s === 'PENDING' ? 'Pending' : s === 'APPROVED' ? 'Approved' : 'Denied'}
              {s === 'PENDING' && data && view === 'PENDING' ? <span>{data.length}</span> : null}
            </button>
          ))}
        </div>
        {isLoading ? (
          <Skeleton height={200} radius={16} />
        ) : !data || data.length === 0 ? (
          <div className="sl-mod-empty">
            <b>{view === 'PENDING' ? 'No appeals waiting' : 'Nothing here yet'}</b>
          </div>
        ) : (
          <ul className="sl-mod-list">
            {data.map((a) => (
              <AppealCard
                key={a.id}
                a={a}
                onDone={() => void qc.invalidateQueries({ queryKey: ['admin'] })}
              />
            ))}
          </ul>
        )}
        <p className="sl-muted" style={{ margin: 0, fontSize: 12.5 }}>
          Channel bans are appealed to each creator in Creator Studio → Moderation, not here.
        </p>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <Appeals />
    </StaffOnly>
  );
}
