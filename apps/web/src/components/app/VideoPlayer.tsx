'use client';

/**
 * StreamLine's video player, built on Video.js 10 (neutral skin) + hls.js.
 * - `live`: live preset (live-edge button, no timeline), low-latency hls.js, muted autoplay.
 * - otherwise: on-demand preset for replays.
 * The skin brings play/pause, volume, quality, fullscreen, picture-in-picture, keyboard
 * shortcuts and an error dialog. See ADR-0010.
 */
import '@videojs/react/video/neutral-skin.css';
import '@videojs/react/live-video/neutral-skin.css';
import { useEffect, useRef, type CSSProperties } from 'react';
import { LiveVideoPlayer, NeutralLiveVideoSkin } from '@videojs/react/live-video';
import { NeutralVideoSkin, VideoPlayer as OnDemandPlayer } from '@videojs/react/video';
import { HlsJsVideo, type HlsJsAdapter } from '@videojs/react/media/hlsjs-video';

type HlsLike = {
  latency?: number;
  on?: (
    event: string,
    cb: (e: unknown, data: { fatal?: boolean; response?: { code?: number } }) => void
  ) => void;
};

const SKIN_STYLE: CSSProperties = {
  width: '100%',
  aspectRatio: '16 / 9',
  ['--media-accent-color' as string]: 'var(--primary)',
  ['--media-accent-text-color' as string]: '#fff',
  ['--media-border-radius' as string]: '0px',
  ['--media-font-family' as string]: 'var(--font-geist-sans), Inter, system-ui, sans-serif',
  ['--media-object-fit' as string]: 'contain'
};

export function VideoPlayer({
  src,
  live = false,
  title,
  onLatency,
  onAuthExpired,
  onPlay
}: {
  src: string;
  live?: boolean;
  title?: string;
  /** Live only: seconds behind the live edge, reported about once a second. */
  onLatency?: (seconds: number | null) => void;
  /** Signed live links expire (403/410); the parent reloads with a fresh one. */
  onAuthExpired?: () => void;
  /** Fires each time playback starts or resumes. */
  onPlay?: () => void;
}) {
  const mediaRef = useRef<HlsJsAdapter>(null);
  const latencyCb = useRef(onLatency);
  const expiredCb = useRef(onAuthExpired);
  const playCb = useRef(onPlay);
  const wrap = useRef<HTMLDivElement>(null);
  latencyCb.current = onLatency;
  expiredCb.current = onAuthExpired;
  playCb.current = onPlay;

  // Media events don't bubble, but a capture listener on the wrapper still sees them.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const handler = () => playCb.current?.();
    el.addEventListener('play', handler, true);
    return () => el.removeEventListener('play', handler, true);
  }, []);

  useEffect(() => {
    let hooked: HlsLike | null = null;
    const timer = setInterval(() => {
      const engine = (mediaRef.current as unknown as { engine?: HlsLike } | null)?.engine ?? null;
      if (engine && engine !== hooked && typeof engine.on === 'function') {
        hooked = engine;
        engine.on('hlsError', (_e, data) => {
          const code = data?.response?.code;
          if (data?.fatal && (code === 403 || code === 410)) expiredCb.current?.();
        });
      }
      if (live && latencyCb.current) {
        const l = engine?.latency;
        latencyCb.current(typeof l === 'number' && Number.isFinite(l) && l > 0 ? l : null);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [live, src]);

  const media = (
    <HlsJsVideo
      mediaRef={mediaRef}
      source={{
        src,
        type: 'application/vnd.apple.mpegurl',
        engine: { hlsJs: live ? { lowLatencyMode: true } : {} }
      }}
      autoPlay
      muted={live}
      playsInline
      aria-label={title}
    />
  );

  return (
    <div className="sl-vplayer" ref={wrap}>
      {live ? (
        <LiveVideoPlayer>
          <NeutralLiveVideoSkin style={SKIN_STYLE}>{media}</NeutralLiveVideoSkin>
        </LiveVideoPlayer>
      ) : (
        <OnDemandPlayer>
          <NeutralVideoSkin style={SKIN_STYLE}>{media}</NeutralVideoSkin>
        </OnDemandPlayer>
      )}
    </div>
  );
}
