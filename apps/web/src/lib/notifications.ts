'use client';

import { useEffect, useState } from 'react';
import type { NotificationPushEvent } from '@streamline/types';
import { api } from './api';
import { ensureSocketIdentity, getSocket } from './chat';

type Pushed = NotificationPushEvent['notification'];

/** Dispatched by the Notifications page after marking everything read. */
export const NOTIFICATIONS_READ_EVENT = 'sl:notifications-read';

/** Unread count + live toasts for the signed-in user (null user = disabled). */
export function useNotifications(userId: string | null | undefined) {
  const [unread, setUnread] = useState(0);
  const [toast, setToast] = useState<Pushed | null>(null);

  useEffect(() => {
    if (!userId) {
      setUnread(0);
      return;
    }
    let active = true;
    api.notifications
      .unreadCount()
      .then((n) => active && setUnread(n))
      .catch(() => undefined);

    const socket = getSocket();
    const onConnect = () => ensureSocketIdentity(userId);
    const onNew = (n: Pushed) => {
      setUnread((c) => c + 1);
      setToast(n);
    };
    const onRead = () => setUnread(0);
    socket.on('connect', onConnect);
    socket.on('notification:new', onNew);
    window.addEventListener(NOTIFICATIONS_READ_EVENT, onRead);
    if (socket.connected) ensureSocketIdentity(userId);
    return () => {
      active = false;
      socket.off('connect', onConnect);
      socket.off('notification:new', onNew);
      window.removeEventListener(NOTIFICATIONS_READ_EVENT, onRead);
    };
  }, [userId]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  return { unread, toast, dismissToast: () => setToast(null) };
}

export function notificationText(n: {
  type: Pushed['type'];
  actor: { username: string } | null;
  title: string | null;
}): string {
  if (n.type === 'LIVE')
    return `${n.actor?.username ?? 'Someone you follow'} is live: ${n.title ?? ''}`;
  if (n.type === 'NEW_FOLLOWER') return `${n.actor?.username ?? 'Someone'} started following you`;
  return `Your recording “${n.title ?? 'broadcast'}” is ready`;
}

export function notificationHref(n: {
  type: Pushed['type'];
  actor: { username: string } | null;
  streamId: string | null;
  recordingId: string | null;
}): string {
  if (n.type === 'LIVE' && n.streamId) return `/watch/${n.streamId}`;
  if (n.type === 'NEW_FOLLOWER' && n.actor) return `/channel/${n.actor.username}`;
  if (n.type === 'RECORDING_READY' && n.recordingId) return `/vod/${n.recordingId}`;
  return '/notifications';
}
