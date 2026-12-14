'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Download, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { Skeleton } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { ago, auditTone, describeAudit } from '@/components/admin/shared';

function Audit() {
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [target, setTarget] = useState('');
  const [applied, setApplied] = useState({ actor: '', target: '' });
  const filters = {
    action: action || undefined,
    actor: applied.actor || undefined,
    target: applied.target || undefined
  };
  const query = useInfiniteQuery({
    queryKey: ['admin', 'audit', filters],
    queryFn: ({ pageParam }) => api.admin.audit({ ...filters, before: pageParam, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined
  });
  const entries = query.data?.pages.flatMap((p) => p.entries) ?? [];
  const actions = query.data?.pages[0]?.actions ?? [];

  return (
    <div className="sl-content sl-adm">
      <header className="sl-dash-head">
        <div>
          <h1>Audit log</h1>
          <p>
            Every staff action, who took it and why. Append-only; export it for reviews or
            regulators.
          </p>
        </div>
        <a className="sl-btn" href={api.admin.auditExportUrl(filters)} download>
          <Download size={15} /> Export CSV
        </a>
      </header>
      <section className="sl-panel">
        <form
          className="sl-content-bar sl-mod-bar"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied({ actor: actor.trim(), target: target.trim() });
          }}
        >
          <select
            className="sl-input sl-content-sort"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            aria-label="Action"
          >
            <option value="">All actions</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <div className="sl-content-tools">
            <label className="sl-content-search" style={{ width: 200 }}>
              <Search size={15} />
              <input
                value={actor}
                onChange={(e) => setActor(e.target.value)}
                placeholder="Staff member"
                aria-label="Staff member"
              />
            </label>
            <label className="sl-content-search" style={{ width: 220 }}>
              <Search size={15} />
              <input
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="Target (name or id)"
                aria-label="Target"
              />
            </label>
            <button type="submit" className="sl-btn sl-btn-sm">
              Apply
            </button>
          </div>
        </form>
        {query.isLoading ? (
          <Skeleton height={300} radius={16} />
        ) : entries.length === 0 ? (
          <div className="sl-mod-empty">
            <b>No entries</b>
            <span>Nothing matches these filters.</span>
          </div>
        ) : (
          <ul className="sl-log">
            {entries.map((e) => {
              const { text, detail } = describeAudit(e);
              return (
                <li key={e.id} className={`tone-${auditTone(e.action)}`}>
                  <span className="sl-log-dot" aria-hidden="true" />
                  <div>
                    <p>
                      <b>{e.actorName}</b> {text}
                      {e.targetType === 'user' && e.targetId && (
                        <Link href={`/admin/users/${e.targetId}`} className="sl-log-open">
                          Open account
                        </Link>
                      )}
                    </p>
                    <small>
                      <code>{e.action}</code>
                      {detail ? ` · ${detail}` : ''}
                    </small>
                  </div>
                  <time dateTime={e.createdAt} title={new Date(e.createdAt).toLocaleString()}>
                    {ago(e.createdAt)}
                  </time>
                </li>
              );
            })}
          </ul>
        )}
        {query.hasNextPage && (
          <button
            type="button"
            className="sl-btn sl-btn-sm"
            style={{ justifySelf: 'center' }}
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? 'Loading…' : 'Load older'}
          </button>
        )}
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly superOnly>
      <Audit />
    </StaffOnly>
  );
}
