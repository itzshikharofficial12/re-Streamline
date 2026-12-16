'use client';

import Link from 'next/link';
import { notFound, useParams } from 'next/navigation';
import { Bell, MonitorPlay, Radio, Shield, User, Lock } from 'lucide-react';
import { useRequireSession } from '@/lib/session';
import { PageSkeleton } from '@/components/app/primitives';
import { AccountSection } from '@/components/settings/AccountSection';
import { SecuritySection } from '@/components/settings/SecuritySection';
import { NotificationsSection } from '@/components/settings/NotificationsSection';
import { PlaybackSection } from '@/components/settings/PlaybackSection';
import { PrivacySection } from '@/components/settings/PrivacySection';
import { ChannelSection } from '@/components/settings/ChannelSection';

const SECTIONS = [
  { id: 'account', label: 'Account', hint: 'Profile, username, email', icon: <User size={18} /> },
  { id: 'security', label: 'Security', hint: 'Password, devices', icon: <Lock size={18} /> },
  {
    id: 'notifications',
    label: 'Notifications',
    hint: 'In-app, email, bells',
    icon: <Bell size={18} />
  },
  {
    id: 'playback',
    label: 'Playback',
    hint: 'Theme, quality, autoplay',
    icon: <MonitorPlay size={18} />
  },
  {
    id: 'privacy',
    label: 'Privacy & data',
    hint: 'History, blocks, export',
    icon: <Shield size={18} />
  },
  { id: 'channel', label: 'Channel', hint: 'Stream key, Studio', icon: <Radio size={18} /> }
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

export default function SettingsPage() {
  const params = useParams<{ section?: string[] }>();
  const { user } = useRequireSession();
  const id = (params.section?.[0] ?? 'account') as SectionId;
  const section = SECTIONS.find((s) => s.id === id);
  if (!section || (params.section?.length ?? 0) > 1) notFound();
  if (!user) return <PageSkeleton cards={0} />;

  return (
    <div className="sl-settings">
      <header className="sl-dash-head">
        <div>
          <h1>Settings</h1>
          <p>Manage your account, security, notifications and how StreamLine works for you.</p>
        </div>
      </header>
      <div className="sl-settings-grid">
        <nav className="sl-settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <Link
              key={s.id}
              href={s.id === 'account' ? '/settings' : `/settings/${s.id}`}
              className={s.id === id ? 'on' : ''}
              aria-current={s.id === id ? 'page' : undefined}
            >
              <span className="sl-settings-nav-ic">{s.icon}</span>
              <span>
                <b>{s.label}</b>
                <small>{s.hint}</small>
              </span>
            </Link>
          ))}
        </nav>
        <div className="sl-settings-body">
          {id === 'account' && <AccountSection />}
          {id === 'security' && <SecuritySection />}
          {id === 'notifications' && <NotificationsSection />}
          {id === 'playback' && <PlaybackSection />}
          {id === 'privacy' && <PrivacySection />}
          {id === 'channel' && <ChannelSection />}
        </div>
      </div>
    </div>
  );
}
