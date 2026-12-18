# StreamLine: features by page

Every feature StreamLine has today and the page it lives on, taken from the current code
in `apps/web`. Use this as the brief for UI design (for example in Google Stitch). Features
we've agreed on but haven't built are listed separately at the end.

**Roles:** guest (watch only) · signed-in viewer · creator (every account can go live) · admin
(· super admin, planned).
**Themes:** light and dark are both required.
**States:** design loading, empty and error states for every page. The stream states (starting,
live, reconnecting, offline, ended) matter most on the Watch and Studio screens.

---

## Global (appears on every app page)

### Navigation shell

> **Updated in UI refactor 2/6:** the app is split into three areas, each with its own shell:
> the **viewer app** (sidebar: Discover, Following, Browse, plus followed channels with live
> status; top bar: search, Go live, theme, notifications bell, avatar menu), **Creator Studio**
> (`/studio/*`: Dashboard, Streams, Analytics, Recordings, Moderation) and the **Admin
> console** (`/admin`). The avatar menu links them: Your channel, Creator Studio, Admin console
> (admins only), Settings, Sign out. The section below describes the earlier single shell.

- **Sidebar**
  - **Watch:** Discover, Following, Browse
  - **Creator:** Overview, Studio, Analytics, Recordings, Moderation
  - **Account:** Notifications, Settings
  - **Platform:** Admin (admins only)
- **Bottom of the sidebar:** avatar, name and a "Your channel" link, plus a sign-out button.
  Signed-out visitors see **Log in** and **Sign up** instead.
- **Top bar**
  - Page title
  - **Search box** ("Search streams"), which opens Browse with the query
  - **Light/dark theme toggle**
  - **Go live** button
- **Mobile:** the sidebar collapses behind a hamburger button.

### Live notification popup (toast)

- Appears in real time: "X is live", "New follower" or "Recording ready".
- Clicking it opens the relevant page. It can be dismissed.

### Report dialog (pop-up used on several pages)

- Report a stream, chat message or user.
- **Reasons:** spam, harassment, hate speech, sexual content, violence, self-harm, something
  else.
- Optional details box (up to 500 characters).
- Confirmation: "Thanks. Our moderators will review this report."

### Error pages

- **404 "Page not found"**, with a Home button.
- **Something went wrong**, with a **Try again** button.

---

## Public and auth pages

### 1. Home (`/`)

- The viewer home (see §8): what's live, the latest replays and categories. Guests can browse
  and watch; the sidebar shows a **Log in / Sign up** card.
- The old "coming soon" landing page and `/about` were removed. `/discover` and `/live` redirect
  to `/`, and `/about` redirects to `/docs`.

### 3. Log in (`/login`)

- Email and password fields.
- **Log in** button and a **Forgot password?** link.
- **Error states:** wrong credentials, account suspended, too many attempts.

### 4. Sign up (`/signup`)

- Name, email and password (at least 8 characters, with live validation). The username is
  generated from the name.
- **Create account** button, and Terms / Privacy text.
- A verification email is sent after signup.

### 5. Forgot password (`/forgot-password`)

- Enter your email and get a reset link.

### 6. Reset password (`/reset-password?token=`)

- Set a new password from the emailed link.

### 7. Verify email (`/verify-email?token=`)

- Confirms your email from the link and shows the result.

---

## Viewer pages (no login needed)

### 8. Home (`/`), the main viewer home (`/discover` redirects here)

- **Featured live stream** at the top: the most-watched live stream, shown large.
- **Live** grid of stream cards.
- **"More live channels"** section.
- **Recent replays** of past broadcasts, with a "See all →" link.
- **Empty state:** "Nobody is live right now. Be the first: go live from your browser."
- **Stream card contents**
  - Live thumbnail, refreshed every 30 seconds.
  - **LIVE** badge and viewer count.
  - Title.
  - Creator avatar and name.
  - Category and tags.

### 9. Browse (`/browse`)

- Search results, using the query from the top bar.
- **Category filter chips**, **tag filter chips** and a **Clear filters** button.
- **Sort:** Trending now (most watched first).
- Grid of live streams matching the filters.
- **Past broadcasts** section.
- **Empty state:** "No live streams match."

### 10. Watch stream (`/watch/[id]`)

- **Video player**
  - Multiple qualities (720p / 480p / 360p) with an **Auto** option and a manual
    **quality menu**.
  - Live **latency indicator**.
  - Fullscreen, mute and volume.
- **LIVE badge** and **live viewer count**, which updates automatically.
- **Stream states**
  - **Starting soon:** "The creator is getting ready…"
  - **Live**
  - **Reconnecting:** "The creator is reconnecting…"
  - **Offline**
  - **Ended:** "This broadcast has ended." Shows the **replay** if one exists.
- **Stream info:** title, description, category and tags, plus the creator's avatar, name and
  follower count.
- **Buttons**
  - **Follow / Unfollow**
  - **Share** (copies the link and shows "Link copied")
  - **Report**
- **Live chat panel** on the right (see 11).

### 11. Live chat (panel on the watch page)

- Real-time messages. "Chat opens when the stream is live" is shown beforehand.
- **Sending** requires login; guests can read.
- **Chat rules:** badges for Shield Mode, slow mode and followers-only, plus an ⓘ list of
  every active rule and the creator's rules text. Viewers must **agree to the rules** before
  their first message.
- **Message menu (⋯)**
  - Everyone: **Report message**.
  - Creator and moderators: **Delete message**, **Warn…**, **Time out…**, **Ban…** (each
    with a required reason and an optional note), and **View user in Studio**.
- **Held for review** (moderators only): AutoMod-held messages with ✓ Allow / ✗ Deny. The
  sender sees "Your message is being reviewed".
- **First message** highlight for moderators.
- **Role badges:** Creator, Mod, Admin, VIP.
- **Restricted viewers** see the reason. Banned viewers can **Request unban** and see whether
  it is pending or was denied. Warned viewers must click **I understand** to keep chatting.

### 12. Channel page (`/channel/[username]`)

- **Header:** a banner image (uploaded in Settings → Channel or **picked from 10 built-in banners**; otherwise a flat colour), the avatar with a red ring and a LIVE tag while streaming, display name, a "StreamLine team" badge for staff, and @username · followers · replays · views. Below that, the bio (two lines, click to expand) and up to 3 links (with "+N more").
- **Actions for viewers:** Follow; a live-notification bell once you follow; Share (the native share sheet, or copy the link); and a ⋯ menu with Report channel and Block.
- **Actions for the owner:** Edit channel, Creator Studio and Go live. Hovering the banner shows "Add/Change banner".
- **Tabs** (kept in `?tab=`):
  - **Home:**
    - A featured hero: the live stream when live, otherwise the latest replay.
    - Upcoming streams.
    - "Latest replays".
    - "Most watched", once the channel has more than 8 replays.
    - An empty state with a Go-live call to action for the owner.
  - **Replays:** Latest / Popular / Oldest, title search, and "Show more".
  - **Upcoming:** shown only when streams are scheduled.
  - **Liked:** the replays the owner liked. It is always visible to the owner (with a privacy note). Others see it only if the owner turns on Settings → Privacy → "Show liked replays on my channel" (off by default). Hidden or private replays never appear.
  - **About:**
    - The full description.
    - "Streams about": the top categories.
    - All links.
    - A stats panel: joined date, followers, total views, likes received, replays and hours streamed.
- **Replay cards** on a channel show views and date, with no repeated creator name.

### 13. Replay / VOD (`/vod/[id]`)

- Player for the recorded broadcast, with multiple qualities.
- Title, creator and date.
- **States:** "Still recording, it will be ready shortly" and "Not available."

---

## Signed-in viewer pages

### 14. Following (`/following`)

- **Live from people you follow:** live stream cards.
- **List of followed channels**, with live/offline status and an **Unfollow** button.
- **Recent broadcasts** from followed channels.
- **Empty states:** "Follow creators to see them here" and "Nobody you follow is live right
  now."

### 15. Notifications (`/notifications`)

- **Notification types**
  - **"X is live":** a channel you follow went live.
  - **New follower**
  - **Recording ready**
- Unread markers and mark as read.
- **Empty state:** "You're all caught up."

### 16. Settings (`/settings`, `/settings/<section>`)

A left section nav (horizontal tabs on mobile) with six sections:

- **Account:**
  - Profile: photo (upload your own, **choose one of 16 built-in avatars**, or remove), display name, bio and up to 5 links shown on the channel page; a "Save" with unsaved-changes state.
  - Username: change every 30 days, not while live; warns that the OBS path changes.
  - Email: verified state; change by password, with a confirmation link to the new address and a warning to the old one.
  - Member since.
- **Security:**
  - Password change with a strength meter, confirmation and show/hide.
  - **Where you're signed in:** browser, OS and device icon, partly hidden IP, last active, "This device". Sign out one device or all others.
  - **Delete account:** type your username plus your password; it also removes stored files; link to download your data first.
- **Notifications:**
  - In-app / Email matrix for live streams, new followers and replay ready.
  - Moderation and account notices are always on; product news email is opt-in.
  - **Channel bells:** turn live notifications on or off per followed channel.
- **Playback:**
  - Theme (Dark / Light / System).
  - Default quality (Auto, 1080p–360p) applied by the player; autoplay next replay.
  - Keyboard shortcuts reference.
- **Privacy & data:**
  - Pause or clear watch history.
  - **Blocked users:** they can't follow you, and their chat is hidden from you. You can also block someone from the chat ⋯ menu.
  - Download your data (JSON); privacy policy link.
- **Channel:** channel link with copy, Studio shortcuts, stream key generate/rotate with copy, OBS guide link.

The account preferences sync across devices. The channel page shows the display name, bio and links.

### 17. Creator Studio dashboard (`/studio`)

- **Broadcast status:** Offline, Starting or Live.
- **Stats:** followers, peak viewers, stream key status ("Not set" or "Set").
- **Create a stream** button and form
  - Title, category, tags.
  - **Thumbnail:** upload your own, or choose from 12 built-in thumbnails (one per category plus Just chatting, Q&A, Starting soon, Chill stream, Study with me); the one matching the category is preselected.
  - **Visibility:** Public / Unlisted (link only) / Private (only you).
  - "Create and open Studio" button.
- **Your streams** table: stream, status, actions (open Studio, analytics, delete).
- **Empty state:** "No streams yet. Create your first stream to get started."

### 18. Studio, streams (`/studio/streams`)

- "Pick one of your streams or create a new one."
- **Your streams** list and a **New stream** button.

### 19. Studio, go live / stream manager (`/studio/[id]`), the main creator screen

- **Source switch:** **Browser camera** or **OBS / encoder**.
- **Browser camera mode**
  - Camera preview, **Enable camera** button, **mic mute** and **camera on/off** toggles.
  - **Connection status:** Not connected, Connecting, Connected, Connection failed,
    Disconnected.
  - **Reconnect camera** if the connection drops.
  - Permission error messages (camera denied, no camera found).
- **OBS mode**
  - Setup steps: "In OBS open Settings → Stream → Custom".
  - **Server URL** and **stream key**, each with a copy button.
  - "Press Go live here, then Start Streaming in OBS."
  - Warning if the encoder disconnects ("restart within 15 seconds").
- **Big buttons:** **● Go live** and **■ End stream**.
- **Status messages**
  - "Preview your camera, then go live."
  - "Waiting for video to reach the server…"
  - "You are live."
  - "Broadcast ended."
- **Stream settings**
  - Title, **category**, **tags** (comma separated) and **description**.
  - **Visibility:** Public / Unlisted / Private.
  - **Save settings** button.
- **Live stats panel**
  - **Viewers (live)** and **peak**.
  - **Bitrate**, **frame rate**, **resolution**, **packet loss**.
- **Stream key panel:** generate or regenerate (with a confirmation), and copy. "Only needed
  for OBS."
- **Live chat:** the same panel as on the watch page, with host and moderation powers.

### 20. Analytics (`/studio/analytics`)

- "Audience & stream performance", with a date-range selection.
- **Summary cards:** watch time, peak viewers, streams, chat messages.
- **Charts**
  - Watch time per day (viewer-minutes).
  - New followers per day.
  - Chat messages per day.
- **Per-stream table**, with links to each stream's detail page.
- **Empty state:** "No broadcasts in this period."

### 21. Stream analytics detail (`/studio/analytics/[id]`)

- **Viewers over the broadcast:** chart sampled every 2 seconds.
- **Stats**
  - Peak viewers and **average watch time** per unique viewer.
  - **New followers** during the broadcast.
  - **Reconnects** (times the creator's connection dropped).
  - Stream health.
- **Chat messages per minute** chart.

### 22. Recordings (`/studio/recordings`)

- Table of all your broadcast recordings
  - **Thumbnail** (cover image), broadcast title and date.
  - **Status:** Recording / Ready / Failed.
  - **Visibility:** Public / Hidden. A toggle publishes or hides each replay.
- **Actions:** **Watch replay**, **Publish / Hide**, **Delete** (with confirmation).
- **Empty state:** "No recordings yet."

### 23. Moderation (`/studio/moderation`)

Full research and legal map: [`MODERATION.md`](MODERATION.md). Tabs:

- **Overview:**
  - Shield Mode switch.
  - Needs-attention cards: live stream, held messages, unban requests.
  - 7-day stats: messages, removed, held/allowed, warnings, timeouts, bans.
  - Active protections; right-now counts (banned, timed out, moderators, VIPs).
  - "Fair moderation" explainer.
- **Review queue:** AutoMod-held messages with Allow / Deny, plus bulk Allow all / Deny all.
- **Chat settings:**
  - **General:** chat on/off, chat rules.
  - **Who can chat:** followers-only and minimum follow time, minimum account age, verified
    email.
  - **Pace:** slow mode, unique chat, chat delay.
  - **Filters:** AutoMod level, block links, blocked terms, allowed terms.
- **People:**
  - Look up a user: the **user card** shows account age, follow date, email verified,
    message count, recent messages, history and counts, plus warn / time out / ban /
    unban, make VIP or moderator, and private notes.
  - **Moderators** and **VIPs** lists.
- **Bans & timeouts:** filter and search the restricted users, and restrict a user by name
  with a reason.
- **Unban requests:** Pending and Resolved, each with an Unban/Deny decision and a note to the
  user.
- **Activity log:** every action, filterable by action and user, with paging.
- **Moderators** of other channels get a **Channel** switcher. Settings are read-only for
  them.

---

## Admin console (staff only)

A Studio-style shell: profile card at the bottom; sidebar badges for open reports and pending
appeals; a top-bar user quick search (username, email or id). See
[ADR-0013](../decisions/0013-admin-console-platform-actions.md).

- **Dashboard (`/admin`):**
  - Greeting, plus flags for sign-ups, maintenance and announcement.
  - Attention cards: urgent reports, open reports with the oldest wait, suspension appeals
    (plus channel unban requests), live now.
  - KPI cards with week-over-week deltas.
  - 30-day trend with tabs: sign-ups, streams, reports, chat messages.
  - Top live streams, report reasons, system health (DB / Redis / realtime latency, API uptime),
    recent staff activity.
- **Reports (`/admin/reports`):**
  - Tabs: Open, Resolved, Dismissed, Assigned to me, Urgent.
  - Filters by type and reason; sort by priority, oldest or newest; pages.
  - Each report shows a priority badge (editable), wait time coloured by age, an assignee,
    "N open reports" on the same account, the message excerpt and the reporter's note.
  - Actions: claim, resolve or dismiss with a note, remove message & resolve, end live
    stream…, open account, suspend account… (it can also resolve all open reports).
  - Bulk resolve and dismiss.
- **Appeals (`/admin/appeals`):** Pending, Approved and Denied. Each shows the suspension
  reason and the user's message; restore the account or keep the suspension, with an answer
  that is emailed.
- **Users (`/admin/users`):** tabs All, Active, Live now, Reported, Suspended, Unverified,
  Staff; search; sort (newest, oldest, most reported, most followers, most streams); pages.
- **User (`/admin/users/[id]`):**
  - Profile with status chips, verification, last active, sessions, terms acceptance.
  - Suspension banner with reason, who and until when.
  - 8 stats, reports about the account, recent streams, staff actions, appeals.
  - Actions: channel, end live stream, verify email, sign out everywhere,
    suspend (reason + 24 h / 3 d / 7 d / 30 d / until lifted + note) or unsuspend.
- **Live streams (`/admin/streams`):** a thumbnail grid (including unlisted and private) with
  viewers, uptime, peak, 18+ and visibility; search and sort; end with a reason.
- **Settings (`/admin/settings`, super admins edit):** sign-ups on/off, minimum age,
  maintenance (read-only) mode with a message, an announcement banner (tone, link, end time,
  live preview), and operator / legal / Grievance Officer contacts.
- **Categories, Staff & roles:** as before.
- **Audit log (super admins):** filter by action, staff member or target; load older; Export
  CSV.

**Across the app:**

- The announcement and maintenance banner shows on every page.
- Help & legal links at the bottom of the sidebar open the **docs site** in a new tab.
- **Docs site (`/docs`)**, a standalone layout:
  - Back to StreamLine, search (⌘K), grouped navigation, "On this page", previous/next, print for legal pages.
  - Guides: Getting started, Going live, Moderating your chat, Reports & appeals.
  - Legal: Community Guidelines, Terms, Privacy, Legal & contact.
  - The old `/terms`-style URLs redirect.
- Sign-up requires the age and terms checkbox, and shows a notice when sign-ups are paused.
- Suspended users see the reason and end date at sign-in and can request a review.

### Previous admin page (replaced)

### 24. Admin dashboard (`/admin`)

- **Overview cards**
  - Open reports, live streams, users.
  - New users (7 days), suspended users, recordings.
- **Reports tab**
  - Filter by **Open / Resolved / Dismissed**.
  - **Each report shows**
    - Type (STREAM / MESSAGE / USER) and reason.
    - Who reported it and when.
    - The reported user, linked to their channel.
    - The related stream, linked, with its status.
    - The **quoted chat message** for message reports.
    - The reporter's note.
  - **Actions:** **End stream** (if live), **Suspend user**, **Resolve**, **Dismiss**.
- **Users tab**
  - **Search** by username or email.
  - **Table columns:** avatar, username, email, join date, role badge (Admin), status
    (Active / Suspended), unverified tag, number of streams.
  - **Suspend / Unsuspend** buttons.
  - **Suspending** signs the user out, ends their live stream and blocks login.
- **Live tab**
  - All live streams, including private and unlisted ones: title, creator, visibility,
    status, viewers.
  - **Force end stream** button.

---

## Not built yet

Everything previously listed here (separate Viewer/Studio/Admin areas, super admin and staff
management, audit log, categories and platform settings, watch history, the viewer home redesign
and read-only guest chat) has shipped and is described above. Still planned:

- **Trust & safety:** dedicated intake for illegal content (CSAM/NCII), a DMCA notice and
  counter-notice workflow, transparency reports, and data-retention jobs.
- **Accounts:** two-factor authentication.
- **Browsing:** redesigned Explore/Browse pages.
- **Replays:** comments, clips, chapters, and seek-bar preview thumbnails.
- **Creator Studio:** screen sharing (`getDisplayMedia`) as a broadcast source.
- **Email:** optional product-news emails.
- **Quality:** a full mobile, accessibility and QA pass.
