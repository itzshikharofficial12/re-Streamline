'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellOff,
  CalendarDays,
  Clapperboard,
  Clock,
  ExternalLink,
  Eye,
  Flag,
  Heart,
  Lock,
  MoreHorizontal,
  Pencil,
  Radio,
  Search,
  Share2,
  ShieldCheck,
  ThumbsUp,
  UserX,
  Users,
  Video
} from 'lucide-react';
import type { ChannelProfile, RecordingDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import {
  Avatar,
  EmptyState,
  RecordingCard,
  ThumbImage,
  formatDuration,
  formatViewers,
  thumbStyle
} from '@/components/app/ui';
import { FollowButton } from '@/components/app/FollowButton';
import { scheduleLabel } from '@/components/app/StreamNotices';
import { ReportDialog } from '@/components/app/ReportDialog';
import {
  CardGridSkeleton,
  Menu,
  MenuItem,
  MenuSeparator,
  Skeleton,
  toast,
  useConfirm
} from '@/components/app/primitives';

type Tab = 'home' | 'replays' | 'upcoming' | 'liked' | 'about';
type Sort = 'latest' | 'popular' | 'oldest';

const hours = (s: number) => {
  const h = s / 3600;
  return h >= 10
    ? `${Math.round(h)} h`
    : h >= 1
      ? `${h.toFixed(1)} h`
      : `${Math.round(s / 60)} min`;
};

function Hero({ channel, latest }: { channel: ChannelProfile; latest: RecordingDTO | undefined }) {
  const live = channel.liveStream;
  if (live) {
    return (
      <Link href={`/watch/${live.id}`} className="sl-ch-hero live">
        <span className="sl-ch-hero-thumb sl-thumb" style={thumbStyle(live.id)}>
          <ThumbImage src={live.thumbnailUrl} live />
          <span className="sl-ch-hero-badges">
            <span className="sl-badge sl-badge-live">Live</span>
            <span className="sl-badge sl-badge-dark">
              <Eye size={12} /> {formatViewers(live.viewerCount)} watching
            </span>
          </span>
        </span>
        <span className="sl-ch-hero-info">
          <small className="sl-ch-hero-kicker">
            <Radio size={14} /> Live now
          </small>
          <b>{live.title}</b>
          <span className="sl-muted">
            {live.category ? `${live.category.name} · ` : ''}
            {live.startedAt
              ? `started ${new Date(live.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : ''}
          </span>
          {live.description && <p>{live.description}</p>}
          <span className="sl-btn sl-btn-primary">Watch live</span>
        </span>
      </Link>
    );
  }
  if (!latest) return null;
  return (
    <Link href={`/vod/${latest.id}`} className="sl-ch-hero">
      <span className="sl-ch-hero-thumb sl-thumb" style={thumbStyle(latest.streamId)}>
        <ThumbImage src={latest.thumbnailUrl} />
        <span className="sl-thumb-bl">{formatDuration(latest.durationSeconds)}</span>
      </span>
      <span className="sl-ch-hero-info">
        <small className="sl-ch-hero-kicker">
          <Clapperboard size={14} /> Latest replay
        </small>
        <b>{latest.title}</b>
        <span className="sl-muted">
          {formatViewers(latest.viewCount)} views ·{' '}
          {new Date(latest.startedAt).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric'
          })}
          {latest.category ? ` · ${latest.category.name}` : ''}
        </span>
        {latest.description && <p>{latest.description}</p>}
        <span className="sl-btn">Watch replay</span>
      </span>
    </Link>
  );
}

function Shelf({
  title,
  items,
  onAll
}: {
  title: string;
  items: RecordingDTO[];
  onAll?: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="sl-ch-shelf">
      <div className="sl-section-head">
        <h2>{title}</h2>
        {onAll && (
          <button type="button" className="sl-panel-link" onClick={onAll}>
            See all
          </button>
        )}
      </div>
      <div className="sl-vgrid">
        {items.map((r) => (
          <RecordingCard key={r.id} recording={r} hideCreator />
        ))}
      </div>
    </section>
  );
}

function UpcomingList({ channel }: { channel: ChannelProfile }) {
  return (
    <div className="sl-upcoming-cards">
      {channel.upcoming.map((u) => {
        const d = new Date(u.scheduledFor!);
        return (
          <Link key={u.id} href={`/watch/${u.id}`} className="sl-upcoming-card">
            <span className="sl-upcoming-date">
              <b>{d.getDate()}</b>
              {d.toLocaleDateString(undefined, { month: 'short' })}
            </span>
            <span className="sl-upcoming-text">
              <b>{u.title}</b>
              <small>
                {scheduleLabel(u.scheduledFor!)}
                {u.category ? ` · ${u.category.name}` : ''}
                {u.isMature ? ' · 18+' : ''}
              </small>
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function ReplaysTab({ username }: { username: string }) {
  const [sort, setSort] = useState<Sort>('latest');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [limit, setLimit] = useState(24);
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isLoading } = useQuery({
    queryKey: ['channel', username, 'replays', sort, term, limit],
    queryFn: () => api.recordings.list({ creator: username, sort, q: term || undefined, limit })
  });
  return (
    <>
      <div className="sl-ch-toolbar">
        <div className="sl-filter-tabs" role="tablist" aria-label="Sort replays">
          {(
            [
              ['latest', 'Latest'],
              ['popular', 'Popular'],
              ['oldest', 'Oldest']
            ] as [Sort, string][]
          ).map(([v, l]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={sort === v}
              className={sort === v ? 'on' : ''}
              onClick={() => setSort(v)}
            >
              {l}
            </button>
          ))}
        </div>
        <label className="sl-content-search">
          <Search size={15} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search this channel"
            aria-label="Search this channel's replays"
          />
        </label>
      </div>
      {isLoading ? (
        <CardGridSkeleton count={8} />
      ) : !data || data.recordings.length === 0 ? (
        <EmptyState title={term ? `No replays match “${term}”.` : 'No replays yet.'} />
      ) : (
        <>
          <div className="sl-vgrid">
            {data.recordings.map((r) => (
              <RecordingCard key={r.id} recording={r} hideCreator />
            ))}
          </div>
          {data.total > data.recordings.length && (
            <button
              type="button"
              className="sl-btn sl-ch-more"
              onClick={() => setLimit((l) => Math.min(l + 24, 50))}
            >
              Show more
            </button>
          )}
        </>
      )}
    </>
  );
}

function LikedTab({ channel }: { channel: ChannelProfile }) {
  const { data, isLoading } = useQuery({
    queryKey: ['channel', channel.username, 'likes'],
    queryFn: () => api.users.likes(channel.username, 48)
  });
  return (
    <>
      {channel.isSelf && (
        <div className="sl-ch-note">
          <Lock size={15} />
          <span>
            Your liked replays. Others can see this tab only if you turn on{' '}
            <b>Show liked replays on my channel</b> in{' '}
            <Link href="/settings/privacy">Settings → Privacy</Link>.
          </span>
        </div>
      )}
      {isLoading ? (
        <CardGridSkeleton count={4} />
      ) : !data || data.length === 0 ? (
        <EmptyState
          title={channel.isSelf ? 'Replays you like show up here.' : 'No liked replays yet.'}
        >
          {channel.isSelf && (
            <Link href="/browse" className="sl-btn" style={{ marginTop: 12 }}>
              Find something to watch
            </Link>
          )}
        </EmptyState>
      ) : (
        <div className="sl-vgrid">
          {data.map((r) => (
            <RecordingCard key={r.id} recording={r} />
          ))}
        </div>
      )}
    </>
  );
}

function AboutTab({ channel }: { channel: ChannelProfile }) {
  const s = channel.stats;
  const facts: [React.ReactNode, string, string][] = [
    [
      <CalendarDays key="j" size={16} />,
      'Joined',
      new Date(channel.createdAt).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      })
    ],
    [<Users key="f" size={16} />, 'Followers', channel.followerCount.toLocaleString()],
    [<Eye key="v" size={16} />, 'Total views', s.totalViews.toLocaleString()],
    [<ThumbsUp key="l" size={16} />, 'Likes received', s.totalLikes.toLocaleString()],
    [<Video key="r" size={16} />, 'Replays', s.replays.toLocaleString()],
    [<Clock key="h" size={16} />, 'Streamed', hours(s.streamedSeconds)]
  ];
  return (
    <div className="sl-ch-about">
      <section className="sl-panel">
        <h2>About</h2>
        {channel.bio ? (
          <p className="sl-ch-about-bio">{channel.bio}</p>
        ) : (
          <p className="sl-muted">This channel hasn&apos;t added a description yet.</p>
        )}
        {channel.topCategories.length > 0 && (
          <>
            <h3>Streams about</h3>
            <div className="sl-ch-chips">
              {channel.topCategories.map((c) => (
                <Link key={c.slug} href={`/browse?category=${c.slug}`} className="sl-vod-chip">
                  {c.name}
                </Link>
              ))}
            </div>
          </>
        )}
        {channel.links.length > 0 && (
          <>
            <h3>Links</h3>
            <ul className="sl-ch-linklist">
              {channel.links.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc">
                    <ExternalLink size={14} />
                    <b>{l.label}</b>
                    <span>{l.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section className="sl-panel">
        <h2>Stats</h2>
        <ul className="sl-ch-facts">
          {facts.map(([icon, k, v]) => (
            <li key={k}>
              {icon}
              <span>{k}</span>
              <b>{v}</b>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Channel() {
  const { username } = useParams<{ username: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useSession();
  const [reporting, setReporting] = useState(false);
  const [bioOpen, setBioOpen] = useState(false);

  const {
    data: channel,
    error,
    refetch
  } = useQuery({
    queryKey: ['channel', username.toLowerCase(), user?.id ?? 'anon'],
    queryFn: () => api.users.channel(username),
    refetchInterval: 15_000,
    retry: false
  });
  const { data: latest } = useQuery({
    queryKey: ['channel', username.toLowerCase(), 'latest'],
    queryFn: () =>
      api.recordings.list({ creator: username.toLowerCase(), sort: 'latest', limit: 8 }),
    enabled: !!channel
  });
  const { data: popular } = useQuery({
    queryKey: ['channel', username.toLowerCase(), 'popular'],
    queryFn: () =>
      api.recordings.list({ creator: username.toLowerCase(), sort: 'popular', limit: 4 }),
    enabled: !!channel && channel.stats.replays > 8
  });

  const tabParam = params.get('tab') as Tab | null;
  const tabs: [Tab, string, number | null][] = channel
    ? [
        ['home', 'Home', null],
        ['replays', 'Replays', channel.stats.replays],
        ...(channel.upcoming.length
          ? [['upcoming', 'Upcoming', channel.upcoming.length] as [Tab, string, number]]
          : []),
        ...(channel.likesVisible ? [['liked', 'Liked', null] as [Tab, string, null]] : []),
        ['about', 'About', null]
      ]
    : [];
  const tab: Tab = tabs.some(([t]) => t === tabParam) ? tabParam! : 'home';
  const go = (t: Tab) =>
    router.replace(t === 'home' ? pathname : `${pathname}?tab=${t}`, { scroll: false });

  if (error) {
    return (
      <div className="sl-card">
        <EmptyState
          title={
            error instanceof ApiError && error.status === 404
              ? 'Channel not found.'
              : 'Could not load this channel.'
          }
        >
          <Link href="/" className="sl-btn" style={{ marginTop: 12 }}>
            Back home
          </Link>
        </EmptyState>
      </div>
    );
  }
  if (!channel)
    return (
      <div role="status" aria-label="Loading channel">
        <Skeleton height={260} radius={24} style={{ marginBottom: 24 }} />
        <CardGridSkeleton count={4} />
      </div>
    );

  const live = channel.liveStream;
  const name = channel.displayName || channel.username;
  const recent = latest?.recordings ?? [];
  const share = async () => {
    const url = `${window.location.origin}/channel/${channel.username}`;
    try {
      if (typeof navigator.share === 'function')
        await navigator.share({ title: `${name} on StreamLine`, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success('Channel link copied.');
      }
    } catch {
      /* cancelled */
    }
  };
  const toggleBell = async () => {
    const next = !channel.notifyLive;
    try {
      await api.users.setNotify(channel.username, next);
      void refetch();
      toast.success(
        next ? `You'll be notified when ${name} goes live.` : 'Live notifications off.'
      );
    } catch {
      toast.error('Could not update notifications.');
    }
  };
  const block = async () => {
    const ok = await confirm({
      title: `Block @${channel.username}?`,
      description:
        "They won't be able to follow you, and you won't see their chat messages. They aren't told.",
      confirmLabel: 'Block',
      danger: true
    });
    if (!ok) return;
    try {
      qc.setQueryData(['account', 'blocks'], await api.account.block(channel.username));
      toast.success(`Blocked @${channel.username}.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not block');
    }
  };

  return (
    <div className="sl-ch">
      <header className="sl-ch-header">
        <div
          className="sl-ch-banner"
          style={channel.bannerUrl ? undefined : thumbStyle(channel.username)}
        >
          {channel.bannerUrl && <img src={channel.bannerUrl} alt="" />}
          {channel.isSelf && (
            <Link href="/settings/channel" className="sl-btn sl-btn-sm sl-ch-banner-edit">
              <Pencil size={13} /> {channel.bannerUrl ? 'Change banner' : 'Add a banner'}
            </Link>
          )}
        </div>
        <div className="sl-ch-id">
          <span className={`sl-ch-avatar${live ? ' live' : ''}`}>
            <Avatar name={channel.username} size={112} src={channel.avatarUrl} />
            {live && <span className="sl-ch-avatar-live">LIVE</span>}
          </span>
          <div className="sl-ch-text">
            <h1>
              {name}
              {channel.isStaff && (
                <span className="sl-ch-staff" title="StreamLine team">
                  <ShieldCheck size={15} /> StreamLine team
                </span>
              )}
            </h1>
            <p className="sl-ch-meta">
              <span>@{channel.username}</span>
              <span>
                <b>{formatViewers(channel.followerCount)}</b> follower
                {channel.followerCount === 1 ? '' : 's'}
              </span>
              <span>
                <b>{formatViewers(channel.stats.replays)}</b> replay
                {channel.stats.replays === 1 ? '' : 's'}
              </span>
              <span>
                <b>{formatViewers(channel.stats.totalViews)}</b> view
                {channel.stats.totalViews === 1 ? '' : 's'}
              </span>
            </p>
            {channel.bio && (
              <button
                type="button"
                className={`sl-ch-bio${bioOpen ? ' open' : ''}`}
                onClick={() => setBioOpen((o) => !o)}
                title={bioOpen ? 'Show less' : 'Show more'}
              >
                {channel.bio}
              </button>
            )}
            {channel.links.length > 0 && (
              <div className="sl-channel-links">
                {channel.links.slice(0, 3).map((l) => (
                  <a
                    key={l.url}
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow ugc"
                  >
                    <ExternalLink size={13} /> {l.label}
                  </a>
                ))}
                {channel.links.length > 3 && (
                  <button type="button" className="sl-ch-morelinks" onClick={() => go('about')}>
                    +{channel.links.length - 3} more
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="sl-ch-actions">
            {channel.isSelf ? (
              <>
                <Link href="/settings" className="sl-btn">
                  <Pencil size={15} /> Edit channel
                </Link>
                <Link href="/studio" className="sl-btn">
                  <Clapperboard size={15} /> Creator Studio
                </Link>
                <Link href="/studio/streams/new" className="sl-btn sl-btn-primary">
                  <Video size={15} /> Go live
                </Link>
              </>
            ) : (
              <>
                <FollowButton
                  key={`${channel.username}-${channel.isFollowing}`}
                  username={channel.username}
                  initialFollowing={channel.isFollowing}
                  onChange={() => void refetch()}
                />
                {channel.isFollowing && (
                  <button
                    type="button"
                    className={`sl-btn sl-ch-bell${channel.notifyLive ? ' on' : ''}`}
                    onClick={() => void toggleBell()}
                    aria-pressed={!!channel.notifyLive}
                    aria-label={
                      channel.notifyLive
                        ? 'Turn off live notifications'
                        : 'Turn on live notifications'
                    }
                    title={channel.notifyLive ? 'Live notifications on' : 'Live notifications off'}
                  >
                    {channel.notifyLive ? <Bell size={16} /> : <BellOff size={16} />}
                  </button>
                )}
                <button
                  type="button"
                  className="sl-btn"
                  onClick={() => void share()}
                  aria-label="Share channel"
                >
                  <Share2 size={16} />
                </button>
                {user && (
                  <Menu
                    width={200}
                    trigger={
                      <button type="button" className="sl-btn" aria-label="More">
                        <MoreHorizontal size={16} />
                      </button>
                    }
                  >
                    <MenuItem icon={<Flag size={15} />} onSelect={() => setReporting(true)}>
                      Report channel
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem danger icon={<UserX size={15} />} onSelect={() => void block()}>
                      Block @{channel.username}
                    </MenuItem>
                  </Menu>
                )}
              </>
            )}
          </div>
        </div>
        <nav className="sl-ch-tabs" role="tablist" aria-label="Channel sections">
          {tabs.map(([t, label, count]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? 'on' : ''}
              onClick={() => go(t)}
            >
              {t === 'liked' && <Heart size={14} />}
              {label}
              {count ? <span>{formatViewers(count)}</span> : null}
            </button>
          ))}
        </nav>
      </header>

      <div className="sl-ch-body">
        {tab === 'home' && (
          <>
            <Hero channel={channel} latest={recent[0]} />
            {channel.upcoming.length > 0 && (
              <section>
                <div className="sl-section-head">
                  <h2>Upcoming</h2>
                </div>
                <UpcomingList channel={channel} />
              </section>
            )}
            <Shelf
              title="Latest replays"
              items={recent.slice(live ? 0 : 1, live ? 8 : 9)}
              onAll={channel.stats.replays > 8 ? () => go('replays') : undefined}
            />
            {popular && channel.stats.replays > 8 && (
              <Shelf title="Most watched" items={popular.recordings} onAll={() => go('replays')} />
            )}
            {!live && recent.length === 0 && channel.upcoming.length === 0 && (
              <EmptyState
                title={channel.isSelf ? 'Your channel is ready.' : `${name} hasn't streamed yet.`}
              >
                <span className="sl-muted">
                  {channel.isSelf
                    ? 'Go live from your browser; your broadcasts are saved as replays here.'
                    : 'Follow to get notified when they go live.'}
                </span>
                {channel.isSelf && (
                  <Link
                    href="/studio/streams/new"
                    className="sl-btn sl-btn-primary sl-ch-empty-cta"
                  >
                    <Video size={15} /> Go live
                  </Link>
                )}
              </EmptyState>
            )}
          </>
        )}
        {tab === 'replays' && <ReplaysTab username={channel.username} />}
        {tab === 'upcoming' && <UpcomingList channel={channel} />}
        {tab === 'liked' && <LikedTab channel={channel} />}
        {tab === 'about' && <AboutTab channel={channel} />}
      </div>

      {reporting && (
        <ReportDialog
          target={{ targetType: 'USER', username: channel.username, label: channel.username }}
          onClose={() => setReporting(false)}
        />
      )}
    </div>
  );
}

export default function ChannelPage() {
  return (
    <Suspense fallback={<Skeleton height={260} radius={24} />}>
      <Channel />
    </Suspense>
  );
}
