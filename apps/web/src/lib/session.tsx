'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { SafeUser } from '@streamline/types';
import { api } from './api';

interface Session {
  user: SafeUser | null;
  loading: boolean;
  logout: () => Promise<void>;
  /** Replace the cached user after a profile/account change. */
  setUser: (u: SafeUser | null) => void;
}

const SessionContext = createContext<Session>({
  user: null,
  loading: true,
  logout: async () => undefined,
  setUser: () => undefined
});

/** Loads the signed-in user once for the whole app shell. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<SafeUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    api.auth
      .getMe()
      .then((u) => mounted && setUser(u))
      .catch(() => mounted && setUser(null))
      .finally(() => mounted && setLoading(false));
    return () => {
      mounted = false;
    };
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // ignore network errors; the session cookies are cleared server-side when reachable
    }
    setUser(null);
    router.replace('/login');
  }, [router]);

  return (
    <SessionContext.Provider value={{ user, loading, logout, setUser }}>
      {children}
    </SessionContext.Provider>
  );
}

export const useSession = () => useContext(SessionContext);

/** For pages that need an account: redirects to /login once we know there is no session. */
export function useRequireSession() {
  const session = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!session.loading && !session.user) router.replace('/login');
  }, [session.loading, session.user, router]);
  return session;
}
