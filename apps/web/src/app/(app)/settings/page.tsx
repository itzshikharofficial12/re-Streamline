'use client';

import { useEffect, useState } from 'react';
import type { StreamKeyInfo } from '@streamline/types';
import { api } from '../../../lib/api';
import { useRequireSession } from '../../../lib/session';
import { Alert, Avatar } from '../../../components/app/ui';
import { Icon } from '../../../components/app/Icon';

export default function SettingsPage() {
  const { user, logout } = useRequireSession();
  const [keyInfo, setKeyInfo] = useState<StreamKeyInfo | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api.streamKey
      .get()
      .then(setKeyInfo)
      .catch(() => undefined);
  }, [user]);

  const rotate = async () => {
    if (
      keyInfo?.exists &&
      !window.confirm('Generate a new key? The old key stops working immediately.')
    )
      return;
    try {
      const issued = await api.streamKey.rotate();
      setRevealed(issued.key);
      setKeyInfo(issued);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate a key');
    }
  };

  if (!user) return <p className="sl-muted">Loading…</p>;

  return (
    <>
      {error && <Alert kind="error">{error}</Alert>}
      <div className="sl-grid-2" style={{ alignItems: 'start' }}>
        <div className="sl-card">
          <div className="sl-card-head">Profile</div>
          <div className="sl-card-body">
            <div className="sl-row" style={{ gap: 16, marginBottom: 20 }}>
              <Avatar name={user.username} size={64} />
              <div>
                <b style={{ fontSize: 16 }}>{user.username}</b>
                <div className="sl-muted">{user.email}</div>
              </div>
            </div>
            <div className="sl-set">
              <div>
                <b>Username</b>
                <small>{user.username}</small>
              </div>
            </div>
            <div className="sl-set">
              <div>
                <b>Email</b>
                <small>{user.email}</small>
              </div>
            </div>
            <div className="sl-set">
              <div>
                <b>Member since</b>
                <small>{new Date(user.createdAt).toLocaleDateString()}</small>
              </div>
            </div>
            <p className="sl-subtle" style={{ fontSize: 12.5, marginTop: 8 }}>
              Editing your profile and photo is coming soon.
            </p>
          </div>
        </div>

        <div className="sl-stack">
          <div className="sl-card">
            <div className="sl-card-head">Stream key</div>
            <div className="sl-card-body">
              <p className="sl-muted" style={{ fontSize: 13, marginBottom: 12 }}>
                Used by OBS and other encoders. Browser streaming does not need it.
              </p>
              {revealed ? (
                <>
                  <div className="sl-copy">
                    <code>{revealed}</code>
                    <button
                      type="button"
                      className="sl-btn"
                      onClick={() => navigator.clipboard?.writeText(revealed)}
                    >
                      <Icon name="copy" size={15} />
                    </button>
                  </div>
                  <p className="sl-subtle" style={{ fontSize: 12.5, margin: '8px 0 12px' }}>
                    Save it now. It will not be shown again.
                  </p>
                </>
              ) : (
                <p style={{ marginBottom: 12 }}>
                  {keyInfo?.exists ? (
                    <>
                      Current key starts with <code>{keyInfo.prefix}…</code>
                      {keyInfo.rotatedAt && (
                        <span className="sl-subtle">
                          {' '}
                          · rotated {new Date(keyInfo.rotatedAt).toLocaleDateString()}
                        </span>
                      )}
                    </>
                  ) : (
                    'No stream key yet.'
                  )}
                </p>
              )}
              <button type="button" className="sl-btn sl-btn-sm" onClick={rotate}>
                <Icon name="key" size={15} />
                {keyInfo?.exists ? 'Generate new key' : 'Generate key'}
              </button>
            </div>
          </div>

          <div className="sl-card">
            <div className="sl-card-head">Security</div>
            <div className="sl-card-body">
              <div className="sl-set">
                <div>
                  <b>Password</b>
                  <small>Changing your password from here is coming soon</small>
                </div>
              </div>
              <div className="sl-set">
                <div>
                  <b>Sign out</b>
                  <small>End your session on this device</small>
                </div>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm sl-btn-danger"
                  onClick={() => void logout()}
                >
                  Sign out
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
