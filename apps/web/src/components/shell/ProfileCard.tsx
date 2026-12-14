'use client';

import {
  BookOpen,
  ChevronsUpDown,
  Clapperboard,
  ExternalLink,
  FileText,
  LogOut,
  Settings,
  Tv
} from 'lucide-react';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/app/ui';
import { Menu, MenuItem, MenuSeparator } from '@/components/app/primitives';

/**
 * Bottom-of-sidebar profile card. Opens the account menu: your channel, Studio, settings,
 * Help & docs (new tab) and sign out.
 */
export function ProfileCard() {
  const { user, logout } = useSession();
  if (!user) return null;
  return (
    <Menu
      align="start"
      width={248}
      trigger={
        <button type="button" className="sl-profile-card" aria-label="Account menu">
          <span className="sl-profile-main">
            <Avatar name={user.username} size={38} src={user.avatarUrl} />
            <span>
              <b>{user.displayName || user.username}</b>
              <small>@{user.username}</small>
            </span>
          </span>
          <ChevronsUpDown size={16} className="sl-profile-caret" />
        </button>
      }
    >
      <div className="sl-profile-menu-head">
        <b>{user.displayName || user.username}</b>
        <small>{user.email}</small>
      </div>
      <MenuSeparator />
      <MenuItem href={`/channel/${user.username}`} icon={<Tv size={15} />}>
        Your channel
      </MenuItem>
      <MenuItem href="/studio" icon={<Clapperboard size={15} />}>
        Creator Studio
      </MenuItem>
      <MenuItem href="/settings" icon={<Settings size={15} />}>
        Settings
      </MenuItem>
      <MenuSeparator />
      <MenuItem href="/docs" external icon={<BookOpen size={15} />}>
        <span className="sl-menu-ext">
          Help & docs <ExternalLink size={12} />
        </span>
      </MenuItem>
      <MenuItem href="/docs/terms" external icon={<FileText size={15} />}>
        <span className="sl-menu-ext">
          Terms & privacy <ExternalLink size={12} />
        </span>
      </MenuItem>
      <MenuSeparator />
      <MenuItem danger onSelect={() => void logout()} icon={<LogOut size={15} />}>
        Sign out
      </MenuItem>
    </Menu>
  );
}
