# Station production · reference views

Run after the data and asset inventory, before dressing a station. Repeat after changes to layout, lighting or assets. Start from [M03](../../pilots/shin-koenji/references.json). Its camera links open directly on the opt-in dev server. Keep the [existing links-only policy](references.md). No fetched media belongs in Git, a texture atlas or a public build.

1. Assign a stable name to each area and direction. Include both gate approaches, both tracks, street, landings and each turn a player must discover. Leave unmatched areas in context with nulls. Separate capture date, publication or revision date and review date. Save creator, canonical page, license and timecode where applicable. Check license on each file. Metadata alone cannot substantiate a visual observation.
2. Keep permitted originals in a local cache by station. For an authorized local video, use e.g. `ffmpeg -i "$MOVIE" -ss 00:00:47 -frames:v 1 -vf "scale=1280:720:force_original_aspect_ratio=decrease" "$CACHE/E1-out-47.png"`. Record the timestamp and transformation alongside the source. Where reuse is unclear keep only links and notes. Never infer scale from a single perspective.
3. In the existing inspector copy a first-person link. Match track side, vanishing point, eye line and landmarks. Preserve the original camera between builds. Put the link and name in views with the photo source, seen and decision. Verify the rendered pose and image, including occlusion. Check proportions, surface finish, light direction, equipment and legibility separately. Keep historical conflicts visible.
4. For a station present in both builds, pass the same views to [capture-compare](../qa/capture-compare.md) with two commit refs. For example run the following from the root with a fresh output directory.

```sh
jq --arg a "$BASE" --arg b "$HEAD_SHA" '{commits:[$a,$b],devices,views}' "$LIBRARY" > "$CACHE/compare.json"
```

For an opt-in pilot with ignored generated inputs, run the station's README recipe in each worktree. Open each link against that build, changing only the port. The standard clean-build runner does not stage those inputs. Compare photo, baseline and candidate side by side privately. Record the GPU, viewport, tier and actual pose. Refuse blank or mismatched frames. Repeat with UI on during normal play, then replay both directions, obstacle probes and frame sampling. Report visual mismatches separately from traversal results. Reuse catalog variants first. Keep unresolved assets explicit and never turn a visual match into route verification.

For video, use one record per video ID, second and subject. Mark creator chapters C, independently sampled moments V with the original review record, and unobserved leads as metadata. A V record supports only what was visible then. Treat a continuous traversal, timing, dimensions and current operation as separate questions. See [the shared decision record](https://github.com/nurockplayer/gteki/issues/2324#issuecomment-8102902614).

In each direction inspect the last visible sign before a turn, the decision point, and the next confirming landmark at normal play speed. Include one unmatched view to make the evidence gap visible. Log at least route completion, collision stops, frame count and p95 per tier. Keep real-time movement separate from the fixed-step collision test. Compare cost on the next pilot by counting new variants, reused parts, manual corrections and time spent building and reviewing.
