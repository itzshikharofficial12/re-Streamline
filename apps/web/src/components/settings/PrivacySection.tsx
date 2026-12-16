'use client';

import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, History, UserX } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { Card, Row, Switch, errText } from './shared';
import { usePreferences } from './NotificationsSection';

function Blocked() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['account', 'blocks'],
    queryFn: api.account.blocks
  });
  const set = (blocks: Awaited<ReturnType<typeof api.account.blocks>>) =>
    qc.setQueryData(['account', 'blocks'], blocks);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const u = name.trim().replace(/^@/, '').toLowerCase();
    if (!u) return;
    try {
      set(await api.account.block(u));
      setName('');
      toast.success(`Blocked @${u}.`);
    } catch (err) {
      toast.error(errText(err));
    }
  };
  return (
    <Card
      title="Blocked users"
      desc="Blocked people can't follow you (any existing follow is removed) and their chat messages are hidden from you everywhere. They aren't told."
    >
      <form onSubmit={add} className="sl-terms-add">
        <input
          className="sl-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Username to block"
          aria-label="Username to block"
          autoComplete="off"
        />
        <button type="submit" className="sl-btn" disabled={!name.trim()}>
          <UserX size={15} /> Block
        </button>
      </form>
      {isLoading ? (
        <Skeleton height={60} radius={12} />
      ) : !data || data.length === 0 ? (
        <p className="sl-muted" style={{ margin: 0 }}>
          You haven&apos;t blocked anyone. You can also block someone from a chat message&apos;s ⋯
          menu.
        </p>
      ) : (
        <ul className="sl-team">
          {data.map((b) => (
            <li key={b.username}>
              <Avatar name={b.username} size={30} src={b.avatarUrl} />
              <b>{b.displayName || b.username}</b>
              <small className="sl-muted">
                @{b.username} · since {new Date(b.blockedAt).toLocaleDateString()}
              </small>
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={async () => {
                  try {
                    set(await api.account.unblock(b.username));
                    toast.success(`Unblocked @${b.username}.`);
                  } catch (err) {
                    toast.error(errText(err));
                  }
                }}
              >
                Unblock
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function PrivacySection() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { prefs, update } = usePreferences();

  return (
    <>
      <Card title="Your channel" desc="What other people can see on your channel page.">
        {!prefs ? (
          <Skeleton height={48} radius={12} />
        ) : (
          <Row
            title="Show liked replays on my channel"
            desc="Adds a “Liked” tab to your channel listing the replays you've liked. You always see it yourself."
          >
            <Switch
              label="Show liked replays on my channel"
              checked={prefs.privacy.showLikes}
              onChange={(v) =>
                void update(
                  { privacy: { showLikes: v } },
                  v ? 'Liked replays are now public on your channel.' : 'Liked replays are private.'
                )
              }
            />
          </Row>
        )}
      </Card>
      <Card
        title="Watch history"
        desc="Used for “Recently watched” and to resume replays where you stopped."
      >
        {!prefs ? (
          <Skeleton height={80} radius={12} />
        ) : (
          <>
            <Row
              title="Pause watch history"
              desc="While paused, replays you watch aren't added and we don't remember where you stopped."
            >
              <Switch
                label="Pause watch history"
                checked={prefs.privacy.historyPaused}
                onChange={(v) =>
                  void update(
                    { privacy: { historyPaused: v } },
                    v ? 'Watch history paused.' : 'Watch history on.'
                  )
                }
              />
            </Row>
            <Row
              title="Clear watch history"
              desc="Removes everything from “Recently watched” and all resume points."
            >
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Clear your watch history?',
                    confirmLabel: 'Clear history',
                    danger: true
                  });
                  if (!ok) return;
                  try {
                    await api.recordings.clearHistory();
                    void qc.invalidateQueries({ queryKey: ['recordings', 'history'] });
                    toast.success('Watch history cleared.');
                  } catch (err) {
                    toast.error(errText(err));
                  }
                }}
              >
                <History size={14} /> Clear history
              </button>
            </Row>
          </>
        )}
      </Card>

      <Blocked />

      <Card
        title="Your data"
        desc="Get a copy of everything StreamLine stores about you, as a JSON file you can keep or move."
      >
        <Row
          title="Download your data"
          desc="Profile, preferences, streams, replays, follows, chat messages, watch history, likes, notifications, reports you filed, blocked users and signed-in devices."
        >
          <a className="sl-btn sl-btn-sm" href={api.account.exportUrl()} download>
            <Download size={14} /> Download
          </a>
        </Row>
        <Row
          title="Privacy policy"
          desc="What we collect, why, how long we keep it and your rights."
        >
          <a className="sl-btn sl-btn-sm" href="/docs/privacy" target="_blank" rel="noopener">
            Read <ExternalLink size={13} />
          </a>
        </Row>
      </Card>
    </>
  );
}
