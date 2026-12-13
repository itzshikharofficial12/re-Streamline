'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { StreamKeyInfo } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { Alert, Avatar } from '@/components/app/ui';
import { Icon } from '@/components/app/Icon';
import { VerifyBanner } from '@/components/app/VerifyBanner';
import { useConfirm } from '@/components/app/primitives';
import { toast } from 'sonner';
import { PageSkeleton } from '@/components/app/primitives';

const msg = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong');

export default function SettingsPage() {
  const confirm = useConfirm();
  const router = useRouter();
  const { user, setUser, logout } = useRequireSession();
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [keyInfo, setKeyInfo] = useState<StreamKeyInfo | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName ?? '');
    setBio(user.bio ?? '');
    api.streamKey
      .get()
      .then(setKeyInfo)
      .catch(() => undefined);
    // Only on first load of this user (not after every profile save).
  }, [user?.id]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setError(null);
    try {
      const m = await fn();
      if (m) toast.success(m);
    } catch (err) {
      setError(msg(err));
    } finally {
      setBusy(null);
    }
  };

  if (!user) return <PageSkeleton cards={0} />;

  const saveProfile = (e: FormEvent) => {
    e.preventDefault();
    void run('profile', async () => {
      setUser(
        await api.account.updateProfile({
          displayName: displayName.trim() || null,
          bio: bio.trim() || null
        })
      );
      return 'Profile saved.';
    });
  };
  const onAvatar = (file: File | undefined) => {
    if (!file) return;
    void run('avatar', async () => {
      if (file.size > 2 * 1024 * 1024)
        throw new ApiError('Images must be 2 MB or smaller', 'TOO_LARGE', 400);
      setUser(await api.account.uploadAvatar(file));
      return 'Photo updated.';
    });
  };
  const changePassword = (e: FormEvent) => {
    e.preventDefault();
    void run('password', async () => {
      const res = await api.account.changePassword(current, next);
      setCurrent('');
      setNext('');
      setUser(res.user);
      return res.message;
    });
  };

  return (
    <>
      {error && <Alert kind="error">{error}</Alert>}
      <div className="sl-grid-2" style={{ alignItems: 'start' }}>
        <div className="sl-stack">
          <div className="sl-card">
            <div className="sl-card-head">Profile</div>
            {!user.emailVerified && (
              <div style={{ padding: '16px 20px 0' }}>
                <VerifyBanner email={user.email} />
              </div>
            )}
            <div className="sl-card-body">
              <div className="sl-row" style={{ gap: 16, marginBottom: 20 }}>
                <Avatar name={user.username} size={72} src={user.avatarUrl} />
                <div className="sl-row" style={{ gap: 8 }}>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={(e) => onAvatar(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm"
                    onClick={() => fileRef.current?.click()}
                    disabled={busy === 'avatar'}
                  >
                    {busy === 'avatar' ? 'Uploading…' : 'Change photo'}
                  </button>
                  {user.avatarUrl && (
                    <button
                      type="button"
                      className="sl-btn sl-btn-sm"
                      onClick={() =>
                        void run(
                          'avatar',
                          async () => (setUser(await api.account.removeAvatar()), 'Photo removed.')
                        )
                      }
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
              <form onSubmit={saveProfile}>
                <div className="sl-field">
                  <label className="sl-label" htmlFor="st-name">
                    Display name
                  </label>
                  <input
                    id="st-name"
                    className="sl-input"
                    maxLength={50}
                    placeholder={user.username}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </div>
                <div className="sl-field">
                  <label className="sl-label" htmlFor="st-bio">
                    Bio
                  </label>
                  <textarea
                    id="st-bio"
                    className="sl-input"
                    rows={3}
                    maxLength={300}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                  />
                </div>
                <div className="sl-set" style={{ borderTop: 0, paddingTop: 0 }}>
                  <div>
                    <b>Username</b>
                    <small>@{user.username}</small>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <b>Email</b>
                    <small>
                      {user.email} · {user.emailVerified ? 'verified' : 'not verified'}
                    </small>
                  </div>
                </div>
                <button
                  type="submit"
                  className="sl-btn sl-btn-primary"
                  disabled={busy === 'profile'}
                >
                  {busy === 'profile' ? 'Saving…' : 'Save profile'}
                </button>
              </form>
            </div>
          </div>

          <div className="sl-card">
            <div className="sl-card-head">Stream key</div>
            <div className="sl-card-body">
              <p className="sl-muted" style={{ fontSize: 13, marginBottom: 12 }}>
                Used by OBS and other encoders. Browser streaming does not need it.
              </p>
              {revealed ? (
                <div className="sl-copy" style={{ marginBottom: 12 }}>
                  <code>{revealed}</code>
                  <button
                    type="button"
                    className="sl-btn"
                    onClick={() => {
                      void navigator.clipboard?.writeText(revealed);
                      toast.success('Stream key copied.');
                    }}
                  >
                    <Icon name="copy" size={15} />
                  </button>
                </div>
              ) : (
                <p style={{ marginBottom: 12 }}>
                  {keyInfo?.exists ? (
                    <>
                      Current key starts with <code>{keyInfo.prefix}…</code>
                    </>
                  ) : (
                    'No stream key yet.'
                  )}
                </p>
              )}
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={() =>
                  void run('key', async () => {
                    if (
                      keyInfo?.exists &&
                      !(await confirm({
                        title: 'Generate a new stream key?',
                        description:
                          'The old key stops working immediately. Update OBS with the new key.',
                        confirmLabel: 'Generate new key',
                        danger: true
                      }))
                    )
                      return;
                    const issued = await api.streamKey.rotate();
                    setRevealed(issued.key);
                    setKeyInfo(issued);
                    return 'New key generated. Save it now; it will not be shown again.';
                  })
                }
              >
                <Icon name="key" size={15} />
                {keyInfo?.exists ? 'Generate new key' : 'Generate key'}
              </button>
            </div>
          </div>
        </div>

        <div className="sl-stack">
          <div className="sl-card">
            <div className="sl-card-head">Change password</div>
            <div className="sl-card-body">
              <form onSubmit={changePassword}>
                <div className="sl-field">
                  <label className="sl-label" htmlFor="st-cur">
                    Current password
                  </label>
                  <input
                    id="st-cur"
                    className="sl-input"
                    type="password"
                    autoComplete="current-password"
                    value={current}
                    onChange={(e) => setCurrent(e.target.value)}
                  />
                </div>
                <div className="sl-field">
                  <label className="sl-label" htmlFor="st-new">
                    New password (8+ characters)
                  </label>
                  <input
                    id="st-new"
                    className="sl-input"
                    type="password"
                    autoComplete="new-password"
                    value={next}
                    onChange={(e) => setNext(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className="sl-btn sl-btn-primary"
                  disabled={busy === 'password' || !current || next.length < 8}
                >
                  {busy === 'password' ? 'Saving…' : 'Change password'}
                </button>
              </form>
            </div>
          </div>

          <div className="sl-card">
            <div className="sl-card-head">Sessions</div>
            <div className="sl-card-body">
              <div className="sl-set" style={{ borderTop: 0 }}>
                <div>
                  <b>Sign out everywhere</b>
                  <small>Ends every session, including this one</small>
                </div>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  onClick={() =>
                    void run('all', async () => {
                      await api.account.logoutAll();
                      router.replace('/login');
                    })
                  }
                >
                  Sign out all
                </button>
              </div>
              <div className="sl-set">
                <div>
                  <b>Sign out</b>
                  <small>Only on this device</small>
                </div>
                <button type="button" className="sl-btn sl-btn-sm" onClick={() => void logout()}>
                  Sign out
                </button>
              </div>
            </div>
          </div>

          <div className="sl-card sl-danger-zone">
            <div className="sl-card-head">Delete account</div>
            <div className="sl-card-body">
              <p className="sl-muted" style={{ fontSize: 13, marginBottom: 12, lineHeight: 1.55 }}>
                Permanently deletes your account, streams, chat messages, follows and recordings.
                This cannot be undone.
              </p>
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-danger"
                onClick={() =>
                  void run('delete', async () => {
                    const typed = window.prompt(
                      `Type your username (${user.username}) to delete your account`
                    );
                    if (typed !== user.username) return 'Account not deleted.';
                    await api.account.deleteAccount();
                    setUser(null);
                    router.replace('/');
                  })
                }
              >
                Delete my account
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
