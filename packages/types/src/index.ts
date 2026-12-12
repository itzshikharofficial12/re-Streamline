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
export interface SafeUser {
  id: string;
  email: string;
  username: string;
  createdAt: string;
  updatedAt: string;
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
  /** Current concurrent viewers (0 unless LIVE). */
  viewerCount: number;
  /** Highest concurrent viewers during the latest broadcast. */
  peakViewers: number;
  /** LIVE, but the creator's connection dropped and the reconnect grace period is running. */
  reconnecting: boolean;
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
  };
}

/**
 * Channels & follows
 */
export interface ChannelProfile {
  id: string;
  username: string;
  createdAt: string;
  followerCount: number;
  followingCount: number;
  /** Whether the signed-in viewer follows this channel (false when signed out). */
  isFollowing: boolean;
  isSelf: boolean;
  liveStream: StreamDTO | null;
}

export interface FollowResult {
  following: boolean;
  followerCount: number;
}

export interface FollowingEntry {
  username: string;
  followedAt: string;
  liveStream: { id: string; title: string } | null;
}

export interface ViewerHeartbeatResponse {
  /** Null when viewer counting is temporarily unavailable. */
  viewerCount: number | null;
}
