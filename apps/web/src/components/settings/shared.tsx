'use client';

import type { ReactNode } from 'react';
import { ApiError } from '@/lib/api';

export const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

/** A settings card: title, optional description and actions in the header. */
export function Card({
  title,
  desc,
  actions,
  danger,
  children
}: {
  title: string;
  desc?: ReactNode;
  actions?: ReactNode;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`sl-panel sl-set-card${danger ? ' danger' : ''}`}>
      <div className="sl-set-card-head">
        <div>
          <h2>{title}</h2>
          {desc && <p>{desc}</p>}
        </div>
        {actions && <div className="sl-set-card-actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Label + description on the left, a control on the right. */
export function Row({
  title,
  desc,
  children
}: {
  title: string;
  desc?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sl-mset-row">
      <div>
        <b>{title}</b>
        {desc && <p>{desc}</p>}
      </div>
      <div className="sl-mset-ctl">{children}</div>
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <input
      type="checkbox"
      className="sl-switch"
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

export function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 90) return 'Active now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}
