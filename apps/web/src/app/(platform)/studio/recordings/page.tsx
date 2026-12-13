'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { RecordingDTO, RecordingStatus } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import {
  Alert,
  EmptyState,
  ThumbImage,
  formatBytes,
  formatDuration,
  thumbStyle
} from '@/components/app/ui';
import { Icon } from '@/components/app/Icon';
import { useConfirm } from '@/components/app/primitives';
import { PageSkeleton } from '@/components/app/primitives';

const STATUS: Record<RecordingStatus, [string, string, string]> = {
  RECORDING: ['Recording', 'var(--live)', 'pulse'],
  READY: ['Ready', 'var(--green)', ''],
  FAILED: ['Failed', 'var(--pink)', '']
};

export default function RecordingsPage() {
  const confirm = useConfirm();
  const { user } = useRequireSession();
  const [list, setList] = useState<RecordingDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.recordings
      .mine()
      .then(setList)
      .catch(() => setError('Could not load recordings.'));
  }, []);

  useEffect(() => {
    if (!user) return;
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [user, load]);

  const toggle = async (r: RecordingDTO) => {
    try {
      const updated = await api.recordings.setPublished(r.id, !r.published);
      setList((l) => l?.map((x) => (x.id === r.id ? updated : x)) ?? l);
    } catch {
      setError('Could not update the recording.');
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
      load();
    } catch {
      setError('Could not delete the recording.');
    }
  };

  if (!user || list === null) return <PageSkeleton cards={0} />;
  const ready = list.filter((r) => r.status === 'READY');
  const totalBytes = list.reduce((a, r) => a + r.sizeBytes, 0);

  return (
    <>
      <div className="sl-page-head">
        <div>
          <h2>Recordings</h2>
          <p>
            Every broadcast is saved automatically in all qualities. Hide or delete any of them.
          </p>
        </div>
        <span className="sl-badge sl-badge-soft">
          {ready.length} ready · {formatBytes(totalBytes)}
        </span>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      <div className="sl-card">
        {list.length === 0 ? (
          <EmptyState title="No recordings yet">
            Go live and your broadcast will show up here when it ends.
          </EmptyState>
        ) : (
          <table className="sl-table">
            <thead>
              <tr>
                <th>Broadcast</th>
                <th>Status</th>
                <th>Visibility</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const [label, color, cls] = STATUS[r.status];
                return (
                  <tr key={r.id}>
                    <td>
                      <div className="sl-row" style={{ gap: 12, flexWrap: 'nowrap' }}>
                        <div
                          className="sl-thumb"
                          style={{
                            width: 96,
                            flex: 'none',
                            borderRadius: 8,
                            ...thumbStyle(r.streamId)
                          }}
                        >
                          <ThumbImage src={r.thumbnailUrl} />
                        </div>
                        <div>
                          {r.title}
                          <small>
                            {new Date(r.startedAt).toLocaleString()} ·{' '}
                            {formatDuration(r.durationSeconds)}
                            {r.sizeBytes ? ` · ${formatBytes(r.sizeBytes)}` : ''}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className={`sl-pill ${cls}`} style={{ ['--c' as string]: color }}>
                        <i />
                        {label}
                      </span>
                    </td>
                    <td>
                      <div className="sl-row" style={{ gap: 8 }}>
                        <button
                          type="button"
                          className={`sl-toggle ${r.published ? 'on' : ''}`}
                          aria-pressed={r.published}
                          aria-label={`Published: ${r.title}`}
                          onClick={() => toggle(r)}
                        />
                        <span className="sl-muted" style={{ fontSize: 13 }}>
                          {r.published ? 'Public' : 'Hidden'}
                        </span>
                      </div>
                    </td>
                    <td className="right">
                      <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        {r.status === 'READY' && (
                          <Link href={`/vod/${r.id}`} className="sl-btn sl-btn-sm">
                            Watch
                          </Link>
                        )}
                        <Link href={`/studio/analytics/${r.streamId}`} className="sl-btn sl-btn-sm">
                          Stats
                        </Link>
                        {r.status !== 'RECORDING' && (
                          <button
                            type="button"
                            className="sl-btn sl-btn-sm sl-btn-danger"
                            onClick={() => remove(r)}
                            aria-label={`Delete recording ${r.title}`}
                          >
                            <Icon name="trash" size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
