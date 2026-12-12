'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { StreamDTO, StreamKeyInfo } from '@streamline/types';
import { api } from '../../../lib/api';
import { useRequireSession } from '../../../lib/session';
import { Alert, EmptyState, StatusPill } from '../../../components/app/ui';
import { CreateStreamForm, StreamsTable } from '../../../components/app/streams';
import { Icon } from '../../../components/app/Icon';

export default function OverviewPage() {
  const { user } = useRequireSession();
  const [streams, setStreams] = useState<StreamDTO[] | null>(null);
  const [keyInfo, setKeyInfo] = useState<StreamKeyInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.streams
      .mine()
      .then(setStreams)
      .catch(() => setError('Could not load your streams.'));
  }, []);

  useEffect(() => {
    if (!user) return;
    load();
    api.streamKey
      .get()
      .then(setKeyInfo)
      .catch(() => undefined);
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [user, load]);

  const remove = async (s: StreamDTO) => {
    if (!window.confirm(`Delete "${s.title}"? This cannot be undone.`)) return;
    try {
      await api.streams.remove(s.id);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the stream');
    }
  };

  if (!user || streams === null) return <p className="sl-muted">Loading…</p>;

  const active = streams.find((s) => s.status === 'LIVE' || s.status === 'STARTING');
  const ended = streams.filter((s) => s.status === 'ENDED').length;
  const lastLive = streams
    .map((s) => s.startedAt)
    .filter((d): d is string => !!d)
    .sort()
    .at(-1);

  return (
    <>
      {error && <Alert kind="error">{error}</Alert>}

      <div className="sl-grid-4">
        <div className="sl-card">
          <div className="sl-card-head">Broadcast status</div>
          <div className="sl-card-body">
            {active ? (
              <>
                <StatusPill status={active.status} />
                <p className="sl-muted" style={{ marginTop: 14, lineHeight: 1.5 }}>
                  {active.title}
                </p>
                <Link href={`/studio/${active.id}`} className="sl-btn sl-btn-sm sl-mt">
                  Open Studio
                </Link>
              </>
            ) : (
              <>
                <div className="sl-big">Offline</div>
                <p className="sl-muted" style={{ marginTop: 14 }}>
                  {lastLive
                    ? `Last live ${new Date(lastLive).toLocaleString()}`
                    : 'You have not gone live yet'}
                </p>
              </>
            )}
          </div>
        </div>
        <div className="sl-card">
          <div className="sl-card-head">Streams</div>
          <div className="sl-card-body">
            <div className="sl-big">{streams.length}</div>
            <p className="sl-muted" style={{ marginTop: 14 }}>
              Stream setups you have created
            </p>
          </div>
        </div>
        <div className="sl-card">
          <div className="sl-card-head">Broadcasts</div>
          <div className="sl-card-body">
            <div className="sl-big">{ended}</div>
            <p className="sl-muted" style={{ marginTop: 14 }}>
              Streams that have gone live and ended
            </p>
          </div>
        </div>
        <div className="sl-card">
          <div className="sl-card-head">Stream key</div>
          <div className="sl-card-body">
            <div className="sl-big" style={{ fontSize: 26 }}>
              {keyInfo?.exists ? 'Ready' : 'Not set'}
            </div>
            <p className="sl-muted" style={{ marginTop: 14 }}>
              {keyInfo?.exists
                ? `Starts with ${keyInfo.prefix}… (for OBS)`
                : 'Only needed for OBS / encoders'}
            </p>
          </div>
        </div>
      </div>

      <div className="sl-grid-main sl-mt">
        <div className="sl-card">
          <div className="sl-card-head">Your streams</div>
          {streams.length === 0 ? (
            <EmptyState title="No streams yet">Create your first stream to get started.</EmptyState>
          ) : (
            <div style={{ marginTop: 8 }}>
              <StreamsTable streams={streams} onDelete={remove} />
            </div>
          )}
        </div>
        <div className="sl-stack">
          <div className="sl-card">
            <div className="sl-card-head">Create a stream</div>
            <div className="sl-card-body">
              <CreateStreamForm />
            </div>
          </div>
          <div className="sl-card">
            <div className="sl-card-head">Analytics</div>
            <div className="sl-card-body sl-muted" style={{ lineHeight: 1.6 }}>
              Viewer counts, watch time and engagement charts arrive with analytics in Phase 5.
              <div className="sl-mt">
                <Link href="/settings" className="sl-btn sl-btn-sm">
                  <Icon name="key" size={15} />
                  Manage stream key
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
