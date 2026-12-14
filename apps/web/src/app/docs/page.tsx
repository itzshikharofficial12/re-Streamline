'use client';

import Link from 'next/link';
import { ArrowRight, BookOpen, Radio, Scale, ShieldCheck } from 'lucide-react';
import { DOCS, DOC_GROUPS } from '@/components/docs/registry';

const GROUP_ICON = {
  'Get started': <Radio size={18} />,
  Safety: <ShieldCheck size={18} />,
  Legal: <Scale size={18} />
};
const GROUP_TEXT = {
  'Get started': 'Watch, chat and go live.',
  Safety: 'Rules, moderation tools, reporting and appeals.',
  Legal: 'Terms, privacy and how to reach us.'
};

export default function DocsHome() {
  return (
    <div className="sl-docs-home">
      <header className="sl-docs-hero">
        <span className="sl-docs-hero-ic">
          <BookOpen size={22} />
        </span>
        <h1>StreamLine Docs</h1>
        <p>
          Everything about using StreamLine: guides for viewers and creators, our Community
          Guidelines, and the legal documents that apply to you.
        </p>
        <div className="sl-docs-hero-actions">
          <Link href="/docs/getting-started" className="sl-btn sl-btn-primary">
            Get started <ArrowRight size={15} />
          </Link>
          <Link href="/docs/going-live" className="sl-btn">
            Go live
          </Link>
        </div>
      </header>
      {DOC_GROUPS.map((g) => (
        <section key={g} className="sl-docs-group">
          <div className="sl-docs-group-head">
            <span className="sl-docs-group-ic">{GROUP_ICON[g]}</span>
            <div>
              <h2>{g}</h2>
              <p>{GROUP_TEXT[g]}</p>
            </div>
          </div>
          <div className="sl-docs-cards">
            {DOCS.filter((d) => d.group === g).map((d) => (
              <Link key={d.slug} href={`/docs/${d.slug}`} className="sl-docs-card">
                <b>{d.title}</b>
                <span>{d.summary}</span>
                <small>
                  Read <ArrowRight size={12} />
                </small>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
