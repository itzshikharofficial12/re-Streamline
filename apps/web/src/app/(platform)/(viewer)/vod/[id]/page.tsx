'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Flag,
  Globe,
  Maximize2,
  MessageSquare,
  Minimize2,
  Share2,
  ThumbsUp,
  Users
} from 'lucide-react';
import type { RecordingDTO, RecordingViewerState } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { languageName } from '@/lib/language';
import type { PlayerControls } from '@/components/app/VideoPlayer';
import { Modal, PlayerSkeleton, toast } from '@/components/app/primitives';
import { AgeGate, PaidPromotionChip, useAgeGate } from '@/components/app/StreamNotices';
import { FollowButton } from '@/components/app/FollowButton';
import { ReportDialog } from '@/components/app/ReportDialog';
import {
  Avatar,
  EmptyState,
  ThumbImage,
  formatDuration,
  formatViewers,
  thumbStyle
} from '@/components/app/ui';
import { ChatReplay } from '@/components/vod/ChatReplay';

// The player (Video.js + hls.js) is large; load it only when a video is shown.
const VideoPlayer = dynamic(
  () => import('@/components/app/VideoPlayer').then((m) => m.VideoPlayer),
  { ssr: false, loading: () => <div className="sl-vplayer" /> }
);

const AUTOPLAY_KEY = 'sl-autoplay-next';
const THEATER_KEY = 'sl-theater';
const SAVE_EVERY_MS = 15_000;
const COUNTDOWN = 8;

/** `?t=90`, `?t=1m30s` or `?t=1:30` -> seconds */
function parseT(v: string | null): number | null {
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v);
  const clock = v.match(/^(?:(\d+):)?(\d+):(\d{1,2})$/);
  if (clock) return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (m && (m[1] || m[2] || m[3]))
    return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return null;
}

function ShareDialog({
  rec,
  time,
  onClose
}: {
  rec: RecordingDTO;
  time: number;
  onClose: () => void;
}) {
  const [atTime, setAtTime] = useState(time >= 5);
  const [copied, setCopied] = useState(false);
  const base =
    typeof window !== 'undefined' ? `${window.location.origin}/vod/${rec.id}` : `/vod/${rec.id}`;
  const url = atTime ? `${base}?t=${Math.floor(time)}` : base;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error('Could not copy the link.');
    }
  };
  const canNative = typeof navigator !== 'undefined' && 'share' in navigator;
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Share this replay">
      <div className="sl-share">
        <div className="sl-share-link">
          <input
            className="sl-input"
            readOnly
            value={url}
            aria-label="Link"
            onFocus={(e) => e.target.select()}
          />
          <button type="button" className="sl-btn sl-btn-primary" onClick={() => void copy()}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <label className="sl-check">
          <input type="checkbox" checked={atTime} onChange={(e) => setAtTime(e.target.checked)} />
          Start at {formatDuration(Math.floor(time))}
        </label>
        {canNative && (
          <button
            type="button"
            className="sl-btn"
            onClick={() => void navigator.share({ title: rec.title, url }).catch(() => undefined)}
          >
            <Share2 size={15} /> More sharing options
          </button>
        )}
      </div>
    </Modal>
  );
}

function UpNextList({
  items,
  autoplay,
  setAutoplay
}: {
  items: RecordingDTO[];
  autoplay: boolean;
  setAutoplay: (v: boolean) => void;
}) {
  return (
    <div className="sl-upnext">
      <label className="sl-upnext-auto">
        <span>
          <b>Autoplay</b>
          <small>Play the next replay when this one ends</small>
        </span>
        <input
          type="checkbox"
          className="sl-switch"
          checked={autoplay}
          onChange={(e) => setAutoplay(e.target.checked)}
          aria-label="Autoplay next replay"
        />
      </label>
      {items.length === 0 ? (
        <p className="sl-muted" style={{ margin: '8px 4px' }}>
          No other replays yet.
        </p>
      ) : (
        <ul>
          {items.map((r) => (
            <li key={r.id}>
              <Link href={`/vod/${r.id}`} className="sl-upnext-item">
                <span className="sl-upnext-thumb sl-thumb" style={thumbStyle(r.id)}>
                  <ThumbImage src={r.thumbnailUrl} />
                  <span className="sl-rec-dur">{formatDuration(r.durationSeconds)}</span>
                </span>
                <span className="sl-upnext-meta">
                  <b title={r.title}>{r.title}</b>
                  <small>{r.creator.username}</small>
                  <small>
                    {formatViewers(r.viewCount)} view{r.viewCount === 1 ? '' : 's'} ·{' '}
                    {new Date(r.startedAt).toLocaleDateString(undefined, {
                      day: 'numeric',
                      month: 'short'
                    })}
                  </small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Vod() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useSession();
  const qc = useQueryClient();
  const controls = useRef<PlayerControls | null>(null);

  const { data, error } = useQuery({
    queryKey: ['recording', id, user?.id ?? 'anon'],
    queryFn: () => api.recordings.getWithViewer(id),
    retry: false
  });
  const rec = data?.recording;
  const [viewer, setViewer] = useState<RecordingViewerState | null>(null);
  const [likeCount, setLikeCount] = useState(0);
  const [viewCount, setViewCount] = useState(0);
  useEffect(() => {
    if (!data) return;
    setViewer(data.viewer);
    setLikeCount(data.recording.likeCount);
    setViewCount(data.recording.viewCount);
  }, [data]);

  const [ageOk, confirmAge] = useAgeGate(`rec:${id}`, !!rec?.isMature, rec?.creator.id);
  const { data: channel } = useQuery({
    queryKey: ['channel', rec?.creator.username],
    queryFn: () => api.users.channel(rec!.creator.username),
    enabled: !!rec
  });
  const { data: fromCreator } = useQuery({
    queryKey: ['recordings', 'creator', rec?.creator.username, id],
    queryFn: () => api.recordings.list({ creator: rec!.creator.username, exclude: id, limit: 8 }),
    enabled: !!rec
  });
  const { data: sameCategory } = useQuery({
    queryKey: ['recordings', 'category', rec?.category?.slug, id],
    queryFn: () => api.recordings.list({ category: rec!.category!.slug, exclude: id, limit: 8 }),
    enabled: !!rec?.category
  });
  const { data: latest } = useQuery({
    queryKey: ['recordings', 'latest', id],
    queryFn: () => api.recordings.list({ exclude: id, limit: 8 }),
    enabled: !!rec
  });
  // More from this creator first, then the same category, then the latest replays.
  const upNext = useMemo(() => {
    const seen = new Set<string>();
    return [
      ...(fromCreator?.recordings ?? []),
      ...(sameCategory?.recordings ?? []),
      ...(latest?.recordings ?? [])
    ]
      .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
      .slice(0, 10);
  }, [fromCreator, sameCategory, latest]);

  const [time, setTime] = useState(0);
  const [tab, setTab] = useState<'chat' | 'next'>('chat');
  const [theater, setTheater] = useState(false);
  const [autoplay, setAutoplayState] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  useEffect(() => {
    setTheater(localStorage.getItem(THEATER_KEY) === '1');
    setAutoplayState(localStorage.getItem(AUTOPLAY_KEY) !== '0');
  }, []);
  const setAutoplay = (v: boolean) => {
    setAutoplayState(v);
    localStorage.setItem(AUTOPLAY_KEY, v ? '1' : '0');
  };
  const toggleTheater = () =>
    setTheater((t) => {
      localStorage.setItem(THEATER_KEY, t ? '0' : '1');
      return !t;
    });

  // Where to start: an explicit ?t= link wins over "resume where you left off".
  const linkT = parseT(params.get('t'));
  const startAt = linkT ?? viewer?.resumeAt ?? null;
  const resumeToast = useRef(false);
  useEffect(() => {
    if (linkT === null && viewer?.resumeAt && !resumeToast.current) {
      resumeToast.current = true;
      toast(`Resuming at ${formatDuration(viewer.resumeAt)}`, {
        action: { label: 'Start over', onClick: () => controls.current?.seek(0) }
      });
    }
  }, [viewer, linkT]);

  // First play: count the view and add it to "Recently watched". Then save progress.
  const started = useRef<string | null>(null);
  const lastSave = useRef(0);
  const save = (t: number) => {
    if (!user) return;
    lastSave.current = Date.now();
    void api.recordings.markWatched(id, t).catch(() => undefined);
  };
  const onPlay = () => {
    setCountdown(null);
    if (started.current === id) return;
    started.current = id;
    api.recordings
      .view(id)
      .then(setViewCount)
      .catch(() => undefined);
    if (user) {
      api.recordings
        .markWatched(id, controls.current?.currentTime())
        .then(() => qc.invalidateQueries({ queryKey: ['recordings', 'history'] }))
        .catch(() => undefined);
      lastSave.current = Date.now();
    }
  };
  const onTime = (t: number) => {
    setTime(t);
    if (user && started.current === id && Date.now() - lastSave.current > SAVE_EVERY_MS) save(t);
  };
  const next = upNext[0];
  const onEnded = () => {
    if (user) save(rec?.durationSeconds ?? time);
    if (autoplay && next) setCountdown(COUNTDOWN);
  };
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      if (next) router.push(`/vod/${next.id}`);
      return;
    }
    const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown, next, router]);

  // Reset per-replay state when navigating to another one.
  useEffect(() => {
    setTime(0);
    setCountdown(null);
    setExpanded(false);
    resumeToast.current = false;
  }, [id]);

  const like = async () => {
    if (!user) return router.push('/login');
    const want = !viewer?.liked;
    setViewer((v) => (v ? { ...v, liked: want } : v));
    setLikeCount((c) => c + (want ? 1 : -1));
    try {
      const res = await api.recordings.like(id, want);
      setLikeCount(res.likeCount);
    } catch {
      setViewer((v) => (v ? { ...v, liked: !want } : v));
      setLikeCount((c) => c + (want ? -1 : 1));
      toast.error('Could not update your like.');
    }
  };

  if (error) {
    return (
      <div className="sl-card">
        <EmptyState
          title={
            error instanceof ApiError && error.status === 404
              ? 'Recording not found.'
              : 'Could not load this recording.'
          }
        >
          <Link href="/discover" className="sl-btn" style={{ marginTop: 12 }}>
            Back to Discover
          </Link>
        </EmptyState>
      </div>
    );
  }
  if (!rec) return <PlayerSkeleton />;

  const lang = languageName(rec.language);
  const player = (
    <div className="sl-player sl-vod-player">
      {!ageOk ? (
        <AgeGate onConfirm={confirmAge} />
      ) : rec.playbackUrl ? (
        <>
          <VideoPlayer
            key={rec.id}
            src={rec.playbackUrl}
            title={rec.title}
            startAt={startAt}
            controlsRef={controls}
            onPlay={onPlay}
            onPause={(t) => user && started.current === id && save(t)}
            onTimeUpdate={onTime}
            onEnded={onEnded}
          />
          {rec.paidPromotion && (
            <div className="sl-player-tr">
              <PaidPromotionChip overlay />
            </div>
          )}
          {countdown !== null && next && (
            <div className="sl-upnext-overlay" role="dialog" aria-label="Up next">
              <span className="sl-muted">Up next in {countdown}s</span>
              <div className="sl-upnext-overlay-card">
                <span className="sl-upnext-thumb sl-thumb" style={thumbStyle(next.id)}>
                  <ThumbImage src={next.thumbnailUrl} />
                </span>
                <span>
                  <b>{next.title}</b>
                  <small>{next.creator.username}</small>
                </span>
              </div>
              <div className="sl-row" style={{ gap: 8 }}>
                <button type="button" className="sl-btn" onClick={() => setCountdown(null)}>
                  Cancel
                </button>
                <Link href={`/vod/${next.id}`} className="sl-btn sl-btn-primary">
                  Play now
                </Link>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="sl-player-state">
          <div>
            <b>
              {rec.status === 'RECORDING' ? 'Still recording' : 'This recording is not available'}
            </b>
            {rec.status === 'RECORDING' ? 'It will be ready shortly after the broadcast ends.' : ''}
          </div>
        </div>
      )}
    </div>
  );

  const side = (
    <aside className="sl-card sl-vod-side" aria-label="Chat replay and up next">
      <div className="sl-vod-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chat'}
          className={tab === 'chat' ? 'on' : ''}
          onClick={() => setTab('chat')}
        >
          <MessageSquare size={15} /> Chat replay
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'next'}
          className={tab === 'next' ? 'on' : ''}
          onClick={() => setTab('next')}
        >
          Up next
          {upNext.length > 0 && <span>{upNext.length}</span>}
        </button>
      </div>
      {tab === 'chat' ? (
        <ChatReplay
          recordingId={rec.id}
          currentTime={time}
          onSeek={(t) => controls.current?.seek(t)}
        />
      ) : (
        <UpNextList items={upNext} autoplay={autoplay} setAutoplay={setAutoplay} />
      )}
    </aside>
  );

  const info = (
    <div className="sl-vod-info">
      <h1 className="sl-vod-title">{rec.title}</h1>
      <div className="sl-vod-bar">
        <div className="sl-vod-channel">
          <Link
            href={`/channel/${rec.creator.username}`}
            aria-label={`${rec.creator.username}'s channel`}
          >
            <Avatar name={rec.creator.username} size={44} src={channel?.avatarUrl ?? null} />
          </Link>
          <div>
            <Link href={`/channel/${rec.creator.username}`}>
              <b>{channel?.displayName || rec.creator.username}</b>
            </Link>
            <small>
              {channel
                ? `${formatViewers(channel.followerCount)} follower${channel.followerCount === 1 ? '' : 's'}`
                : `@${rec.creator.username}`}
            </small>
          </div>
          {channel && !channel.isSelf && (
            <FollowButton
              key={channel.username}
              username={channel.username}
              initialFollowing={channel.isFollowing}
            />
          )}
        </div>
        <div className="sl-vod-actions">
          <button
            type="button"
            className={`sl-btn sl-vod-like ${viewer?.liked ? 'on' : ''}`}
            onClick={() => void like()}
            aria-pressed={!!viewer?.liked}
            aria-label={viewer?.liked ? 'Remove like' : 'Like this replay'}
          >
            <ThumbsUp size={16} fill={viewer?.liked ? 'currentColor' : 'none'} />
            {likeCount > 0 ? formatViewers(likeCount) : 'Like'}
          </button>
          <button type="button" className="sl-btn" onClick={() => setSharing(true)}>
            <Share2 size={16} /> Share
          </button>
          {user && user.id !== rec.creator.id && (
            <button
              type="button"
              className="sl-btn"
              onClick={() => setReporting(true)}
              aria-label="Report this replay"
            >
              <Flag size={16} />
            </button>
          )}
          <button
            type="button"
            className="sl-btn sl-vod-theater"
            onClick={toggleTheater}
            aria-pressed={theater}
            title={theater ? 'Default view' : 'Theater mode'}
          >
            {theater ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            <span>{theater ? 'Default view' : 'Theater'}</span>
          </button>
        </div>
      </div>

      <section className={`sl-vod-desc ${expanded ? 'open' : ''}`}>
        <div className="sl-vod-stats">
          <b>
            {viewCount.toLocaleString()} view{viewCount === 1 ? '' : 's'}
          </b>
          <span>
            Streamed{' '}
            {new Date(rec.startedAt).toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'short',
              year: 'numeric'
            })}
          </span>
          <span>{formatDuration(rec.durationSeconds)}</span>
          {rec.peakViewers > 0 && (
            <span className="sl-vod-inline">
              <Users size={13} /> Peak {formatViewers(rec.peakViewers)} live
            </span>
          )}
        </div>
        <div className="sl-vod-chips">
          {rec.category && (
            <Link href={`/browse?category=${rec.category.slug}`} className="sl-vod-chip">
              {rec.category.name}
            </Link>
          )}
          {lang && (
            <span className="sl-vod-chip">
              <Globe size={12} /> {lang}
            </span>
          )}
          {rec.isMature && <span className="sl-badge sl-badge-mature">18+</span>}
          {rec.paidPromotion && <PaidPromotionChip />}
          {rec.tags.map((t) => (
            <Link key={t} href={`/browse?tag=${encodeURIComponent(t)}`} className="sl-vod-tag">
              #{t}
            </Link>
          ))}
        </div>
        {rec.description ? (
          <p className="sl-vod-desc-text">{rec.description}</p>
        ) : (
          <p className="sl-vod-desc-text sl-muted">No description.</p>
        )}
        {expanded && (
          <dl className="sl-vod-more">
            <div>
              <dt>Qualities</dt>
              <dd>{rec.renditions.length ? rec.renditions.join(' · ') : 'Source'}</dd>
            </div>
            <div>
              <dt>Broadcast started</dt>
              <dd>{new Date(rec.startedAt).toLocaleString()}</dd>
            </div>
            <div>
              <dt>Likes</dt>
              <dd>{likeCount.toLocaleString()}</dd>
            </div>
            <div>
              <dt>Keyboard</dt>
              <dd>
                Space/K play · ←/→ or J/L seek · 0–9 jump · ↑/↓ volume · M mute · F fullscreen · I
                picture-in-picture
              </dd>
            </div>
          </dl>
        )}
        <button type="button" className="sl-vod-more-btn" onClick={() => setExpanded((e) => !e)}>
          {expanded ? 'Show less' : 'Show more'}
        </button>
      </section>
    </div>
  );

  return (
    <div className={`sl-vod ${theater ? 'theater' : ''}`}>
      {theater ? (
        <>
          {player}
          <div className="sl-vod-grid">
            {info}
            {side}
          </div>
        </>
      ) : (
        <div className="sl-vod-grid">
          <div className="sl-vod-main">
            {player}
            {info}
          </div>
          {side}
        </div>
      )}
      {sharing && (
        <ShareDialog
          rec={rec}
          time={controls.current?.currentTime() ?? time}
          onClose={() => setSharing(false)}
        />
      )}
      {reporting && (
        <ReportDialog
          target={{ targetType: 'STREAM', streamId: rec.streamId, label: 'replay' }}
          onClose={() => setReporting(false)}
        />
      )}
    </div>
  );
}

export default function VodPage() {
  return (
    <Suspense fallback={<PlayerSkeleton />}>
      <Vod />
    </Suspense>
  );
}
