'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Ban,
  ExternalLink,
  LogOut,
  MailCheck,
  MailWarning,
  Radio,
  ShieldCheck,
  Undo2
} from 'lucide-react';
import { PLATFORM_REASON_LABELS } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import {
  ActivityList,
  PlatformActionDialog,
  PriorityBadge,
  REPORT_REASON_LABELS,
  ago,
  errText
} from '@/components/admin/shared';

function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user: me } = useSession();
  const { data: u, error } = useQuery({
    queryKey: ['admin', 'user', id],
    queryFn: () => api.admin.user(id),
    retry: false
  });
  const [dialog, setDialog] = useState<'suspend' | 'end' | null>(null);

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast.success(msg);
      void qc.invalidateQueries({ queryKey: ['admin'] });
      return true;
    } catch (e) {
      toast.error(errText(e));
      return false;
    }
  };

  if (error)
    return (
      <div className="sl-content">
        <div className="sl-content-empty">
          <p>This account doesn&apos;t exist (it may have been deleted).</p>
          <Link href="/admin/users" className="sl-btn">
            Back to users
          </Link>
        </div>
      </div>
    );
  if (!u) return <Skeleton height={600} radius={24} />;
  const openReports = u.reports.filter((r) => r.status === 'OPEN');
  const isStaffTarget = u.role !== 'USER';
  const self = me?.id === u.id;
  const stats: [string, number][] = [
    ['Followers', u.stats.followers],
    ['Following', u.stats.following],
    ['Streams', u.stats.streams],
    ['Replays', u.stats.recordings],
    ['Chat messages', u.stats.messages],
    ['Reports against', u.stats.reportsAgainst],
    ['Reports filed', u.stats.reportsFiled],
    ['Channel bans', u.stats.channelBans]
  ];

  return (
    <div className="sl-content sl-adm">
      <Link href="/admin/users" className="sl-adm-back">
        <ArrowLeft size={16} /> Users
      </Link>
      <section className="sl-panel sl-adm-profile">
        <Avatar name={u.username} src={u.avatarUrl} size={72} />
        <div className="sl-adm-profile-id">
          <h1>
            {u.displayName || u.username}
            {isStaffTarget && (
              <span className="sl-state sl-state-info">
                <ShieldCheck size={12} /> {u.role === 'SUPER_ADMIN' ? 'Super admin' : 'Admin'}
              </span>
            )}
            {u.liveStream && <span className="sl-state sl-state-live">Live</span>}
            {u.suspension ? (
              <span className="sl-state sl-state-bad">Suspended</span>
            ) : (
              <span className="sl-state sl-state-ok">Active</span>
            )}
          </h1>
          <p className="sl-muted">
            @{u.username} · {u.email}{' '}
            {u.emailVerified ? (
              <span className="sl-adm-verified">
                <MailCheck size={13} /> verified
              </span>
            ) : (
              <span className="sl-adm-unverified">
                <MailWarning size={13} /> unverified
              </span>
            )}
          </p>
          <p className="sl-muted sl-adm-facts">
            Joined {new Date(u.createdAt).toLocaleDateString()} · last active {ago(u.lastActiveAt)}{' '}
            · {u.activeSessions} active session{u.activeSessions === 1 ? '' : 's'} · terms{' '}
            {u.termsAcceptedAt
              ? `accepted ${new Date(u.termsAcceptedAt).toLocaleDateString()}`
              : 'not recorded'}
          </p>
          {u.bio && <p className="sl-adm-bio">{u.bio}</p>}
        </div>
        <div className="sl-adm-profile-actions">
          <Link href={`/channel/${u.username}`} className="sl-btn sl-btn-sm">
            <ExternalLink size={14} /> Channel
          </Link>
          {u.liveStream && (
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => setDialog('end')}>
              <Radio size={14} /> End live stream
            </button>
          )}
          {!u.emailVerified && (
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => void run(() => api.admin.verifyEmail(u.id), 'Email marked verified.')}
            >
              <MailCheck size={14} /> Verify email
            </button>
          )}
          {!self && (
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={async () =>
                (await confirm({
                  title: `Sign ${u.username} out everywhere?`,
                  description: 'All their sessions end. They can sign in again unless suspended.',
                  confirmLabel: 'Sign out everywhere'
                })) &&
                void run(async () => {
                  const n = await api.admin.revokeSessions(u.id);
                  toast.message(`${n} session${n === 1 ? '' : 's'} ended.`);
                }, 'Signed out everywhere.')
              }
            >
              <LogOut size={14} /> Sign out everywhere
            </button>
          )}
          {!isStaffTarget &&
            !self &&
            (u.suspension ? (
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-primary"
                onClick={async () =>
                  (await confirm({
                    title: `Lift ${u.username}'s suspension?`,
                    description:
                      'They can sign in again and are emailed that their account is restored.',
                    confirmLabel: 'Unsuspend'
                  })) && void run(() => api.admin.unsuspend(u.id), `${u.username} restored.`)
                }
              >
                <Undo2 size={14} /> Unsuspend
              </button>
            ) : (
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-danger"
                onClick={() => setDialog('suspend')}
              >
                <Ban size={14} /> Suspend
              </button>
            ))}
        </div>
      </section>

      {u.suspension && (
        <div className="sl-adm-suspended">
          <b>
            Suspended {ago(u.suspension.at)}
            {u.suspension.by ? ` by ${u.suspension.by}` : ''} ·{' '}
            {u.suspension.until
              ? `until ${new Date(u.suspension.until).toLocaleString()}`
              : 'until lifted'}
          </b>
          <span>
            {u.suspension.category
              ? PLATFORM_REASON_LABELS[u.suspension.category]
              : 'No reason recorded'}
            {u.suspension.reason ? ` — “${u.suspension.reason}”` : ''}
          </span>
        </div>
      )}

      <div className="sl-adm-statgrid">
        {stats.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{value.toLocaleString()}</b>
          </div>
        ))}
      </div>

      <div className="sl-adm-two">
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Reports about this account</h2>
            {openReports.length > 0 && (
              <Link href={`/admin/reports?target=${u.id}`} className="sl-panel-link">
                Review {openReports.length} open
              </Link>
            )}
          </div>
          {u.reports.length === 0 ? (
            <p className="sl-muted" style={{ margin: 0 }}>
              No reports. Clean record.
            </p>
          ) : (
            <ul className="sl-adm-mini">
              {u.reports.map((r) => (
                <li key={r.id}>
                  <PriorityBadge p={r.priority} />
                  <div>
                    <b>{REPORT_REASON_LABELS[r.reason] ?? r.reason}</b>{' '}
                    <span className="sl-muted">
                      · {r.targetType.toLowerCase()} · by {r.reporter.username} · {ago(r.createdAt)}
                    </span>
                    {r.excerpt && r.targetType === 'MESSAGE' && <small>“{r.excerpt}”</small>}
                  </div>
                  <span
                    className={`sl-state ${r.status === 'OPEN' ? 'sl-state-warn' : r.status === 'RESOLVED' ? 'sl-state-ok' : ''}`}
                  >
                    {r.status.toLowerCase()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Recent streams</h2>
          </div>
          {u.recentStreams.length === 0 ? (
            <p className="sl-muted" style={{ margin: 0 }}>
              Never streamed.
            </p>
          ) : (
            <ul className="sl-adm-mini">
              {u.recentStreams.map((s) => (
                <li key={s.id}>
                  <span className={`sl-state ${s.status === 'LIVE' ? 'sl-state-live' : ''}`}>
                    {s.status.toLowerCase()}
                  </span>
                  <div>
                    <Link href={`/watch/${s.id}`}>
                      <b>{s.title}</b>
                    </Link>
                  </div>
                  <span className="sl-muted">{ago(s.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="sl-adm-two">
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Staff actions on this account</h2>
          </div>
          <ActivityList entries={u.history} compact />
        </section>
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Appeals</h2>
          </div>
          {u.appeals.length === 0 ? (
            <p className="sl-muted" style={{ margin: 0 }}>
              No appeals.
            </p>
          ) : (
            <ul className="sl-adm-mini">
              {u.appeals.map((a) => (
                <li key={a.id}>
                  <span
                    className={`sl-state ${a.status === 'PENDING' ? 'sl-state-warn' : a.status === 'APPROVED' ? 'sl-state-ok' : 'sl-state-bad'}`}
                  >
                    {a.status.toLowerCase()}
                  </span>
                  <div>
                    <small>“{a.message}”</small>
                    {a.resolution && <small className="sl-muted">Answer: {a.resolution}</small>}
                  </div>
                  <span className="sl-muted">{ago(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
          {u.appeals.some((a) => a.status === 'PENDING') && (
            <Link
              href="/admin/appeals"
              className="sl-btn sl-btn-sm"
              style={{ justifySelf: 'start' }}
            >
              Review in Appeals
            </Link>
          )}
        </section>
      </div>

      {dialog === 'suspend' && (
        <PlatformActionDialog
          kind="suspend"
          subject={u.username}
          openReports={openReports.length}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            run(
              () =>
                api.admin.suspend(u.id, {
                  category: input.category,
                  reason: input.reason,
                  durationHours: input.durationHours,
                  resolveReportIds: input.resolveReports ? openReports.map((r) => r.id) : undefined
                }),
              `${u.username} suspended. They were emailed the reason.`
            )
          }
        />
      )}
      {dialog === 'end' && u.liveStream && (
        <PlatformActionDialog
          kind="end_stream"
          subject={u.liveStream.title}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            run(
              () =>
                api.admin.endStream(u.liveStream!.id, {
                  category: input.category,
                  reason: input.reason
                }),
              'Stream ended. The creator was told why.'
            )
          }
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <UserDetail />
    </StaffOnly>
  );
}
