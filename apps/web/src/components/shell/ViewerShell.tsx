'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronRight,
  Clapperboard,
  Compass,
  Heart,
  LayoutList,
  Radio,
  Search,
  Settings,
  Shield
} from 'lucide-react';
import { isStaff } from '@streamline/types';
import { categoryMeta } from '@/lib/categories';
import { Tip } from '@/components/app/primitives';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/app/ui';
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
      { href: '/discover', label: 'Discover', icon: <Compass size={20} />, match: /^\/watch\// },
      { href: '/following', label: 'Following', icon: <Heart size={20} /> },
      { href: '/browse', label: 'Browse', icon: <LayoutList size={20} />, exact: true }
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
        placeholder="Search streams, channels, tags"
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

function CategoryNav() {
  const params = useSearchParams();
  const pathname = usePathname();
  const active = pathname === '/browse' ? params?.get('category') : null;
  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: api.streams.categories,
    staleTime: 300_000
  });
  const { data: live } = useLiveStreams();
  if (!categories?.length) return null;
  const counts = new Map<string, number>();
  for (const s of live ?? [])
    if (s.category) counts.set(s.category.slug, (counts.get(s.category.slug) ?? 0) + 1);
  return (
    <nav className="sl-nav-group" aria-label="Categories">
      <div className="sl-nav-label">Categories</div>
      {categories.map((c) => {
        const { icon: CatIcon, tint } = categoryMeta(c.slug);
        const n = counts.get(c.slug) ?? 0;
        return (
          <Link
            key={c.id}
            href={`/browse?category=${c.slug}`}
            className={`sl-nav-item sl-cat-item ${active === c.slug ? 'on' : ''}`}
          >
            <span
              className="sl-cat-ic"
              style={{ color: tint, background: `color-mix(in srgb, ${tint} 14%, transparent)` }}
            >
              <CatIcon size={15} />
            </span>
            {c.name}
            {n > 0 && (
              <span className="sl-live-count" aria-label={`${n} live`}>
                {n}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** Followed channels, live ones first (Twitch-style). Hidden until you follow someone. */
function FollowedChannels() {
  const { user } = useSession();
  const { data } = useQuery({
    queryKey: ['following', user?.id],
    queryFn: api.users.following,
    enabled: !!user,
    refetchInterval: 60_000
  });
  if (!user || !data?.length) return null;
  const list = [...data].sort((a, b) => Number(!!b.liveStream) - Number(!!a.liveStream));
  return (
    <div className="sl-nav-group">
      <div className="sl-nav-label">Followed channels</div>
      {list.slice(0, 8).map((c) => (
        <Link
          key={c.username}
          href={c.liveStream ? `/watch/${c.liveStream.id}` : `/channel/${c.username}`}
          className="sl-chan"
          title={c.liveStream ? `${c.username} — ${c.liveStream.title}` : c.username}
        >
          <span className={`sl-chan-av ${c.liveStream ? 'live' : ''}`}>
            <Avatar name={c.username} size={26} />
          </span>
          <span className="sl-chan-meta">
            <b>{c.username}</b>
            <small>{c.liveStream ? c.liveStream.title : 'Offline'}</small>
          </span>
          {c.liveStream && <span className="sl-live-dot" aria-label="Live" />}
        </Link>
      ))}
    </div>
  );
}

/** Bottom of the sidebar: Creator Studio card, admin link and the profile row (or sign-up). */
function SidebarFooter() {
  const { user, loading } = useSession();
  if (loading) return null;
  if (!user) {
    return (
      <div className="sl-side-foot">
        <div className="sl-studio-card guest">
          <span className="sl-studio-ic">
            <Radio size={18} />
          </span>
          <b>Stream on StreamLine</b>
          <span>Go live from your browser in seconds. No software needed.</span>
        </div>
        <div className="sl-row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <Link href="/login" className="sl-btn sl-btn-sm" style={{ flex: 1 }}>
            Log in
          </Link>
          <Link href="/signup" className="sl-btn sl-btn-sm sl-btn-primary" style={{ flex: 1 }}>
            Sign up
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="sl-side-foot">
      <Link href="/studio" className="sl-studio-card">
        <span className="sl-studio-ic">
          <Clapperboard size={18} />
        </span>
        <span className="sl-studio-text">
          <b>Creator Studio</b>
          <span>Go live, analytics, recordings</span>
        </span>
        <ChevronRight size={16} className="sl-studio-arrow" />
      </Link>
      {isStaff(user.role) && (
        <Link href="/admin" className="sl-nav-item sl-admin-link">
          <Shield size={18} />
          Admin console
          <span className="sl-mini-badge">{user.role === 'SUPER_ADMIN' ? 'Super' : 'Staff'}</span>
        </Link>
      )}
      <div className="sl-profile">
        <Link href={`/channel/${user.username}`} className="sl-profile-main" title="Your channel">
          <Avatar name={user.username} size={36} src={user.avatarUrl} />
          <span>
            <b>{user.displayName || user.username}</b>
            <small>@{user.username}</small>
          </span>
        </Link>
        <Tip label="Settings">
          <Link href="/settings" className="sl-icon-btn" aria-label="Settings">
            <Settings size={18} />
          </Link>
        </Tip>
      </div>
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
        <Suspense fallback={null}>
          <FollowedChannels />
          <CategoryNav />
        </Suspense>
      }
      sidebarFooter={<SidebarFooter />}
      topLeft={
        <Suspense fallback={<div className="sl-search" />}>
          <SearchBox />
        </Suspense>
      }
      topRight={
        <>
          {user && <GoLiveButton />}
          <ThemeToggle />
          {user && <NotificationsBell />}
          {/* On desktop the profile lives in the sidebar; the avatar menu is for small screens. */}
          <span className="sl-only-compact">
            <UserMenu />
          </span>
        </>
      }
    >
      {children}
    </ShellFrame>
  );
}
