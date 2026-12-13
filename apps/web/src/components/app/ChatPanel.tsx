'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatMessageDTO, ChatRole } from '@streamline/types';
import { CHAT_MESSAGE_MAX_LENGTH } from '@streamline/validation';
import { useChat } from '../../lib/chat';
import { useSession } from '../../lib/session';
import { Icon } from './Icon';
import { ReportDialog } from './ReportDialog';
import { Menu, MenuItem } from './primitives';
import { MoreHorizontal } from 'lucide-react';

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
  admin: 'Admin'
};
const RANK: Record<ChatRole, number> = { viewer: 0, moderator: 1, admin: 2, owner: 3 };

/** Mirrors the server's moderation hierarchy so we only show actions that will work. */
function canActOn(actor: ChatRole | null, target: ChatRole): boolean {
  if (!actor || target === 'owner') return false;
  if (actor === 'owner') return true;
  if (actor === 'admin') return target === 'viewer' || target === 'moderator';
  return actor === 'moderator' && target === 'viewer';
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
  const [draft, setDraft] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const until = chat.me?.restriction?.until ?? null;
  const restricted =
    !!chat.me?.restriction && (until === null || new Date(until).getTime() > Date.now());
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

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    if (await chat.send(body)) setDraft('');
  };

  const myRole = chat.me?.role ?? null;
  const settings = chat.settings;
  const restrictionText = restricted
    ? until
      ? `You are timed out for ${Math.max(1, Math.ceil((new Date(until).getTime() - now) / 60000))} more min.`
      : 'You are banned from this chat.'
    : null;

  const actions = (m: ChatMessageDTO) => {
    const own = user?.id === m.user.id;
    const items: { label: string; danger?: boolean; run: () => void }[] = [];
    if (own || canActOn(myRole, m.user.role)) {
      items.push({ label: 'Delete message', run: () => void chat.deleteMessage(m.id) });
    }
    if (!own && canActOn(myRole, m.user.role)) {
      items.push({ label: 'Timeout 1 min', run: () => void chat.timeout(m.user.id, 60) });
      items.push({ label: 'Timeout 10 min', run: () => void chat.timeout(m.user.id, 600) });
      items.push({ label: 'Ban from chat', danger: true, run: () => void chat.ban(m.user.id) });
    }
    if (user && !own) items.push({ label: 'Report message', run: () => setReportId(m.id) });
    return items;
  };

  return (
    <aside className={`sl-card sl-chat ${className}`} style={style} aria-label="Live chat">
      <div className="sl-chat-head">
        <span>Live chat</span>
        <span className="sl-row" style={{ gap: 6 }}>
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
          {settings?.blockLinks && (
            <span className="sl-badge sl-badge-soft" title="Links are blocked">
              No links
            </span>
          )}
          <span
            className={`sl-chat-dot ${chat.status}`}
            title={chat.status === 'connected' ? 'Connected' : 'Reconnecting…'}
          />
        </span>
      </div>

      <div className="sl-chat-list" ref={listRef} onScroll={onScroll} role="log" aria-live="polite">
        {chat.messages.length === 0 ? (
          <div className="sl-chat-empty">
            <Icon name="msg" size={26} />
            <p>{open ? 'No messages yet. Say hi!' : 'Chat opens when the stream is live.'}</p>
          </div>
        ) : (
          chat.messages.map((m) => {
            const items = actions(m);
            return (
              <div key={m.id} className="sl-chat-msg">
                <span className="sl-chat-time">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </span>
                {BADGE[m.user.role] && (
                  <span className={`sl-chat-role role-${m.user.role}`}>{BADGE[m.user.role]}</span>
                )}
                <b style={{ color: colorFor(m.user.username) }}>{m.user.username}</b>
                <span className="sl-chat-text">{m.body}</span>
                {items.length > 0 && (
                  <span className={`sl-chat-actions ${menuFor === m.id ? 'open' : ''}`}>
                    <Menu
                      width={170}
                      onOpenChange={(o) => setMenuFor(o ? m.id : null)}
                      trigger={
                        <button type="button" aria-label={`Message actions for ${m.user.username}`}>
                          <MoreHorizontal size={15} />
                        </button>
                      }
                    >
                      {items.map((it) => (
                        <MenuItem key={it.label} danger={it.danger} onSelect={it.run}>
                          {it.label}
                        </MenuItem>
                      ))}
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
        <div className="sl-chat-input sl-chat-note">{restrictionText}</div>
      ) : !open ? (
        <div className="sl-chat-input sl-chat-note">Chat opens when the stream is live.</div>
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
      {reportId && (
        <ReportDialog
          target={{ targetType: 'MESSAGE', messageId: reportId, label: 'message' }}
          onClose={() => setReportId(null)}
        />
      )}
      {RANK[myRole ?? 'viewer'] > 0 && (
        <div className="sl-chat-modnote">You can moderate this chat: use ⋯ on a message.</div>
      )}
    </aside>
  );
}
