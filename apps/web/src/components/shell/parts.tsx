'use client';

import Link from 'next/link';
import { PlatformBanner } from './PlatformBanner';
import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Bell,
  Clapperboard,
  LogIn,
  LogOut,
  Moon,
  Settings2,
  Shield,
  Sun,
  UserRound,
  Video
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { Avatar } from '@/components/app/ui';
import { Menu, MenuItem, MenuLabel, MenuSeparator, Tip } from '@/components/app/primitives';
import { useSession } from '@/lib/session';
import { isStaff } from '@streamline/types';
import { useUnreadCount } from './PlatformRoot';

export type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  badge?: number;
  /** Only active on exactly this path. */
  exact?: boolean;
  /** Extra paths that should mark this item active. */
  match?: RegExp;
};
export type NavGroup = { label?: string; items: NavItem[] };

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === 'dark';
  return (
    <Tip label={dark ? 'Light theme' : 'Dark theme'}>
      <button
        type="button"
        className="sl-icon-btn sl-top-btn"
        onClick={() => setTheme(dark ? 'light' : 'dark')}
        aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      >
        {mounted ? dark ? <Sun size={18} /> : <Moon size={18} /> : <Moon size={18} />}
      </button>
    </Tip>
  );
}

export function NotificationsBell() {
  const unread = useUnreadCount();
  return (
    <Tip label="Notifications">
      <Link
        href="/notifications"
        className="sl-icon-btn sl-top-btn sl-bell"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      >
        <Bell size={18} />
        {unread > 0 && <span className="sl-bell-dot">{unread > 99 ? '99+' : unread}</span>}
      </Link>
    </Tip>
  );
}

/** Avatar dropdown: the bridge between the viewer app, Creator Studio and Admin console. */
export function UserMenu() {
  const { user, loading, logout } = useSession();
  if (loading) return <span className="sl-avatar-ph" aria-hidden="true" />;
  if (!user) {
    return (
      <div className="sl-row" style={{ gap: 8, flexWrap: 'nowrap' }}>
        <Link href="/login" className="sl-btn sl-btn-sm">
          <LogIn size={15} />
          Log in
        </Link>
        <Link href="/signup" className="sl-btn sl-btn-sm sl-btn-primary">
          Sign up
        </Link>
      </div>
    );
  }
  return (
    <Menu
      width={240}
      trigger={
        <button type="button" className="sl-avatar-btn" aria-label="Account menu">
          <Avatar name={user.username} size={34} src={user.avatarUrl} />
        </button>
      }
    >
      <MenuLabel>
        <span className="sl-menu-who">
          <b>{user.displayName || user.username}</b>
          <span>@{user.username}</span>
        </span>
      </MenuLabel>
      <MenuSeparator />
      <MenuItem href={`/channel/${user.username}`} icon={<UserRound size={16} />}>
        Your channel
      </MenuItem>
      <MenuItem href="/studio" icon={<Clapperboard size={16} />}>
        Creator Studio
      </MenuItem>
      {isStaff(user.role) && (
        <MenuItem href="/admin" icon={<Shield size={16} />}>
          Admin console
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuItem href="/settings" icon={<Settings2 size={16} />}>
        Settings
      </MenuItem>
      <MenuItem onSelect={() => void logout()} icon={<LogOut size={16} />}>
        Sign out
      </MenuItem>
    </Menu>
  );
}

export function GoLiveButton({ label = 'Go live' }: { label?: string }) {
  return (
    <Link href="/studio/streams" className="sl-btn sl-btn-primary">
      <Video size={16} />
      <span className="sl-hide-sm">{label}</span>
    </Link>
  );
}

/** Generic sidebar + main layout used by all three areas. */
export function ShellFrame({
  home,
  badge,
  groups,
  sidebarExtra,
  sidebarFooter,
  topLeft,
  topRight,
  children
}: {
  home: string;
  badge?: ReactNode;
  groups: NavGroup[];
  sidebarExtra?: ReactNode;
  sidebarFooter?: ReactNode;
  topLeft?: ReactNode;
  topRight: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? '';
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  const active = (it: NavItem) =>
    (it.match?.test(pathname) ?? false) ||
    (it.exact ? pathname === it.href : pathname === it.href || pathname.startsWith(`${it.href}/`));

  return (
    <div className={`sl-shell ${menuOpen ? 'menu-open' : ''}`}>
      <aside className="sl-side" aria-label="Main navigation">
        <Link href={home} className="sl-brand" aria-label="StreamLine home">
          <Logo variant="full" size={26} />
          {badge && <span className="sl-area-badge">{badge}</span>}
        </Link>
        {groups.map((g, i) => (
          <nav className="sl-nav-group" key={g.label ?? i} aria-label={g.label}>
            {g.label && <div className="sl-nav-label">{g.label}</div>}
            {g.items.map((it) => (
              <Link
                key={it.href}
                href={it.href}
                className={`sl-nav-item ${active(it) ? 'on' : ''}`}
                aria-current={active(it) ? 'page' : undefined}
              >
                {it.icon}
                {it.label}
                {!!it.badge && <span className="sl-count">{it.badge > 99 ? '99+' : it.badge}</span>}
              </Link>
            ))}
          </nav>
        ))}
        {sidebarExtra}
        <div className="sl-side-grow" />
        {sidebarFooter}
      </aside>
      <div className="sl-main">
        <header className="sl-top">
          <button
            type="button"
            className="sl-btn sl-btn-sm sl-menu-btn"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Toggle navigation"
            aria-expanded={menuOpen}
          >
            <span aria-hidden="true">☰</span>
          </button>
          {topLeft}
          <div className="sl-top-right">{topRight}</div>
        </header>
        <main className="sl-page" id="main">
          <PlatformBanner />
          {children}
        </main>
      </div>
      {menuOpen && (
        <button
          type="button"
          className="sl-side-scrim"
          aria-label="Close navigation"
          onClick={() => setMenuOpen(false)}
        />
      )}
    </div>
  );
}
