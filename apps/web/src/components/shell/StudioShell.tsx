'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  ArrowLeft,
  ChartNoAxesColumn,
  Clapperboard,
  LayoutDashboard,
  ShieldCheck,
  UserRound,
  Video
} from 'lucide-react';
import { useSession } from '@/lib/session';
import {
  GoLiveButton,
  NotificationsBell,
  ShellFrame,
  ThemeToggle,
  UserMenu,
  type NavGroup
} from './parts';

const UUID = /^\/studio\/[0-9a-f-]{36}$/;

const GROUPS: NavGroup[] = [
  {
    items: [
      { href: '/studio', label: 'Dashboard', icon: <LayoutDashboard size={18} />, exact: true },
      { href: '/studio/streams', label: 'Streams', icon: <Video size={18} />, match: UUID },
      { href: '/studio/analytics', label: 'Analytics', icon: <ChartNoAxesColumn size={18} /> },
      { href: '/studio/recordings', label: 'Recordings', icon: <Clapperboard size={18} /> },
      { href: '/studio/moderation', label: 'Moderation', icon: <ShieldCheck size={18} /> }
    ]
  }
];

const TITLES: [RegExp, string][] = [
  [/^\/studio$/, 'Dashboard'],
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
        <div className="sl-side-links">
          {user && (
            <Link href={`/channel/${user.username}`} className="sl-nav-item">
              <UserRound size={18} />
              View your channel
            </Link>
          )}
          <Link href="/discover" className="sl-nav-item">
            <ArrowLeft size={18} />
            Back to StreamLine
          </Link>
        </div>
      }
      topLeft={<h1 className="sl-top-title">{title}</h1>}
      topRight={
        <>
          {!UUID.test(pathname) && <GoLiveButton />}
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
