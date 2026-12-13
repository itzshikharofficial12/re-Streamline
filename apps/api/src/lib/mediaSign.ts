import crypto from 'node:crypto';
import { config } from '../config/env.js';

/** Live playback links stay valid for 6–7 hours and change at most once an hour. */
const BUCKET_S = 3600;
const VALID_BUCKETS = 7;

/**
 * Signs a channel's live HLS directory for the origin's nginx `secure_link`:
 * `/hls/<expires>/<sig>/<username>/master.m3u8`. The signature covers the whole
 * directory, so the relative variant playlists and segments inherit it.
 * sig = base64url(md5("<expires>/<username> <secret>")).
 */
export function signedLivePath(username: string, nowMs = Date.now()): string {
  const expires = (Math.floor(nowMs / 1000 / BUCKET_S) + VALID_BUCKETS) * BUCKET_S;
  const sig = crypto
    .createHash('md5')
    .update(`${expires}/${username} ${config.media.hlsSigningSecret}`)
    .digest('base64url');
  return `/hls/${expires}/${sig}/${username}`;
}

/**
 * Object key of a channel's live thumbnail. It includes an HMAC so the URL cannot be
 * guessed from the username (private streams must not leak preview frames). The
 * transcoder computes the same key (services/media/transcoder/src/thumbnails.ts).
 */
export function liveThumbnailKey(username: string): string {
  const mac = crypto
    .createHmac('sha256', config.media.hlsSigningSecret)
    .update(`thumb:${username}`)
    .digest('hex')
    .slice(0, 20);
  return `thumbnails/live-${username}-${mac}.jpg`;
}
