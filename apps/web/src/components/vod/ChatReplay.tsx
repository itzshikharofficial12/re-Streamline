'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import type { ChatReplayMessage, ChatRole } from '@streamline/types';
import { api } from '@/lib/api';
import { formatDuration } from '@/components/app/ui';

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
const SHOWN = 150;
const CHUNK = 300;

/**
 * Twitch-style chat replay: the broadcast's chat plays back in sync with the video. Messages
 * load in chunks ahead of the playhead; seeking backwards or far ahead reloads from there.
 * Clicking a timestamp seeks the video.
 */
export function ChatReplay({
  recordingId,
  currentTime,
  onSeek
}: {
  recordingId: string;
  currentTime: number;
  onSeek: (seconds: number) => void;
}) {
  const [messages, setMessages] = useState<ChatReplayMessage[]>([]);
  const [window_, setWindow] = useState<{ from: number; next: number | null } | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const loading = useRef(false);
  const list = useRef<HTMLDivElement>(null);

  const load = async (from: number, reset: boolean) => {
    if (loading.current) return;
    loading.current = true;
    try {
      const page = await api.recordings.chat(recordingId, Math.floor(from), CHUNK);
      setTotal(page.total);
      setMessages((cur) => (reset ? page.messages : [...cur, ...page.messages]));
      setWindow((w) => ({ from: reset || !w ? from : w.from, next: page.nextFrom }));
    } catch {
      setTotal((t) => t ?? 0);
    } finally {
      loading.current = false;
    }
  };

  // First load, and reload when the replay changes.
  useEffect(() => {
    setMessages([]);
    setWindow(null);
    setTotal(null);
    void load(0, true);
  }, [recordingId]);

  // Keep the loaded window around the playhead.
  useEffect(() => {
    if (!window_) return;
    const lastLoaded = messages.at(-1)?.offsetSeconds ?? window_.from;
    if (currentTime < window_.from - 1) {
      void load(Math.max(0, currentTime - 30), true);
    } else if (window_.next !== null && currentTime > lastLoaded + 120) {
      void load(Math.max(0, currentTime - 30), true);
    } else if (window_.next !== null && currentTime + 60 > lastLoaded) {
      void load(window_.next, false);
    }
  }, [currentTime, window_]);

  const visible = useMemo(() => {
    const upto = messages.filter((m) => m.offsetSeconds <= currentTime + 0.25);
    return upto.slice(-SHOWN);
  }, [messages, currentTime]);

  useEffect(() => {
    const el = list.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [visible.length, atBottom]);

  return (
    <div className="sl-replay-chat">
      <div
        className="sl-replay-list"
        ref={list}
        role="log"
        aria-label="Chat replay"
        onScroll={() => {
          const el = list.current;
          if (el) setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
        }}
      >
        {total === 0 ? (
          <div className="sl-replay-empty">
            <MessageSquare size={24} />
            <p>No chat messages were sent during this broadcast.</p>
          </div>
        ) : visible.length === 0 ? (
          <div className="sl-replay-empty">
            <MessageSquare size={24} />
            <p>
              {total === null ? 'Loading chat…' : 'Chat messages appear here as the video plays.'}
            </p>
          </div>
        ) : (
          visible.map((m) => (
            <div key={m.id} className="sl-replay-msg">
              <button
                type="button"
                className="sl-replay-time"
                onClick={() => onSeek(m.offsetSeconds)}
                title="Jump to this moment"
              >
                {formatDuration(Math.floor(m.offsetSeconds))}
              </button>
              {BADGE[m.user.role] && (
                <span className={`sl-chat-role role-${m.user.role}`}>{BADGE[m.user.role]}</span>
              )}
              <b style={{ color: colorFor(m.user.username) }}>{m.user.username}</b>
              <span className="sl-replay-body">{m.body}</span>
            </div>
          ))
        )}
      </div>
      {!atBottom && visible.length > 0 && (
        <button
          type="button"
          className="sl-chat-jump"
          onClick={() => {
            setAtBottom(true);
            const el = list.current;
            if (el) el.scrollTop = el.scrollHeight;
          }}
        >
          Latest messages ↓
        </button>
      )}
      <div className="sl-replay-foot">
        {total
          ? `${total.toLocaleString()} message${total === 1 ? '' : 's'} from the live chat`
          : 'Chat replay'}
      </div>
    </div>
  );
}
