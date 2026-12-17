'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

type HlsLike = { liveSyncPosition?: number | null };

interface DvrState {
  /** Oldest second still in the rewind window. */
  start: number;
  /** The live edge (where "LIVE" playback sits). */
  edge: number;
  /** Current playback position. */
  pos: number;
}

const fmt = (s: number) => {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
};

/** Below this many seconds of rewind the bar is shown full (at live) but can't be dragged. */
const MIN_SCRUB = 10;
/** Within this of the live edge counts as "live". */
const EDGE_SLACK = 4;
/** Releasing past this fraction of the bar snaps back to live. */
const SNAP = 0.985;

/**
 * YouTube-style progress bar for live streams. The player's live skin has no timeline, so this
 * draws one just above the control row from the video's seekable range (the rewind window the
 * transcoder keeps) and hls.js's live-sync position (the live edge).
 *
 * - Red up to the playback position, a lighter rail from there to the live edge.
 * - Hover shows how far behind live a point is; click or drag to rewind; releasing near the end,
 *   pressing End, or the skin's LIVE button returns to live.
 * - Shown with the rest of the controls (fades with them). While the stream is younger than
 *   MIN_SCRUB seconds it is a full, non-draggable bar.
 */
export function LiveDvr({
  wrap,
  engine
}: {
  wrap: RefObject<HTMLDivElement | null>;
  engine: () => HlsLike | null;
}) {
  const [s, setS] = useState<DvrState | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const latest = useRef<DvrState | null>(null);
  latest.current = s;

  const video = () => wrap.current?.querySelector('video') ?? null;

  // The skin's LIVE button decides "live edge" with its own rules, which don't see the HLS
  // rewind window. Drive it from here: clicks jump to the edge, and the dot turns red at the
  // edge and grey when behind (classes on the player wrapper, styled in app.css).
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const goLive = (e: Event) => {
      const t = e.target as HTMLElement | null;
      const st = latest.current;
      if (!st || !t?.closest('.media-live-button')) return;
      if (e instanceof KeyboardEvent && e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      const v = el.querySelector('video');
      if (!v) return;
      v.currentTime = st.edge;
      void v.play().catch(() => undefined);
    };
    el.addEventListener('click', goLive, true);
    el.addEventListener('keydown', goLive, true);
    return () => {
      el.removeEventListener('click', goLive, true);
      el.removeEventListener('keydown', goLive, true);
      el.classList.remove('sl-dvr-on', 'sl-at-live');
    };
  }, [wrap]);

  useEffect(() => {
    const t = setInterval(() => {
      const v = video();
      if (!v || !v.seekable.length) return setS(null);
      const start = v.seekable.start(0);
      const end = v.seekable.end(v.seekable.length - 1);
      const sync = engine()?.liveSyncPosition;
      const edge =
        typeof sync === 'number' && Number.isFinite(sync) && sync > start
          ? Math.min(sync, end)
          : Math.max(start, end - 3);
      if (!Number.isFinite(start) || !Number.isFinite(edge)) return setS(null);
      setS({ start, edge, pos: v.currentTime });
    }, 250);
    return () => clearInterval(t);
    // `wrap` and `engine` are stable refs/callbacks from the player.
  }, [wrap, engine]);

  const span = s ? s.edge - s.start : 0;
  const scrubbable = span >= MIN_SCRUB;
  const atLive = !!s && drag === null && (!scrubbable || s.edge - s.pos < EDGE_SLACK);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    el.classList.toggle('sl-dvr-on', !!s);
    el.classList.toggle('sl-at-live', atLive);
  }, [wrap, s, atLive]);

  if (!s) return null;

  const ratioAt = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width === 0) return 1;
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  };
  const posRatio = !scrubbable ? 1 : (drag ?? Math.min(1, Math.max(0, (s.pos - s.start) / span)));
  const behind = (ratio: number) => (1 - ratio) * span;
  const tipAt = drag ?? hover;
  const tipText = (r: number) => (r > SNAP ? 'Live' : `−${fmt(behind(r))}`);

  const seekTo = (ratio: number) => {
    const v = video();
    if (!v) return;
    v.currentTime = ratio > SNAP ? s.edge : s.start + ratio * span;
    void v.play().catch(() => undefined);
  };

  return (
    <div
      className={`sl-dvr${drag !== null ? ' dragging' : ''}${scrubbable ? '' : ' fixed'}${atLive ? ' at-live' : ''}`}
    >
      <div
        ref={track}
        className="sl-dvr-track"
        role="slider"
        tabIndex={scrubbable ? 0 : -1}
        aria-label="Live stream position"
        aria-disabled={!scrubbable}
        aria-valuemin={-Math.round(span)}
        aria-valuemax={0}
        aria-valuenow={-Math.round(behind(posRatio))}
        aria-valuetext={atLive ? 'Live' : `${fmt(behind(posRatio))} behind live`}
        onPointerDown={(e) => {
          if (!scrubbable) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(ratioAt(e.clientX));
        }}
        onPointerMove={(e) => {
          if (!scrubbable) return;
          const r = ratioAt(e.clientX);
          setHover(r);
          if (drag !== null) setDrag(r);
        }}
        onPointerUp={(e) => {
          if (drag !== null) seekTo(ratioAt(e.clientX));
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          const v = video();
          if (!v || !scrubbable) return;
          if (e.key === 'ArrowLeft') v.currentTime = Math.max(s.start, v.currentTime - 10);
          else if (e.key === 'ArrowRight') v.currentTime = Math.min(s.edge, v.currentTime + 10);
          else if (e.key === 'End') v.currentTime = s.edge;
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="sl-dvr-rail" />
        {hover !== null && drag === null && (
          <div className="sl-dvr-hover" style={{ width: `${hover * 100}%` }} />
        )}
        <div className="sl-dvr-fill" style={{ width: `${posRatio * 100}%` }} />
        <div className="sl-dvr-thumb" style={{ left: `${posRatio * 100}%` }} />
        {tipAt !== null && (
          <span
            className="sl-dvr-tip"
            // Keep the label inside the player at both ends.
            style={{ left: `clamp(26px, ${tipAt * 100}%, calc(100% - 26px))` }}
          >
            {tipText(tipAt)}
          </span>
        )}
      </div>
    </div>
  );
}
