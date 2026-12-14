'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import {
  MOD_REASON_CATEGORIES,
  MOD_REASON_LABELS,
  type ModReasonCategory
} from '@streamline/types';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { TIMEOUTS } from '@/components/app/ModActionDialog';
import { ago, categoryLabel, errText, remaining, type ModScope } from './shared';

type Filter = 'all' | 'bans' | 'timeouts';

export function BansTab({
  scope,
  onOpenUser
}: {
  scope: ModScope;
  onOpenUser: (username: string) => void;
}) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const key = ['moderation', 'bans', scope.channel ?? 'me'];
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => api.moderation.bans(scope.channel),
    refetchInterval: 30_000
  });
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [duration, setDuration] = useState('0');
  const [category, setCategory] = useState<ModReasonCategory>('spam');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => data ?? [], [data]);
  const counts = {
    all: list.length,
    bans: list.filter((b) => !b.expiresAt).length,
    timeouts: list.filter((b) => b.expiresAt).length
  };
  const shown = list.filter(
    (b) =>
      (filter === 'all' || (filter === 'bans' ? !b.expiresAt : !!b.expiresAt)) &&
      (!q || b.username.includes(q.toLowerCase()))
  );

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['moderation', 'overview'] });
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const username = name.trim().replace(/^@/, '');
    if (!username) return;
    setBusy(true);
    try {
      const seconds = Number(duration);
      await api.moderation.ban(
        {
          username,
          durationSeconds: seconds || undefined,
          category,
          reason: reason.trim() || undefined
        },
        scope.channel
      );
      toast.success(
        seconds
          ? `Timed out @${username}. They were told why.`
          : `Banned @${username}. They were told why.`
      );
      setName('');
      setReason('');
      refresh();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const lift = async (username: string, isBan: boolean) => {
    const ok = await confirm({
      title: `${isBan ? 'Unban' : 'End timeout for'} @${username}?`,
      description: 'They can chat again right away.',
      confirmLabel: isBan ? 'Unban' : 'End timeout'
    });
    if (!ok) return;
    try {
      await api.moderation.unban(username, scope.channel);
      toast.success(`@${username} can chat again.`);
      refresh();
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <div className="sl-mod-grid">
      <section className="sl-panel">
        <div className="sl-panel-head">
          <h2>Restricted users</h2>
        </div>
        <div className="sl-content-bar sl-mod-bar">
          <div className="sl-filter-tabs" role="tablist" aria-label="Filter">
            {(
              [
                ['all', 'All'],
                ['bans', 'Bans'],
                ['timeouts', 'Timeouts']
              ] as [Filter, string][]
            ).map(([f, l]) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                className={filter === f ? 'on' : ''}
                onClick={() => setFilter(f)}
              >
                {l}
                <span>{counts[f]}</span>
              </button>
            ))}
          </div>
          <label className="sl-content-search">
            <Search size={15} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search username"
              aria-label="Search restricted users"
            />
          </label>
        </div>
        {!data ? (
          <Skeleton height={160} />
        ) : shown.length === 0 ? (
          <div className="sl-mod-empty">
            <b>{list.length ? 'No matches' : 'Nobody is restricted'}</b>
            <span>
              {list.length
                ? 'Try another filter or search.'
                : 'Bans and timeouts from chat or from this page show up here.'}
            </span>
          </div>
        ) : (
          <ul className="sl-mod-list">
            {shown.map((b) => (
              <li key={b.username} className="sl-ban-item">
                <Avatar name={b.username} size={34} />
                <div className="sl-ban-body">
                  <div className="sl-held-meta">
                    <button
                      type="button"
                      className="sl-linkish"
                      onClick={() => onOpenUser(b.username)}
                    >
                      @{b.username}
                    </button>
                    <span className={`sl-state ${b.expiresAt ? 'sl-state-warn' : 'sl-state-bad'}`}>
                      {b.expiresAt ? `Timeout · ${remaining(b.expiresAt)}` : 'Banned'}
                    </span>
                  </div>
                  <p>
                    {categoryLabel(b.category) ?? 'No reason given'}
                    {b.reason ? ` — “${b.reason}”` : ''}
                  </p>
                  <small className="sl-muted">
                    {b.createdBy ? `By @${b.createdBy} · ` : ''}
                    {ago(b.createdAt)}
                  </small>
                </div>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  onClick={() => void lift(b.username, !b.expiresAt)}
                >
                  {b.expiresAt ? 'End timeout' : 'Unban'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="sl-panel sl-mod-side">
        <div className="sl-panel-head">
          <h2>Restrict a user</h2>
        </div>
        <form onSubmit={add} className="sl-modact">
          <label className="sl-field">
            <span>Username</span>
            <input
              className="sl-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="username"
              autoComplete="off"
            />
          </label>
          <label className="sl-field">
            <span>Action</span>
            <select
              className="sl-input"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            >
              <option value="0">Ban (until unbanned)</option>
              {TIMEOUTS.map(([s, l]) => (
                <option key={s} value={s}>
                  Time out · {l}
                </option>
              ))}
            </select>
          </label>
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
            />
          </label>
          <button
            type="submit"
            className="sl-btn sl-btn-danger-solid"
            disabled={busy || !name.trim()}
          >
            {busy ? 'Working…' : Number(duration) ? 'Time out' : 'Ban'}
          </button>
          <p className="sl-modact-foot">
            The user gets a notification with the reason and, for bans, how to request an unban.
          </p>
        </form>
      </section>
    </div>
  );
}
