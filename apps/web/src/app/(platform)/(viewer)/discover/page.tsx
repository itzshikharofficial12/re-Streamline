'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Clapperboard, Eye, Play, Radio, Video } from 'lucide-react';
import type { CategoryDTO, RecordingDTO, StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { categoryMeta } from '@/lib/categories';
import {
  Avatar,
  RecordingCard,
  StreamCard,
  ThumbImage,
  formatDuration,
  formatViewers,
  thumbStyle
} from '@/components/app/ui';
import { CardGridSkeleton, Skeleton } from '@/components/app/primitives';
import { useLiveStreams } from '@/components/shell/ViewerShell';

function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/** Full-bleed featured banner with the text over the image (shared by live / replay). */
function Banner({
  href,
  seed,
  image,
  live,
  badge,
  chips,
  title,
  creator,
  meta,
  description,
  primary,
  secondary
}: {
  href: string;
  seed: string;
  image: string | null;
  live?: boolean;
  badge: ReactNode;
  chips: string[];
  title: string;
  creator: string;
  meta: string;
  description?: string | null;
  primary: string;
  secondary?: { href: string; label: string };
}) {
  return (
    <section className="sl-banner2" aria-label={title}>
      <Link
        href={href}
        className="sl-banner2-media"
        style={thumbStyle(seed)}
        tabIndex={-1}
        aria-hidden="true"
      >
        <ThumbImage src={image} live={live} />
      </Link>
      <div className="sl-banner2-scrim" aria-hidden="true" />
      <div className="sl-banner2-top">{badge}</div>
      <div className="sl-banner2-body">
        {chips.length > 0 && (
          <div className="sl-banner2-chips">
            {chips.map((c) => (
              <span key={c} className="sl-glass-chip">
                {c}
              </span>
            ))}
          </div>
        )}
        <h1>{title}</h1>
        <Link href={`/channel/${creator}`} className="sl-banner2-creator">
          <Avatar name={creator} size={30} />
          <b>{creator}</b>
          <span>· {meta}</span>
        </Link>
        {description && <p>{description}</p>}
        <div className="sl-banner2-actions">
          <Link href={href} className="sl-btn-white">
            <Play size={16} fill="currentColor" />
            {primary}
          </Link>
          {secondary && (
            <Link href={secondary.href} className="sl-btn-glass">
              <Video size={16} />
              {secondary.label}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

function LiveHero({ stream }: { stream: StreamDTO }) {
  return (
    <Banner
      href={`/watch/${stream.id}`}
      seed={stream.id}
      image={stream.thumbnailUrl}
      live
      badge={
        <>
          <span className="sl-glass-chip live">
            <span className="sl-live-dot" /> Live now
          </span>
          <span className="sl-glass-chip">
            <Eye size={14} /> {formatViewers(stream.viewerCount)} watching
          </span>
        </>
      }
      chips={[
        ...(stream.category ? [stream.category.name] : []),
        ...stream.tags.slice(0, 3).map((t) => `#${t}`)
      ]}
      title={stream.title}
      creator={stream.creator.username}
      meta={stream.startedAt ? `started ${timeAgo(stream.startedAt)}` : 'live'}
      description={stream.description}
      primary="Watch now"
    />
  );
}

function ReplayHero({ rec, signedIn }: { rec: RecordingDTO; signedIn: boolean }) {
  return (
    <Banner
      href={`/vod/${rec.id}`}
      seed={rec.id}
      image={rec.thumbnailUrl}
      badge={
        <>
          <span className="sl-glass-chip">
            <Clapperboard size={14} /> Latest replay
          </span>
          <span className="sl-glass-chip">{formatDuration(rec.durationSeconds)}</span>
        </>
      }
      chips={rec.category ? [rec.category.name] : []}
      title={rec.title}
      creator={rec.creator.username}
      meta={`streamed ${timeAgo(rec.startedAt)}`}
      description="Nobody is live right now. Catch up on the latest broadcast."
      primary="Watch replay"
      secondary={{
        href: signedIn ? '/studio/streams' : '/signup',
        label: signedIn ? 'Go live yourself' : 'Start streaming'
      }}
    />
  );
}

/** Nothing live and no replays yet (fresh install). */
function WelcomeHero({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="sl-welcome">
      <span className="sl-glass-chip">
        <Radio size={14} /> Welcome to StreamLine
      </span>
      <h1>Live streams, straight from the browser.</h1>
      <p>Nobody is live yet. Start the first stream: no software to install, just your camera.</p>
      <Link
        href={signedIn ? '/studio/streams' : '/signup'}
        className="sl-btn sl-btn-primary sl-btn-lg"
      >
        <Video size={16} />
        {signedIn ? 'Go live' : 'Create an account'}
      </Link>
    </section>
  );
}

function CategoryTiles({ categories, live }: { categories: CategoryDTO[]; live: StreamDTO[] }) {
  const counts = new Map<string, number>();
  for (const s of live)
    if (s.category) counts.set(s.category.slug, (counts.get(s.category.slug) ?? 0) + 1);
  return (
    <div className="sl-cat-grid">
      {categories.map((c) => {
        const { icon: CatIcon, tint } = categoryMeta(c.slug);
        const n = counts.get(c.slug) ?? 0;
        return (
          <Link
            key={c.id}
            href={`/browse?category=${c.slug}`}
            className="sl-cat-tile"
            style={{ ['--tint' as string]: tint }}
          >
            <span className="sl-cat-tile-ic">
              <CatIcon size={22} />
            </span>
            <span className="sl-cat-tile-text">
              <b>{c.name}</b>
              <small>{n > 0 ? `${n} live now` : 'Browse replays'}</small>
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export default function DiscoverPage() {
  const { user } = useSession();
  const liveQ = useLiveStreams();
  const recentQ = useQuery({
    queryKey: ['recordings', 'recent'],
    queryFn: async () => (await api.recordings.list({ limit: 9 })).recordings,
    refetchInterval: 60_000
  });
  const catQ = useQuery({
    queryKey: ['categories'],
    queryFn: api.streams.categories,
    staleTime: 300_000
  });

  const live = liveQ.data ?? [];
  const recent = recentQ.data ?? [];
  const loading = liveQ.isLoading || recentQ.isLoading;
  const [featured, ...moreLive] = live;
  const heroReplay = !featured ? recent[0] : undefined;
  const replays = heroReplay ? recent.slice(1) : recent;

  return (
    <div className="sl-discover">
      {loading ? (
        <div role="status" aria-label="Loading">
          <Skeleton height={340} radius={18} />
        </div>
      ) : featured ? (
        <LiveHero stream={featured} />
      ) : heroReplay ? (
        <ReplayHero rec={heroReplay} signedIn={!!user} />
      ) : (
        <WelcomeHero signedIn={!!user} />
      )}

      {moreLive.length > 0 && (
        <section>
          <div className="sl-section-head">
            <h2>
              <span className="sl-live-dot" /> Live channels
            </h2>
            <Link href="/browse">
              See all <ArrowRight size={14} />
            </Link>
          </div>
          <div className="sl-vgrid">
            {moreLive.slice(0, 8).map((s) => (
              <StreamCard key={s.id} stream={s} />
            ))}
          </div>
        </section>
      )}

      {catQ.data && catQ.data.length > 0 && (
        <section>
          <div className="sl-section-head">
            <h2>Browse by category</h2>
            <Link href="/browse">
              All streams <ArrowRight size={14} />
            </Link>
          </div>
          <CategoryTiles categories={catQ.data} live={live} />
        </section>
      )}

      <section>
        <div className="sl-section-head">
          <h2>Recent replays</h2>
          {replays.length > 0 && (
            <Link href="/browse">
              Browse <ArrowRight size={14} />
            </Link>
          )}
        </div>
        {loading ? (
          <CardGridSkeleton count={4} />
        ) : replays.length === 0 ? (
          <div className="sl-soft-empty">
            <Clapperboard size={20} />
            Replays of past streams will show up here.
          </div>
        ) : (
          <div className="sl-vgrid">
            {replays.map((r) => (
              <RecordingCard key={r.id} recording={r} />
            ))}
          </div>
        )}
      </section>

      <section className="sl-creator-band">
        <div>
          <b>Have something to share?</b>
          <span>
            Go live from your browser in seconds. Viewers get adaptive quality, live chat and a
            replay when you&apos;re done.
          </span>
        </div>
        <Link href={user ? '/studio' : '/signup'} className="sl-btn sl-btn-primary">
          {user ? 'Open Creator Studio' : 'Start streaming'}
          <ArrowRight size={16} />
        </Link>
      </section>
    </div>
  );
}
