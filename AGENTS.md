# AGENTS.md

Rules for Codex and other worker agents in this repo. Your brief comes first. Where it says nothing, follow these rules.

1. Start from the project map. Read `docs/map/INDEX.md`, then only the note for your area. To find a symbol, run `grep <name> docs/map/symbols.tsv`; don't search the whole repo (`grep -rn`, `find .`).
2. Change only what the brief asks for. No extra refactors, hardening, abstractions or tests. List any other ideas under "Follow-ups" in your report.
3. Run tests through `tachi-run` (an OrbStack container per run), using the exact command in the brief. Don't run test suites directly on the host. If your sandbox can't start tachi-run, say so in your report.
4. Every time you write down (reports, commits, PR bodies, logs) carries its zone, for example `2026-10-27 04:10 JST`. Containers and CI run in UTC, so convert or label their timestamps.
5. Work only in the worktree the brief gives you. Never `git checkout`, `git switch` or `git stash` in the shared clone at the repo root; other sessions are using it.
6. Don't open large or generated files (station JSON under `stations/*/gteki/`, `docs/map/symbols.tsv`, images, logs over a few hundred lines). Use `jq`, `grep` or `sed -n` ranges instead.
7. For game assets, follow [asset reuse](docs/assets/reuse.md). Search first, reuse or adapt existing work, and build a high-quality shared version only for a documented gap. Classify new assets and variants in the same PR. Never ship a simplified duplicate as the close-up model.
8. **Whole scenes first across GTEki.** Before selecting, assigning or accepting visual work, follow [whole-scene priority](docs/visual/scene-loop.md#whole-scene-priority). Pick one space or stretch of a walk and its biggest visible gap against real imagery. Judge the improvement in three seconds at normal play size without hints. Batch minor details with that scene. Keep reproducible navigation, collision, accessibility and safety defects independently actionable.
9. **Ikebukuro pilot only, JR Central 2 ↔ Exit 35.** Before any player-visible scene edit on this walk, use the [scene loop](docs/visual/scene-loop.md). Inspect real imagery online and record the asset choice before implementation. Carry the same acceptance case and repair count across Codex and Claude Code. Stop after two unsuccessful repairs. Keep existing holds and review gates.
10. **Supported devices (Owner, 2026-12-31 02:48 JST).** Latest iPhone, latest Android flagships (Chrome), latest Mac, and desktop Chrome (Brave, ego-lite). Add no fallbacks or compatibility patches for older devices or other browsers. During development, judge everything in ego-lite on the Mac, at desktop and phone size. A missing real-device check is not a gap; never report ego-lite as a real-device result. Real devices are used only at a major milestone or when the Owner says so.

## Low-token work across GTEki sessions

- Give each brief one owner, outcome, file scope, check and stopping point. Respect holds and existing priorities. For station work, identify the first failing step on the ordinary site, from entering the station to finding a shop, gate or exit. State where verified guidance ends. Label preview-only evidence.
- Reuse the active branch. Keep one current preview per task and prefer a commit over repeated Cloud exports. Preserve required comparisons. Once acceptance passes, finish the required handoff and leave optional polish in follow-ups.
- After two unsuccessful fix rounds, stop and report the reproduction, attempts and decision needed. Resume on new evidence or a revised brief. Unresolved blockers stay open.
- Use completion events or a blocking wait. Check status on completion, a real timeout or request. Skip polling and unchanged updates. Hand off the revision, result and remaining gap once.
- Run named tests while iterating. Reuse results only for identical inputs, revision and environment. Read the summary first and only the relevant log excerpt. Retain mandatory CI, independent review, visual, safety and release checks.

## Yamanote campaign

Only the assigned Yamanote integrator follows [the campaign runbook](docs/release/yamanote.md) on assignment, resumption and completion events. Read the YAMANOTE criteria in `docs/release/plan.yaml`, reconcile in-flight work and holds, then select the first eligible player journey. Workers keep their own brief. This entry grants no queue ownership or release authority.
