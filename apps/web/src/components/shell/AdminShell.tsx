'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  ArrowLeft,
  Flag,
  LayoutDashboard,
  ScrollText,
  ShieldCheck,
  Tags,
  Users,
  Video
} from 'lucide-react';
import { useSession } from '@/lib/session';
import { NotificationsBell, ShellFrame, ThemeToggle, UserMenu, type NavGroup } from './parts';

const TITLES: [RegExp, string][] = [
  [/^\/admin$/, 'Overview'],
  [/^\/admin\/reports/, 'Reports'],
  [/^\/admin\/users/, 'Users'],
  [/^\/admin\/streams/, 'Live streams'],
  [/^\/admin\/categories/, 'Categories'],
  [/^\/admin\/staff/, 'Staff & roles'],
  [/^\/admin\/audit/, 'Audit log']
];

/** Admin console: platform moderation and management, separate from the viewer app. */
export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const { user } = useSession();
  const groups: NavGroup[] = [
    {
      label: 'Moderation',
      items: [
        { href: '/admin', label: 'Overview', icon: <LayoutDashboard size={18} />, exact: true },
        { href: '/admin/reports', label: 'Reports', icon: <Flag size={18} /> },
        { href: '/admin/users', label: 'Users', icon: <Users size={18} /> },
        { href: '/admin/streams', label: 'Live streams', icon: <Video size={18} /> }
      ]
    },
    {
      label: 'Platform',
      items: [
        { href: '/admin/categories', label: 'Categories', icon: <Tags size={18} /> },
        ...(user?.role === 'SUPER_ADMIN'
          ? [
              { href: '/admin/staff', label: 'Staff & roles', icon: <ShieldCheck size={18} /> },
              { href: '/admin/audit', label: 'Audit log', icon: <ScrollText size={18} /> }
            ]
          : [])
      ]
    }
  ];
  const title = TITLES.find(([re]) => re.test(pathname))?.[1] ?? 'Admin console';
  return (
    <ShellFrame
      home="/admin"
      badge={user?.role === 'SUPER_ADMIN' ? 'Super admin' : 'Admin'}
      groups={groups}
      sidebarFooter={
        <div className="sl-side-links">
          <Link href="/discover" className="sl-nav-item">
            <ArrowLeft size={18} />
            Back to StreamLine
          </Link>
        </div>
      }
      topLeft={<h1 className="sl-top-title">{title}</h1>}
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
