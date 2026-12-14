'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { NotificationDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { NOTIFICATIONS_READ_EVENT, notificationHref, notificationText } from '@/lib/notifications';
import { Avatar, EmptyState } from '@/components/app/ui';
import { Icon } from '@/components/app/Icon';
import { Skeleton } from '@/components/app/primitives';

function ago(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export default function NotificationsPage() {
  const { user } = useRequireSession();
  const [items, setItems] = useState<NotificationDTO[] | null>(null);

  const load = useCallback(() => {
    api.notifications
      .list()
      .then((r) => setItems(r.notifications))
      .catch(() => setItems([]));
  }, []);

  useEffect(() => {
    if (!user) return;
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [user, load]);

  const readAll = async () => {
    await api.notifications.readAll().catch(() => undefined);
    window.dispatchEvent(new Event(NOTIFICATIONS_READ_EVENT));
    load();
  };

  if (!user || items === null)
    return (
      <div className="sl-card" role="status" aria-label="Loading notifications">
        <div className="sl-card-body" style={{ display: 'grid', gap: 14 }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={42} radius={10} />
          ))}
        </div>
      </div>
    );
  const unread = items.filter((n) => !n.read).length;

  return (
    <div className="sl-card" style={{ maxWidth: 780 }}>
      <div className="sl-card-head">
        <span>
          Notifications{' '}
          {unread > 0 && <span className="sl-badge sl-badge-primary">{unread} new</span>}
        </span>
        <button
          type="button"
          className="sl-btn sl-btn-sm"
          onClick={readAll}
          disabled={unread === 0}
        >
          Mark all as read
        </button>
      </div>
      <div className="sl-card-body">
        {items.length === 0 ? (
          <EmptyState title="You're all caught up">
            Follow creators to hear when they go live.
          </EmptyState>
        ) : (
          items.map((n) => (
            <Link
              key={n.id}
              href={notificationHref(n)}
              className="sl-notification"
              onClick={() => !n.read && void api.notifications.read(n.id)}
            >
              {n.actor ? (
                <Avatar name={n.actor.username} />
              ) : (
                <span
                  className="sl-avatar"
                  style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
                >
                  <Icon name="film" size={18} />
                </span>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: n.read ? 450 : 600 }}>{notificationText(n)}</div>
                {n.body && (
                  <div
                    className="sl-muted"
                    style={{ fontSize: 13, marginTop: 3, lineHeight: 1.45 }}
                  >
                    {n.body}
                  </div>
                )}
                <div className="sl-subtle" style={{ fontSize: 12, marginTop: 3 }}>
                  {ago(n.createdAt)}
                </div>
              </div>
              {!n.read && <span className="sl-unread-dot" aria-label="Unread" />}
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
