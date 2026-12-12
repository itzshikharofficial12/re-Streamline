'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/api';

const INTERVAL_MS = 10_000;

/** One id per browser tab, so anonymous viewers are counted per tab. */
function clientId(): string {
  const KEY = 'sl-viewer-id';
  let id = window.sessionStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    window.sessionStorage.setItem(KEY, id);
  }
  return id;
}

/**
 * While `active`, tells the API every 10s that this tab is watching the stream and returns
 * the latest viewer count from the response (null until the first answer).
 */
export function useViewerHeartbeat(streamId: string, active: boolean): number | null {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    if (!active) {
      setCount(null);
      return;
    }
    let cancelled = false;
    const id = clientId();
    const beat = () => {
      api.streams
        .heartbeat(streamId, id)
        .then((r) => {
          if (!cancelled && r.viewerCount !== null) setCount(r.viewerCount);
        })
        .catch(() => undefined);
    };
    beat();
    const timer = setInterval(beat, INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [streamId, active]);

  return count;
}
