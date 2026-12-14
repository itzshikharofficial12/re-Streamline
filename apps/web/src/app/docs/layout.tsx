import type { ReactNode } from 'react';
import '@/styles/app.css';
import { PlatformRoot } from '@/components/shell/PlatformRoot';
import { DocsShell } from '@/components/docs/DocsShell';

export const metadata = {
  title: 'StreamLine Docs',
  description: 'Guides, community guidelines and legal documents for StreamLine.'
};

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <PlatformRoot>
      <DocsShell>{children}</DocsShell>
    </PlatformRoot>
  );
}
