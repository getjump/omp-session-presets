# AGENTS.md

## Commands

- Setup a fresh worktree: `scripts/worktree-ready.sh` (runs `bun install --frozen-lockfile`)
- All checks (biome lint + tsc typecheck + bun unit tests): `scripts/gate.sh`
- Tests only: `bun run test` (needs bun 1.4.5; the harness pins it in `~/Own/herdr/tools/bun`)
- Integration tests: `bun run test:integration`

## Boundaries

- One issue = one branch = one PR. Never push to the default branch.
- Never merge your own PR; `READY` comes from the reviewer or the lead.
- Do not edit `.env` or read secrets; no production access.
- Do not run `kill`, `pkill`, `killall`; use `agent-fleet kill` or `scripts/cleanup.sh`.
- Touch only your worktree; do not create another with `git worktree add`.
- Keep the public extension API in `index.ts` backward compatible; bump `CHANGELOG.md` for user-visible changes.

## Definition of done

- `scripts/gate.sh` exits 0.
- Tests cover the changed behavior (not just the happy path).
- PR body names the issue, the change, and the evidence (commands + results).
