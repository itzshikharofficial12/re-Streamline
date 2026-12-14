'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChartNoAxesColumn,
  Clapperboard,
  Clock,
  Eye,
  EyeOff,
  ExternalLink,
  HardDrive,
  Link2,
  MoreVertical,
  Pencil,
  Search,
  Trash2
} from 'lucide-react';
import { toast } from 'sonner';
import type { RecordingDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { ThumbImage, formatBytes, formatDuration, thumbStyle } from '@/components/app/ui';
import {
  Menu,
  MenuItem,
  MenuSeparator,
  PageSkeleton,
  useConfirm
} from '@/components/app/primitives';

type Filter = 'all' | 'public' | 'hidden' | 'processing' | 'failed';
type Sort = 'newest' | 'oldest' | 'longest' | 'largest';

const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['public', 'Public'],
  ['hidden', 'Hidden'],
  ['processing', 'Processing'],
  ['failed', 'Failed']
];

const matches = (r: RecordingDTO, f: Filter) =>
  f === 'all' ||
  (f === 'public' && r.status === 'READY' && r.published) ||
  (f === 'hidden' && r.status === 'READY' && !r.published) ||
  (f === 'processing' && r.status === 'RECORDING') ||
  (f === 'failed' && r.status === 'FAILED');

const EMPTY: Record<Filter, string> = {
  all: 'No recordings yet. Every broadcast is saved automatically when “Save a replay” is on.',
  public: 'No public replays.',
  hidden: 'No hidden replays.',
  processing: 'Nothing is recording right now.',
  failed: 'No failed recordings.'
};

function hoursText(seconds: number) {
  const h = seconds / 3600;
  return h >= 1 ? `${h.toFixed(1)} h` : `${Math.round(seconds / 60)} min`;
}

export default function RecordingsPage() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useRequireSession();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('newest');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['recordings', 'mine'],
    queryFn: api.recordings.mine,
    enabled: !!user,
    refetchInterval: 10_000
  });
  const list = useMemo(() => data ?? [], [data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['recordings', 'mine'] });

  const counts = useMemo(() => {
    const c = {} as Record<Filter, number>;
    for (const [f] of FILTERS) c[f] = list.filter((r) => matches(r, f)).length;
    return c;
  }, [list]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return list
      .filter((r) => matches(r, filter) && (!term || r.title.toLowerCase().includes(term)))
      .sort((a, b) =>
        sort === 'oldest'
          ? new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime()
          : sort === 'longest'
            ? b.durationSeconds - a.durationSeconds
            : sort === 'largest'
              ? b.sizeBytes - a.sizeBytes
              : new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
      );
  }, [list, filter, sort, q]);

  const ready = list.filter((r) => r.status === 'READY');
  const totalSeconds = ready.reduce((a, r) => a + r.durationSeconds, 0);
  const totalBytes = list.reduce((a, r) => a + r.sizeBytes, 0);
  const publicCount = ready.filter((r) => r.published).length;

  const selectable = shown.filter((r) => r.status !== 'RECORDING');
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const toggleSel = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const setPublished = async (r: RecordingDTO, published: boolean) => {
    try {
      await api.recordings.setPublished(r.id, published);
      toast.success(published ? 'Replay is public.' : 'Replay hidden from viewers.');
      void refresh();
    } catch {
      toast.error('Could not update the recording.');
    }
  };

  const remove = async (r: RecordingDTO) => {
    const ok = await confirm({
      title: 'Delete this recording?',
      description: `"${r.title}" and its video files will be removed. This cannot be undone.`,
      confirmLabel: 'Delete recording',
      danger: true
    });
    if (!ok) return;
    try {
      await api.recordings.remove(r.id);
      toast.success('Recording deleted.');
      void refresh();
    } catch {
      toast.error('Could not delete the recording.');
    }
  };

  const bulk = async (action: 'publish' | 'hide' | 'delete') => {
    const ids = [...selected];
    if (!ids.length) return;
    if (action === 'delete') {
      const ok = await confirm({
        title: `Delete ${ids.length} recording${ids.length === 1 ? '' : 's'}?`,
        description: 'Their video files will be removed. This cannot be undone.',
        confirmLabel: 'Delete',
        danger: true
      });
      if (!ok) return;
    }
    setBusy(true);
    const results = await Promise.allSettled(
      ids.map((id) =>
        action === 'delete'
          ? api.recordings.remove(id)
          : api.recordings.setPublished(id, action === 'publish')
      )
    );
    setBusy(false);
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed) toast.error(`${failed} of ${ids.length} could not be updated.`);
    else
      toast.success(
        action === 'delete'
          ? `Deleted ${ids.length} recording${ids.length === 1 ? '' : 's'}.`
          : `${ids.length} replay${ids.length === 1 ? '' : 's'} ${action === 'publish' ? 'made public' : 'hidden'}.`
      );
    setSelected(new Set());
    void refresh();
  };

  const copyLink = async (r: RecordingDTO) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/vod/${r.id}`);
      toast.success('Replay link copied.');
    } catch {
      toast.error('Could not copy the link.');
    }
  };

  if (!user || isLoading) return <PageSkeleton cards={4} />;

  return (
    <div className="sl-content">
      <header className="sl-dash-head">
        <div>
          <h1>Recordings</h1>
          <p>
            Every broadcast is saved in all qualities while “Save a replay” is on. Choose what
            viewers can watch.
          </p>
        </div>
      </header>

      <div className="sl-stats">
        <div className="sl-stat">
          <div className="sl-stat-top">
            <span className="sl-stat-ic">
              <Clapperboard size={16} />
            </span>
            Replays
          </div>
          <div className="sl-stat-value">{ready.length}</div>
          <div className="sl-stat-hint">
            {counts.processing ? `${counts.processing} recording now` : 'Ready to watch'}
          </div>
        </div>
        <div className="sl-stat">
          <div className="sl-stat-top">
            <span className="sl-stat-ic">
              <Clock size={16} />
            </span>
            Total length
          </div>
          <div className="sl-stat-value">{hoursText(totalSeconds)}</div>
          <div className="sl-stat-hint">Across all replays</div>
        </div>
        <div className="sl-stat">
          <div className="sl-stat-top">
            <span className="sl-stat-ic">
              <HardDrive size={16} />
            </span>
            Storage used
          </div>
          <div className="sl-stat-value">{formatBytes(totalBytes)}</div>
          <div className="sl-stat-hint">All qualities included</div>
        </div>
        <div className="sl-stat">
          <div className="sl-stat-top">
            <span className="sl-stat-ic">
              <Eye size={16} />
            </span>
            Visibility
          </div>
          <div className="sl-stat-value">
            {publicCount}
            <span className="sl-stat-of"> / {ready.length} public</span>
          </div>
          <div className="sl-stat-hint">{ready.length - publicCount} hidden from viewers</div>
        </div>
      </div>

      <section className="sl-panel sl-content-panel" style={{ marginTop: 18 }}>
        <div className="sl-content-bar">
          <div className="sl-filter-tabs" role="tablist" aria-label="Filter recordings">
            {FILTERS.map(([f, label]) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                className={filter === f ? 'on' : ''}
                onClick={() => {
                  setFilter(f);
                  setSelected(new Set());
                }}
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
                placeholder="Search recordings"
                aria-label="Search recordings"
              />
            </label>
            <select
              className="sl-input sl-content-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              aria-label="Sort recordings"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="longest">Longest</option>
              <option value="largest">Largest</option>
            </select>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="sl-bulk-bar" role="region" aria-label="Bulk actions">
            <b>{selected.size} selected</b>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              disabled={busy}
              onClick={() => void bulk('publish')}
            >
              <Eye size={14} /> Make public
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              disabled={busy}
              onClick={() => void bulk('hide')}
            >
              <EyeOff size={14} /> Hide
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-sm sl-btn-danger"
              disabled={busy}
              onClick={() => void bulk('delete')}
            >
              <Trash2 size={14} /> Delete
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-sm sl-btn-quiet"
              onClick={() => setSelected(new Set())}
            >
              Clear
            </button>
          </div>
        )}

        {shown.length === 0 ? (
          <div className="sl-content-empty">
            <p>{q ? `No recordings match “${q}”.` : EMPTY[filter]}</p>
            {filter === 'all' && !q && (
              <Link href="/studio/streams" className="sl-btn sl-btn-primary">
                Go to streams
              </Link>
            )}
          </div>
        ) : (
          <table className="sl-table sl-streams-table sl-rec-table">
            <thead>
              <tr>
                <th className="sl-rec-check">
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={allSelected}
                    onChange={() =>
                      setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.id)))
                    }
                  />
                </th>
                <th>Replay</th>
                <th>Status</th>
                <th>Visibility</th>
                <th className="right">Length</th>
                <th className="right">Size</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const ready = r.status === 'READY';
                return (
                  <tr key={r.id} className={selected.has(r.id) ? 'sel' : ''}>
                    <td className="sl-rec-check">
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.title}`}
                        checked={selected.has(r.id)}
                        disabled={r.status === 'RECORDING'}
                        onChange={() => toggleSel(r.id)}
                      />
                    </td>
                    <td>
                      <Link href={ready ? `/vod/${r.id}` : '#'} className="sl-stream-cell">
                        <span className="sl-stream-thumb sl-thumb" style={thumbStyle(r.streamId)}>
                          <ThumbImage src={r.thumbnailUrl} />
                          {ready && (
                            <span className="sl-rec-dur">{formatDuration(r.durationSeconds)}</span>
                          )}
                        </span>
                        <span className="sl-stream-text">
                          <b>{r.title}</b>
                          <small>
                            {new Date(r.startedAt).toLocaleString(undefined, {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                            {r.category ? ` · ${r.category.name}` : ''}
                          </small>
                          {r.renditions.length > 0 && (
                            <span className="sl-rec-q">
                              {r.renditions.map((q) => (
                                <span key={q}>{q}</span>
                              ))}
                            </span>
                          )}
                        </span>
                      </Link>
                    </td>
                    <td>
                      <span
                        className={`sl-state ${
                          r.status === 'RECORDING'
                            ? 'sl-state-live'
                            : r.status === 'FAILED'
                              ? 'sl-state-bad'
                              : 'sl-state-ok'
                        }`}
                      >
                        {r.status === 'RECORDING'
                          ? 'Recording'
                          : r.status === 'FAILED'
                            ? 'Failed'
                            : 'Ready'}
                      </span>
                    </td>
                    <td>
                      {ready ? (
                        <label className="sl-vis-toggle">
                          <input
                            type="checkbox"
                            className="sl-switch"
                            checked={r.published}
                            onChange={() => void setPublished(r, !r.published)}
                            aria-label={`${r.published ? 'Hide' : 'Publish'} ${r.title}`}
                          />
                          <span>{r.published ? 'Public' : 'Hidden'}</span>
                        </label>
                      ) : (
                        <span className="sl-muted">—</span>
                      )}
                    </td>
                    <td className="right">{ready ? formatDuration(r.durationSeconds) : '—'}</td>
                    <td className="right">{r.sizeBytes ? formatBytes(r.sizeBytes) : '—'}</td>
                    <td className="right">
                      <div
                        className="sl-row"
                        style={{ justifyContent: 'flex-end', gap: 6, flexWrap: 'nowrap' }}
                      >
                        {ready && (
                          <Link href={`/vod/${r.id}`} className="sl-btn sl-btn-sm">
                            Watch
                          </Link>
                        )}
                        <Menu
                          width={220}
                          trigger={
                            <button
                              type="button"
                              className="sl-icon-btn"
                              aria-label={`More actions for ${r.title}`}
                            >
                              <MoreVertical size={17} />
                            </button>
                          }
                        >
                          {ready && (
                            <MenuItem href={`/vod/${r.id}`} icon={<ExternalLink size={15} />}>
                              Open replay page
                            </MenuItem>
                          )}
                          {ready && (
                            <MenuItem onSelect={() => void copyLink(r)} icon={<Link2 size={15} />}>
                              Copy link
                            </MenuItem>
                          )}
                          <MenuItem
                            href={`/studio/analytics/${r.streamId}`}
                            icon={<ChartNoAxesColumn size={15} />}
                          >
                            Stream analytics
                          </MenuItem>
                          <MenuItem
                            href={`/studio/streams/${r.streamId}/edit`}
                            icon={<Pencil size={15} />}
                          >
                            Edit title &amp; thumbnail
                          </MenuItem>
                          {r.status !== 'RECORDING' && (
                            <>
                              <MenuSeparator />
                              <MenuItem
                                danger
                                onSelect={() => void remove(r)}
                                icon={<Trash2 size={15} />}
                              >
                                Delete
                              </MenuItem>
                            </>
                          )}
                        </Menu>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
