'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Clapperboard,
  Crown,
  Flag,
  Gavel,
  LayoutDashboard,
  ScrollText,
  Search,
  Settings2,
  ShieldCheck,
  Tags,
  Users,
  Video
} from 'lucide-react';
import { isStaff } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/app/ui';
import { ProfileCard } from './ProfileCard';
import { NotificationsBell, ShellFrame, ThemeToggle, type NavGroup } from './parts';

const TITLES: [RegExp, string][] = [
  [/^\/admin$/, 'Dashboard'],
  [/^\/admin\/reports/, 'Reports'],
  [/^\/admin\/appeals/, 'Appeals'],
  [/^\/admin\/users\/.+/, 'User'],
  [/^\/admin\/users/, 'Users'],
  [/^\/admin\/streams/, 'Live streams'],
  [/^\/admin\/categories/, 'Categories'],
  [/^\/admin\/settings/, 'Platform settings'],
  [/^\/admin\/staff/, 'Staff & roles'],
  [/^\/admin\/audit/, 'Audit log']
];

/** Find any account by username, email or id, from anywhere in the console. */
function AdminSearch() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const { data } = useQuery({
    queryKey: ['admin', 'search', debounced],
    queryFn: () => api.admin.users({ q: debounced }),
    enabled: debounced.length >= 2
  });
  const results = debounced.length >= 2 ? (data?.users.slice(0, 6) ?? []) : [];
  return (
    <div className="sl-admin-search" ref={box}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!q.trim()) return;
          setOpen(false);
          router.push(`/admin/users?q=${encodeURIComponent(q.trim())}`);
        }}
      >
        <Search size={16} />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="Find a user by name, email or id"
          aria-label="Find a user"
        />
      </form>
      {open && results.length > 0 && (
        <ul className="sl-admin-search-results" role="listbox">
          {results.map((u) => (
            <li key={u.id}>
              <Link
                href={`/admin/users/${u.id}`}
                onClick={() => {
                  setOpen(false);
                  setQ('');
                }}
              >
                <Avatar name={u.username} src={u.avatarUrl} size={28} />
                <span>
                  <b>{u.username}</b>
                  <small>{u.email}</small>
                </span>
                {u.suspended && <em className="sl-state sl-state-bad">Suspended</em>}
                {u.openReports > 0 && (
                  <em className="sl-state sl-state-warn">{u.openReports} reports</em>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Admin console: platform trust & safety and operations, separate from the viewer app. */
export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const { user } = useSession();
  const staff = isStaff(user?.role);
  const superAdmin = user?.role === 'SUPER_ADMIN';
  const { data: dash } = useQuery({
    queryKey: ['admin', 'dashboard'],
    queryFn: api.admin.dashboard,
    enabled: staff,
    refetchInterval: 30_000
  });
  const groups: NavGroup[] = [
    {
      items: [
        { href: '/admin', label: 'Dashboard', icon: <LayoutDashboard size={20} />, exact: true }
      ]
    },
    {
      label: 'Trust & safety',
      items: [
        {
          href: '/admin/reports',
          label: 'Reports',
          icon: <Flag size={20} />,
          badge: dash?.queue.openReports
        },
        {
          href: '/admin/appeals',
          label: 'Appeals',
          icon: <Gavel size={20} />,
          badge: dash?.queue.pendingAppeals
        },
        { href: '/admin/users', label: 'Users', icon: <Users size={20} /> },
        { href: '/admin/streams', label: 'Live streams', icon: <Video size={20} /> }
      ]
    },
    {
      label: 'Platform',
      items: [
        { href: '/admin/categories', label: 'Categories', icon: <Tags size={20} /> },
        { href: '/admin/settings', label: 'Settings', icon: <Settings2 size={20} /> },
        ...(superAdmin
          ? [
              { href: '/admin/staff', label: 'Staff & roles', icon: <ShieldCheck size={20} /> },
              { href: '/admin/audit', label: 'Audit log', icon: <ScrollText size={20} /> }
            ]
          : [])
      ]
    }
  ];
  const title = TITLES.find(([re]) => re.test(pathname))?.[1] ?? 'Admin console';
  return (
    <ShellFrame
      home="/admin"
      badge={
        superAdmin ? (
          <span className="sl-area-badge-in" title="Super admin">
            <Crown size={11} /> Admin
          </span>
        ) : (
          'Admin'
        )
      }
      groups={groups}
      sidebarFooter={
        <div className="sl-side-account">
          <Link href="/studio" className="sl-nav-item">
            <Clapperboard size={20} />
            Creator Studio
          </Link>
          <Link href="/discover" className="sl-nav-item">
            <ArrowLeft size={20} />
            Back to StreamLine
          </Link>
          <ProfileCard />
        </div>
      }
      topLeft={
        <div className="sl-admin-top">
          <h1 className="sl-top-title">{title}</h1>
          {staff && <AdminSearch />}
        </div>
      }
      topRight={
        <>
          <ThemeToggle />
          <NotificationsBell />
        </>
      }
    >
      {children}
    </ShellFrame>
  );
}
