# AGENTS.md

Rules for Codex and other worker agents in this repo. Your brief comes first. Where it says nothing, follow these rules.

1. Start from the project map. Read `docs/map/INDEX.md`, then only the note for your area. To find a symbol, run `grep <name> docs/map/symbols.tsv`; don't search the whole repo (`grep -rn`, `find .`).
2. Change only what the brief asks for. No extra refactors, hardening, abstractions or tests. List any other ideas under "Follow-ups" in your report.
3. Run tests through `tachi-run` (an OrbStack container per run), using the exact command in the brief. Don't run test suites directly on the host. If your sandbox can't start tachi-run, say so in your report.
4. Every time you write down (reports, commits, PR bodies, logs) carries its zone, for example `2026-10-27 04:10 JST`. Containers and CI run in UTC, so convert or label their timestamps.
5. Work only in the worktree the brief gives you. Never `git checkout`, `git switch` or `git stash` in the shared clone at the repo root; other sessions are using it.
6. Don't open large or generated files (station JSON under `stations/*/gteki/`, `docs/map/symbols.tsv`, images, logs over a few hundred lines). Use `jq`, `grep` or `sed -n` ranges instead.
7. Before implementing any player-visible scene or asset change, follow the [scene loop](docs/visual/scene-loop.md). Inspect real-world imagery online first, record the target view and [reuse decision](docs/assets/reuse.md) in the brief, then change one slice. Prefer existing assets and suitable free models with verified rights. Model only the missing part. Return in-game evidence and the cumulative repair count to the lead.

## Low-token work across GTEki sessions

- Give each brief one owner, outcome, file scope, check and stopping point. Respect holds and existing priorities. For station work, identify the first failing step on the ordinary site, from entering the station to finding a shop, gate or exit. State where verified guidance ends. Label preview-only evidence.
- Reuse the active branch. Keep one current preview per task and prefer a commit over repeated Cloud exports. Preserve required comparisons. Once acceptance passes, finish the required handoff and leave optional polish in follow-ups.
- After two unsuccessful fix rounds, stop and report the reproduction, attempts and decision needed. Resume on new evidence or a revised brief. Unresolved blockers stay open.
- Use completion events or a blocking wait. Check status on completion, a real timeout or request. Skip polling and unchanged updates. Hand off the revision, result and remaining gap once.
- Run named tests while iterating. Reuse results only for identical inputs, revision and environment. Read the summary first and only the relevant log excerpt. Retain mandatory CI, independent review, visual, safety and release checks.
