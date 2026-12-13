'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { AdminOverview, AdminUser, ReportDTO, StreamDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { Alert, Avatar, EmptyState, StatusPill, formatViewers } from '@/components/app/ui';
import { PageSkeleton, useConfirm } from '@/components/app/primitives';
import { toast } from 'sonner';

type Tab = 'reports' | 'users' | 'live';
const REASON: Record<string, string> = {
  spam: 'Spam',
  harassment: 'Harassment',
  hate: 'Hate speech',
  sexual: 'Sexual content',
  violence: 'Violence',
  self_harm: 'Self-harm',
  other: 'Other'
};

export default function AdminPage() {
  const confirm = useConfirm();
  const { user } = useRequireSession();
  const [tab, setTab] = useState<Tab>('reports');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [status, setStatus] = useState('OPEN');
  const [reports, setReports] = useState<ReportDTO[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [q, setQ] = useState('');
  const [live, setLive] = useState<StreamDTO[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin
      .overview()
      .then(setOverview)
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Failed to load'));
    api.admin
      .reports(status)
      .then(setReports)
      .catch(() => undefined);
    api.admin
      .liveStreams()
      .then(setLive)
      .catch(() => undefined);
  }, [status]);

  useEffect(() => {
    if (user?.role === 'ADMIN') load();
  }, [user, load]);

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    const t = setTimeout(
      () =>
        api.admin
          .users(q)
          .then(setUsers)
          .catch(() => undefined),
      250
    );
    return () => clearTimeout(t);
  }, [user, q]);

  const act = async (fn: () => Promise<void>, done: string) => {
    setError(null);
    try {
      await fn();
      toast.success(done);
      load();
      api.admin
        .users(q)
        .then(setUsers)
        .catch(() => undefined);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Action failed');
    }
  };

  if (!user) return <PageSkeleton cards={6} />;
  if (user.role !== 'ADMIN') {
    return (
      <div className="sl-card">
        <EmptyState title="Admins only">You do not have access to this page.</EmptyState>
      </div>
    );
  }

  const cards: [string, number | undefined][] = [
    ['Open reports', overview?.openReports],
    ['Live streams', overview?.liveStreams],
    ['Users', overview?.users],
    ['New users (7 days)', overview?.signupsLast7Days],
    ['Suspended', overview?.suspendedUsers],
    ['Recordings', overview?.recordings]
  ];

  return (
    <>
      {error && <Alert kind="error">{error}</Alert>}
      <div className="sl-grid-4" style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}>
        {cards.map(([label, value]) => (
          <div className="sl-card" key={label}>
            <div className="sl-card-head" style={{ fontSize: 13 }}>
              {label}
            </div>
            <div className="sl-card-body">
              <div className="sl-big" style={{ fontSize: 28 }}>
                {value ?? '—'}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="sl-card sl-mt">
        <div className="sl-card-body">
          <div className="sl-admin-tabs" role="tablist">
            {(
              [
                ['reports', `Reports${overview?.openReports ? ` (${overview.openReports})` : ''}`],
                ['users', 'Users'],
                ['live', `Live (${live.length})`]
              ] as [Tab, string][]
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                role="tab"
                className={tab === t ? 'on' : ''}
                onClick={() => setTab(t)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'reports' && (
            <>
              <div className="sl-row" style={{ marginBottom: 12 }}>
                {['OPEN', 'RESOLVED', 'DISMISSED'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`sl-chip ${status === s ? 'on' : ''}`}
                    onClick={() => setStatus(s)}
                  >
                    {s.charAt(0) + s.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
              {reports.length === 0 ? (
                <EmptyState title={status === 'OPEN' ? 'No open reports' : 'Nothing here'} />
              ) : (
                reports.map((r) => (
                  <div key={r.id} className="sl-set" style={{ alignItems: 'flex-start' }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="sl-row" style={{ gap: 8 }}>
                        <span className="sl-badge sl-badge-primary">{r.targetType}</span>
                        <b>{REASON[r.reason] ?? r.reason}</b>
                        <span className="sl-subtle" style={{ fontSize: 12 }}>
                          by {r.reporter.username} · {new Date(r.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div style={{ marginTop: 6 }}>
                        Reported user:{' '}
                        <Link
                          href={`/channel/${r.targetUser.username}`}
                          style={{ color: 'var(--primary)', fontWeight: 600 }}
                        >
                          {r.targetUser.username}
                        </Link>
                        {r.targetUser.suspended && (
                          <span className="sl-badge sl-badge-soft" style={{ marginLeft: 6 }}>
                            Suspended
                          </span>
                        )}
                        {r.stream && (
                          <>
                            {' '}
                            · stream{' '}
                            <Link
                              href={`/watch/${r.stream.id}`}
                              style={{ color: 'var(--primary)' }}
                            >
                              {r.stream.title}
                            </Link>{' '}
                            ({r.stream.status.toLowerCase()})
                          </>
                        )}
                      </div>
                      {r.excerpt && r.targetType === 'MESSAGE' && (
                        <blockquote
                          className="sl-muted"
                          style={{
                            margin: '6px 0 0',
                            paddingLeft: 10,
                            borderLeft: '3px solid var(--border-strong)'
                          }}
                        >
                          “{r.excerpt}”
                        </blockquote>
                      )}
                      {r.details && (
                        <p className="sl-muted" style={{ marginTop: 4 }}>
                          Note: {r.details}
                        </p>
                      )}
                    </div>
                    {r.status === 'OPEN' && (
                      <div className="sl-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                        {r.stream &&
                          (r.stream.status === 'LIVE' || r.stream.status === 'STARTING') && (
                            <button
                              type="button"
                              className="sl-btn sl-btn-sm"
                              onClick={() =>
                                act(() => api.admin.endStream(r.stream!.id), 'Stream ended.')
                              }
                            >
                              End stream
                            </button>
                          )}
                        {!r.targetUser.suspended && (
                          <button
                            type="button"
                            className="sl-btn sl-btn-sm sl-btn-danger"
                            onClick={async () =>
                              (await confirm({
                                title: `Suspend ${r.targetUser.username}?`,
                                description:
                                  'They are signed out, their live stream ends and they cannot log in until unsuspended.',
                                confirmLabel: 'Suspend user',
                                danger: true
                              })) &&
                              act(async () => {
                                await api.admin.suspend(r.targetUser.id);
                                await api.admin.closeReport(r.id, 'resolve');
                              }, `${r.targetUser.username} suspended.`)
                            }
                          >
                            Suspend user
                          </button>
                        )}
                        <button
                          type="button"
                          className="sl-btn sl-btn-sm"
                          onClick={() =>
                            act(() => api.admin.closeReport(r.id, 'resolve'), 'Report resolved.')
                          }
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          className="sl-btn sl-btn-sm"
                          onClick={() =>
                            act(() => api.admin.closeReport(r.id, 'dismiss'), 'Report dismissed.')
                          }
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </>
          )}

          {tab === 'users' && (
            <>
              <input
                className="sl-input"
                placeholder="Search username or email"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                style={{ marginBottom: 8 }}
              />
              <table className="sl-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Status</th>
                    <th>Streams</th>
                    <th className="right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className="sl-row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                          <Avatar name={u.username} size={32} />
                          <div>
                            {u.username}
                            <small>
                              {u.email} · joined {new Date(u.createdAt).toLocaleDateString()}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="sl-row" style={{ gap: 6 }}>
                          {u.role === 'ADMIN' && (
                            <span className="sl-badge sl-badge-primary">Admin</span>
                          )}
                          {u.suspended ? (
                            <span className="sl-badge sl-badge-soft">Suspended</span>
                          ) : (
                            <span className="sl-muted">Active</span>
                          )}
                          {!u.emailVerified && (
                            <span className="sl-subtle" style={{ fontSize: 12 }}>
                              unverified
                            </span>
                          )}
                        </div>
                      </td>
                      <td>{u.streams}</td>
                      <td className="right">
                        {u.role !== 'ADMIN' &&
                          (u.suspended ? (
                            <button
                              type="button"
                              className="sl-btn sl-btn-sm"
                              onClick={() =>
                                act(() => api.admin.unsuspend(u.id), `${u.username} reinstated.`)
                              }
                            >
                              Unsuspend
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="sl-btn sl-btn-sm sl-btn-danger"
                              onClick={async () =>
                                (await confirm({
                                  title: `Suspend ${u.username}?`,
                                  description:
                                    'They are signed out, their live stream ends and they cannot log in until unsuspended.',
                                  confirmLabel: 'Suspend user',
                                  danger: true
                                })) &&
                                act(() => api.admin.suspend(u.id), `${u.username} suspended.`)
                              }
                            >
                              Suspend
                            </button>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {tab === 'live' &&
            (live.length === 0 ? (
              <EmptyState title="Nobody is live" />
            ) : (
              <table className="sl-table">
                <thead>
                  <tr>
                    <th>Stream</th>
                    <th>Status</th>
                    <th>Viewers</th>
                    <th className="right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {live.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link href={`/watch/${s.id}`} style={{ fontWeight: 500 }}>
                          {s.title}
                        </Link>
                        <small>
                          {s.creator.username} · {s.visibility.toLowerCase()}
                        </small>
                      </td>
                      <td>
                        <StatusPill status={s.status} />
                      </td>
                      <td>{formatViewers(s.viewerCount)}</td>
                      <td className="right">
                        <button
                          type="button"
                          className="sl-btn sl-btn-sm sl-btn-danger"
                          onClick={async () =>
                            (await confirm({
                              title: 'End this stream?',
                              description: `“${s.title}” stops for every viewer.`,
                              confirmLabel: 'End stream',
                              danger: true
                            })) && act(() => api.admin.endStream(s.id), 'Stream ended.')
                          }
                        >
                          End stream
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
        </div>
      </div>
    </>
  );
}
