import type { ReactNode } from 'react';
import { ViewerShell } from '@/components/shell/ViewerShell';

export default function ViewerLayout({ children }: { children: ReactNode }) {
  return <ViewerShell>{children}</ViewerShell>;
}
