'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, Search } from 'lucide-react';
import type { UserPreferences } from '@streamline/types';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast } from '@/components/app/primitives';
import { Card, Switch, errText } from './shared';

type Channel = 'live' | 'newFollower' | 'recordingReady';
const ROWS: { key: Channel; title: string; desc: string }[] = [
  {
    key: 'live',
    title: 'Live streams',
    desc: 'A channel you follow goes live (only channels with their bell on).'
  },
  { key: 'newFollower', title: 'New followers', desc: 'Someone follows your channel.' },
  {
    key: 'recordingReady',
    title: 'Replay ready',
    desc: 'Your broadcast has been saved and can be published.'
  }
];

export function usePreferences() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['account', 'preferences'], queryFn: api.account.preferences });
  const update = async (
    patch: Parameters<typeof api.account.updatePreferences>[0],
    msg = 'Saved.'
  ) => {
    try {
      qc.setQueryData(['account', 'preferences'], await api.account.updatePreferences(patch));
      toast.success(msg);
    } catch (err) {
      toast.error(errText(err));
    }
  };
  return { prefs: q.data, update };
}

function Matrix({
  prefs,
  update
}: {
  prefs: UserPreferences;
  update: ReturnType<typeof usePreferences>['update'];
}) {
  const n = prefs.notifications;
  return (
    <div className="sl-notif-matrix" role="table" aria-label="Notification channels">
      <div className="sl-notif-head" role="row">
        <span role="columnheader">Notify me about</span>
        <span role="columnheader">In-app</span>
        <span role="columnheader">Email</span>
      </div>
      {ROWS.map((r) => (
        <div key={r.key} className="sl-notif-row" role="row">
          <div role="cell">
            <b>{r.title}</b>
            <p>{r.desc}</p>
          </div>
          <span role="cell">
            <Switch
              label={`${r.title} in-app`}
              checked={n[r.key].inApp}
              onChange={(v) => void update({ notifications: { [r.key]: { inApp: v } } })}
            />
          </span>
          <span role="cell">
            <Switch
              label={`${r.title} by email`}
              checked={n[r.key].email}
              onChange={(v) => void update({ notifications: { [r.key]: { email: v } } })}
            />
          </span>
        </div>
      ))}
      <div className="sl-notif-row" role="row">
        <div role="cell">
          <b>Moderation and account notices</b>
          <p>
            Warnings, timeouts, bans, appeal outcomes and security emails. Always on, so you know
            why something happened.
          </p>
        </div>
        <span role="cell">
          <Switch label="Moderation notices in-app" checked disabled onChange={() => undefined} />
        </span>
        <span role="cell">
          <Switch label="Account emails" checked disabled onChange={() => undefined} />
        </span>
      </div>
      <div className="sl-notif-row" role="row">
        <div role="cell">
          <b>Product news</b>
          <p>Occasional emails about new features and tips. No more than a couple a month.</p>
        </div>
        <span role="cell" className="sl-muted">
          —
        </span>
        <span role="cell">
          <Switch
            label="Product news by email"
            checked={n.productEmail}
            onChange={(v) => void update({ notifications: { productEmail: v } })}
          />
        </span>
      </div>
    </div>
  );
}

function Bells() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['users', 'following'],
    queryFn: api.users.following
  });
  const list = (data ?? []).filter((f) => f.username.includes(q.trim().toLowerCase()));
  const toggle = async (username: string, notify: boolean) => {
    try {
      await api.users.setNotify(username, notify);
      qc.setQueryData(['users', 'following'], (cur: typeof data) =>
        cur?.map((f) => (f.username === username ? { ...f, notify } : f))
      );
      toast.success(
        notify
          ? `You'll be notified when ${username} goes live.`
          : `Notifications off for ${username}.`
      );
    } catch (err) {
      toast.error(errText(err));
    }
  };
  return (
    <Card
      title="Channel notifications"
      desc="Choose which followed channels can notify you when they go live."
      actions={
        data && data.length > 6 ? (
          <label className="sl-content-search" style={{ width: 220 }}>
            <Search size={15} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find a channel"
              aria-label="Find a channel"
            />
          </label>
        ) : undefined
      }
    >
      {isLoading ? (
        <Skeleton height={100} radius={14} />
      ) : !data || data.length === 0 ? (
        <p className="sl-muted" style={{ margin: 0 }}>
          You don&apos;t follow any channels yet. <Link href="/browse">Explore</Link> to find some.
        </p>
      ) : (
        <ul className="sl-bells">
          {list.map((f) => (
            <li key={f.username}>
              <Link href={`/channel/${f.username}`} className="sl-bells-who">
                <Avatar name={f.username} size={34} />
                <span>
                  <b>{f.username}</b>
                  <small>
                    {f.liveStream
                      ? 'Live now'
                      : `Following since ${new Date(f.followedAt).toLocaleDateString()}`}
                  </small>
                </span>
              </Link>
              <button
                type="button"
                className={`sl-chanbell ${f.notify ? 'on' : ''}`}
                aria-pressed={f.notify}
                aria-label={
                  f.notify
                    ? `Turn off live notifications for ${f.username}`
                    : `Turn on live notifications for ${f.username}`
                }
                onClick={() => void toggle(f.username, !f.notify)}
              >
                {f.notify ? <Bell size={15} /> : <BellOff size={15} />}
                {f.notify ? 'On' : 'Off'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function NotificationsSection() {
  const { prefs, update } = usePreferences();
  return (
    <>
      <Card
        title="Notifications"
        desc="Pick how StreamLine reaches you. In-app notifications appear under the bell."
      >
        {prefs ? <Matrix prefs={prefs} update={update} /> : <Skeleton height={260} radius={14} />}
      </Card>
      <Bells />
    </>
  );
}
