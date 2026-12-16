'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useRouter } from 'next/navigation';
import { Toaster, toast } from 'sonner';
import { useTheme } from 'next-themes';
import { SessionProvider, useSession } from '@/lib/session';
import { notificationHref, notificationText, useNotifications } from '@/lib/notifications';
import { ConfirmProvider, PortalContainer } from '@/components/app/primitives';

const UnreadContext = createContext(0);
/** Unread notification count for the signed-in user (0 when signed out). */
export const useUnreadCount = () => useContext(UnreadContext);

function Root({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { user, loading } = useSession();
  const { resolvedTheme } = useTheme();
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const notifications = useNotifications(loading ? undefined : (user?.id ?? null));

  // Account preferences that the player and pages read locally (default quality, autoplay).
  useEffect(() => {
    if (!user) return;
    api.account
      .preferences()
      .then((p) => {
        localStorage.setItem('sl-quality', p.playback.quality);
        localStorage.setItem('sl-autoplay-next', p.playback.autoplayNext ? '1' : '0');
      })
      .catch(() => undefined);
  }, [user?.id]); // eslint-disable-line

  // Real-time notifications ("X is live", new follower, recording ready) as toasts.
  const { toast: incoming, dismissToast } = notifications;
  useEffect(() => {
    if (!incoming) return;
    toast(notificationText(incoming), {
      description: incoming.body ?? undefined,
      action: { label: 'Open', onClick: () => router.push(notificationHref(incoming)) }
    });
    dismissToast();
  }, [incoming, dismissToast, router]);

  return (
    <UnreadContext.Provider value={notifications.unread}>
      <PortalContainer.Provider value={root}>
        <div className="sl-app" ref={setRoot}>
          <ConfirmProvider>{children}</ConfirmProvider>
          <Toaster
            theme={resolvedTheme === 'light' ? 'light' : 'dark'}
            position="bottom-right"
            closeButton
            toastOptions={{ className: 'sl-sonner' }}
          />
        </div>
      </PortalContainer.Provider>
    </UnreadContext.Provider>
  );
}

/**
 * Shared root for the three areas (viewer app, Creator Studio, Admin console): session,
 * the `.sl-app` design-system scope, overlay portal target, toasts and notifications.
 */
export function PlatformRoot({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <Root>{children}</Root>
    </SessionProvider>
  );
}
