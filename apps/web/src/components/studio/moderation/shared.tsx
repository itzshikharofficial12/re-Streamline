'use client';

import {
  MOD_REASON_LABELS,
  formatModDuration,
  type ModActionDTO,
  type ModActionType,
  type ModReasonCategory
} from '@streamline/types';
import { ApiError } from '@/lib/api';

/** Which channel is being moderated, and as whom. `channel` is undefined for your own. */
export interface ModScope {
  channel?: string;
  role: 'owner' | 'moderator';
  /** The channel's username (for display). */
  name: string;
}

export const errText = (err: unknown) =>
  err instanceof ApiError ? err.message : 'Something went wrong';

export function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export function remaining(iso: string): string {
  const s = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
  if (s < 60) return `${s}s left`;
  const m = Math.ceil(s / 60);
  if (m < 60) return `${m} min left`;
  const h = Math.ceil(m / 60);
  if (h < 48) return `${h} h left`;
  return `${Math.ceil(h / 24)} days left`;
}

/** Account / follow age as "3 days", "2 years". */
export function age(iso: string): string {
  const days = (Date.now() - new Date(iso).getTime()) / 86400000;
  if (days < 1) {
    const h = Math.max(1, Math.round(days * 24));
    return `${h} hour${h === 1 ? '' : 's'}`;
  }
  if (days < 60) return `${Math.round(days)} day${Math.round(days) === 1 ? '' : 's'}`;
  if (days < 730) return `${Math.round(days / 30)} months`;
  return `${Math.round(days / 365)} years`;
}

export const categoryLabel = (c: unknown) =>
  typeof c === 'string' && c in MOD_REASON_LABELS
    ? MOD_REASON_LABELS[c as ModReasonCategory]
    : null;

export const ACTION_LABELS: Record<ModActionType, string> = {
  MESSAGE_DELETED: 'Message deleted',
  TIMEOUT: 'Timeout',
  BAN: 'Ban',
  UNBAN: 'Unban',
  WARN: 'Warning',
  WARNING_ACKNOWLEDGED: 'Warning acknowledged',
  HELD_APPROVED: 'Held message allowed',
  HELD_DENIED: 'Held message denied',
  SETTINGS_UPDATED: 'Settings changed',
  SHIELD_ON: 'Shield Mode on',
  SHIELD_OFF: 'Shield Mode off',
  MOD_ADDED: 'Moderator added',
  MOD_REMOVED: 'Moderator removed',
  VIP_ADDED: 'VIP added',
  VIP_REMOVED: 'VIP removed',
  UNBAN_REQUEST_APPROVED: 'Unban request approved',
  UNBAN_REQUEST_DENIED: 'Unban request denied',
  NOTE_ADDED: 'Note added'
};

const SETTING_NAMES: Record<string, string> = {
  chatEnabled: 'chat on/off',
  slowModeSeconds: 'slow mode',
  followersOnly: 'followers-only',
  followersOnlyMinutes: 'follow age',
  minAccountAgeMinutes: 'account age',
  requireVerifiedEmail: 'verified email',
  uniqueChat: 'unique chat',
  chatDelaySeconds: 'chat delay',
  blockLinks: 'links',
  autoModLevel: 'AutoMod',
  blockedTerms: 'blocked terms',
  allowedTerms: 'allowed terms',
  rules: 'chat rules'
};

/** One-line description of a log entry: "@mod timed out @user for 10 minutes". */
export function describeAction(a: ModActionDTO): { text: string; detail: string | null } {
  const actor = a.actor ? `@${a.actor}` : 'Someone';
  const target = a.target ? `@${a.target}` : 'a user';
  const d = a.details ?? {};
  const cat = categoryLabel(d.category);
  const note = typeof d.reason === 'string' && d.reason ? `“${d.reason}”` : null;
  const why = [cat, note].filter(Boolean).join(' · ') || null;
  const excerpt = typeof d.excerpt === 'string' ? `“${d.excerpt}”` : null;
  switch (a.action) {
    case 'MESSAGE_DELETED':
      return { text: `${actor} deleted a message from ${target}`, detail: excerpt };
    case 'TIMEOUT':
      return {
        text: `${actor} timed out ${target} for ${formatModDuration(Number(d.seconds) || 0)}`,
        detail: why
      };
    case 'BAN':
      return { text: `${actor} banned ${target}`, detail: why };
    case 'UNBAN':
      return { text: `${actor} unbanned ${target}`, detail: null };
    case 'WARN':
      return { text: `${actor} warned ${target}`, detail: why };
    case 'WARNING_ACKNOWLEDGED':
      return { text: `${target} acknowledged a warning`, detail: null };
    case 'HELD_APPROVED':
      return { text: `${actor} allowed a held message from ${target}`, detail: excerpt };
    case 'HELD_DENIED':
      return { text: `${actor} denied a held message from ${target}`, detail: excerpt };
    case 'SETTINGS_UPDATED': {
      const changed = Array.isArray(d.changed)
        ? (d.changed as string[]).map((k) => SETTING_NAMES[k] ?? k).join(', ')
        : null;
      return { text: `${actor} changed chat settings`, detail: changed };
    }
    case 'SHIELD_ON':
      return { text: `${actor} turned Shield Mode on`, detail: null };
    case 'SHIELD_OFF':
      return { text: `${actor} turned Shield Mode off`, detail: null };
    case 'MOD_ADDED':
      return { text: `${actor} made ${target} a moderator`, detail: null };
    case 'MOD_REMOVED':
      return { text: `${actor} removed ${target} as moderator`, detail: null };
    case 'VIP_ADDED':
      return { text: `${actor} made ${target} a VIP`, detail: null };
    case 'VIP_REMOVED':
      return { text: `${actor} removed ${target} as VIP`, detail: null };
    case 'UNBAN_REQUEST_APPROVED':
      return {
        text: `${actor} approved ${target}'s unban request`,
        detail: note ?? (typeof d.resolution === 'string' ? `“${d.resolution}”` : null)
      };
    case 'UNBAN_REQUEST_DENIED':
      return {
        text: `${actor} denied ${target}'s unban request`,
        detail: typeof d.resolution === 'string' ? `“${d.resolution}”` : null
      };
    case 'NOTE_ADDED':
      return { text: `${actor} added a note about ${target}`, detail: null };
  }
  return { text: `${actor}: ${a.action}`, detail: null };
}

/** The tone (colour) of a log entry. */
export function actionTone(a: ModActionType): 'bad' | 'warn' | 'ok' | 'info' {
  if (
    a === 'BAN' ||
    a === 'TIMEOUT' ||
    a === 'HELD_DENIED' ||
    a === 'MESSAGE_DELETED' ||
    a === 'UNBAN_REQUEST_DENIED'
  )
    return 'bad';
  if (a === 'WARN' || a === 'SHIELD_ON') return 'warn';
  if (
    a === 'UNBAN' ||
    a === 'HELD_APPROVED' ||
    a === 'UNBAN_REQUEST_APPROVED' ||
    a === 'WARNING_ACKNOWLEDGED'
  )
    return 'ok';
  return 'info';
}
