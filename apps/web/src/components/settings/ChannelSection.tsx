'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChartNoAxesColumn,
  Clapperboard,
  Copy,
  KeyRound,
  LayoutDashboard,
  ShieldCheck,
  Video
} from 'lucide-react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { Card, Row, errText } from './shared';

export function ChannelSection() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useSession();
  const { data: key, isLoading } = useQuery({
    queryKey: ['stream-key'],
    queryFn: api.streamKey.get
  });
  const [revealed, setRevealed] = useState<string | null>(null);
  if (!user) return null;
  const channelUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/channel/${user.username}` : '';

  const rotate = async () => {
    if (key?.exists) {
      const ok = await confirm({
        title: 'Generate a new stream key?',
        description:
          'The old key stops working immediately. Update OBS or your encoder with the new key.',
        confirmLabel: 'Generate new key',
        danger: true
      });
      if (!ok) return;
    }
    try {
      const issued = await api.streamKey.rotate();
      setRevealed(issued.key);
      qc.setQueryData(['stream-key'], issued);
      toast.success('New key generated. Copy it now; it won’t be shown again.');
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <>
      <Card title="Your channel">
        <Row title="Channel link" desc="Share it so people can follow you.">
          <div className="sl-copy sl-set-copy">
            <code>{channelUrl.replace(/^https?:\/\//, '')}</code>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => {
                void navigator.clipboard?.writeText(channelUrl);
                toast.success('Channel link copied.');
              }}
            >
              <Copy size={14} /> Copy
            </button>
          </div>
        </Row>
        <div className="sl-set-tiles">
          {(
            [
              [
                '/studio',
                'Dashboard',
                'Your channel at a glance',
                <LayoutDashboard key="d" size={18} />
              ],
              [
                '/studio/streams',
                'Streams',
                'Create, schedule and manage',
                <Video key="s" size={18} />
              ],
              [
                '/studio/recordings',
                'Recordings',
                'Publish or hide replays',
                <Clapperboard key="r" size={18} />
              ],
              [
                '/studio/analytics',
                'Analytics',
                'Viewers and watch time',
                <ChartNoAxesColumn key="a" size={18} />
              ],
              [
                '/studio/moderation',
                'Moderation',
                'Chat rules, team, bans',
                <ShieldCheck key="m" size={18} />
              ]
            ] as const
          ).map(([href, title, sub, icon]) => (
            <Link key={href} href={href} className="sl-set-tile">
              <span className="sl-set-tile-ic">{icon}</span>
              <span>
                <b>{title}</b>
                <small>{sub}</small>
              </span>
            </Link>
          ))}
        </div>
      </Card>

      <Card
        title="Stream key"
        desc="Used by OBS and other streaming software. Going live from your browser doesn't need it. Treat it like a password."
      >
        {isLoading ? (
          <Skeleton height={60} radius={12} />
        ) : revealed ? (
          <div className="sl-copy sl-set-copy">
            <code>{revealed}</code>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              onClick={() => {
                void navigator.clipboard?.writeText(revealed);
                toast.success('Stream key copied.');
              }}
            >
              <Copy size={14} /> Copy
            </button>
          </div>
        ) : (
          <p style={{ margin: 0 }}>
            {key?.exists ? (
              <>
                Current key starts with <code>{key.prefix}…</code>
                {key.rotatedAt ? ` · created ${new Date(key.rotatedAt).toLocaleDateString()}` : ''}
              </>
            ) : (
              'You don’t have a stream key yet.'
            )}
          </p>
        )}
        <div className="sl-row" style={{ gap: 8 }}>
          <button type="button" className="sl-btn sl-btn-sm" onClick={() => void rotate()}>
            <KeyRound size={14} /> {key?.exists ? 'Generate new key' : 'Generate key'}
          </button>
          <Link
            href="/docs/going-live#software"
            className="sl-btn sl-btn-sm sl-btn-quiet"
            target="_blank"
          >
            How to set up OBS
          </Link>
        </div>
      </Card>
    </>
  );
}
