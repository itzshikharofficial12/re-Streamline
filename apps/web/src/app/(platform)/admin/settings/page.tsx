'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Megaphone, Wrench } from 'lucide-react';
import type { AnnouncementTone, PlatformSettingsDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Skeleton, toast, useConfirm } from '@/components/app/primitives';
import { StaffOnly } from '@/components/admin/guards';
import { ago, errText } from '@/components/admin/shared';
import { AnnouncementBar } from '@/components/shell/PlatformBanner';

function Row({ title, desc, children }: { title: string; desc: ReactNode; children: ReactNode }) {
  return (
    <div className="sl-mset-row">
      <div>
        <b>{title}</b>
        <p>{desc}</p>
      </div>
      <div className="sl-mset-ctl">{children}</div>
    </div>
  );
}

/** datetime-local value <-> ISO */
const toLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function Settings() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { user } = useSession();
  const canEdit = user?.role === 'SUPER_ADMIN';
  const { data: s } = useQuery({ queryKey: ['admin', 'settings'], queryFn: api.admin.settings });
  const [maint, setMaint] = useState('');
  const [ann, setAnn] = useState({
    text: '',
    tone: 'info' as AnnouncementTone,
    link: '',
    until: ''
  });
  const [legal, setLegal] = useState({
    operatorName: '',
    contactEmail: '',
    legalEmail: '',
    grievanceOfficer: '',
    grievanceEmail: ''
  });

  useEffect(() => {
    if (!s) return;
    setMaint(s.maintenanceMessage ?? '');
    setAnn({
      text: s.announcement ?? '',
      tone: s.announcementTone,
      link: s.announcementLink ?? '',
      until: toLocal(s.announcementUntil)
    });
    setLegal({
      operatorName: s.operatorName ?? '',
      contactEmail: s.contactEmail ?? '',
      legalEmail: s.legalEmail ?? '',
      grievanceOfficer: s.grievanceOfficer ?? '',
      grievanceEmail: s.grievanceEmail ?? ''
    });
  }, [s]);

  const save = async (patch: Partial<PlatformSettingsDTO>, msg = 'Saved.') => {
    try {
      const next = await api.admin.updateSettings(patch);
      qc.setQueryData(['admin', 'settings'], next);
      void qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      void qc.invalidateQueries({ queryKey: ['platform'] });
      toast.success(msg);
    } catch (e) {
      toast.error(errText(e));
    }
  };

  if (!s) return <Skeleton height={500} radius={24} />;
  const annLive =
    !!s.announcement && (!s.announcementUntil || new Date(s.announcementUntil) > new Date());

  return (
    <div className="sl-content sl-adm">
      <header className="sl-dash-head">
        <div>
          <h1>Platform settings</h1>
          <p>
            Switches that affect everyone on StreamLine.
            {s.updatedAt
              ? ` Last changed ${ago(s.updatedAt)}${s.updatedBy ? ` by ${s.updatedBy}` : ''}.`
              : ''}
          </p>
        </div>
      </header>
      {!canEdit && (
        <div className="sl-mod-banner">
          Only super admins can change these settings. You can view them.
        </div>
      )}
      <div className="sl-mset">
        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Access</h2>
          </div>
          <Row
            title="New sign-ups"
            desc="Pause registrations during spam waves or a closed beta. Invited staff can still sign up."
          >
            <input
              type="checkbox"
              className="sl-switch"
              aria-label="Allow new sign-ups"
              checked={s.signupsEnabled}
              disabled={!canEdit}
              onChange={(e) =>
                void save(
                  { signupsEnabled: e.target.checked },
                  e.target.checked ? 'Sign-ups open.' : 'Sign-ups paused.'
                )
              }
            />
          </Row>
          <Row
            title="Minimum age"
            desc="Shown at sign-up and in the Terms. 13 is the minimum in most countries (COPPA, GDPR). Some countries require 16."
          >
            <select
              className="sl-input"
              value={s.minimumAge}
              disabled={!canEdit}
              onChange={(e) => void save({ minimumAge: Number(e.target.value) })}
              aria-label="Minimum age"
            >
              {[13, 14, 15, 16, 18].map((a) => (
                <option key={a} value={a}>
                  {a}+
                </option>
              ))}
            </select>
          </Row>
        </section>

        <section className={`sl-panel ${s.maintenanceMode ? 'sl-adm-danger' : ''}`}>
          <div className="sl-panel-head">
            <h2>
              <Wrench size={16} /> Maintenance mode
            </h2>
            {s.maintenanceMode && <span className="sl-state sl-state-bad">On</span>}
          </div>
          <Row
            title="Read-only mode"
            desc="Pauses sign-ups, going live, uploads and other changes for everyone except staff. Watching and live chat keep working. Everyone sees a banner."
          >
            <input
              type="checkbox"
              className="sl-switch"
              aria-label="Maintenance mode"
              checked={s.maintenanceMode}
              disabled={!canEdit}
              onChange={async (e) => {
                const on = e.target.checked;
                if (on) {
                  const ok = await confirm({
                    title: 'Turn on maintenance mode?',
                    description:
                      'Creators cannot go live and nobody can sign up until you turn it off.',
                    confirmLabel: 'Turn on',
                    danger: true
                  });
                  if (!ok) return;
                }
                void save(
                  { maintenanceMode: on },
                  on ? 'Maintenance mode is on.' : 'Maintenance mode is off.'
                );
              }}
            />
          </Row>
          <div className="sl-mset-rules">
            <div>
              <b>Message</b>
              <p>Shown in the banner and returned to blocked actions.</p>
            </div>
            <input
              className="sl-input"
              value={maint}
              maxLength={500}
              disabled={!canEdit}
              onChange={(e) => setMaint(e.target.value)}
              placeholder="We're upgrading StreamLine. Back in about 30 minutes."
            />
            {canEdit && (
              <div className="sl-row" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm sl-btn-primary"
                  disabled={(s.maintenanceMessage ?? '') === maint.trim()}
                  onClick={() => void save({ maintenanceMessage: maint.trim() || null })}
                >
                  Save message
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>
              <Megaphone size={16} /> Announcement banner
            </h2>
            {annLive ? (
              <span className="sl-state sl-state-ok">Live</span>
            ) : (
              <span className="sl-state">Off</span>
            )}
          </div>
          <p className="sl-muted" style={{ margin: 0, fontSize: 13.5 }}>
            A short message at the top of every page: new features, incidents, policy changes.
            People can dismiss info and warning banners; critical ones stay.
          </p>
          <div className="sl-adm-form">
            <label className="sl-field sl-span-2">
              <span>Message</span>
              <input
                className="sl-input"
                value={ann.text}
                maxLength={300}
                disabled={!canEdit}
                onChange={(e) => setAnn({ ...ann, text: e.target.value })}
                placeholder="Scheduled maintenance on Saturday 02:00–03:00 UTC."
              />
            </label>
            <div className="sl-field">
              <span>Tone</span>
              <div className="sl-seg" role="radiogroup" aria-label="Tone">
                {(['info', 'warning', 'critical'] as AnnouncementTone[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={ann.tone === t}
                    className={ann.tone === t ? 'on' : ''}
                    disabled={!canEdit}
                    onClick={() => setAnn({ ...ann, tone: t })}
                  >
                    {t[0].toUpperCase() + t.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <label className="sl-field">
              <span>Ends (optional)</span>
              <input
                className="sl-input"
                type="datetime-local"
                value={ann.until}
                disabled={!canEdit}
                onChange={(e) => setAnn({ ...ann, until: e.target.value })}
              />
            </label>
            <label className="sl-field sl-span-2">
              <span>Link (optional)</span>
              <input
                className="sl-input"
                value={ann.link}
                maxLength={300}
                disabled={!canEdit}
                onChange={(e) => setAnn({ ...ann, link: e.target.value })}
                placeholder="/docs/guidelines or https://status.example.com"
              />
            </label>
          </div>
          {ann.text.trim() && (
            <div className="sl-adm-preview">
              <span className="sl-muted">Preview</span>
              <AnnouncementBar
                text={ann.text.trim()}
                tone={ann.tone}
                link={ann.link.trim() || null}
              />
            </div>
          )}
          {canEdit && (
            <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
              {s.announcement && (
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  onClick={() =>
                    void save(
                      { announcement: null, announcementLink: null, announcementUntil: null },
                      'Banner removed.'
                    )
                  }
                >
                  Remove banner
                </button>
              )}
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-primary"
                disabled={!ann.text.trim()}
                onClick={() =>
                  void save(
                    {
                      announcement: ann.text.trim(),
                      announcementTone: ann.tone,
                      announcementLink: ann.link.trim() || null,
                      announcementUntil: ann.until ? new Date(ann.until).toISOString() : null
                    },
                    'Banner published.'
                  )
                }
              >
                {s.announcement ? 'Update banner' : 'Publish banner'}
              </button>
            </div>
          )}
        </section>

        <section className="sl-panel">
          <div className="sl-panel-head">
            <h2>Legal & contact</h2>
            <span className="sl-row" style={{ gap: 12 }}>
              {[
                ['/docs/terms', 'Terms'],
                ['/docs/guidelines', 'Guidelines'],
                ['/docs/privacy', 'Privacy'],
                ['/docs/legal', 'Legal & contact']
              ].map(([href, label]) => (
                <Link key={href} href={href} className="sl-panel-link" target="_blank">
                  {label} <ExternalLink size={12} />
                </Link>
              ))}
            </span>
          </div>
          <p className="sl-muted" style={{ margin: 0, fontSize: 13.5 }}>
            These fill the public legal pages. The EU DSA asks for a single point of contact;
            India&apos;s IT Rules ask for a named Grievance Officer. Have a lawyer review the pages
            before launch.
          </p>
          <div className="sl-adm-form">
            {(
              [
                [
                  'operatorName',
                  'Operator (company or person running StreamLine)',
                  'StreamLine Technologies Pvt. Ltd.'
                ],
                ['contactEmail', 'Support email', 'support@example.com'],
                ['legalEmail', 'Legal & law-enforcement email', 'legal@example.com'],
                ['grievanceOfficer', 'Grievance Officer (name)', 'Full name'],
                ['grievanceEmail', 'Grievance Officer email', 'grievance@example.com']
              ] as [keyof typeof legal, string, string][]
            ).map(([k, label, ph]) => (
              <label key={k} className={`sl-field ${k === 'operatorName' ? 'sl-span-2' : ''}`}>
                <span>{label}</span>
                <input
                  className="sl-input"
                  value={legal[k]}
                  disabled={!canEdit}
                  onChange={(e) => setLegal({ ...legal, [k]: e.target.value })}
                  placeholder={ph}
                />
              </label>
            ))}
          </div>
          {canEdit && (
            <div className="sl-row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="sl-btn sl-btn-sm sl-btn-primary"
                onClick={() =>
                  void save(
                    Object.fromEntries(
                      Object.entries(legal).map(([k, v]) => [k, v.trim() || null])
                    ) as Partial<PlatformSettingsDTO>,
                    'Legal details saved.'
                  )
                }
              >
                Save legal details
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <StaffOnly>
      <Settings />
    </StaffOnly>
  );
}
