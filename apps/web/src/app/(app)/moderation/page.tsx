'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { BanEntry, ChatSettings, ModeratorEntry } from '@streamline/types';
import { api, ApiError } from '../../../lib/api';
import { useRequireSession } from '../../../lib/session';
import { Alert, Avatar } from '../../../components/app/ui';
import { Icon } from '../../../components/app/Icon';

const SLOW_OPTIONS = [0, 3, 5, 10, 30, 60, 120];
const BAN_OPTIONS: { label: string; seconds?: number }[] = [
  { label: '10 minutes', seconds: 600 },
  { label: '1 hour', seconds: 3600 },
  { label: '24 hours', seconds: 86400 },
  { label: '7 days', seconds: 604800 },
  { label: 'Permanent' }
];

const message = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong');

export default function ModerationPage() {
  const { user } = useRequireSession();
  const [settings, setSettings] = useState<ChatSettings | null>(null);
  const [mods, setMods] = useState<ModeratorEntry[]>([]);
  const [bans, setBans] = useState<BanEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modName, setModName] = useState('');
  const [banName, setBanName] = useState('');
  const [banDuration, setBanDuration] = useState('0');
  const [banReason, setBanReason] = useState('');

  const load = useCallback(() => {
    api.moderation
      .settings()
      .then(setSettings)
      .catch((e) => setError(message(e)));
    api.moderation
      .moderators()
      .then(setMods)
      .catch(() => undefined);
    api.moderation
      .bans()
      .then(setBans)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  const update = async (patch: Partial<ChatSettings>) => {
    setError(null);
    try {
      setSettings(await api.moderation.updateSettings(patch));
      setNotice('Chat settings updated. Open chats update immediately.');
    } catch (e) {
      setError(message(e));
    }
  };

  const addMod = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      setMods(await api.moderation.addModerator(modName.trim()));
      setNotice(`${modName.trim()} can now moderate your chat.`);
      setModName('');
    } catch (err) {
      setError(message(err));
    }
  };

  const ban = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const option = BAN_OPTIONS[Number(banDuration)];
    try {
      setBans(
        await api.moderation.ban({
          username: banName.trim(),
          durationSeconds: option.seconds,
          reason: banReason.trim() || undefined
        })
      );
      setNotice(
        `${banName.trim()} ${option.seconds ? `is timed out for ${option.label}` : 'is banned'}.`
      );
      setBanName('');
      setBanReason('');
    } catch (err) {
      setError(message(err));
    }
  };

  if (!user || !settings) return <p className="sl-muted">Loading…</p>;

  return (
    <>
      <div className="sl-page-head">
        <div>
          <h2>Moderation</h2>
          <p>
            Rules and people for your channel&apos;s chat. Changes apply to open chats right away.
          </p>
        </div>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {notice && !error && <Alert kind="ok">{notice}</Alert>}

      <div className="sl-grid-2" style={{ alignItems: 'start' }}>
        <div className="sl-stack">
          <div className="sl-card">
            <div className="sl-card-head">Chat rules</div>
            <div className="sl-card-body">
              <div className="sl-set">
                <div>
                  <b>Slow mode</b>
                  <small>Viewers wait between messages (you and moderators are exempt)</small>
                </div>
                <select
                  className="sl-input"
                  style={{ width: 120 }}
                  value={settings.slowModeSeconds}
                  onChange={(e) => void update({ slowModeSeconds: Number(e.target.value) })}
                  aria-label="Slow mode"
                >
                  {SLOW_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s === 0 ? 'Off' : `${s} seconds`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sl-set">
                <div>
                  <b>Followers-only chat</b>
                  <small>Only people who follow you can send messages</small>
                </div>
                <button
                  type="button"
                  className={`sl-toggle ${settings.followersOnly ? 'on' : ''}`}
                  aria-pressed={settings.followersOnly}
                  aria-label="Followers-only chat"
                  onClick={() => void update({ followersOnly: !settings.followersOnly })}
                />
              </div>
              <div className="sl-set">
                <div>
                  <b>Block links</b>
                  <small>Hide messages that contain URLs</small>
                </div>
                <button
                  type="button"
                  className={`sl-toggle ${settings.blockLinks ? 'on' : ''}`}
                  aria-pressed={settings.blockLinks}
                  aria-label="Block links"
                  onClick={() => void update({ blockLinks: !settings.blockLinks })}
                />
              </div>
            </div>
          </div>

          <div className="sl-card">
            <div className="sl-card-head">
              Moderators <span className="sl-badge sl-badge-soft">{mods.length}</span>
            </div>
            <div className="sl-card-body">
              {mods.length === 0 ? (
                <p className="sl-muted" style={{ marginBottom: 14 }}>
                  No moderators yet. Moderators can delete messages and time out or ban viewers.
                </p>
              ) : (
                mods.map((m) => (
                  <div
                    key={m.username}
                    className="sl-row"
                    style={{ padding: '8px 0', gap: 12, flexWrap: 'nowrap' }}
                  >
                    <Avatar name={m.username} size={34} />
                    <div style={{ flex: 1 }}>
                      <b style={{ fontWeight: 550 }}>{m.username}</b>
                      <div className="sl-subtle" style={{ fontSize: 12 }}>
                        since {new Date(m.addedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="sl-btn sl-btn-sm"
                      onClick={async () =>
                        setMods(await api.moderation.removeModerator(m.username))
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
              <form
                className="sl-row"
                style={{ flexWrap: 'nowrap', marginTop: 8 }}
                onSubmit={addMod}
              >
                <input
                  className="sl-input"
                  placeholder="Username"
                  value={modName}
                  onChange={(e) => setModName(e.target.value)}
                  aria-label="Moderator username"
                />
                <button type="submit" className="sl-btn" disabled={!modName.trim()}>
                  <Icon name="plus" size={15} />
                  Add
                </button>
              </form>
            </div>
          </div>
        </div>

        <div className="sl-card">
          <div className="sl-card-head">
            Bans &amp; timeouts <span className="sl-badge sl-badge-soft">{bans.length}</span>
          </div>
          <div className="sl-card-body">
            <form onSubmit={ban} style={{ marginBottom: 16 }}>
              <div className="sl-form-2">
                <div className="sl-field">
                  <label className="sl-label" htmlFor="ban-user">
                    Username
                  </label>
                  <input
                    id="ban-user"
                    className="sl-input"
                    value={banName}
                    onChange={(e) => setBanName(e.target.value)}
                  />
                </div>
                <div className="sl-field">
                  <label className="sl-label" htmlFor="ban-duration">
                    Duration
                  </label>
                  <select
                    id="ban-duration"
                    className="sl-input"
                    value={banDuration}
                    onChange={(e) => setBanDuration(e.target.value)}
                  >
                    {BAN_OPTIONS.map((o, i) => (
                      <option key={o.label} value={i}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="sl-field">
                <label className="sl-label" htmlFor="ban-reason">
                  Reason (optional)
                </label>
                <input
                  id="ban-reason"
                  className="sl-input"
                  maxLength={200}
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                />
              </div>
              <button type="submit" className="sl-btn sl-btn-danger" disabled={!banName.trim()}>
                Restrict user
              </button>
            </form>

            {bans.length === 0 ? (
              <p className="sl-muted">Nobody is banned or timed out.</p>
            ) : (
              bans.map((b) => (
                <div key={b.username} className="sl-set">
                  <div>
                    <b>{b.username}</b>
                    <small>
                      {b.expiresAt
                        ? `Timed out until ${new Date(b.expiresAt).toLocaleString()}`
                        : 'Banned'}
                      {b.reason ? ` · ${b.reason}` : ''}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm"
                    onClick={async () => setBans(await api.moderation.unban(b.username))}
                  >
                    Lift
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  );
}
