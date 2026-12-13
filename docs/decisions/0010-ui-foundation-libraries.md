# ADR-0010: UI foundation libraries (keep our CSS, add focused libraries)

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

Before launch, the web app needs a more professional, accessible and consistent UI, plus
separate areas for viewers, creators (Studio) and admins. Until now it used no UI libraries:
about 2,900 lines of hand-written CSS, a custom icon set, hand-rolled menus and popups, and
manual polling.

## Decision

**Option A:** keep our own CSS design system (`apps/web/src/styles/app.css`, scoped to
`.sl-app`) and add a small set of focused libraries. Each library is installed in the step
that first uses it.

Added in the foundation step:

| Library                                                          | Purpose                                                                                                         |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `next-themes`                                                    | Light/dark on `<html data-theme>`, persisted in `sl-theme`, with no flash on load. Dark is the default          |
| `geist`                                                          | Geist Sans / Geist Mono fonts, loaded locally through `next/font`                                               |
| `lucide-react`                                                   | One consistent, maintained icon set. It sits behind our existing `<Icon name>` API                              |
| `sonner`                                                         | Toasts, including real-time notifications                                                                       |
| `@radix-ui/react-dropdown-menu`, `react-dialog`, `react-tooltip` | Accessible unstyled primitives, wrapped in `components/app/primitives.tsx` (`Menu`, `Modal`, `Tip`, `Skeleton`) |
| `@tanstack/react-query`                                          | Shared data cache. Pages move onto it as they are refactored                                                    |

**Player (step 3):** `@videojs/react` + `@videojs/hlsjs-video` (Video.js 10, neutral skin) in
`components/app/VideoPlayer.tsx`. Vidstack was evaluated first but is deprecated (security-only
until January 2028), and its maintainers point to Video.js 10 as the successor.

**Charts (step 4):** `recharts`, behind the existing `LineChart`/`BarChart` API in
`components/app/charts.tsx`.

Planned for later steps, each added only when used: `cmdk`
(⌘K), `motion`, `react-hook-form` + `@hookform/resolvers`, `date-fns`, `vaul`,
`eslint-plugin-jsx-a11y`, Playwright.

**Overlays:** Radix portals mount into the `.sl-app` root through the `PortalContainer`
context, so menus, dialogs and tooltips inherit every app style. `.sl-layer` also carries
the design tokens for any overlay rendered outside the shell.

## Alternatives considered

- **Tailwind CSS + shadcn/ui (Option B):** the most common modern setup, but it would mean
  rewriting all the existing CSS, which amounts to a full UI rewrite. Rejected for now: the
  goal is to improve the current UI, not replace it.
- **A full component kit (MUI, Chakra, Mantine):** heavy, opinionated styling that clashes
  with our design system.

## Consequences

- About 13 new runtime dependencies across the plan; the foundation adds 8. The shared
  first-load JS is unchanged at about 87 kB, because pages load these libraries on demand.
- Components must use the primitives (`Menu`, `Modal`, `Tip`, `toast`) instead of
  hand-rolled versions.
