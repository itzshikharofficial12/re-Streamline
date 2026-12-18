'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Camera, ExternalLink, Link2, Plus, Smile, Trash2 } from 'lucide-react';
import type { ProfileLink } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/app/ui';
import { toast } from '@/components/app/primitives';
import { VerifyBanner } from '@/components/app/VerifyBanner';
import { PresetPicker } from '@/components/app/PresetPicker';
import { AVATAR_PRESETS } from '@/lib/presets';
import { Card, errText } from './shared';

const COOLDOWN_DAYS = 30;

function ProfileCard() {
  const { user, setUser } = useSession();
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [links, setLinks] = useState<ProfileLink[]>([]);
  const [gallery, setGallery] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName ?? '');
    setBio(user.bio ?? '');
    setLinks(user.links ?? []);
  }, [user?.id]); // eslint-disable-line

  if (!user) return null;
  const dirty =
    displayName.trim() !== (user.displayName ?? '') ||
    bio.trim() !== (user.bio ?? '') ||
    JSON.stringify(links) !== JSON.stringify(user.links ?? []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('save');
    try {
      setUser(
        await api.account.updateProfile({
          displayName: displayName.trim() || null,
          bio: bio.trim() || null,
          links: links
            .filter((l) => l.label.trim() || l.url.trim())
            .map((l) => ({ label: l.label.trim(), url: l.url.trim() }))
        })
      );
      toast.success('Profile saved.');
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(null);
    }
  };

  const onAvatar = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) return void toast.error('Images must be 2 MB or smaller.');
    setBusy('avatar');
    try {
      setUser(await api.account.uploadAvatar(f));
      toast.success('Photo updated.');
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(null);
      if (file.current) file.current.value = '';
    }
  };

  return (
    <Card
      title="Profile"
      desc="How you appear on your channel, in chat and in search."
      actions={
        <Link href={`/channel/${user.username}`} className="sl-btn sl-btn-sm">
          <ExternalLink size={14} /> View channel
        </Link>
      }
    >
      <form onSubmit={save} className="sl-set-form">
        <div className="sl-set-avatar">
          <Avatar name={user.username} size={84} src={user.avatarUrl} />
          <div>
            <b>Profile photo</b>
            <p>
              Pick one of ours, or upload a PNG, JPEG or WebP up to 2 MB. Square images look best.
            </p>
            <div className="sl-row" style={{ gap: 8 }}>
              <input
                ref={file}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => void onAvatar(e.target.files?.[0])}
              />
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={() => file.current?.click()}
                disabled={busy === 'avatar'}
              >
                <Camera size={14} /> {busy === 'avatar' ? 'Uploading…' : 'Upload photo'}
              </button>
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={() => setGallery(true)}
                disabled={busy === 'avatar'}
              >
                <Smile size={14} /> Choose an avatar
              </button>
              {user.avatarUrl && (
                <button
                  type="button"
                  className="sl-btn sl-btn-sm sl-btn-quiet"
                  onClick={async () => {
                    try {
                      setUser(await api.account.removeAvatar());
                      toast.success('Photo removed.');
                    } catch (err) {
                      toast.error(errText(err));
                    }
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        <PresetPicker
          open={gallery}
          onOpenChange={setGallery}
          title="Choose an avatar"
          description="Pick a profile picture. You can switch or upload your own any time."
          presets={AVATAR_PRESETS}
          shape="avatar"
          onPick={(file) => onAvatar(file)}
        />

        <label className="sl-field">
          <span>Display name</span>
          <input
            className="sl-input"
            value={displayName}
            maxLength={50}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={user.username}
          />
          <small className="sl-field-note">
            Shown instead of your username in most places. {displayName.length}/50
          </small>
        </label>
        <label className="sl-field">
          <span>Bio</span>
          <textarea
            className="sl-input"
            rows={3}
            maxLength={300}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Tell viewers what your channel is about."
          />
          <small className="sl-field-note">{bio.length}/300</small>
        </label>

        <div className="sl-field">
          <span>Links</span>
          <small className="sl-field-note" style={{ marginTop: 0 }}>
            Up to 5 links on your channel page: your website, socials or a Discord server.
          </small>
          <div className="sl-set-links">
            {links.map((l, i) => (
              <div key={i} className="sl-set-link">
                <Link2 size={15} />
                <input
                  className="sl-input"
                  value={l.label}
                  maxLength={30}
                  placeholder="Label (e.g. YouTube)"
                  aria-label={`Link ${i + 1} label`}
                  onChange={(e) =>
                    setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                  }
                />
                <input
                  className="sl-input"
                  value={l.url}
                  maxLength={300}
                  placeholder="https://"
                  aria-label={`Link ${i + 1} URL`}
                  onChange={(e) =>
                    setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))
                  }
                />
                <button
                  type="button"
                  className="sl-icon-btn"
                  aria-label={`Remove link ${i + 1}`}
                  onClick={() => setLinks(links.filter((_, j) => j !== i))}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            {links.length < 5 && (
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-set-add"
                onClick={() => setLinks([...links, { label: '', url: '' }])}
              >
                <Plus size={14} /> Add link
              </button>
            )}
          </div>
        </div>

        <div className="sl-set-save">
          <span className="sl-muted">{dirty ? 'Unsaved changes' : ''}</span>
          <button
            type="submit"
            className="sl-btn sl-btn-primary"
            disabled={!dirty || busy === 'save'}
          >
            {busy === 'save' ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
    </Card>
  );
}

function UsernameCard() {
  const { user, setUser } = useSession();
  const [value, setValue] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const changedAt = user.usernameChangedAt ? new Date(user.usernameChangedAt) : null;
  const nextAllowed = changedAt ? new Date(changedAt.getTime() + COOLDOWN_DAYS * 86400_000) : null;
  const locked = !!nextAllowed && nextAllowed > new Date();
  const valid = /^[a-zA-Z0-9_]{3,30}$/.test(value);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setUser(await api.account.changeUsername(value));
      toast.success('Username changed.');
      setEditing(false);
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sl-set-item">
      <div className="sl-set-item-main">
        <b>Username</b>
        <p>
          <code>@{user.username}</code> · streamline.app/channel/{user.username}
        </p>
        {locked && (
          <small className="sl-field-note">
            You can change it again on {nextAllowed!.toLocaleDateString()}.
          </small>
        )}
      </div>
      {!editing ? (
        <button
          type="button"
          className="sl-btn sl-btn-sm"
          disabled={locked}
          onClick={() => (setValue(user.username), setEditing(true))}
        >
          Change
        </button>
      ) : null}
      {editing && (
        <form onSubmit={save} className="sl-set-inline">
          <div className="sl-set-prefix">
            <span>@</span>
            <input
              className="sl-input"
              value={value}
              maxLength={30}
              autoFocus
              onChange={(e) => setValue(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
              aria-label="New username"
            />
          </div>
          <p className="sl-set-warn">
            Your channel link changes, and if you stream with OBS the server path changes to{' '}
            <code>live/{value || '…'}</code>. You can change your username once every{' '}
            {COOLDOWN_DAYS} days.
          </p>
          <div className="sl-row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="sl-btn sl-btn-sm sl-btn-primary"
              disabled={!valid || value === user.username || busy}
            >
              {busy ? 'Saving…' : 'Save username'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function EmailCard() {
  const { user } = useSession();
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const m = await api.account.requestEmailChange(email.trim(), password);
      setSent(m);
      setEditing(false);
      setPassword('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not start the change.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sl-set-item">
      <div className="sl-set-item-main">
        <b>Email</b>
        <p>
          {user.email}{' '}
          {user.emailVerified ? (
            <span className="sl-state sl-state-ok">Verified</span>
          ) : (
            <span className="sl-state sl-state-warn">Not verified</span>
          )}
        </p>
        {sent && (
          <small className="sl-field-note">
            {sent} Open the link to finish; your email stays the same until then.
          </small>
        )}
      </div>
      {!editing && (
        <button
          type="button"
          className="sl-btn sl-btn-sm"
          onClick={() => (setEditing(true), setSent(null))}
        >
          Change
        </button>
      )}
      {editing && (
        <form onSubmit={save} className="sl-set-inline">
          <label className="sl-field">
            <span>New email</span>
            <input
              className="sl-input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
            />
          </label>
          <label className="sl-field">
            <span>Current password</span>
            <input
              className="sl-input"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <p className="sl-set-warn">
            We&apos;ll send a confirmation link to the new address and let your current address
            know.
          </p>
          <div className="sl-row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="sl-btn sl-btn-sm sl-btn-primary"
              disabled={busy || !email || !password}
            >
              {busy ? 'Sending…' : 'Send confirmation'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function AccountSection() {
  const { user } = useSession();
  if (!user) return null;
  return (
    <>
      {!user.emailVerified && <VerifyBanner email={user.email} />}
      <ProfileCard />
      <Card title="Account" desc="Sign-in details and your public handle.">
        <div className="sl-set-list">
          <UsernameCard />
          <EmailCard />
          <div className="sl-set-item">
            <div className="sl-set-item-main">
              <b>Member since</b>
              <p>
                {new Date(user.createdAt).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric'
                })}
              </p>
            </div>
          </div>
        </div>
      </Card>
    </>
  );
}
