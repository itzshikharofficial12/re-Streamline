'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { AnalyticsOverview, AnalyticsRange } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { EmptyState, formatViewers } from '@/components/app/ui';
import { BarChart, LineChart } from '@/components/app/charts';
import { PageSkeleton } from '@/components/app/primitives';

const RANGES: [AnalyticsRange, string][] = [
  ['7d', '7 days'],
  ['30d', '30 days'],
  ['all', 'All time']
];

const hours = (minutes: number) =>
  minutes >= 60 ? `${(minutes / 60).toFixed(1)} h` : `${Math.round(minutes)} min`;
const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });

export default function AnalyticsPage() {
  const { user } = useRequireSession();
  const [range, setRange] = useState<AnalyticsRange>('7d');
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setData(null);
    api.analytics
      .overview(range)
      .then(setData)
      .catch(() => setError('Could not load analytics.'));
  }, [user, range]);

  if (error) return <p className="sl-muted">{error}</p>;

  const t = data?.totals;
  const kpis: [string, string, string][] = t
    ? [
        ['Peak viewers', formatViewers(t.peakViewers), 'Highest concurrent audience'],
        ['Watch time', hours(t.viewerMinutes), 'Total minutes watched by viewers'],
        ['Unique viewers', formatViewers(t.uniqueViewers), `Avg ${t.avgWatchMinutes} min each`],
        [
          'Time live',
          hours(t.liveMinutes),
          `${t.broadcasts} broadcast${t.broadcasts === 1 ? '' : 's'}`
        ],
        [
          'Chat messages',
          formatViewers(t.chatMessages),
          `${t.chatters} chatter${t.chatters === 1 ? '' : 's'}`
        ],
        ['New followers', `+${formatViewers(t.newFollowers)}`, 'In this period'],
        ['Reconnects', String(t.reconnects), 'Times your connection dropped'],
        [
          'Avg watch time',
          `${t.avgWatchMinutes} min`,
          t.uniqueViewers ? 'Per unique viewer' : 'No viewers yet'
        ]
      ]
    : [];

  return (
    <>
      <div className="sl-page-head">
        <div>
          <h2>Audience &amp; stream performance</h2>
          <p>Live viewers are sampled every 2 seconds; charts use UTC days.</p>
        </div>
        <div className="sl-row">
          {RANGES.map(([r, label]) => (
            <button
              key={r}
              type="button"
              className={`sl-chip ${range === r ? 'on' : ''}`}
              onClick={() => setRange(r)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!data || !t ? (
        <PageSkeleton cards={4} />
      ) : (
        <>
          <div className="sl-grid-4">
            {kpis.map(([label, value, hint]) => (
              <div className="sl-card" key={label}>
                <div className="sl-card-head">{label}</div>
                <div className="sl-card-body">
                  <div className="sl-big" style={{ fontSize: 30 }}>
                    {value}
                  </div>
                  <p className="sl-muted" style={{ marginTop: 12, fontSize: 13 }}>
                    {hint}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="sl-grid-main sl-mt">
            <div className="sl-card">
              <div className="sl-card-head">Watch time per day (viewer-minutes)</div>
              <div className="sl-card-body">
                <LineChart
                  id="wt"
                  unit="viewer-minutes"
                  points={data.days.map((d) => ({
                    label: shortDate(d.date),
                    value: d.viewerMinutes
                  }))}
                />
              </div>
            </div>
            <div className="sl-stack">
              <div className="sl-card">
                <div className="sl-card-head">Chat messages per day</div>
                <div className="sl-card-body">
                  <BarChart
                    unit="messages"
                    points={data.days.map((d) => ({
                      label: shortDate(d.date),
                      value: d.chatMessages
                    }))}
                  />
                </div>
              </div>
              <div className="sl-card">
                <div className="sl-card-head">New followers per day</div>
                <div className="sl-card-body">
                  <BarChart
                    color="var(--teal)"
                    unit="followers"
                    points={data.days.map((d) => ({
                      label: shortDate(d.date),
                      value: d.newFollowers
                    }))}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="sl-card sl-mt">
            <div className="sl-card-head">Streams</div>
            {data.streams.length === 0 ? (
              <EmptyState title="No broadcasts in this period" />
            ) : (
              <table className="sl-table" style={{ marginTop: 8 }}>
                <thead>
                  <tr>
                    <th>Stream</th>
                    <th>Live</th>
                    <th>Peak</th>
                    <th>Watch time</th>
                    <th>Chat</th>
                    <th className="right" />
                  </tr>
                </thead>
                <tbody>
                  {data.streams.map((s) => (
                    <tr key={s.streamId}>
                      <td>
                        {s.title}
                        <small>
                          last live {s.lastLiveAt ? new Date(s.lastLiveAt).toLocaleString() : '—'}
                        </small>
                      </td>
                      <td>{hours(s.liveMinutes)}</td>
                      <td>{s.peakViewers}</td>
                      <td>{hours(s.viewerMinutes)}</td>
                      <td>{s.chatMessages}</td>
                      <td className="right">
                        <Link href={`/studio/analytics/${s.streamId}`} className="sl-btn sl-btn-sm">
                          Details
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </>
  );
}
