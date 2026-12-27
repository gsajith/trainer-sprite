## Dev server

Each worktree runs its own dev server and writes its address to `.dev-url`. If that address answers, use it instead of starting a second server.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `gsajith/trainer-sprite`, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
