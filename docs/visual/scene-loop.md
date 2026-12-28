# Ikebukuro scene pilot · JR Central 2 ↔ Exit 35

Only this walk is in scope. Use this loop for player-visible scene work including placement, signage, lighting and asset changes. Keep one record in the existing issue, brief or handoff. The assigned lead owns the queue and acceptance. One worker owns the edit. Use current fleet routing. Assign implementation and independent review to different model families when available. Follow the existing review gate. A change of model, session or branch carries the same goal and attempt count forward.

## 1. Pick the passenger problem

Check current assignments, holds and open work. Pick one authorized, unclaimed Ready item. On the ordinary site, record the first step that fails, where reliable guidance ends and one observable result a passenger should achieve. Link the issue or [journey row](../release/journey.md). For a preview-only scene record the entry and limits explicitly. Freeze the view, scope, exclusions, test and stop condition before dispatch. If the goal already passes, return the evidence and move on.

## 2. Look online before editing

Open a relevant real photograph or video frame online for the target location and direction. Start with operator material and the existing [station views](station-references.md). Check the current source even when reusing a link. A search snippet, map, render or model thumbnail cannot establish appearance. Record the URL, creator, capture date if known, review date with zone, video timecode if applicable, view ID and what the image actually shows. Separate unknowns from observations. Compare to the current game frame at passenger height and name the discrepancy that matters.

Follow the [reference policy](references.md). Keep media out of Git and the build. A photo cannot establish exact dimensions, access or collision. If sources conflict, seek a second angle or date. If the target remains unsupported, park that part with the missing evidence. Never fill the gap by guessing. Reuse the evidence within this slice while the target and sources remain valid.

## 3. Choose the smallest suitable asset

Follow the [family index](../assets/reuse.md) per functional part. Stop searching once a candidate meets the frozen view, function, quality and budget.

1. Reuse the best local model, generator or station example. Adapt only real differences. Keep navigation and placement local.
2. For remaining gaps, search free model libraries by Japanese and English names. Inspect the actual candidate and check the author's terms for each component against [project rights decisions](../map/data-rights.md). Record URL, author, license/version, attribution, modifications and redistribution terms. Check silhouette, controls, dimensions, material and texture costs on both tiers. Reject unclear rights or unusable assets and record why. Keep attribution and provenance with any import. Escalate unresolved rights decisions through the existing rights lane.
3. Only after documenting both searches, build the missing part. Choose tools by need. [Claude 3D Builds](https://support.claude.com/en/articles/19151300-get-started-with-claude-3d-builds) can supply a dimensioned CAD source when available and authorized. Keep private inputs local. For unattended geometry use [Sculta](../../tools/blender/sculta/README.md) for parametric hard surfaces or the existing [Blender factory](../../tools/blender/README.md) for shapes, UVs, materials, optimization and GLB export. Check units and axes on import. Keep editable sources and validate full and mobile outputs. No new service or paid generation is required.

## 4. Build, judge and return

The lead checks the observation and selection before authorizing edits. A worker missing either returns the research gap first. Change one example and inspect it in game before expanding or pinning visual regression tests. Register new models and variants in their owning catalog and family entry in the same PR. Preserve the best close-up quality.

Compare reference, baseline and candidate at the [same camera](../qa/capture-compare.md) on desktop and phone-low. Inspect whole frames. Replay the original passenger action with UI on and check approach, return, obstruction and performance where affected. Record revision, device, pose, evidence and actual test results. The lead verifies the result independently. Keep technical regression, intended improvement and whole-scene readiness separate. Preserve required CI, review, art approval on the judged frames and release gates. A preview or merge alone cannot establish production acceptance.

- **Pass** — stop polishing. Return the revision and evidence. After authorized delivery, repeat the passenger action on the live build. Feed the next observed failure back into triage.
- **Repair** — only for a failed criterion. Record the observed failure and one changed hypothesis. After two unsuccessful repair rounds, park the item. Resume only on new evidence or a revised brief. A different worker inherits the history.
- **Blocked** — record the missing evidence, dependency or decision and the condition to resume. Keep the issue open. Respect Owner pauses and fleet holds. No unrelated work enters this slice.

Give the next worker the record and this document explicitly, including in sessions that predate these rules. After each disposition the assigned lead rechecks the live queue and takes the next independent Ready item on this walk within its authority. A worker hands back once and stops. With no eligible work, leave the handoff and wait for a real event.

## Worked decision · Exit 35 upper stairs

Retrospective example, 2026-12-28 JST. The question in [#2653](https://github.com/nurockplayer/gteki/pull/2653) is whether the street becomes visible before the last step. Daikokuya’s [directions](https://kaitori.e-daikoku.com/jewelry/shop/ikebukuro-kaitori/) show a [yellow 35 arrow](https://shichi.e-daikoku.com/images/shop/ikebukuro-kaitori/route/jr4.jpg), the [indoor approach](https://shichi.e-daikoku.com/images/shop/ikebukuro-kaitori/route/ikebukuro-kaitori_jr5.jpg) and [street frontage](https://shichi.e-daikoku.com/images/shop/ikebukuro-kaitori/route/jr7.jpg). Capture dates unknown. These views bracket the transition but do not establish exact sightlines from a tread. See [street references](../qa/ikebukuro-delivery.md) for additional context.

At sample 118 (about 194 m), compare the same desktop and phone poses on `57ce06ed1` and `888e6f803`. A blank area beyond the stairs gives way to a building and trees. Reuse the street and daylight already in the scene. Stop the asset search here. No model import, new geometry or change to navigation follows from this observation. These stills alone cannot certify motion, a real phone, art approval or deployment. Keep the active PR’s review and repair history.

## Copy into the brief and update in place

```text
Issue / owner / worker / base SHA / scope and exclusions:
Entry / first failure / last verified point / passenger pass condition:
Online source / author / dates and zone / frame / observation / unknown:
Game view and baseline / discrepancy:
Local candidates / free candidates and rights / choice or missing part:
Lead decision / named test / stop condition:
Head SHA / desktop and phone evidence / journey replay / test result:
Technical / change / whole scene / art and release status:
Repairs used (0–2) / finding / disposition / next evidence or eligible item:
```

Mark a skipped search stage with the earlier candidate that satisfied the goal. Leave unknown dates and unrun checks explicit.
