'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { StreamAnalytics } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { EmptyState, formatViewers } from '@/components/app/ui';
import { BarChart, LineChart } from '@/components/app/charts';
import { PageSkeleton } from '@/components/app/primitives';

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function StreamAnalyticsPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useRequireSession();
  const [data, setData] = useState<StreamAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api.analytics
      .stream(id)
      .then(setData)
      .catch(() => setError('Stream not found.'));
  }, [user, id]);

  if (error) {
    return (
      <div className="sl-card">
        <EmptyState title={error}>
          <Link href="/studio/analytics" className="sl-btn" style={{ marginTop: 12 }}>
            Back to analytics
          </Link>
        </EmptyState>
      </div>
    );
  }
  if (!data) return <PageSkeleton cards={4} />;
  const t = data.totals;
  const first = data.minutes[0]?.minute;

  return (
    <>
      <div className="sl-page-head">
        <div>
          <h2>{data.title}</h2>
          <p>
            Latest broadcast{first ? ` · started ${new Date(first).toLocaleString()}` : ''} ·{' '}
            {data.minutes.length} min
          </p>
        </div>
        <Link href="/studio/analytics" className="sl-btn sl-btn-sm">
          All analytics
        </Link>
      </div>
      <div className="sl-grid-4">
        {(
          [
            ['Peak viewers', formatViewers(t.peakViewers)],
            ['Unique viewers', formatViewers(t.uniqueViewers)],
            ['Watch time', `${Math.round(t.viewerMinutes)} min`],
            [
              'Chat',
              `${t.chatMessages} msg${t.chatMessages === 1 ? '' : 's'} · ${t.chatters} chatter${t.chatters === 1 ? '' : 's'}`
            ]
          ] as const
        ).map(([label, value]) => (
          <div className="sl-card" key={label}>
            <div className="sl-card-head">{label}</div>
            <div className="sl-card-body">
              <div className="sl-big" style={{ fontSize: 26 }}>
                {value}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="sl-card sl-mt">
        <div className="sl-card-head">
          Viewers per minute{' '}
          <span className="sl-muted" style={{ fontWeight: 450, fontSize: 13 }}>
            average
          </span>
        </div>
        <div className="sl-card-body">
          <LineChart
            id="vpm"
            unit="viewers"
            points={data.minutes.map((m) => ({ label: time(m.minute), value: m.viewersAvg }))}
          />
        </div>
      </div>
      <div className="sl-grid-2 sl-mt">
        <div className="sl-card">
          <div className="sl-card-head">Chat messages per minute</div>
          <div className="sl-card-body">
            <BarChart
              unit="messages"
              points={data.minutes.map((m) => ({ label: time(m.minute), value: m.chatMessages }))}
            />
          </div>
        </div>
        <div className="sl-card">
          <div className="sl-card-head">Stream health</div>
          <div className="sl-card-body">
            <div className="sl-set">
              <div>
                <b>Reconnects</b>
                <small>Times the creator&apos;s connection dropped</small>
              </div>
              <b>{t.reconnects}</b>
            </div>
            <div className="sl-set">
              <div>
                <b>New followers</b>
                <small>During this broadcast</small>
              </div>
              <b>+{t.newFollowers}</b>
            </div>
            <div className="sl-set">
              <div>
                <b>Avg watch time</b>
                <small>Per unique viewer</small>
              </div>
              <b>{t.avgWatchMinutes} min</b>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
