# Choosing and reviewing scene work

## Whole-scene priority

Across GTEki, Codex and Claude Code use this rule for new visual briefs, resumed work and review. Keep existing assignments, holds, campaign order and release gates. This rule grants no queue or expansion authority.

1. **Choose a place.** Within eligible work, compare the ordinary player view with online footage or a photo of that location before dispatch. Pick the biggest visible gap that affects recognition, orientation or the feel of the walk. Consider the space, light, materials and station landmarks together. In the existing brief, link the reference and baseline. Name the space or stretch, its boundaries and what a passenger should notice. Use one outcome even when several assets contribute.
2. **Batch small details.** If a change needs zoom, a pointer or an explanation to appreciate, note it once for the next relevant scene pass. Skip a separate brief, PR or repair for it. Do not grow the scope to clear the list. If only minor polish remains, move to another eligible scene or stop. A reproducible navigation, collision, accessibility or safety failure can stand alone at any scale. Record the failing action and verify its correction directly.
3. **Check the first impression.** Give the independent reviewer a three-second look at each matched before/after pair. Use full frames at normal play size with UI on for desktop and phone-low. For motion, use the same stretch at normal speed. Ask “What changed for the passenger, and which view works better?” Record the first answer per tier before revealing the goal. Use no crops, added annotations, zoom or diff overlays. Keep the full pair in the handoff. If the reviewer cannot identify the intended gain unaided on a target tier, the visual change fails. Test counts and camera matches cannot establish visual impact.
4. **Stop polishing.** On a miss, revisit the main gap or park the change. Spend a repair only on a different approach to the same outcome. After two unsuccessful repairs across sessions and models, stop and return to triage. Keep unresolved defects open. A visible improvement still needs the normal walk, technical and art checks under the [acceptance criteria](../acceptance.md).

For example, at [Exit 35](https://github.com/nurockplayer/gteki/pull/2676), judge whether the stair entrance is recognizable on approach. The yellow paving and wall rails belong in that view together. A sign pointing straight when the route turns right merits its own navigation fix. Verify the turn from the passenger’s view.

## Ikebukuro pilot · JR Central 2 ↔ Exit 35

The following detailed loop applies only to this walk. Use this loop for player-visible scene work including placement, signage, lighting and asset changes. Keep one record in the existing issue, brief or handoff. The assigned lead owns the queue and acceptance. One worker owns the edit. Use current fleet routing. Assign implementation and independent review to different model families when available. Follow the existing review gate. A change of model, session or branch carries the same goal and attempt count forward.

### 1. Pick the passenger problem

Check current assignments, holds and open work. Apply whole-scene priority to authorized, unclaimed Ready items. On the ordinary site, record the first failed action or view, where reliable guidance ends and one observable result a passenger should achieve. Link the issue or [journey row](../release/journey.md). For a preview-only scene record the entry and limits explicitly. Freeze the view, scope, exclusions, test and stop condition before dispatch. If the goal already passes, return the evidence and move on.

### 2. Look online before editing

Open a relevant real photograph or video frame online for the target location and direction. Start with operator material and the existing [station views](station-references.md). Check the current source even when reusing a link. A search snippet, map, render or model thumbnail cannot establish appearance. Record the URL, creator, capture date if known, review date with zone, video timecode if applicable, view ID and what the image actually shows. Separate unknowns from observations. Compare to the current game frame at passenger height and name the discrepancy that matters.

Follow the [reference policy](references.md). Keep media out of Git and the build. A photo cannot establish exact dimensions, access or collision. If sources conflict, seek a second angle or date. If the target remains unsupported, park that part with the missing evidence. Never fill the gap by guessing. Reuse the evidence within this slice while the target and sources remain valid.

### 3. Choose assets for the scene

Follow the [family index](../assets/reuse.md) per functional part. Stop searching once a candidate meets the frozen view, function, quality and budget.

1. Reuse the best local model, generator or station example. Adapt only real differences. Keep navigation and placement local.
2. For remaining gaps, search free model libraries by Japanese and English names. Inspect the actual candidate and check the author's terms for each component against [project rights decisions](../map/data-rights.md). Record URL, author, license/version, attribution, modifications and redistribution terms. Check silhouette, controls, dimensions, material and texture costs on both tiers. Reject unclear rights or unusable assets and record why. Keep attribution and provenance with any import. Escalate unresolved rights decisions through the existing rights lane.
3. Only after documenting both searches, build the missing part. Choose tools by need. [Claude 3D Builds](https://support.claude.com/en/articles/19151300-get-started-with-claude-3d-builds) can supply a dimensioned CAD source when available and authorized. Keep private inputs local. For unattended geometry use [Sculta](../../tools/blender/sculta/README.md) for parametric hard surfaces or the existing [Blender factory](../../tools/blender/README.md) for shapes, UVs, materials, optimization and GLB export. Check units and axes on import. Keep editable sources and validate full and mobile outputs. No new service or paid generation is required.

### 4. Build, judge and return

The lead checks the observation and selection before authorizing edits. A worker missing either returns the research gap first. Inspect one complete passenger view in game before expanding or pinning visual regression tests. Register new models and variants in their owning catalog and family entry in the same PR. Preserve the best close-up quality.

Compare reference, baseline and candidate at the [same camera](../qa/capture-compare.md) on desktop and phone-low. For visual improvements, run the first-impression check above before detailed inspection. Replay the original passenger action with UI on and check approach, return, obstruction and performance where affected. Record revision, device, pose, evidence and actual test results. The lead verifies the result independently. Keep technical regression, intended improvement and whole-scene readiness separate. Preserve required CI, review, art approval on the judged frames and release gates. A preview or merge alone cannot establish production acceptance.

- **Pass** — stop polishing. Return the revision and evidence. After authorized delivery, repeat the passenger action on the live build. Feed the next observed failure back into triage.
- **Repair** — only for a failed criterion. Record the observed failure and one changed hypothesis. After two unsuccessful repair rounds, park the item. Resume only on new evidence or a revised brief. A different worker inherits the history.
- **Blocked** — record the missing evidence, dependency or decision and the condition to resume. Keep the issue open. Respect Owner pauses and fleet holds. No unrelated work enters this slice.

Give the next worker the record and this document explicitly, including in sessions that predate these rules. After each disposition the assigned lead rechecks the live queue using the same selection rule. Stay within this walk and the assigned scope. A worker hands back once and stops. With no eligible work, leave the handoff and wait for a real event.

### Worked decision · Exit 35 upper stairs

Retrospective example, 2026-12-28 JST. The question in [#2653](https://github.com/nurockplayer/gteki/pull/2653) is whether the street becomes visible before the last step. Daikokuya’s [directions](https://kaitori.e-daikoku.com/jewelry/shop/ikebukuro-kaitori/) show a [yellow 35 arrow](https://shichi.e-daikoku.com/images/shop/ikebukuro-kaitori/route/jr4.jpg), the [indoor approach](https://shichi.e-daikoku.com/images/shop/ikebukuro-kaitori/route/ikebukuro-kaitori_jr5.jpg) and [street frontage](https://shichi.e-daikoku.com/images/shop/ikebukuro-kaitori/route/jr7.jpg). Capture dates unknown. These views bracket the transition but do not establish exact sightlines from a tread. See [street references](../qa/ikebukuro-delivery.md) for additional context.

At sample 118 (about 194 m), compare the same desktop and phone poses on `57ce06ed1` and `888e6f803`. A blank area beyond the stairs gives way to a building and trees. Reuse the street and daylight already in the scene. Stop the asset search here. No model import, new geometry or change to navigation follows from this observation. These stills alone cannot certify motion, a real phone, art approval or deployment. Keep the active PR’s review and repair history.

### Copy into the brief and update in place

```text
Issue / owner / worker / base SHA / scope and exclusions:
Entry / first failure / last verified point / passenger pass condition:
Online source / author / dates and zone / frame / observation / unknown:
Stretch / full baseline / biggest gap / intended first impression or defect:
Details batched or deferred:
Local candidates / free candidates and rights / choice or missing part:
Lead decision / named test / stop condition:
Head SHA / desktop and phone evidence / journey replay / test result:
Desktop and phone first answers or reproduced defect and retest:
Technical / change / whole scene / art and release status:
Repairs used (0–2) / finding / disposition / next evidence or eligible item:
```

Mark a skipped search stage with the earlier candidate that satisfied the goal. Leave unknown dates and unrun checks explicit.
