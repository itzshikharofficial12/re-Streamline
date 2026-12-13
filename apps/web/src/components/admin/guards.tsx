'use client';

import type { ReactNode } from 'react';
import { isStaff } from '@streamline/types';
import { useRequireSession } from '@/lib/session';
import { EmptyState } from '@/components/app/ui';
import { PageSkeleton } from '@/components/app/primitives';

/** Renders children only for staff (or only super admins with `superOnly`). */
export function StaffOnly({ superOnly, children }: { superOnly?: boolean; children: ReactNode }) {
  const { user } = useRequireSession();
  if (!user) return <PageSkeleton cards={0} />;
  const allowed = superOnly ? user.role === 'SUPER_ADMIN' : isStaff(user.role);
  if (!allowed)
    return (
      <div className="sl-card">
        <EmptyState title={superOnly ? 'Super admins only' : 'Admins only'}>
          You do not have access to this page.
        </EmptyState>
      </div>
    );
  return <>{children}</>;
}
