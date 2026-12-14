import type { ReactNode } from 'react';
import type { Legal } from './legal';
import type { DocSection } from './types';
import { gettingStartedIntro, gettingStartedSections } from './content/getting-started';
import { goingLiveIntro, goingLiveSections } from './content/going-live';
import { moderatingChatIntro, moderatingChatSections } from './content/moderating-chat';
import { reportsIntro, reportsSections } from './content/reports-and-appeals';
import { guidelinesIntro, guidelinesSections } from './content/guidelines';
import { termsIntro, termsSections } from './content/terms';
import { privacyIntro, privacySections } from './content/privacy';
import { legalContactIntro, legalContactSections } from './content/legal';

export interface DocEntry {
  slug: string;
  title: string;
  /** One line for cards, search results and the page description. */
  summary: string;
  group: 'Get started' | 'Safety' | 'Legal';
  updated: string;
  /** Legal documents get a print button and the staff review note. */
  legal?: boolean;
  intro: (l: Legal) => ReactNode;
  sections: (l: Legal) => DocSection[];
}

export const DOCS: DocEntry[] = [
  {
    slug: 'getting-started',
    title: 'Getting started',
    summary: 'Create an account, find streams, follow channels and chat.',
    group: 'Get started',
    updated: '15 December 2026',
    intro: gettingStartedIntro,
    sections: gettingStartedSections
  },
  {
    slug: 'going-live',
    title: 'Going live',
    summary: 'Stream from your browser or OBS, stream health, replays and analytics.',
    group: 'Get started',
    updated: '15 December 2026',
    intro: goingLiveIntro,
    sections: goingLiveSections
  },
  {
    slug: 'moderating-chat',
    title: 'Moderating your chat',
    summary: 'AutoMod, blocked terms, Shield Mode, moderators, VIPs and unban requests.',
    group: 'Safety',
    updated: '15 December 2026',
    intro: moderatingChatIntro,
    sections: moderatingChatSections
  },
  {
    slug: 'reports-and-appeals',
    title: 'Reports & appeals',
    summary: 'How reporting works, what we do, and how to contest a decision.',
    group: 'Safety',
    updated: '15 December 2026',
    intro: reportsIntro,
    sections: reportsSections
  },
  {
    slug: 'guidelines',
    title: 'Community Guidelines',
    summary: 'What is and isn’t allowed on StreamLine, and what happens if rules are broken.',
    group: 'Safety',
    updated: '14 December 2026',
    legal: true,
    intro: guidelinesIntro,
    sections: guidelinesSections
  },
  {
    slug: 'terms',
    title: 'Terms of Service',
    summary: 'The agreement between you and StreamLine.',
    group: 'Legal',
    updated: '14 December 2026',
    legal: true,
    intro: termsIntro,
    sections: termsSections
  },
  {
    slug: 'privacy',
    title: 'Privacy Policy',
    summary: 'What data we collect, why, how long we keep it and your rights.',
    group: 'Legal',
    updated: '14 December 2026',
    legal: true,
    intro: privacyIntro,
    sections: privacySections
  },
  {
    slug: 'legal',
    title: 'Legal & contact',
    summary: 'Points of contact, reporting illegal content, copyright and authority requests.',
    group: 'Legal',
    updated: '14 December 2026',
    legal: true,
    intro: legalContactIntro,
    sections: legalContactSections
  }
];

export const DOC_GROUPS: DocEntry['group'][] = ['Get started', 'Safety', 'Legal'];

export const docBySlug = (slug: string) => DOCS.find((d) => d.slug === slug);
