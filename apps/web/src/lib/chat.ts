'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  ChatAck,
  ChatClientEvents,
  ChatJoinResult,
  ChatMessageDTO,
  ChatPermissions,
  ChatRestriction,
  ChatServerEvents,
  ChatSettings,
  ChatWarning,
  HeldMessageDTO,
  ModReasonCategory
} from '@streamline/types';
import { api } from './api';

export const REALTIME_URL = process.env.NEXT_PUBLIC_REALTIME_URL || 'http://localhost:4002';
const MAX_MESSAGES = 200;

type ChatSocket = Socket<ChatServerEvents, ChatClientEvents>;
let shared: ChatSocket | null = null;
/**
 * The account the socket authenticated as (user id, or null for anonymous). The server
 * fixes a socket's identity at handshake time, so when the app's signed-in user changes
 * (log in / log out / switch account without a page reload) the socket must reconnect.
 */
let connectedAs: string | null | undefined;
let reconnecting: Promise<void> | null = null;

/** One Socket.IO connection per tab, shared by chat panels and notifications. */
export function getSocket(): ChatSocket {
  if (!shared) {
    shared = io(REALTIME_URL, {
      withCredentials: true,
      transports: ['websocket'],
      // Before every (re)connect, make sure the short-lived access cookie is fresh (getMe()
      // triggers the API's refresh flow when it has expired) and remember who we are.
      auth: (cb) => {
        api.auth
          .getMe()
          .then((u) => (connectedAs = u.id))
          .catch(() => (connectedAs = null))
          .finally(() => cb({}));
      }
    });
    // The server closes a socket when the account's standing changes (e.g. a suspension).
    // Socket.IO does not reconnect after a server-side close, so do it once: the handshake
    // then reflects the current account (a suspended user comes back as a guest).
    shared.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') shared?.connect();
    });
  }
  return shared;
}

/** Reconnects the shared socket so the server sees the current session cookie. */
function reconnect(): Promise<void> {
  if (reconnecting) return reconnecting;
  const socket = getSocket();
  reconnecting = new Promise<void>((resolve) => {
    const done = () => {
      socket.off('connect', done);
      reconnecting = null;
      resolve();
    };
    socket.on('connect', done);
    socket.disconnect();
    socket.connect();
    setTimeout(done, 5000);
  });
  return reconnecting;
}

export type ChatStatus = 'connecting' | 'connected' | 'disconnected';

/** Reconnects if the socket's identity differs from the app session (see `connectedAs`). */
export function ensureSocketIdentity(sessionUserId: string | null | undefined): void {
  if (sessionUserId === undefined || connectedAs === undefined) return;
  if (connectedAs !== sessionUserId) void reconnect();
}

/**
 * @param sessionUserId the app's signed-in user id (null when signed out, undefined while
 *   the session is still loading). Used to keep the socket's identity in sync.
 */
export function useChat(streamId: string, sessionUserId?: string | null) {
  const [status, setStatus] = useState<ChatStatus>('connecting');
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [held, setHeld] = useState<HeldMessageDTO[]>([]);
  const [settings, setSettings] = useState<ChatSettings | null>(null);
  const [me, setMe] = useState<ChatPermissions | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [channelUsername, setChannelUsername] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number>(0);
  const channelRef = useRef<string | null>(null);

  useEffect(() => {
    const socket = getSocket();
    let active = true;

    const join = () => {
      socket.emit('chat:join', { streamId }, (res: ChatAck<ChatJoinResult>) => {
        if (!active) return;
        if (!res.ok || !res.data) {
          setError(res.error?.message ?? 'Could not join chat');
          return;
        }
        channelRef.current = res.data.channelId;
        setChannelId(res.data.channelId);
        setChannelUsername(res.data.channelUsername);
        setMessages(res.data.history);
        setHeld(res.data.held ?? []);
        setSettings(res.data.settings);
        setMe(res.data.me);
        setError(null);
        setStatus('connected');
      });
    };
    const onConnect = () => join();
    const onDisconnect = () => setStatus('disconnected');
    const onMessage = (m: ChatMessageDTO) => {
      if (m.streamId !== streamId) return;
      // With chat delay the sender and moderators get a message twice (now and after the delay).
      setMessages((list) =>
        list.some((x) => x.id === m.id) ? list : [...list, m].slice(-MAX_MESSAGES)
      );
    };
    const onDeleted = ({ messageId }: { messageId: string }) =>
      setMessages((list) => list.filter((m) => m.id !== messageId));
    const onCleared = ({ userId }: { userId: string }) => {
      setMessages((list) => list.filter((m) => m.user.id !== userId));
      setHeld((list) => list.filter((m) => m.user.id !== userId));
    };
    const onSettings = (p: { channelId: string; settings: ChatSettings }) => {
      if (p.channelId === channelRef.current) setSettings(p.settings);
    };
    const onRestriction = (p: { channelId: string; restriction: ChatRestriction | null }) => {
      if (p.channelId === channelRef.current) {
        setMe((cur) => (cur ? { ...cur, restriction: p.restriction } : cur));
      }
    };
    const onWarning = (p: { channelId: string; warning: ChatWarning | null }) => {
      if (p.channelId === channelRef.current) {
        setMe((cur) => (cur ? { ...cur, warning: p.warning } : cur));
      }
    };
    const onHeld = (m: HeldMessageDTO) => {
      if (m.streamId === streamId) setHeld((list) => [...list.filter((x) => x.id !== m.id), m]);
    };
    const onHeldResolved = ({ messageId }: { messageId: string }) =>
      setHeld((list) => list.filter((m) => m.id !== messageId));

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('chat:message', onMessage);
    socket.on('chat:deleted', onDeleted);
    socket.on('chat:user-cleared', onCleared);
    socket.on('chat:settings', onSettings);
    socket.on('chat:restriction', onRestriction);
    socket.on('chat:warning', onWarning);
    socket.on('chat:held', onHeld);
    socket.on('chat:held-resolved', onHeldResolved);
    if (socket.connected) join();
    else setStatus('connecting');

    return () => {
      active = false;
      socket.emit('chat:leave', { streamId });
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('chat:message', onMessage);
      socket.off('chat:deleted', onDeleted);
      socket.off('chat:user-cleared', onCleared);
      socket.off('chat:settings', onSettings);
      socket.off('chat:restriction', onRestriction);
      socket.off('chat:warning', onWarning);
      socket.off('chat:held', onHeld);
      socket.off('chat:held-resolved', onHeldResolved);
    };
  }, [streamId]);

  // Keep the socket's identity in sync with the app session.
  useEffect(() => ensureSocketIdentity(sessionUserId), [sessionUserId, status]);

  const call = useCallback(
    <T = undefined>(event: keyof ChatClientEvents, payload: unknown) =>
      new Promise<ChatAck<T>>((resolve) => {
        const socket = getSocket();
        let retried = false;
        const emit = () =>
          (socket.emit as (e: string, p: unknown, ack: (r: ChatAck<T>) => void) => void)(
            event,
            payload,
            done
          );
        const done = (res: ChatAck<T>) => {
          // Signed in, but the socket is still anonymous (e.g. connected before login):
          // reconnect with the current cookie and try once more.
          if (!res.ok && res.error?.code === 'UNAUTHENTICATED' && sessionUserId && !retried) {
            retried = true;
            void reconnect().then(() => setTimeout(emit, 300));
            return;
          }
          if (res.ok) setError(null);
          else {
            setError(res.error?.message ?? 'Something went wrong');
            if (res.error?.retryAfterMs) setCooldownUntil(Date.now() + res.error.retryAfterMs);
          }
          resolve(res);
        };
        emit();
      }),
    [sessionUserId]
  );

  const trusted =
    !!me?.canModerate || me?.role === 'vip' || me?.role === 'owner' || me?.role === 'admin';

  return {
    status,
    messages,
    held,
    settings,
    me,
    channelId,
    channelUsername,
    error,
    notice,
    cooldownUntil,
    clearError: () => setError(null),
    clearNotice: () => setNotice(null),
    send: async (body: string) => {
      const res = await call<{ held?: boolean; delayedMs?: number }>('chat:send', {
        streamId,
        body
      });
      if (!res.ok) return false;
      if (res.data?.held) {
        setNotice('Your message is being reviewed by the moderators before it appears.');
      }
      if (settings?.slowModeSeconds && !trusted) {
        setCooldownUntil(Date.now() + settings.slowModeSeconds * 1000);
      }
      return true;
    },
    deleteMessage: async (messageId: string) => (await call('mod:delete', { messageId })).ok,
    timeout: async (
      userId: string,
      seconds: number,
      reason?: { category?: ModReasonCategory; reason?: string }
    ) => (await call('mod:timeout', { streamId, userId, seconds, ...reason })).ok,
    ban: async (userId: string, reason?: { category?: ModReasonCategory; reason?: string }) =>
      (await call('mod:ban', { streamId, userId, ...reason })).ok,
    warn: async (userId: string, reason: { category: ModReasonCategory; reason?: string }) =>
      (await call('mod:warn', { streamId, userId, ...reason })).ok,
    review: async (messageId: string, approve: boolean) => {
      const ok = (await call('mod:review', { messageId, approve })).ok;
      if (ok) setHeld((list) => list.filter((m) => m.id !== messageId));
      return ok;
    },
    acknowledgeWarning: async () => {
      const ok = (await call('chat:ack-warning', { streamId })).ok;
      if (ok) setMe((cur) => (cur ? { ...cur, warning: null } : cur));
      return ok;
    },
    /** After an unban request is sent from the chat panel. */
    markUnbanRequested: () =>
      setMe((cur) =>
        cur
          ? {
              ...cur,
              unbanRequest: {
                status: 'PENDING',
                createdAt: new Date().toISOString(),
                resolution: null
              }
            }
          : cur
      )
  };
}
