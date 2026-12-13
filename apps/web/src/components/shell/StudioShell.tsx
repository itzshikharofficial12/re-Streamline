'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  ArrowLeft,
  ChartNoAxesColumn,
  Clapperboard,
  LayoutDashboard,
  Shield,
  ShieldCheck,
  Video
} from 'lucide-react';
import { isStaff } from '@streamline/types';
import { ProfileCard } from './ProfileCard';
import { useSession } from '@/lib/session';
import { GoLiveButton, NotificationsBell, ShellFrame, ThemeToggle, type NavGroup } from './parts';

const UUID = /^\/studio\/[0-9a-f-]{36}$/;

const GROUPS: NavGroup[] = [
  {
    items: [
      { href: '/studio', label: 'Dashboard', icon: <LayoutDashboard size={21} />, exact: true },
      { href: '/studio/streams', label: 'Streams', icon: <Video size={21} />, match: UUID },
      { href: '/studio/analytics', label: 'Analytics', icon: <ChartNoAxesColumn size={21} /> },
      { href: '/studio/recordings', label: 'Recordings', icon: <Clapperboard size={21} /> },
      { href: '/studio/moderation', label: 'Moderation', icon: <ShieldCheck size={21} /> }
    ]
  }
];

const TITLES: [RegExp, string][] = [
  [/^\/studio$/, 'Dashboard'],
  [/^\/studio\/streams\/new/, 'Create stream'],
  [/^\/studio\/streams\/[^/]+\/edit/, 'Edit stream'],
  [/^\/studio\/streams/, 'Streams'],
  [UUID, 'Stream manager'],
  [/^\/studio\/analytics\/.+/, 'Stream analytics'],
  [/^\/studio\/analytics/, 'Analytics'],
  [/^\/studio\/recordings/, 'Recordings'],
  [/^\/studio\/moderation/, 'Moderation']
];

/** Creator Studio: its own navigation for everything about running a channel. */
export function StudioShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const { user } = useSession();
  const title = TITLES.find(([re]) => re.test(pathname))?.[1] ?? 'Creator Studio';
  return (
    <ShellFrame
      home="/studio"
      badge="Studio"
      groups={GROUPS}
      sidebarFooter={
        <div className="sl-side-account">
          <Link href="/discover" className="sl-nav-item">
            <ArrowLeft size={21} />
            Back to StreamLine
          </Link>
          <ProfileCard />
        </div>
      }
      topLeft={<h1 className="sl-top-title">{title}</h1>}
      topRight={
        <>
          {user && isStaff(user.role) && (
            <Link href="/admin" className="sl-admin-badge">
              <Shield size={15} />
              Admin console
            </Link>
          )}
          {!UUID.test(pathname) && <GoLiveButton />}
          <ThemeToggle />
          <NotificationsBell />
        </>
      }
    >
      {children}
    </ShellFrame>
  );
}
