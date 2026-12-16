import Link from 'next/link';
import type { ReactNode } from 'react';
import type { RecordingDTO, StreamDTO, StreamStatus } from '@streamline/types';
import { Icon, type IconName } from './Icon';

const AVATAR_COLORS = ['#8B7BFF', '#4FB99F', '#6FB1EE', '#E8648C', '#F2A33A', '#5B46F5', '#22A06B'];

/** "1 watching", "1.2K watching". */
export function formatViewers(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

/** 3725 -> "1:02:05", 95 -> "1:35". */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Deterministic gradient "thumbnail" until real stream thumbnails exist. */
/** Flat placeholder colour for a thumbnail that has no image yet (no decorative gradients). */
const FLATS = ['#2b2f33', '#2e2b33', '#2b3330', '#33302b', '#2b2e36', '#332b2f'];
export function thumbStyle(seed: string): React.CSSProperties {
  return { background: FLATS[hash(seed) % FLATS.length] };
}

export function Avatar({
  name,
  size = 38,
  src
}: {
  name: string;
  size?: number;
  src?: string | null;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt=""
        className="sl-avatar"
        style={{ width: size, height: size, objectFit: 'cover' }}
      />
    );
  }
  return (
    <span
      className="sl-avatar"
      style={{
        background: AVATAR_COLORS[hash(name) % AVATAR_COLORS.length],
        width: size,
        height: size,
        fontSize: Math.round(size / 3)
      }}
      aria-hidden="true"
    >
      {name.slice(0, 2).toUpperCase()}
    </span>
  );
}

const STATUS: Record<StreamStatus, { label: string; color: string; cls: string }> = {
  OFFLINE: { label: 'Offline', color: 'var(--text-subtle)', cls: '' },
  STARTING: { label: 'Starting', color: 'var(--amber)', cls: 'spin' },
  LIVE: { label: 'Live', color: 'var(--live)', cls: 'pulse' },
  ENDED: { label: 'Ended', color: 'var(--green)', cls: '' }
};

export function StatusPill({ status }: { status: StreamStatus }) {
  const s = STATUS[status];
  return (
    <span className={`sl-pill ${s.cls}`} style={{ ['--c' as string]: s.color }}>
      <i />
      {s.label}
    </span>
  );
}

/** Real thumbnail over the gradient; hidden if it is missing (e.g. just went live). */
export function ThumbImage({ src, live }: { src: string | null; live?: boolean }) {
  if (!src) return null;
  // Live thumbnails change every ~30 s: bust caches on the same cadence.
  const url = live ? `${src}?t=${Math.floor(Date.now() / 30000)}` : src;
  return (
    <img
      src={url}
      alt=""
      className="sl-thumb-img"
      loading="lazy"
      onError={(e) => (e.currentTarget.style.display = 'none')}
    />
  );
}

export function StreamCard({ stream }: { stream: StreamDTO }) {
  const live = stream.status === 'LIVE';
  return (
    <Link href={`/watch/${stream.id}`} className="sl-vcard">
      <div className="sl-thumb" style={thumbStyle(stream.id)}>
        <ThumbImage src={stream.thumbnailUrl} live={live} />
        {live && <span className="sl-badge sl-badge-live sl-thumb-tl">Live</span>}
        {stream.isMature && <span className="sl-badge sl-badge-mature sl-thumb-tr">18+</span>}
        <span className="sl-thumb-bl">
          {live
            ? stream.reconnecting
              ? 'Reconnecting…'
              : `${formatViewers(stream.viewerCount)} watching`
            : stream.endedAt
              ? `Ended ${new Date(stream.endedAt).toLocaleDateString()}`
              : 'Offline'}
        </span>
      </div>
      <div className="sl-vmeta">
        <Avatar name={stream.creator.username} />
        <div>
          <b>{stream.title}</b>
          <small>
            {stream.creator.username}
            {stream.category ? ` · ${stream.category.name}` : ''}
            {live && !stream.qualities.includes('source') ? ` · up to ${stream.qualities[0]}` : ''}
          </small>
        </div>
      </div>
    </Link>
  );
}

export function RecordingCard({
  recording,
  hideCreator
}: {
  recording: RecordingDTO;
  /** On a channel page the creator is obvious: show views and date only. */
  hideCreator?: boolean;
}) {
  return (
    <Link href={`/vod/${recording.id}`} className="sl-vcard">
      <div className="sl-thumb" style={thumbStyle(recording.streamId)}>
        <ThumbImage src={recording.thumbnailUrl} />
        <span className="sl-badge sl-badge-dark sl-thumb-tl">Replay</span>
        {recording.isMature && <span className="sl-badge sl-badge-mature sl-thumb-tr">18+</span>}
        <span className="sl-thumb-bl">{formatDuration(recording.durationSeconds)}</span>
      </div>
      <div className={`sl-vmeta${hideCreator ? ' no-avatar' : ''}`}>
        {!hideCreator && <Avatar name={recording.creator.username} />}
        <div>
          <b>{recording.title}</b>
          <small>
            {hideCreator ? '' : `${recording.creator.username} · `}
            {formatViewers(recording.viewCount ?? 0)} view{recording.viewCount === 1 ? '' : 's'} ·{' '}
            {new Date(recording.startedAt).toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'short',
              year: 'numeric'
            })}
            {recording.category && !hideCreator ? ` · ${recording.category.name}` : ''}
          </small>
        </div>
      </div>
    </Link>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="sl-empty">
      <b>{title}</b>
      {children}
    </div>
  );
}

export function ComingSoon({
  icon,
  title,
  description,
  planned,
  phase
}: {
  icon: IconName;
  title: string;
  description: string;
  planned: string[];
  phase: string;
}) {
  return (
    <div className="sl-soon">
      <div className="sl-soon-icon">
        <Icon name={icon} size={26} />
      </div>
      <span className="sl-badge sl-badge-primary">Coming in {phase}</span>
      <h2 style={{ marginTop: 14 }}>{title}</h2>
      <p>{description}</p>
      <ul>
        {planned.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <div>
        <Link href="/" className="sl-btn">
          Back to Discover
        </Link>
      </div>
    </div>
  );
}

export function Alert({ kind, children }: { kind: 'error' | 'ok'; children: ReactNode }) {
  return (
    <div className={`sl-alert sl-alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}
