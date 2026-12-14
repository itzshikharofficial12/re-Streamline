'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Search } from 'lucide-react';
import type { StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { ThumbImage, formatViewers, thumbStyle } from '@/components/app/ui';
import { Skeleton, toast } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { PlatformActionDialog, errText } from '@/components/admin/shared';

function uptime(iso: string | null) {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

function LiveStreams() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'live'],
    queryFn: api.admin.liveStreams,
    refetchInterval: 10_000
  });
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'viewers' | 'newest' | 'longest'>('viewers');
  const [ending, setEnding] = useState<StreamDTO | null>(null);
  const list = (data ?? [])
    .filter(
      (s) =>
        !q ||
        s.title.toLowerCase().includes(q.toLowerCase()) ||
        s.creator.username.includes(q.toLowerCase())
    )
    .sort((a, b) =>
      sort === 'viewers'
        ? b.viewerCount - a.viewerCount
        : sort === 'newest'
          ? new Date(b.startedAt ?? 0).getTime() - new Date(a.startedAt ?? 0).getTime()
          : new Date(a.startedAt ?? 0).getTime() - new Date(b.startedAt ?? 0).getTime()
    );
  const viewers = (data ?? []).reduce((a, s) => a + s.viewerCount, 0);

  return (
    <div className="sl-content sl-adm">
      <header className="sl-dash-head">
        <div>
          <h1>Live streams</h1>
          <p>
            {data ? `${data.length} live · ${viewers.toLocaleString()} watching. ` : ''}Includes
            unlisted and private broadcasts. Refreshes every 10 seconds.
          </p>
        </div>
      </header>
      <section className="sl-panel sl-content-panel">
        <div className="sl-content-bar">
          <label className="sl-content-search">
            <Search size={15} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Title or creator"
              aria-label="Search live streams"
            />
          </label>
          <select
            className="sl-input sl-content-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            aria-label="Sort"
          >
            <option value="viewers">Most viewers</option>
            <option value="newest">Just started</option>
            <option value="longest">Live longest</option>
          </select>
        </div>
        {isLoading ? (
          <div style={{ padding: 18 }}>
            <Skeleton height={240} radius={16} />
          </div>
        ) : list.length === 0 ? (
          <div className="sl-content-empty">
            <p>{data?.length ? 'No live streams match.' : 'Nobody is live right now.'}</p>
          </div>
        ) : (
          <div className="sl-adm-livegrid">
            {list.map((s) => (
              <article key={s.id} className="sl-adm-live">
                <Link
                  href={`/watch/${s.id}`}
                  className="sl-thumb sl-adm-live-thumb"
                  style={thumbStyle(s.id)}
                >
                  <ThumbImage src={s.thumbnailUrl} live />
                  <span className="sl-adm-live-badges">
                    <span className="sl-state sl-state-live">
                      {s.reconnecting ? 'Reconnecting' : 'Live'}
                    </span>
                    {s.visibility !== 'PUBLIC' && (
                      <span className="sl-state">{s.visibility.toLowerCase()}</span>
                    )}
                    {s.isMature && <span className="sl-state">18+</span>}
                  </span>
                  <span className="sl-adm-live-viewers">
                    <Eye size={12} /> {formatViewers(s.viewerCount)}
                  </span>
                </Link>
                <div className="sl-adm-live-body">
                  <b title={s.title}>{s.title}</b>
                  <small>
                    <Link href={`/admin/users/${s.creator.id}`}>{s.creator.username}</Link> ·{' '}
                    {uptime(s.startedAt)}
                    {s.category ? ` · ${s.category.name}` : ''} · peak{' '}
                    {formatViewers(s.peakViewers)}
                  </small>
                </div>
                <div className="sl-adm-live-actions">
                  <Link href={`/watch/${s.id}`} className="sl-btn sl-btn-sm">
                    Watch
                  </Link>
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm sl-btn-danger"
                    onClick={() => setEnding(s)}
                  >
                    End stream…
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      {ending && (
        <PlatformActionDialog
          kind="end_stream"
          subject={ending.title}
          onClose={() => setEnding(null)}
          onSubmit={async (input) => {
            try {
              await api.admin.endStream(ending.id, {
                category: input.category,
                reason: input.reason
              });
              toast.success('Stream ended. The creator was told why.');
              void qc.invalidateQueries({ queryKey: ['admin'] });
              return true;
            } catch (e) {
              toast.error(errText(e));
              return false;
            }
          }}
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <LiveStreams />
    </StaffOnly>
  );
}
