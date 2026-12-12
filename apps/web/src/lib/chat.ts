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

/** One Socket.IO connection per tab, shared by every chat panel. */
function getSocket(): ChatSocket {
  if (!shared) {
    shared = io(REALTIME_URL, {
      withCredentials: true,
      transports: ['websocket'],
      // Before every (re)connect, make sure the short-lived access cookie is fresh: getMe()
      // triggers the API's refresh flow when the access token has expired.
      auth: (cb) => {
        api.auth
          .getMe()
          .catch(() => undefined)
          .finally(() => cb({}));
      }
    });
  }
  return shared;
}

export type ChatStatus = 'connecting' | 'connected' | 'disconnected';

export function useChat(streamId: string) {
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

  const call = useCallback(
    <E extends 'chat:send' | 'mod:delete' | 'mod:timeout' | 'mod:ban'>(
      event: E,
      payload: Parameters<ChatClientEvents[E]>[0]
    ) =>
      new Promise<boolean>((resolve) => {
        const socket = getSocket();
        const done = (res: ChatAck) => {
          if (res.ok) {
            setError(null);
            resolve(true);
            return;
          }
          setError(res.error?.message ?? 'Something went wrong');
          if (res.error?.retryAfterMs) setCooldownUntil(Date.now() + res.error.retryAfterMs);
          resolve(false);
        };
        // The payload/ack types are checked by the generic signature above.
        (socket.emit as (e: string, p: unknown, ack: (r: ChatAck) => void) => void)(
          event,
          payload,
          done
        );
      }),
    []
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
