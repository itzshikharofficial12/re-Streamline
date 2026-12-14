'use client';

import { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Clock,
  Eye,
  Gavel,
  MessageSquare,
  MessageSquareWarning,
  Shield,
  ShieldCheck,
  TriangleAlert
} from 'lucide-react';
import type { ChannelModSettings } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { PageSkeleton, Skeleton, toast } from '@/components/app/primitives';
import { errText, type ModScope } from '@/components/studio/moderation/shared';
import { SettingsTab, AUTOMOD } from '@/components/studio/moderation/SettingsTab';
import { ReviewTab } from '@/components/studio/moderation/ReviewTab';
import { BansTab } from '@/components/studio/moderation/BansTab';
import { AppealsTab } from '@/components/studio/moderation/AppealsTab';
import { LogTab } from '@/components/studio/moderation/LogTab';
import { PeopleTab } from '@/components/studio/moderation/PeopleTab';

type Tab = 'overview' | 'review' | 'settings' | 'people' | 'bans' | 'appeals' | 'log';
const TABS: [Tab, string][] = [
  ['overview', 'Overview'],
  ['review', 'Review queue'],
  ['settings', 'Chat settings'],
  ['people', 'People'],
  ['bans', 'Bans & timeouts'],
  ['appeals', 'Unban requests'],
  ['log', 'Activity log']
];

function protections(s: ChannelModSettings): string[] {
  const out: string[] = [];
  if (!s.chatEnabled) out.push('Chat is off for viewers');
  if (s.autoModLevel > 0) out.push(`AutoMod: ${AUTOMOD[s.autoModLevel].name}`);
  if (s.blockedTerms.length) out.push(`${s.blockedTerms.length} blocked terms`);
  if (s.blockLinks) out.push('Links blocked');
  if (s.slowModeSeconds) out.push(`Slow mode ${s.slowModeSeconds}s`);
  if (s.followersOnly) out.push('Followers-only');
  if (s.minAccountAgeMinutes) out.push('Minimum account age');
  if (s.requireVerifiedEmail) out.push('Verified email required');
  if (s.uniqueChat) out.push('Unique chat');
  if (s.chatDelaySeconds) out.push(`Chat delay ${s.chatDelaySeconds}s`);
  if (s.rules) out.push('Chat rules shown to viewers');
  return out;
}

function Overview({ scope, go }: { scope: ModScope; go: (t: Tab) => void }) {
  const qc = useQueryClient();
  const ch = scope.channel ?? 'me';
  const { data: o } = useQuery({
    queryKey: ['moderation', 'overview', ch],
    queryFn: () => api.moderation.overview(scope.channel),
    refetchInterval: 15_000
  });
  const { data: s } = useQuery({
    queryKey: ['moderation', 'settings', ch],
    queryFn: () => api.moderation.settings(scope.channel)
  });

  const shield = async (enabled: boolean) => {
    try {
      const next = await api.moderation.setShield(enabled, scope.channel);
      qc.setQueryData(['moderation', 'settings', ch], next);
      toast.success(
        enabled ? 'Shield Mode is on.' : 'Shield Mode is off. Previous settings restored.'
      );
    } catch (e) {
      toast.error(errText(e));
    }
  };

  if (!o || !s) return <Skeleton height={420} />;
  const list = protections(s);
  const stats: [string, number, React.ReactNode, string][] = [
    ['Messages', o.week.messages, <MessageSquare key="m" size={16} />, 'Sent in your chat'],
    ['Removed', o.week.removed, <Eye key="r" size={16} />, 'Deleted or denied'],
    [
      'Held by AutoMod',
      o.week.held,
      <MessageSquareWarning key="h" size={16} />,
      `${o.week.approved} allowed after review`
    ],
    ['Warnings', o.week.warnings, <TriangleAlert key="w" size={16} />, 'Issued'],
    ['Timeouts', o.week.timeouts, <Clock key="t" size={16} />, 'Issued'],
    ['Bans', o.week.bans, <Ban key="b" size={16} />, 'Issued']
  ];

  return (
    <div className="sl-mod-overview">
      <section className={`sl-panel sl-shield${s.shieldMode ? ' on' : ''}`}>
        <div className="sl-shield-icon">
          {s.shieldMode ? <ShieldCheck size={26} /> : <Shield size={26} />}
        </div>
        <div className="sl-shield-text">
          <h2>Shield Mode {s.shieldMode ? 'is on' : ''}</h2>
          <p>
            One switch for raids and spam waves: slow mode 30s, followers of 10+ minutes only,
            accounts older than a week with a verified email, unique chat, no links and AutoMod on
            High. Turning it off restores your previous settings.
          </p>
        </div>
        <button
          type="button"
          className={`sl-btn ${s.shieldMode ? '' : 'sl-btn-primary'}`}
          onClick={() => void shield(!s.shieldMode)}
        >
          {s.shieldMode ? 'Turn off' : 'Turn on Shield Mode'}
        </button>
      </section>

      {(o.pendingHeld > 0 || o.pendingUnbanRequests > 0 || o.live) && (
        <div className="sl-mod-attn">
          {o.live && (
            <div className="sl-attn-card">
              <span className="sl-state sl-state-live">Live</span>
              <div>
                <b>{o.live.title}</b>
                <span>Moderate in the live chat or here.</span>
              </div>
              <Link href={`/watch/${o.live.id}`} className="sl-btn sl-btn-sm">
                Open chat
              </Link>
            </div>
          )}
          {o.pendingHeld > 0 && (
            <button type="button" className="sl-attn-card" onClick={() => go('review')}>
              <span className="sl-attn-num">{o.pendingHeld}</span>
              <div>
                <b>Held message{o.pendingHeld === 1 ? '' : 's'} to review</b>
                <span>AutoMod is waiting for a decision.</span>
              </div>
            </button>
          )}
          {o.pendingUnbanRequests > 0 && (
            <button type="button" className="sl-attn-card" onClick={() => go('appeals')}>
              <span className="sl-attn-num">{o.pendingUnbanRequests}</span>
              <div>
                <b>Unban request{o.pendingUnbanRequests === 1 ? '' : 's'}</b>
                <span>Banned viewers are asking for another chance.</span>
              </div>
            </button>
          )}
        </div>
      )}

      <section>
        <h3 className="sl-mod-h3">Last 7 days</h3>
        <div className="sl-stats sl-stats-6">
          {stats.map(([label, value, icon, hint]) => (
            <div key={label} className="sl-stat">
              <div className="sl-stat-top">
                <span className="sl-stat-ic">{icon}</span>
                {label}
              </div>
              <div className="sl-stat-value">{value.toLocaleString()}</div>
              <div className="sl-stat-hint">{hint}</div>
            </div>
          ))}
        </div>
      </section>

      <div className="sl-mod-two">
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Active protections</h2>
            <button type="button" className="sl-panel-link" onClick={() => go('settings')}>
              {scope.role === 'owner' ? 'Edit' : 'View'}
            </button>
          </div>
          {list.length === 0 ? (
            <p className="sl-muted" style={{ margin: 0 }}>
              No filters are on. Anyone signed in can chat. Consider AutoMod Low and a few blocked
              terms.
            </p>
          ) : (
            <ul className="sl-mod-chips">
              {list.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </section>
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Right now</h2>
          </div>
          <div className="sl-mod-now">
            <button type="button" onClick={() => go('bans')}>
              <b>{o.activeBans}</b>
              <span>banned</span>
            </button>
            <button type="button" onClick={() => go('bans')}>
              <b>{o.activeTimeouts}</b>
              <span>timed out</span>
            </button>
            <button type="button" onClick={() => go('people')}>
              <b>{o.moderators}</b>
              <span>moderators</span>
            </button>
            <button type="button" onClick={() => go('people')}>
              <b>{o.vips}</b>
              <span>VIPs</span>
            </button>
          </div>
        </section>
      </div>

      <section className="sl-panel sl-mod-fair">
        <div className="sl-panel-head">
          <h2>
            <Gavel size={16} /> Fair moderation on StreamLine
          </h2>
        </div>
        <ul>
          <li>
            <b>Every restriction has a reason.</b> Warned, timed-out and banned viewers get a
            notification with the reason, how long it lasts and how to contest it.
          </li>
          <li>
            <b>Bans can be appealed.</b> Banned viewers can send an unban request from the chat.
            Answer them in Unban requests.
          </li>
          <li>
            <b>Decisions are recorded.</b> The Activity log keeps who did what and why.
          </li>
          <li>
            <b>Illegal content goes to StreamLine.</b> Threats, child-safety issues or other illegal
            content: use Report on the message so the StreamLine team can act. Channel moderation
            only controls your chat.
          </li>
        </ul>
      </section>
    </div>
  );
}

function ModerationInner() {
  const { user } = useRequireSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = (TABS.find(([t]) => t === params.get('tab'))?.[0] ?? 'overview') as Tab;
  const channelParam = params.get('channel')?.toLowerCase() || undefined;
  const userParam = params.get('user');

  const channels = useQuery({
    queryKey: ['moderation', 'channels'],
    queryFn: api.moderation.channels,
    enabled: !!user
  });

  const scope: ModScope | null = useMemo(() => {
    if (!user || !channels.data) return null;
    const c =
      channels.data.find((x) => x.username === channelParam) ??
      channels.data.find((x) => x.role === 'owner');
    if (!c) return null;
    return {
      channel: c.role === 'owner' ? undefined : c.username,
      role: c.role,
      name: c.username
    };
  }, [user, channels.data, channelParam]);

  const ch = scope?.channel ?? 'me';
  const overview = useQuery({
    queryKey: ['moderation', 'overview', ch],
    queryFn: () => api.moderation.overview(scope?.channel),
    enabled: !!scope,
    refetchInterval: 15_000
  });

  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ''}`, { scroll: false });
  };
  const go = (t: Tab) => setParams({ tab: t === 'overview' ? null : t, user: null });
  const openUser = (u: string | null) => setParams({ tab: 'people', user: u });

  if (!user || !scope) return <PageSkeleton cards={4} />;
  const counts: Partial<Record<Tab, number>> = {
    review: overview.data?.pendingHeld,
    appeals: overview.data?.pendingUnbanRequests,
    bans: overview.data ? overview.data.activeBans + overview.data.activeTimeouts : undefined
  };

  return (
    <div className="sl-content sl-mod">
      <header className="sl-dash-head">
        <div>
          <h1>Moderation</h1>
          <p>
            {scope.role === 'owner'
              ? 'Keep your chat safe: filters, people, reviews, appeals and a full record of decisions.'
              : `You're moderating @${scope.name}'s chat.`}
          </p>
        </div>
        {channels.data && channels.data.length > 1 && (
          <label className="sl-mod-switch">
            <span>Channel</span>
            <select
              className="sl-input"
              value={scope.name}
              onChange={(e) => {
                const c = channels.data!.find((x) => x.username === e.target.value)!;
                setParams({ channel: c.role === 'owner' ? null : c.username, user: null });
              }}
              aria-label="Channel to moderate"
            >
              {channels.data.map((c) => (
                <option key={c.id} value={c.username}>
                  @{c.username}
                  {c.role === 'owner' ? ' (you)' : ' (moderator)'}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      <nav className="sl-filter-tabs sl-mod-tabs" role="tablist" aria-label="Moderation sections">
        {TABS.map(([t, label]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? 'on' : ''}
            onClick={() => go(t)}
          >
            {label}
            {counts[t] ? <span>{counts[t]}</span> : null}
          </button>
        ))}
      </nav>

      <div className="sl-mod-body">
        {tab === 'overview' && <Overview scope={scope} go={go} />}
        {tab === 'review' && <ReviewTab scope={scope} onOpenUser={openUser} />}
        {tab === 'settings' && <SettingsTab scope={scope} />}
        {tab === 'people' && <PeopleTab scope={scope} user={userParam} onOpenUser={openUser} />}
        {tab === 'bans' && <BansTab scope={scope} onOpenUser={openUser} />}
        {tab === 'appeals' && <AppealsTab scope={scope} onOpenUser={openUser} />}
        {tab === 'log' && <LogTab scope={scope} onOpenUser={openUser} />}
      </div>
    </div>
  );
}

export default function ModerationPage() {
  return (
    <Suspense fallback={<PageSkeleton cards={4} />}>
      <ModerationInner />
    </Suspense>
  );
}
