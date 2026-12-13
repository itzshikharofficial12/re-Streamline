import Link from 'next/link';
import '@/styles/app.css';
import { PlatformRoot } from '@/components/shell/PlatformRoot';
import { ViewerShell } from '@/components/shell/ViewerShell';

export const metadata = { title: 'Page not found · StreamLine' };

export default function NotFound() {
  return (
    <PlatformRoot>
      <ViewerShell>
        <div className="sl-card">
          <div className="sl-empty" style={{ padding: '64px 24px' }}>
            <div className="sl-big" style={{ fontSize: 48, color: 'var(--primary)' }}>
              404
            </div>
            <b>Page not found</b>
            <span>The page you&apos;re looking for doesn&apos;t exist or has moved.</span>
            <div className="sl-row" style={{ justifyContent: 'center', marginTop: 16 }}>
              <Link href="/discover" className="sl-btn sl-btn-primary">
                Discover streams
              </Link>
              <Link href="/" className="sl-btn">
                Home
              </Link>
            </div>
          </div>
        </div>
      </ViewerShell>
    </PlatformRoot>
  );
}
