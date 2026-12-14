# ADR-0013: Admin console v2: triage, reasons and appeals for platform actions, platform settings

- **Status:** Accepted
- **Date:** 2026-12-15

## Context

The admin console had overview cards, a flat report list, a user search, live streams,
categories, staff and an audit log. Suspensions and force-ended streams had no stated reason,
users were not told anything, and suspended users had no way to contest a decision. The EU DSA
(Art. 17 statement of reasons, Art. 20 complaint handling, Art. 11–12 points of contact,
Art. 14 terms) and similar laws expect all of these (see `docs/product/MODERATION.md`). There
was also no way to pause sign-ups, run in maintenance or announce something to everyone.

## Decision

- **Statement of reasons for platform actions.**
  - Suspensions require a category (`PLATFORM_REASON_CATEGORIES`) and allow an optional note
    and an optional duration (1 h to 1 year). The user's row stores
    `suspended_until / suspension_category / suspension_reason / suspended_by_id`.
  - Force-ending a stream requires a category too.
  - The affected user is emailed and notified (`PLATFORM_ACTION`), using
    `platformActionNotice()` from `@streamline/types`.
- **Temporary suspensions expire by themselves.** `isSuspended()` treats a passed
  `suspended_until` as active-no-more everywhere (auth middleware, optional auth). The fields
  are cleared at the next sign-in. No cron job is needed.
- **Suspended users see why and can appeal.**
  - After a correct password, login returns `403 ACCOUNT_SUSPENDED` with the details. With a
    wrong password it stays a generic 401, so nothing leaks.
  - `POST /auth/suspension` and `POST /auth/suspension/appeal` (email + password) let the
    user read the reason and file one appeal per suspension (`account_appeals`).
  - Staff resolve appeals in the console. Approving one unsuspends the account. The user is
    emailed either way.
- **Report triage.**
  - Reports get a `priority`: the starting level comes from the reason (self-harm → urgent;
    violence, hate, sexual → high; spam → low). A third open report against the same account
    raises its open reports to high.
  - Reports also get an assignee (claim / unclaim) and a resolution note.
  - The queue supports filters, sorting, pages, bulk resolve and dismiss, removing a reported
    message platform-wide (a new `message-deleted` bus event updates open chats), ending a
    live stream and suspending from a report.
- **The 360° user view** (`GET /admin/users/:id`) gathers: account and verification, terms
  acceptance, sessions, the suspension, stats, reports, recent streams, appeals and the staff
  actions taken (from the audit log). Further actions on it: sign out everywhere and verify
  email.
- **Platform settings:** a single-row `platform_settings` table, cached for 3 s.
  - Sign-ups switch: invited staff still get in.
  - Maintenance (read-only) mode: a middleware returns 503 for non-GET requests from non-staff,
    except sign-in, internal media hooks, admin and the platform routes. Watching and socket
    chat keep working.
  - Announcement banner: tone, link and end time.
  - Operator and legal contacts, and the minimum age.
  - Exposed publicly at `GET /platform/status`. Admins can read it; only super admins can
    change it. Changes are audited.
- **Legal pages:** a standalone docs site, `/docs/terms`, `/docs/guidelines`, `/docs/privacy` and `/docs/legal` (the old paths redirect), plus help guides, written for StreamLine's
  real features and filled from those settings.
  - They show a staff-only note that a lawyer must review them.
  - Sign-up requires ticking a box for the minimum age and the terms; the time is recorded in
    `terms_accepted_at`.
- **Console UX:**
  - A Studio-style shell (profile card, no avatar menu), with live queue badges in the sidebar
    and a user quick-search in the top bar.
  - A dashboard with queue health, week-over-week deltas, 30-day trends, live top streams,
    report reasons, system health (DB / Redis / realtime latency) and recent staff activity.
  - The audit log adds filters, cursor paging and CSV export (with formula-injection-safe
    cells).

## Alternatives considered

- **A separate `suspensions` history table:** the audit log already records every suspension
  with its reason, so the user row holds only the current one.
- **Blocking the whole site in maintenance:** read-only keeps viewers watching and is easier
  to run during short upgrades.
- **A CMS for the legal pages:** overkill. The text lives in code, and the operator details
  come from settings.

## Consequences

- One migration (`20261215120000_admin_console`); deploys need `prisma migrate deploy`.
- `POST /admin/users/:id/suspend` and `POST /admin/streams/:id/end` now **require** a body
  with `category`.
- The legal pages are starting text, not legal advice.
