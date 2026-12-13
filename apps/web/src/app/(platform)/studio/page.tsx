'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarClock,
  ChartNoAxesColumn,
  Clock,
  Eye,
  MessageSquare,
  Plus,
  Radio,
  UserPlus,
  Users,
  Video
} from 'lucide-react';
import { toast } from 'sonner';
import type { StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { ThumbImage, formatViewers, thumbStyle } from '@/components/app/ui';
import { StreamsList } from '@/components/app/streams';
import { PageSkeleton, Skeleton, useConfirm } from '@/components/app/primitives';

const DASH_STREAMS = 5;

function minutes(n: number): string {
  if (n < 60) return `${Math.round(n)} min`;
  const h = n / 60;
  return h < 10 ? `${h.toFixed(1)} h` : `${Math.round(h)} h`;
}

function StatCard({
  icon,
  label,
  value,
  hint,
  tone
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: React.ReactNode;
  tone?: 'live';
}) {
  return (
    <div className={`sl-stat ${tone === 'live' ? 'live' : ''}`}>
      <div className="sl-stat-top">
        <span className="sl-stat-ic">{icon}</span>
        {label}
      </div>
      <div className="sl-stat-value">{value}</div>
      {hint && <div className="sl-stat-hint">{hint}</div>}
    </div>
  );
}

function LatestStream({ stream }: { stream: StreamDTO }) {
  const { data } = useQuery({
    queryKey: ['analytics', 'stream', stream.id],
    queryFn: () => api.analytics.stream(stream.id)
  });
  const t = data?.totals;
  return (
    <div className="sl-panel">
      <div className="sl-panel-head">
        <h2>Latest stream</h2>
        <span className="sl-muted">
          {stream.startedAt ? new Date(stream.startedAt).toLocaleString() : ''}
        </span>
      </div>
      <div className="sl-latest">
        <Link
          href={`/studio/analytics/${stream.id}`}
          className="sl-latest-thumb sl-thumb"
          style={thumbStyle(stream.id)}
        >
          <ThumbImage src={stream.thumbnailUrl} />
        </Link>
        <div className="sl-latest-body">
          <b className="sl-latest-title">{stream.title}</b>
          <div className="sl-mini-stats">
            <div>
              <Eye size={15} />
              <span>Peak viewers</span>
              <b>{Math.max(t?.peakViewers ?? 0, stream.peakViewers)}</b>
            </div>
            <div>
              <Clock size={15} />
              <span>Watch time</span>
              <b>{t ? minutes(t.viewerMinutes) : '—'}</b>
            </div>
            <div>
              <MessageSquare size={15} />
              <span>Chat messages</span>
              <b>{t ? t.chatMessages : '—'}</b>
            </div>
            <div>
              <UserPlus size={15} />
              <span>New followers</span>
              <b>{t ? `+${t.newFollowers}` : '—'}</b>
            </div>
          </div>
          <div className="sl-row" style={{ gap: 8 }}>
            <Link href={`/studio/analytics/${stream.id}`} className="sl-btn sl-btn-sm">
              <ChartNoAxesColumn size={15} />
              Stream analytics
            </Link>
            <Link href={`/studio/${stream.id}`} className="sl-btn sl-btn-sm">
              <Radio size={15} />
              Go live again
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function FirstStream() {
  return (
    <div className="sl-panel">
      <div className="sl-panel-head">
        <h2>Start your first stream</h2>
      </div>
      <ol className="sl-steps">
        <li>
          <b>Create a stream</b>
          <span>Title, description, thumbnail, category and who can watch.</span>
        </li>
        <li>
          <b>Set up your camera</b>
          <span>Stream from the browser, or use OBS with your stream key.</span>
        </li>
        <li>
          <b>Go live</b>
          <span>Viewers get adaptive quality, live chat and a replay afterwards.</span>
        </li>
      </ol>
      <Link
        href="/studio/streams/new"
        className="sl-btn sl-btn-primary"
        style={{ width: 'fit-content' }}
      >
        <Plus size={16} />
        Create stream
      </Link>
    </div>
  );
}

export default function StudioDashboard() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useRequireSession();

  const streamsQ = useQuery({
    queryKey: ['streams', 'mine'],
    queryFn: api.streams.mine,
    enabled: !!user,
    refetchInterval: 10_000
  });
  const channelQ = useQuery({
    queryKey: ['channel', user?.username],
    queryFn: () => api.users.channel(user!.username),
    enabled: !!user
  });
  const statsQ = useQuery({
    queryKey: ['analytics', 'overview', '30d'],
    queryFn: () => api.analytics.overview('30d'),
    enabled: !!user
  });

  if (!user || streamsQ.isLoading) return <PageSkeleton cards={4} />;

  const streams = streamsQ.data ?? [];
  const live = streams.find((s) => s.status === 'LIVE' || s.status === 'STARTING');
  const ended = streams
    .filter((s) => s.status === 'ENDED' && s.startedAt)
    .sort((a, b) => new Date(b.startedAt!).getTime() - new Date(a.startedAt!).getTime());
  const latest = ended[0];
  const upcoming = streams
    .filter(
      (s) =>
        s.scheduledFor && new Date(s.scheduledFor).getTime() > Date.now() && s.status !== 'LIVE'
    )
    .sort((a, b) => new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime());
  const peak = Math.max(0, ...streams.map((s) => s.peakViewers));
  // Dashboard shows the most relevant few; the Streams page lists everything.
  const rank = (s: StreamDTO) =>
    s.status === 'LIVE' || s.status === 'STARTING' ? 0 : upcoming.includes(s) ? 1 : 2;
  const recentStreams = [...streams]
    .sort((a, b) => {
      const r = rank(a) - rank(b);
      if (r) return r;
      // Scheduled: soonest first. Others: most recent first.
      if (rank(a) === 1)
        return new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime();
      return (
        new Date(b.startedAt ?? b.createdAt).getTime() -
        new Date(a.startedAt ?? a.createdAt).getTime()
      );
    })
    .slice(0, DASH_STREAMS);
  const totals = statsQ.data?.totals;

  const remove = async (s: StreamDTO) => {
    const ok = await confirm({
      title: 'Delete this stream?',
      description: `"${s.title}" will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete stream',
      danger: true
    });
    if (!ok) return;
    try {
      await api.streams.remove(s.id);
      toast.success('Stream deleted.');
      void qc.invalidateQueries({ queryKey: ['streams', 'mine'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the stream');
    }
  };

  return (
    <div className="sl-dash">
      <header className="sl-dash-head">
        <div>
          <h1>Channel dashboard</h1>
          <p>Welcome back, {user.displayName || user.username}.</p>
        </div>
        <Link href="/studio/streams/new" className="sl-btn sl-btn-primary sl-btn-lg">
          <Plus size={17} />
          Create stream
        </Link>
      </header>

      <div className="sl-stats">
        <StatCard
          icon={<Radio size={16} />}
          label="Broadcast status"
          value={live ? (live.status === 'LIVE' ? 'Live now' : 'Starting') : 'Offline'}
          tone={live?.status === 'LIVE' ? 'live' : undefined}
          hint={
            live ? (
              <Link href={`/studio/${live.id}`} className="sl-link">
                Open stream manager →
              </Link>
            ) : latest?.startedAt ? (
              `Last live ${new Date(latest.startedAt).toLocaleDateString()}`
            ) : (
              'You have not gone live yet'
            )
          }
        />
        <StatCard
          icon={<Users size={16} />}
          label="Followers"
          value={channelQ.data ? formatViewers(channelQ.data.followerCount) : '—'}
          hint={totals ? `+${totals.newFollowers} in the last 30 days` : ' '}
        />
        <StatCard
          icon={<Eye size={16} />}
          label="Peak viewers"
          value={String(peak)}
          hint={`Best concurrent audience across ${ended.length} broadcast${ended.length === 1 ? '' : 's'}`}
        />
        <StatCard
          icon={<Clock size={16} />}
          label="Watch time · 30 days"
          value={totals ? minutes(totals.viewerMinutes) : '—'}
          hint={
            totals
              ? `${totals.uniqueViewers} unique viewer${totals.uniqueViewers === 1 ? '' : 's'}`
              : ' '
          }
        />
      </div>

      <div className="sl-dash-grid">
        <div className="sl-dash-main">
          {latest ? <LatestStream stream={latest} /> : <FirstStream />}
          <section className="sl-panel">
            <div className="sl-panel-head">
              <h2>Your streams</h2>
              {streams.length > DASH_STREAMS ? (
                <Link href="/studio/streams" className="sl-panel-link">
                  View all {streams.length} <ArrowRight size={14} />
                </Link>
              ) : (
                <span className="sl-muted">{streams.length}</span>
              )}
            </div>
            {streams.length === 0 ? (
              <p className="sl-muted" style={{ margin: 0 }}>
                No streams yet.{' '}
                <Link href="/studio/streams/new" className="sl-link">
                  Create your first stream
                </Link>
                .
              </p>
            ) : (
              <StreamsList streams={recentStreams} onDelete={remove} />
            )}
          </section>
        </div>

        <div className="sl-dash-side">
          <div className="sl-panel">
            <div className="sl-panel-head">
              <h2>Upcoming</h2>
              <Link href="/studio/streams/new" className="sl-panel-link">
                Schedule <ArrowRight size={14} />
              </Link>
            </div>
            {upcoming.length === 0 ? (
              <div className="sl-upcoming-empty">
                <span className="sl-upcoming-empty-ic">
                  <CalendarClock size={20} />
                </span>
                <div>
                  <b>Nothing scheduled</b>
                  <span>Let followers know when to tune in.</span>
                </div>
                <Link href="/studio/streams/new" className="sl-btn sl-btn-sm">
                  <Plus size={14} />
                  Schedule
                </Link>
              </div>
            ) : (
              <div className="sl-upcoming">
                {upcoming.slice(0, 3).map((s) => (
                  <Link key={s.id} href={`/studio/${s.id}`} className="sl-upcoming-item">
                    <span className="sl-upcoming-date">
                      <b>{new Date(s.scheduledFor!).getDate()}</b>
                      {new Date(s.scheduledFor!).toLocaleDateString(undefined, { month: 'short' })}
                    </span>
                    <span className="sl-upcoming-text">
                      <b>{s.title}</b>
                      <small>
                        <CalendarClock size={12} />{' '}
                        {new Date(s.scheduledFor!).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                        {' · '}
                        {s.visibility.toLowerCase()}
                      </small>
                    </span>
                  </Link>
                ))}
                {upcoming.length > 3 && (
                  <Link href="/studio/streams" className="sl-panel-more">
                    View all {upcoming.length} scheduled <ArrowRight size={14} />
                  </Link>
                )}
              </div>
            )}
          </div>

          <div className="sl-panel">
            <div className="sl-panel-head">
              <h2>Last 30 days</h2>
              <Link href="/studio/analytics" className="sl-panel-link">
                Analytics <ArrowRight size={14} />
              </Link>
            </div>
            {statsQ.isLoading ? (
              <Skeleton height={120} radius={12} />
            ) : (
              <dl className="sl-summary">
                <div>
                  <dt>
                    <Video size={15} /> Broadcasts
                  </dt>
                  <dd>{totals?.broadcasts ?? 0}</dd>
                </div>
                <div>
                  <dt>
                    <Clock size={15} /> Time live
                  </dt>
                  <dd>{minutes(totals?.liveMinutes ?? 0)}</dd>
                </div>
                <div>
                  <dt>
                    <Users size={15} /> Unique viewers
                  </dt>
                  <dd>{totals?.uniqueViewers ?? 0}</dd>
                </div>
                <div>
                  <dt>
                    <MessageSquare size={15} /> Chat messages
                  </dt>
                  <dd>{totals?.chatMessages ?? 0}</dd>
                </div>
              </dl>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
