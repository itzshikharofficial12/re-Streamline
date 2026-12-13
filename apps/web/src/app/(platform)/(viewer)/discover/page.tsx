'use client';

import Link from 'next/link';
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

/** Big featured slot: the most-watched live stream. */
function LiveHero({ stream }: { stream: StreamDTO }) {
  return (
    <section className="sl-hero" aria-label="Featured live stream">
      <Link
        href={`/watch/${stream.id}`}
        className="sl-hero-media sl-thumb"
        style={thumbStyle(stream.id)}
      >
        <ThumbImage src={stream.thumbnailUrl} live />
        <span className="sl-hero-play" aria-hidden="true">
          <Play size={26} fill="currentColor" />
        </span>
        <span className="sl-badge sl-badge-live sl-thumb-tl">Live</span>
        <span className="sl-thumb-bl">
          <Eye size={13} /> {formatViewers(stream.viewerCount)} watching
        </span>
      </Link>
      <div className="sl-hero-info">
        <span className="sl-eyebrow live">
          <span className="sl-live-dot" /> Live now
          {stream.category ? ` · ${stream.category.name}` : ''}
        </span>
        <h1>{stream.title}</h1>
        <Link href={`/channel/${stream.creator.username}`} className="sl-hero-creator">
          <Avatar name={stream.creator.username} size={40} />
          <span>
            <b>{stream.creator.username}</b>
            {stream.startedAt && <small>Started {timeAgo(stream.startedAt)}</small>}
          </span>
        </Link>
        {stream.description && <p className="sl-hero-desc">{stream.description}</p>}
        {stream.tags.length > 0 && (
          <div className="sl-row" style={{ gap: 6 }}>
            {stream.tags.slice(0, 4).map((t) => (
              <Link key={t} href={`/browse?tag=${t}`} className="sl-badge sl-badge-soft">
                #{t}
              </Link>
            ))}
          </div>
        )}
        <div className="sl-hero-actions">
          <Link href={`/watch/${stream.id}`} className="sl-btn sl-btn-primary sl-btn-lg">
            <Play size={16} fill="currentColor" />
            Watch now
          </Link>
        </div>
      </div>
    </section>
  );
}

/** When nobody is live: feature the latest replay so the page never looks empty. */
function ReplayHero({ rec, signedIn }: { rec: RecordingDTO; signedIn: boolean }) {
  return (
    <section className="sl-hero" aria-label="Latest replay">
      <Link href={`/vod/${rec.id}`} className="sl-hero-media sl-thumb" style={thumbStyle(rec.id)}>
        <ThumbImage src={rec.thumbnailUrl} />
        <span className="sl-hero-play" aria-hidden="true">
          <Play size={26} fill="currentColor" />
        </span>
        <span className="sl-badge sl-badge-dark sl-thumb-tl">Replay</span>
        <span className="sl-thumb-bl">{formatDuration(rec.durationSeconds)}</span>
      </Link>
      <div className="sl-hero-info">
        <span className="sl-eyebrow">
          <Radio size={14} /> Nobody&apos;s live right now · catch up on the latest
        </span>
        <h1>{rec.title}</h1>
        <Link href={`/channel/${rec.creator.username}`} className="sl-hero-creator">
          <Avatar name={rec.creator.username} size={40} />
          <span>
            <b>{rec.creator.username}</b>
            <small>
              Streamed {timeAgo(rec.startedAt)}
              {rec.category ? ` · ${rec.category.name}` : ''}
            </small>
          </span>
        </Link>
        <div className="sl-hero-actions">
          <Link href={`/vod/${rec.id}`} className="sl-btn sl-btn-primary sl-btn-lg">
            <Play size={16} fill="currentColor" />
            Watch replay
          </Link>
          <Link href={signedIn ? '/studio/streams' : '/signup'} className="sl-btn sl-btn-lg">
            <Video size={16} />
            {signedIn ? 'Go live yourself' : 'Start streaming'}
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Nothing live and no replays yet (fresh install). */
function WelcomeHero({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="sl-hero sl-hero-welcome" aria-label="Welcome">
      <div className="sl-hero-info">
        <span className="sl-eyebrow">
          <Radio size={14} /> Welcome to StreamLine
        </span>
        <h1>Live streams, straight from the browser.</h1>
        <p className="sl-hero-desc">
          Nobody is live yet. Start the first stream: no software to install, just your camera.
        </p>
        <div className="sl-hero-actions">
          <Link
            href={signedIn ? '/studio/streams' : '/signup'}
            className="sl-btn sl-btn-primary sl-btn-lg"
          >
            <Video size={16} />
            {signedIn ? 'Go live' : 'Create an account'}
          </Link>
        </div>
      </div>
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
            <b>{c.name}</b>
            <small>{n > 0 ? `${n} live now` : 'Browse replays'}</small>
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
