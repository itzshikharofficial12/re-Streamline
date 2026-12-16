# Contributing to StreamLine

Thanks for helping build StreamLine. This guide gets you from zero to a merged pull request.

## 1. Set up your machine

1. Check the [requirements](docs/getting-started/REQUIREMENTS.md): Node.js 24, pnpm 9, Docker.
2. Follow the [installation guide](docs/getting-started/INSTALLATION.md) until you can go live
   locally and watch your own stream.
3. Stuck? See [troubleshooting](docs/getting-started/TROUBLESHOOTING.md).

## 2. Understand the area you're changing

- [`docs/README.md`](docs/README.md) is the map of all documentation.
- [Services, containers and ports](docs/architecture/SERVICES.md) and
  [system flows](docs/architecture/SYSTEM_FLOWS.md) explain how the pieces connect.
- [`docs/development/DEVELOPMENT.md`](docs/development/DEVELOPMENT.md) covers the repo layout,
  database migrations, adding endpoints and running tests.
- Read the relevant ADRs in [`docs/decisions/`](docs/decisions/) and the recent entries in
  [`docs/development/CHANGELOG.md`](docs/development/CHANGELOG.md).
- Check open issues and pull requests so you don't duplicate work. For anything large, open an
  issue first to agree on the approach.

## 3. Make the change

```bash
git switch main && git pull
git switch -c feat/<short-description>
```

Branch prefixes: `feat/`, `fix/`, `refactor/`, `docs/`, `test/`, `chore/`.

Principles:

- Keep changes focused; one topic per pull request.
- Put code in the app, service or package that owns it. Don't move logic across boundaries for
  convenience.
- Prefer existing patterns and dependencies. A new framework, service, database or queue needs an
  ADR (`docs/decisions/ADR_TEMPLATE.md`).
- Never commit secrets (`.env` is git-ignored; only `.env.example` holds placeholder values).
- The server decides roles, ownership, moderator rights and stream state. Never trust the client
  for them.

## 4. Check your work

Run what CI runs:

```bash
pnpm format          # fix formatting
pnpm build && pnpm typecheck && pnpm lint && pnpm format:check
pnpm test            # needs Docker running, and `pnpm dev` for the web tests
```

Also:

- **New or changed REST routes** go in `apps/api/src/openapi.ts` (a test enforces this).
- **Schema changes** need a migration in the same pull request (see DEVELOPMENT.md).
- **UI changes:** check them in the browser, in dark and light themes and on a narrow (mobile)
  window.
- **Media changes:** go live end to end and play the replay.

## 5. Document it

- Add an entry at the top of [`docs/development/CHANGELOG.md`](docs/development/CHANGELOG.md)
  (under `## Change Entries`): what changed, the files, real validation results, and known
  limitations. This is required for every meaningful change.
- Update the docs your change affects (setup, features, flows, API).
- Record architectural decisions as an ADR.

## 6. Open the pull request

Commit with conventional messages:

```text
feat: add stream scheduling
fix: handle publisher reconnect
docs: document the HLS pipeline
test: add chat moderation tests
refactor: simplify stream lifecycle
chore: update tooling
```

The PR template (`.github/PULL_REQUEST_TEMPLATE.md`) asks for:

1. What changed and why.
2. Affected areas, and any changes to shared contracts: Prisma schema, `packages/types`,
   `packages/validation`, Socket.IO events or environment variables.
3. How you tested it (real command output, screenshots for UI).
4. Documentation and change log updates.

CI must pass before review. Respond to review comments with follow-up commits; avoid force-pushing
over a reviewed history.

## AI-assisted contributions

AI tools are welcome. Agents must follow [`AGENTS.md`](AGENTS.md). You remain responsible for every
line: understand the generated code, review it, run the checks and verify behaviour yourself.

## Reporting security issues

Don't open a public issue for vulnerabilities. Report them privately to the maintainers.
