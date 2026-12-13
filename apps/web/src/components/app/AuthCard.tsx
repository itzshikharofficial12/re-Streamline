import type { ReactNode } from 'react';

/** Centered card used by the forgot/reset/verify pages. */
export function AuthCard({
  title,
  subtitle,
  children
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="sl-card" style={{ maxWidth: 440, margin: '48px auto' }}>
      <div className="sl-card-body" style={{ padding: 28 }}>
        <h2 style={{ fontSize: 22, fontWeight: 650, letterSpacing: '-0.02em' }}>{title}</h2>
        {subtitle && (
          <p className="sl-muted" style={{ margin: '6px 0 20px', lineHeight: 1.55 }}>
            {subtitle}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
