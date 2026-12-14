'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Shield, X } from 'lucide-react';
import type { AutoModLevel, ChannelModSettings } from '@streamline/types';
import { api } from '@/lib/api';
import { toast } from '@/components/app/primitives';
import { Skeleton } from '@/components/app/primitives';
import { errText, type ModScope } from './shared';

const SLOW = [0, 3, 5, 10, 30, 60, 120, 300];
const DELAY = [0, 2, 4, 6, 10];
const AGES: [number, string][] = [
  [0, 'No minimum'],
  [10, '10 minutes'],
  [60, '1 hour'],
  [1440, '1 day'],
  [10080, '1 week'],
  [43200, '1 month'],
  [129600, '3 months']
];
const FOLLOW_AGES: [number, string][] = [
  [0, 'Any follower'],
  [10, '10 minutes'],
  [30, '30 minutes'],
  [60, '1 hour'],
  [1440, '1 day'],
  [10080, '1 week'],
  [43200, '1 month'],
  [129600, '3 months']
];

export const AUTOMOD: { level: AutoModLevel; name: string; desc: string }[] = [
  { level: 0, name: 'Off', desc: 'Nothing is held. Blocked terms and other rules still apply.' },
  {
    level: 1,
    name: 'Low',
    desc: 'Holds identity-based hate (slurs), threats and encouraging self-harm.'
  },
  { level: 2, name: 'Medium', desc: 'Low, plus explicit sexual language.' },
  {
    level: 3,
    name: 'High',
    desc: 'Medium, plus profanity, mild sexual terms and spam (all caps, floods).'
  }
];

function Row({
  title,
  desc,
  children,
  disabled
}: {
  title: string;
  desc: ReactNode;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className={`sl-mset-row${disabled ? ' off' : ''}`}>
      <div>
        <b>{title}</b>
        <p>{desc}</p>
      </div>
      <div className="sl-mset-ctl">{children}</div>
    </div>
  );
}

function Switch({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <input
      type="checkbox"
      className="sl-switch"
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

function TermsEditor({
  title,
  desc,
  terms,
  readOnly,
  onSave
}: {
  title: string;
  desc: ReactNode;
  terms: string[];
  readOnly: boolean;
  onSave: (terms: string[]) => Promise<void>;
}) {
  const [input, setInput] = useState('');
  const [filter, setFilter] = useState('');
  const add = async () => {
    const extra = input
      .split(/[\n,]/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (!extra.length) return;
    await onSave([...new Set([...terms, ...extra])]);
    setInput('');
  };
  const shown = filter ? terms.filter((t) => t.includes(filter.toLowerCase())) : terms;
  return (
    <div className="sl-terms">
      <div className="sl-terms-head">
        <div>
          <b>{title}</b>
          <p>{desc}</p>
        </div>
        <span className="sl-muted">{terms.length} / 500</span>
      </div>
      {!readOnly && (
        <div className="sl-terms-add">
          <input
            className="sl-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void add();
              }
            }}
            placeholder="Add words or phrases, separated by commas"
            aria-label={`Add ${title.toLowerCase()}`}
          />
          <button
            type="button"
            className="sl-btn"
            onClick={() => void add()}
            disabled={!input.trim()}
          >
            Add
          </button>
        </div>
      )}
      {terms.length > 12 && (
        <input
          className="sl-input sl-terms-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter terms"
          aria-label={`Filter ${title.toLowerCase()}`}
        />
      )}
      {terms.length === 0 ? (
        <p className="sl-muted sl-terms-empty">None yet.</p>
      ) : (
        <ul className="sl-terms-list">
          {shown.map((t) => (
            <li key={t}>
              {t}
              {!readOnly && (
                <button
                  type="button"
                  aria-label={`Remove ${t}`}
                  onClick={() => void onSave(terms.filter((x) => x !== t))}
                >
                  <X size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SettingsTab({ scope }: { scope: ModScope }) {
  const qc = useQueryClient();
  const key = ['moderation', 'settings', scope.channel ?? 'me'];
  const { data: s } = useQuery({
    queryKey: key,
    queryFn: () => api.moderation.settings(scope.channel)
  });
  const [rules, setRules] = useState('');
  const readOnly = scope.role !== 'owner';

  useEffect(() => {
    if (s) setRules(s.rules ?? '');
  }, [s]);

  const update = async (patch: Partial<ChannelModSettings>, quiet = false) => {
    try {
      const next = await api.moderation.updateSettings(patch);
      qc.setQueryData(key, next);
      void qc.invalidateQueries({ queryKey: ['moderation', 'overview'] });
      if (!quiet) toast.success('Saved. Open chats update right away.');
    } catch (e) {
      toast.error(errText(e));
    }
  };

  if (!s) return <Skeleton height={420} />;

  return (
    <div className="sl-mset">
      {readOnly && (
        <div className="sl-mod-banner">
          Only @{scope.name} can change these settings. Moderators can still turn Shield Mode on
          from the Overview tab.
        </div>
      )}
      {s.shieldMode && (
        <div className="sl-mod-banner sl-mod-banner-shield">
          <Shield size={16} /> Shield Mode is on. It manages slow mode, follower and account
          requirements, links, unique chat and AutoMod. Turning it off restores your previous
          values.
        </div>
      )}

      <section className="sl-panel">
        <div className="sl-panel-head">
          <h2>General</h2>
        </div>
        <Row
          title="Live chat"
          desc="Turn chat off for viewers. You and your moderators can still post."
        >
          <Switch
            label="Live chat on"
            checked={s.chatEnabled}
            disabled={readOnly}
            onChange={(v) => void update({ chatEnabled: v })}
          />
        </Row>
        <div className="sl-mset-rules">
          <div>
            <b>Chat rules</b>
            <p>
              Viewers see these and must agree before their first message in your chat. Up to 1,000
              characters.
            </p>
          </div>
          <textarea
            className="sl-input"
            rows={4}
            maxLength={1000}
            value={rules}
            disabled={readOnly}
            onChange={(e) => setRules(e.target.value)}
            placeholder={
              '1. Be respectful\n2. No spam or self-promotion\n3. English or Hindi, please'
            }
            aria-label="Chat rules"
          />
          {!readOnly && (
            <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <span className="sl-muted" style={{ marginRight: 'auto', fontSize: 12.5 }}>
                {rules.length} / 1000
              </span>
              <button
                type="button"
                className="sl-btn sl-btn-primary sl-btn-sm"
                disabled={(s.rules ?? '') === rules.trim()}
                onClick={() => void update({ rules: rules.trim() || null })}
              >
                Save rules
              </button>
            </div>
          )}
        </div>
      </section>

      <section className="sl-panel">
        <div className="sl-panel-head">
          <h2>Who can chat</h2>
          <span className="sl-muted">You, moderators and VIPs are always exempt</span>
        </div>
        <Row title="Followers-only" desc="Only people who follow you can send messages.">
          <Switch
            label="Followers-only"
            checked={s.followersOnly}
            disabled={readOnly}
            onChange={(v) => void update({ followersOnly: v })}
          />
        </Row>
        <Row
          title="Minimum follow time"
          desc="Stops people from following just to post (common in raids)."
          disabled={!s.followersOnly}
        >
          <select
            className="sl-input"
            value={s.followersOnlyMinutes}
            disabled={readOnly || !s.followersOnly}
            onChange={(e) => void update({ followersOnlyMinutes: Number(e.target.value) })}
            aria-label="Minimum follow time"
          >
            {FOLLOW_AGES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Row>
        <Row
          title="Minimum account age"
          desc="Blocks brand-new accounts, which most spam bots use."
        >
          <select
            className="sl-input"
            value={s.minAccountAgeMinutes}
            disabled={readOnly}
            onChange={(e) => void update({ minAccountAgeMinutes: Number(e.target.value) })}
            aria-label="Minimum account age"
          >
            {AGES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Verified email" desc="Only accounts with a verified email address can chat.">
          <Switch
            label="Require verified email"
            checked={s.requireVerifiedEmail}
            disabled={readOnly}
            onChange={(v) => void update({ requireVerifiedEmail: v })}
          />
        </Row>
      </section>

      <section className="sl-panel">
        <div className="sl-panel-head">
          <h2>Pace</h2>
        </div>
        <Row title="Slow mode" desc="How long viewers wait between messages.">
          <select
            className="sl-input"
            value={s.slowModeSeconds}
            disabled={readOnly}
            onChange={(e) => void update({ slowModeSeconds: Number(e.target.value) })}
            aria-label="Slow mode"
          >
            {SLOW.map((v) => (
              <option key={v} value={v}>
                {v === 0
                  ? 'Off'
                  : v < 60
                    ? `${v} seconds`
                    : `${v / 60} minute${v === 60 ? '' : 's'}`}
              </option>
            ))}
          </select>
        </Row>
        <Row
          title="Unique chat"
          desc="Viewers can’t repeat their previous message within 30 seconds."
        >
          <Switch
            label="Unique chat"
            checked={s.uniqueChat}
            disabled={readOnly}
            onChange={(v) => void update({ uniqueChat: v })}
          />
        </Row>
        <Row
          title="Chat delay"
          desc="Viewers’ messages appear after a short delay, so moderators can remove them before others see them."
        >
          <select
            className="sl-input"
            value={s.chatDelaySeconds}
            disabled={readOnly}
            onChange={(e) => void update({ chatDelaySeconds: Number(e.target.value) })}
            aria-label="Chat delay"
          >
            {DELAY.map((v) => (
              <option key={v} value={v}>
                {v === 0 ? 'Off' : `${v} seconds`}
              </option>
            ))}
          </select>
        </Row>
      </section>

      <section className="sl-panel">
        <div className="sl-panel-head">
          <h2>Filters</h2>
        </div>
        <div className="sl-automod">
          <div>
            <b>AutoMod</b>
            <p>
              Holds risky messages for review instead of posting them. Catches look-alike spellings
              (“sh1t”, “f.u.c.k”). Review them in the Review queue or right in the live chat.
            </p>
          </div>
          <div className="sl-automod-levels" role="radiogroup" aria-label="AutoMod level">
            {AUTOMOD.map((a) => (
              <button
                key={a.level}
                type="button"
                role="radio"
                aria-checked={s.autoModLevel === a.level}
                className={s.autoModLevel === a.level ? 'on' : ''}
                disabled={readOnly}
                onClick={() => void update({ autoModLevel: a.level })}
              >
                <b>{a.name}</b>
                <span>{a.desc}</span>
              </button>
            ))}
          </div>
        </div>
        <Row title="Block links" desc="Messages containing web addresses are rejected.">
          <Switch
            label="Block links"
            checked={s.blockLinks}
            disabled={readOnly}
            onChange={(v) => void update({ blockLinks: v })}
          />
        </Row>
        <TermsEditor
          title="Blocked terms"
          desc={
            <>
              Messages with these words or phrases are not posted. Matching ignores case and common
              look-alikes (“fr33” matches “free”). Use <code>*</code> as a wildcard:{' '}
              <code>scam*</code> matches “scammer”. Viewers never see this list.
            </>
          }
          terms={s.blockedTerms}
          readOnly={readOnly}
          onSave={(blockedTerms) => update({ blockedTerms }, true)}
        />
        <TermsEditor
          title="Allowed terms"
          desc="Words AutoMod should never hold in your chat (for example, a game title it would otherwise flag)."
          terms={s.allowedTerms}
          readOnly={readOnly}
          onSave={(allowedTerms) => update({ allowedTerms }, true)}
        />
      </section>
    </div>
  );
}
