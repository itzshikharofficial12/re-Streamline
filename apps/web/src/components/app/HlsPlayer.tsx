'use client';

import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Icon } from './Icon';

interface Level {
  index: number;
  height: number;
  bitrate: number;
}

/** hls.js player with an Auto/quality menu. Used for recordings (VOD). */
export function HlsPlayer({ src, autoPlay = true }: { src: string; autoPlay?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [levels, setLevels] = useState<Level[]>([]);
  const [current, setCurrent] = useState(-1);
  const [chosen, setChosen] = useState(-1);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setError(null);
    if (Hls.isSupported()) {
      const hls = new Hls();
      hlsRef.current = hls;
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        setLevels(
          data.levels
            .map((l, index) => ({ index, height: l.height, bitrate: l.bitrate }))
            .sort((a, b) => b.height - a.height)
        );
        if (autoPlay) video.play().catch(() => undefined);
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_e, d) => setCurrent(d.level));
      hls.on(Hls.Events.ERROR, (_e, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR)
          setError('This recording could not be loaded.');
        else if (d.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
      });
      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }
    if (video.canPlayType('application/vnd.apple.mpegurl')) video.src = src;
    return undefined;
  }, [src, autoPlay]);

  const choose = (i: number) => {
    if (hlsRef.current) hlsRef.current.currentLevel = i;
    setChosen(i);
    setOpen(false);
  };
  const playing = levels.find((l) => l.index === current)?.height;

  return (
    <div className="sl-player">
      <video ref={videoRef} controls playsInline muted={autoPlay} />
      {error && (
        <div className="sl-player-state">
          <div>
            <b>{error}</b>
          </div>
        </div>
      )}
      {levels.length > 1 && (
        <div className="sl-player-tr">
          <button
            type="button"
            className="sl-qbtn"
            onClick={() => setOpen((v) => !v)}
            aria-haspopup="menu"
          >
            <Icon name="gear" size={15} />
            {chosen === -1 ? `Auto${playing ? ` (${playing}p)` : ''}` : `${playing ?? ''}p`}
          </button>
          {open && (
            <div className="sl-qmenu" role="menu">
              <button
                type="button"
                className={chosen === -1 ? 'on' : ''}
                onClick={() => choose(-1)}
              >
                Auto <span>{chosen === -1 && playing ? `${playing}p` : ''}</span>
              </button>
              {levels.map((l) => (
                <button
                  type="button"
                  key={l.index}
                  className={chosen === l.index ? 'on' : ''}
                  onClick={() => choose(l.index)}
                >
                  {l.height}p <span>{(l.bitrate / 1_000_000).toFixed(1)} Mbps</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
