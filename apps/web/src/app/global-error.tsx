'use client';

/** Last-resort boundary (errors in the root layout). Must render its own <html>. */
export default function GlobalError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: 'system-ui, sans-serif',
          display: 'grid',
          placeItems: 'center',
          minHeight: '100vh',
          margin: 0,
          background: '#f4f2fb',
          color: '#16131f'
        }}
      >
        <div style={{ textAlign: 'center', padding: 24 }}>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>StreamLine ran into a problem</h1>
          <p style={{ color: '#5d5873', marginBottom: 20 }}>
            Please try again. If it keeps happening, reload the page.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              background: '#5B46F5',
              color: '#fff',
              border: 0,
              borderRadius: 10,
              padding: '10px 18px',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Try again
          </button>
          {error.digest && (
            <p style={{ marginTop: 14, fontSize: 12, color: '#8a85a0' }}>
              Reference: {error.digest}
            </p>
          )}
        </div>
      </body>
    </html>
  );
}
