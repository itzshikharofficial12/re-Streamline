'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Printer } from 'lucide-react';
import { isStaff } from '@streamline/types';
import { useSession } from '@/lib/session';
import { DOCS, type DocEntry } from './registry';
import { useLegal } from './legal';

/** Highlights the section currently in view in the "On this page" list. */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0] ?? '');
  useEffect(() => {
    const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-80px 0px -65% 0px' }
    );
    els.forEach((e) => obs.observe(e));
    return () => obs.disconnect();
  }, [ids]);
  return active;
}

export function DocPage({ doc }: { doc: DocEntry }) {
  const legal = useLegal();
  const { user } = useSession();
  const sections = doc.sections(legal);
  const ids = sections.map((s) => s.id);
  const active = useActiveSection(ids);
  const i = DOCS.findIndex((d) => d.slug === doc.slug);
  const prev = DOCS[i - 1];
  const next = DOCS[i + 1];

  useEffect(() => {
    document.title = `${doc.title} · StreamLine Docs`;
  }, [doc.title]);

  return (
    <div className="sl-docs-page">
      <article className="sl-docs-article">
        <div className="sl-docs-crumbs">
          <Link href="/docs">Docs</Link>
          <span>/</span>
          <span>{doc.group}</span>
        </div>
        {doc.legal && isStaff(user?.role) && (
          <div className="sl-docs-note">
            <b>Staff note:</b> starting text written for StreamLine&apos;s features. Set the
            operator details in Admin → Settings and have a lawyer review it before launch.
            {!legal.contactEmail && ' Contact emails are not set yet.'}
          </div>
        )}
        <header className="sl-docs-head">
          <h1>{doc.title}</h1>
          <div className="sl-docs-meta">
            <span>Last updated {doc.updated}</span>
            {doc.legal && (
              <button type="button" className="sl-docs-print" onClick={() => window.print()}>
                <Printer size={14} /> Print
              </button>
            )}
          </div>
        </header>
        <div className="sl-docs-intro">{doc.intro(legal)}</div>
        {sections.map((s) => (
          <section key={s.id} id={s.id}>
            <h2>
              <a href={`#${s.id}`} className="sl-docs-anchor" aria-hidden="true">
                #
              </a>
              {s.title}
            </h2>
            {s.body}
          </section>
        ))}
        <nav className="sl-docs-pager" aria-label="More docs">
          {prev ? (
            <Link href={`/docs/${prev.slug}`} className="prev">
              <small>
                <ArrowLeft size={13} /> Previous
              </small>
              <b>{prev.title}</b>
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link href={`/docs/${next.slug}`} className="next">
              <small>
                Next <ArrowRight size={13} />
              </small>
              <b>{next.title}</b>
            </Link>
          )}
        </nav>
        <footer className="sl-docs-foot">
          Questions? See <Link href="/docs/legal">Legal & contact</Link> ·{' '}
          <Link href="/discover">Back to StreamLine</Link>
        </footer>
      </article>
      <aside className="sl-docs-toc" aria-label="On this page">
        <span>On this page</span>
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`} className={active === s.id ? 'on' : ''}>
            {s.title}
          </a>
        ))}
      </aside>
    </div>
  );
}
