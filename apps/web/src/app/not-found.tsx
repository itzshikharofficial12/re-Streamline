import Link from 'next/link';

export default function NotFound() {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#050505',
        color: '#f5f7fa'
      }}
    >
      <div
        style={{
          maxWidth: '440px',
          textAlign: 'center',
          padding: '2.5rem',
          background: '#0d1117',
          border: '1px solid #20252c',
          borderRadius: '12px'
        }}
      >
        <h1
          style={{
            fontSize: '2rem',
            fontWeight: 700,
            color: '#f5f7fa',
            marginBottom: '0.75rem'
          }}
        >
          404
        </h1>
        <h2
          style={{
            fontSize: '1.125rem',
            fontWeight: 600,
            color: '#f5f7fa',
            marginBottom: '0.5rem'
          }}
        >
          Page Not Found
        </h2>
        <p style={{ color: '#929ba8', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
          The page or broadcast you requested could not be located on the platform.
        </p>
        <Link
          href="/"
          className="btn-primary-cyan"
          style={{
            display: 'inline-block',
            padding: '0.625rem 1.25rem',
            borderRadius: '6px',
            textDecoration: 'none'
          }}
        >
          Return Home
        </Link>
      </div>
    </div>
  );
}
