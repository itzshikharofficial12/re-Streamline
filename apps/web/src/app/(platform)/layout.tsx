import type { ReactNode } from 'react';
import '@/styles/app.css';
import { PlatformRoot } from '@/components/shell/PlatformRoot';

export default function PlatformLayout({ children }: { children: ReactNode }) {
  return <PlatformRoot>{children}</PlatformRoot>;
}
