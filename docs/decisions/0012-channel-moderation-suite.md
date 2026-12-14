# ADR-0012: Channel moderation suite (AutoMod, review queue, reasons, appeals, mod log)

- **Status:** Accepted
- **Date:** 2026-12-14

## Context

Channel moderation offered slow mode, followers-only, link blocking, moderators, bans and
timeouts. Creators asked for the tools YouTube Live and Twitch offer. Laws such as the EU DSA
(Art. 17 statement of reasons, Art. 20 complaint handling) also expect users to be told why
they were restricted and to be able to contest it. See `docs/product/MODERATION.md` for the
research.

## Decision

- **Settings:** extend `channel_chat_settings` instead of adding a rules table. New columns:
  - chat on/off; follow-age, account-age and verified-email requirements;
  - unique chat; chat delay; AutoMod level; blocked and allowed terms (`text[]`);
  - rules text; Shield Mode plus a JSON snapshot.

  The realtime service caches them per channel, as before. Viewers receive only the public
  part (`ChatSettings`); the term lists stay private (`ChannelModSettings`).

- **AutoMod** runs in the realtime service with the `obscenity` library (MIT, no network
  calls). It handles leetspeak, look-alike characters and spacing tricks.
  - Its English dataset is grouped into hate, sexual and profanity levels, plus our own
    hostility patterns (threats, self-harm encouragement) and spam patterns (caps, floods).
  - Flagged messages are **held, not rejected**. They are written straight to
    `chat_messages` with `held = true` and `held_reason`, shown only to moderators (the
    `mods:<streamId>` socket room), and approved or denied in chat or Studio.
  - Nothing is auto-banned: a human decides.
- **Blocked terms** reject the message (the sender is told). They use whole-word matching with
  `*` wildcards on both the raw and the look-alike-folded text. Whole-word matching avoids the
  "Scunthorpe problem"; creators can add `*` to catch variants.
- **Trust levels:** owner, then moderator / staff, then **VIP** (new `channel_vips` table),
  then viewer. VIPs bypass filters but can't moderate. Moderators can't act on moderators,
  staff or the owner.
- **Moderators in Studio:** every `/moderation` route takes `?channel=<username>`.
  - `ModerationService.context()` resolves the channel and the actor's role.
  - Owner-only: settings, moderators, VIPs.
  - Moderators can review, warn, time out, ban, unban, answer appeals, keep notes, read the
    log and raise Shield Mode.
- **Reasons and notices:**
  - Bans, timeouts and warnings require a category (`MOD_REASON_CATEGORIES`) and allow an
    optional note.
  - `restrictionNotice()` in `@streamline/types` writes the user-facing text, used by both
    the API and the realtime service.
  - The text goes out as a notification (new `body` column; types `CHAT_RESTRICTION`,
    `CHAT_WARNING`, `UNBAN_REQUEST`, `UNBAN_RESOLVED`).
- **Warnings** (`channel_warnings`) block chatting until the user acknowledges them.
- **Unban requests** (`channel_unban_requests`):
  - Only permanent bans can be appealed; timeouts end on their own.
  - One pending request per user.
  - After a denial, the user waits 7 days, unless a newer ban was issued.
- **Moderation log** (`channel_mod_actions`): append-only rows (actor, action, target, JSON
  details), written by both the API and the realtime service. It feeds the activity log, the
  user cards and the 7-day stats.
- **Shield Mode:**
  - Applies a fixed strict preset and saves the previous values in `shield_snapshot`.
  - Turning it off restores them.
  - Changes made while it is on are overwritten for the preset fields.
- **Chat delay:** the sender and moderators get the message immediately; everyone else after
  the delay, unless it was deleted meanwhile. Clients de-duplicate by message id.

## Alternatives considered

- **ML toxicity API** (Perspective, OpenAI moderation): better recall, but adds a third-party
  data transfer, latency and cost for every message. Deferred; AutoMod's interface allows
  swapping it in later.
- **Hand-written word lists:** harder to keep evasion-proof. `obscenity` already solves
  leetspeak and confusables.
- **A generic rules engine / per-rule table:** more flexible, but nothing needs it yet.
- **Reusing the admin `audit_logs` for channel actions:** that log is staff-only and
  platform-wide. Channel logs must be visible to the channel's moderators, so they live in a
  separate table.

## Consequences

- One migration (`20261214120000_channel_moderation`); `prisma migrate deploy` is needed when
  deploying.
- Held messages are stored right away (not batched); this is rare by design.
- Moderation rows are deleted with the user or channel (cascade). A retention job is still
  to do (see MODERATION.md §4).
- Platform-level duties (DMCA, CSAM reporting, platform appeals, transparency reports, legal
  pages) are **not** covered here. They are listed as next steps.
