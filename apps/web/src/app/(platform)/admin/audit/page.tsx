'use client';

import { useQuery } from '@tanstack/react-query';
import type { AuditEntryDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { EmptyState } from '@/components/app/ui';
import { Skeleton } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';

const ROLE: Record<string, string> = { USER: 'user', ADMIN: 'admin', SUPER_ADMIN: 'super admin' };

/** Plain-language description of an audit entry. */
function describe(e: AuditEntryDTO): string {
  const t = e.targetLabel ?? e.targetId ?? '';
  const d = e.details ?? {};
  switch (e.action) {
    case 'user.suspend':
      return `suspended ${t}`;
    case 'user.unsuspend':
      return `unsuspended ${t}`;
    case 'stream.end':
      return `force-ended “${t}”${d.creator ? ` by ${String(d.creator)}` : ''}`;
    case 'report.resolve':
      return 'resolved a report';
    case 'report.dismiss':
      return 'dismissed a report';
    case 'staff.invite':
      return `invited ${t} as ${ROLE[String(d.role)] ?? String(d.role)}`;
    case 'staff.invite.cancel':
      return `cancelled the invite for ${t}`;
    case 'staff.role':
      return String(d.to) === 'USER'
        ? `removed ${t} from staff`
        : `changed ${t} from ${ROLE[String(d.from)]} to ${ROLE[String(d.to)]}`;
    case 'category.create':
      return `created category “${t}”`;
    case 'category.update':
      return `renamed category “${String(d.from ?? '')}” to “${t}”`;
    case 'category.delete':
      return `deleted category “${t}”`;
    default:
      return `${e.action} ${t}`;
  }
}

function Audit() {
  const { data, isLoading } = useQuery({ queryKey: ['admin', 'audit'], queryFn: api.admin.audit });
  return (
    <>
      <div className="sl-page-head">
        <div>
          <h2>Audit log</h2>
          <p>Every action taken in the admin console, newest first.</p>
        </div>
      </div>
      <div className="sl-card">
        {isLoading ? (
          <div className="sl-card-body" style={{ display: 'grid', gap: 10 }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} height={36} radius={8} />
            ))}
          </div>
        ) : !data?.length ? (
          <EmptyState title="Nothing yet">Admin actions will be listed here.</EmptyState>
        ) : (
          <table className="sl-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>What</th>
              </tr>
            </thead>
            <tbody>
              {data.map((e) => (
                <tr key={e.id}>
                  <td className="sl-muted" style={{ whiteSpace: 'nowrap' }}>
                    {new Date(e.createdAt).toLocaleString()}
                  </td>
                  <td style={{ fontWeight: 500 }}>{e.actorName}</td>
                  <td>{describe(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

export default function AuditPage() {
  return (
    <StaffOnly superOnly>
      <Audit />
    </StaffOnly>
  );
}
