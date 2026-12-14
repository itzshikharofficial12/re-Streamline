'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Hand,
  MessageSquare,
  MoreHorizontal,
  Radio,
  User,
  X
} from 'lucide-react';
import type { PlatformReasonCategory, ReportDTO, ReportPriority } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/app/ui';
import {
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Skeleton,
  toast
} from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import {
  NoteDialog,
  PRIORITY_LABEL,
  PlatformActionDialog,
  PriorityBadge,
  REPORT_REASON_LABELS,
  ago,
  errText,
  waitTone
} from '@/components/admin/shared';

const TYPE_ICON = {
  STREAM: <Radio size={14} />,
  MESSAGE: <MessageSquare size={14} />,
  USER: <User size={14} />
};

type Dialog =
  | { kind: 'close'; ids: string[]; outcome: 'resolve' | 'dismiss' }
  | { kind: 'suspend'; report: ReportDTO }
  | { kind: 'end'; report: ReportDTO };

function Queue() {
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { user } = useSession();
  const status = (params.get('status') ?? 'OPEN') as 'OPEN' | 'RESOLVED' | 'DISMISSED';
  const filters = {
    status,
    type: params.get('type') ?? undefined,
    reason: params.get('reason') ?? undefined,
    priority: params.get('priority') ?? undefined,
    assigned: params.get('assigned') ?? undefined,
    target: params.get('target') ?? undefined,
    sort: params.get('sort') ?? 'priority',
    page: Number(params.get('page') ?? 1)
  };
  const key = ['admin', 'reports', filters];
  const { data, isLoading } = useQuery({
    queryKey: key,
    queryFn: () => api.admin.reports(filters),
    refetchInterval: 20_000
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in patch)) next.delete('page');
    setSelected(new Set());
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin'] });
    setSelected(new Set());
  };
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast.success(msg);
      refresh();
      return true;
    } catch (e) {
      toast.error(errText(e));
      return false;
    }
  };

  const reports = data?.reports ?? [];
  const open = status === 'OPEN';
  const pages = data ? Math.max(1, Math.ceil(data.total / 25)) : 1;
  const allSel = reports.length > 0 && reports.every((r) => selected.has(r.id));

  return (
    <div className="sl-content sl-adm">
      <header className="sl-dash-head">
        <div>
          <h1>Reports</h1>
          <p>
            Triage what users flag. Highest risk first: self-harm and violence are prioritised, and
            several reports against one account raise its priority.
          </p>
        </div>
      </header>

      <section className="sl-panel sl-content-panel">
        <div className="sl-content-bar">
          <div className="sl-filter-tabs" role="tablist" aria-label="Status">
            {(
              [
                ['OPEN', 'Open'],
                ['RESOLVED', 'Resolved'],
                ['DISMISSED', 'Dismissed']
              ] as const
            ).map(([s, label]) => (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={status === s && !filters.assigned}
                className={status === s && !filters.assigned && !filters.priority ? 'on' : ''}
                onClick={() => set({ status: s, assigned: null, priority: null })}
              >
                {label}
                <span>{data?.counts[s] ?? '–'}</span>
              </button>
            ))}
            <button
              type="button"
              className={filters.assigned === 'me' ? 'on' : ''}
              onClick={() => set({ status: 'OPEN', assigned: 'me', priority: null })}
            >
              Assigned to me <span>{data?.counts.mine ?? '–'}</span>
            </button>
            <button
              type="button"
              className={filters.priority === 'URGENT' ? 'on' : ''}
              onClick={() => set({ status: 'OPEN', priority: 'URGENT', assigned: null })}
            >
              Urgent{' '}
              <span className={data?.counts.urgent ? 'hot' : ''}>{data?.counts.urgent ?? '–'}</span>
            </button>
          </div>
          <div className="sl-content-tools sl-adm-filters">
            <select
              className="sl-input"
              value={filters.type ?? ''}
              onChange={(e) => set({ type: e.target.value })}
              aria-label="Type"
            >
              <option value="">All types</option>
              <option value="STREAM">Streams</option>
              <option value="MESSAGE">Chat messages</option>
              <option value="USER">Accounts</option>
            </select>
            <select
              className="sl-input"
              value={filters.reason ?? ''}
              onChange={(e) => set({ reason: e.target.value })}
              aria-label="Reason"
            >
              <option value="">All reasons</option>
              {Object.entries(REPORT_REASON_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              className="sl-input"
              value={filters.sort}
              onChange={(e) => set({ sort: e.target.value })}
              aria-label="Sort"
            >
              <option value="priority">{open ? 'Priority, then oldest' : 'Recently closed'}</option>
              <option value="oldest">Oldest first</option>
              <option value="newest">Newest first</option>
            </select>
          </div>
        </div>

        {filters.target && (
          <div className="sl-adm-filterchip">
            Showing reports about one account
            <button type="button" onClick={() => set({ target: null })}>
              Clear <X size={13} />
            </button>
          </div>
        )}

        {open && selected.size > 0 && (
          <div className="sl-bulk-bar">
            <b>{selected.size} selected</b>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => setDialog({ kind: 'close', ids: [...selected], outcome: 'resolve' })}
            >
              <Check size={14} /> Resolve
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => setDialog({ kind: 'close', ids: [...selected], outcome: 'dismiss' })}
            >
              <X size={14} /> Dismiss
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-sm sl-btn-quiet"
              onClick={() => setSelected(new Set())}
            >
              Clear
            </button>
          </div>
        )}

        {isLoading ? (
          <div style={{ padding: 18 }}>
            <Skeleton height={240} radius={16} />
          </div>
        ) : reports.length === 0 ? (
          <div className="sl-content-empty">
            <p>{open ? 'Nothing to review. The queue is clear.' : 'No reports here.'}</p>
          </div>
        ) : (
          <ul className="sl-rq">
            {open && (
              <li className="sl-rq-head">
                <input
                  type="checkbox"
                  checked={allSel}
                  aria-label="Select all on this page"
                  onChange={() =>
                    setSelected(allSel ? new Set() : new Set(reports.map((r) => r.id)))
                  }
                />
                <span>
                  {data?.total} open · page {filters.page} of {pages}
                </span>
              </li>
            )}
            {reports.map((r) => (
              <li key={r.id} className={`sl-rq-item${selected.has(r.id) ? ' sel' : ''}`}>
                {open && (
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    aria-label="Select report"
                    onChange={() =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (n.has(r.id)) n.delete(r.id);
                        else n.add(r.id);
                        return n;
                      })
                    }
                  />
                )}
                <div className="sl-rq-main">
                  <div className="sl-rq-meta">
                    {open ? (
                      <Menu
                        width={170}
                        trigger={
                          <button
                            type="button"
                            className="sl-prio-btn"
                            aria-label="Change priority"
                          >
                            <PriorityBadge p={r.priority} />
                          </button>
                        }
                      >
                        <MenuLabel>Priority</MenuLabel>
                        {(['URGENT', 'HIGH', 'NORMAL', 'LOW'] as ReportPriority[]).map((p) => (
                          <MenuItem
                            key={p}
                            onSelect={() =>
                              void run(
                                () => api.admin.setPriority(r.id, p),
                                `Priority set to ${PRIORITY_LABEL[p]}.`
                              )
                            }
                          >
                            {PRIORITY_LABEL[p]}
                          </MenuItem>
                        ))}
                      </Menu>
                    ) : (
                      <PriorityBadge p={r.priority} />
                    )}
                    <span className="sl-rq-type">
                      {TYPE_ICON[r.targetType]}
                      {r.targetType === 'STREAM'
                        ? 'Stream'
                        : r.targetType === 'MESSAGE'
                          ? 'Message'
                          : 'Account'}
                    </span>
                    <b>{REPORT_REASON_LABELS[r.reason] ?? r.reason}</b>
                    <span className="sl-muted">by {r.reporter.username}</span>
                    <span className={`sl-rq-wait wait-${open ? waitTone(r.createdAt) : 'ok'}`}>
                      {ago(r.createdAt)}
                    </span>
                    {r.assignedTo && (
                      <span className="sl-rq-assignee">
                        <Hand size={12} /> {r.assignedTo === user?.username ? 'You' : r.assignedTo}
                      </span>
                    )}
                  </div>
                  <div className="sl-rq-target">
                    <Avatar name={r.targetUser.username} size={26} />
                    <Link href={`/admin/users/${r.targetUser.id}`}>{r.targetUser.username}</Link>
                    {r.targetUser.suspended && (
                      <span className="sl-state sl-state-bad">Suspended</span>
                    )}
                    {r.openOnTarget > 1 && (
                      <button
                        type="button"
                        className="sl-rq-more"
                        onClick={() => set({ target: r.targetUser.id, status: 'OPEN' })}
                      >
                        {r.openOnTarget} open reports
                      </button>
                    )}
                    {r.stream && (
                      <span className="sl-muted">
                        · <Link href={`/watch/${r.stream.id}`}>{r.stream.title}</Link>{' '}
                        {(r.stream.status === 'LIVE' || r.stream.status === 'STARTING') && (
                          <span className="sl-state sl-state-live">Live</span>
                        )}
                      </span>
                    )}
                  </div>
                  {r.excerpt && r.targetType === 'MESSAGE' && (
                    <blockquote className="sl-rq-quote">{r.excerpt}</blockquote>
                  )}
                  {r.details && <p className="sl-rq-note">“{r.details}”</p>}
                  {!open && (
                    <p className="sl-rq-outcome">
                      {status === 'RESOLVED' ? 'Resolved' : 'Dismissed'}
                      {r.resolvedBy ? ` by ${r.resolvedBy}` : ''}{' '}
                      {r.resolvedAt ? ago(r.resolvedAt) : ''}
                      {r.resolution ? ` · “${r.resolution}”` : ''}
                    </p>
                  )}
                </div>
                {open && (
                  <div className="sl-rq-actions">
                    {r.assignedTo === user?.username ? (
                      <button
                        type="button"
                        className="sl-btn sl-btn-sm sl-btn-quiet"
                        onClick={() =>
                          void run(() => api.admin.claimReport(r.id, false), 'Unassigned.')
                        }
                      >
                        Unclaim
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="sl-btn sl-btn-sm"
                        onClick={() =>
                          void run(() => api.admin.claimReport(r.id), 'Assigned to you.')
                        }
                      >
                        <Hand size={14} /> Claim
                      </button>
                    )}
                    <button
                      type="button"
                      className="sl-btn sl-btn-sm"
                      onClick={() => setDialog({ kind: 'close', ids: [r.id], outcome: 'resolve' })}
                    >
                      Resolve
                    </button>
                    <Menu
                      width={220}
                      trigger={
                        <button type="button" className="sl-icon-btn" aria-label="More actions">
                          <MoreHorizontal size={17} />
                        </button>
                      }
                    >
                      <MenuItem
                        onSelect={() =>
                          setDialog({ kind: 'close', ids: [r.id], outcome: 'dismiss' })
                        }
                      >
                        Dismiss (no violation)
                      </MenuItem>
                      {r.targetType === 'MESSAGE' && r.messageId && (
                        <MenuItem
                          onSelect={() =>
                            void run(async () => {
                              await api.admin.deleteMessage(r.messageId!);
                              await api.admin.closeReport(r.id, 'resolve', 'Message removed');
                            }, 'Message removed and report resolved.')
                          }
                        >
                          Remove message & resolve
                        </MenuItem>
                      )}
                      {r.stream &&
                        (r.stream.status === 'LIVE' || r.stream.status === 'STARTING') && (
                          <MenuItem onSelect={() => setDialog({ kind: 'end', report: r })}>
                            End live stream…
                          </MenuItem>
                        )}
                      <MenuItem href={`/admin/users/${r.targetUser.id}`}>Open account</MenuItem>
                      {!r.targetUser.suspended && (
                        <>
                          <MenuSeparator />
                          <MenuItem
                            danger
                            onSelect={() => setDialog({ kind: 'suspend', report: r })}
                          >
                            Suspend account…
                          </MenuItem>
                        </>
                      )}
                    </Menu>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {pages > 1 && (
          <div className="sl-adm-pager">
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              disabled={filters.page <= 1}
              onClick={() => set({ page: String(filters.page - 1) })}
            >
              <ChevronLeft size={15} /> Previous
            </button>
            <span className="sl-muted">
              Page {filters.page} of {pages}
            </span>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              disabled={filters.page >= pages}
              onClick={() => set({ page: String(filters.page + 1) })}
            >
              Next <ChevronRight size={15} />
            </button>
          </div>
        )}
      </section>

      {dialog?.kind === 'close' && (
        <NoteDialog
          title={`${dialog.outcome === 'resolve' ? 'Resolve' : 'Dismiss'} ${dialog.ids.length > 1 ? `${dialog.ids.length} reports` : 'report'}`}
          description={
            dialog.outcome === 'resolve'
              ? 'Resolve means action was taken or the issue is handled.'
              : 'Dismiss means it did not break the rules.'
          }
          confirmLabel={dialog.outcome === 'resolve' ? 'Resolve' : 'Dismiss'}
          placeholder="Resolution note for the record (optional)"
          onClose={() => setDialog(null)}
          onSubmit={(note) =>
            run(
              () =>
                dialog.ids.length > 1
                  ? api.admin.bulkReports(dialog.ids, dialog.outcome, note || undefined)
                  : api.admin.closeReport(dialog.ids[0], dialog.outcome, note || undefined),
              dialog.outcome === 'resolve' ? 'Resolved.' : 'Dismissed.'
            )
          }
        />
      )}
      {dialog?.kind === 'suspend' && (
        <PlatformActionDialog
          kind="suspend"
          subject={dialog.report.targetUser.username}
          openReports={dialog.report.openOnTarget}
          initialCategory={(dialog.report.reason as PlatformReasonCategory) ?? 'other'}
          onClose={() => setDialog(null)}
          onSubmit={async (input) => {
            const ids = input.resolveReports
              ? (
                  await api.admin.reports({ status: 'OPEN', target: dialog.report.targetUser.id })
                ).reports.map((x) => x.id)
              : [dialog.report.id];
            return run(
              () =>
                api.admin.suspend(dialog.report.targetUser.id, {
                  category: input.category,
                  reason: input.reason,
                  durationHours: input.durationHours,
                  resolveReportIds: ids
                }),
              `${dialog.report.targetUser.username} suspended. They were emailed the reason.`
            );
          }}
        />
      )}
      {dialog?.kind === 'end' && dialog.report.stream && (
        <PlatformActionDialog
          kind="end_stream"
          subject={dialog.report.stream.title}
          initialCategory={(dialog.report.reason as PlatformReasonCategory) ?? 'other'}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            run(async () => {
              await api.admin.endStream(dialog.report.stream!.id, {
                category: input.category,
                reason: input.reason
              });
              await api.admin.closeReport(dialog.report.id, 'resolve', 'Stream ended');
            }, 'Stream ended and report resolved.')
          }
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <Suspense fallback={<Skeleton height={400} />}>
        <Queue />
      </Suspense>
    </StaffOnly>
  );
}
