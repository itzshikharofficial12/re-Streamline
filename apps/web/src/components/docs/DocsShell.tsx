'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Menu, Search, X } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { ThemeToggle } from '@/components/shell/parts';
import { DOCS, DOC_GROUPS } from './registry';
import { LEGAL_FALLBACK } from './legal';

interface Hit {
  href: string;
  title: string;
  doc: string;
}

/** Index of every doc and section heading for the search box. */
function useIndex(): Hit[] {
  return useMemo(
    () =>
      DOCS.flatMap((d) => [
        { href: `/docs/${d.slug}`, title: d.title, doc: d.group },
        ...d.sections(LEGAL_FALLBACK).map((s) => ({
          href: `/docs/${d.slug}#${s.id}`,
          title: s.title.replace(/^\d+[a-z]?\.\s*/, ''),
          doc: d.title
        }))
      ]),
    []
  );
}

function DocsSearch() {
  const router = useRouter();
  const index = useIndex();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const hits = q.trim()
    ? index
        .filter((h) => `${h.title} ${h.doc}`.toLowerCase().includes(q.trim().toLowerCase()))
        .slice(0, 8)
    : [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.key === 'k' && (e.metaKey || e.ctrlKey)) ||
        (e.key === '/' && document.activeElement === document.body)
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (h: Hit) => {
    setOpen(false);
    setQ('');
    router.push(h.href);
  };

  return (
    <div className="sl-docs-search">
      <Search size={16} />
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, hits.length - 1));
          if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
          if (e.key === 'Enter' && hits[active]) go(hits[active]);
          if (e.key === 'Escape') input.current?.blur();
        }}
        placeholder="Search docs"
        aria-label="Search docs"
      />
      <kbd>⌘K</kbd>
      {open && q.trim() && (
        <ul className="sl-docs-hits" role="listbox">
          {hits.length === 0 ? (
            <li className="none">No results for “{q.trim()}”</li>
          ) : (
            hits.map((h, i) => (
              <li key={h.href}>
                <button
                  type="button"
                  className={i === active ? 'on' : ''}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => go(h)}
                >
                  <b>{h.title}</b>
                  <small>{h.doc}</small>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

/** Standalone documentation site: no app sidebar, its own navigation. */
export function DocsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [pathname]);
  return (
    <div className="sl-docs">
      <header className="sl-docs-top">
        <div className="sl-docs-top-left">
          <button
            type="button"
            className="sl-icon-btn sl-docs-menu"
            aria-label="Toggle navigation"
            aria-expanded={navOpen}
            onClick={() => setNavOpen((o) => !o)}
          >
            {navOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <Link href="/discover" className="sl-docs-back">
            <ArrowLeft size={16} />
            <span>Back to StreamLine</span>
          </Link>
          <span className="sl-docs-sep" aria-hidden="true" />
          <Link href="/docs" className="sl-docs-brand" aria-label="StreamLine Docs home">
            <Logo variant="full" size={22} />
            <span className="sl-docs-brand-tag">Docs</span>
          </Link>
        </div>
        <DocsSearch />
        <div className="sl-docs-top-right">
          <ThemeToggle />
        </div>
      </header>
      <div className="sl-docs-body">
        <nav className={`sl-docs-nav ${navOpen ? 'open' : ''}`} aria-label="Documentation">
          <Link href="/docs" className={pathname === '/docs' ? 'on' : ''}>
            Overview
          </Link>
          {DOC_GROUPS.map((g) => (
            <div key={g} className="sl-docs-nav-group">
              <span>{g}</span>
              {DOCS.filter((d) => d.group === g).map((d) => (
                <Link
                  key={d.slug}
                  href={`/docs/${d.slug}`}
                  className={pathname === `/docs/${d.slug}` ? 'on' : ''}
                >
                  {d.title}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <main className="sl-docs-main" id="main">
          {children}
        </main>
      </div>
    </div>
  );
}
