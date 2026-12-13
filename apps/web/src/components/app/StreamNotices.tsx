'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, Megaphone, ShieldAlert } from 'lucide-react';
import { useSession } from '@/lib/session';

/**
 * 18+ confirmation, remembered for the browser session per stream/recording.
 * Returns `[confirmed, confirm]`. Not required for the creator.
 */
export function useAgeGate(key: string, required: boolean, creatorId?: string) {
  const { user } = useSession();
  const storageKey = `sl-age-ok:${key}`;
  const [ok, setOk] = useState(true);
  useEffect(() => {
    if (!required || (creatorId && user?.id === creatorId)) return setOk(true);
    setOk(window.sessionStorage.getItem(storageKey) === '1');
  }, [required, creatorId, user?.id, storageKey]);
  const confirm = () => {
    window.sessionStorage.setItem(storageKey, '1');
    setOk(true);
  };
  return [ok, confirm] as const;
}

/** Shown in place of the player until the viewer confirms they are 18 or older. */
export function AgeGate({ onConfirm }: { onConfirm: () => void }) {
  return (
    <div className="sl-player-state sl-age-gate" role="dialog" aria-labelledby="age-gate-title">
      <div>
        <span className="sl-age-ic">
          <ShieldAlert size={24} />
        </span>
        <b id="age-gate-title">Age-restricted content</b>
        <span>The creator marked this as 18+. It may not be suitable for everyone.</span>
        <div className="sl-row" style={{ gap: 10, justifyContent: 'center', marginTop: 14 }}>
          <button type="button" className="sl-btn sl-btn-primary" onClick={onConfirm}>
            I&apos;m 18 or older — continue
          </button>
          <Link href="/discover" className="sl-btn">
            Go back
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Small disclosure chip for sponsored streams. */
export function PaidPromotionChip({ overlay }: { overlay?: boolean }) {
  return (
    <span
      className={`sl-paid-chip ${overlay ? 'overlay' : ''}`}
      title="The creator disclosed paid promotion"
    >
      <Megaphone size={13} />
      Includes paid promotion
    </span>
  );
}

function until(iso: string, now: number): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return 'any moment now';
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d > 0) return `in ${d}d ${h}h`;
  if (h > 0) return `in ${h}h ${m % 60}m`;
  return `in ${Math.max(m, 1)} min`;
}

/** Player placeholder for a scheduled stream: date, live countdown and a follow nudge. */
export function UpcomingState({
  scheduledFor,
  canFollow
}: {
  scheduledFor: string;
  canFollow: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const date = new Date(scheduledFor);
  return (
    <div className="sl-player-state sl-upcoming-state">
      <div>
        <span className="sl-age-ic">
          <CalendarClock size={24} />
        </span>
        <span className="sl-upcoming-kicker">Upcoming</span>
        <b>Starts {until(scheduledFor, now)}</b>
        <span>
          {date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} ·{' '}
          {date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
        {canFollow && (
          <span className="sl-upcoming-hint">
            Follow the channel to get notified when it starts.
          </span>
        )}
      </div>
    </div>
  );
}

/** Upcoming badge text for cards: "Tue 17 Dec, 18:30". */
export function scheduleLabel(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}
