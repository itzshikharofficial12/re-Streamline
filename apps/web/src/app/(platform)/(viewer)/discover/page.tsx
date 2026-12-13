'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { CategoryDTO, RecordingDTO, StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import {
  Avatar,
  EmptyState,
  RecordingCard,
  StreamCard,
  ThumbImage,
  formatViewers,
  thumbStyle
} from '@/components/app/ui';
import { Icon } from '@/components/app/Icon';
import { CardGridSkeleton, Skeleton } from '@/components/app/primitives';

export default function DiscoverPage() {
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [category, setCategory] = useState<string>('');
  const [live, setLive] = useState<StreamDTO[] | null>(null);
  const [recent, setRecent] = useState<RecordingDTO[]>([]);

  useEffect(() => {
    api.streams
      .categories()
      .then(setCategories)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const load = () => {
      const filter = category ? { category } : {};
      api.streams
        .list({ status: 'LIVE', limit: 50, ...filter })
        .then((r) => setLive(r.streams))
        .catch(() => setLive([]));
      api.recordings
        .list({ limit: 8 })
        .then((r) => setRecent(r.recordings))
        .catch(() => undefined);
    };
    load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [category]);

  const [featured, ...others] = live ?? [];

  return (
    <>
      <div className="sl-row" style={{ marginBottom: 20 }}>
        <button
          type="button"
          className={`sl-chip ${category === '' ? 'on' : ''}`}
          onClick={() => setCategory('')}
        >
          All
        </button>
        {categories.map((c) => (
          <button
            type="button"
            key={c.id}
            className={`sl-chip ${category === c.slug ? 'on' : ''}`}
            onClick={() => setCategory(c.slug)}
          >
            {c.name}
          </button>
        ))}
      </div>

      {live === null ? (
        <div role="status" aria-label="Loading live streams">
          <Skeleton height={320} radius={16} style={{ marginBottom: 24 }} />
          <CardGridSkeleton count={4} />
        </div>
      ) : featured ? (
        <div className="sl-card sl-feature">
          <Link href={`/watch/${featured.id}`} className="sl-thumb" style={thumbStyle(featured.id)}>
            <ThumbImage src={featured.thumbnailUrl} live />
            <span className="sl-badge sl-badge-live sl-thumb-tl">Live</span>
            <span className="sl-thumb-bl">
              {featured.reconnecting
                ? 'Reconnecting…'
                : `${formatViewers(featured.viewerCount)} watching${
                    featured.qualities.includes('source')
                      ? ''
                      : ` · ${featured.qualities.join(' / ')}`
                  }`}
            </span>
          </Link>
          <div className="sl-feature-info">
            <span className="sl-badge sl-badge-primary" style={{ width: 'fit-content' }}>
              Featured{featured.category ? ` · ${featured.category.name}` : ''}
            </span>
            <h2>{featured.title}</h2>
            <div className="sl-row" style={{ gap: 12 }}>
              <Link href={`/channel/${featured.creator.username}`}>
                <Avatar name={featured.creator.username} size={44} />
              </Link>
              <div>
                <Link href={`/channel/${featured.creator.username}`}>
                  <b>{featured.creator.username}</b>
                </Link>
                {featured.startedAt && (
                  <div className="sl-muted" style={{ fontSize: 13 }}>
                    Live since {new Date(featured.startedAt).toLocaleTimeString()}
                  </div>
                )}
              </div>
            </div>
            {featured.description && (
              <p className="sl-muted" style={{ lineHeight: 1.65 }}>
                {featured.description}
              </p>
            )}
            <div className="sl-row">
              <Link href={`/watch/${featured.id}`} className="sl-btn sl-btn-primary sl-btn-lg">
                Watch now
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="sl-card">
          <EmptyState title="Nobody is live right now">
            <p style={{ margin: '4px 0 16px' }}>Be the first: go live from your browser.</p>
            <Link href="/studio/streams" className="sl-btn sl-btn-primary">
              <Icon name="cam" />
              Go live
            </Link>
          </EmptyState>
        </div>
      )}

      {others.length > 0 && (
        <>
          <div className="sl-section-head">
            <h2>More live channels</h2>
            <Link href="/browse">See all →</Link>
          </div>
          <div className="sl-vgrid">
            {others.map((s) => (
              <StreamCard key={s.id} stream={s} />
            ))}
          </div>
        </>
      )}

      <div className="sl-section-head">
        <h2>Recent replays</h2>
      </div>
      {recent.length === 0 ? (
        <p className="sl-muted">No replays yet.</p>
      ) : (
        <div className="sl-vgrid">
          {recent.map((r) => (
            <RecordingCard key={r.id} recording={r} />
          ))}
        </div>
      )}
    </>
  );
}
