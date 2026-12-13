'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  Clapperboard,
  Compass,
  Heart,
  Home,
  Play,
  Search,
  Settings,
  LogOut,
  Shield
} from 'lucide-react';
import { isStaff } from '@streamline/types';
import { categoryMeta } from '@/lib/categories';
import { Menu, MenuItem, MenuSeparator, Tip } from '@/components/app/primitives';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar, formatDuration, thumbStyle } from '@/components/app/ui';
import {
  GoLiveButton,
  NotificationsBell,
  ShellFrame,
  ThemeToggle,
  UserMenu,
  type NavGroup
} from './parts';

const GROUPS: NavGroup[] = [
  {
    items: [
      { href: '/discover', label: 'Home', icon: <Home size={21} />, match: /^\/watch\// },
      { href: '/browse', label: 'Explore', icon: <Compass size={21} /> },
      { href: '/following', label: 'Following', icon: <Heart size={21} /> }
    ]
  }
];

function SearchBox() {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(params?.get('q') ?? '');
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '');
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    router.push(term ? `/browse?q=${encodeURIComponent(term)}` : '/browse');
  };

  return (
    <form className="sl-search" onSubmit={submit} role="search">
      <Search size={16} className="sl-icon" />
      <input
        ref={ref}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search"
        aria-label="Search streams"
      />
      <kbd>⌘K</kbd>
    </form>
  );
}

/** Live streams, shared by the sidebar (category counts) and Discover (same query key). */
export function useLiveStreams() {
  return useQuery({
    queryKey: ['streams', 'live'],
    queryFn: async () => (await api.streams.list({ status: 'LIVE', limit: 50 })).streams,
    refetchInterval: 15_000
  });
}

/** "All ▾" category picker next to the search bar. */
function CategoryMenu() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: api.streams.categories,
    staleTime: 300_000
  });
  const current = categories?.find((c) => c.slug === params?.get('category'));
  return (
    <Menu
      align="start"
      width={220}
      trigger={
        <button type="button" className="sl-pill-select" aria-label="Choose a category">
          {current?.name ?? 'All'}
          <ChevronDown size={16} />
        </button>
      }
    >
      <MenuItem onSelect={() => router.push('/browse')}>All categories</MenuItem>
      <MenuSeparator />
      {(categories ?? []).map((c) => {
        const { icon: CatIcon, tint } = categoryMeta(c.slug);
        return (
          <MenuItem
            key={c.id}
            icon={<CatIcon size={16} style={{ color: tint }} />}
            onSelect={() => router.push(`/browse?category=${c.slug}`)}
          >
            {c.name}
          </MenuItem>
        );
      })}
    </Menu>
  );
}

/** Followed channels, live ones first. Hidden until you follow someone. */
function FollowedChannels() {
  const { user } = useSession();
  // Collapsible; the choice is remembered on this device.
  const [open, setOpen] = useState(true);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    if (window.localStorage.getItem('sl-following-open') === '0') setOpen(false);
  }, []);
  const toggle = (next: boolean) => {
    setOpen(next);
    window.localStorage.setItem('sl-following-open', next ? '1' : '0');
  };
  const { data } = useQuery({
    queryKey: ['following', user?.id],
    queryFn: api.users.following,
    enabled: !!user,
    refetchInterval: 60_000
  });
  if (!user || !data?.length) return null;
  const list = [...data].sort((a, b) => Number(!!b.liveStream) - Number(!!a.liveStream));
  const liveCount = list.filter((c) => c.liveStream).length;
  const shown = showAll ? list : list.slice(0, 5);
  return (
    <div className="sl-side-section">
      <button
        type="button"
        className="sl-side-toggle"
        onClick={() => toggle(!open)}
        aria-expanded={open}
        aria-controls="sl-following-list"
      >
        <span>Following</span>
        {!open && liveCount > 0 && <span className="sl-live-count">{liveCount}</span>}
        <span className="sl-side-toggle-meta">{list.length}</span>
        <ChevronDown size={16} className={`sl-chevron ${open ? 'open' : ''}`} />
      </button>
      {open && (
        <div id="sl-following-list">
          {shown.map((c) => (
            <Link
              key={c.username}
              href={c.liveStream ? `/watch/${c.liveStream.id}` : `/channel/${c.username}`}
              className="sl-chan"
              title={c.liveStream ? `${c.username} — ${c.liveStream.title}` : c.username}
            >
              <span className={`sl-chan-av ${c.liveStream ? 'live' : ''}`}>
                <Avatar name={c.username} size={28} />
              </span>
              <span className="sl-chan-meta">
                <b>{c.username}</b>
                <small>{c.liveStream ? c.liveStream.title : 'Offline'}</small>
              </span>
              {c.liveStream && <span className="sl-live-dot" aria-label="Live" />}
            </Link>
          ))}
          {list.length > 5 && (
            <button type="button" className="sl-side-more" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Show less' : `Show ${list.length - 5} more`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Creator Studio entry, set apart from the watch navigation. */
function CreatorStudioNav() {
  const { user, loading } = useSession();
  if (loading || !user) return null;
  return (
    <nav className="sl-nav-group" aria-label="Create">
      <Link href="/studio" className="sl-nav-item sl-nav-special">
        <Clapperboard size={21} />
        Creator Studio
        <span className="sl-tag-accent">Create</span>
      </Link>
    </nav>
  );
}

/** Bottom of the sidebar: latest replays with play buttons (like "continue watching"). */
function SidebarReplays() {
  const { user, loading, logout } = useSession();
  const pathname = usePathname() ?? '';
  const { data } = useQuery({
    queryKey: ['recordings', 'recent'],
    queryFn: async () => (await api.recordings.list({ limit: 9 })).recordings,
    refetchInterval: 60_000
  });
  if (loading) return null;
  const list = (data ?? []).slice(0, 2);
  return (
    <div className="sl-side-foot">
      {list.length > 0 && (
        <div className="sl-side-section">
          <div className="sl-side-title">Recent replays</div>
          {list.map((r) => (
            <Link key={r.id} href={`/vod/${r.id}`} className="sl-mini-replay">
              <span className="sl-mini-thumb" style={thumbStyle(r.id)}>
                {r.thumbnailUrl && <img src={r.thumbnailUrl} alt="" loading="lazy" />}
              </span>
              <span className="sl-mini-meta">
                <b>{r.title}</b>
                <small>
                  {r.creator.username} · {formatDuration(r.durationSeconds)}
                </small>
              </span>
              <span className="sl-mini-play" aria-hidden="true">
                <Play size={12} fill="currentColor" />
              </span>
            </Link>
          ))}
        </div>
      )}
      {user && (
        <div className="sl-side-account">
          <Link
            href="/settings"
            className={`sl-nav-item ${pathname.startsWith('/settings') ? 'on' : ''}`}
          >
            <Settings size={21} />
            Settings
          </Link>
          <div className="sl-profile-card">
            <Link
              href={`/channel/${user.username}`}
              className="sl-profile-main"
              title="Your channel"
            >
              <Avatar name={user.username} size={38} src={user.avatarUrl} />
              <span>
                <b>{user.displayName || user.username}</b>
                <small>@{user.username}</small>
              </span>
            </Link>
            <Tip label="Sign out">
              <button
                type="button"
                className="sl-icon-btn sl-signout"
                onClick={() => void logout()}
                aria-label="Sign out"
              >
                <LogOut size={18} />
              </button>
            </Tip>
          </div>
        </div>
      )}
      {!user && (
        <div className="sl-side-guest">
          <b>Join StreamLine</b>
          <span>Follow channels, chat live and go live from your browser.</span>
          <div className="sl-row" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <Link href="/login" className="sl-btn sl-btn-sm" style={{ flex: 1 }}>
              Log in
            </Link>
            <Link href="/signup" className="sl-btn sl-btn-sm sl-btn-primary" style={{ flex: 1 }}>
              Sign up
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

/** Viewer app: watching-first navigation; creator tools live in Creator Studio. */
export function ViewerShell({ children }: { children: ReactNode }) {
  const { user } = useSession();
  return (
    <ShellFrame
      home="/discover"
      groups={GROUPS}
      sidebarExtra={
        <>
          <FollowedChannels />
          <CreatorStudioNav />
        </>
      }
      sidebarFooter={<SidebarReplays />}
      topLeft={
        <Suspense fallback={<div className="sl-search" />}>
          <div className="sl-top-search">
            <CategoryMenu />
            <SearchBox />
          </div>
        </Suspense>
      }
      topRight={
        <>
          {user && isStaff(user.role) && (
            <Link href="/admin" className="sl-admin-badge">
              <Shield size={15} />
              Admin console
            </Link>
          )}
          {user && <GoLiveButton />}
          <ThemeToggle />
          {user && <NotificationsBell />}
          {!user && <UserMenu />}
        </>
      }
    >
      {children}
    </ShellFrame>
  );
}
