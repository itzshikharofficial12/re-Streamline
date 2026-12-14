'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/lib/session';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { RecordingDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import dynamic from 'next/dynamic';

import { PlayerSkeleton } from '@/components/app/primitives';
import { AgeGate, PaidPromotionChip, useAgeGate } from '@/components/app/StreamNotices';
import { Avatar, EmptyState, RecordingCard, formatDuration } from '@/components/app/ui';

// The player (Video.js + hls.js) is large; load it only when a video is shown.
const VideoPlayer = dynamic(
  () => import('@/components/app/VideoPlayer').then((m) => m.VideoPlayer),
  { ssr: false, loading: () => <div className="sl-vplayer" /> }
);

export default function VodPage() {
  const { id } = useParams<{ id: string }>();
  const [rec, setRec] = useState<RecordingDTO | null>(null);
  const [more, setMore] = useState<RecordingDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ageOk, confirmAge] = useAgeGate(`rec:${id}`, !!rec?.isMature, rec?.creator.id);
  const { user } = useSession();
  const qc = useQueryClient();
  const recorded = useRef<string | null>(null);
  /** First play of this replay adds it to the viewer's "Recently watched". */
  const markWatched = () => {
    if (!user || recorded.current === id) return;
    recorded.current = id;
    api.recordings
      .markWatched(id)
      .then(() => qc.invalidateQueries({ queryKey: ['recordings', 'history'] }))
      .catch(() => (recorded.current = null));
  };

  useEffect(() => {
    api.recordings
      .get(id)
      .then((r) => {
        setRec(r);
        return api.recordings.list({ creator: r.creator.username, limit: 8 });
      })
      .then((list) => setMore(list.recordings.filter((r) => r.id !== id)))
      .catch((err) =>
        setError(
          err instanceof ApiError && err.status === 404
            ? 'Recording not found.'
            : 'Could not load this recording.'
        )
      );
  }, [id]);

  if (error) {
    return (
      <div className="sl-card">
        <EmptyState title={error}>
          <Link href="/discover" className="sl-btn" style={{ marginTop: 12 }}>
            Back to Discover
          </Link>
        </EmptyState>
      </div>
    );
  }
  if (!rec) return <PlayerSkeleton />;

  return (
    <>
      {!ageOk ? (
        <div className="sl-player">
          <AgeGate onConfirm={confirmAge} />
        </div>
      ) : rec.playbackUrl ? (
        <div className="sl-player">
          <VideoPlayer src={rec.playbackUrl} title={rec.title} onPlay={markWatched} />
          {rec.paidPromotion && (
            <div className="sl-player-tr">
              <PaidPromotionChip overlay />
            </div>
          )}
        </div>
      ) : (
        <div className="sl-player">
          <div className="sl-player-state">
            <div>
              <b>
                {rec.status === 'RECORDING' ? 'Still recording' : 'This recording is not available'}
              </b>
              {rec.status === 'RECORDING'
                ? 'It will be ready shortly after the broadcast ends.'
                : ''}
            </div>
          </div>
        </div>
      )}
      <div className="sl-row sl-between" style={{ marginTop: 18, alignItems: 'flex-start' }}>
        <div>
          <h2 style={{ fontSize: 21, fontWeight: 600, letterSpacing: '-0.02em', marginBottom: 12 }}>
            {rec.title}
          </h2>
          <div className="sl-row" style={{ gap: 12 }}>
            <Link href={`/channel/${rec.creator.username}`}>
              <Avatar name={rec.creator.username} size={46} />
            </Link>
            <div>
              <Link href={`/channel/${rec.creator.username}`}>
                <b>{rec.creator.username}</b>
              </Link>
              <div className="sl-muted" style={{ fontSize: 13, marginTop: 3 }}>
                Streamed {new Date(rec.startedAt).toLocaleString()} ·{' '}
                {formatDuration(rec.durationSeconds)}
                {rec.renditions.length ? ` · ${rec.renditions.join(' / ')}` : ''}
              </div>
            </div>
          </div>
        </div>
        <div className="sl-row" style={{ gap: 6 }}>
          {rec.isMature && <span className="sl-badge sl-badge-mature">18+</span>}
          {rec.paidPromotion && <PaidPromotionChip />}
          <span className="sl-badge sl-badge-soft">Replay</span>
        </div>
      </div>
      {more.length > 0 && (
        <>
          <div className="sl-section-head">
            <h2>More from {rec.creator.username}</h2>
          </div>
          <div className="sl-vgrid">
            {more.map((r) => (
              <RecordingCard key={r.id} recording={r} />
            ))}
          </div>
        </>
      )}
    </>
  );
}
