'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Laptop, LogOut, Smartphone, Tablet } from 'lucide-react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { Card, ago, errText } from './shared';

/** Rough strength: length plus character variety. */
function strength(p: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!p) return { score: 0, label: '' };
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  const score = Math.min(4, s) as 0 | 1 | 2 | 3 | 4;
  return { score, label: ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][score] };
}

function PasswordCard() {
  const { setUser } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const st = strength(next);
  const mismatch = confirmPw.length > 0 && confirmPw !== next;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.account.changePassword(current, next);
      setUser(res.user);
      setCurrent('');
      setNext('');
      setConfirmPw('');
      toast.success(res.message);
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Password" desc="Changing your password signs out every other device.">
      <form onSubmit={submit} className="sl-set-form sl-set-narrow">
        <label className="sl-field">
          <span>Current password</span>
          <input
            className="sl-input"
            type={show ? 'text' : 'password'}
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </label>
        <label className="sl-field">
          <span>New password</span>
          <div className="sl-set-pw">
            <input
              className="sl-input"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <button
              type="button"
              className="sl-icon-btn"
              aria-label={show ? 'Hide passwords' : 'Show passwords'}
              onClick={() => setShow((s) => !s)}
            >
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {next && (
            <div className={`sl-pw-meter s${st.score}`} aria-live="polite">
              <i />
              <i />
              <i />
              <i />
              <small>{st.label}</small>
            </div>
          )}
          <small className="sl-field-note">
            At least 8 characters. A longer passphrase is stronger than symbols.
          </small>
        </label>
        <label className="sl-field">
          <span>Confirm new password</span>
          <input
            className="sl-input"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
          />
          {mismatch && <small className="sl-field-error">Passwords don&apos;t match.</small>}
        </label>
        <div className="sl-set-save">
          <span />
          <button
            type="submit"
            className="sl-btn sl-btn-primary"
            disabled={busy || !current || next.length < 8 || next !== confirmPw}
          >
            {busy ? 'Saving…' : 'Change password'}
          </button>
        </div>
      </form>
    </Card>
  );
}

function SessionsCard() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const router = useRouter();
  const { setUser } = useSession();
  const { data, isLoading } = useQuery({
    queryKey: ['account', 'sessions'],
    queryFn: api.account.sessions
  });
  const others = (data ?? []).filter((s) => !s.current).length;

  const revoke = async (id: string, current: boolean) => {
    if (current) {
      const ok = await confirm({ title: 'Sign out of this device?', confirmLabel: 'Sign out' });
      if (!ok) return;
    }
    try {
      await api.account.revokeSession(id);
      if (current) {
        setUser(null);
        router.replace('/login');
        return;
      }
      toast.success('Device signed out.');
      void qc.invalidateQueries({ queryKey: ['account', 'sessions'] });
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <Card
      title="Where you're signed in"
      desc="Devices that can use your account. Sign out any you don't recognise, then change your password."
      actions={
        others > 0 && (
          <button
            type="button"
            className="sl-btn sl-btn-sm"
            onClick={async () => {
              const ok = await confirm({
                title: `Sign out ${others} other device${others === 1 ? '' : 's'}?`,
                description: 'This device stays signed in.',
                confirmLabel: 'Sign out others'
              });
              if (!ok) return;
              try {
                const n = await api.account.revokeOtherSessions();
                toast.success(`${n} device${n === 1 ? '' : 's'} signed out.`);
                void qc.invalidateQueries({ queryKey: ['account', 'sessions'] });
              } catch (err) {
                toast.error(errText(err));
              }
            }}
          >
            <LogOut size={14} /> Sign out all others
          </button>
        )
      }
    >
      {isLoading ? (
        <Skeleton height={120} radius={14} />
      ) : (
        <ul className="sl-sessions">
          {(data ?? []).map((s) => (
            <li key={s.id} className={s.current ? 'current' : ''}>
              <span className="sl-session-ic">
                {s.device === 'mobile' ? (
                  <Smartphone size={18} />
                ) : s.device === 'tablet' ? (
                  <Tablet size={18} />
                ) : (
                  <Laptop size={18} />
                )}
              </span>
              <div>
                <b>
                  {s.browser} on {s.os}
                  {s.current && <span className="sl-state sl-state-ok">This device</span>}
                </b>
                <small>
                  {s.current ? 'Active now' : ago(s.lastActiveAt)}
                  {s.ip ? ` · ${s.ip}` : ''} · signed in{' '}
                  {new Date(s.createdAt).toLocaleDateString()}
                </small>
              </div>
              <button
                type="button"
                className="sl-btn sl-btn-sm"
                onClick={() => void revoke(s.id, s.current)}
              >
                Sign out
              </button>
            </li>
          ))}
          {data?.length === 0 && <li className="sl-muted">No active sessions.</li>}
        </ul>
      )}
    </Card>
  );
}

function DeleteCard() {
  const { user, setUser } = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  return (
    <Card
      title="Delete account"
      danger
      desc="Permanently deletes your account, channel, streams, replays, chat messages, follows and watch history. This can't be undone."
    >
      {!open ? (
        <div>
          <button type="button" className="sl-btn sl-btn-danger" onClick={() => setOpen(true)}>
            Delete my account…
          </button>
          <p className="sl-muted" style={{ margin: '10px 0 0', fontSize: 13 }}>
            Want a copy first? <a href={api.account.exportUrl()}>Download your data</a>.
          </p>
        </div>
      ) : (
        <form
          className="sl-set-form sl-set-narrow"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await api.account.deleteAccount(password);
              setUser(null);
              router.replace('/');
            } catch (err) {
              toast.error(errText(err));
              setBusy(false);
            }
          }}
        >
          <label className="sl-field">
            <span>
              Type <code>{user.username}</code> to confirm
            </span>
            <input
              className="sl-input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
            />
          </label>
          <label className="sl-field">
            <span>Password</span>
            <input
              className="sl-input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <div className="sl-row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="sl-btn"
              onClick={() => (setOpen(false), setPassword(''), setTyped(''))}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="sl-btn sl-btn-danger-solid"
              disabled={busy || typed !== user.username || !password}
            >
              {busy ? 'Deleting…' : 'Delete forever'}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

export function SecuritySection() {
  return (
    <>
      <PasswordCard />
      <SessionsCard />
      <DeleteCard />
    </>
  );
}
