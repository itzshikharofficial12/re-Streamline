'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Logo } from '../Logo';
import { Icon, type IconName } from './Icon';
import { Avatar } from './ui';
import { SessionProvider, useSession } from '../../lib/session';
import { notificationHref, notificationText, useNotifications } from '../../lib/notifications';
import { useTheme } from 'next-themes';
import { Toaster, toast } from 'sonner';
import { PortalContainer } from './primitives';

type NavItem = { href: string; label: string; icon: IconName; soon?: boolean };

const NAV: { label: string; items: NavItem[] }[] = [
  {
    label: 'Watch',
    items: [
      { href: '/discover', label: 'Discover', icon: 'compass' },
      { href: '/following', label: 'Following', icon: 'heart' },
      { href: '/browse', label: 'Browse', icon: 'browse' }
    ]
  },
  {
    label: 'Creator',
    items: [
      { href: '/dashboard', label: 'Overview', icon: 'grid' },
      { href: '/studio', label: 'Studio', icon: 'cam' },
      { href: '/analytics', label: 'Analytics', icon: 'chart' },
      { href: '/recordings', label: 'Recordings', icon: 'film' },
      { href: '/moderation', label: 'Moderation', icon: 'shield' }
    ]
  },
  {
    label: 'Account',
    items: [
      { href: '/notifications', label: 'Notifications', icon: 'bell' },
      { href: '/settings', label: 'Settings', icon: 'settings' }
    ]
  }
];

const TITLES: [string, string][] = [
  ['/discover', 'Discover'],
  ['/following', 'Following'],
  ['/browse', 'Browse'],
  ['/watch', 'Watch'],
  ['/channel', 'Channel'],
  ['/dashboard', 'Overview'],
  ['/studio', 'Creator Studio'],
  ['/analytics', 'Analytics'],
  ['/recordings', 'Recordings'],
  ['/moderation', 'Moderation'],
  ['/notifications', 'Notifications'],
  ['/vod', 'Replay'],
  ['/settings', 'Settings'],
  ['/admin', 'Admin'],
  ['/forgot-password', 'Account'],
  ['/reset-password', 'Account'],
  ['/verify-email', 'Account']
];

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const { user, loading, logout } = useSession();
  const notifications = useNotifications(loading ? undefined : (user?.id ?? null));
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const theme = mounted ? resolvedTheme : undefined;
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

  // Real-time notifications ("X is live", new follower, recording ready) as toasts.
  const { toast: incoming, dismissToast } = notifications;
  useEffect(() => {
    if (!incoming) return;
    toast(notificationText(incoming), {
      action: { label: 'Open', onClick: () => router.push(notificationHref(incoming)) }
    });
    dismissToast();
  }, [incoming, dismissToast, router]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  // Cmd/Ctrl+K focuses search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const chooseTheme = (t: 'light' | 'dark') => setTheme(t);

  const search = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/browse?q=${encodeURIComponent(q)}` : '/browse');
  };

  const title = TITLES.find(([p]) => pathname.startsWith(p))?.[1] ?? 'StreamLine';
  const isActive = (href: string) =>
    pathname.startsWith(href) || (href === '/discover' && pathname.startsWith('/watch'));

  return (
    <PortalContainer.Provider value={root}>
      <div className="sl-app" ref={setRoot}>
        <div className={`sl-shell ${menuOpen ? 'menu-open' : ''}`}>
          <aside className="sl-side" aria-label="Main navigation">
            <Link href="/discover" className="sl-brand" aria-label="StreamLine home">
              <Logo variant="full" size={26} />
            </Link>
            {[
              ...NAV,
              ...(user?.role === 'ADMIN'
                ? [
                    {
                      label: 'Platform',
                      items: [{ href: '/admin', label: 'Admin', icon: 'shield' as IconName }]
                    }
                  ]
                : [])
            ].map((group) => (
              <div className="sl-nav-group" key={group.label}>
                <div className="sl-nav-label">{group.label}</div>
                {group.items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`sl-nav-item ${isActive(item.href) ? 'on' : ''}`}
                    aria-current={isActive(item.href) ? 'page' : undefined}
                  >
                    <Icon name={item.icon} />
                    {item.label}
                    {item.soon && <span className="sl-tag">Soon</span>}
                    {item.href === '/notifications' && notifications.unread > 0 && (
                      <span className="sl-count" aria-label={`${notifications.unread} unread`}>
                        {notifications.unread > 99 ? '99+' : notifications.unread}
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            ))}
            <div className="sl-side-grow" />
            {loading ? null : user ? (
              <div className="sl-user">
                <Link
                  href={`/channel/${user.username}`}
                  className="sl-row"
                  style={{ flex: 1, minWidth: 0, gap: 11, flexWrap: 'nowrap' }}
                  title="Your channel"
                >
                  <Avatar name={user.username} size={36} src={user.avatarUrl} />
                  <div style={{ minWidth: 0 }}>
                    <b>{user.displayName || user.username}</b>
                    <small>Your channel</small>
                  </div>
                </Link>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  onClick={() => void logout()}
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <Icon name="logout" size={16} />
                </button>
              </div>
            ) : (
              <div className="sl-user-actions">
                <Link href="/login" className="sl-btn sl-btn-sm" style={{ flex: 1 }}>
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="sl-btn sl-btn-sm sl-btn-primary"
                  style={{ flex: 1 }}
                >
                  Sign up
                </Link>
              </div>
            )}
          </aside>

          <div className="sl-main">
            <div className="sl-top">
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-menu-btn"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Toggle navigation"
              >
                <Icon name="menu" />
              </button>
              <h1>{title}</h1>
              <form className="sl-search" onSubmit={search} role="search">
                <Icon name="search" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search streams"
                  aria-label="Search streams"
                />
                <kbd>⌘K</kbd>
              </form>
              <div className="sl-theme" role="group" aria-label="Theme">
                <button
                  type="button"
                  className={theme === 'light' ? 'on' : ''}
                  onClick={() => chooseTheme('light')}
                  aria-label="Light theme"
                >
                  <Icon name="sun" />
                </button>
                <button
                  type="button"
                  className={theme === 'dark' ? 'on' : ''}
                  onClick={() => chooseTheme('dark')}
                  aria-label="Dark theme"
                >
                  <Icon name="moon" />
                </button>
              </div>
              <Link href="/studio" className="sl-btn sl-btn-primary">
                <Icon name="cam" />
                Go live
              </Link>
            </div>
            <main className="sl-page">{children}</main>
            <Toaster
              theme={theme === 'dark' ? 'dark' : 'light'}
              position="bottom-right"
              closeButton
              toastOptions={{ className: 'sl-layer sl-sonner' }}
            />
          </div>
        </div>
      </div>
    </PortalContainer.Provider>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <Shell>{children}</Shell>
    </SessionProvider>
  );
}
