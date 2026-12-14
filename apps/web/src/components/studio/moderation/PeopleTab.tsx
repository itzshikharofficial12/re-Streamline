'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MailCheck, MailWarning, Search, Trash2, UserMinus, UserPlus } from 'lucide-react';
import type { ModeratorEntry, ModUserCard } from '@streamline/types';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import {
  ModActionDialog,
  type ModActionInput,
  type ModActionKind
} from '@/components/app/ModActionDialog';
import {
  actionTone,
  age,
  ago,
  categoryLabel,
  describeAction,
  errText,
  remaining,
  type ModScope
} from './shared';

const ROLE_LABEL: Record<string, string> = {
  owner: 'Channel owner',
  moderator: 'Moderator',
  admin: 'StreamLine staff',
  vip: 'VIP',
  viewer: 'Viewer'
};

export function UserCard({
  scope,
  username,
  onClose
}: {
  scope: ModScope;
  username: string;
  onClose?: () => void;
}) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const key = ['moderation', 'user', scope.channel ?? 'me', username];
  const {
    data: u,
    error,
    isLoading
  } = useQuery({
    queryKey: key,
    queryFn: () => api.moderation.user(username, scope.channel),
    retry: false
  });
  const [action, setAction] = useState<ModActionKind | null>(null);
  const [note, setNote] = useState('');
  const owner = scope.role === 'owner';

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['moderation'] });
  };

  if (isLoading) return <Skeleton height={320} />;
  if (error || !u)
    return (
      <div className="sl-mod-empty">
        <b>No user called @{username}</b>
        <span>Check the spelling and try again.</span>
      </div>
    );

  const canAct = u.role !== 'owner' && (owner ? true : u.role === 'viewer' || u.role === 'vip');

  const run = async (input: ModActionInput) => {
    try {
      if (input.kind === 'warn') {
        await api.moderation.warn(
          { username: u.username, category: input.category, reason: input.reason },
          scope.channel
        );
      } else {
        await api.moderation.ban(
          {
            username: u.username,
            durationSeconds: input.kind === 'timeout' ? input.seconds : undefined,
            category: input.category,
            reason: input.reason
          },
          scope.channel
        );
      }
      toast.success(`Done. @${u.username} was notified with the reason.`);
      refresh();
      return true;
    } catch (e) {
      toast.error(errText(e));
      return false;
    }
  };

  const unban = async () => {
    try {
      await api.moderation.unban(u.username, scope.channel);
      toast.success(`@${u.username} can chat again.`);
      refresh();
    } catch (e) {
      toast.error(errText(e));
    }
  };

  const setRole = async (role: 'moderator' | 'vip' | 'none') => {
    try {
      if (role === 'moderator') await api.moderation.addModerator(u.username);
      else if (role === 'vip') await api.moderation.addVip(u.username);
      else if (u.role === 'moderator') {
        const ok = await confirm({
          title: `Remove @${u.username} as moderator?`,
          confirmLabel: 'Remove'
        });
        if (!ok) return;
        await api.moderation.removeModerator(u.username);
      } else await api.moderation.removeVip(u.username);
      toast.success('Role updated.');
      refresh();
    } catch (e) {
      toast.error(errText(e));
    }
  };

  const addNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    try {
      qc.setQueryData(key, await api.moderation.addNote(u.username, note.trim(), scope.channel));
      setNote('');
    } catch (err) {
      toast.error(errText(err));
    }
  };

  const delNote = async (id: string) => {
    try {
      await api.moderation.deleteNote(id, scope.channel);
      qc.setQueryData<ModUserCard>(key, (cur) =>
        cur ? { ...cur, notes: cur.notes.filter((n) => n.id !== id) } : cur
      );
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <div className="sl-ucard">
      <div className="sl-ucard-head">
        <Avatar name={u.username} src={u.avatarUrl} size={56} />
        <div className="sl-ucard-id">
          <h3>
            {u.displayName || u.username}
            <span className={`sl-ucard-role role-${u.role}`}>{ROLE_LABEL[u.role]}</span>
          </h3>
          <Link href={`/channel/${u.username}`} className="sl-muted">
            @{u.username}
          </Link>
        </div>
        {onClose && (
          <button type="button" className="sl-btn sl-btn-sm sl-btn-quiet" onClick={onClose}>
            Close
          </button>
        )}
      </div>

      <div className="sl-ucard-facts">
        <div>
          <span className="k">Account age</span>
          <span className="v" title={new Date(u.accountCreatedAt).toLocaleString()}>
            {age(u.accountCreatedAt)}
          </span>
        </div>
        <div>
          <span className="k">Follower</span>
          <span className="v">{u.followedAt ? `for ${age(u.followedAt)}` : 'Not following'}</span>
        </div>
        <div>
          <span className="k">Messages here</span>
          <span className="v">{u.messageCount.toLocaleString()}</span>
        </div>
        <div>
          <span className="k">Email</span>
          <span className="v sl-ucard-email">
            {u.emailVerified ? (
              <>
                <MailCheck size={14} /> Verified
              </>
            ) : (
              <>
                <MailWarning size={14} /> Not verified
              </>
            )}
          </span>
        </div>
      </div>

      <div className="sl-ucard-counts">
        {(
          [
            [u.counts.warnings, 'warning'],
            [u.counts.timeouts, 'timeout'],
            [u.counts.bans, 'ban'],
            [u.counts.deleted, 'removed message']
          ] as [number, string][]
        ).map(([n, label]) => (
          <span key={label}>
            <b>{n}</b> {label}
            {n === 1 ? '' : 's'}
          </span>
        ))}
      </div>

      {u.restriction && (
        <div className="sl-ucard-restricted">
          <b>
            {u.restriction.until
              ? `Timed out · ${remaining(u.restriction.until)}`
              : 'Banned from chat'}
          </b>
          <span>
            {categoryLabel(u.restriction.category) ?? 'No reason given'}
            {u.restriction.reason ? ` — “${u.restriction.reason}”` : ''}
            {u.restriction.createdBy ? ` · by @${u.restriction.createdBy}` : ''} ·{' '}
            {ago(u.restriction.createdAt)}
          </span>
          <button type="button" className="sl-btn sl-btn-sm" onClick={() => void unban()}>
            {u.restriction.until ? 'End timeout' : 'Unban'}
          </button>
        </div>
      )}

      {canAct && (
        <div className="sl-ucard-actions">
          <button type="button" className="sl-btn sl-btn-sm" onClick={() => setAction('warn')}>
            Warn
          </button>
          <button type="button" className="sl-btn sl-btn-sm" onClick={() => setAction('timeout')}>
            Time out
          </button>
          <button
            type="button"
            className="sl-btn sl-btn-sm sl-btn-danger"
            onClick={() => setAction('ban')}
          >
            Ban
          </button>
          {owner && u.role === 'viewer' && (
            <>
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={() => void setRole('vip')}
              >
                <UserPlus size={14} /> Make VIP
              </button>
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={() => void setRole('moderator')}
              >
                <UserPlus size={14} /> Make moderator
              </button>
            </>
          )}
          {owner && (u.role === 'vip' || u.role === 'moderator') && (
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => void setRole('none')}>
              <UserMinus size={14} /> Remove {u.role === 'vip' ? 'VIP' : 'moderator'}
            </button>
          )}
        </div>
      )}

      <div className="sl-ucard-cols">
        <div>
          <h4>Recent messages</h4>
          {u.recentMessages.length === 0 ? (
            <p className="sl-muted">No messages in your chat.</p>
          ) : (
            <ul className="sl-ucard-msgs">
              {u.recentMessages.map((m) => (
                <li key={m.id} className={m.deleted ? 'deleted' : ''}>
                  <span>{m.body}</span>
                  <small>
                    {ago(m.createdAt)} · {m.streamTitle}
                    {m.deleted ? ' · removed' : m.held ? ' · held for review' : ''}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4>Moderation history</h4>
          {u.history.length === 0 ? (
            <p className="sl-muted">Clean record in your channel.</p>
          ) : (
            <ul className="sl-log sl-log-compact">
              {u.history.map((a) => {
                const { text, detail } = describeAction(a);
                return (
                  <li key={a.id} className={`tone-${actionTone(a.action)}`}>
                    <span className="sl-log-dot" aria-hidden="true" />
                    <div>
                      <p>{text}</p>
                      {detail && <small>{detail}</small>}
                    </div>
                    <time dateTime={a.createdAt}>{ago(a.createdAt)}</time>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="sl-ucard-notes">
        <h4>Moderator notes</h4>
        <p className="sl-muted" style={{ margin: '0 0 8px', fontSize: 12.5 }}>
          Private to you and your moderators. @{u.username} never sees them.
        </p>
        <form onSubmit={addNote} className="sl-terms-add">
          <input
            className="sl-input"
            value={note}
            maxLength={1000}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a note…"
            aria-label="New note"
          />
          <button type="submit" className="sl-btn" disabled={!note.trim()}>
            Add
          </button>
        </form>
        {u.notes.length > 0 && (
          <ul className="sl-ucard-notelist">
            {u.notes.map((n) => (
              <li key={n.id}>
                <p>{n.body}</p>
                <small className="sl-muted">
                  {n.author ? `@${n.author}` : 'Former moderator'} · {ago(n.createdAt)}
                </small>
                <button
                  type="button"
                  className="sl-icon-btn"
                  aria-label="Delete note"
                  onClick={() => void delNote(n.id)}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {action && (
        <ModActionDialog
          username={u.username}
          initial={action}
          onSubmit={run}
          onClose={() => setAction(null)}
        />
      )}
    </div>
  );
}

function TeamList({
  title,
  desc,
  empty,
  list,
  owner,
  onAdd,
  onRemove,
  onOpen
}: {
  title: string;
  desc: string;
  empty: string;
  list: ModeratorEntry[] | undefined;
  owner: boolean;
  onAdd: (u: string) => Promise<void>;
  onRemove: (u: string) => Promise<void>;
  onOpen: (u: string) => void;
}) {
  const [name, setName] = useState('');
  return (
    <section className="sl-panel">
      <div className="sl-panel-head">
        <h2>{title}</h2>
        <span className="sl-muted">{list?.length ?? 0}</span>
      </div>
      <p className="sl-muted" style={{ margin: 0, fontSize: 13.5 }}>
        {desc}
      </p>
      {!list ? (
        <Skeleton height={60} />
      ) : list.length === 0 ? (
        <p className="sl-muted" style={{ margin: 0 }}>
          {empty}
        </p>
      ) : (
        <ul className="sl-team">
          {list.map((m) => (
            <li key={m.username}>
              <Avatar name={m.username} size={30} />
              <button type="button" className="sl-linkish" onClick={() => onOpen(m.username)}>
                @{m.username}
              </button>
              <small className="sl-muted">since {new Date(m.addedAt).toLocaleDateString()}</small>
              {owner && (
                <button
                  type="button"
                  className="sl-btn sl-btn-sm sl-btn-quiet"
                  onClick={() => void onRemove(m.username)}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {owner && (
        <form
          className="sl-terms-add"
          onSubmit={async (e) => {
            e.preventDefault();
            const u = name.trim().replace(/^@/, '');
            if (!u) return;
            await onAdd(u);
            setName('');
          }}
        >
          <input
            className="sl-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Username"
            aria-label={`Add to ${title.toLowerCase()}`}
            autoComplete="off"
          />
          <button type="submit" className="sl-btn" disabled={!name.trim()}>
            Add
          </button>
        </form>
      )}
    </section>
  );
}

export function PeopleTab({
  scope,
  user,
  onOpenUser
}: {
  scope: ModScope;
  user: string | null;
  onOpenUser: (u: string | null) => void;
}) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const ch = scope.channel ?? 'me';
  const mods = useQuery({
    queryKey: ['moderation', 'mods', ch],
    queryFn: () => api.moderation.moderators(scope.channel)
  });
  const vips = useQuery({
    queryKey: ['moderation', 'vips', ch],
    queryFn: () => api.moderation.vips(scope.channel)
  });
  const [lookup, setLookup] = useState(user ?? '');
  useEffect(() => setLookup(user ?? ''), [user]);
  const owner = scope.role === 'owner';

  const wrap = (fn: () => Promise<unknown>, msg: string) => async () => {
    try {
      await fn();
      toast.success(msg);
      void qc.invalidateQueries({ queryKey: ['moderation'] });
    } catch (e) {
      toast.error(errText(e));
    }
  };

  return (
    <div className="sl-mod-grid">
      <section className="sl-panel">
        <div className="sl-panel-head">
          <h2>Look up a user</h2>
        </div>
        <form
          className="sl-terms-add"
          onSubmit={(e) => {
            e.preventDefault();
            const u = lookup.trim().replace(/^@/, '').toLowerCase();
            if (u) onOpenUser(u);
          }}
        >
          <label className="sl-content-search" style={{ flex: 1 }}>
            <Search size={15} />
            <input
              value={lookup}
              onChange={(e) => setLookup(e.target.value)}
              placeholder="Username"
              aria-label="Look up a user"
              autoComplete="off"
            />
          </label>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={!lookup.trim()}>
            Look up
          </button>
        </form>
        {user ? (
          <UserCard key={user} scope={scope} username={user} onClose={() => onOpenUser(null)} />
        ) : (
          <div className="sl-mod-empty">
            <b>See everything about a viewer</b>
            <span>
              Account age, follow date, recent messages, past warnings, timeouts and bans, plus
              private moderator notes. Tip: use “View user in Studio” on any chat message.
            </span>
          </div>
        )}
      </section>

      <div className="sl-mod-side-stack">
        <TeamList
          title="Moderators"
          desc="Delete messages, warn, time out and ban viewers, review held messages and answer unban requests. They can open this page for your channel."
          empty="No moderators yet."
          list={mods.data}
          owner={owner}
          onOpen={onOpenUser}
          onAdd={(u) => wrap(() => api.moderation.addModerator(u), `@${u} is now a moderator.`)()}
          onRemove={async (u) => {
            const ok = await confirm({
              title: `Remove @${u} as moderator?`,
              confirmLabel: 'Remove'
            });
            if (ok) await wrap(() => api.moderation.removeModerator(u), 'Moderator removed.')();
          }}
        />
        <TeamList
          title="VIPs"
          desc="Trusted chatters. They skip slow mode, follower and account rules, chat delay, link blocking, blocked terms and AutoMod, but can’t moderate."
          empty="No VIPs yet."
          list={vips.data}
          owner={owner}
          onOpen={onOpenUser}
          onAdd={(u) => wrap(() => api.moderation.addVip(u), `@${u} is now a VIP.`)()}
          onRemove={(u) => wrap(() => api.moderation.removeVip(u), 'VIP removed.')()}
        />
      </div>
    </div>
  );
}
