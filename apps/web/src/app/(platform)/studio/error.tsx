'use client';

import { useEffect } from 'react';
import Link from 'next/link';

/** Error boundary for app pages: keeps the shell (sidebar, top bar) and offers a retry. */
export default function AppError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="sl-card">
      <div className="sl-empty" style={{ padding: '56px 24px' }}>
        <b>Something went wrong</b>
        <span>This page hit an unexpected error. Try again, or head back to Discover.</span>
        <div className="sl-row" style={{ justifyContent: 'center', marginTop: 16 }}>
          <button type="button" className="sl-btn sl-btn-primary" onClick={reset}>
            Try again
          </button>
          <Link href="/discover" className="sl-btn">
            Go to Discover
          </Link>
        </div>
        {error.digest && (
          <small className="sl-subtle" style={{ marginTop: 12 }}>
            Reference: {error.digest}
          </small>
        )}
      </div>
    </div>
  );
}
