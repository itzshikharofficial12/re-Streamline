'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import type { StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { StreamsTable, streamState } from '@/components/app/streams';
import { PageSkeleton, useConfirm } from '@/components/app/primitives';

type Filter = 'all' | 'Live' | 'Scheduled' | 'Draft' | 'Ended';
type Sort = 'newest' | 'oldest' | 'viewers' | 'title';

const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['Live', 'Live'],
  ['Scheduled', 'Scheduled'],
  ['Draft', 'Drafts'],
  ['Ended', 'Ended']
];

/** "Live" filter also covers streams that are starting. */
const stateOf = (s: StreamDTO): Exclude<Filter, 'all'> => {
  const l = streamState(s).label;
  return l === 'Starting' ? 'Live' : (l as Exclude<Filter, 'all'>);
};
const dateOf = (s: StreamDTO) =>
  new Date(
    s.scheduledFor && stateOf(s) === 'Scheduled' ? s.scheduledFor : (s.startedAt ?? s.createdAt)
  ).getTime();

const EMPTY: Record<Filter, string> = {
  all: 'No streams yet. Create your first stream to go live.',
  Live: 'You are not live right now.',
  Scheduled: 'Nothing scheduled. Schedule a stream so followers know when to tune in.',
  Draft: 'No drafts. Streams you create but have not gone live with appear here.',
  Ended: 'No past broadcasts yet.'
};

export default function StreamsPage() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useRequireSession();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('newest');
  const [q, setQ] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['streams', 'mine'],
    queryFn: api.streams.mine,
    enabled: !!user,
    refetchInterval: 10_000
  });

  const streams = useMemo(() => data ?? [], [data]);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = {
      all: streams.length,
      Live: 0,
      Scheduled: 0,
      Draft: 0,
      Ended: 0
    };
    for (const s of streams) c[stateOf(s)] += 1;
    return c;
  }, [streams]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = streams.filter(
      (s) =>
        (filter === 'all' || stateOf(s) === filter) &&
        (!term ||
          s.title.toLowerCase().includes(term) ||
          s.tags.some((t) => t.includes(term)) ||
          (s.description ?? '').toLowerCase().includes(term))
    );
    return list.sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title);
      if (sort === 'viewers') return b.peakViewers - a.peakViewers;
      if (sort === 'oldest') return dateOf(a) - dateOf(b);
      // newest: live first, then by date
      const live = Number(stateOf(b) === 'Live') - Number(stateOf(a) === 'Live');
      return live || dateOf(b) - dateOf(a);
    });
  }, [streams, filter, sort, q]);

  const remove = async (s: StreamDTO) => {
    const ok = await confirm({
      title: 'Delete this stream?',
      description: `"${s.title}" will be deleted, including its chat history. Replays already saved stay in Recordings.`,
      confirmLabel: 'Delete stream',
      danger: true
    });
    if (!ok) return;
    try {
      await api.streams.remove(s.id);
      toast.success('Stream deleted.');
      void qc.invalidateQueries({ queryKey: ['streams', 'mine'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the stream');
    }
  };

  if (!user || isLoading) return <PageSkeleton cards={0} />;

  return (
    <div className="sl-content">
      <header className="sl-dash-head">
        <div>
          <h1>Streams</h1>
          <p>
            {streams.length} stream{streams.length === 1 ? '' : 's'}
            {counts.Scheduled ? ` · ${counts.Scheduled} scheduled` : ''}
            {counts.Live ? ` · ${counts.Live} live now` : ''}
          </p>
        </div>
        <Link href="/studio/streams/new" className="sl-btn sl-btn-primary sl-btn-lg">
          <Plus size={17} />
          Create stream
        </Link>
      </header>

      <section className="sl-panel sl-content-panel">
        <div className="sl-content-bar">
          <div className="sl-filter-tabs" role="tablist" aria-label="Filter streams">
            {FILTERS.map(([f, label]) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                className={filter === f ? 'on' : ''}
                onClick={() => setFilter(f)}
              >
                {label}
                <span>{counts[f]}</span>
              </button>
            ))}
          </div>
          <div className="sl-content-tools">
            <label className="sl-content-search">
              <Search size={15} />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search title, tags, description"
                aria-label="Search your streams"
              />
            </label>
            <select
              className="sl-input sl-content-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              aria-label="Sort streams"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="viewers">Most viewers</option>
              <option value="title">Title A–Z</option>
            </select>
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="sl-content-empty">
            <p>{q ? `No streams match “${q}”.` : EMPTY[filter]}</p>
            {!q && (filter === 'all' || filter === 'Scheduled' || filter === 'Draft') && (
              <Link href="/studio/streams/new" className="sl-btn sl-btn-primary">
                <Plus size={16} />
                {filter === 'Scheduled' ? 'Schedule a stream' : 'Create stream'}
              </Link>
            )}
          </div>
        ) : (
          <StreamsTable streams={shown} onDelete={remove} />
        )}
      </section>
    </div>
  );
}
