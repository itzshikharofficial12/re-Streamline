'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Compass, Heart, LayoutList, Search } from 'lucide-react';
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
      { href: '/discover', label: 'Discover', icon: <Compass size={18} />, match: /^\/watch\// },
      { href: '/following', label: 'Following', icon: <Heart size={18} /> },
      { href: '/browse', label: 'Browse', icon: <LayoutList size={18} /> }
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

/** Followed channels in the sidebar, live ones first (Twitch-style). */
function FollowedChannels() {
  const { user, loading } = useSession();
  const { data } = useQuery({
    queryKey: ['following', user?.id],
    queryFn: api.users.following,
    enabled: !!user,
    refetchInterval: 60_000
  });

  if (loading) return null;
  if (!user) {
    return (
      <div className="sl-side-cta">
        <b>Follow your favourite channels</b>
        <span>See who&apos;s live and get notified when they go live.</span>
        <Link href="/signup" className="sl-btn sl-btn-sm sl-btn-primary">
          Create account
        </Link>
      </div>
    );
  }
  const list = [...(data ?? [])].sort((a, b) => Number(!!b.liveStream) - Number(!!a.liveStream));
  return (
    <div className="sl-nav-group">
      <div className="sl-nav-label">Followed channels</div>
      {list.length === 0 ? (
        <div className="sl-side-empty">Channels you follow appear here.</div>
      ) : (
        list.slice(0, 12).map((c) => (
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
        ))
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
      sidebarExtra={<FollowedChannels />}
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
          <UserMenu />
        </>
      }
    >
      {children}
    </ShellFrame>
  );
}
