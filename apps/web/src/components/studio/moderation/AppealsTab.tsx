'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import type { UnbanRequestDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast } from '@/components/app/primitives';
import { ago, categoryLabel, errText, type ModScope } from './shared';

function Request({
  r,
  scope,
  onDone,
  onOpenUser
}: {
  r: UnbanRequestDTO;
  scope: ModScope;
  onDone: () => void;
  onOpenUser: (u: string) => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const resolve = async (approve: boolean) => {
    setBusy(true);
    try {
      await api.moderation.resolveUnbanRequest(
        r.id,
        { approve, resolution: note.trim() || undefined },
        scope.channel
      );
      toast.success(approve ? `@${r.username} is unbanned.` : 'Request denied.');
      onDone();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="sl-appeal">
      <div className="sl-appeal-head">
        <Avatar name={r.username} size={34} />
        <div>
          <button type="button" className="sl-linkish" onClick={() => onOpenUser(r.username)}>
            @{r.username}
          </button>
          <small className="sl-muted"> · asked {ago(r.createdAt)}</small>
          <div className="sl-muted" style={{ fontSize: 12.5 }}>
            {r.ban
              ? `Banned ${ago(r.ban.createdAt)} for ${categoryLabel(r.ban.category) ?? 'no stated reason'}${r.ban.reason ? ` — “${r.ban.reason}”` : ''}`
              : 'No longer banned'}
          </div>
        </div>
        {r.status !== 'PENDING' && (
          <span className={`sl-state ${r.status === 'APPROVED' ? 'sl-state-ok' : 'sl-state-bad'}`}>
            {r.status === 'APPROVED' ? 'Approved' : 'Denied'}
          </span>
        )}
      </div>
      <blockquote className="sl-appeal-msg">{r.message}</blockquote>
      {r.status === 'PENDING' ? (
        <div className="sl-appeal-actions">
          <input
            className="sl-input"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note to the user (optional)"
            aria-label={`Note to ${r.username}`}
          />
          <button
            type="button"
            className="sl-btn sl-btn-sm"
            disabled={busy}
            onClick={() => void resolve(true)}
          >
            <Check size={14} /> Unban
          </button>
          <button
            type="button"
            className="sl-btn sl-btn-sm sl-btn-danger"
            disabled={busy}
            onClick={() => void resolve(false)}
          >
            <X size={14} /> Deny
          </button>
        </div>
      ) : (
        <small className="sl-muted">
          {r.resolvedBy ? `By @${r.resolvedBy} ` : ''}
          {r.resolvedAt ? ago(r.resolvedAt) : ''}
          {r.resolution ? ` · “${r.resolution}”` : ''}
        </small>
      )}
    </li>
  );
}

export function AppealsTab({
  scope,
  onOpenUser
}: {
  scope: ModScope;
  onOpenUser: (username: string) => void;
}) {
  const qc = useQueryClient();
  const [view, setView] = useState<'PENDING' | 'DONE'>('PENDING');
  const pending = useQuery({
    queryKey: ['moderation', 'appeals', scope.channel ?? 'me', 'PENDING'],
    queryFn: () => api.moderation.unbanRequests('PENDING', scope.channel),
    refetchInterval: 20_000
  });
  const all = useQuery({
    queryKey: ['moderation', 'appeals', scope.channel ?? 'me', 'ALL'],
    queryFn: () => api.moderation.unbanRequests(undefined, scope.channel),
    enabled: view === 'DONE'
  });
  const done = (all.data ?? []).filter((r) => r.status !== 'PENDING');
  const list = view === 'PENDING' ? pending.data : all.data ? done : undefined;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['moderation', 'appeals'] });
    void qc.invalidateQueries({ queryKey: ['moderation', 'overview'] });
    void qc.invalidateQueries({ queryKey: ['moderation', 'bans'] });
  };

  return (
    <section className="sl-panel">
      <div className="sl-panel-head">
        <h2>Unban requests</h2>
        <div className="sl-filter-tabs" role="tablist" aria-label="Filter requests">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'PENDING'}
            className={view === 'PENDING' ? 'on' : ''}
            onClick={() => setView('PENDING')}
          >
            Pending <span>{pending.data?.length ?? 0}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'DONE'}
            className={view === 'DONE' ? 'on' : ''}
            onClick={() => setView('DONE')}
          >
            Resolved
          </button>
        </div>
      </div>
      <p className="sl-muted" style={{ margin: 0, fontSize: 13.5 }}>
        Banned viewers can ask to be unbanned from the chat. Each user can have one open request;
        after a denial they can ask again in 7 days. They’re notified of your decision.
      </p>
      {!list ? (
        <Skeleton height={160} />
      ) : list.length === 0 ? (
        <div className="sl-mod-empty">
          <b>{view === 'PENDING' ? 'No pending requests' : 'No resolved requests yet'}</b>
        </div>
      ) : (
        <ul className="sl-mod-list">
          {list.map((r) => (
            <Request key={r.id} r={r} scope={scope} onDone={refresh} onOpenUser={onOpenUser} />
          ))}
        </ul>
      )}
    </section>
  );
}
