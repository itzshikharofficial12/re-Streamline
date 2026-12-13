'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { FollowingEntry, StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar, EmptyState, StreamCard } from '@/components/app/ui';
import { Icon } from '@/components/app/Icon';
import { CardGridSkeleton } from '@/components/app/primitives';

export default function FollowingPage() {
  const { user, loading } = useSession();
  const [following, setFollowing] = useState<FollowingEntry[] | null>(null);
  const [live, setLive] = useState<StreamDTO[]>([]);
  const [recent, setRecent] = useState<StreamDTO[]>([]);

  const load = useCallback(() => {
    api.users
      .following()
      .then(setFollowing)
      .catch(() => setFollowing([]));
    api.streams
      .list({ following: true, status: 'LIVE', limit: 50 })
      .then((r) => setLive(r.streams))
      .catch(() => undefined);
    api.streams
      .list({ following: true, status: 'ENDED', limit: 8 })
      .then((r) => setRecent(r.streams))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!user) return;
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [user, load]);

  const unfollow = async (username: string) => {
    await api.users.unfollow(username).catch(() => undefined);
    load();
  };

  if (loading) return <CardGridSkeleton count={4} />;
  if (!user) {
    return (
      <div className="sl-card">
        <EmptyState title="Follow creators to see them here">
          <p style={{ margin: '4px 0 16px' }}>
            Log in to follow channels and catch them when they go live.
          </p>
          <Link href="/login" className="sl-btn sl-btn-primary">
            Log in
          </Link>
        </EmptyState>
      </div>
    );
  }
  if (following === null) return <CardGridSkeleton count={4} />;

  return (
    <div className="sl-grid-main" style={{ gridTemplateColumns: '280px minmax(0, 1fr)' }}>
      <div className="sl-card" style={{ alignSelf: 'start' }}>
        <div className="sl-card-head">
          Channels you follow <span className="sl-badge sl-badge-soft">{following.length}</span>
        </div>
        <div className="sl-card-body">
          {following.length === 0 ? (
            <p className="sl-muted" style={{ lineHeight: 1.6 }}>
              You are not following anyone yet. Open a stream or channel and press Follow.
            </p>
          ) : (
            following.map((f) => (
              <div
                key={f.username}
                className="sl-row"
                style={{ padding: '9px 0', gap: 12, flexWrap: 'nowrap' }}
              >
                <Link href={`/channel/${f.username}`}>
                  <Avatar name={f.username} />
                </Link>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Link href={`/channel/${f.username}`}>
                    <b style={{ fontWeight: 600 }}>{f.username}</b>
                  </Link>
                  <div style={{ fontSize: 12 }}>
                    {f.liveStream ? (
                      <Link href={`/watch/${f.liveStream.id}`} style={{ color: 'var(--live)' }}>
                        ● Live now
                      </Link>
                    ) : (
                      <span className="sl-subtle">Offline</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  onClick={() => unfollow(f.username)}
                  aria-label={`Unfollow ${f.username}`}
                  title="Unfollow"
                >
                  <Icon name="heart" size={15} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div>
        <div className="sl-section-head" style={{ marginTop: 0 }}>
          <h2>Live from people you follow</h2>
        </div>
        {live.length === 0 ? (
          <div className="sl-card">
            <EmptyState title="Nobody you follow is live right now">
              <Link href="/discover" className="sl-btn" style={{ marginTop: 12 }}>
                Discover streams
              </Link>
            </EmptyState>
          </div>
        ) : (
          <div className="sl-vgrid">
            {live.map((s) => (
              <StreamCard key={s.id} stream={s} />
            ))}
          </div>
        )}

        <div className="sl-section-head">
          <h2>Recent broadcasts</h2>
        </div>
        {recent.length === 0 ? (
          <p className="sl-muted">No past broadcasts from channels you follow.</p>
        ) : (
          <div className="sl-vgrid">
            {recent.map((s) => (
              <StreamCard key={s.id} stream={s} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
