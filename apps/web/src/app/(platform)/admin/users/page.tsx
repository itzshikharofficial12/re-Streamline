'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { ago } from '@/components/admin/shared';

const TABS: [string, string][] = [
  ['all', 'All'],
  ['active', 'Active'],
  ['live', 'Live now'],
  ['reported', 'Reported'],
  ['suspended', 'Suspended'],
  ['unverified', 'Unverified'],
  ['staff', 'Staff']
];

function Users() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get('q') ?? '';
  const status = params.get('status') ?? 'all';
  const sort = params.get('sort') ?? 'newest';
  const page = Number(params.get('page') ?? 1);
  const [term, setTerm] = useState(q);
  useEffect(() => setTerm(q), [q]);
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'users', q, status, sort, page],
    queryFn: () => api.admin.users({ q, status, sort, page })
  });
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '' || (k === 'status' && v === 'all')) next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in patch)) next.delete('page');
    router.replace(`${pathname}${next.toString() ? `?${next}` : ''}`, { scroll: false });
  };
  useEffect(() => {
    const t = setTimeout(() => term !== q && set({ q: term.trim() }), 300);
    return () => clearTimeout(t);
  }, [term]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="sl-content sl-adm">
      <header className="sl-dash-head">
        <div>
          <h1>Users</h1>
          <p>Every account on StreamLine. Open one for the full picture and actions.</p>
        </div>
      </header>
      <section className="sl-panel sl-content-panel">
        <div className="sl-content-bar">
          <div className="sl-filter-tabs" role="tablist" aria-label="Filter users">
            {TABS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={status === k}
                className={status === k ? 'on' : ''}
                onClick={() => set({ status: k })}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="sl-content-tools">
            <label className="sl-content-search">
              <Search size={15} />
              <input
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Username, email, name or id"
                aria-label="Search users"
              />
            </label>
            <select
              className="sl-input sl-content-sort"
              value={sort}
              onChange={(e) => set({ sort: e.target.value })}
              aria-label="Sort users"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="reports">Most reported</option>
              <option value="followers">Most followers</option>
              <option value="streams">Most streams</option>
            </select>
          </div>
        </div>
        {isLoading ? (
          <div style={{ padding: 18 }}>
            <Skeleton height={300} radius={16} />
          </div>
        ) : !data || data.users.length === 0 ? (
          <div className="sl-content-empty">
            <p>{q ? `No users match “${q}”.` : 'No users in this view.'}</p>
          </div>
        ) : (
          <table className="sl-table sl-adm-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Status</th>
                <th className="right">Followers</th>
                <th className="right">Streams</th>
                <th className="right">Open reports</th>
                <th>Last active</th>
                <th>Joined</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => router.push(`/admin/users/${u.id}`)}
                  className="sl-adm-row"
                >
                  <td>
                    <Link
                      href={`/admin/users/${u.id}`}
                      className="sl-adm-user"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Avatar name={u.username} src={u.avatarUrl} size={34} />
                      <span>
                        <b>{u.displayName || u.username}</b>
                        <small>
                          @{u.username} · {u.email}
                        </small>
                      </span>
                    </Link>
                  </td>
                  <td>
                    <div className="sl-adm-chips">
                      {u.role !== 'USER' && (
                        <span className="sl-state sl-state-info">
                          {u.role === 'SUPER_ADMIN' ? 'Super admin' : 'Admin'}
                        </span>
                      )}
                      {u.live && <span className="sl-state sl-state-live">Live</span>}
                      {u.suspended ? (
                        <span className="sl-state sl-state-bad">
                          Suspended
                          {u.suspendedUntil
                            ? ` · until ${new Date(u.suspendedUntil).toLocaleDateString()}`
                            : ''}
                        </span>
                      ) : (
                        <span className="sl-state sl-state-ok">Active</span>
                      )}
                      {!u.emailVerified && <span className="sl-state">Unverified</span>}
                    </div>
                  </td>
                  <td className="right">{u.followers.toLocaleString()}</td>
                  <td className="right">{u.streams}</td>
                  <td className="right">
                    {u.openReports ? <span className="sl-adm-hot">{u.openReports}</span> : '—'}
                  </td>
                  <td>{ago(u.lastActiveAt)}</td>
                  <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && (
          <div className="sl-adm-pager">
            <span className="sl-muted">
              {data.total.toLocaleString()} user{data.total === 1 ? '' : 's'}
            </span>
            {pages > 1 && (
              <>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  disabled={page <= 1}
                  onClick={() => set({ page: String(page - 1) })}
                >
                  <ChevronLeft size={15} /> Previous
                </button>
                <span className="sl-muted">
                  Page {page} of {pages}
                </span>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  disabled={page >= pages}
                  onClick={() => set({ page: String(page + 1) })}
                >
                  Next <ChevronRight size={15} />
                </button>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <Suspense fallback={<Skeleton height={400} />}>
        <Users />
      </Suspense>
    </StaffOnly>
  );
}
