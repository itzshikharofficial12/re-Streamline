'use client';

import Link from 'next/link';
import type { CategoryDTO, StreamDTO } from '@streamline/types';
import { categoryMeta } from '@/lib/categories';

/** Category tiles (icon, name, live count) linking to Explore. Used on Discover and Following. */
export function CategoryTiles({
  categories,
  live
}: {
  categories: CategoryDTO[];
  live: StreamDTO[];
}) {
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
