# ADR-0009: Signed live playback and private-stream protection

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

Private streams were hidden by the API, but their media wasn't. Anyone who knew the
username could fetch:

- the ladder at `/hls/<username>/master.m3u8`
- the MediaMTX passthrough at `/live/<username>/index.m3u8`, or a WebRTC read
- the live thumbnail at `/img/thumbnails/<username>.jpg`

The HLS origin can't ask the API about every segment request, because that path has to
stay cheap.

## Decision

1. **Signed origin links.**
   - The API issues `/hls/<expires>/<sig>/<username>/master.m3u8`, where
     `sig = base64url(md5("<expires>/<username> <HLS_SIGNING_SECRET>"))`.
   - nginx checks the signature with the built-in `secure_link` module. A bad signature
     returns 403 and an expired link returns 410. Valid requests are rewritten internally
     to `/srv/hls/<username>/…`.
   - The signature covers the channel directory, so the relative variant playlists and
     segments inherit it.
   - Links expire on hour boundaries and stay valid for 6–7 hours. The URL changes at most
     once an hour.
   - The player only restarts when the stream changes, not when the signature rotates.
     A 403 or 410 reloads it with the latest link.
   - All live streams use signed links, so there is a single path. This also makes
     long-term hotlinking harder.
2. **MediaMTX reads go through the API.**
   - `read` is no longer excluded from HTTP auth.
   - RTSP is always allowed, because it is only reachable inside the Docker network (the
     transcoder uses it).
   - HLS and WebRTC reads are refused while the channel's current broadcast is PRIVATE.
     The result is cached for 10 s per channel.
   - Private streams never advertise the passthrough. They wait for the signed ladder.
3. **Unguessable live thumbnails.** The key is
   `thumbnails/live-<username>-<hmac20>.jpg`, using HMAC-SHA256 with the same secret. The
   API and the transcoder compute it the same way, and a test vector in each package
   checks that.

## Alternatives considered

- **`auth_request` to the API for every HLS request:** puts the API on the hot path for
  every segment.
- **Signed query strings:** relative URLs inside playlists drop the query string, so every
  playlist would have to be rewritten.
- **Secret per-stream directories written by the transcoder:** the transcoder would need to
  know each stream's visibility, and the path would change whenever the visibility
  changed.

## Consequences

- A new required production secret: `HLS_SIGNING_SECRET`. It is shared by the API, the
  transcoder and nginx (`hls-origin.conf.template`, rendered by envsubst).
- MD5 here protects a URL with a short lifetime, not data at rest. This is the standard
  `secure_link` construction.
- Anyone holding a link can share it until it expires (up to 7 hours). That is acceptable
  for "private" meaning unlisted to the owner, not DRM.
- Recordings of private streams are already hidden by the API, and their paths use
  unguessable UUIDs, so they are left as they are.
