import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load environment variables from repository root .env if not already set
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config(); // fallback to cwd .env

export interface AppConfig {
  port: number;
  frontendUrl: string;
  jwt: {
    secret: string;
    issuer: string;
    audience: string;
    expiresIn: string;
  };
  refreshToken: {
    expiresDays: number;
  };
  redisUrl: string;
  mail: {
    /** smtp://user:pass@host:port (Mailpit locally). Empty = log emails instead of sending. */
    smtpUrl: string;
    from: string;
  };
  s3: {
    endpoint: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucket: string;
  };
  viewers: {
    /** A viewer counts as watching if they sent a heartbeat within this window. */
    windowMs: number;
  };
  media: {
    apiUrl: string;
    hlsOriginUrl: string;
    hlsUrl: string;
    /** Shared with the HLS origin (nginx secure_link) and the transcoder (thumbnail names). */
    hlsSigningSecret: string;
    webrtcUrl: string;
    rtmpUrl: string;
    authSecret: string;
    disconnectGraceMs: number;
    syncIntervalMs: number;
  };
  cookie: {
    secure: boolean;
    sameSite: 'lax' | 'strict' | 'none';
    /** Path of the refresh cookie: `${API_PUBLIC_PATH}/auth` (the API may sit behind /api). */
    refreshPath: string;
  };
  /**
   * Express `trust proxy`: which hops may set X-Forwarded-For. Client IPs (rate limits,
   * session list) come from `req.ip`, which only honours the header from these addresses.
   */
  trustProxy: boolean | number | string;
}

/**
 * TRUST_PROXY: "false" (direct connections only), "true" (any; never on a public port),
 * a hop count ("1"), or addresses/subnets, e.g. "loopback, uniquelocal" or "10.0.0.0/8".
 * Default: loopback, link-local and private networks, where Caddy, the LAN edge or a
 * platform's load balancer sit. A client on the internet can then not spoof its IP.
 */
function parseTrustProxy(value: string | undefined): boolean | number | string {
  const v = (value ?? '').trim();
  if (!v) return 'loopback, linklocal, uniquelocal';
  if (v === 'true' || v === 'false') return v === 'true';
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

const jwtSecret =
  process.env.JWT_SECRET ||
  'streamline_dev_secret_key_needs_to_be_at_least_32_characters_long_min_256_bits';

if (
  process.env.NODE_ENV === 'production' &&
  (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
) {
  throw new Error('FATAL: JWT_SECRET must be set and be at least 32 characters in production');
}

const mediaAuthSecret = process.env.MEDIA_AUTH_SECRET || 'streamline_dev_media_secret';
if (process.env.NODE_ENV === 'production' && !process.env.MEDIA_AUTH_SECRET) {
  throw new Error('FATAL: MEDIA_AUTH_SECRET must be set in production');
}

const hlsSigningSecret = process.env.HLS_SIGNING_SECRET || 'streamline_dev_hls_signing_secret';
if (process.env.NODE_ENV === 'production' && !process.env.HLS_SIGNING_SECRET) {
  throw new Error('FATAL: HLS_SIGNING_SECRET must be set in production');
}

export const config: AppConfig = {
  port: Number(process.env.API_PORT || process.env.PORT || 4000),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  jwt: {
    secret: jwtSecret,
    issuer: process.env.JWT_ISSUER || 'streamline',
    audience: process.env.JWT_AUDIENCE || 'streamline-app',
    expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || '10m'
  },
  refreshToken: {
    expiresDays: Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS || 30)
  },
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  mail: {
    smtpUrl: process.env.SMTP_URL ?? '',
    from: process.env.MAIL_FROM || 'StreamLine <no-reply@streamline.local>'
  },
  s3: {
    endpoint: process.env.S3_ENDPOINT || 'http://localhost:9000',
    region: process.env.S3_REGION || 'us-east-1',
    accessKeyId: process.env.S3_ACCESS_KEY || 'minioadmin',
    secretAccessKey: process.env.S3_SECRET_KEY || 'minioadmin',
    bucket: process.env.S3_BUCKET_NAME || 'streamline-media'
  },
  viewers: {
    windowMs: Number(process.env.VIEWER_WINDOW_MS || 30000)
  },
  media: {
    apiUrl: process.env.MEDIAMTX_API_URL || 'http://localhost:9997',
    hlsOriginUrl: process.env.HLS_ORIGIN_URL || 'http://localhost:8080',
    hlsUrl: process.env.MEDIAMTX_HLS_URL || 'http://localhost:8888',
    hlsSigningSecret,
    webrtcUrl: process.env.MEDIAMTX_WEBRTC_URL || 'http://localhost:8889',
    rtmpUrl: process.env.MEDIAMTX_RTMP_URL || 'rtmp://localhost:1935',
    authSecret: mediaAuthSecret,
    disconnectGraceMs: Number(process.env.STREAM_DISCONNECT_GRACE_MS || 15000),
    syncIntervalMs: Number(process.env.MEDIA_SYNC_INTERVAL_MS || 2000)
  },
  cookie: {
    secure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
    sameSite: (process.env.COOKIE_SAME_SITE as 'lax' | 'strict' | 'none') || 'lax',
    refreshPath: `${(process.env.API_PUBLIC_PATH || '').replace(/\/+$/, '')}/auth`
  },
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY)
};
