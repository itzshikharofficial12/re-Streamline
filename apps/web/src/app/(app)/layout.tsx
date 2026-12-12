import type { ReactNode } from 'react';
import '../../styles/app.css';
import { AppShell } from '../../components/app/AppShell';

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
