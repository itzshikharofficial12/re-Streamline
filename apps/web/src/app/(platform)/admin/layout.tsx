import type { ReactNode } from 'react';
import { AdminShell } from '@/components/shell/AdminShell';

export const metadata = { title: 'Admin console · StreamLine' };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
