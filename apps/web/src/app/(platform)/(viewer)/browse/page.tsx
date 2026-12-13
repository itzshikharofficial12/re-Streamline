'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { CategoryDTO, StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { EmptyState, StreamCard, thumbStyle } from '@/components/app/ui';
import { CardGridSkeleton } from '@/components/app/primitives';

function BrowseContent() {
  const params = useSearchParams();
  const q = params.get('q') ?? '';
  const category = params.get('category') ?? '';
  const tag = params.get('tag') ?? '';
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [results, setResults] = useState<StreamDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.streams
      .categories()
      .then(setCategories)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setResults(null);
    setError(null);
    const filters = {
      q: q || undefined,
      category: category || undefined,
      tag: tag || undefined,
      limit: 50
    };
    // Live streams come ranked by viewers (the API default for LIVE); past ones by recency.
    Promise.all([
      api.streams.list({ ...filters, status: 'LIVE' }),
      api.streams.list({ ...filters, status: 'ENDED' })
    ])
      .then(([live, ended]) => setResults([...live.streams, ...ended.streams]))
      .catch(() => setError('Could not load streams.'));
  }, [q, category, tag]);

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of results ?? []) for (const t of s.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16);
  }, [results]);

  const filterLabel = [
    q && `“${q}”`,
    category && categories.find((c) => c.slug === category)?.name,
    tag && `#${tag}`
  ]
    .filter(Boolean)
    .join(' · ');

  const live = (results ?? []).filter((s) => s.status === 'LIVE');
  const past = (results ?? []).filter((s) => s.status !== 'LIVE');

  return (
    <>
      <div className="sl-section-head" style={{ marginTop: 0 }}>
        <h2>Categories</h2>
        {(q || category || tag) && <Link href="/browse">Clear filters</Link>}
      </div>
      <div
        className="sl-vgrid"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}
      >
        {categories.map((c) => (
          <Link
            key={c.id}
            href={category === c.slug ? '/browse' : `/browse?category=${c.slug}`}
            className={`sl-cat ${category === c.slug ? 'on' : ''}`}
            style={thumbStyle(c.slug)}
          >
            {c.name}
            <small>{category === c.slug ? 'Selected' : 'Browse'}</small>
          </Link>
        ))}
      </div>

      {tags.length > 0 && (
        <>
          <div className="sl-section-head">
            <h2>Tags</h2>
          </div>
          <div className="sl-row">
            {tags.map(([t]) => (
              <Link
                key={t}
                href={`/browse?tag=${t}`}
                className={`sl-chip ${tag === t ? 'on' : ''}`}
              >
                #{t}
              </Link>
            ))}
          </div>
        </>
      )}

      <div className="sl-section-head">
        <h2>{filterLabel ? `Live results for ${filterLabel}` : 'Trending now'}</h2>
        {!filterLabel && <span className="sl-muted">Most watched first</span>}
      </div>
      {error && <p className="sl-muted">{error}</p>}
      {results === null ? (
        <CardGridSkeleton count={8} />
      ) : live.length === 0 ? (
        <div className="sl-card">
          <EmptyState title="No live streams match" />
        </div>
      ) : (
        <div className="sl-vgrid">
          {live.map((s) => (
            <StreamCard key={s.id} stream={s} />
          ))}
        </div>
      )}

      {past.length > 0 && (
        <>
          <div className="sl-section-head">
            <h2>Past broadcasts</h2>
          </div>
          <div className="sl-vgrid">
            {past.map((s) => (
              <StreamCard key={s.id} stream={s} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

export default function BrowsePage() {
  return (
    <Suspense fallback={<CardGridSkeleton count={8} />}>
      <BrowseContent />
    </Suspense>
  );
}
