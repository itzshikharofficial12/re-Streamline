'use client';

import { useState, type ReactNode } from 'react';
import { ThemeProvider } from 'next-themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Tooltip from '@radix-ui/react-tooltip';

/**
 * App-wide client providers:
 * - next-themes: light/dark on <html data-theme>, persisted (key `sl-theme`), no flash on load.
 * - TanStack Query: shared cache for API data (pages migrate onto it step by step).
 * - Radix tooltip provider (one shared delay).
 */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: 1 }
        }
      })
  );
  return (
    <ThemeProvider
      attribute="data-theme"
      storageKey="sl-theme"
      defaultTheme="dark"
      themes={['light', 'dark']}
      enableSystem={false}
      disableTransitionOnChange
    >
      <QueryClientProvider client={queryClient}>
        <Tooltip.Provider delayDuration={300}>{children}</Tooltip.Provider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
