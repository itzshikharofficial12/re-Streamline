# Moderation on StreamLine: research, coverage and legal map

_Last updated 2026-12-14. **This is engineering research, not legal advice.** Before a public
launch, have a lawyer confirm which laws apply to StreamLine and what they require. Deadlines
and thresholds below are as the team understands them. Check the current text of each law._

This document answers three questions:

1. What moderation do the big streaming platforms offer?
2. What laws apply to a platform that hosts live video and chat?
3. What does StreamLine have, and what is still missing?

StreamLine moderation has **two layers**, as on YouTube and Twitch:

| Layer        | Who                                   | Scope                                     | Where in the app                           |
| ------------ | ------------------------------------- | ----------------------------------------- | ------------------------------------------ |
| **Channel**  | Creator, their moderators, their VIPs | One channel's chat                        | Creator Studio → Moderation, the live chat |
| **Platform** | StreamLine staff (ADMIN/SUPER_ADMIN)  | The whole service: accounts, streams, law | Admin console                              |

Legal duties mostly sit on the **platform** layer. Channel tools let creators run their own
community. They don't replace the platform's obligations.

---

## 1. Channel moderation features

The **Status** column describes StreamLine as of this change:

| Feature                                    | YouTube Live                       | Twitch                   | Kick     | StreamLine                                                                                                  |
| ------------------------------------------ | ---------------------------------- | ------------------------ | -------- | ----------------------------------------------------------------------------------------------------------- |
| Delete a message                           | ✓                                  | ✓                        | ✓        | ✓ chat ⋯ menu                                                                                               |
| Timeout (temporary)                        | ✓ (fixed + custom)                 | ✓ 1 s–2 weeks            | ✓        | ✓ 1 min–2 weeks, from chat or Studio                                                                        |
| Ban / hide user from channel               | ✓                                  | ✓                        | ✓        | ✓                                                                                                           |
| Reason on bans/timeouts                    | –                                  | ✓ (optional)             | –        | ✓ **required category** + optional note, sent to the user                                                   |
| Warn (must acknowledge)                    | –                                  | ✓                        | –        | ✓ the user can't chat until they click "I understand"                                                       |
| Unban requests (appeals)                   | –                                  | ✓                        | –        | ✓ one open request; 7-day cooldown after a denial; notification of the outcome                              |
| Moderators                                 | ✓ (standard + managing)            | ✓ (+ lead mods)          | ✓        | ✓ moderators can use Studio → Moderation for the channel (`?channel=`); owner-only: settings, team          |
| VIP / approved users (bypass filters)      | ✓ approved users                   | ✓ VIPs                   | ✓ VIP/OG | ✓ VIPs (badge; skip slow mode, follower/account rules, delay, links, blocked terms, AutoMod)                |
| Blocked words/phrases                      | ✓                                  | ✓ blocked terms          | ✓        | ✓ up to 500, `*` wildcard, look-alike folding ("fr33" = "free"); private to moderators                      |
| Allowed/permitted terms                    | –                                  | ✓                        | –        | ✓ AutoMod skips them                                                                                        |
| AutoMod / hold for review                  | ✓ "Hold potentially inappropriate" | ✓ AutoMod levels 0–4     | ✓        | ✓ Off/Low/Medium/High (hate & threats → sexual → profanity & spam), leetspeak-aware (`obscenity`)           |
| Review held messages                       | ✓                                  | ✓                        | ✓        | ✓ inline in live chat (✓/✗) and Studio Review queue (bulk)                                                  |
| Block links                                | ✓                                  | ✓                        | ✓        | ✓                                                                                                           |
| Slow mode                                  | ✓                                  | ✓                        | ✓        | ✓ 3 s–5 min                                                                                                 |
| Followers/subscribers-only chat            | ✓ subscribers (+ duration)         | ✓ followers (+ duration) | ✓        | ✓ followers-only + minimum follow time (10 min–3 months)                                                    |
| Members/subscribers-only                   | ✓                                  | ✓                        | ✓        | – StreamLine has no paid memberships                                                                        |
| Minimum account age                        | –                                  | ✓ (via verification)     | ✓        | ✓ 10 min–3 months                                                                                           |
| Verified email/phone required              | –                                  | ✓                        | ✓        | ✓ verified email (no phone verification on StreamLine)                                                      |
| Unique chat (no repeats)                   | –                                  | ✓                        | –        | ✓ 30 s window                                                                                               |
| Emote-only                                 | –                                  | ✓                        | ✓        | – no emotes on StreamLine yet                                                                               |
| Chat delay (mods see first)                | –                                  | ✓ 2/4/6 s                | –        | ✓ 2–10 s                                                                                                    |
| Turn chat off                              | ✓                                  | –                        | –        | ✓ (creator and moderators can still post)                                                                   |
| Chat rules shown before first message      | –                                  | ✓                        | ✓        | ✓ must agree once per rules version                                                                         |
| Shield/raid protection (one-click preset)  | –                                  | ✓ Shield Mode            | –        | ✓ Shield Mode; moderators can turn it on; turning it off restores previous settings                         |
| First-time chatter highlight               | –                                  | ✓                        | –        | ✓ visible to moderators                                                                                     |
| User card (history, account age, messages) | partial                            | ✓                        | ✓        | ✓ account age, email verified, follow date, message count, recent messages, warnings/timeouts/bans, history |
| Private moderator notes on users           | –                                  | ✓ mod comments           | –        | ✓                                                                                                           |
| Moderation log                             | partial                            | ✓ mod view               | ✓        | ✓ every action with actor, target, reason; filter by action/user; paging                                    |
| Moderation stats                           | –                                  | partial                  | –        | ✓ last 7 days: messages, removed, held/allowed, warnings, timeouts, bans                                    |
| Report to the platform                     | ✓                                  | ✓                        | ✓        | ✓ messages, streams, users → Admin console (since PR #9)                                                    |
| Suspicious / ban-evader detection          | ✓                                  | ✓ (ML, phone/IP)         | –        | **Not yet.** Needs device/IP signals; privacy review first                                                  |
| Pin a message                              | ✓                                  | ✓                        | ✓        | **Not yet.** It's a chat feature rather than moderation; planned with chat improvements                     |
| Clear whole chat                           | –                                  | ✓                        | ✓        | **Not yet**                                                                                                 |
| Shared ban lists across channels           | –                                  | ✓ shared ban info        | –        | **Not yet**                                                                                                 |
| ML toxicity classifier                     | ✓                                  | ✓                        | –        | **Not yet.** AutoMod is rule-based; an ML model would need hosting or a third-party API                     |

---

## 2. Laws that apply to streaming platforms with moderation

What each law requires, and where StreamLine stands. ✓ = covered, ◐ = partly, ✗ = missing.

### EU: Digital Services Act (Regulation 2022/2065, fully applicable since Feb 2024)

| Requirement                                                                                                     | StreamLine                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Art. 11–12: single points of contact for authorities and users                                                  | ✗ No published contact page                                                                                                                         |
| Art. 14: terms of service that explain moderation policies and tools (including automated ones such as AutoMod) | ✗ No Terms / Community Guidelines pages (signup links to them as text only)                                                                         |
| Art. 16: notice-and-action mechanism for illegal content                                                        | ◐ In-app Report on messages, streams and users; no form for non-users, and no "illegal content" route with legal basis and contact fields           |
| Art. 17: statement of reasons for every restriction                                                             | ◐ **Channel** restrictions: ✓ (category, note, duration, how to appeal). **Platform** suspensions and stream force-ends: ✗ no reason stored or sent |
| Art. 18: notify authorities of suspected crimes involving threats to life or safety                             | ✗ Needs a staff procedure, plus a flag in the Admin console                                                                                         |
| Art. 20: internal complaint-handling (appeals) for platform decisions, for 6 months                             | ◐ Channel unban requests ✓; appeals against **platform** suspensions ✗                                                                              |
| Art. 21: out-of-court dispute settlement information                                                            | ✗ Mention it in the Terms                                                                                                                           |
| Art. 22: priority for trusted flaggers                                                                          | ✗ Reports have no priority field                                                                                                                    |
| Art. 23: suspend people who repeatedly post illegal content or file abusive reports                             | ◐ Admin can suspend; no repeat-offender counters on reports                                                                                         |
| Art. 15 / 24: transparency reports and average monthly active users                                             | ✗ Data exists (reports, actions, mod logs); no report generator                                                                                     |
| Art. 28: protection of minors                                                                                   | ◐ 18+ self-declared gate per stream; no age assurance                                                                                               |

**Small-platform relief:** Art. 19 exempts micro and small enterprises (fewer than 50 staff and
under €10M turnover) from most "online platform" duties (Art. 20–28). The **hosting** duties
(Art. 16–18) and the terms duties (Art. 14) still apply. StreamLine is small today, but
building the full set now avoids a rewrite later.

### UK: Online Safety Act 2023 (illegal-content duties in force since 2025; Ofcom codes)

| Requirement                                                                                                        | StreamLine                                                                   |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Illegal-content risk assessment (written, kept up to date)                                                         | ✗ Document task                                                              |
| Proportionate systems to take down illegal content quickly                                                         | ◐ Reports, admin force-end, suspensions, message deletion                    |
| Easy user reporting and complaints procedures                                                                      | ◐ Reporting ✓; complaints about the platform's own decisions ✗               |
| Clear terms of service on how users are protected                                                                  | ✗                                                                            |
| Children's risk assessment; highly effective age assurance where children could see pornography or harmful content | ✗ Self-declared 18+ gate only. Any pornography must stay banned in the Terms |
| Record-keeping of assessments and measures                                                                         | ◐ Audit log (admin) + channel moderation log                                 |

### US

| Law                                                            | What it means for StreamLine                                                                                                     | Status                                                                                       |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Section 230** (47 U.S.C. §230)                               | Protects good-faith moderation and hosting of third-party content; it doesn't cover federal crimes or IP                         | ✓ no action needed beyond consistent enforcement of the Terms                                |
| **DMCA §512** safe harbor                                      | Registered designated agent; notice-and-takedown; counter-notice with restore after 10–14 business days; repeat-infringer policy | ✗ none of these yet. Needs a takedown form, an admin workflow and the policy                 |
| **18 U.S.C. §2258A** (+ REPORT Act 2024)                       | Report apparent child sexual abuse material to NCMEC's CyberTipline; preserve the content (now 1 year)                           | ✗ Needs a staff procedure, a "CSAM" report reason with restricted handling, and preservation |
| **TAKE IT DOWN Act** (2025; platforms must comply by May 2026) | Remove non-consensual intimate imagery (including AI-generated) within **48 hours** of a valid request                           | ✗ Needs a dedicated request form and a 48-hour SLA in the admin queue                        |
| **COPPA**                                                      | No personal data from under-13s without verifiable parental consent                                                              | ✗ Set a minimum age of 13+ in the Terms and ask at signup                                    |

### India: IT (Intermediary Guidelines and Digital Media Ethics Code) Rules 2021

| Requirement                                                                   | Status                                                                       |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Publish rules, privacy policy and user agreement                              | ✗                                                                            |
| Grievance Officer; acknowledge complaints within 24 h, resolve within 15 days | ✗ Needs a named officer + a "Grievance" route with timers in the admin queue |
| Remove non-consensual intimate imagery within 24 h of a complaint             | ✗ Same flow as TAKE IT DOWN, with a stricter timer                           |
| Act on court/government orders within the set deadline                        | ✗ Staff procedure                                                            |
| Inform users of the right to appeal to the Grievance Appellate Committee      | ✗ Terms text                                                                 |

### Australia: Online Safety Act 2021

- eSafety can issue **removal notices with a 24-hour deadline**. That needs a monitored
  contact address and an admin fast path (✗).
- Basic Online Safety Expectations: reporting tools ◐, and terms and enforcement ✗.
- **Social media minimum age (16+, from Dec 2025)** applies to platforms that eSafety treats
  as age-restricted social media. Check whether StreamLine would be in scope before launching
  in Australia.

### Privacy: GDPR (EU/UK) and similar laws

- Moderation records hold personal data: logs, notes, appeals, chat messages. They need a
  lawful basis (legitimate interest), data minimisation and a **retention period**.
  - _Today:_ kept until the account or channel is deleted. Account deletion cascades through
    all moderation rows (✓).
  - _To do:_ prune channel moderation logs and notes older than a set period (suggested: 1
    year) ✗.
- Right of access: users can't yet download their data (✗).
- AutoMod is automated decision-making with a human in the loop. Held messages are reviewed
  by people, and nothing is auto-banned. State this in the Terms (Art. 14 DSA, Art. 22 GDPR).

---

## 3. What this change added (channel layer)

- **Filters:** AutoMod levels; blocked and allowed terms (wildcards and look-alikes); links;
  turning chat off.
- **Who can chat:** followers-only with a minimum follow time; minimum account age; verified
  email.
- **Pace:** slow mode, unique chat, chat delay.
- **Rules and protection:** chat rules agreement; Shield Mode.
- **People:** moderators who can use Studio for the channel; VIPs.
- **Actions:** warnings that must be acknowledged; reasons on every timeout, ban and warning;
  statements of reasons delivered as notifications; unban requests with outcome notices.
- **Tools:** Review queue, both inline in chat and in Studio; user cards with history and
  private notes; the activity log; 7-day stats.

## 4. Recommended next steps (platform layer, Admin console)

Ordered by legal weight:

1. **Legal pages:** Terms of Service, Community Guidelines (including what AutoMod does),
   Privacy Policy, a Contact / legal-requests page and a minimum age (13+).
2. **Statement of reasons and appeals for platform actions:**
   - Suspensions and stream force-ends store a category and note, and email or notify the user.
   - A "Request review" form, with an admin queue and a 6-month window.
3. **Illegal-content intake:**
   - A public notice form (no account needed) with the legal basis, URL, contact and a
     good-faith statement.
   - Report reasons for **CSAM** (restricted, with an NCMEC procedure and preservation) and
     **non-consensual intimate imagery** (48 h US / 24 h India timers).
4. **DMCA:** register an agent; takedown and counter-notice forms and workflow; a
   repeat-infringer counter.
5. **Admin queue upgrades:** priority (trusted flaggers, legal deadlines), due timers,
   repeat-offender and abusive-reporter counters, and "notify authorities" escalation.
6. **Transparency report:** a yearly export from reports, admin audit log and moderation logs
   (counts by type, reason and median handling time).
7. **Retention jobs:** prune old moderation logs and notes; a data export for users.
8. **Later:** ban-evasion signals, an ML classifier, pinned messages, clear chat, shared ban
   lists.
