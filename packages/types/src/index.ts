/**
 * Common Health Check Response Contract
 */
export interface HealthResponse {
  status: 'ok' | 'degraded' | 'error';
  uptime: number;
  timestamp: string;
  service: string;
  version: string;
  environment: string;
}

/**
 * Standard API Response Envelope
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta?: Record<string, unknown>;
}

/**
 * Safe User Profile (never includes password hashes or internal secrets)
 */
/** Platform role. ADMIN moderates the platform; SUPER_ADMIN also manages staff and settings. */
export type UserRole = 'USER' | 'ADMIN' | 'SUPER_ADMIN';
export type StaffRole = Exclude<UserRole, 'USER'>;
/** True for ADMIN and SUPER_ADMIN. */
export const isStaff = (role: UserRole | undefined | null): boolean =>
  role === 'ADMIN' || role === 'SUPER_ADMIN';

export interface SafeUser {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  emailVerified: boolean;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
  /** Links shown on the channel page (max 5). */
  links: ProfileLink[];
  bannerUrl: string | null;
  /** When the username was last changed (changes allowed every 30 days). */
  usernameChangedAt: string | null;
}

export interface ProfileLink {
  label: string;
  url: string;
}

export type VideoQualityPreference = 'auto' | '1080p' | '720p' | '480p' | '360p';

/** Per-user settings that follow the account across devices. */
export interface UserPreferences {
  notifications: {
    /** A channel you follow goes live (per-channel bells also apply). */
    live: { inApp: boolean; email: boolean };
    newFollower: { inApp: boolean; email: boolean };
    recordingReady: { inApp: boolean; email: boolean };
    /** Occasional product news and tips. */
    productEmail: boolean;
  };
  playback: {
    quality: VideoQualityPreference;
    autoplayNext: boolean;
  };
  privacy: {
    /** Stop adding replays to "Recently watched". */
    historyPaused: boolean;
    /** Show the replays you liked on your channel page (always visible to you). */
    showLikes: boolean;
  };
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  notifications: {
    live: { inApp: true, email: false },
    newFollower: { inApp: true, email: false },
    recordingReady: { inApp: true, email: true },
    productEmail: false
  },
  playback: { quality: 'auto', autoplayNext: true },
  privacy: { historyPaused: false, showLikes: false }
};

/** Fills missing keys with defaults (stored JSON may be partial or older). */
export function mergePreferences(stored: unknown): UserPreferences {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<UserPreferences>;
  const n = (s.notifications ?? {}) as Partial<UserPreferences['notifications']>;
  const d = DEFAULT_PREFERENCES;
  return {
    notifications: {
      live: { ...d.notifications.live, ...(n.live ?? {}) },
      newFollower: { ...d.notifications.newFollower, ...(n.newFollower ?? {}) },
      recordingReady: { ...d.notifications.recordingReady, ...(n.recordingReady ?? {}) },
      productEmail: n.productEmail ?? d.notifications.productEmail
    },
    playback: { ...d.playback, ...(s.playback ?? {}) },
    privacy: { ...d.privacy, ...(s.privacy ?? {}) }
  };
}

/** One signed-in device (a refresh-token family). */
export interface SessionDTO {
  id: string;
  browser: string;
  os: string;
  device: 'desktop' | 'mobile' | 'tablet';
  /** Partially hidden, e.g. "203.0.113.x". */
  ip: string | null;
  createdAt: string;
  lastActiveAt: string;
  current: boolean;
}

export interface BlockedUserDTO {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  blockedAt: string;
}

/**
 * Auth Session Response
 */
export interface AuthResponse {
  user: SafeUser;
}

/**
 * Waitlist Entry Response
 */
export interface WaitlistEntry {
  id: string;
  email: string;
  status: string;
  source: string;
  createdAt: string;
}

export interface WaitlistResponse {
  entry: WaitlistEntry;
  alreadyRegistered?: boolean;
}

/**
 * Streams
 */
export type StreamStatus = 'OFFLINE' | 'STARTING' | 'LIVE' | 'ENDED';
export type StreamVisibility = 'PUBLIC' | 'UNLISTED' | 'PRIVATE';

export interface CategoryDTO {
  id: string;
  slug: string;
  name: string;
}

export interface StreamDTO {
  id: string;
  title: string;
  description: string | null;
  tags: string[];
  visibility: StreamVisibility;
  status: StreamStatus;
  category: CategoryDTO | null;
  creator: { id: string; username: string };
  /**
   * HLS manifest URL; only set while the stream is LIVE. Points at the multi-quality
   * ladder when it is ready, otherwise at the single-quality passthrough.
   */
  playbackUrl: string | null;
  /** Available qualities while LIVE, e.g. ["720p","480p","360p"], or ["source"]. */
  qualities: string[];
  /** Live preview image (refreshed every ~30 s); null unless LIVE. May 404 briefly after going live. */
  thumbnailUrl: string | null;
  /** Current concurrent viewers (0 unless LIVE). */
  viewerCount: number;
  /** Highest concurrent viewers during the latest broadcast. */
  peakViewers: number;
  /** LIVE, but the creator's connection dropped and the reconnect grace period is running. */
  reconnecting: boolean;
  /** LIVE, but the media server receives no video track (audio only): show a notice. */
  videoMissing: boolean;
  /**
   * Owner only (absent for everyone else): the publish session that currently owns the
   * broadcast, or "key" for an encoder. A Studio tab whose session differs was replaced.
   */
  publishSession?: string | null;
  /** The creator uploaded a custom thumbnail (thumbnailUrl then points at it). */
  hasCustomThumbnail: boolean;
  language: string | null;
  scheduledFor: string | null;
  isMature: boolean;
  recordReplay: boolean;
  paidPromotion: boolean;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StreamListResponse {
  streams: StreamDTO[];
  page: number;
  limit: number;
  total: number;
}

/** Public metadata about a creator's stream key (never the key itself). */
export interface StreamKeyInfo {
  exists: boolean;
  prefix: string | null;
  createdAt: string | null;
  rotatedAt: string | null;
}

/** Returned once, when a key is created or rotated. */
export interface StreamKeyIssued extends StreamKeyInfo {
  key: string;
}

/** Everything a publisher needs after "Go live". */
export interface GoLiveResponse {
  stream: StreamDTO;
  publish: {
    path: string;
    /** Short-lived token for browser (WHIP) publishing. */
    token: string;
    whipUrl: string;
    /** RTMP server URL for OBS; use the stream key (`?pass=<key>`) as the password. */
    rtmpUrl: string;
    /**
     * Browser publish session that owns this broadcast. Pass it back as `resume` when
     * reconnecting (or after a page reload). Null when arming for an encoder.
     */
    session: string | null;
  };
}

/**
 * Channels & follows
 */
export interface ChannelProfile {
  id: string;
  username: string;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  createdAt: string;
  followerCount: number;
  followingCount: number;
  /** Whether the signed-in viewer follows this channel (false when signed out). */
  isFollowing: boolean;
  /** When following: whether go-live notifications (the bell) are on. */
  notifyLive: boolean | null;
  isSelf: boolean;
  liveStream: StreamDTO | null;
  /** Public streams scheduled for the future, soonest first (up to 6). */
  upcoming: StreamDTO[];
  links: ProfileLink[];
  bannerUrl: string | null;
  /** Totals across the channel's public replays and broadcasts. */
  stats: { replays: number; totalViews: number; totalLikes: number; streamedSeconds: number };
  /** Categories the channel streams in most, most used first (up to 5). */
  topCategories: { slug: string; name: string; count: number }[];
  /** Whether the Liked tab can be shown to this viewer (owner, or the owner made it public). */
  likesVisible: boolean;
  /** The channel owner is StreamLine staff. */
  isStaff: boolean;
}

export interface FollowResult {
  following: boolean;
  followerCount: number;
}

export interface FollowingEntry {
  username: string;
  followedAt: string;
  /** Live notifications on for this channel (the bell). */
  notify: boolean;
  liveStream: { id: string; title: string } | null;
}

export interface ViewerHeartbeatResponse {
  /** Null when viewer counting is temporarily unavailable. */
  viewerCount: number | null;
}

/**
 * Chat & moderation (Phase 4)
 */
export type ChatRole = 'owner' | 'moderator' | 'admin' | 'vip' | 'viewer';

export interface ChatUser {
  id: string;
  username: string;
  role: ChatRole;
}

export interface ChatMessageDTO {
  id: string;
  streamId: string;
  user: ChatUser;
  body: string;
  createdAt: string;
  /** The author's first message in this channel (highlighted for moderators). */
  firstTime?: boolean;
}

/** 0 off, 1 low, 2 medium, 3 high. */
export type AutoModLevel = 0 | 1 | 2 | 3;

/** Rule categories used as the stated ground for restrictions and warnings. */
export const MOD_REASON_CATEGORIES = [
  'spam',
  'harassment',
  'hate',
  'sexual',
  'violence',
  'self_harm',
  'misinformation',
  'impersonation',
  'personal_info',
  'off_topic',
  'other'
] as const;
export type ModReasonCategory = (typeof MOD_REASON_CATEGORIES)[number];

export const MOD_REASON_LABELS: Record<ModReasonCategory, string> = {
  spam: 'Spam or scams',
  harassment: 'Harassment or bullying',
  hate: 'Hate speech',
  sexual: 'Sexual content',
  violence: 'Violence or threats',
  self_harm: 'Self-harm or suicide',
  misinformation: 'Harmful misinformation',
  impersonation: 'Impersonation',
  personal_info: 'Sharing personal information',
  off_topic: 'Disruptive or off-topic',
  other: 'Breaking the channel rules'
};

/** Human duration for restriction notices: "10 minutes", "1 day". */
export function formatModDuration(seconds: number): string {
  const units: [number, string][] = [
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
    [1, 'second']
  ];
  for (const [size, name] of units) {
    if (seconds >= size && seconds % size === 0) {
      const n = seconds / size;
      return `${n} ${name}${n === 1 ? '' : 's'}`;
    }
  }
  const m = Math.round(seconds / 60);
  return `${m} minute${m === 1 ? '' : 's'}`;
}

/**
 * Statement of reasons sent to a restricted user: what happened, the ground, how long,
 * and how to contest it.
 */
export function restrictionNotice(input: {
  channel: string;
  kind: 'timeout' | 'ban' | 'warning';
  seconds?: number | null;
  category?: ModReasonCategory | null;
  reason?: string | null;
}): { title: string; body: string } {
  const ground = MOD_REASON_LABELS[input.category ?? 'other'];
  const note = input.reason ? ` Moderator note: “${input.reason}”.` : '';
  if (input.kind === 'warning') {
    return {
      title: `You received a warning in @${input.channel}'s chat`,
      body: `Reason: ${ground}.${note} Acknowledge it in the chat to keep chatting.`
    };
  }
  if (input.kind === 'timeout') {
    return {
      title: `You were timed out for ${formatModDuration(input.seconds ?? 0)} in @${input.channel}'s chat`,
      body: `Reason: ${ground}.${note} You can chat again when the timeout ends.`
    };
  }
  return {
    title: `You were banned from @${input.channel}'s chat`,
    body: `Reason: ${ground}.${note} You can still watch. To appeal, open the channel's chat and choose “Request unban”.`
  };
}

/** Chat rules visible to everyone in the chat (blocked/allowed terms are not included). */
export interface ChatSettings {
  chatEnabled: boolean;
  slowModeSeconds: number;
  followersOnly: boolean;
  /** With followersOnly: minimum follow age in minutes (0 = any follower). */
  followersOnlyMinutes: number;
  /** Minimum account age in minutes (0 = none). */
  minAccountAgeMinutes: number;
  requireVerifiedEmail: boolean;
  uniqueChat: boolean;
  /** Seconds viewers' messages are held before they appear (0 = none). */
  chatDelaySeconds: number;
  blockLinks: boolean;
  autoModLevel: AutoModLevel;
  /** Shown before a viewer's first message; they must agree. */
  rules: string | null;
  shieldMode: boolean;
}

/** Full settings for the channel's moderators (includes term lists). */
export interface ChannelModSettings extends ChatSettings {
  blockedTerms: string[];
  allowedTerms: string[];
}

export interface ChatWarning {
  id: string;
  category: ModReasonCategory;
  reason: string | null;
  createdAt: string;
}

/** A message AutoMod held for review (moderators only). */
export interface HeldMessageDTO extends ChatMessageDTO {
  heldReason: string;
  /** Included in Studio's review queue. */
  streamTitle?: string;
}

/** What the signed-in (or anonymous) participant may do in a stream's chat. */
export interface ChatPermissions {
  signedIn: boolean;
  role: ChatRole | null;
  canModerate: boolean;
  /** Present when the user is banned or timed out; null `until` = permanent. */
  restriction: ChatRestriction | null;
  /** A warning the user must acknowledge before chatting. */
  warning: ChatWarning | null;
  /** Their latest unban request in this channel, if any. */
  unbanRequest: { status: UnbanRequestStatus; createdAt: string; resolution: string | null } | null;
}

export interface ChatRestriction {
  until: string | null;
  category?: ModReasonCategory | null;
  reason?: string | null;
}

export interface ChatJoinResult {
  streamId: string;
  channelId: string;
  channelUsername: string;
  history: ChatMessageDTO[];
  settings: ChatSettings;
  me: ChatPermissions;
  /** Messages awaiting review (only for moderators). */
  held?: HeldMessageDTO[];
}

export type ChatErrorCode =
  | 'UNAUTHENTICATED'
  | 'NOT_FOUND'
  | 'CHAT_CLOSED'
  | 'INVALID_MESSAGE'
  | 'RATE_LIMITED'
  | 'SLOW_MODE'
  | 'FOLLOWERS_ONLY'
  | 'LINKS_BLOCKED'
  | 'CHAT_DISABLED'
  | 'ACCOUNT_TOO_NEW'
  | 'EMAIL_UNVERIFIED'
  | 'DUPLICATE_MESSAGE'
  | 'BLOCKED_TERM'
  | 'WARNED'
  | 'BANNED'
  | 'TIMED_OUT'
  | 'FORBIDDEN'
  | 'INTERNAL_ERROR';

export interface ChatAck<T = undefined> {
  ok: boolean;
  data?: T;
  error?: { code: ChatErrorCode; message: string; retryAfterMs?: number };
}

/** Socket.IO events: client -> server */
export interface ChatClientEvents {
  'chat:join': (p: { streamId: string }, ack: (r: ChatAck<ChatJoinResult>) => void) => void;
  'chat:leave': (p: { streamId: string }) => void;
  /** `held: true` when AutoMod held the message for review. */
  'chat:send': (
    p: { streamId: string; body: string },
    ack: (r: ChatAck<{ held?: boolean; delayedMs?: number }>) => void
  ) => void;
  'chat:ack-warning': (p: { streamId: string }, ack: (r: ChatAck) => void) => void;
  'mod:delete': (p: { messageId: string }, ack: (r: ChatAck) => void) => void;
  'mod:timeout': (p: ModActionPayload & { seconds: number }, ack: (r: ChatAck) => void) => void;
  'mod:ban': (p: ModActionPayload, ack: (r: ChatAck) => void) => void;
  'mod:warn': (p: ModActionPayload, ack: (r: ChatAck) => void) => void;
  'mod:review': (p: { messageId: string; approve: boolean }, ack: (r: ChatAck) => void) => void;
}

export interface ModActionPayload {
  streamId: string;
  userId: string;
  category?: ModReasonCategory;
  reason?: string;
}

/** Socket.IO events: server -> client */
export interface ChatServerEvents {
  'chat:message': (m: ChatMessageDTO) => void;
  'chat:deleted': (p: { messageId: string }) => void;
  /** All messages from a user were removed (timeout/ban). */
  'chat:user-cleared': (p: { userId: string }) => void;
  'chat:settings': (p: { channelId: string; settings: ChatSettings }) => void;
  /** A new notification for the signed-in user (see NotificationDTO). */
  'notification:new': (n: NotificationPushEvent['notification']) => void;
  /** Sent only to the affected user: banned/timed out (`restriction`) or lifted (null). */
  'chat:restriction': (p: { channelId: string; restriction: ChatRestriction | null }) => void;
  /** Sent only to the warned user. */
  'chat:warning': (p: { channelId: string; warning: ChatWarning | null }) => void;
  /** Moderators only: a message was held for review / a held message was resolved. */
  'chat:held': (m: HeldMessageDTO) => void;
  'chat:held-resolved': (p: { messageId: string; approved: boolean }) => void;
}

export interface ModeratorEntry {
  username: string;
  addedAt: string;
}

export interface BanEntry {
  username: string;
  expiresAt: string | null;
  reason: string | null;
  category: ModReasonCategory | null;
  createdAt: string;
  createdBy: string | null;
}

export type UnbanRequestStatus = 'PENDING' | 'APPROVED' | 'DENIED';

export interface UnbanRequestDTO {
  id: string;
  username: string;
  message: string;
  status: UnbanRequestStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolution: string | null;
  /** The ban being appealed (null if it was lifted or expired meanwhile). */
  ban: { category: ModReasonCategory | null; reason: string | null; createdAt: string } | null;
}

export type ModActionType =
  | 'MESSAGE_DELETED'
  | 'TIMEOUT'
  | 'BAN'
  | 'UNBAN'
  | 'WARN'
  | 'WARNING_ACKNOWLEDGED'
  | 'HELD_APPROVED'
  | 'HELD_DENIED'
  | 'SETTINGS_UPDATED'
  | 'SHIELD_ON'
  | 'SHIELD_OFF'
  | 'MOD_ADDED'
  | 'MOD_REMOVED'
  | 'VIP_ADDED'
  | 'VIP_REMOVED'
  | 'UNBAN_REQUEST_APPROVED'
  | 'UNBAN_REQUEST_DENIED'
  | 'NOTE_ADDED';

export interface ModActionDTO {
  id: string;
  action: ModActionType;
  actor: string | null;
  target: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface ModLogPage {
  actions: ModActionDTO[];
  /** Pass as `before` to load older entries; null when there are none. */
  nextCursor: string | null;
}

/** A channel the signed-in user can moderate. */
export interface ModerableChannel {
  id: string;
  username: string;
  displayName: string | null;
  role: 'owner' | 'moderator';
}

export interface ModOverview {
  /** Last 7 days. */
  week: {
    messages: number;
    removed: number;
    held: number;
    approved: number;
    timeouts: number;
    bans: number;
    warnings: number;
  };
  activeBans: number;
  activeTimeouts: number;
  pendingHeld: number;
  pendingUnbanRequests: number;
  moderators: number;
  vips: number;
  live: { id: string; title: string } | null;
}

export interface ModUserNote {
  id: string;
  author: string | null;
  body: string;
  createdAt: string;
}

/** Everything moderators see about one viewer in their channel (the "user card"). */
export interface ModUserCard {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  accountCreatedAt: string;
  emailVerified: boolean;
  role: ChatRole;
  followedAt: string | null;
  messageCount: number;
  firstMessageAt: string | null;
  recentMessages: {
    id: string;
    body: string;
    createdAt: string;
    deleted: boolean;
    held: boolean;
    streamTitle: string;
  }[];
  restriction: (ChatRestriction & { createdAt: string; createdBy: string | null }) | null;
  counts: { timeouts: number; bans: number; warnings: number; deleted: number };
  history: ModActionDTO[];
  notes: ModUserNote[];
}

/** Redis pub/sub channel for chat moderation events (apps/api -> services/realtime). */
export const CHAT_EVENTS_CHANNEL = 'streamline:chat-events';

export type ChatBusEvent =
  | { type: 'settings'; channelId: string }
  | { type: 'moderators'; channelId: string }
  | { type: 'warning'; channelId: string; userId: string }
  | { type: 'held-resolved'; streamId: string; messageId: string; approved: boolean }
  | { type: 'message-deleted'; streamId: string; messageId: string }
  /** Platform suspension: disconnect the user's sockets (they reconnect as a guest). */
  | { type: 'user-suspended'; userId: string }
  | {
      type: 'restriction';
      channelId: string;
      userId: string;
      /** ISO date for a timeout, null for a permanent ban, absent when lifted. */
      until?: string | null;
      /** Remove the user's messages from open chats. */
      clear?: boolean;
      category?: ModReasonCategory | null;
      reason?: string | null;
    };

/**
 * Recordings / VOD (Phase 5)
 */
export type RecordingStatus = 'RECORDING' | 'READY' | 'FAILED';

export interface RecordingDTO {
  id: string;
  streamId: string;
  title: string;
  category: CategoryDTO | null;
  creator: { id: string; username: string };
  status: RecordingStatus;
  published: boolean;
  renditions: string[];
  durationSeconds: number;
  sizeBytes: number;
  startedAt: string;
  endedAt: string | null;
  /** HLS master playlist; set only when READY. */
  playbackUrl: string | null;
  /** Cover image captured during the broadcast (may not exist for very short ones). */
  thumbnailUrl: string | null;
  /** Age-restricted (18+) — from the stream's settings. */
  isMature: boolean;
  /** Contains paid promotion — from the stream's settings. */
  paidPromotion: boolean;
  description: string | null;
  tags: string[];
  language: string | null;
  viewCount: number;
  likeCount: number;
  /** Highest concurrent live viewers during the broadcast. */
  peakViewers: number;
}

/** The signed-in viewer's relationship with a replay. */
export interface RecordingViewerState {
  liked: boolean;
  /** Where they stopped last time (seconds), or null. */
  resumeAt: number | null;
}

/** A chat message replayed alongside a recording. */
export interface ChatReplayMessage {
  id: string;
  /** Seconds from the start of the recording. */
  offsetSeconds: number;
  user: { id: string; username: string; role: ChatRole };
  body: string;
}

export interface ChatReplayPage {
  messages: ChatReplayMessage[];
  /** Pass as `from` to load the next messages; null when there are no more. */
  nextFrom: number | null;
  /** Messages in the whole replay. */
  total: number;
}

export interface RecordingListResponse {
  recordings: RecordingDTO[];
  total: number;
}

/**
 * Analytics (Phase 5)
 */
export type AnalyticsRange = '7d' | '30d' | 'all';

export interface AnalyticsTotals {
  broadcasts: number;
  liveMinutes: number;
  peakViewers: number;
  /** Sum over live minutes of the average concurrent viewers in that minute. */
  viewerMinutes: number;
  uniqueViewers: number;
  /** viewerMinutes / uniqueViewers, in minutes (0 when no viewers). */
  avgWatchMinutes: number;
  chatMessages: number;
  chatters: number;
  newFollowers: number;
  reconnects: number;
}

export interface AnalyticsDayPoint {
  date: string; // YYYY-MM-DD (UTC)
  viewerMinutes: number;
  peakViewers: number;
  chatMessages: number;
  newFollowers: number;
}

export interface AnalyticsStreamRow {
  streamId: string;
  title: string;
  lastLiveAt: string | null;
  liveMinutes: number;
  peakViewers: number;
  viewerMinutes: number;
  chatMessages: number;
}

export interface AnalyticsOverview {
  range: AnalyticsRange;
  totals: AnalyticsTotals;
  days: AnalyticsDayPoint[];
  streams: AnalyticsStreamRow[];
}

export interface AnalyticsMinutePoint {
  minute: string; // ISO
  viewersAvg: number;
  viewersMax: number;
  chatMessages: number;
  reconnects: number;
}

export interface StreamAnalytics {
  streamId: string;
  title: string;
  totals: AnalyticsTotals;
  minutes: AnalyticsMinutePoint[];
}

/**
 * Notifications (Phase 5)
 */
export type NotificationType =
  | 'LIVE'
  | 'NEW_FOLLOWER'
  | 'RECORDING_READY'
  | 'CHAT_RESTRICTION'
  | 'CHAT_WARNING'
  | 'UNBAN_REQUEST'
  | 'UNBAN_RESOLVED'
  | 'PLATFORM_ACTION';

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  actor: { username: string } | null;
  streamId: string | null;
  recordingId: string | null;
  title: string | null;
  body: string | null;
  createdAt: string;
  read: boolean;
}

export interface NotificationListResponse {
  notifications: NotificationDTO[];
  unread: number;
}

/** Redis pub/sub channel used by the API to push notifications through the realtime service. */
export const NOTIFICATIONS_CHANNEL = 'streamline:notifications';

export interface NotificationPushEvent {
  userIds: string[];
  notification: Omit<NotificationDTO, 'id' | 'read'> & { id?: string };
}

/**
 * Reports & admin (launch blockers)
 */
export const REPORT_REASONS = [
  'spam',
  'harassment',
  'hate',
  'sexual',
  'violence',
  'self_harm',
  'other'
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export type ReportTargetType = 'STREAM' | 'MESSAGE' | 'USER';

export interface ReportDTO {
  id: string;
  targetType: ReportTargetType;
  reason: string;
  details: string | null;
  excerpt: string | null;
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
  reporter: { username: string };
  targetUser: { id: string; username: string; suspended: boolean };
  stream: { id: string; title: string; status: StreamStatus } | null;
  messageId: string | null;
  createdAt: string;
  priority: ReportPriority;
  assignedTo: string | null;
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  /** Open reports against the same user (including this one). */
  openOnTarget: number;
}

export type ReportPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export interface ReportPage {
  reports: ReportDTO[];
  total: number;
  counts: { OPEN: number; RESOLVED: number; DISMISSED: number; mine: number; urgent: number };
}

/** Grounds for platform actions (suspensions, force-ended streams). */
export const PLATFORM_REASON_CATEGORIES = [
  'spam',
  'harassment',
  'hate',
  'sexual',
  'violence',
  'self_harm',
  'child_safety',
  'illegal',
  'copyright',
  'impersonation',
  'ban_evasion',
  'underage',
  'misinformation',
  'other'
] as const;
export type PlatformReasonCategory = (typeof PLATFORM_REASON_CATEGORIES)[number];

export const PLATFORM_REASON_LABELS: Record<PlatformReasonCategory, string> = {
  spam: 'Spam, scams or fake engagement',
  harassment: 'Harassment or bullying',
  hate: 'Hate speech',
  sexual: 'Sexual content or nudity',
  violence: 'Violence or threats',
  self_harm: 'Self-harm or suicide',
  child_safety: 'Child safety',
  illegal: 'Illegal content or activity',
  copyright: 'Copyright infringement',
  impersonation: 'Impersonation',
  ban_evasion: 'Evading a previous suspension',
  underage: 'Under the minimum age',
  misinformation: 'Harmful misinformation',
  other: 'Breaking the Terms of Service'
};

/** Statement of reasons for a platform action (sent by email / notification). */
export function platformActionNotice(input: {
  kind: 'suspension' | 'stream_end' | 'unsuspend' | 'appeal_approved' | 'appeal_denied';
  category?: PlatformReasonCategory | null;
  reason?: string | null;
  until?: string | null;
  streamTitle?: string;
  resolution?: string | null;
}): { title: string; body: string } {
  const ground = PLATFORM_REASON_LABELS[input.category ?? 'other'];
  const note = input.reason ? ` Note from the StreamLine team: “${input.reason}”.` : '';
  switch (input.kind) {
    case 'suspension':
      return {
        title: input.until
          ? `Your StreamLine account is suspended until ${new Date(input.until).toUTCString()}`
          : 'Your StreamLine account is suspended',
        body: `Reason: ${ground}.${note} While suspended you can't sign in, stream or chat. If you think this is a mistake, sign in to see the details and request a review.`
      };
    case 'stream_end':
      return {
        title: `Your stream “${input.streamTitle ?? ''}” was ended by StreamLine`,
        body: `Reason: ${ground}.${note} Reply to this message through Settings → Help if you think this is a mistake.`
      };
    case 'unsuspend':
      return {
        title: 'Your StreamLine account has been restored',
        body: 'You can sign in, stream and chat again.'
      };
    case 'appeal_approved':
      return {
        title: 'Your appeal was approved',
        body: `Your account has been restored.${input.resolution ? ` Note: “${input.resolution}”.` : ''}`
      };
    case 'appeal_denied':
      return {
        title: 'Your appeal was reviewed',
        body: `The suspension stays in place.${input.resolution ? ` Note: “${input.resolution}”.` : ''} You may contact us at the address in our Terms if you disagree.`
      };
  }
}

export interface AdminOverview {
  users: number;
  suspendedUsers: number;
  liveStreams: number;
  openReports: number;
  recordings: number;
  signupsLast7Days: number;
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: UserRole;
  emailVerified: boolean;
  suspended: boolean;
  suspendedUntil: string | null;
  streams: number;
  followers: number;
  openReports: number;
  live: boolean;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface AdminUserPage {
  users: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminAuditEntryLite {
  id: string;
  actorName: string;
  action: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

/** The "360°" view of one account for staff. */
export interface AdminUserDetail extends AdminUser {
  bio: string | null;
  termsAcceptedAt: string | null;
  suspension: {
    at: string;
    until: string | null;
    category: PlatformReasonCategory | null;
    reason: string | null;
    by: string | null;
  } | null;
  activeSessions: number;
  stats: {
    streams: number;
    recordings: number;
    followers: number;
    following: number;
    messages: number;
    reportsAgainst: number;
    reportsFiled: number;
    channelBans: number;
    channelTimeouts: number;
  };
  liveStream: { id: string; title: string } | null;
  recentStreams: { id: string; title: string; status: StreamStatus; createdAt: string }[];
  reports: ReportDTO[];
  appeals: AccountAppealDTO[];
  history: AdminAuditEntryLite[];
}

export type AccountAppealStatus = 'PENDING' | 'APPROVED' | 'DENIED';

export interface AccountAppealDTO {
  id: string;
  user: { id: string; username: string; suspended: boolean };
  message: string;
  status: AccountAppealStatus;
  suspension: {
    category: PlatformReasonCategory | null;
    reason: string | null;
    at: string | null;
    until: string | null;
  } | null;
  resolvedBy: string | null;
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** What a suspended user sees after entering correct credentials. */
export interface SuspensionInfo {
  category: PlatformReasonCategory | null;
  reason: string | null;
  since: string | null;
  until: string | null;
  appeal: { status: AccountAppealStatus; createdAt: string; resolution: string | null } | null;
}

export interface AdminDashboard {
  totals: {
    users: number;
    creators: number;
    suspended: number;
    recordings: number;
    streamsAllTime: number;
  };
  live: {
    streams: number;
    viewers: number;
    top: { id: string; title: string; creator: string; viewers: number }[];
  };
  queue: {
    openReports: number;
    urgent: number;
    high: number;
    unassigned: number;
    oldestOpenAt: string | null;
    pendingAppeals: number;
    pendingChannelAppeals: number;
  };
  /** Daily counts for the last 30 days, oldest first. */
  series: { date: string; signups: number; streams: number; reports: number; messages: number }[];
  /** This week vs the week before. */
  deltas: { signups: [number, number]; streams: [number, number]; reports: [number, number] };
  topReasons: { reason: string; count: number }[];
  health: {
    database: { ok: boolean; ms: number };
    redis: { ok: boolean; ms: number | null };
    realtime: { ok: boolean; ms: number | null };
    api: { uptimeSeconds: number; version: string; environment: string };
  };
  recentActivity: AdminAuditEntryLite[];
  settings: { signupsEnabled: boolean; maintenanceMode: boolean; announcement: boolean };
}

export type AnnouncementTone = 'info' | 'warning' | 'critical';

export interface PlatformSettingsDTO {
  signupsEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string | null;
  announcement: string | null;
  announcementTone: AnnouncementTone;
  announcementLink: string | null;
  announcementUntil: string | null;
  operatorName: string | null;
  contactEmail: string | null;
  legalEmail: string | null;
  grievanceOfficer: string | null;
  grievanceEmail: string | null;
  minimumAge: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** Public, unauthenticated subset used by every page (banner, maintenance, legal pages). */
export interface PlatformStatus {
  signupsEnabled: boolean;
  maintenance: { enabled: boolean; message: string | null };
  announcement: { text: string; tone: AnnouncementTone; link: string | null } | null;
  legal: {
    operatorName: string;
    contactEmail: string | null;
    legalEmail: string | null;
    grievanceOfficer: string | null;
    grievanceEmail: string | null;
    minimumAge: number;
  };
}

/**
 * Staff management & audit log (super admin)
 */
export interface StaffMember {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: StaffRole;
  createdAt: string;
}

export interface StaffInviteDTO {
  id: string;
  email: string;
  role: StaffRole;
  invitedBy: string | null;
  createdAt: string;
}

export interface StaffListResponse {
  members: StaffMember[];
  invites: StaffInviteDTO[];
}

export interface AuditPage {
  entries: AuditEntryDTO[];
  nextCursor: string | null;
  actions: string[];
}

export interface AuditEntryDTO {
  id: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string | null;
  targetLabel: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminCategoryDTO {
  id: string;
  slug: string;
  name: string;
  streams: number;
  createdAt: string;
}
