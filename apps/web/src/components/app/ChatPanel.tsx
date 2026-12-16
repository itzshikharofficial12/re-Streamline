'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  MOD_REASON_LABELS,
  type ChatMessageDTO,
  type ChatRole,
  type ChatSettings
} from '@streamline/types';
import { CHAT_MESSAGE_MAX_LENGTH } from '@streamline/validation';
import { Check, Info, MoreHorizontal, Shield, X } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useChat } from '../../lib/chat';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../lib/session';
import { Icon } from './Icon';
import { ReportDialog } from './ReportDialog';
import { ModActionDialog, type ModActionInput, type ModActionKind } from './ModActionDialog';
import { Menu, MenuItem, MenuSeparator, Modal, toast } from './primitives';

const NAME_COLORS = [
  '#5B46F5',
  '#22A06B',
  '#E8648C',
  '#F2A33A',
  '#4FB99F',
  '#6FB1EE',
  '#A394F0',
  '#D6457A'
];
const colorFor = (name: string) =>
  NAME_COLORS[[...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % NAME_COLORS.length];

const BADGE: Partial<Record<ChatRole, string>> = {
  owner: 'Creator',
  moderator: 'Mod',
  admin: 'Admin',
  vip: 'VIP'
};

/** Mirrors the server's moderation hierarchy so we only show actions that will work. */
function canActOn(actor: ChatRole | null, target: ChatRole): boolean {
  if (!actor || target === 'owner') return false;
  const plain = target === 'viewer' || target === 'vip';
  if (actor === 'owner') return true;
  if (actor === 'admin') return plain || target === 'moderator';
  return actor === 'moderator' && plain;
}

/** Re-renders every second while `active`, and returns the current time. */
function useNow(active: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [active]);
  return Date.now();
}

const durationText = (min: number) =>
  min >= 1440
    ? `${Math.round(min / 1440)} day${min >= 2880 ? 's' : ''}`
    : min >= 60
      ? `${Math.round(min / 60)} hour${min >= 120 ? 's' : ''}`
      : `${min} min`;

/** Plain-language list of the chat's active rules. */
function activeRules(s: ChatSettings): string[] {
  const out: string[] = [];
  if (s.shieldMode) out.push('Shield Mode is on: stricter protections are active.');
  if (!s.chatEnabled) out.push('Chat is turned off.');
  if (s.followersOnly)
    out.push(
      s.followersOnlyMinutes > 0
        ? `Followers-only: you must have followed for ${durationText(s.followersOnlyMinutes)}.`
        : 'Followers-only chat.'
    );
  if (s.minAccountAgeMinutes > 0)
    out.push(`Accounts must be at least ${durationText(s.minAccountAgeMinutes)} old.`);
  if (s.requireVerifiedEmail) out.push('A verified email address is required.');
  if (s.slowModeSeconds > 0) out.push(`Slow mode: one message every ${s.slowModeSeconds}s.`);
  if (s.uniqueChat) out.push('Unique chat: don’t repeat your previous message.');
  if (s.chatDelaySeconds > 0) out.push(`Messages appear after a ${s.chatDelaySeconds}s delay.`);
  if (s.blockLinks) out.push('Links are not allowed.');
  if (s.autoModLevel > 0) out.push('AutoMod may hold messages for moderator review.');
  return out;
}

const rulesKey = (channelId: string, rules: string) =>
  `sl-rules-ok:${channelId}:${[...rules].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)}`;

export function ChatPanel({
  streamId,
  open,
  className = '',
  style
}: {
  streamId: string;
  /** Whether the stream is live (chat accepts messages). */
  open: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const { user, loading } = useSession();
  const chat = useChat(streamId, loading ? undefined : (user?.id ?? null));
  const qc = useQueryClient();
  // People you blocked (Settings → Privacy) are hidden from your view of every chat.
  const { data: blocks } = useQuery({
    queryKey: ['account', 'blocks'],
    queryFn: api.account.blocks,
    enabled: !!user
  });
  const blocked = new Set((blocks ?? []).map((b) => b.username));
  const visibleMessages = blocked.size
    ? chat.messages.filter((m) => !blocked.has(m.user.username))
    : chat.messages;
  const blockUser = async (username: string) => {
    try {
      qc.setQueryData(['account', 'blocks'], await api.account.block(username));
      toast.success(`Blocked @${username}. You won't see their messages.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not block this user');
    }
  };
  const [draft, setDraft] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [modTarget, setModTarget] = useState<{
    id: string;
    username: string;
    kind: ModActionKind;
  } | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [rulesPrompt, setRulesPrompt] = useState(false);
  const [appealOpen, setAppealOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(true);
  const [atBottom, setAtBottom] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const restriction = chat.me?.restriction ?? null;
  const until = restriction?.until ?? null;
  const restricted = !!restriction && (until === null || new Date(until).getTime() > Date.now());
  const now = useNow(chat.cooldownUntil > Date.now() || !!until);
  const cooldown = Math.max(0, Math.ceil((chat.cooldownUntil - now) / 1000));

  // Keep the newest message in view unless the reader scrolled up.
  useEffect(() => {
    const el = listRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [chat.messages, atBottom]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  };

  const myRole = chat.me?.role ?? null;
  const canMod = !!chat.me?.canModerate;
  const settings = chat.settings;
  const rules = settings?.rules ?? null;
  const needsRules =
    !!rules &&
    !!chat.channelId &&
    !canMod &&
    typeof window !== 'undefined' &&
    !localStorage.getItem(rulesKey(chat.channelId, rules));

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    if (await chat.send(body)) setDraft('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (needsRules) {
      setRulesPrompt(true);
      return;
    }
    await send();
  };

  const studioHref = (username: string) => {
    const q = new URLSearchParams({ tab: 'people', user: username });
    if (myRole !== 'owner' && chat.channelUsername) q.set('channel', chat.channelUsername);
    return `/studio/moderation?${q.toString()}`;
  };

  const runModAction = async (input: ModActionInput) => {
    if (!modTarget) return false;
    const reason = { category: input.category, reason: input.reason };
    const ok =
      input.kind === 'warn'
        ? await chat.warn(modTarget.id, reason)
        : input.kind === 'timeout'
          ? await chat.timeout(modTarget.id, input.seconds ?? 600, reason)
          : await chat.ban(modTarget.id, reason);
    if (ok) {
      toast.success(
        input.kind === 'warn'
          ? `Warned @${modTarget.username}.`
          : input.kind === 'timeout'
            ? `Timed out @${modTarget.username}.`
            : `Banned @${modTarget.username}.`
      );
    }
    return ok;
  };

  const restrictionText = restricted
    ? until
      ? `You are timed out for ${Math.max(1, Math.ceil((new Date(until).getTime() - now) / 60000))} more min.`
      : 'You are banned from this chat.'
    : null;
  const appeal = chat.me?.unbanRequest ?? null;

  const items = (m: ChatMessageDTO) => {
    const own = user?.id === m.user.id;
    const canAct = !own && canActOn(myRole, m.user.role);
    return { own, canAct, canDelete: own || canAct };
  };

  const rulesList = settings ? activeRules(settings) : [];

  return (
    <aside className={`sl-card sl-chat ${className}`} style={style} aria-label="Live chat">
      <div className="sl-chat-head">
        <span>Live chat</span>
        <span className="sl-row" style={{ gap: 6 }}>
          {settings?.shieldMode && (
            <span className="sl-badge sl-badge-soft" title="Shield Mode is on">
              <Shield size={11} /> Shield
            </span>
          )}
          {settings && settings.slowModeSeconds > 0 && (
            <span className="sl-badge sl-badge-soft" title="Slow mode">
              Slow {settings.slowModeSeconds}s
            </span>
          )}
          {settings?.followersOnly && (
            <span className="sl-badge sl-badge-soft" title="Only followers can chat">
              Followers
            </span>
          )}
          {(rulesList.length > 0 || rules) && (
            <button
              type="button"
              className="sl-chat-info"
              aria-label="Chat rules and settings"
              onClick={() => setShowInfo(true)}
            >
              <Info size={15} />
            </button>
          )}
          <span
            className={`sl-chat-dot ${chat.status}`}
            title={chat.status === 'connected' ? 'Connected' : 'Reconnecting…'}
          />
        </span>
      </div>

      {canMod && chat.held.length > 0 && (
        <div className="sl-chat-held" role="region" aria-label="Messages held for review">
          <button
            type="button"
            className="sl-chat-held-head"
            onClick={() => setHeldOpen((o) => !o)}
          >
            <b>Held for review</b>
            <span className="sl-chat-held-count">{chat.held.length}</span>
            <span className="sl-chat-held-toggle">{heldOpen ? 'Hide' : 'Show'}</span>
          </button>
          {heldOpen && (
            <ul>
              {chat.held.slice(-5).map((m) => (
                <li key={m.id}>
                  <div className="sl-chat-held-text">
                    <b style={{ color: colorFor(m.user.username) }}>{m.user.username}</b>{' '}
                    <span>{m.body}</span>
                    <small>{m.heldReason}</small>
                  </div>
                  <span className="sl-chat-held-btns">
                    <button
                      type="button"
                      className="ok"
                      aria-label={`Allow message from ${m.user.username}`}
                      title="Allow"
                      onClick={() => void chat.review(m.id, true)}
                    >
                      <Check size={15} />
                    </button>
                    <button
                      type="button"
                      className="no"
                      aria-label={`Deny message from ${m.user.username}`}
                      title="Deny"
                      onClick={() => void chat.review(m.id, false)}
                    >
                      <X size={15} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="sl-chat-list" ref={listRef} onScroll={onScroll} role="log" aria-live="polite">
        {visibleMessages.length === 0 ? (
          <div className="sl-chat-empty">
            <Icon name="msg" size={26} />
            <p>{open ? 'No messages yet. Say hi!' : 'Chat opens when the stream is live.'}</p>
          </div>
        ) : (
          visibleMessages.map((m) => {
            const it = items(m);
            const showMenu = it.canDelete || (!!user && !it.own) || (canMod && !it.own);
            return (
              <div key={m.id} className={`sl-chat-msg${canMod && m.firstTime ? ' first' : ''}`}>
                <span className="sl-chat-time">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </span>
                {BADGE[m.user.role] && (
                  <span className={`sl-chat-role role-${m.user.role}`}>{BADGE[m.user.role]}</span>
                )}
                {canMod && m.firstTime && <span className="sl-chat-first">First message</span>}
                <b style={{ color: colorFor(m.user.username) }}>{m.user.username}</b>
                <span className="sl-chat-text">{m.body}</span>
                {showMenu && (
                  <span className={`sl-chat-actions ${menuFor === m.id ? 'open' : ''}`}>
                    <Menu
                      width={190}
                      onOpenChange={(o) => setMenuFor(o ? m.id : null)}
                      trigger={
                        <button type="button" aria-label={`Message actions for ${m.user.username}`}>
                          <MoreHorizontal size={15} />
                        </button>
                      }
                    >
                      {it.canDelete && (
                        <MenuItem onSelect={() => void chat.deleteMessage(m.id)}>
                          Delete message
                        </MenuItem>
                      )}
                      {it.canAct && (
                        <>
                          <MenuItem
                            onSelect={() =>
                              setModTarget({
                                id: m.user.id,
                                username: m.user.username,
                                kind: 'warn'
                              })
                            }
                          >
                            Warn…
                          </MenuItem>
                          <MenuItem
                            onSelect={() =>
                              setModTarget({
                                id: m.user.id,
                                username: m.user.username,
                                kind: 'timeout'
                              })
                            }
                          >
                            Time out…
                          </MenuItem>
                          <MenuItem
                            danger
                            onSelect={() =>
                              setModTarget({
                                id: m.user.id,
                                username: m.user.username,
                                kind: 'ban'
                              })
                            }
                          >
                            Ban…
                          </MenuItem>
                        </>
                      )}
                      {canMod && !it.own && (
                        <MenuItem href={studioHref(m.user.username)}>View user in Studio</MenuItem>
                      )}
                      {user && !it.own && (
                        <>
                          {(it.canDelete || canMod) && <MenuSeparator />}
                          <MenuItem onSelect={() => setReportId(m.id)}>Report message</MenuItem>
                          <MenuItem onSelect={() => void blockUser(m.user.username)}>
                            Block @{m.user.username}
                          </MenuItem>
                        </>
                      )}
                    </Menu>
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>
      {!atBottom && (
        <button
          type="button"
          className="sl-chat-jump"
          onClick={() => {
            setAtBottom(true);
            const el = listRef.current;
            if (el) el.scrollTop = el.scrollHeight;
          }}
        >
          New messages ↓
        </button>
      )}

      {chat.notice && (
        <div className="sl-chat-notice" role="status">
          {chat.notice}
          <button type="button" onClick={chat.clearNotice} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {chat.error && (
        <div className="sl-chat-error" role="alert">
          {chat.error}
          <button type="button" onClick={chat.clearError} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      {!user ? (
        <div className="sl-chat-input sl-chat-guest">
          <b>You&apos;re watching as a guest</b>
          <span>Sign in to chat, follow channels and get notified when they go live.</span>
          <div className="sl-row" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <Link href="/login" className="sl-btn sl-btn-primary sl-btn-sm" style={{ flex: 1 }}>
              Sign in to chat
            </Link>
            <Link href="/signup" className="sl-btn sl-btn-sm" style={{ flex: 1 }}>
              Create account
            </Link>
          </div>
        </div>
      ) : restrictionText ? (
        <div className="sl-chat-input sl-chat-note sl-chat-restricted">
          <b>{restrictionText}</b>
          {restriction?.category && (
            <span>
              Reason: {MOD_REASON_LABELS[restriction.category]}
              {restriction.reason ? ` — “${restriction.reason}”` : ''}
            </span>
          )}
          {!until &&
            (appeal?.status === 'PENDING' ? (
              <span className="sl-muted">Your unban request is waiting for review.</span>
            ) : (
              <>
                {appeal?.status === 'DENIED' && (
                  <span className="sl-muted">
                    Your last unban request was denied
                    {appeal.resolution ? `: “${appeal.resolution}”` : ''}.
                  </span>
                )}
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  onClick={() => setAppealOpen(true)}
                >
                  Request unban
                </button>
              </>
            ))}
        </div>
      ) : chat.me?.warning ? (
        <div className="sl-chat-input sl-chat-note sl-chat-warned">
          <b>A moderator warned you</b>
          <span>
            Reason: {MOD_REASON_LABELS[chat.me.warning.category]}
            {chat.me.warning.reason ? ` — “${chat.me.warning.reason}”` : ''}
          </span>
          <button
            type="button"
            className="sl-btn sl-btn-primary sl-btn-sm"
            onClick={() => void chat.acknowledgeWarning()}
          >
            I understand
          </button>
        </div>
      ) : !open ? (
        <div className="sl-chat-input sl-chat-note">Chat opens when the stream is live.</div>
      ) : settings && !settings.chatEnabled && !canMod ? (
        <div className="sl-chat-input sl-chat-note">The creator turned chat off.</div>
      ) : (
        <form className="sl-chat-input" onSubmit={submit}>
          <input
            className="sl-input"
            value={draft}
            maxLength={CHAT_MESSAGE_MAX_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={cooldown > 0 ? `Wait ${cooldown}s…` : 'Send a message'}
            aria-label="Chat message"
            disabled={chat.status !== 'connected'}
          />
          <button
            type="submit"
            className="sl-btn sl-btn-primary"
            disabled={!draft.trim() || cooldown > 0 || chat.status !== 'connected'}
          >
            {cooldown > 0 ? `${cooldown}s` : 'Chat'}
          </button>
        </form>
      )}
      {canMod && (
        <div className="sl-chat-modnote">
          You can moderate this chat: use ⋯ on a message.
          {settings && !settings.chatEnabled ? ' Chat is off for viewers.' : ''}
        </div>
      )}

      {reportId && (
        <ReportDialog
          target={{ targetType: 'MESSAGE', messageId: reportId, label: 'message' }}
          onClose={() => setReportId(null)}
        />
      )}
      {modTarget && (
        <ModActionDialog
          username={modTarget.username}
          initial={modTarget.kind}
          onSubmit={runModAction}
          onClose={() => setModTarget(null)}
        />
      )}
      {showInfo && settings && (
        <Modal open onOpenChange={setShowInfo} title="Chat rules">
          {rules && <p className="sl-chat-rules-text">{rules}</p>}
          {rulesList.length > 0 && (
            <ul className="sl-chat-rules-list">
              {rulesList.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          <button type="button" className="sl-btn sl-btn-block" onClick={() => setShowInfo(false)}>
            Close
          </button>
        </Modal>
      )}
      {rulesPrompt && rules && chat.channelId && (
        <Modal
          open
          onOpenChange={setRulesPrompt}
          title="Before you chat"
          description="The creator asks everyone to follow these rules."
        >
          <p className="sl-chat-rules-text">{rules}</p>
          <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="sl-btn" onClick={() => setRulesPrompt(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-primary"
              onClick={() => {
                localStorage.setItem(rulesKey(chat.channelId!, rules), '1');
                setRulesPrompt(false);
                void send();
              }}
            >
              I agree
            </button>
          </div>
        </Modal>
      )}
      {appealOpen && chat.channelUsername && (
        <AppealDialog
          channel={chat.channelUsername}
          onClose={() => setAppealOpen(false)}
          onSent={() => {
            chat.markUnbanRequested();
            setAppealOpen(false);
          }}
        />
      )}
    </aside>
  );
}

function AppealDialog({
  channel,
  onClose,
  onSent
}: {
  channel: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.moderation.appeal(channel, message.trim());
      toast.success('Unban request sent.');
      onSent();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send the request');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Request unban from @${channel}`}
      description="The channel's moderators will review your request. You'll get a notification with their decision."
    >
      <form onSubmit={submit} className="sl-modact">
        <label className="sl-field">
          <span>Why should you be unbanned?</span>
          <textarea
            className="sl-input"
            rows={4}
            value={message}
            maxLength={1000}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Explain what happened and why it won't happen again."
          />
        </label>
        {error && <p className="sl-chat-error-inline">{error}</p>}
        <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="sl-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="sl-btn sl-btn-primary"
            disabled={busy || message.trim().length < 10}
          >
            {busy ? 'Sending…' : 'Send request'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
