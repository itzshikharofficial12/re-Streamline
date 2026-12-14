'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Clapperboard,
  Database,
  Flag,
  Gavel,
  Megaphone,
  Radio,
  Server,
  ShieldAlert,
  UserPlus,
  Users,
  Wrench,
  Zap
} from 'lucide-react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { LineChart } from '@/components/app/charts';
import { Skeleton } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { ActivityList, REPORT_REASON_LABELS, ago, waitTone } from '@/components/admin/shared';

type Metric = 'signups' | 'streams' | 'reports' | 'messages';
const METRICS: [Metric, string][] = [
  ['signups', 'Sign-ups'],
  ['streams', 'Streams started'],
  ['reports', 'Reports'],
  ['messages', 'Chat messages']
];

function Delta({ pair, invert }: { pair: [number, number]; invert?: boolean }) {
  const [now, prev] = pair;
  if (prev === 0 && now === 0) return <span className="sl-delta">No change</span>;
  const pct = prev === 0 ? 100 : Math.round(((now - prev) / prev) * 100);
  const up = pct >= 0;
  const good = invert ? !up : up;
  return (
    <span className={`sl-delta ${pct === 0 ? '' : good ? 'good' : 'bad'}`}>
      {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {Math.abs(pct)}% vs last week
    </span>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function Dashboard() {
  const { user } = useSession();
  const [metric, setMetric] = useState<Metric>('signups');
  const { data: d } = useQuery({
    queryKey: ['admin', 'dashboard'],
    queryFn: api.admin.dashboard,
    refetchInterval: 30_000
  });
  if (!d) return <Skeleton height={600} radius={24} />;
  const superAdmin = user?.role === 'SUPER_ADMIN';
  const points = d.series.map((p) => ({
    label: new Date(p.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
    value: p[metric]
  }));
  const total30 = d.series.reduce((a, p) => a + p[metric], 0);
  const maxReason = Math.max(1, ...d.topReasons.map((r) => r.count));
  const healthItems: [string, { ok: boolean; ms: number | null }, React.ReactNode][] = [
    ['Database', d.health.database, <Database key="d" size={16} />],
    ['Redis', d.health.redis, <Zap key="r" size={16} />],
    ['Realtime chat', d.health.realtime, <Activity key="c" size={16} />]
  ];
  const allHealthy = healthItems.every(([, h]) => h.ok);
  const uptimeH = Math.floor(d.health.api.uptimeSeconds / 3600);

  return (
    <div className="sl-content sl-adm">
      <header className="sl-dash-head">
        <div>
          <h1>
            {greeting()}, {user?.displayName || user?.username}
          </h1>
          <p>Here&apos;s what needs you and how StreamLine is doing.</p>
        </div>
        <div className="sl-adm-flags">
          <Link
            href="/admin/settings"
            className={`sl-flag ${d.settings.signupsEnabled ? 'ok' : 'warn'}`}
          >
            <UserPlus size={14} /> Sign-ups {d.settings.signupsEnabled ? 'open' : 'paused'}
          </Link>
          <Link
            href="/admin/settings"
            className={`sl-flag ${d.settings.maintenanceMode ? 'bad' : 'ok'}`}
          >
            <Wrench size={14} /> Maintenance {d.settings.maintenanceMode ? 'on' : 'off'}
          </Link>
          {d.settings.announcement && (
            <Link href="/admin/settings" className="sl-flag info">
              <Megaphone size={14} /> Announcement live
            </Link>
          )}
        </div>
      </header>

      <div className="sl-adm-attn">
        <Link
          href="/admin/reports?priority=URGENT"
          className={`sl-adm-card ${d.queue.urgent ? 'alert' : ''}`}
        >
          <span className="sl-adm-card-ic">
            <ShieldAlert size={18} />
          </span>
          <div>
            <b>{d.queue.urgent}</b>
            <span>Urgent reports</span>
          </div>
          <small>{d.queue.high} high priority</small>
        </Link>
        <Link href="/admin/reports" className="sl-adm-card">
          <span className="sl-adm-card-ic">
            <Flag size={18} />
          </span>
          <div>
            <b>{d.queue.openReports}</b>
            <span>Open reports</span>
          </div>
          <small className={d.queue.oldestOpenAt ? `wait-${waitTone(d.queue.oldestOpenAt)}` : ''}>
            {d.queue.oldestOpenAt
              ? `Oldest waiting ${ago(d.queue.oldestOpenAt).replace(' ago', '')}`
              : 'Queue is clear'}
            {d.queue.unassigned ? ` · ${d.queue.unassigned} unassigned` : ''}
          </small>
        </Link>
        <Link href="/admin/appeals" className="sl-adm-card">
          <span className="sl-adm-card-ic">
            <Gavel size={18} />
          </span>
          <div>
            <b>{d.queue.pendingAppeals}</b>
            <span>Suspension appeals</span>
          </div>
          <small>{d.queue.pendingChannelAppeals} channel unban requests across creators</small>
        </Link>
        <Link href="/admin/streams" className="sl-adm-card">
          <span className="sl-adm-card-ic live">
            <Radio size={18} />
          </span>
          <div>
            <b>{d.live.streams}</b>
            <span>Live now</span>
          </div>
          <small>{d.live.viewers.toLocaleString()} watching</small>
        </Link>
      </div>

      <div className="sl-stats">
        <div className="sl-stat">
          <div className="sl-stat-top">
            <span className="sl-stat-ic">
              <Users size={16} />
            </span>
            Users
          </div>
          <div className="sl-stat-value">{d.totals.users.toLocaleString()}</div>
          <div className="sl-stat-hint">
            <Delta pair={d.deltas.signups} /> in sign-ups
          </div>
        </div>
        <div className="sl-stat">
          <div className="sl-stat-top">
            <span className="sl-stat-ic">
              <Radio size={16} />
            </span>
            Creators
          </div>
          <div className="sl-stat-value">{d.totals.creators.toLocaleString()}</div>
          <div className="sl-stat-hint">
            <Delta pair={d.deltas.streams} /> in streams
          </div>
        </div>
        <div className="sl-stat">
          <div className="sl-stat-top">
            <span className="sl-stat-ic">
              <Flag size={16} />
            </span>
            Reports this week
          </div>
          <div className="sl-stat-value">{d.deltas.reports[0].toLocaleString()}</div>
          <div className="sl-stat-hint">
            <Delta pair={d.deltas.reports} invert />
          </div>
        </div>
        <div className="sl-stat">
          <div className="sl-stat-top">
            <span className="sl-stat-ic">
              <Clapperboard size={16} />
            </span>
            Replays
          </div>
          <div className="sl-stat-value">{d.totals.recordings.toLocaleString()}</div>
          <div className="sl-stat-hint">
            {d.totals.streamsAllTime.toLocaleString()} broadcasts · {d.totals.suspended} suspended
          </div>
        </div>
      </div>

      <section className="sl-panel">
        <div className="sl-panel-head">
          <h2>Last 30 days</h2>
          <span className="sl-muted">
            {total30.toLocaleString()} {METRICS.find(([m]) => m === metric)![1].toLowerCase()}
          </span>
        </div>
        <div className="sl-filter-tabs" role="tablist" aria-label="Metric">
          {METRICS.map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={metric === m}
              className={metric === m ? 'on' : ''}
              onClick={() => setMetric(m)}
            >
              {label}
            </button>
          ))}
        </div>
        <LineChart points={points} id={`adm-${metric}`} unit={metric} height={240} />
      </section>

      <div className="sl-adm-three">
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Live now</h2>
            <Link href="/admin/streams" className="sl-panel-link">
              All
            </Link>
          </div>
          {d.live.top.length === 0 ? (
            <p className="sl-muted" style={{ margin: 0 }}>
              Nobody is live.
            </p>
          ) : (
            <ul className="sl-adm-rank">
              {d.live.top.map((s) => (
                <li key={s.id}>
                  <Link href={`/watch/${s.id}`}>
                    <b>{s.title}</b>
                    <small>{s.creator}</small>
                  </Link>
                  <span>{s.viewers.toLocaleString()}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Report reasons</h2>
            <span className="sl-muted">30 days</span>
          </div>
          {d.topReasons.length === 0 ? (
            <p className="sl-muted" style={{ margin: 0 }}>
              No reports in the last 30 days.
            </p>
          ) : (
            <ul className="sl-adm-bars">
              {d.topReasons.map((r) => (
                <li key={r.reason}>
                  <Link href={`/admin/reports?reason=${r.reason}&status=OPEN`}>
                    <span>{REPORT_REASON_LABELS[r.reason] ?? r.reason}</span>
                    <b>{r.count}</b>
                  </Link>
                  <i style={{ width: `${(r.count / maxReason) * 100}%` }} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>System health</h2>
            <span className={`sl-state ${allHealthy ? 'sl-state-ok' : 'sl-state-bad'}`}>
              {allHealthy ? 'All systems normal' : 'Degraded'}
            </span>
          </div>
          <ul className="sl-adm-health">
            {healthItems.map(([label, h, icon]) => (
              <li key={label} className={h.ok ? 'ok' : 'bad'}>
                {icon}
                <span>{label}</span>
                <b>{h.ok ? (h.ms !== null ? `${h.ms} ms` : 'OK') : 'Down'}</b>
              </li>
            ))}
            <li className="ok">
              <Server size={16} />
              <span>API</span>
              <b>
                up{' '}
                {uptimeH >= 1 ? `${uptimeH}h` : `${Math.round(d.health.api.uptimeSeconds / 60)}m`} ·{' '}
                {d.health.api.environment}
              </b>
            </li>
          </ul>
        </section>
      </div>

      <section className="sl-panel">
        <div className="sl-panel-head">
          <h2>Recent staff activity</h2>
          {superAdmin && (
            <Link href="/admin/audit" className="sl-panel-link">
              Audit log
            </Link>
          )}
        </div>
        <ActivityList entries={d.recentActivity} />
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <Dashboard />
    </StaffOnly>
  );
}
