## What changed and why

<!-- A short summary of the change and the problem it solves. Link the issue if there is one. -->

## Affected areas

<!-- Tick what this PR touches. -->

- [ ] Web (`apps/web`)
- [ ] API (`apps/api`)
- [ ] Realtime (`services/realtime`)
- [ ] Media (transcoder, MediaMTX, HLS origin)
- [ ] Database (Prisma schema / migration)
- [ ] Infrastructure / deployment
- [ ] Docs only

### Shared contracts

<!-- List any change to: Prisma schema, packages/types, packages/validation, Socket.IO events,
REST routes (and openapi.ts), environment variables. Write "None" if there are none. -->

## How it was tested

<!-- Paste real results. Screenshots for UI changes (dark/light, mobile). For media, describe the
end-to-end test (go live → watch → replay). -->

- [ ] `pnpm build && pnpm typecheck && pnpm lint && pnpm format:check`
- [ ] `pnpm test`
- [ ] Checked in the browser / end to end

## Documentation

- [ ] `docs/development/CHANGELOG.md` entry added
- [ ] Relevant docs updated (setup, features, flows, API)
- [ ] ADR added for an architectural decision (if any)

## Known limitations / follow-ups

<!-- Anything unfinished, risky or deliberately left out. -->
