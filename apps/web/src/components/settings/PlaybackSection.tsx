'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Monitor, Moon, Sun } from 'lucide-react';
import type { VideoQualityPreference } from '@streamline/types';
import { Skeleton } from '@/components/app/primitives';
import { Card, Row, Switch } from './shared';
import { usePreferences } from './NotificationsSection';

/** Keys the player and pages read locally (kept in sync with the account preferences). */
export const LOCAL_QUALITY = 'sl-quality';
export const LOCAL_AUTOPLAY = 'sl-autoplay-next';

const QUALITIES: [VideoQualityPreference, string][] = [
  ['auto', 'Auto (recommended)'],
  ['1080p', '1080p'],
  ['720p', '720p'],
  ['480p', '480p (saves data)'],
  ['360p', '360p (lowest data)']
];

const SHORTCUTS: [string, string][] = [
  ['Space / K', 'Play or pause'],
  ['← / →', 'Back or forward 5 seconds'],
  ['J / L', 'Back or forward 10 seconds'],
  ['0 – 9', 'Jump to 0%–90% of a replay'],
  ['↑ / ↓', 'Volume'],
  ['M', 'Mute'],
  ['F', 'Fullscreen'],
  ['I', 'Picture-in-picture'],
  ['C', 'Captions (when available)']
];

export function PlaybackSection() {
  const { theme, setTheme } = useTheme();
  const { prefs, update } = usePreferences();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!prefs) return;
    localStorage.setItem(LOCAL_QUALITY, prefs.playback.quality);
    localStorage.setItem(LOCAL_AUTOPLAY, prefs.playback.autoplayNext ? '1' : '0');
  }, [prefs]);

  return (
    <>
      <Card title="Appearance">
        <Row title="Theme" desc="System follows your device's light or dark setting.">
          <div className="sl-seg" role="radiogroup" aria-label="Theme">
            {(
              [
                ['dark', 'Dark', <Moon key="d" size={14} />],
                ['light', 'Light', <Sun key="l" size={14} />],
                ['system', 'System', <Monitor key="s" size={14} />]
              ] as const
            ).map(([v, label, icon]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={mounted && theme === v}
                className={mounted && theme === v ? 'on' : ''}
                onClick={() => setTheme(v)}
              >
                {icon} {label}
              </button>
            ))}
          </div>
        </Row>
      </Card>

      <Card title="Video" desc="Saved to your account, so they apply on every device.">
        {!prefs ? (
          <Skeleton height={120} radius={14} />
        ) : (
          <>
            <Row
              title="Default quality"
              desc="Auto picks the best quality your connection can handle. A fixed quality applies when a video starts; you can still change it in the player."
            >
              <select
                className="sl-input"
                value={prefs.playback.quality}
                onChange={(e) =>
                  void update({ playback: { quality: e.target.value as VideoQualityPreference } })
                }
                aria-label="Default quality"
              >
                {QUALITIES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Row>
            <Row
              title="Autoplay next replay"
              desc="When a replay ends, play the next one after a short countdown."
            >
              <Switch
                label="Autoplay next replay"
                checked={prefs.playback.autoplayNext}
                onChange={(v) => void update({ playback: { autoplayNext: v } })}
              />
            </Row>
          </>
        )}
      </Card>

      <Card title="Keyboard shortcuts" desc="Click the player first so it has focus.">
        <dl className="sl-shortcuts">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k}>
              <dt>
                {k.split(' / ').map((part, i) => (
                  <span key={part}>
                    {i > 0 && <span className="sl-muted"> / </span>}
                    <kbd>{part}</kbd>
                  </span>
                ))}
              </dt>
              <dd>{d}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </>
  );
}
