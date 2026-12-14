'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Info, Siren, Wrench, X } from 'lucide-react';
import { isStaff, type AnnouncementTone } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';

const ICON = {
  info: <Info size={16} />,
  warning: <AlertTriangle size={16} />,
  critical: <Siren size={16} />
};

const hash = (s: string) =>
  [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);

/** The announcement strip (also used as a live preview in Admin → Settings). */
export function AnnouncementBar({
  text,
  tone,
  link,
  onDismiss
}: {
  text: string;
  tone: AnnouncementTone;
  link: string | null;
  onDismiss?: () => void;
}) {
  return (
    <div
      className={`sl-announce sl-announce-${tone}`}
      role={tone === 'critical' ? 'alert' : 'status'}
    >
      {ICON[tone]}
      <span className="sl-announce-text">{text}</span>
      {link &&
        (link.startsWith('/') ? (
          <Link href={link} className="sl-announce-link">
            Learn more
          </Link>
        ) : (
          <a href={link} className="sl-announce-link" target="_blank" rel="noreferrer noopener">
            Learn more
          </a>
        ))}
      {onDismiss && (
        <button
          type="button"
          className="sl-announce-x"
          onClick={onDismiss}
          aria-label="Dismiss announcement"
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}

/** Public platform status: maintenance notice and the current announcement. */
export function PlatformBanner() {
  const { user } = useSession();
  const { data } = useQuery({
    queryKey: ['platform', 'status'],
    queryFn: api.platform.status,
    refetchInterval: 60_000,
    staleTime: 30_000
  });
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => setDismissed(localStorage.getItem('sl-announce-dismissed')), []);
  if (!data) return null;
  const a = data.announcement;
  const key = a ? hash(`${a.tone}:${a.text}`) : null;
  return (
    <>
      {data.maintenance.enabled && (
        <div className="sl-announce sl-announce-maint" role="status">
          <Wrench size={16} />
          <span className="sl-announce-text">
            <b>Maintenance:</b>{' '}
            {data.maintenance.message ||
              'StreamLine is in read-only mode. Watching and chat work; going live and sign-ups are paused.'}
            {isStaff(user?.role) ? ' (Staff can still make changes.)' : ''}
          </span>
        </div>
      )}
      {a && key !== dismissed && (
        <AnnouncementBar
          text={a.text}
          tone={a.tone}
          link={a.link}
          onDismiss={
            a.tone === 'critical'
              ? undefined
              : () => {
                  localStorage.setItem('sl-announce-dismissed', key!);
                  setDismissed(key);
                }
          }
        />
      )}
    </>
  );
}
