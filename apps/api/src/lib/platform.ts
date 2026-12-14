import { prisma } from '@streamline/database';
import type { PlatformSettingsDTO, PlatformStatus } from '@streamline/types';

const DEFAULTS: PlatformSettingsDTO = {
  signupsEnabled: true,
  maintenanceMode: false,
  maintenanceMessage: null,
  announcement: null,
  announcementTone: 'info',
  announcementLink: null,
  announcementUntil: null,
  operatorName: null,
  contactEmail: null,
  legalEmail: null,
  grievanceOfficer: null,
  grievanceEmail: null,
  minimumAge: 13,
  updatedAt: null,
  updatedBy: null
};

let cache: { at: number; value: PlatformSettingsDTO } | null = null;
const TTL_MS = 3000;

/** Platform-wide settings (cached for a few seconds; every request may read them). */
export async function getPlatformSettings(fresh = false): Promise<PlatformSettingsDTO> {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const row = await prisma.platformSettings.findUnique({ where: { id: 'global' } });
  let updatedBy: string | null = null;
  if (row?.updatedById) {
    const u = await prisma.user.findUnique({
      where: { id: row.updatedById },
      select: { username: true }
    });
    updatedBy = u?.username ?? null;
  }
  const value: PlatformSettingsDTO = row
    ? {
        signupsEnabled: row.signupsEnabled,
        maintenanceMode: row.maintenanceMode,
        maintenanceMessage: row.maintenanceMessage,
        announcement: row.announcement,
        announcementTone: (['info', 'warning', 'critical'].includes(row.announcementTone)
          ? row.announcementTone
          : 'info') as PlatformSettingsDTO['announcementTone'],
        announcementLink: row.announcementLink,
        announcementUntil: row.announcementUntil?.toISOString() ?? null,
        operatorName: row.operatorName,
        contactEmail: row.contactEmail,
        legalEmail: row.legalEmail,
        grievanceOfficer: row.grievanceOfficer,
        grievanceEmail: row.grievanceEmail,
        minimumAge: row.minimumAge,
        updatedAt: row.updatedAt.toISOString(),
        updatedBy
      }
    : DEFAULTS;
  cache = { at: Date.now(), value };
  return value;
}

export function invalidatePlatformSettings(): void {
  cache = null;
}

/**
 * Tests only: use these settings in this process without writing the shared database (other
 * test files run in parallel against it). Call `invalidatePlatformSettings()` to undo.
 */
export function primePlatformSettings(patch: Partial<PlatformSettingsDTO>): void {
  cache = { at: Date.now() + 3_600_000, value: { ...DEFAULTS, ...patch } };
}

export function toPlatformStatus(s: PlatformSettingsDTO): PlatformStatus {
  const showAnnouncement =
    !!s.announcement && (!s.announcementUntil || new Date(s.announcementUntil) > new Date());
  return {
    signupsEnabled: s.signupsEnabled,
    maintenance: { enabled: s.maintenanceMode, message: s.maintenanceMessage },
    announcement: showAnnouncement
      ? { text: s.announcement!, tone: s.announcementTone, link: s.announcementLink }
      : null,
    legal: {
      operatorName: s.operatorName || 'the StreamLine operator',
      contactEmail: s.contactEmail,
      legalEmail: s.legalEmail || s.contactEmail,
      grievanceOfficer: s.grievanceOfficer,
      grievanceEmail: s.grievanceEmail || s.legalEmail || s.contactEmail,
      minimumAge: s.minimumAge
    }
  };
}

/** A suspension is active until lifted, or until `suspendedUntil` passes. */
export function isSuspended(u: {
  suspendedAt: Date | null;
  suspendedUntil?: Date | null;
}): boolean {
  if (!u.suspendedAt) return false;
  return !u.suspendedUntil || u.suspendedUntil > new Date();
}
