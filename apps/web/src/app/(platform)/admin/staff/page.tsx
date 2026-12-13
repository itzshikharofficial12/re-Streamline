'use client';

import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, MailPlus, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import type { StaffRole, UserRole } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Avatar, EmptyState } from '@/components/app/ui';
import {
  Menu,
  MenuItem,
  MenuSeparator,
  Modal,
  Skeleton,
  useConfirm
} from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';

const ROLE_LABEL: Record<UserRole, string> = {
  USER: 'User',
  ADMIN: 'Admin',
  SUPER_ADMIN: 'Super admin'
};
const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

function RoleBadge({ role }: { role: StaffRole }) {
  return (
    <span className={`sl-role-badge ${role === 'SUPER_ADMIN' ? 'super' : ''}`}>
      {role === 'SUPER_ADMIN' ? <Crown size={12} /> : <ShieldCheck size={12} />}
      {ROLE_LABEL[role]}
    </span>
  );
}

function Staff() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user: me } = useSession();
  const { data, isLoading } = useQuery({ queryKey: ['admin', 'staff'], queryFn: api.admin.staff });
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('ADMIN');
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'staff'] });

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const status = await api.admin.inviteStaff(email.trim(), role);
      toast.success(
        status === 'granted'
          ? `${email.trim()} is now ${role === 'SUPER_ADMIN' ? 'a super admin' : 'an admin'}.`
          : `Invite sent. The role applies when ${email.trim()} signs up.`
      );
      setOpen(false);
      setEmail('');
      void refresh();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (id: string, name: string, next: UserRole) => {
    if (next === 'USER') {
      const ok = await confirm({
        title: `Remove ${name} from staff?`,
        description: 'They lose access to the admin console immediately.',
        confirmLabel: 'Remove from staff',
        danger: true
      });
      if (!ok) return;
    }
    try {
      await api.admin.setRole(id, next);
      toast.success(
        next === 'USER' ? `${name} removed from staff.` : `${name} is now ${ROLE_LABEL[next]}.`
      );
      void refresh();
    } catch (err) {
      toast.error(errText(err));
    }
  };

  const cancel = async (id: string, mail: string) => {
    try {
      await api.admin.cancelInvite(id);
      toast.success(`Invite for ${mail} cancelled.`);
      void refresh();
    } catch (err) {
      toast.error(errText(err));
    }
  };

  return (
    <>
      <div className="sl-page-head">
        <div>
          <h2>Staff & roles</h2>
          <p>
            Admins handle reports, users, streams and categories. Super admins can also manage staff
            and see the audit log. The last super admin can&apos;t be removed.
          </p>
        </div>
        <button type="button" className="sl-btn sl-btn-primary" onClick={() => setOpen(true)}>
          <MailPlus size={16} />
          Add staff
        </button>
      </div>

      <div className="sl-card">
        <div className="sl-card-head">
          Team
          <span className="sl-muted" style={{ fontWeight: 400, fontSize: 13 }}>
            {data ? `${data.members.length} member${data.members.length === 1 ? '' : 's'}` : ''}
          </span>
        </div>
        {isLoading ? (
          <div className="sl-card-body" style={{ display: 'grid', gap: 10 }}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={44} radius={8} />
            ))}
          </div>
        ) : (
          <table className="sl-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Since</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="sl-row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                      <Avatar name={m.username} size={32} src={m.avatarUrl} />
                      <div>
                        {m.displayName || m.username}
                        <small>{m.email}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <RoleBadge role={m.role} />
                  </td>
                  <td className="sl-muted">{new Date(m.createdAt).toLocaleDateString()}</td>
                  <td className="right">
                    {m.id === me?.id ? (
                      <span className="sl-subtle" style={{ fontSize: 12.5 }}>
                        You
                      </span>
                    ) : (
                      <Menu
                        trigger={
                          <button type="button" className="sl-btn sl-btn-sm">
                            Change role
                          </button>
                        }
                      >
                        {m.role !== 'SUPER_ADMIN' && (
                          <MenuItem
                            onSelect={() => void changeRole(m.id, m.username, 'SUPER_ADMIN')}
                          >
                            Make super admin
                          </MenuItem>
                        )}
                        {m.role !== 'ADMIN' && (
                          <MenuItem onSelect={() => void changeRole(m.id, m.username, 'ADMIN')}>
                            Make admin
                          </MenuItem>
                        )}
                        <MenuSeparator />
                        <MenuItem danger onSelect={() => void changeRole(m.id, m.username, 'USER')}>
                          Remove from staff
                        </MenuItem>
                      </Menu>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="sl-card sl-mt">
        <div className="sl-card-head">Pending invites</div>
        {!data?.invites.length ? (
          <EmptyState title="No pending invites">
            Invites for emails without an account appear here until they sign up.
          </EmptyState>
        ) : (
          <table className="sl-table">
            <tbody>
              {data.invites.map((i) => (
                <tr key={i.id}>
                  <td>
                    {i.email}
                    <small>
                      Invited {i.invitedBy ? `by ${i.invitedBy} ` : ''}on{' '}
                      {new Date(i.createdAt).toLocaleDateString()}
                    </small>
                  </td>
                  <td>
                    <RoleBadge role={i.role} />
                  </td>
                  <td className="right">
                    <button
                      type="button"
                      className="sl-btn sl-btn-sm"
                      onClick={() => void cancel(i.id, i.email)}
                    >
                      Cancel invite
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Add staff member"
        description="If this email already has an account, the role applies right away. Otherwise we email an invite and apply the role when they sign up."
      >
        <form onSubmit={invite}>
          <div className="sl-field">
            <label className="sl-label" htmlFor="staff-email">
              Email
            </label>
            <input
              id="staff-email"
              type="email"
              className="sl-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
              autoFocus
            />
          </div>
          <fieldset className="sl-role-pick">
            <legend className="sl-label">Role</legend>
            {(
              [
                ['ADMIN', 'Admin', 'Reports, users, live streams and categories'],
                [
                  'SUPER_ADMIN',
                  'Super admin',
                  'Everything, plus staff management and the audit log'
                ]
              ] as [StaffRole, string, string][]
            ).map(([value, label, hint]) => (
              <label key={value} className={`sl-role-opt ${role === value ? 'on' : ''}`}>
                <input
                  type="radio"
                  name="role"
                  value={value}
                  checked={role === value}
                  onChange={() => setRole(value)}
                />
                <span>
                  <b>{label}</b>
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="sl-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="sl-btn sl-btn-primary"
              disabled={busy || !email.includes('@')}
            >
              {busy ? 'Saving…' : 'Add to staff'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export default function StaffPage() {
  return (
    <StaffOnly superOnly>
      <Staff />
    </StaffOnly>
  );
}
