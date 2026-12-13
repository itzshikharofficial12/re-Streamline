'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { ChannelProfile, StreamDTO, StreamKeyInfo } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { Alert, EmptyState, StatusPill, formatViewers } from '@/components/app/ui';
import { CreateStreamForm, StreamsTable } from '@/components/app/streams';
import { Icon } from '@/components/app/Icon';
import { useConfirm } from '@/components/app/primitives';
import { PageSkeleton } from '@/components/app/primitives';

export default function OverviewPage() {
  const confirm = useConfirm();
  const { user } = useRequireSession();
  const [streams, setStreams] = useState<StreamDTO[] | null>(null);
  const [keyInfo, setKeyInfo] = useState<StreamKeyInfo | null>(null);
  const [channel, setChannel] = useState<ChannelProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const username = user?.username;
  const load = useCallback(() => {
    api.streams
      .mine()
      .then(setStreams)
      .catch(() => setError('Could not load your streams.'));
    if (username) {
      api.users
        .channel(username)
        .then(setChannel)
        .catch(() => undefined);
    }
  }, [username]);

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
    const ok = await confirm({
      title: 'Delete this stream?',
      description: `"${s.title}" will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete stream',
      danger: true
    });
    if (!ok) return;
    try {
      await api.streams.remove(s.id);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the stream');
    }
  };

  if (!user || streams === null) return <PageSkeleton cards={4} />;

  const active = streams.find((s) => s.status === 'LIVE' || s.status === 'STARTING');
  const ended = streams.filter((s) => s.status === 'ENDED').length;
  const bestPeak = streams.reduce((m, s) => Math.max(m, s.peakViewers), 0);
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
                <div className="sl-row">
                  <StatusPill status={active.status} />
                  {active.status === 'LIVE' && (
                    <span className="sl-badge sl-badge-soft">
                      {formatViewers(active.viewerCount)} watching
                    </span>
                  )}
                </div>
                <p className="sl-muted" style={{ marginTop: 14, lineHeight: 1.5 }}>
                  {active.reconnecting ? 'Reconnecting… · ' : ''}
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
          <div className="sl-card-head">Followers</div>
          <div className="sl-card-body">
            <div className="sl-big">{channel ? formatViewers(channel.followerCount) : '—'}</div>
            <p className="sl-muted" style={{ marginTop: 14 }}>
              <Link href={`/channel/${user.username}`} style={{ color: 'var(--primary)' }}>
                View your channel →
              </Link>
            </p>
          </div>
        </div>
        <div className="sl-card">
          <div className="sl-card-head">Peak viewers</div>
          <div className="sl-card-body">
            <div className="sl-big">{formatViewers(bestPeak)}</div>
            <p className="sl-muted" style={{ marginTop: 14 }}>
              Best concurrent audience across {ended} past broadcast{ended === 1 ? '' : 's'}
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
          <div className="sl-card-head">
            Your streams <span className="sl-badge sl-badge-soft">{streams.length}</span>
          </div>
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
            <div className="sl-card-head">Quick links</div>
            <div className="sl-card-body sl-muted" style={{ lineHeight: 1.6 }}>
              Watch time, followers and chat activity for every broadcast.
              <div className="sl-mt sl-row" style={{ gap: 8 }}>
                <Link href="/studio/analytics" className="sl-btn sl-btn-sm">
                  <Icon name="chart" size={15} />
                  Open analytics
                </Link>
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
