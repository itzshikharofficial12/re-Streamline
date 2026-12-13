'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowLeft, LayoutDashboard } from 'lucide-react';
import { NotificationsBell, ShellFrame, ThemeToggle, UserMenu, type NavGroup } from './parts';

const GROUPS: NavGroup[] = [
  {
    label: 'Platform',
    items: [{ href: '/admin', label: 'Overview', icon: <LayoutDashboard size={18} /> }]
  }
];

/** Admin console: platform moderation and management, separate from the viewer app. */
export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <ShellFrame
      home="/admin"
      badge="Admin"
      groups={GROUPS}
      sidebarFooter={
        <div className="sl-side-links">
          <Link href="/discover" className="sl-nav-item">
            <ArrowLeft size={18} />
            Back to StreamLine
          </Link>
        </div>
      }
      topLeft={<h1 className="sl-top-title">Admin console</h1>}
      topRight={
        <>
          <ThemeToggle />
          <NotificationsBell />
          <UserMenu />
        </>
      }
    >
      {children}
    </ShellFrame>
  );
}
