'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isStaff, type PlatformStatus } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

export const LEGAL_UPDATED = '14 December 2026';

export const LEGAL_LINKS: [string, string][] = [
  ['/terms', 'Terms of Service'],
  ['/guidelines', 'Community Guidelines'],
  ['/privacy', 'Privacy Policy'],
  ['/legal', 'Legal & contact']
];

const FALLBACK: PlatformStatus['legal'] = {
  operatorName: 'the StreamLine operator',
  contactEmail: null,
  legalEmail: null,
  grievanceOfficer: null,
  grievanceEmail: null,
  minimumAge: 13
};

/** Operator details from Admin → Settings (with safe fallbacks). */
export function useLegal() {
  const { data } = useQuery({
    queryKey: ['platform', 'status'],
    queryFn: api.platform.status,
    staleTime: 60_000
  });
  return data?.legal ?? FALLBACK;
}

export function Mail({
  to,
  fallback = 'the address on our Legal & contact page'
}: {
  to: string | null;
  fallback?: string;
}) {
  if (!to) return <Link href="/legal">{fallback}</Link>;
  return <a href={`mailto:${to}`}>{to}</a>;
}

/** Shared layout for the legal pages: title, contents list, sections. */
export function LegalDoc({
  title,
  intro,
  sections
}: {
  title: string;
  intro: ReactNode;
  sections: LegalSection[];
}) {
  const { user } = useSession();
  const legal = useLegal();
  return (
    <div className="sl-legal">
      <nav className="sl-legal-side" aria-label="Legal pages">
        {LEGAL_LINKS.map(([href, label]) => (
          <Link key={href} href={href}>
            {label}
          </Link>
        ))}
        <hr />
        <span className="sl-legal-side-h">On this page</span>
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`}>
            {s.title}
          </a>
        ))}
      </nav>
      <article className="sl-legal-body">
        {isStaff(user?.role) && (
          <div className="sl-mod-banner">
            Staff note: this is starting text written for StreamLine&apos;s features. Fill in the
            operator details in Admin → Settings and have a lawyer review it before launch.
            {!legal.contactEmail && ' Contact emails are not set yet.'}
          </div>
        )}
        <h1>{title}</h1>
        <p className="sl-legal-updated">Last updated {LEGAL_UPDATED}</p>
        <div className="sl-legal-intro">{intro}</div>
        {sections.map((s) => (
          <section key={s.id} id={s.id}>
            <h2>{s.title}</h2>
            {s.body}
          </section>
        ))}
      </article>
    </div>
  );
}
