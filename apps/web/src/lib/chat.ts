'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  ChatAck,
  ChatClientEvents,
  ChatJoinResult,
  ChatMessageDTO,
  ChatPermissions,
  ChatServerEvents,
  ChatSettings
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
  const [settings, setSettings] = useState<ChatSettings | null>(null);
  const [me, setMe] = useState<ChatPermissions | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
        setMessages(res.data.history);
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
      setMessages((list) => [...list, m].slice(-MAX_MESSAGES));
    };
    const onDeleted = ({ messageId }: { messageId: string }) =>
      setMessages((list) => list.filter((m) => m.id !== messageId));
    const onCleared = ({ userId }: { userId: string }) =>
      setMessages((list) => list.filter((m) => m.user.id !== userId));
    const onSettings = (p: { channelId: string; settings: ChatSettings }) => {
      if (p.channelId === channelRef.current) setSettings(p.settings);
    };
    const onRestriction = (p: {
      channelId: string;
      restriction: { until: string | null } | null;
    }) => {
      if (p.channelId === channelRef.current) {
        setMe((cur) => (cur ? { ...cur, restriction: p.restriction } : cur));
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('chat:message', onMessage);
    socket.on('chat:deleted', onDeleted);
    socket.on('chat:user-cleared', onCleared);
    socket.on('chat:settings', onSettings);
    socket.on('chat:restriction', onRestriction);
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
    };
  }, [streamId]);

  // Keep the socket's identity in sync with the app session.
  useEffect(() => ensureSocketIdentity(sessionUserId), [sessionUserId, status]);

  const call = useCallback(
    <E extends 'chat:send' | 'mod:delete' | 'mod:timeout' | 'mod:ban'>(
      event: E,
      payload: Parameters<ChatClientEvents[E]>[0]
    ) =>
      new Promise<boolean>((resolve) => {
        const socket = getSocket();
        let retried = false;
        const emit = () =>
          // The payload/ack types are checked by the generic signature above.
          (socket.emit as (e: string, p: unknown, ack: (r: ChatAck) => void) => void)(
            event,
            payload,
            done
          );
        const done = (res: ChatAck) => {
          // Signed in, but the socket is still anonymous (e.g. connected before login):
          // reconnect with the current cookie and try once more.
          if (!res.ok && res.error?.code === 'UNAUTHENTICATED' && sessionUserId && !retried) {
            retried = true;
            void reconnect().then(() => setTimeout(emit, 300));
            return;
          }
          if (res.ok) {
            setError(null);
            resolve(true);
            return;
          }
          setError(res.error?.message ?? 'Something went wrong');
          if (res.error?.retryAfterMs) setCooldownUntil(Date.now() + res.error.retryAfterMs);
          resolve(false);
        };
        emit();
      }),
    [sessionUserId]
  );

  return {
    status,
    messages,
    settings,
    me,
    channelId,
    error,
    cooldownUntil,
    clearError: () => setError(null),
    send: async (body: string) => {
      const ok = await call('chat:send', { streamId, body });
      if (ok && settings?.slowModeSeconds && !me?.canModerate) {
        setCooldownUntil(Date.now() + settings.slowModeSeconds * 1000);
      }
      return ok;
    },
    deleteMessage: (messageId: string) => call('mod:delete', { messageId }),
    timeout: (userId: string, seconds: number) =>
      call('mod:timeout', { streamId, userId, seconds }),
    ban: (userId: string) => call('mod:ban', { streamId, userId })
  };
}
