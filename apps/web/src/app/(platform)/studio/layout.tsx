import type { ReactNode } from 'react';
import { StudioShell } from '@/components/shell/StudioShell';

export const metadata = { title: 'Creator Studio · StreamLine' };

export default function StudioLayout({ children }: { children: ReactNode }) {
  return <StudioShell>{children}</StudioShell>;
}
