'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChartNoAxesColumn, Clock, RefreshCw, Timer, Users } from 'lucide-react';
import type { AnalyticsDayPoint, AnalyticsRange } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { formatViewers } from '@/components/app/ui';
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

type MetricKey = 'viewerMinutes' | 'peakViewers' | 'chatMessages' | 'newFollowers';

const METRICS: {
  key: MetricKey;
  label: string;
  unit: string;
  kind: 'area' | 'bar';
  color: string;
  blurb: string;
}[] = [
  {
    key: 'viewerMinutes',
    label: 'Watch time',
    unit: 'viewer-minutes',
    kind: 'area',
    color: 'var(--primary)',
    blurb: 'Minutes watched by all viewers, per day'
  },
  {
    key: 'peakViewers',
    label: 'Peak viewers',
    unit: 'viewers',
    kind: 'bar',
    color: 'var(--sky)',
    blurb: 'Highest concurrent audience, per day'
  },
  {
    key: 'chatMessages',
    label: 'Chat messages',
    unit: 'messages',
    kind: 'bar',
    color: 'var(--lav)',
    blurb: 'Messages sent in your live chat, per day'
  },
  {
    key: 'newFollowers',
    label: 'New followers',
    unit: 'followers',
    kind: 'bar',
    color: 'var(--teal)',
    blurb: 'People who followed your channel, per day'
  }
];

export default function AnalyticsPage() {
  const { user } = useRequireSession();
  const [range, setRange] = useState<AnalyticsRange>('7d');
  const [metric, setMetric] = useState<MetricKey>('viewerMinutes');
  const { data, isLoading, error } = useQuery({
    queryKey: ['analytics', 'overview', range],
    queryFn: () => api.analytics.overview(range),
    enabled: !!user
  });

  const t = data?.totals;
  const totals: Record<MetricKey, string> = t
    ? {
        viewerMinutes: hours(t.viewerMinutes),
        peakViewers: formatViewers(t.peakViewers),
        chatMessages: formatViewers(t.chatMessages),
        newFollowers: `+${formatViewers(t.newFollowers)}`
      }
    : { viewerMinutes: '—', peakViewers: '—', chatMessages: '—', newFollowers: '—' };
  const current = METRICS.find((m) => m.key === metric)!;
  const points = (data?.days ?? []).map((d: AnalyticsDayPoint) => ({
    label: shortDate(d.date),
    value: d[metric]
  }));

  return (
    <div className="sl-analytics">
      <header className="sl-dash-head">
        <div>
          <h1>Channel analytics</h1>
          <p>Live viewers are sampled every 2 seconds. Charts use UTC days.</p>
        </div>
        <div className="sl-seg" role="tablist" aria-label="Date range">
          {RANGES.map(([r, label]) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={range === r}
              className={range === r ? 'on' : ''}
              onClick={() => setRange(r)}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {error ? (
        <p className="sl-muted">Could not load analytics.</p>
      ) : isLoading || !t ? (
        <PageSkeleton cards={4} />
      ) : (
        <>
          {/* Main chart with metric tabs (YouTube Analytics style) */}
          <section className="sl-panel sl-chart-panel">
            <div className="sl-metric-tabs" role="tablist" aria-label="Metric">
              {METRICS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  role="tab"
                  aria-selected={metric === m.key}
                  className={`sl-metric-tab ${metric === m.key ? 'on' : ''}`}
                  style={{ ['--metric' as string]: m.color }}
                  onClick={() => setMetric(m.key)}
                >
                  <span>{m.label}</span>
                  <b>{totals[m.key]}</b>
                </button>
              ))}
            </div>
            <div className="sl-chart-body">
              <p className="sl-chart-caption">{current.blurb}</p>
              {current.kind === 'area' ? (
                <LineChart
                  id={`metric-${current.key}`}
                  unit={current.unit}
                  color={current.color}
                  points={points}
                  height={300}
                />
              ) : (
                <BarChart unit={current.unit} color={current.color} points={points} height={300} />
              )}
            </div>
          </section>

          {/* Supporting stats */}
          <div className="sl-stats" style={{ marginTop: 18 }}>
            <div className="sl-stat">
              <div className="sl-stat-top">
                <span className="sl-stat-ic">
                  <Users size={16} />
                </span>
                Unique viewers
              </div>
              <div className="sl-stat-value">{formatViewers(t.uniqueViewers)}</div>
              <div className="sl-stat-hint">
                {t.chatters} chatter{t.chatters === 1 ? '' : 's'}
              </div>
            </div>
            <div className="sl-stat">
              <div className="sl-stat-top">
                <span className="sl-stat-ic">
                  <Timer size={16} />
                </span>
                Avg watch time
              </div>
              <div className="sl-stat-value">{t.avgWatchMinutes} min</div>
              <div className="sl-stat-hint">
                {t.uniqueViewers ? 'Per unique viewer' : 'No viewers yet'}
              </div>
            </div>
            <div className="sl-stat">
              <div className="sl-stat-top">
                <span className="sl-stat-ic">
                  <Clock size={16} />
                </span>
                Time live
              </div>
              <div className="sl-stat-value">{hours(t.liveMinutes)}</div>
              <div className="sl-stat-hint">
                {t.broadcasts} broadcast{t.broadcasts === 1 ? '' : 's'}
              </div>
            </div>
            <div className="sl-stat">
              <div className="sl-stat-top">
                <span className="sl-stat-ic">
                  <RefreshCw size={16} />
                </span>
                Reconnects
              </div>
              <div className="sl-stat-value">{t.reconnects}</div>
              <div className="sl-stat-hint">Times your connection dropped</div>
            </div>
          </div>

          {/* Per-stream breakdown */}
          <section className="sl-panel" style={{ marginTop: 18 }}>
            <div className="sl-panel-head">
              <h2>Streams in this period</h2>
              <span className="sl-muted">{data.streams.length}</span>
            </div>
            {data.streams.length === 0 ? (
              <p className="sl-muted" style={{ margin: 0 }}>
                No broadcasts in this period.
              </p>
            ) : (
              <table className="sl-table sl-analytics-table">
                <thead>
                  <tr>
                    <th>Stream</th>
                    <th className="right">Time live</th>
                    <th className="right">Peak</th>
                    <th className="right">Watch time</th>
                    <th className="right">Chat</th>
                    <th className="right" />
                  </tr>
                </thead>
                <tbody>
                  {data.streams.map((s) => (
                    <tr key={s.streamId}>
                      <td>
                        <b className="sl-analytics-title">{s.title}</b>
                        <small>
                          {s.lastLiveAt
                            ? `Last live ${new Date(s.lastLiveAt).toLocaleString()}`
                            : '—'}
                        </small>
                      </td>
                      <td className="right">{hours(s.liveMinutes)}</td>
                      <td className="right">{s.peakViewers}</td>
                      <td className="right">{hours(s.viewerMinutes)}</td>
                      <td className="right">{s.chatMessages}</td>
                      <td className="right">
                        <Link href={`/studio/analytics/${s.streamId}`} className="sl-btn sl-btn-sm">
                          <ChartNoAxesColumn size={14} />
                          Details
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
