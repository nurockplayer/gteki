# GTEki GIS data factory

An isolated TypeScript/ESM package for acquiring, inspecting and converting the bounded sources in Issue #10. Requires Node 26 and pnpm. All implementation and reports stay under `tools/gis/` and `docs/gis/`; the station and shared-core packages are not inputs or outputs of this lane.

Every normalized object is **UNVERIFIED**. Candidate graphs have `routable: false`; GLBs have `navigation_use: NOT_FOR_ROUTING` and `geometry_status: UNVERIFIED_RAW_CONVERSION`. File inspection, codelist labels and successful conversion do not establish public access, current conditions, floor alignment, accessibility or a passenger route. Source-native floor labels remain separate, and missing heights are never derived from a floor name.

## Generate a private 3D station model

From the repository root, install the GIS dependencies below. Install with
`pnpm install --frozen-lockfile` at the root as well if you want the optional offline viewer.
Give the factory a profile and a local source file. It never downloads data or registers a station.

```sh
pnpm --dir tools/gis gis station-build sources/stations/tokyo.json "$HOME/Downloads/13101_chiyoda-ku_ubld-mlit_2023_citygml_1_op.zip" --viewer
```

The profile's `member` selects the exact ZIP entry. The SHA-256 pins the **extracted GML**,
so an already extracted file also works. Use the individual GML for large municipal
archives. The ZIP reader checks all paths and enforces 512 MiB per entry and total.
Keep inputs and outputs outside Git.

| Profile in `tools/gis/sources/stations/` | Input | Scope |
| --- | --- | --- |
| `tokyo.json` | [UC23-05 sample ZIP](https://assets.cms.plateau.reearth.io/assets/f9/3d8356-9c45-4096-96b5-b52b02a166a4/13101_chiyoda-ku_ubld-mlit_2023_citygml_1_op.zip) | Tokyo Station area, including surrounding underground spaces and provisional features |
| `tokyo-b1.json` | [2025 Chuo catalogue](https://www.geospatial.jp/ckan/dataset/plateau-13102-chuo-ku-2025) | Tokyo Station B1 passage, `udx/ubld/53394611_ubld_6697_op.gml`. Its frame is independent of the UC23-05 sample. |
| `shinjuku.json` | [Shinjuku member](../../stations/shinjuku/sources/underground-section.md) | Underground structures from the 2025 release |
| `ikebukuro.json` | [Toshima member](../../stations/ikebukuro/docs/underground-section.md) | Partial underground concourses from the 2025 release |
| `shibuya.json` | [2025 Shibuya catalogue](https://www.geospatial.jp/ckan/dataset/plateau-13113-shibuya-ku-2025) | Underground Shibuya Station area, B1–B3, from the 2025 release |

For `shibuya.json`, extract `udx/ubld/53393596_ubld_6697_op.gml` from the catalogue's CityGML
archive to a folder outside Git and pass that file:

```sh
pnpm --dir tools/gis gis station-build sources/stations/shibuya.json /path/outside/repo/53393596_ubld_6697_op.gml --viewer --repair-batches 8
```

The source groups B1–B3 as one storey. It does not cover the entire railway or all shop
interiors. The origin is a rounded reference inside the source envelope, not a station pin.

For another PLATEAU underground tile, copy a profile, check its rights and attribution,
pin the source member and digest, and choose a local origin (latitude, longitude).
The origin is a coordinate reference only. For alignment with an existing world,
use its horizontal origin and account for its height datum. EPSG:6697 input uses
latitude, longitude and T.P. height. The GLB uses metres, +X east, +Y height and −Z north.

The command prints a JSON receipt with `output` under `$GTEKI_GIS_STORE/out/stations/`.
Each successful run creates a new directory with:

- `station.glb` with separate meshes for available semantic categories and source metadata.
- `report.json` with attribution, frame, source and model digests, Room and polygon inventory,
  skipped references, unclassified features, rejected geometry and triangle counts.
  The `walk` field records collision statistics and a tested preview entry in GLB metres.
  Its `clearMetres` is a horizontal sweep length, capped at 24 m. It is not a destination distance.
- `features.json` (`gteki.station-features/1`), an index from drawn triangles to source objects.
  Each `spans` row gives a `category`, the `first` triangle and `count` in that category's GLB
  primitive, and a `feature` row number. `features` rows hold the source class, `gml:id`,
  `gml:name` and `parent` row. `unlocated` lists named objects that contain no geometry,
  such as storeys. No triangle is assigned to them. Names are source text and UNVERIFIED. They do
  not identify a shop or a floor. Only this file holds them, so keep it private.
- With `--viewer`, open `index.html` directly in a WebGL2 browser. Rotate, zoom, switch to a
  north-up plan, toggle the ceiling or cut a height range with the two sliders. Colour encodes
  floor height. Materials are illustrative.

### First-person preview

Choose **一人称で歩く** in the offline viewer. Move with WASD and drag to look, or use
the on-screen stick and drag with another finger. Esc or **歩行を終了** restores the
inspector. The floor grid shows one-metre intervals. Both lighting and colours are
illustrative. The camera is 1.58 m above the selected floor.

The builder and browser index the same GLB triangle buffers. Only floor faces with a
rise/run of at most 0.25 can support footsteps. The kernel checks a 0.22 m radius
footprint and 1.75 m body along the entire move. An abrupt step, unjoined edge, steep
surface or missing floor interrupts the sweep. Differently subdivided edges can
touch along only part of their length. Only the covered part counts. Where flat
meshes overlap, the full swept footprint must have support at one exact elevation.
Other levels, walls (both exterior and
interior), doors, windows, ceilings and fittings can block the body. Hiding a layer
in the inspector never removes its collision geometry.

The automatic search tries up to 48 standable points, preferring broad floor triangles.
It requires at least two metres of reversible movement. If the search finds no such
point, `walk.entry` is null and the viewer stays in inspection mode. A valid entry
only demonstrates local support in this model. The viewer does not open doors or
assume access to a paid or private area. Missing walls can leave
openings and unmatched seams can stop movement on a visually continuous floor.

### Stair and connectivity diagnostics

Open **接続を調べる** to review a location in plan. Select a category and use the arrows
to step through observations. A and B mark the actual ends of a flight or a failed
crossing. **階段下から試す** starts a separate preview on the lower landing. Use
**階段を上る** or **階段を下りる** beside a checked landing to cross along the checked line.
This can show a flight even if it is disconnected from the default start.

The report stores the following under `walk.analysis`, in the same GLB metre frame.

- `flights` lists straight runs of four or more matching rectangular treads in floor
  and fitment meshes. Irregular or curved stairs and ramps represented without steps
  may be missed. Repeated steps alone cannot distinguish stairs from escalators.
- `links` indexes flights with two standable floor landings and a supported, clear
  corridor between them. The corridor follows the centreline. If that fails on a broad
  flight, parallel lines 0.25 m apart within its width get the same check, nearest first.
  One is used only if the next line out on that side is clear too. `low` and `high` lie on
  the line used. Two flights in one line can meet at a platform that is not floor. If the
  whole way over both and the measured platform passes the same check, they form one link
  under the lower `flight`. `flights` then lists both, and `landing` gives the foot positions
  between which the crossing is level. The platform itself never becomes floor.
  `rejected` records the first failed centreline check per other flight.
  Height is a measured elevation, never an inferred storey number.
- `reach` samples one point per metre cell per level where possible, plus the
  starting point and stair ends. Horizontal edges require reversible swept movement.
  An edge that bends along a side lane must also pass a continuous walk of its whole path,
  there and back: steps of at most 5 cm, each from where the last one ended, within 1 mm of
  the height of every waypoint. Every repair passes the same walk. It starts on the stored
  sample at either end and covers that one connection, never several edges in a row.
  A straight edge is only swept whole.
  `components` counts sampled groups, `reachable` counts samples connected to the start,
  and `links` records which ends join other samples and which flights the start reaches.
  A missing start has zero reachable samples.
- `reach.repairs` records short, reversible paths found between separate sampled
  groups on a finer local grid. Each `path` is a sequence of foot positions,
  not a straight line between its ends. `sizes` lists the original group sizes
  in path order. These counts can recur across paths and must not be summed.
  The search prioritises large groups and possible connections through small
  intermediate ones. `totals.untriedRepairs` counts candidate pairs skipped
  when the search runs out of probes. See `--repair-batches` below.
- `deadEnds` are narrow spur tips across all sampled groups. `breaks` are nearby positions
  with a failed direct crossing and no short detour, excluding likely walls.
  `fromStart` counts the findings on the start side, listed first.
  The first `fromStart.targets` breaks show one approach per distinct unreached
  group, largest first, subject to the detail limit. `fromStart.targetSamples`
  counts their samples once each. A break's `target` is the one-based index of
  the B-side group in the full isolated list. A null target means A and B already
  connect by a longer detour. `targetSamples` is zero for a detour. A high count
  is a reason to inspect the geometry, never permission to cross it.
  `isolated` identifies other groups, largest first. Each list shows at most 200
  examples. See `totals` for full counts. Narrow passages, diagonal openings, missing
  geometry and intentional closures can all look disconnected. No finding repairs
  a gap, grants access or certifies a real-world route.

When `totals.untriedRepairs` is not zero, `station-build ... --repair-batches N` searches
further in the same run. N is the total number of batches, from 1 to 16, counting the
default first one. Each batch has the same probe budget and can take as long as the default
search. It takes up the queue where the last batch stopped, keeps the connections already
found and repeats no search. The run stops early when no pair is left.
`reach.repairBatches` then lists the pairs `tried`, the `merges`, the `probes` and the
pairs `remaining` for each batch. More batches only find further passages the body can
already walk. They never cross a wall, step or gap.

Only inline semantic polygons are built. References are counted without reconstructing
missing geometry. Virtual closures and unclassified solids are omitted. Coincident triangles
are drawn once, keeping the first category. A mismatched digest, unsupported CRS or lack of
usable floors stops the build. Review the inventory and source coverage before reuse.
Room counts are source object counts. No store identity, floor number, walkable connection,
fare boundary or accessible route can be inferred from this model alone.

### Check a finished build

Three tools read one finished `station-build` output. They work offline, take absolute paths and
leave that output unchanged.

| Question | Tool | Result |
| --- | --- | --- |
| What stops the body at a failed crossing? | `station-sections` | A new private folder |
| Which floor depends on each stair, and what changed since an earlier build? | `station-impact` | JSON on standard output |
| Can the body walk the whole way to each stair and back? | `station-replay` | JSON on standard output |

Every result is `NOT_FOR_ROUTING`. Read all three with these limits:

- **Access:** the tools infer everything from the faces of the model, for a body of 0.22 m radius
  and 1.75 m height. A door face always stops that body. Opening, locks, fare gates, hours and
  permission to pass are unknown, and lifts are not followed.
- **Position:** matching digests, CRS, origin and axes show that files belong together and share
  one frame. They do not show that the source lies where the real station does.
- **Coverage:** a source can leave out railway areas, passages, stairs or shops. A gap, a flight
  without a link or unreached floor can be missing data and is no proof of a barrier. Compare the
  scope of the profile and `inventory` in `report.json`.
- **Names:** no result identifies a shop, a brand or a floor number.

### Sections through failed crossings

`station-sections` cuts the model upright along each crossing in `walk.analysis.reach.breaks` and
measures what stops the body there:

```sh
pnpm --dir tools/gis --silent exec tsx src/station-sections.ts /path/to/station-output
pnpm --dir tools/gis --silent exec tsx src/station-sections.ts /path/to/station-output 0 2
```

The optional numbers are positions in that list, from 0. Without them all of it is drawn. The
report keeps at most 200 breaks, so `retained` in the receipt can be lower than `total`.
`report.json`, `station.glb` and `features.json` must come from the same build. An output without
`features.json`, or with a break that this code does not reproduce, has to be built again.

The receipt's `output` is a new directory under `$GTEKI_GIS_STORE/out/station-sections/`. It holds
`index.html`, a Japanese page of drawings that loads nothing, and `sections.json` with the
measurements. Both are extracts of the source with coordinates, `gml:id` values and the credit, so
keep them private. Source names stay in `features.json`.

The body walks the straight line from A and from B in steps of at most 5 cm. Each walk ends with
the `findings` at the first place where it cannot stand:

| `kind` | Measured in the model |
| --- | --- |
| `obstacle` | A face is inside the space of the body. `category` tells a wall from a door or a fitting. |
| `steep` | The floor is steeper than a rise/run of 0.25. |
| `step` | The floor changes height by `rise`, at most 0.35 m. |
| `gap` | No face is classified as floor under part of the body, over the length `along` and width `across`. `null` means that no floor ends it nearby. |
| `seam` | The same, but narrower than 5 mm. Two surveyed pieces may just not quite meet. |
| `unresolved` | The body stops and none of these can be shown. |

`between` lists the faces that the body meets on this line at any height a walkable floor from A
to B could have. `clearance` is the nearest face other than floor. It is a distance, not a reason.
The receipt counts walks, two per break, and one walk can count under several kinds. `passes`
counts those that reach the other end in small steps.

A `door` obstacle is a door drawn in the model, open or shut in reality. A `gap` can have a real
floor: references, unclassified faces and unsurveyed places are not converted. Only the straight
line is examined, not a way round. Triangle numbers are positions in exactly this `station.glb`,
and `feature` is a row of its `features.json`.

### Stair impact

`station-impact` closes each reachable stair link, each pair of them and one optional group, and
counts the floor that the body then no longer reaches from the start:

```sh
pnpm --dir tools/gis --silent exec tsx src/station-impact.ts /path/to/station-output
pnpm --dir tools/gis --silent exec tsx src/station-impact.ts /path/to/station-output --group 0,2
pnpm --dir tools/gis --silent exec tsx src/station-impact.ts /path/to/station-output /path/to/earlier-output
```

`--group` takes the `flight` of each link, which is its first flight. It also works with an earlier
output. The command writes no file. A loss is a result, and only an error exits with 1.

- **Cells** are the grid samples of `reach`, at most one per square metre and level. `grid` counts
  all of them and those reachable from the start. They compare the extent of floor. They do not
  measure an area, passengers or shops.
- **Landings** and the start are samples but not cells, so `grid` is lower than `samples` and
  `reachable` in the report. One more stair to floor that was already reached adds no cells.
- `stairs` has the `lostCells` of each link closed alone. `bypassed` means that both its landings
  stay reachable. `alternatives` then names the links that every other way round needs. The list is
  empty when no single link decides that.
- `pairs` closes two links at once. `incrementalCells` are lost only because both are closed. Links
  that replace each other come first. `group` gives the same for `--group`.
- `unreached` lists floor that nothing leads to from the start. `theoreticalCells` is what a way in
  would add if there were one, not a sign that one exists.
- `rejected` counts flights without a link. Nothing is known about where they lead.

An alternative is conditional. In this synthetic result, closing link 0 loses nothing, but only
while link 2 stays open:

```json
{
  "stairs": [{ "flight": 0, "flights": [0, 1], "lostCells": 0, "bypassed": true, "alternatives": [2] }],
  "pairs": [{ "links": [0, 2], "lostCells": 64, "incrementalCells": 64 }]
}
```

It does not say that link 2 is open to passengers. Only walkable floor and detected straight
flights connect the model, so a lift or a curved stair can be another way that is missing here.

With an earlier output of the same source, `comparison` shows what changed since, such as newly
detected stairs. Both builds need the same source digest, frame and start, and this code must
reproduce both. They also need the same `--repair-batches`, unless the shorter search had nothing
left to try. Cells are matched by exact position. `gainedCells` are in both builds but reachable
only in the new one, `lostCells` only in the earlier one. `onlyHere` and `onlyBaseline` count
cells without a counterpart. Added `landings` are no gain by themselves.

The comparison sets two analysis results side by side and walks nothing. A replay takes one build
and walks one way to each reachable link and back. Run it on the new build as well, because gained
cells do not show that a body gets through in small steps.

### Stair replay

`station-replay` checks that a body can walk in small steps to the stairs that a finished build
calls reachable. Pass one `station-build` output as an absolute path:

```sh
pnpm --dir tools/gis --silent station-replay /path/to/station-output
```

It works offline, reads only `report.json` and `station.glb`, and writes no file. First it runs
the reachability analysis again. The model must have the reported SHA-256 and the result must
equal the report exactly, so an output from before a change to the analysis may have to be built again.

Then it walks from the start over each reachable stair link and back. Steps are at most 5 cm,
each from where the last one ended, and the body must come within 1 mm of every sample on the
way, height included. This also covers what `reach` does not walk: straight edges, and all edges
of the way in a row. Stairs are crossed with the same code as in the viewer.

The JSON on standard output has one `routes` row per link, counted by `status` in `totals`:

- `verified`: the body got there and back.
- `failed`: `failure` gives the `reason`, the `trip` (`out` or `back`), the last position `at`
  and the point it was walking `toward`.
- `unreachable`: the report does not connect the link to the start.
- `skipped`: the model has no start.

`rejected` counts flights without a link, which are not walked. A failed route or an error exits
with 1. Unreachable and skipped links do not.

`verified` covers one way, the one with the fewest samples, through an UNVERIFIED model. It says
nothing about other ways or the floor beside it. The result is `NOT_FOR_ROUTING` and grants no
passage.

### Cross-floor connection acceptance

Run `station-vertical` on a GTEki directory. Optionally pass a fixed reference directory second
and/or a private `station-build` directory. Each station input supplies `station.json`,
`graph.json` and `pois.json`. The command uses the repository's dependency-free station
schema sources for the same preflight as the app. It needs no root install.

```sh
pnpm --dir tools/gis gis station-vertical "$PWD/stations/shinjuku/gteki"
pnpm --dir tools/gis gis station-vertical "$PWD/stations/ikebukuro/gteki" /private/reference/gteki --model /private/ikebukuro-build
```

Read `verdict` on stdout. A completed run writes `vertical.json` and a self-contained
`index.html` beside it under the private store, even on a finding. Invalid input fails the command.
The unit is one direct graph edge between different floor IDs. Same-floor fragments are
listed separately. Splitting a staircase at a mezzanine gives two checks. No other elevator
stops are inferred. Counts do not represent distinct machines.

The reference must share the station, synthetic status and ENU origin. Stable edge IDs
pair the records. A new or missing edge, a different floor, device, direction, closure,
fare condition, step or wheelchair flag, or service window needs investigation. Reversing
a bidirectional record is immaterial. The landing comparison uses the station contract's
endpoint tolerances of 1 m horizontally and 0.10 m vertically. Display heights are excluded.
A missing reference or insufficient evidence leaves a check incomplete unless it already fails.
An unchanged version is a consistency control, never independent evidence.

The directed entry and exit checks concern local graph incidence. They exclude the edge
itself and closed edges. They do not calculate a journey through gates or opening hours.
With `--model`, a matching station ID, horizontal origin and vertical datum are mandatory.
The tool checks the GLB digest and embedded provenance and runs the existing walking body's
support and clearance test at each known landing in metres, converting ENU to east, up,
minus north. A failed probe can mean missing model coverage. Without the model there is no
collision test. Neither endpoint support nor a report pass proves the intervening flight,
lift car, escalator operation, right of way or real-world accessibility. Nothing is published.

### Street landings and model coverage

```sh
pnpm --dir tools/gis gis station-landings "$PWD/stations/ikebukuro/gteki" /private/ikebukuro-build
```

This joins the same direct cross-floor edges to a private `station-build` model. Open the
reported `index.html` offline or read `landings.json`. Counts in `summary.checks` include each
end of each edge. Shared ends appear just once under `landings` with the IDs of all their
edges. Filter by floor or finding to compare street ends with the other end of each flight.

* `supported` uses the full walking body at the original foot. A missing survey height leaves
  this check null. A failure can reflect a model gap, independent of the real entrance.
* `deltaM` is nearest projected floor height minus foot height. `coverageGapM` measures
  plan distance to any floor projection. `planGapM` measures plan distance to a floor face
  within the allowed grade and height band, clipping slopes at the band's edges first.
  A null distance means there is no comparable face or height. A zero distance alone does
  not test the footprint or overhead clearance. No suggested distance is a correction.
* Outside the floor bounds, internal gaps, excess slope, missing body support and interference
  from non-floor parts have separate findings. The report includes local model face indices.

For an EPSG:6668 JGD2011 graph without a vertical datum the tool accepts a model of the
same station at exactly the same horizontal origin with zero height reference. Only x/y
are registered. It keeps all distinct supporting heights at that point. A missing rise
gets a separate `candidateRiseM` only where both ends resolve uniquely and agree with
the operator's floor order. Overlapping lift stops stay ambiguous. Even a unique match
needs source review. Nothing writes heights, moves nodes, opens passages or grants access.
To exercise an entire routed journey, see [station-trip](../../docs/qa/station-trip.md).

### Register surveys to station height

Run this on a GTEki station directory. With no survey it produces a field sheet. Fill a
copy of that sheet with measurements, or use the earlier E27 landings CSV. A matching
`station-build` directory can be supplied independently for a floor support check.

```sh
pnpm --dir tools/gis gis station-elevation "$PWD/stations/shinjuku/gteki"
pnpm --dir tools/gis gis station-elevation "$PWD/stations/shinjuku/gteki" /private/field.csv --model /private/shinjuku-build
```

Use UTF-8 CSV. Keep the target coordinates in local east/north metres. The new sheet
binds rows to the station, graph digest and floor. A node ID must match its coordinates.
Without an ID only a unique match within 1 cm is usable. A lift shaft can have several
stops at the same point. Keep the ID in that case. Do not change the target to a nearby
surface. The six measurement cells can all stay blank. Fill all six to submit a reading.

| Column | Value |
|---|---|
| 實測高度 m | Signed height in metres, positive up. Zero is a reading. |
| 高程基準 | `EPSG:6697` or `LOCAL:<benchmark>` for a shared instrument zero, e.g. `LOCAL:survey-A`. |
| 測量誤差 m | Non-negative absolute error bound in metres. |
| 來源文件與定位 | Survey reference and precise location in the source. |
| 來源授權 | Rights or permission for this use. |
| 測量日期及時區 | ISO timestamp with offset, e.g. `2026-12-27T09:00:00+09:00`. |

For a local datum, enter a local reading and an EPSG:6697 reading on separate rows
for the same landing. Repeat at a second distinct landing. Existing EPSG:6697 graph
heights also serve as controls after adding the ENU origin height. Use different datum
names for different benchmarks. Do not label unconverted ellipsoidal heights, floor
numbers or a station-wide depth as EPSG:6697 observations.

Each control bounds one translation (absolute minus local height, including both
error bounds). The intersection of all control intervals gives the offset and its
uncertainty. Duplicate rows cannot supply a second control. Inconsistent controls
are reported together. No outlier is silently discarded. A common local zero cancels
from an end-to-end difference even without an absolute calibration. Positive rise
means uphill in the stored from-to direction. An uncertain sign, mismatched operator
or inconsistent floor order cannot establish a missing rise.

Open `index.html` in the output directory. `elevation.json` records source and survey
digests, raw observations, alignment controls, intervals, landing diagnostics and all
direct cross-floor connections. `targets.csv` is a fresh blank sheet. The optional
model supplies separate support evidence and unique candidates, never survey controls.
The tool neither propagates a reading to every landing on a floor nor reads display
heights. It never writes the station or changes access. Keep the outputs private.

### Surrounding building outlines

`station-shells` takes chosen buildings from local PLATEAU `bldg` files and writes their LOD1
solids, or LOD2 on request, in the frame of one finished `station-build` output. It downloads nothing.
Write a manifest outside Git. It is an array with one entry per extracted `.gml` file (no ZIP):

```json
[
  {
    "file": "EXAMPLE_bldg_6697_op.gml",
    "member": "udx/bldg/EXAMPLE_bldg_6697_op.gml",
    "sha256": "<64 lowercase hex digits>",
    "source": "https://example.org/dataset",
    "license": "https://example.org/terms",
    "credit": "Example City, 2025",
    "ids": ["bldg_EXAMPLE-1"]
  }
]
```

`file` is relative to the manifest, or absolute. `sha256` pins the GML bytes (`shasum -a 256 <file>`).
`ids` are the exact `gml:id` values of `bldg:Building` objects, each listed once in the whole
manifest. The command does not search by name or distance.

Add `"lod": 2` to an entry to draw the detailed LOD2 solids of all its buildings. To mix both,
list the file in two entries. Each face of a LOD2 solid must be a reference to a roof, wall or
ground polygon of the same building. Anything else stops the run, as does a building without a
LOD2 solid: it never falls back to LOD1. Polygons outside the solid, such as installations, are
not drawn. `shells.json` gives the `lod` of each building and the number of `faces` in a LOD2 solid.

```sh
pnpm --dir tools/gis gis station-shells /path/to/station-output /path/outside/repo/shells.json
node apps/web/tools/station-view-build.mjs /path/to/station-output /path/to/shells-output
```

Use absolute paths. The first command prints a receipt whose `output` is a new directory under
`$GTEKI_GIS_STORE/out/station-shells/`. It holds `shells.glb` and `shells.json` with the frame,
sources, building ids and the digests of both models. A changed station model, wrong digest,
missing or repeated building, or solid that is not closed stops the run.

The second command is optional and needs the root dependencies. It writes `index.html` to the
shells directory and leaves the station directory unchanged. **周辺の建物** shows the outlines
over the overview. They are off at first, while **接続を調べる** is open and during a walk.
They never enter collision, stair or connectivity checks.

Outlines are `NOT_FOR_ROUTING` and `UNVERIFIED`. They show the outside of a whole building at LOD1
or LOD2, not a tenant, door, storey or connection to the station. The digest proves which bytes were read.
`credit`, `source`, `license` and `member` are copied as declared. The tool only checks that the
two links use HTTPS, so check the rights yourself. Nothing here is added to a public station or route.

### Floor plan symbols

`floor-landmarks` finds the symbols of a floor plan that look like samples you boxed in its legend. It
runs before the registration below, offline, on one private PNG. A candidate is a place on the image and
the kind it resembles, never a position in the station. Symbols are often drawn beside what they stand
for, or point at something else, so the tool names no equipment, entrance, store, fare boundary or route.

To box the samples of your own plan and download its `samples.json`, open the offline input page [floor-landmarks-samples.html](floor-landmarks-samples.html) in a browser.

This example draws its own plan, with two samples in a legend at the top and three symbols below:

```sh
mkdir -p /tmp/floor-example
pnpm --dir tools/gis exec node --input-type=module - <<'EOF'
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
const plan = new PNG({ width: 400, height: 240 });
const dot = (x, y, grey) => plan.data.set([grey, grey, grey, 255], 4 * (y * 400 + x));
for (let y = 0; y < 240; y++) for (let x = 0; x < 400; x++) dot(x, y, 225);
const ink = {
  stairs: (u, v) => v > 1 - Math.floor(u * 5 + 1) / 5,
  lift: (u, v) => Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) > 0.4 || Math.hypot(u - 0.5, v - 0.5) < 0.2,
};
const draw = (kind, left, top, size) => {
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [u, v] = [x, y].map(at => ((at + 0.5) / size - 0.125) / 0.75);
    dot(left + x, top + y, u > 0 && u < 1 && v > 0 && v < 1 && ink[kind](u, v) ? 40 : 250);
  }
};
draw('stairs', 10, 10, 32); draw('lift', 52, 10, 32);
draw('stairs', 71, 95, 32); draw('lift', 203, 120, 24); draw('stairs', 310, 173, 40);
const image = PNG.sync.write(plan);
writeFileSync('/tmp/floor-example/floor.png', image);
writeFileSync('/tmp/floor-example/samples.json', JSON.stringify({
  floorId: 'example-metro:B1',
  plan: {
    file: 'floor.png', sha256: createHash('sha256').update(image).digest('hex'), width: 400, height: 240,
    source: 'Synthetic drawing', credit: 'Example Metro', license: 'Own work', usage: 'geometry',
  },
  samples: [{ kind: 'stairs', box: [10, 10, 32, 32] }, { kind: 'lift', box: [52, 10, 32, 32] }],
  exclude: [[0, 0, 100, 52]],
  scales: [0.75, 1, 1.25],
}, null, 2));
EOF
pnpm --dir tools/gis gis floor-landmarks /tmp/floor-example/samples.json
```

The summary counts three `candidates`, none of them `ambiguous`. `output` is a new private directory under
`$GTEKI_GIS_STORE/out/floor-landmarks/`. The first entry in its `candidates.json` is:

```json
{
  "id": "at-71-95-32x32", "kind": "stairs", "box": [71, 95, 32, 32], "pixel": [87, 111],
  "score": 0.9998, "status": "candidate", "alternative": null
}
```

- `floorId` and `plan` follow the rules of the registration below: one operator and floor, matching
  digest and size, and `usage` `"geometry"`. The PNG can have up to 40 megapixels and must not be
  interlaced. Transparent parts count as white paper. Any field not shown here stops the run.
- `box` is `[left, top, width, height]` in whole pixels of the original image, with y down.
- `samples` holds 1 to 100 boxes. Draw each around one clean symbol with a margin of two or three plain
  pixels, without lettering or a neighbour. Stay on the tile of the symbol if it has one, up to its edge:
  what lies beyond differs across the plan, and a box that includes it misses many symbols. `kind` is your
  own name. Repeat a kind if the plan draws it in several ways. A flat box, or one that a scale shrinks
  below 8 pixels, is refused. So is one of more than 4 million pixels after scaling, and a run whose
  samples have more than 24 million together at all scales.
- `exclude` holds the rest of the legend. No candidate touches a sample or an excluded box, so keep these
  boxes clear of real symbols.
- `scales` holds 1 to 20 sizes relative to the samples, from 0.1 to 10. List every size that the plan
  uses, or steps of a tenth if you are unsure. In synthetic tests most symbols were still found 6% away
  from a scale, but many were missed at 9%. A hit has the size of its best scale.
- `pixel` is the centre of the box. `score` compares brightness patterns, as a whole and in the worst
  ninth of the box. It runs from 0 to 1 and is a similarity, **not a probability**. Hits below 0.8 are left out.
- `ambiguous` means that other kinds scored within 0.05 at the same symbol. `alternatives` lists each of
  them once with its best score, best first, and equal scores in the order of `samples`. `alternative`
  repeats the first one. Treat none of the kinds as settled. Two samples that differ only in colour, not in
  brightness, always end up here. So do stripes one pixel wide in different directions, which look like an
  even grey. Only `ambiguous` candidates have `alternatives`. Older reports lack it and name no more than two
  kinds. The review page opens them too, but run the search again to see every kind.

  ```json
  "status": "ambiguous", "alternative": { "kind": "ticket gate", "score": 0.9998 },
  "alternatives": [{ "kind": "ticket gate", "score": 0.9998 }, { "kind": "fare gate", "score": 0.9741 }]
  ```

The search does not turn or mirror a sample. It can miss symbols that are turned, partly covered or very
small, and it can find other drawings that look alike. An empty list means only that nothing passed the
limits. A search that needs too much work stops with an error, without a partial result. Samples such as
stripes need more comparisons in its first, coarse step, because they are also searched between the cells of
the reduced plan. For a 48-pixel crossing with stripes of four pixels there are sixteen times as many.

Inspect the candidates on the plan with the offline review page [floor-landmarks-review.html](floor-landmarks-review.html).
To register the floor afterwards:

1. Choose candidates whose symbol marks a place you can identify beyond doubt. Drop the others.
2. Read the pixel of the real feature, such as the corner of the stairs, off the drawing. The centre of a
   symbol is where it was printed, not where the feature is.
3. Measure `[east, north]` of that feature separately, in the model or on site, and decide yourself which
   landmarks are `fit` and which are an independent `check`. This tool never fills in either.
4. Copy the array of confirmed landmarks from the page into `landmarks` of the `floor-register`
   manifest for the same floor and the same PNG. Start a new array for every floor.

Each landmark from the page says where it was confirmed (synthetic values):

```json
{
  "id": "at-71-95-32x32", "pixel": [72, 126], "en": [-36.25, 18], "role": "fit",
  "binding": { "floorId": "example-metro:B1", "planSha256": "<64 lowercase hex digits>" }
}
```

`binding` holds the `floorId` of `candidates.json`, unchanged, and the SHA-256 of the PNG you opened.
Copy whole landmarks and leave it as it is. Plans of two floors often have the same size, and
landmarks pasted from the other floor still agree with each other, so their residuals would not
show the mistake.

### Floor plan text

`floor-ocr` reads the Japanese and English text of one private floor plan: shop names, gates, exits and
any other lettering. It works offline with Apple Vision, the text recognition of macOS, so the plan never
leaves the Mac and no model is downloaded. A line is lettering on the image. It is not the position of a
shop, gate or exit, and the tool never turns one into a station coordinate, door, route or store assignment.

It needs macOS 13 or later with Japanese and English recognition, and the Xcode command line tools
(`xcode-select --install`) for `/usr/bin/swift`. On any other host it stops with an error and writes nothing.

This example draws its own plan, with letters built from bars, and a listing with one shop:

```sh
mkdir -p /tmp/floor-ocr-example
pnpm --dir tools/gis exec node --input-type=module - <<'EOF'
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
const plan = new PNG({ width: 900, height: 600 });
const bar = (left, top, width, height, grey) => {
  for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) plan.data.set([grey, grey, grey, 255], 4 * (y * 900 + x));
};
bar(0, 0, 900, 600, 245);
const letters = {
  出: [[27, 0, 6, 58], [8, 7, 6, 22], [46, 7, 6, 22], [8, 23, 44, 6], [4, 35, 6, 25], [50, 35, 6, 25], [4, 54, 52, 6]],
  口: [[6, 6, 7, 54], [47, 6, 7, 54], [6, 6, 48, 6], [6, 50, 48, 6]],
  H: [[3, 0, 7, 50], [28, 0, 7, 50], [3, 22, 32, 7]], O: [[3, 0, 7, 50], [28, 0, 7, 50], [3, 0, 32, 7], [3, 43, 32, 7]],
  T: [[0, 0, 35, 7], [14, 0, 7, 50]], E: [[3, 0, 7, 50], [3, 0, 27, 7], [3, 22, 25, 7], [3, 43, 27, 7]], L: [[3, 0, 7, 50], [3, 43, 27, 7]],
};
const write = (text, left, top, step) => [...text].forEach((letter, i) => letters[letter].forEach(([x, y, w, h]) => bar(left + i * step + x, top + y, w, h, 40)));
write('出口', 120, 90, 66); write('HOTEL', 500, 400, 43);
const sha256 = data => createHash('sha256').update(data).digest('hex');
const scope = { station: 'Example', store: 'Example Arcade', buildingId: null, floor_label: 'B1' };
const image = PNG.sync.write(plan), listing = JSON.stringify({
  navigation_use: 'NOT_FOR_ROUTING', notice: 'Synthetic listing', stores: [{ ...scope, records: 1 }],
  records: [{ ...scope, name_ja: 'ホテル見本', latin_names: ['Hotel'], categories: [], sources: [] }],
});
writeFileSync('/tmp/floor-ocr-example/floor.png', image);
writeFileSync('/tmp/floor-ocr-example/directory.json', listing);
writeFileSync('/tmp/floor-ocr-example/ocr.json', JSON.stringify({
  floorId: 'example-metro:B1',
  plan: {
    file: 'floor.png', sha256: sha256(image), width: 900, height: 600,
    source: 'Synthetic drawing', credit: 'Example Metro', license: 'Own work', usage: 'geometry',
  },
  directory: { file: 'directory.json', sha256: sha256(listing), ...scope },
}, null, 2));
EOF
pnpm --dir tools/gis gis floor-ocr /tmp/floor-ocr-example/ocr.json
```

The first run can take a minute while macOS prepares its model. The summary counts two `lines`, one of them
`suggested`. `output` is a new private directory under `$GTEKI_GIS_STORE/out/floor-ocr/`. The second line in
its `ocr-report.json` is:

```json
{
  "id": "line-2", "text": "HOTEL", "box": [501, 399, 208, 52], "confidence": 1, "status": "suggested",
  "matches": [{ "recordIndex": 0, "name_ja": "ホテル見本", "matchedName": "Hotel" }]
}
```

Write one manifest per floor and keep it outside Git, next to its files. Pass its absolute path.

- `floorId` and `plan` follow the rules of the [registration](#floor-plan-registration) below, with
  `usage` `"geometry"`. Paths are relative to the manifest or absolute. The PNG can have up to 40
  megapixels and must not be interlaced. Transparent parts count as white paper. An orientation note in
  the file is ignored, so save the image upright.
- `directory` is optional. Without it every line is plain `text`. `file` is a `directory.json` from
  `tools/depato/station-directory.mjs`, and `station`, `store`, `buildingId` and `floor_label` must repeat
  one scope of its records letter for letter. `null` for `buildingId` means the records without a building,
  not all of them. You declare that this scope is the floor in `floorId`. The tool cannot check that.
- Wrong digests, sizes, scopes or any field not shown here stop the run before the text is read.

The report repeats the declarations without local paths, names the engine and lists the lines from the top:

- `text` is what the engine read, unchanged, including its mistakes. `box` is `[left, top, width, height]`
  in whole pixels of the original image, with y down. It can be some pixels wider than the letters.
- `confidence` runs from 0 to 1. Vision uses a few coarse steps, and it can be sure of a wrong letter.
- `status` is `suggested` if exactly one record of the scope has the name, `ambiguous` if several do, and
  `text` otherwise. `matches` lists all of them, with `recordIndex` counting from 0 in `records`.
- A name matches only as the whole line, in Japanese or as a Latin alias. Width, case and spaces do not
  matter. One wrong letter or an added word such as 本店 leaves the line as `text`, on purpose.

Check every line against the plan. These limits showed in tests with synthetic plans:

- Letters should be at least 12 pixels high, better 20. Of 30 names each, 1 was misread at 12 to 14 pixels
  and 4 at 9 to 11.
- A plan of more than 2000 pixels on a side is read in overlapping regions and once as a whole. A line of
  small text that is longer than about 350 pixels may only be read from the whole plan, which is less sharp.
- Every printed row is its own line. A name that wraps onto two rows matches nothing.
- Lines turned by 15, 45 or 90 degrees were read, with an upright box around them. Upside-down text was
  missed. Vertical Japanese came out as single letters, some of them wrong.
- A frame or symbol close to the text can be read as a bracket or letter, which prevents a match.
- No scan was measured. Expect noise, blur, skew and compression to cost letters.
- An empty list only means that nothing was read.

If small lettering is missing or names come out in pieces, add `--multiscale`, before or after the manifest:

```sh
pnpm --dir tools/gis gis floor-ocr /path/outside/repo/ocr.json --multiscale
```

This also reads the plan enlarged 2 and 3 times and makes one list of all readings. It is offline as well and writes
the same kind of report, with boxes in pixels of the original image, and beside it `ocr-candidates.json` with the
[readings behind each line](#readings-behind-the-lines). Without the option nothing changes.

- It is slower, most of all for a large plan, because the engine also reads every enlarged region. It starts only once
  per run and reads the plan and those regions one after another.
- Pieces of one row become one line where another scale reads them as one, where they spell a whole name of the
  declared scope, or where they stand as close as letters do. `text` can then come from several readings, and
  `confidence` is no higher than that of the least sure piece.
- Where two scales read a whole name such as コトリ 本店 and only one splits it, the whole line stays, even if the
  directory lists コトリ alone. The line is then plain `text`, and コトリ is not suggested for it. Signs of two
  neighbouring labels, such as a wide gap or another label in between, still keep them apart.
- This is not always right. Two labels can end up in one line, one name can stay in pieces, and a larger scale can
  misread a letter. Check every line by hand, also the `suggested` ones.
- `engine.name` ends with the scales that were read and `recomposed lines`, such as `1x/2x/3x, recomposed lines`.
  Very large plans leave out 3x, or both larger scales.

Inspect and correct the lines on the original plan with the offline review page [floor-ocr-review.html](floor-ocr-review.html).
A corrected line still names lettering, not a place. To place features on the station model, measure landmarks
separately and use the registration below.

#### Readings behind the lines

`--multiscale` keeps what each scale read in `ocr-candidates.json`, in the same private directory as `ocr-report.json`.
The report itself keeps its format, and `floor-ocr-score` needs only the report. The first fields are:

```json
{
  "format": "floor-ocr-candidates/1", "reportSha256": "<SHA-256 of ocr-report.json>",
  "geometry_status": "UNVERIFIED", "navigation_use": "NOT_FOR_ROUTING", "routable": false
}
```

- `reportSha256` is the lowercase digest of the exact bytes of the report. A report that was edited or saved again no
  longer belongs to the file.
- `readings` lists every reading of every scale once: `scale` (1, 2 or 3), `text`, `box` in pixels of the original
  image and `confidence` from 0 to 1. These are raw readings, not results. None has a status or a shop.
- `decisions` has one entry for each line of the report: its `lineId`, a `reason` and `readingIndices`, which count from 0
  in `readings` and include the readings that lost. A reading across two labels can be listed under both.

| `reason` | Why the line reads as it does |
| --- | --- |
| `single` | There was only one reading |
| `agreement` | Several scales read the same |
| `confidence` | One reading was clearly surer |
| `whole` | A whole line was kept instead of its fragments |
| `directory` | Names of the declared scope supported it |
| `joined` | It was put together from pieces |
| `tie` | The readings disagree and none won, so the careful choice stays unresolved |

The file is optional in step 2 of the review page. Choose it together with its report to see the other readings of a line.
The page takes it only if the digest matches. Choosing a reading changes nothing but the text you are editing: the box
stays, the line still waits for you to confirm it, and no shop is matched. Without the file the review works as before.

- A letter that every scale misread has no correct candidate. Type what the plan shows.
- All scales come from the same engine and the same pixels, so they can agree on a mistake. A `reason` is not a proof.
- More readings do not make every plan better. Measure yours as described below.
- The file has no local paths, but it holds the words of a private plan. Keep it outside Git and do not upload it. The
  page reads it in the browser tab only.

### Measuring how well a plan was read

`floor-ocr-score` compares one `ocr-report.json` with the lines a person transcribed from the same plan. It works
offline on any host, starts no engine and changes none of its inputs. The score describes this plan and this
report. It confirms no shop, position or route, and it promotes nothing.

The order of the steps matters, because a person who has seen the readings tends to repeat their mistakes:

1. Prepare `ocr.json`, by hand or in step 1 of the [review page](floor-ocr-review.html). Do not run `floor-ocr` yet.
   Leave folders of your computer out of `source`, `credit` and `license`, as the score repeats these words. The
   digest of this file binds everything below, so any later change to it makes the annotation and the report useless.
2. Open the [annotation page](floor-ocr-truth.html) from your disk and choose `ocr.json`, the PNG and, if the manifest
   names one, `directory.json`. Draw one box around each printed line and type what is printed there. Work from
   the plan alone. Never copy from an `ocr-report.json`, an `ocr-candidates.json` or a `reviewed-text.json`, which
   starts from the readings.
3. Mark all legible lines of the plan, or choose one rectangle as the area and mark all of them there. An area
   without any text is valid. A name that is printed in two places is two lines, and a name on two rows is two lines.
4. For a shop, choose its record or, where the plan leaves it open, all records you would accept. A shop that is
   not in the listing gets an empty list. Any other text gets none.
5. Enter the edition of the printed map or the date you got it. State that you did not see any readings and that the
   area is complete, then export the final `truth.json`. Both are your word. No tool can check them.
6. Now read the plan, and score the report:

```sh
pnpm --dir tools/gis gis floor-ocr /path/outside/repo/ocr.json
pnpm --dir tools/gis gis floor-ocr-score /path/outside/repo/ocr.json /path/outside/repo/truth.json /path/to/ocr-report.json
```

Keep all of these files outside Git, and do not upload the plan, the annotation or the score anywhere: they hold the
words of a private plan. The command prints counts and `output`, a new private directory under
`$GTEKI_GIS_STORE/out/floor-ocr-score/`. `score.json` there holds every number and every line, and `score.html` is
a page in Traditional Chinese with the totals and the mistakes. The same inputs always give the same bytes. A low
score is a result and exits with 0. A draft, a missing statement, a changed file, or a truth or report made for another
manifest stops the command with 1 and gives no score.

A marked line and a reading become a pair by their boxes alone, if they share at least 0.45 of the area they cover
together (intersection over union). Each has one partner at most. The most pairs win, then the largest total
overlap. Text, confidence and shops play no part, so a misread word is still found. Readings that lie outside
the area or cross its edge are counted as `outside` and `crossing` and are not scored.

| In `score.json` | Meaning |
| --- | --- |
| `lines.precision`, `recall`, `f1` | Pairs among all readings, pairs among all marked lines, and both in one number. Finding a line is not reading it |
| `lines.exactOfAll` | Marked lines that were read right, among all of them. The number to look at first |
| `lines.exactOfMatched` | The same among the pairs only. It hides every missed line |
| `characters.errorRate` | Letters to change, drop or add, for each printed letter. Missed and extra lines count in full, so it can exceed 1 |
| `shops.precision`, `recall` | Right single suggestions, among all single suggestions and among all marked lines with one record |
| `shops.falseSuggestions` | Single suggestions of a wrong record, or where no shop of the listing is marked |
| `shops.suggestedForAmbiguous` | Single suggestions of one of several accepted records. Neither right nor false |
| `shops.candidateSets` | Readings with several candidates: `same` as marked, `partial` or `wrong`. They never count as right |
| `shops.missed` | Marked lines with a record that no reading offered there. A false suggestion in that place counts here too |

Every rate comes with its `count` and `of`. `rate` is `null` where `of` is 0. Only `exactRaw` compares the texts letter
for letter. Everything else ignores width, case and spaces, as `floor-ocr` does for names. There is no total score.

- Compare two engines or settings only with the same `ocr.json` and `truth.json`. Another report must have the
  format of `ocr-report.json` and list every record that a line names, in any order.
- One plan says little about others with another style, size or print. A few lines give unstable rates, so read the
  counts too.
- Every printed row is scored alone. A shop name on two rows is never joined, so it can get no right suggestion
  unless one row is a whole name of its own.
- Two readings with exactly the same box are told apart by their `id`. One is paired and the other is extra, even if
  only the other is spelled right.
- Mistakes of the person who marked the plan count as mistakes of the engine. Check surprising rows on the plan and note
  them beside the score. Someone who has seen the readings can no longer state that a corrected truth was made without
  them, so a person who has not must mark the plan again.

### Closed areas and the text in them

`floor-regions` finds the closed areas of a floor plan without any seeds and lists which lines of its `ocr-report.json`
are printed in each. It works offline on any host, starts no engine and changes none of its inputs. Run it after
[`floor-ocr`](#floor-plan-text), with the same manifest:

```sh
pnpm --dir tools/gis gis floor-regions /path/outside/repo/ocr.json /path/to/ocr-report.json
```

The command prints counts and `output`, a new private directory under `$GTEKI_GIS_STORE/out/floor-regions/` with
one file, `region-candidates.json`. The same inputs always give the same bytes. The manifest rules are those of
`floor-ocr`, so `usage` must be `"geometry"` and the PNG and the directory must match their SHA-256. The report is checked
as in `floor-ocr-score`. A changed file or a report made for another manifest stops the command with 1 and writes nothing.
As there, leave folders of your computer out of `source`, `credit` and `license`.

```json
{
  "format": "floor-regions/1", "floorId": "example-metro:B1", "plan": {}, "directory": null,
  "manifestSha256": "<SHA-256 of ocr.json>", "reportSha256": "<SHA-256 of ocr-report.json>",
  "geometry_status": "UNVERIFIED", "navigation_use": "NOT_FOR_ROUTING", "routable": false,
  "regions": [{ "id": "region-1", "outer": [[63, 63], [297, 63], [297, 257], [63, 257]], "holes": [], "area": 45396,
    "status": "candidate", "lineIds": ["line-1"], "reasons": ["區域內只有一家店的名稱，僅為位置上的候選"] }],
  "lines": [{ "id": "line-1", "text": "喫茶コトリ", "box": [110, 145, 140, 24], "confidence": 1, "status": "suggested", "matches": [],
    "assignment": "candidate", "regions": [{ "regionId": "region-1", "coverage": 1 }], "reasons": ["店名印在這個區域內，僅為位置上的候選"] }]
}
```

`plan`, `directory` and `matches` are shortened here. They repeat the report.

**Coordinates.** `outer` and `holes` are rings of pixel edges of the original image: `[0, 0]` is the top left corner of the
top left pixel, x runs right and y down. The last point joins the first without being repeated. Outer rings run clockwise on
the screen and holes the other way. Nothing is smoothed, so a slope is a staircase of single pixels. `area` is exactly the
number of pixels inside `outer` and outside `holes`. A region covers the visible inside of a cell, without its border.

**Areas.** A region is a set of pixels joined by their sides, each within 8 of 255 levels of one colour in red, green and
blue. This finds white rooms inside dark borders and neighbouring fills without borders. These are left out:

- anything that reaches the edge of the image, or spans 90% of it in both directions, as a sheet inside a page frame does;
- areas of less than 256 pixels, or with a mean width (twice the area by the length of all edges) of less than 8 pixels,
  such as borders. For dark areas it is 20, and a dark area around others counts as a wall;
- thin dark lettering and its enclosed counters inside larger text boxes. A solid booth can lie entirely inside a label.

The detector traces the outer and inner rings before filling holes. It measures shared walls with all room-sized openings
excluded. A thin dark frame inside a longer caption can look exactly like a letter and is treated as ink. It restores lettering and fills specks of less than 64 pixels before measuring the region.
Other holes, such as a staircase inside a shop, can be regions of their own.

**Text.** `coverage` is the share of a line's box, from 0 to 1, that lies in a region. The largest comes
first, and less than 0.1 is not listed.

| `assignment` of a line | Meaning |
| --- | --- |
| `candidate` | At least 0.8 of the box lies in one region and none of the doubts below applies |
| `ambiguous` | It crosses regions or runs out of one, its name fits several records, the region may hold several shops, the shop may be in several regions, or the outline is in doubt |
| `unassigned` | It is printed in no region |

An outline is in doubt if the region surrounds others, as a passage does, if a tight frame lies around the text, or if its
colour fades into the next region. A region is `ambiguous` if a shop name in it is, or if all of its lines are, `candidate`
with other lines, and `unassigned` without any. All uncertain lines, regions and records stay listed.

A `candidate` says where ink lies on the image, and nothing more. A line with `status` `text` stays plain text and never
becomes a shop, several lines can name one region, and no region is a verified shop, a position in the station or a place
to walk. Review the result by hand: open [floor-regions-review.html](floor-regions-review.html) from your disk and select
the original PNG and `region-candidates.json`. Keep both outside Git, as they show a private plan.

Limits, on synthetic plans only. No real plan was measured:

- A gap in a border joins the cell to what lies outside, even a gap of one pixel. Nothing is closed, so dashed and
  dotted borders give no regions.
- Neighbouring fills that differ by 8 levels or less become one region. Hatching, photos and strong compression noise break
  up into areas that are too small.
- A symbol or a letter that `floor-ocr` missed stays a hole. Ink that touches a border becomes a notch.
- A label plate that is clearly larger than its text is a region of its own, and the text belongs to the plate. A name
  printed beside its shop belongs to whatever lies under it.
- The plan can have up to 40 megapixels, as for `floor-ocr`, and needs about 9 bytes of memory for each pixel. More than 5000
  regions, or 500,000 corners in all, stop the command with an error.

### Shop and non-shop candidates

Run this offline on a private PNG authorized for geometry. Use the same manifest and OCR report as for
`floor-regions`. No recognition engine or truth file runs in this step.

```sh
pnpm --dir tools/gis gis floor-regions-classify /private/ocr.json /private/ocr-report.json
```

Open the original PNG and the resulting `region-classes.json` in [floor-regions-review.html](floor-regions-review.html).
The buttons filter the overlay and list together. Select a region for its classification reason, original
association status, related text and, for inferred courtyards, enclosing region. The viewer still reads
unclassified files. The new report in `$GTEKI_GIS_STORE/out/floor-regions-classify/` has format
`floor-regions-classes/1`. It keeps the full candidate data, adding `classification` to each region.
No ring, hole, line, assignment or record is removed or promoted.

| kind | Evidence for a candidate |
| --- | --- |
| shop | Unambiguous whole name in the scoped directory, OCR confidence at least 0.8, with room beyond the text box. |
| non-shop | Only whole public labels such as 通路, 中庭, トイレ, 凡例 or EAST EXIT with reliable placement and OCR, or a likely blank courtyard. |
| review | No useful label, no matching directory entry, conflicting or weak readings, doubtful boundaries or a potential label plate. |

The geometry rule requires an unlabelled region exactly matching a hole in a labelled surround. The region
must cover 10–100% of the surround's net area, with at least 98% of its pixels matching light paper sampled
on all four image edges. Only islands with independent candidates are excluded from the colour sample.
Unassigned holes such as missed logo strokes still count as ink. Blank shops on the same
paper can still look like courtyards. Coloured, open or outlined courtyards can remain in review. Public
labels use a finite dictionary, without substring matches. These rules do not infer the shop behind a sign.
Results remain unverified pixel candidates. A non-shop is not necessarily walkable.

For evaluation pass `region-classes.json` as the fourth argument to `floor-regions-score` in place of
`region-candidates.json`. The evaluator independently regenerates and checks all classifications. It keeps
the original scores and adds `classified.sha256`, `classified.retained` (shop and review) and
`classified.shopsOnly`. Each set is paired separately at all three thresholds against **all** marked shops.
Compare both recall and precision. A retained region may still need review, especially without a directory.
Never use numbers from a previously inspected plan as an independent blind estimate.

### Shop entrance candidates

```sh
pnpm --dir tools/gis gis floor-entrances /private/ocr.json /private/ocr-report.json
```

Open the original PNG and the new private `entrances.json` in [floor-regions-review.html](floor-regions-review.html).
Select a yellow gap to inspect its shop, the facing passage and the supporting wall lengths. Use the
entrance checkbox to compare with the original. Multiple openings may belong to one shop.

This command repeats the geometry permission, source binding, region detection and classification
steps above. The `floor-entrances/1` report retains all classified regions. Each entry of `entrances`
has a `shopId`, a `passageId`, a gap `box` in original top-left pixel coordinates [x,y,width,height],
an opening length `widthPx` and the two supporting wall lengths `flanksPx` in left-to-right or
top-to-bottom order. The pixel dimensions carry no physical scale.

Only straight horizontal or vertical gaps between a directory-backed shop and a labelled passage
qualify. Both sides need aligned dark ink of equal thickness (1–16 px, RGB channels below 128),
each at least 6 px long and at least as long as the thickness. The gap must span at least 8 px and
twice the thickness. Every cross-section must face the same two regions, with only their fills or
unassigned near-white paper (channels at least 245) in the gap. A shared colour boundary alone gives
no evidence. Plans with thin breaks, diagonals, symbols across the gap, open frontages, indistinguishable
fills or unlabelled concourses need manual checking. Missing ink can mimic a door. Neither a candidate
nor its absence establishes access, direction, accessibility or closure. Never route through these pixels.

### Blind shop entrance evaluation

Keep the annotator separate from recognition. Give them only the exact geometry-authorized PNG and
`ocr.json`. Open [floor-entrances-truth.html](floor-entrances-truth.html) from disk. Mark the two jambs of
**every visible shop opening**, along the centre of the wall stroke, once per opening even on the same
shop. Either direction works, including diagonal openings. Do not mark exits or passage intersections.
Use original pixel-edge coordinates, zoom or type integer endpoints. A plan with no openings can be
attested complete. Use a new edition when correcting labels.

Save and resume `entrance-draft.json` before leaving. Changes clear the declarations. Confirm coverage
and unseen predictions for `entrance-truth.json` (final). If predictions were seen, confirm only coverage
and export `entrance-control.json`. Blindness is self-declared. Freeze the file before running detection.
Keep controls separate from held-out material. No independent accuracy estimate follows from a demo.

```sh
pnpm --dir tools/gis gis floor-entrances-score /private/ocr.json /private/entrance-truth.json /private/ocr-report.json /private/entrances.json
```

The last path is optional. The scorer always validates the manifest, image, directory and OCR report,
regenerates openings and checks any supplied candidate file for exact agreement. It rejects drafts,
incomplete declarations, mismatched hashes and duplicate or degenerate segments. The private output
directory contains `score.json` and an offline `score.html`. Click a missing, extra or paired ID to
highlight the segment against detected outlines. The source image is not copied into the report.

The long centreline of each candidate box is compared to the mark in either direction. Require an
angle within 15 degrees and projected overlap along the candidate of at least half the longer length.
At each inclusive 4, 8 and 16 pixel tolerance **both** endpoint distances must qualify. Maximize the
number of one-to-one pairs, then minimize the sum of their largest endpoint distances. The report gives
precision, recall and F1 over all candidates and marks, plus Euclidean midpoint displacement and
absolute length difference for matched pairs only. Undefined ratios and means are null. Distances are
source pixels, so compare like resolutions. Nearby parallel openings can be confused. This measures
geometry only and establishes neither shop identity nor permission to pass.

### Reconstruct private shop spaces

Run this on an authorized plan with its scoped directory and the matching OCR report. The command
revalidates the image, listing and readings, then reruns classification and the entrance detector.
It does not consume edited predictions or the blind labels. Only uniquely supported shops become
spaces. Explicitly labelled passage floors provide context. An unlabelled unit, exit label or
unresolved region stays in the evidence without becoming a store.

```sh
pnpm --dir tools/gis gis floor-shops /private/ocr.json /private/ocr-report.json /private/space.json --viewer
```

For a **local** inspection, give the exact floor ID and PNG digest from the manifest in `space.json`.
These sample dimensions are fictional. Supply your own scale, elevations and source.

```json
{
  "floorId": "example:2F",
  "planSha256": "<64 lowercase hex digits>",
  "baseM": 4.2,
  "wallHeightM": 3.4,
  "openingHeightM": 2.35,
  "scaleMPerPx": 0.032,
  "source": "Example measurements from the approved drawing"
}
```

The upper left is (0, 0), right is +X and down is +Z. Heights are metres above the base except
for `baseM` itself, the floor elevation. All openings must be lower than the wall. There is no
default scale or automatic floor number to elevation conversion. The maximum plan dimension and
absolute elevations must be within 10 km.

For **station coordinates**, replace `scaleMPerPx` with both `stationDir` (a station-build output)
and `registrationManifest` (the original floor-register input). Paths are relative to `space.json`.
Supply the base in that station's vertical datum. The tool reruns registration, requires an accepted
fit for the same floor and image, and preserves the station frame, sources, access declarations and
check residuals. Any shop extending beyond the fit landmarks' convex hull is marked extrapolated.
A good fit alone cannot verify heights, access, drawing accuracy or rights.

The new directory under `$GTEKI_GIS_STORE/out/floor-shops/` contains private outputs.

- `shops.json` (`floor-shops/1`) retains the pixel evidence, hashes, transform, metric areas,
  opening widths, feature-to-triangle spans and model digest. Collision segments use planar
  `a` and `b` in metres (x east, y north in a station frame) with `zMin` and `zMax` elevations.
  Shared wall segments list both region IDs. With no accepted shops the report has `model: null`
  and no GLB or viewer is written.
- `shops.glb` uses metres and Y up (station east, height, negative north). The floor follows the
  traced fill including holes. Walls are vertical faces of zero thickness. At a detected gap the
  lintel sits above a **blocking** `door` face. This face marks an unverified opening. Keep it in
  collision checks. Nothing fills gaps in the source or infers a door into a closed unit.
- With `--viewer`, open `index.html` directly in a WebGL 2 browser. It embeds the model and
  report. Select a shop for dimensions, switch between 3D and plan, or drag to look around and
  use WASD or the onscreen controls to test a supported starting point. Escape exits the walk.
  The collision button changes only the overlay. Colours and striping are inspection aids.

Keep all three files private. They carry unverified geometry for inspection only. This step neither
adds shops to a station nor opens routes, decides paid boundaries or publishes the plan.

### Audit a reconstructed floor against an authorized plan

Start from the exact private PNG and `ocr.json` used by the builder. Obtain permission to derive
geometry. Have an annotator complete the shop outlines (including interior voids) and entrance
endpoints with the two blind tools before looking at the reconstruction. Record the reference
scale, acceptable errors and expected access from independent evidence.

1. Open [the offline shop audit](floor-shops-audit.html). Load the OCR manifest, PNG,
   `region-truth.json` and `entrance-truth.json` for that floor. Give the reference metres per pixel,
   maximum absolute relative area error in percent and allowed wall, opening centre and width errors
   in metres. There are no default acceptance limits.
2. Select blocked or open, then click the endpoints of a short straight test. Each line tests both
   directions. Include blocked crossings and traversable control segments. Keep the endpoints on
   supported floor, clear of walls, and at most 2 m apart in the model. The expected result is
   explicit. A gap in ink cannot determine it. Use only cases with the same expectation both ways.
3. Give an edition and the source of the scale and access rules. Check the declaration, then save
   `shop-truth.json`. A control remains a control even when it meets all limits. The editor cannot
   verify blindness, completeness, accuracy or rights. Use control for synthetic or previously seen
   examples. Both embedded annotations must be final before declaring a blind test.

```sh
pnpm --dir tools/gis gis floor-shops-score /private/ocr.json /private/ocr-report.json /private/space.json /private/shop-truth.json /private/shop-output
```

The fifth path is optional. The tool always rebuilds the floor in memory. If supplied, the
`floor-shops` output directory must contain the matching `shops.json` and byte-identical `shops.glb`
(no GLB when there are no shops). Changing either the plan or a bound input invalidates stale
evidence. Validation errors stop the command. A successful measurement writes a private
`score.json` and self-contained `score.html` under `$GTEKI_GIS_STORE/out/floor-shops-score/`.
Read `verdict` to distinguish a successful measurement from meeting the limits. The report keeps
the evidence, source hashes and restrictions. It omits the PNG. Reload the same image to inspect
the overlay. Click a result to focus, drag to pan and use the wheel to zoom.

- Match the actual shop subset one to one by pixel-mask IoU of at least 0.5. Compare the horizontal
  area of decoded GLB triangles with the continuous annotated polygon minus holes. Keep the signed
  difference and absolute relative error. Pairing is spatial and does not establish shop identity.
- Compare the complete shop perimeter (including the lintel over each gap and all voids) to the
  annotation in both directions. Sample each segment at both ends and at most one source pixel
  apart, measuring to the nearest segment of the other perimeter. Report the sample mean, sampled
  maximum and worst location. The maximum is a sampled estimate. Missing and extra shops stay
  separate from the matched error statistics.
- Associate the existing entrance candidates one to one using the 16 px endpoint test above.
  Retain the detector's pixel errors. For acceptance, measure the projected width and centre of the
  actual blocking spans, weighted by width. Incomplete spans fail. Store separate metres for centre
  displacement and absolute width error. All metric comparisons align the two images at their upper
  left, applying each scale separately. They cannot check absolute station position or elevation.
- Decode all GLB faces into `stationGround` without removing the guards. Unsupported endpoints,
  overlong steps and missing geometry are untestable. Count false opens per testable direction
  expected blocked and false blocks per testable direction expected open. A zero denominator gives
  null. This tests only the marked steps and cannot certify untested access or route safety.

A missed or extra shop or entrance, any exceeded limit, or a wrong crossing yields `fail`.
Otherwise any untestable direction, extrapolated shop, lack of matched shops or lack of either kind
of movement evidence yields `incomplete`. Only the remaining cases receive `pass`. Results remain
`UNVERIFIED`, `NOT_FOR_ROUTING` and private for all verdicts.

### Batch shop audits and version comparison

Collect the single-floor inputs in a private JSON file. Give each release a version
(for example the builder commit) and each floor a unique identifier matching its OCR manifest.
Use the same floor identifiers across releases. Resolve paths relative to this file or give
absolute paths. The optional `saved` directory checks a previously built model as above.

```json
{
  "format": "floor-shops-batch/1",
  "version": "R1",
  "floors": [
    { "floorId": "mall:B1", "manifest": "B1/ocr.json", "report": "B1/ocr-report.json",
      "space": "B1/space.json", "truth": "B1/shop-truth.json", "saved": "B1/model" },
    { "floorId": "mall:1F", "manifest": "1F/ocr.json", "report": "1F/ocr-report.json",
      "space": "1F/space.json", "truth": "1F/shop-truth.json" }
  ]
}
```

```sh
pnpm --dir tools/gis gis floor-shops-batch /private/release-a.json
pnpm --dir tools/gis gis floor-shops-batch /private/release-b.json
# Supply the two output directories printed above, baseline first.
pnpm --dir tools/gis gis floor-shops-diff /private/run-a /private/run-b
```

Each command prints a new private `output` directory. Open `index.html` from disk or read the
JSON. A successful command means the report was written. Inspect its `verdict` and the individual
rows to decide whether to accept the release. The batch refuses an empty or ambiguous manifest.
Within a valid list, a failed input produces an error row and a local diagnostic while the other
floors run. The batch verdict in `batch.json` prioritizes errors, then failures, then incomplete
evidence. Declared blind scores and controls have separate totals. Each directional error rate
divides the sum of errors by the sum of testable directions of that kind. No denominator gives null.

Keep the whole output directory. Comparison checks the batch checksum and each numbered
`floor-N/score.json` digest, then recreates both sets of drilldowns from the data. It needs
neither the old executable nor the inputs. Checksums detect edits, not authorship. Use your own
trusted archives. Reports omit the PNG, but can identify the shops and their locations.

`comparison.json` joins by floor id regardless of order. Changing the plan, OCR manifest,
truth file (including limits and probes), or evidence class makes a floor incomparable.
The OCR readings, model settings and built model can change. Measurements follow truth ids,
movement follows each probe and direction, and unmatched extras follow pixel geometry.
New violations, worsening errors over the limit and lost testable directions count as regressions.
Repairs, reductions and restored evidence stay visible even when another check regresses.
Changes inside tolerance alone leave the result unchanged. Missing matches never earn a repair
for the measurement that disappeared. Any regression leads the comparison verdict. Otherwise
added, removed, incomparable or failed-to-run floors make the comparison incomplete, followed
by improved or unchanged. Improvement alone cannot certify a floor. This compares per-floor
audits, without testing absolute placement, vertical links or route permissions.

### Blind shop boundary evaluation

Open [floor-regions-truth.html](floor-regions-truth.html) from disk with only the original PNG and its
OCR manifest. Keep the report, directory contents and detector outputs away from the
annotator. Obtain permission to extract geometry first. A manifest declaration cannot confer that permission.
If evaluating a crop, prepare and pin that crop as its own plan **before** drawing or running recognition.
Never pick the evaluation area from the detector's successes.

- Mark **every shop on that image**. Follow its visible footprint, excluding the surrounding stroke, passage,
  legend, text plates and interior courtyards. Use separate regions for separate units, even for repeated names.
  Use a different plan if the complete set cannot be determined. An empty set explicitly describes a negative image.
- Click corners or enter integer X/Y coordinates in the original image, right/down from the top left. Close each
  ring with 完成輪廓. Use 挖孔 for holes, 修外框 and 退一點 to revise the last vertices, 復原操作 to undo.
  Finish or cancel the current ring before downloading. No local storage or uploads. Save a draft before closing.
- Resume with the same files and region-draft.json. A new edition identifies a revision. Only attest to completeness
  and blindness when both hold. Save region-truth.json and record its SHA-256 **before** revealing any predictions.
  For known examples use 匯出非盲對照. Keep control scores separate. The declarations are self-reported.
- Run floor-ocr and optionally floor-regions as above. Use an unchanged report. No OCR engine runs during scoring.

```sh
pnpm --dir tools/gis gis floor-regions-score /private/ocr.json /private/region-truth.json /private/ocr-report.json [region-candidates.json]
```

The scorer replays the same detector with all its candidates, including ambiguous and unassigned areas.
If given, the saved candidates must match the replay exactly as JSON. Drafts, mismatched manifest, floor or PNG,
invalid or intersecting rings, touching or nested holes and shared truth pixels give no score.
The private directory under `$GTEKI_GIS_STORE/out/floor-regions-score/` contains:

- `score.html` with separately switchable outlines, one-to-one matches, missed shops and extra detections.
- `score.json` with input hashes, edition, status (`final` or `control`), counts, every positive overlap
  for split/merge analysis, and independent assignments at IoU ≥ 0.50, 0.75 and 0.90. Each maximizes pair count,
  then total IoU rounded per edge to nine decimal places. Print and shop names never affect pairing.

IoU counts shared pixel centres divided by their union. Fill by even–odd crossings with left edges included
and right edges excluded. At each threshold precision is matches/detections, recall is matches/marked shops,
F1 is twice the matches divided by the combined counts and mean IoU covers matched pairs only. A zero
denominator gives null. These are outline metrics on the image, never proof of a tenant, entry or traversability.
Keep plans, annotations, reports and scores outside Git and public assets.

### Floor plan registration

`floor-register` fits the plan image of one floor to the frame of one finished `station-build`
output, from places that you matched yourself. It downloads nothing, guesses no position and
leaves its inputs unchanged. Keep the plan and this manifest outside Git. The positions here are
synthetic:

```json
{
  "stationId": "example",
  "stationSha256": "<64 lowercase hex digits>",
  "floorId": "example-metro:B1",
  "plan": {
    "file": "floor.png", "sha256": "<64 lowercase hex digits>", "width": 1000, "height": 800,
    "source": "Synthetic drawing, sheet 3", "license": "Own work", "credit": "Example Metro", "usage": "geometry"
  },
  "references": { "source": "Synthetic survey", "license": "Own work", "credit": "Example Team", "usage": "geometry" },
  "landmarks": [
    { "id": "stair-corner", "pixel": [100, 100], "en": [-36, 18], "role": "fit" },
    { "id": "wall-corner", "pixel": [900, 100], "en": [28, 66], "role": "fit" },
    { "id": "column-9", "pixel": [900, 700], "en": [64, 18], "role": "fit" },
    { "id": "lift-corner", "pixel": [500, 300], "en": [8, 26], "role": "check" }
  ],
  "features": [
    { "id": "gate", "kind": "point", "pixels": [[700, 200]], "paid": true, "restriction": null },
    { "id": "room", "kind": "polygon", "pixels": [[600, 200], [700, 200], [700, 260]], "paid": null, "restriction": "Staff only" }
  ]
}
```

- `stationId` and `stationSha256` are `id` and `model.sha256` in the `report.json` of the station.
- `floorId` names one floor of one operator, because two operators can print the same label. Write
  one manifest per floor. Any field not described here stops the run, such as a floor on a landmark.
- `binding` on a landmark is optional. The [landmark review page](floor-landmarks-review.html) writes
  it, and a landmark you match by hand needs none. If it is there, it must hold `floorId` and
  `planSha256`, exactly as in `floorId` and `plan.sha256` of this manifest. One landmark of another
  floor or plan stops the run, also if it is a `check`. To fix it, confirm the landmark again on the
  right plan; do not edit or remove the binding. You can mix landmarks with and without one, but
  nothing tells you when one without a binding belongs to another floor.
- `plan.file` is a PNG, relative to the manifest or absolute. Its digest, width and height must
  match the file. The tool never rescales it.
- `source`, `license` and `credit` are your own words and can name local evidence instead of a link.
  They are copied, not fetched or judged. `usage` must be `"geometry"`: you declare that positions
  may be taken from this source. A facts-only source cannot be registered.
- `pixel` and `pixels` count from the top left corner with y down. `en` is `[east, north]` in metres
  from the station origin, which is `x` and `−z` in `station.glb`.
- `paid` is `true`, `false`, or `null` if unknown. `restriction` is text or `null`. Both are copied.

Prepare the landmarks in this order:

1. Pick places that the plan and the model or survey both show beyond doubt, such as corners of
   stairs, walls and columns. Leave out a door that looks like its neighbours.
2. Give at least three `fit` landmarks. Spread them around the area you want to map, not along one line.
3. Give at least one `check` at another place, far from them. Measure it separately. Do not read it
   off the plan, compute it from the fit or choose it because it agrees.

The tool cannot see how a check was made. A synthetic check tests the arithmetic. It is no
evidence of independence or accuracy in the field.

```sh
shasum -a 256 /path/outside/repo/floor.png
pnpm --dir tools/gis gis floor-register /path/to/station-output /path/outside/repo/floor.json
```

Use absolute paths. The command prints a summary whose `output` is a new directory under
`$GTEKI_GIS_STORE/out/floor-register/`. Its `registration.json` holds the sources, the frame, the
residual of every landmark, the `coordinates` of every feature and the `transform`:

```text
east  = a*x + b*y + tx
north = b*x - a*y + ty
```

This is a least squares fit of one turn, one scale and one shift. It cannot stretch, shear or mirror
the plan, drops no landmark and leaves the checks out. `rotationDeg` is the counter-clockwise angle
from east to the right-hand side of the plan.

- `accepted` needs the largest residual of the fit and of the checks to be at most `toleranceM`. That
  is 1 m, or less for close landmarks: a tenth of the RMS distance of the fit landmarks from their centre.
- `rejected` exits with 1. The file keeps the transform, residuals and `reasons` but has no
  `features`. A plan that fits its mirror image nearly as well is also rejected.
- Wrong digests or sizes, landmarks bound to another floor or plan, positions outside the plan, reused
  places and landmarks on one line stop the run before it writes anything.
- `extrapolated` marks a feature that reaches outside the convex hull of the fit landmarks, where
  nothing limits its error. Add landmarks around it before you use it.

`accepted` is about these numbers only. The result stays `UNVERIFIED`, `NOT_FOR_ROUTING` and
`routable: false`. It has no height, assigns no store, and changes no station or route.

Open [the offline review page](floor-register-review.html) in a browser and select the original PNG and `registration.json` to inspect the residuals, including a rejected fit.

## Install and checks

```sh
pnpm --dir tools/gis install
pnpm --dir tools/gis install --frozen-lockfile  # use in CI
pnpm --dir tools/gis typecheck
pnpm --dir tools/gis test
pnpm --dir tools/gis test:real
```

Run package commands sequentially. Concurrent pnpm 12 invocations were observed relinking the same `node_modules` during validation; the serial validation driver avoids that contention:

```sh
pnpm --dir tools/gis exec tsx src/validate.ts
```

It records frozen install, typecheck, synthetic tests, optional real tests and offline verification in `docs/gis/validation.json`, with full logs in the store. Offline verification preserves original HTTP acquisition timestamps and writes a separate latest offline-check receipt.

The package has its own `pnpm-workspace.yaml`, `package.json` and lockfile. No root package files are needed. There are no project lifecycle install scripts; the sole permitted dependency build is esbuild, used by tsx/Vitest. Exact versions are pinned. Runtime libraries are saxes (streaming XML with DTD rejection), yauzl (bounded ZIP reads), proj4 (explicit horizontal projection), earcut (polygons and holes), gltf-transform/core (GLB writing/readback), csv-parse (CSV syntax), pngjs (PNG decoding with checksums) and yaml (auditable source manifest). Node built-ins handle HTTP, hashes, CLI arguments, encoding and files. No Python dependencies or external archive executables are used. Optional real codebook tests require Poppler's `pdftotext` on `PATH` (or its path in `GTEKI_GIS_PDFTOTEXT`), invoked locally with `-raw`; no PDF content is fetched by the tests.

Default geometry/network tests use hand-written, clearly marked SYNTHETIC fixtures. The separate GSI control fixture records the two official calculator responses supplied by the lead; tests never fetch them. The optional real suite verifies every stored acquisition against its recorded SHA-256, checks each transcribed label against normalized PDF text, checks deterministic inventory bytes twice, and writes a bounded conversion to the external store. Without the complete source store, that suite is explicitly skipped.

## Store and source records

`GTEKI_GIS_STORE` selects the external store; the default is `~/.gteki/gis-store`.

```text
<store>/raw/<sha256>/<filename>          exact downloaded bytes, including catalog JSON
<store>/tmp/                           transient streaming downloads
<store>/out/*.glb                       real-data geometry
<store>/out/*.provenance.json           complete geometry provenance
<store>/out/*.candidate-graph.json      unverified source graph candidates
<store>/out/*inventory-detail.json      every semantic gml:id and its full metadata
<store>/out/run-logs/                   actual CLI stdout/stderr by run
```

Acquisition records contain store-relative paths. A store hash is rechecked before inspection or conversion. The git commit field identifies the checkout base; this implementation is deliberately left uncommitted for the lead, so that commit alone is not a snapshot of the new tool. Current run and validation receipts record a digest of source code, manifest, codebooks, frames, tests/fixtures and package configuration. Conversion identity includes frame contents, filters, semantic dictionary inputs and tool identity; dictionary archive/member hashes are retained in inventories and sidecars. A different dictionary, tool or frame preserves a distinct conversion path.

The checked-in manifest has exactly 79 bounded sources: the live PLATEAU catalog; each city's single underground GML, metadata, codelists and schemas; two Oedo-Shinjuku GeoJSON ZIPs; the Ikebukuro node/link CSV and GeoJSON pairs; three MLIT walking-network specification PDFs (2018-03, 2024-07, comparison); and the latest second-mesh 533945 ubld catalog. The spec landing page, MLIT site terms and R1 CKAN metadata are bounded supporting documents acquired by the same command and hashed inside the parent acquisition records. The first eleven Lane D entries add two S10 CSVs, S03 ZIP/spec/reference, their two Tokyo catalog snapshots, two PLATEAU related ZIPs and two G空間 CKAN snapshots. One vintage entry adds the G空間 CKAN snapshot of the 2023 新宿区 package (`plateau-13104-package-2023`, content year 2023, rights unknown, evidence only; see `inspect-vintages`). Fifteen integration entries add the fixed read-only PLATEAU GraphQL POST and 14 direct GeoJSON identity inputs. Origin product pages, current/old KSJ terms, four GSI pages, PLATEAU policy, PDL 1.0 and CC BY 4.0 Japanese legal code are hashed supporting snapshots. The POST acquisition records the exact UTF-8 body and its SHA-256. GET streaming, hashes and size checks are unchanged. Both Node fetch (manual mode) and curl (config disabled, no location following) enforce a zero-hop redirect budget: every HTTP 3xx fails with status and Location, even for captured HTTP errors. Declare an expected final URL in the manifest rather than following a remote redirect. S03 ZIP/spec/reference explicitly declare their final /documents/d/toshiseibi URLs. Their legacy catalog URLs and prior acquisition SHA-256 values are retained in catalog_resource_url/catalog_resource_sha256; rights coverage requires matching bytes. GSI supporting documents explicitly select curl because that server rejects the Node TLS handshake; certificate verification stays enabled. No full-city ZIP, tiles, imagery, operator map or scraped graph is acquired. Catalog-dependent resources are resolved from a fresh catalog response at acquisition time. Both the response SHA and the exact JSON pointer are recorded. Expected dossier URLs are cross-checks, not resource-resolution authority. Downloads are sequential, with no more than two retries and bounded backoff. Size mismatch is recorded and causes non-zero exit. Offline mode makes no HTTP requests. Thirteen street-level context entries (#39) add the bldg/tran catalog snapshot and twelve PLATEAU bldg/tran mesh files, Shinjuku `53394535`/`53394536` bldg are acquired (measured `expected_bytes` 124,173,341 and 138,190,372); their tran files are listed with measured `expected_bytes` (31,785,752 and 25,412,513) but not acquired (see "Street-level context (#39)").

The ignore file is a safety net, not a destination: never put downloaded bytes, real GLBs or raw archives anywhere in the repository. Only manual synthetic XML/CSV/GeoJSON fixtures belong in tests.

## Commands

```sh
pnpm --dir tools/gis gis sources
pnpm --dir tools/gis gis acquire --all
pnpm --dir tools/gis gis acquire plateau-13116-ubld-53394576
pnpm --dir tools/gis gis acquire --all --offline
pnpm --dir tools/gis gis inspect-citygml plateau-13116-ubld-53394576
pnpm --dir tools/gis gis inspect-citygml plateau-13104-ubld-53394536
pnpm --dir tools/gis gis frame-from-envelope plateau-13116-ubld-53394576 ikebukuro-plateau-ubld-v0
pnpm --dir tools/gis gis crs-roundtrip ikebukuro-plateau-ubld-v0
pnpm --dir tools/gis gis citygml-to-glb plateau-13116-ubld-53394576 --frame ikebukuro-plateau-ubld-v0 --max-polygons 50
pnpm --dir tools/gis gis citygml-to-glb plateau-13116-ubld-53394576 --frame ikebukuro-plateau-ubld-v0 --bbox-local=-20,-20,20,20
pnpm --dir tools/gis gis citygml-to-glb plateau-13116-ubld-53394576 --frame ikebukuro-plateau-ubld-v0 --ids SOURCE_ROOM_ID
pnpm --dir tools/gis gis station-frame ikebukuro
pnpm --dir tools/gis gis context-glb ikebukuro --radius 250
pnpm --dir tools/gis gis inspect-network hokonavi-ikebukuro-walk-node-csv
pnpm --dir tools/gis gis inspect-network hokonavi-ikebukuro-walk-node-geojson
pnpm --dir tools/gis gis inspect-network hokonavi-oedo-shinjuku-network-geojson
pnpm --dir tools/gis gis inspect-network hokonavi-oedo-shinjuku-stationmap-geojson
pnpm --dir tools/gis gis overlap
pnpm --dir tools/gis gis gap-packet
pnpm --dir tools/gis gis osm-coverage shinjuku
```

`--ids` selects literal semantic IDs and their XML descendants, including source doors and surfaces. It does not create relationships from group membership, proximity, names or a shared floor label. `--bbox-local` requires four nonblank finite coordinates and selects whole polygons whose EN bounds intersect the rectangle; it does not clip or invent boundary geometry. The conversion API also checks the exact array length. `--max-polygons` caps selected polygons considered in source order and records excluded counts. There is no collision-proxy generator, snapping, floor-height inference or source-to-source graph join.

CityGML XML is streamed without a DOM. DTDs and external entities are rejected. ZIP members are read in-process; absolute paths, parent segments, encrypted entries, symlinks and excessive expanded sizes are rejected. Element classification uses namespace URI and local name; qualified spelling is retained as provenance. Anonymous semantic objects retain their own boundary and unknown source identity, so their metadata cannot migrate into a parent. Polygon metadata cannot become room metadata. Namespace/schema strings are recorded, never fetched or executed. Function labels come only from the actual matching codeSpace file; unresolved codes have a null label. A single declared CityModel envelope CRS is used explicitly for coordinates that omit a local CRS, and that interpretation is recorded; conflicting, unsupported or missing coordinate context fails.

A category such as “stairs and ramps” is reported as that combined source category, with individual facility types still UNKNOWN. Likewise, `bldg:Door` counts describe source semantic objects, not a count of physical doors; individual versus aggregate physical representation remains UNKNOWN unless separately evidenced.

CSV decoding first validates UTF-8, then Shift_JIS; the selected encoding is recorded. Mapping uses literal supported headers and preserves all raw attributes. GeoJSON with no `crs` reports the RFC 7946 longitude/latitude default as an assumption. Topology statistics use only source link endpoints. Coordinate gaps, duplicate IDs and absent geometry prevent conclusive endpoint comparisons; they do not trigger repairs. Station-map files produce layer inventories only.

GeoJSON features share an explicit node/link/unknown classification between inspection and export. Unsupported or conflicting evidence stays in `other_features`; a polygon or unidentified null geometry does not become an edge. Literal floor labels use explicit forms or dedicated source fields; generic descriptions such as 階段室 and 地下通路 remain UNKNOWN. Namespace-qualified GML mathematical topology is observed separately from renderable objects and never establishes navigable connectivity.

`overlap` reads the current CityGML envelope and Hokonavi layer inventories. It retains each source bbox/CRS, validates geographic ranges in the declared axis order, compares the horizontal JGD2011 geographic rectangles for intersection/disjointness, and projects bbox boundaries to EPSG:6677 to estimate their minimum separation. Invalid coordinates or non-finite projection results stay UNKNOWN; axes are never guessed. Each edge is sampled into 32 line segments; the reported metric distance is a numerical bbox-boundary approximation, not a feature distance. Projected axis-aligned envelopes are included as context. R1 alone uses spec-based EPSG:6668 inference, and its layers and pair metrics carry `CONDITIONAL_ON_INFERRED_CRS`. Other CSV sources retain UNKNOWN CRS. Bbox overlap never establishes shared floors, matching features or connectivity. The gap packets incorporate computed coverage HOLD items.

## Coordinates and geometry

Source EPSG:6697 is serialized latitude, longitude, orthometric TP height. The tool rejects a different CRS, a missing third ordinate or latitude/longitude outside Japan. EPSG:6677 is defined explicitly as Japan Plane Rectangular CS IX, GRS80, latitude of origin 36°, longitude of origin 139°50′, scale 0.9999, false East/North zero. Local coordinates subtract the explicit rounded projected envelope-centre origin. This is an arbitrary processing origin, **not a surveyed station reference point**. Heights remain orthometric; no geoid/ellipsoid conversion occurs. glTF maps East/Up/−North to x/y/z, in metres, right-handed and Y-up.

CRS tests cover the parameter origin, inverse roundtrips and two independent GSI JGD2011 zone IX numerical controls supplied by the lead (retrieved 2026-10-20). The [Ikebukuro control](https://vldb.gsi.go.jp/sokuchi/surveycalc/surveycalc/bl2xy.pl?outputType=json&refFrame=2&zone=9&latitude=35.729710&longitude=139.711376) and [Shinjuku control](https://vldb.gsi.go.jp/sokuchi/surveycalc/surveycalc/bl2xy.pl?outputType=json&refFrame=2&zone=9&latitude=35.692857&longitude=139.700825) are recorded in `test/fixtures/gsi-bl2xy-controls.json`; GSI publicX is Northing and publicY is Easting. Tests require each axis within 0.0005 m without network calls. These projection controls do not validate station alignment or source currency.

Two streaming SAX passes collect referenced polygon targets and then inspect definitions and uses. Surface orientation signs compose; unsupported or missing targets are reported. Inventory `polygon_count` counts inline definitions plus resolved uses, while `polygon_definition_count` counts definitions once. Per-object records separate inline definitions, resolved uses and unique definition IDs. Room selection counts unique definitions in its source subtree.

Conversion projects each polygon onto its Newell plane, triangulates holes, retains original 3D vertices with the source-use orientation, and counts skipped degenerate/invalid polygons. Boundary/opening representations keep their own orientation. When a selected boundary/opening already represents a polygon, its duplicate Room solid reference is retained in provenance instead of drawing a second coincident shell; a solid use without a selected boundary is converted with its own sign. Per-object sidecars record the use, context, orientation and disposition. Each retained semantic object has native identity and provenance in node extras; an unidentified object has a processing key and null native identity with UNKNOWN status. Meshes use neutral untextured surface-class materials. The resulting GLB is read back to compare semantic node and triangle counts and local bounds within 1 mm. This is a serialization/conversion check, not a visual, collision or navigation acceptance test.

## Reproduce the complete real run

Run these commands sequentially (the validation driver runs frozen installation, typecheck, default tests, real tests and offline acquisition verification in that order):

```sh
pnpm --dir tools/gis install --frozen-lockfile
pnpm --dir tools/gis typecheck
pnpm --dir tools/gis test
pnpm --dir tools/gis gis acquire --all
pnpm --dir tools/gis exec tsx src/real-run.ts
pnpm --dir tools/gis exec tsx src/validate.ts
pnpm --dir tools/gis exec tsx src/summarize.ts
```

The runner calls the public CLI in the requested order: acquisition; both GML inspections; frame creation/roundtrips; the smallest positive-polygon Room subtree and a full conversion for each city; R1 CSV and GeoJSON pair / S01 inspections; bbox overlap; all five POI/archive inspections; resource rights and research tables; gap packets. Each invocation records its command, exit code, elapsed time and external log pointer. Selection evidence is computed from the real feature tree. Any failed CLI invocation is recorded and stops the runner immediately; derived reports are not refreshed after failed prerequisites. Full-file memory/time evidence is emitted with each successful conversion. The current receipts are `docs/gis/real-run.json` and `docs/gis/validation.json`; superseded receipts are archived under `docs/gis/history/`.

## Rights, report size and handoff

PLATEAU GML is recorded as CC BY 4.0 on the dossier's metadata evidence; preserve attribution, license link, source/version and modification notice. The sidecar embeds the source manifest and acquisition record. Hokonavi is recorded as PDL 1.0, subject to attribution, modification notice and third-party exclusions. S01's stated availability deadline is 2027-03-12; this is a source availability date, not an invented revocation of compliant derivatives. Codelist/schema/metadata archive rights stay unknown unless evidence is separately established. No report grants public-product or redistributable-asset approval.

The brief asks for every feature in a Git inventory while also imposing a small-metadata-only Git boundary. Full feature inventories occupy tens of megabytes. To honor that boundary, the complete every-feature tree and semantic evidence IDs live in the external store. The committed inventory holds counts, namespaces, envelope, semantic summaries and a hashed detail pointer. This is the intentional report-placement deviation; no source records are discarded. The lead can audit the detailed JSON locally or regenerate it from the hashes.

See `docs/gis/README.md`, the generated summary, real-run receipts and per-station gap packets. Neither a source file's existence nor an ABSENT_IN_FILE result proves anything about an omitted or currently changed station area. Both stations remain HOLD for passenger-routing claims until the station lead obtains the missing current-world and operator evidence.

## Blender import check (optional)

`scripts/blender_import_check.py` is a headless check that a converted GLB imports into Blender with the expected local frame. It needs Blender 4.x/5.x, installed via Homebrew:

```bash
blender -b --factory-startup -P tools/gis/scripts/blender_import_check.py -- \
  "$GTEKI_GIS_STORE/out/<run_id>.glb" docs/gis/conversions/<run_id>.json /path/outside/repo/<name>
```

After glTF import, Blender is Z-up: x = East, y = North, z = Up. The script compares the imported world bbox with the recorded `bbox_local_ENU`, using a 1 mm tolerance. It writes `<name>.import-check.json` and renders top and perspective Workbench images for review. Renders inherit the PLATEAU CC BY 4.0 attribution obligation and are kept out of Git. Committed results are in `docs/gis/evidence/`.

For a cached replay, use `pnpm --config.offline=true --dir tools/gis exec tsx src/real-run.ts` (then `validate.ts` and `summarize.ts`) with `GTEKI_GIS_OFFLINE=1` in the environment. The pnpm option prevents automatic dependency downloads before the driver starts; the environment switch makes the drivers check cached acquisitions and run frozen installation offline. Missing cached inputs fail the run.

## Versioned walking-network codes and coverage

`codebooks/mlit-walk-network-{2018-03,2024-07}.json` are fingerprinted literal transcriptions, with source SHA, table and printed page per field. `attribute_decoding` reports observed code distributions, per-version undefined codes and label counts, overall compatibility and an always-UNKNOWN applicable version. Membership does not test required-column completeness or current conditions. Raw candidate attributes stay verbatim; decoding appears only in reports. The 2018 waterway code 2 has no label printed in table 3.2 (p15); its null label is explicitly MANUAL with a reason. Real tests normalize whitespace only and check all other labels against acquired PDF text. Intermediate weekday names are not supplied where only the 1–7 range is printed.

The 2024 rank cross-check reads each `r_method` digit independently. Field survey (digit 1) uses all table 3.3 intervals (p21): width 1→Z, 2→A, 3/4→S; slopes 1→S, 2→A, 3/4→B, 5/6→C, 7/8→Z; steps 1→S, 2→A, 3→B, 4→C, 5→Z; every 99→X. Mobility trace (digit 2) uses only red-underlined readings, as required on p20: width code 1→C; slope/step A/B/C use upper thresholds including zero, and their Z bounds remain supported. Width S/A/Z/X and slope/step S/X are `not_checkable` for trace: S's 0% / 0cm cells are black, not red-underlined on p21. Thus code-1 triplet CSS with method 222 has consistent width but not-checkable slope and step. A missing/blank/other method digit uses only supported survey/trace readings; zero slope/step retain S from survey and A/B/C from trace, with accepted membership reported as `method_unknown`. The check never repairs rank or establishes accessibility.

R1 CSV/GeoJSON comparison joins unique IDs, compares all shared fields, and compares CSV lon/lat with GeoJSON Point coordinates. Numeric representation differences are compared numerically without changing either raw value; blank and null both mean absent. CSV links contain no polyline, so geometry equality is UNKNOWN. GRS80 Vincenty length sums only supplied segments and compares literal distance with a 0.05 m rounding threshold plus 0.000001 m floating tolerance. The exact R1 data have 30 links beyond that threshold; the result is `NO_VERDICT`. Low residuals support lon/lat-degree and metre consistency under the stated assumption but cannot identify the datum. EPSG:6668 remains `INFERRED_FROM_SPEC`, citing §2.2 (2018 p5; 2024 p4); RFC 7946 is an assumption only, not evidence for JGD2011.

`overlap` also computes R1 node containment in the acquired PLATEAU geometry bbox by literal floor/in_out and intersection counts for supplied rt_struct 5/7 polylines. This is conditional bbox evidence only. JIS X 0410 codes use 40′×1° first meshes, 5′×7.5′ second meshes and 30″×45″ third meshes; tests include Tokyo Tower → 53393599 and nominal 53394536 bounds. The arithmetic follows the [Statistics Bureau regional-mesh explanation](https://www.stat.go.jp/data/mesh/gaiyou.html); this reference was not fetched in this lane under the network restriction. Closed bboxes include boundary-touching cells. Catalog coverage records latest files, nominal mesh bounds and computed geometry bboxes separately; nominal meshes never establish coverage. Older vintages remain UNKNOWN. See `docs/gis/research/network-codes-and-coverage.md` and generated gap packets for source hashes and findings.


## Resource rights and POI evidence (Lane D)

```sh
pnpm --dir tools/gis gis inspect-poi tokyo-s10-shinjuku-csv
pnpm --dir tools/gis gis inspect-poi tokyo-s10-shinjuku-nishiguchi-csv
pnpm --dir tools/gis gis inspect-poi tokyo-s03-zip
pnpm --dir tools/gis gis inspect-poi plateau-13104-related
pnpm --dir tools/gis gis inspect-poi plateau-13116-related
pnpm --dir tools/gis gis rights-report
pnpm --dir tools/gis gis gap-packet
```

`inspect-poi` records strict UTF-8/Shift_JIS decoding, headers/member names, populated/blank row counts, per-field blank/missing/type/distinct counts and `{ value_sha256, value_type, count }` distributions (no literal values), CRS declarations, native XY bboxes and geometry types. It preserves every literal field value (opening hours, locations, levels, names, URLs, descriptions) only in the hashed, git-ignored external detail report (`detail.store_path`). S03 legacy ZIP filenames are decoded as Shift_JIS; explicit-null CRS and nonstandard Path command tuples cannot become geographic positions. HERE source n1/n2 references are inventoried only, with zero exported edges and `routable:false`. Station relevance is conditional numeric bbox arithmetic against the existing PLATEAU/Hokonavi layer envelopes, never a floor, station membership or connection inference.

**No source values in Git (#124).** The repository is public and some POI sources carry no release permission (KSJ non-commercial P20/P13/N10; S03 promotional prose and linked content are UNKNOWN). Committed files under `docs/gis/**` therefore never contain a literal source field value from any POI source, cleared or not. Allowed: field names (schema keys), blank/missing/type/distinct counts, feature/entity counts, CRS and bbox statistics, station relevance, evidence ids, our derived statuses and short licence/terms quotes. Every distinct field value (and every root property) is committed only as `value_sha256` (SHA-256 of the UTF-8 value; non-string JSON values hash their JSON text, with `value_type` to keep `"1"` and `1` apart) plus `count`, ordered by count then hash and capped at five per field. The writer is `fieldStatistics` / `inventoryJson` in `src/poi.ts`; consumers (`gaps.ts`, `poi-research.ts`) read only the hashed form, and anything needing a literal must read the store detail report and still not commit it. Hashes of low-entropy values can be guessed by dictionary; that is accepted. Rewriting earlier history is an Owner decision recorded on #124. Guard it with the read-only `pnpm --dir tools/gis gis check-poi-literals` (set `GTEKI_GIS_STORE`): it extracts every free-text value from the store's `out/poi/*.json` details and fails (exit 1) if any appears verbatim or JSON-escaped anywhere under `docs/gis/**`. It also fails unless every committed `poi/*.json` report's `detail.store_path` exists in the store with matching `sha256` and `bytes` (`detail_problems`, reasons `missing` / `hash_mismatch`, naming the source), and when zero literals were scanned; stale or unreferenced details in `out/poi` are still scanned as extra inputs; generic words that coincide with our own text are exempt via `codebooks/poi-literal-allowlist.json`, only inside prose: a whole JSON value or key equal to an allowlisted term still fails unless it is one of the declared `structural_values` (our own enum values) or a credited MLIT specification label (class (a), Owner decision (ii)). Substring or paraphrase leakage is not detected. The synthetic tests are `test/poi-literals.test.ts` and `test/poi-rights.test.ts`. The rule text is also generated into `docs/gis/rights/README.md` by `rights-report`.

**Non-POI source literals (#129).** The same rule now covers the other sources, split by recorded rights and recorded decisions in [docs/gis/rights/non-poi-literals.md](../../docs/gis/rights/non-poi-literals.md) (generated by `gis literals-report`; terms quoted verbatim from `sources/sources.yaml`, nothing inferred). Class (a), kept with a credit: the two PLATEAU ubld files (CC BY 4.0: `gml:id`, `gml:name`), the four Hokonavi Ikebukuro sources (Owner decision (i), PR #147 comment 6330792563: attribution under the package-level PDL 1.0 notice, Ikebukuro only) and the MLIT specification labels (2018-03, 2024-07; the codebooks are public by Owner decision (ii), and director gteki-80 extended that to the report labels). The credit is a `credit` field in generated inventory, network and gap JSON, a `Credit:` line in their Markdown, and the sentences listed in the classification file; the MLIT credit names the specification, version, URL and snapshot SHA-256 from `docs/gis/acquisitions/`. Class (b), unclear or no-release (the PLATEAU codelists, rights `unknown`, and Hokonavi E27, Q11): committed `inventory/`, `networks/` and `gaps/` reports carry `{ value_sha256, value_type[, count] }` (`label_hash`, `function_label_hash`, `floor_label_value_hash_distribution`, `value_hash_distribution`, hashed identifier lists) and the verbatim report goes to the git-ignored store (`out/networks/<id>-<sha12>.network-detail.json`, referenced by a `detail` pointer with sha256 and bytes). Source codes (numeric, `(blank)`, `(unavailable)`, `(unknown)`, or a short ASCII token of at most three characters such as rank `SBS`) stay as codes; every other class (b) value, however short, is wording and is hashed. `gis check-literals` (alias `check-poi-literals`) reads the hash-verified store copies of every class (b) source and fails on a leak anywhere under `docs/gis` (whole JSON strings and keys are compared exactly, wording is found as an NFKC substring whatever its length, so `1階のみ`, `1階に` and `地下1階へ` are caught (Japanese particles are letters, so no word boundary is used); a short literal inside a longer known term, meaning class (a) wording, class (b) wording or an allowlisted term, is not counted, longest term first; only an MLIT specification label that is also a class (b) literal is deducted as public, and a word that Hokonavi E27 also owns stays guarded and fails the check), a missing or altered store copy or report detail, zero literals for a source, a network or inventory report whose source is not in the classification (`LITERAL_CLASSES`), a class (a) credit missing from the classification file, a class (a) credit that cannot be composed from the records (an MLIT acquisition record or its sha256 is missing: there is no fallback to the recorded attribution text), or a file that keeps class (a) values without the credit or a pointer to the classification file (an MLIT label of any length counts: a short one where it is data, a whole JSON value or key, table cell or list item, a long one anywhere). Allowlisted generic terms are exempt only inside our own prose; the sole whole-value exemptions are `structural_values` (our own enum values such as `road`, `unknown`, `stairs`), for POI values and class (b) alike, plus, for POI values only, the credited MLIT specification labels (class (b) deducts them as public instead). Every allowlist term has its reason in `justifications`. `gis scrub-literals <path...>` is a deterministic offline migration that replaces class (b) literals with `value_sha256:<hex>` in files no generator can rebuild without a real run (`history/**`, `real-data-summary.*`, prose quoting an identifier). It parses JSON and rewrites only whole values, keys and wording inside strings (never inside a known longer term), and refuses JSON that is not in the generators' 2-space form; the next real run writes the structured form. `tools/gis/codebooks/mlit-walk-network-*.json` are public and each carries a `source_note` (specification, version, URL, snapshot SHA-256, credit). **CI:** `check-literals` needs the private store (`~/.gteki/gis-store`), so it cannot run in CI and nothing on `main` enforces the leak scan by itself; run it on the developer host before a PR. The store-free tests in `test/literals.test.ts` check the committed reports for registered sources, credits and the current classification file. **Scope:** the scan reads `docs/gis/**` only. Hokonavi E27 ids and labels ship in clear in `stations/shinjuku/**`, `tests/e2e/specs/__goldens__/02-navigation.spec.ts/**` and `stations/shinjuku/tools/import-e27.ts` under the Owner's decision of 2026-10-22 (#39 comment 6325100917, on the #16 override); these exempt paths are listed in `non-poi-literals.md` and printed as `exempt_paths` by `check-literals`, not scanned. **Hashes** are unsalted SHA-256 fingerprints of not redistributing the text, not secrecy (director gteki-80 decision, no HMAC). Redaction in `literal-public.ts` is a deny-list of named fields (known limit).

`rights-report` verifies exact resource inclusion in the acquired CKAN snapshot and every short quoted clause against its hash-verified snapshot (including PDF text and ZIP members). The records distinguish RESOURCE, DATASET, SITE_POLICY, ORIGIN_DATASET and NONE claims. A related origin is attached only after JSON/feature-array identity with the catalog's separately acquired direct GeoJSON. A differing feature array leaves the origin unattached and the verdict UNKNOWN. `summarize` recomputes identities as well as checking clauses, hashes and current fingerprints.

The two S10 CSVs and the S03 geometry/factual subset and technical PDFs have conditional CC BY 4.0 clearance. S03 com-entity promotional description prose and linked external content have a separate UNKNOWN field record. The bureau policy is general-site evidence and does not override the explicit dataset grant. The Tokyo S03 catalog snapshot was refetched on 2026-10-21 and the rights reports re-bound to it: the bureau policy page `tokyo-bureau-policy` moved from sha256 `ff245d91…` to `cbcbf616…` (and the `shinjuku_shisetsu` page from `53f08bf6…` to `e6e2f9d5…`; see `acquisitions/tokyo-s03-catalog.json` and `rights/tokyo-s03-*.json`); the clause 「無断で複製・転用することはできません。」 is still verbatim and `rights-report` re-verified every quoted clause. The page can differ slightly between fetches. HERE Venues Community in the specification is a format/provenance clue only. CC BY 4.0 §2(b)(2) excludes trademarks: plain factual store/station labels only; logos and brand artwork are not cleared.

For both related ZIPs, shelter/P20, park/P13 and emergency_route/N10-2024 are RESTRICTED for commercial/redistribution use under their verified non-commercial origin terms. Station/railway/N02-2024 and border/N03-2025 are CLEARED_WITH_CONDITIONS under the verified CC BY origin plus PLATEAU PDL 1.0 (CC BY alternative). Retain TP+TN credits and the N03 survey notice. Landmark/GSI remains UNKNOWN because the downstream scope and required wording of 令7関公第296号 are unpublished in the acquired material. Each whole related ZIP remains UNKNOWN and requires splitting. API/catalog evidence has no inferred self-licence. Every new publish gate stays HOLD; nothing becomes routable.

Attribution templates in `docs/gis/rights/*.json` and its README are suggested examples, not mandated verbatim. TP identifies the PLATEAU ward/year catalog, PASCO creator, CMS converter where supplied, PLATEAU/PDL licence and actual edits. TN identifies the origin product/year, source URL, CC BY licence and actual edits. Preserve supplied rights and approval notices, including the N03 R 6JHf 503 notice; do not present it as a new approval issued to GTEki. RESTRICTED and UNKNOWN examples are provisional internal source records and grant no release permission.

The successful Tokyo portal terms snapshot at `https://portal.data.metro.tokyo.lg.jp/terms/` is retained. Supporting snapshots include the five exact KSJ product pages, current/old terms, four GSI pages, PLATEAU policy, PDL 1.0, CC BY 4.0 Japanese legal code, official API documentation, S03 landing/bureau policy and existing contextual material. Failed terms URLs are hashed with HTTP status and never interpreted as licence text. No origin is inferred from schema similarity or generic CityGML metadata.

For a restricted-network replay, `GTEKI_GIS_ONLINE_SOURCE_IDS` remains an optional explicit allowlist; other inputs are hash-verified offline, and missing/corrupt inputs fail. Without that variable `acquire --all` acquires all 46 sources and their supporting documents online. `GTEKI_GIS_OFFLINE=1` makes the real runner verify cached acquisitions. The original 19 manifest declarations remain unchanged. The ordered install/typecheck/test/acquire/real-run/validate/summarize sequence above remains required, with summarize last. Out-of-band POI/rights writes invalidate the current real-run receipt.

## PLATEAU vintages, ZIP member identity and bbox/CRS hardening

```sh
pnpm --dir tools/gis gis acquire plateau-13104-package-2023
pnpm --dir tools/gis gis inspect-network hokonavi-oedo-shinjuku-network-geojson
pnpm --dir tools/gis gis inspect-network hokonavi-oedo-shinjuku-stationmap-geojson
pnpm --dir tools/gis gis inspect-vintages
```

`inspect-vintages` reads the two 2023 新宿区 CityGML archives listed in the hashed `plateau-13104-package-2023` CKAN snapshot by HTTP range. It fetches only the ZIP end record and central directory, then the selected `ubld` members whose mesh touches the E27 layers' meshes (closed intersection) or target mesh 53394525. Nothing is downloaded whole. The live fetcher keeps main's zero-hop redirect rule: it requests with `redirect: manual`, refuses every 3xx, requires the final URL to equal the package's URL, and accepts only the `assets.cms.plateau.reearth.io` origin. Archive identity is a strong ETag (sent as `If-Range`) plus a pinned final URL, `206` with matching `Content-Range` and total length on every range; weak or missing ETags fail before any byte is retained. Each selected member is checked for local-header/central-directory agreement, size and CRC32, and hashed with SHA-256. Range payloads, central directories and members are stored content-addressed in the external store; Git receives `docs/gis/vintages/shinjuku-2023.{json,md}` and the receipts in `docs/gis/acquisitions/vintages/`. All outputs are promoted together by `report-transaction.ts` and rolled back on any failure. Every finding is UNVERIFIED, `routable: false`, rights HOLD, licence UNKNOWN.

The report accepts the E27 network reports only when they carry the current tool fingerprint, the current acquisition hashes and complete lineage. A layer is compared only when its `crs` is a plain `{type: "name"}` geographic declaration, its bbox status is `COMPUTED` and valid, and no other declaration in the same report conflicts. Linked, malformed, null, assumed, conflicting or INCOMPLETE inputs (and a missing 2023 CityGML bbox) give UNKNOWN, never DISJOINT, and select no mesh.

### Municipal evidence profile (`csv-profile`)

Sixteen evidence-only sources (publish gate HOLD, nothing converted) were added on 2026-10-22: nine Tokyo ward lists (landmarks, shelters, parks), the Tokyo emergency-route ZIP, the west-Shinjuku walking ZIP, the Toei station-information CSV, three Hokonavi packages (Oedo E01, E28, Shibuya/Sendagaya/Shinjuku) and the G-spatial `0401` package snapshot (manifest count 73). Each ward/Tokyo source downloads its data file plus supporting documents (CKAN `package_show`, portal terms, CC BY 4.0 deed); the Hokonavi packages download `package_show` plus the resources as supporting documents.

```sh
pnpm --dir tools/gis gis csv-profile <source_id>[:<supporting_doc_id>]... [--out docs/gis/research/<file>.md]
```

Offline and read-only against the store. Per CSV it prints encoding (UTF-8, UTF-8 BOM, UTF-16 BOM, Shift_JIS, or an xlsx workbook mislabelled as CSV), delimiter, row count, column names, lat/lon and CRS columns (distinct CRS values only while few and short), the lon/lat bbox, an axis-swap verdict, and per-station counts (Ikebukuro window from `sources/context/ikebukuro.json`, Shinjuku origin disc; origins from `stations/<id>/gteki/station.json`). Per ZIP it lists member formats, says whether vector data (shapefile, GeoJSON) is present, and reads shapefile headers, `.prj` names, DBF field names and polyline records against the windows. A `CLEAN_CANDIDATE`, `NOT_CLEAN` or `UNKNOWN` verdict follows the CC BY rule of the reassessment note section 7.5. With `--out` the report is a Markdown file under `docs/gis` holding counts, column names, CRS names, bbox numbers and hashes only; a column name that contains a value guarded by `check-literals` is withheld. Results: `docs/gis/research/2026-10-22-municipal-evidence-profile.md` (generated) and `2026-10-22-municipal-evidence-decisions.md`.

`geo-bbox.ts` computes every GeoJSON bbox. Coordinate nesting is validated per geometry type, and traversal is bounded by 1,000,000 visits and 16 GeometryCollection levels. A malformed, unsupported or over-budget geometry, or a feature- or geometry-level `crs` override, withholds the whole bbox (`bbox: null`, `bbox_status: INCOMPLETE_*`). `inspect-network` and `inspect-poi` use it, and a link-type or otherwise non-`name` `crs` never selects an endpoint-distance method. An explicit `"crs": null` is UNKNOWN; only an absent member is the RFC 7946 assumption.

`readZip` entries now carry `name_bytes_hex` (the raw central-directory name bytes: the identity), `name_utf8_flag`, `name_cp437`, `name_utf8` and a labelled `name_cp932_candidate`, with `name_encoding_status` of `DECLARED_UTF8`, `DECLARED_UNICODE_PATH_EXTRA`, `ASCII_ONLY`, `CANDIDATE_CP932_UNDECLARED` or `UNDECLARED_UNRESOLVED`. `name` is unchanged: the specification decoding, or the caller-asserted `legacyFileNameEncoding` used for S03.

Vintage comparison gates (fix pass 1): a member's CityGML geometry coverage (`geometry_coverage`: resolved vs unresolved/unsupported references) is recorded, and INTERSECTS/DISJOINT require it to be complete, otherwise the row is UNKNOWN with an `unknown_reason`. Every declared network CRS name, geographic or not, is checked for disagreement (for example EPSG:6668 with EPSG:6677 in station-map members), so a conflicting report yields no usable layer. `verifyVintageEvidence` rejects a report whose `tool_input_sha256` is missing or differs from the current tool fingerprint.

Round 2: coverage also requires zero unconsumed coordinate-bearing GML elements (`geometry_coverage_gaps` in the CityGML inventory counts `pos`/`posList`/`coordinates`/`coord` outside a Polygon ring, for example `Ring/curveMember/LineString`; such shapes are counted, not parsed, so a bbox that omits them cannot yield DISJOINT). The vintage `input_sources` inherits each E27 network report's transitive inputs (walking-network specifications included), and `verifyVintageEvidence` re-runs `assertNetworkInspectionCurrent` on those reports and requires every one of those inputs, with matching hashes, in the vintage report.

## Street-level context (#39)

Visual-only PLATEAU surface buildings and roads around a station, in the **station frame**, for Lane G. Issue [#39](https://github.com/nurockplayer/gteki/issues/39); Ikebukuro first, Shinjuku second (station lead decision, #39 comment 6324045059). Everything is `UNVERIFIED` and `NOT_FOR_ROUTING`, gates stay `HOLD`/`CONDITIONAL`, and no rights clearance is added. Full status, open questions and wiring: `docs/gis/HANDOFF.md`, "Street-level context (#39)".

```sh
pnpm --dir tools/gis gis acquire plateau-catalog-bldg-tran-13116-13104 plateau-13116-bldg-53394576 plateau-13116-bldg-53394577 plateau-13116-tran-53394576 plateau-13116-tran-53394577
pnpm --dir tools/gis gis station-frame ikebukuro            # frames/ikebukuro-station-enu-v0.json (committed; rerun only if station.json origin changes)
pnpm --dir tools/gis gis context-glb ikebukuro                      # config defaults: R_origin 250, R_exit 120, merge kind, variant high
pnpm --dir tools/gis gis context-glb ikebukuro --variant low         # buildings LOD1 only
pnpm --dir tools/gis gis context-glb ikebukuro --merge tiles:150     # grid tiles per kind instead of one mesh per kind
pnpm --dir tools/gis gis context-glb ikebukuro --merge none          # one node per feature (debugging)
pnpm --dir tools/gis gis context-glb ikebukuro --variant low --kinds bldg   # buildings-only low GLB (phones)
pnpm --dir tools/gis gis context-glb ikebukuro --radius 250 --exit-radius 0   # origin disc only (no graph.json read)
```

Options: `--radius M` (R_origin), `--exit-radius M` (R_exit; 0 = no exit discs), `--merge none|kind|tiles:<size_m>` (default from the config, `kind`), `--variant high|low` (default `high`), `--kinds bldg,tran` (default from the config, else both; a non-empty subset), `--sources id,id` (replaces the config's source list; the mesh-coverage check still applies).

- **Sources:** `plateau-catalog-bldg-tran-13116-13104` plus `plateau-{13116,13104}-{bldg,tran}-<mesh>` (Ikebukuro `53394576`/`53394577`, Shinjuku `53394525`/`53394526`/`53394535`/`53394536`; the north pair's bldg files are acquired; all four carry the decoded size served on 2026-10-22 as `expected_bytes` (bldg 124,173,341 / 138,190,372; tran 31,785,752 / 25,412,513) and a pattern-derived `expected_url` that `gis acquire` records as matching the live catalog; the tran pair is not acquired). `expected_bytes` above 128 MiB raises that source's download cap to exactly that size; all other sources keep the 128 MiB cap. The catalog `fileSize` is exact for `tran` but 0.3-0.5 % short for `bldg`, so the manifest declares the measured served size.
- **Frame:** `station-enu` (packages/geo `StationFrame`: ENU tangent plane on GRS80, `z = height - hM`). Created from `stations/<id>/gteki/station.json` (read-only, SHA-256 recorded); by default refused when `hM` is not a number or the CRS is not EPSG:6697 (Shinjuku). `gis station-frame <station> [frame_id] --vertical per_feature_ground` is the explicit opt-in for a station whose `hM` is null on purpose (below): it writes a horizontal-only frame (`vertical_mode: per_feature_ground`, `origin.hM: null`, origin CRS EPSG:6668 or 6697, `horizontal_origin_height_m: 0`) with no vertical datum. `citygml-to-glb --frame <station-enu frame>` works for any EPSG:6697 source; envelope frames keep their source-provenance check. Pinned to packages/geo by `test/fixtures/station-enu-vectors.json` (0/250/435 m, 1 mm).
- **Window = union of discs:** one disc of `R_origin` (250 m) at the station origin plus one disc of `R_exit` (120 m) around every node of `stations/<id>/gteki/graph.json` that the context config's `window.node_rule` marks as an exit connector (`node.kind` in `exit_kinds`) or a street-level node (`node.floorId` in `street_floor_ids`). Nothing is guessed: the rule is explicit config. Ikebukuro: `exit_kinds ["exit"]`, `street_floor_ids ["street"]`; the committed graph has 62 nodes, 20 of kind `exit`, all 20 on floor `street`, no other street-level node, so 21 discs. With `node_rule.exit_poi_connectors: true` (Ikebukuro) every graph node that `pois.json` names in `connectorNodeIds` of a POI whose `category` is `exit` also gets a disc: that adds exactly `x36f`, `x4f` and `x13f` (b1 stair feet of exit-36, exit-4, exit-13), so 23 nodes and 24 discs; other `stair_end` nodes do not. `pois.json` is read-only and its sha256 is recorded beside the graph's; the mesh coverage stays `53394576` + `53394577`. `graph.json` is read-only and its sha256 is recorded in the receipt and in every mesh's extras.
- **Selection:** a top-level `bldg:Building` / `tran:Road` is selected when its XY bbox (all vertices, every LOD) meets **any** disc (closed, exact bbox-disc distance); whole features, never cut. **LOD (variant high):** buildings LOD2 else LOD1 (never LOD0, never both); roads LOD3 only, because LOD1/LOD2 roads are flat at z=0 (excluded and counted; no ground height is invented). **Variant low:** buildings LOD1 only (a building without LOD1 is excluded and counted as `building_no_lod1_excluded_in_low_variant`); roads unchanged (LOD3), with building and road triangles reported separately (`totals.triangles_by_kind`) so roads can be dropped from low. Nothing is decimated or simplified.
- **Mesh coverage (fail closed):** before any source is read, the 3rd-level JIS X 0410 meshes (8 digits, 30" x 45" cells; `meshCode3`) that any disc touches (plus `window.mesh_margin_m`, 50 m for Ikebukuro, because served features straddle their cell edge by up to about 38 m) are computed from the cell geometry in the station frame. If a needed mesh has no bldg or no tran source in the config, or a configured needed source is not acquired, `context-glb` fails and names the meshes; it never clips silently. Configured sources for meshes the window does not touch are ignored and listed as `unused_sources`. The Ikebukuro window needs `53394576` and `53394577` (bldg and tran), all four already acquired; the next mesh (`53394586`) only matters beyond about 100 m of margin.
- **Kinds (`--kinds bldg|tran|bldg,tran`):** default from the station config's optional `kinds`, else both. Ikebukuro defaults to both kinds. **Roads ship as geometry only, under an Owner risk acceptance** (`docs/gis/decisions/2026-10-22-plateau-tran-geometry-risk-acceptance.md`, #39): the GSI approval 令7関公第296号 in the PLATEAU `tran` lineage is treated as attribute-scoped, no `tran` attribute is shipped (a test enforces this), and the UNKNOWN rights evidence is unchanged. `--kinds bldg` gives the buildings-only files. Deploy attribution, shown as-is wherever the context renders: 「出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成」. An excluded kind's sources are never opened or scanned, its meshes are absent, and mesh coverage is checked only for the requested kinds. Receipt, run id, window and every mesh/node/scene extras record `kinds`; a subset adds a suffix to the run id (`...-low-kind-bldg-<digest>`), the full run keeps the old id shape. Refused: any value other than `bldg`/`tran`.
- **Merged output (`--merge`):** `kind` (default) writes one building mesh `ctx_bldg_all` and one road mesh `ctx_road_all`, one primitive and one material (`building`, `road_surface`) each, so 2 draw calls. `tiles:<size_m>` writes spatial grid tiles per kind, `ctx_bldg_t03_05` (column, row; grid anchored at the window bounding box floored to the tile size; a feature goes to the tile of its bbox centre, whole). `none` is the per-feature layout (`ctx_bldg_<gml_id>`, four per-class materials). Mesh and node extras carry `gteki_role "context"`, `navigation_use NOT_FOR_ROUTING`, `visual_only`, `source_ids` and `source_sha256s`, `frame_id`, `station_json_sha256`, `graph_sha256`, the window spec, `lod_used` counts, `merge`, `variant`. Provenance per feature lives in the sidecar and the receipt as a feature table (`gml_id, source_id, lod, mesh, tri_start, tri_count`); the readback fails the run unless the ranges cover every triangle of every merged mesh exactly once.
- **Two passes, bounded memory:** pass 1 keeps only gml:id, bbox and LOD facts per feature; pass 2 retains, converts and discards only the selected features. Textures are never read. `scanCityGml` and the ubld conversion are untouched (`test/ubld-regression.test.ts` pins their GLB bytes).
- **Tagging:** nodes `ctx_bldg_<gml_id>` / `ctx_road_<gml_id>` with `extras.gteki_role = "context"`, `navigation_use: "NOT_FOR_ROUTING"`, `visual_only: true`, source/frame/`station_json_sha256`/`lod_used` and the PLATEAU attribution. Node names never match an explorer role word; the readback fails the run otherwise.
- **Outputs:** GLB and `.provenance.json` in the store (`out/context-<station>-r<R>-x<R_exit>-<frame>-<variant>-<merge>-<digest>.glb`); receipt in `docs/gis/context/<run_id>.json` (kept out of `docs/gis/conversions/` so `real-run`/`summarize` ignore it).
- **Graph node ids in receipts (#129).** The receipt is committed to `docs/gis`, so the window's graph node ids (`window.graph.selected[].id`, `window.graph.pois.added_beyond_kind_and_floor[]`, `exit_neighbours.pois[].connector_node_ids`) are written as `{ value_sha256, value_type }` (`hashedValue`) unless the station config field `graph_literal_source_id` names a class (a) source of `src/literal-classes.ts` or the reserved `gteki-authored`. Shinjuku names `hokonavi-oedo-shinjuku-network-geojson` (class (b): its ids are E27 `n:<node_id>`); Ikebukuro names `gteki-authored` (hand-authored `data/graph.src.json`; the Hokonavi R1 files were not used for its graph). A missing, class (b) or unknown value hashes. The store sidecar and GLB keep the verbatim ids; floor ids (`toei-nwd-<ordinal>`), kinds and coordinates stay. The field is read at receipt time only and is not in the run digest (the graph file sha256 already is).
- **Shinjuku** is `READY` (`sources/context/shinjuku.json`); its four bldg meshes are acquired and four receipts are committed (see below); see "Shinjuku: per-feature ground flattening" below.

### Shinjuku: per-feature ground flattening (decision: #39 comment 6324045059)

`stations/shinjuku/gteki/station.json` has origin 35.687, 139.6994, JGD2011, EPSG:6668, ENU, `hM: null` on purpose and symbolic floors (street = 0). Implemented exactly as the station lead decided:

```sh
pnpm --dir tools/gis gis acquire plateau-13104-bldg-53394535 plateau-13104-bldg-53394536   # acquired; expected_bytes is recorded in sources.yaml
pnpm --dir tools/gis gis station-frame shinjuku --vertical per_feature_ground   # frames/shinjuku-station-enu-v0.json (committed)
pnpm --dir tools/gis gis context-glb shinjuku                                  # defaults: kinds bldg, merge kind, variant high
```

- **Frame** (`frames/shinjuku-station-enu-v0.json`, `vertical_mode: per_feature_ground`): horizontal part = the same GRS80 geodetic -> ECEF -> ENU as Ikebukuro, evaluated at the station origin (ECEF origin at ellipsoidal h 0); nothing is translated from any other frame. No vertical datum: `origin.hM` stays null and the frame defines x/y only. `stationLocal` / `crs.toLocal` refuse such a frame (so `citygml-to-glb` cannot misuse it); the context code uses `stationHorizontal`. Ikebukuro's frame and `createStationEnuFrame` default output are unchanged (`vertical_mode` and `horizontal_origin_height_m` exist only on the new frame; a test pins the key list).
- **CRS check.** The PLATEAU 13104 bldg files carry `srsName http://www.opengis.net/def/crs/EPSG/0/6697`, `srsDimension 3`, and the envelope `35.68296446901577 139.6872307124115 0` is (latitude, longitude, height) (verified in the stored 53394525 and 53394526; the scanner refuses any other srsName and guards lat 24-46 / lon 122-154). EPSG:6697 is the compound JGD2011 geographic 2D (EPSG:6668) + JGD2011 height CRS, so its horizontal part is the station origin's EPSG:6668 (same datum, same GRS80): source latitude/longitude are used as published, with no horizontal transformation. (That definition is EPSG registry knowledge recorded here and in the frame's `horizontal` text; it was not re-fetched offline.)
- **Vertical:** `z_local = z_TP - groundHeight(building)`, per building, never one constant. `groundHeight` is chosen per building by priority: (1) `ground_height_attribute`, the building's own CityGML ground-height attribute if it carries a configured one; (2) `ground_surface_lod2`, when LOD2 is drawn and the building has `bldg:GroundSurface` polygons, their minimum z (their max - min spread is recorded per building), so a sunken entrance or light well in the walls cannot pull the base down; (3) `lod1_solid_bottom`, the minimum z of the `lod1Solid`, even when LOD2 is drawn (also the basis of every LOD1-drawn building, e.g. the low variant); (4) `min_z_of_drawn_lod`, the minimum over the triangulated polygons of the LOD drawn. Roads keep (4) (or (1)). All inputs come from the polygons the single collect pass already retains, so there is no extra pass over the large GML files. A `GroundSurface` nested in a `BuildingInstallation` would also count (the scanner records the nearest semantic surface only); this was not observed. **PLATEAU bldg carries no such attribute:** a census of every `bldg:`/`uro:`/`gen:`/`core:` element of the 1,600 buildings of 53394525 found none (only `measuredHeight`, `storeysAboveGround/BelowGround`, `lod0RoofEdge`, `lod1Solid`/`lod2Solid`/`lod2MultiSurface`, `uro:BuildingDetailAttribute`, `uro:DataQualityAttribute` incl. `lod1HeightType`, `uro:BuildingIDAttribute`, KeyValuePair, disaster risk, and `gen:stringAttribute` named `説明注記` and the 13+code string), 53394526 has the same two `gen:` names, and the uro 3.2 schema in `plateau-13104-schemas` defines `elevationOfTerrain` only on `uro:IfcBuilding` (not present). `bldg:GroundSurface` polygons exist for 1,055 of 1,600 buildings but are LOD2 geometry, not an attribute. So the shipped config lists `ground_height_attributes: []` and basis (1) is never used on the current files; the attribute path exists (config `ground_height_attributes: [<gen attribute name>]`, a `gen:measureAttribute|doubleAttribute|intAttribute|stringAttribute` directly under the building, metres, finite number, otherwise the run fails) for a later PLATEAU release. The census covers 53394525/26 only; the north meshes 53394535/36 were opened by the context runs but contribute no building to the 520 converted (the 300 m discs plus margin touch them, nothing is selected), so their attributes were not surveyed.
- **Footprint:** union of 300 m discs (`r_exit_m`) around the connector nodes of `poi:exit:1..4` only (new `node_rule.poi_ids`; positions from `graph.json` via `pois.json` `connectorNodeIds`). Exits 5 and 6 reach only B1 and are not listed. `r_origin_m: 0` is allowed and adds no origin disc. A configured POI id that is missing from `pois.json`, a POI without a resolvable connector node, or a connector node missing from the graph fails the run (nothing is skipped or guessed). Needed 3rd-level meshes with the 50 m margin: `53394525`, `53394526`, `53394535`, `53394536` (test-pinned); coverage stays fail closed.
- **Kinds:** default `["bldg"]` (Shinjuku's surface layer already draws roads; the Shinjuku director asked for buildings only; the Owner's roads acceptance (b) covers 13104 tran too, Q12 = Yes, #39 comment 6324726321, see `docs/gis/decisions/owner-rights-questions.md`). `--kinds tran` flattens roads per feature the same way (min of the LOD3 geometry).
- **Output and rights:** `ctx_bldg_*` names, merge kind/tiles, high/low variants, no textures, `gteki_role context`, `NOT_FOR_ROUTING`, `visual_only`, attribution 「出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成」. Receipt, scene extras and every node/mesh extras carry `vertical_mode`, `height_basis: "per_feature_ground_flattened_symbolic_street_z0"` (Ikebukuro stays on its TP `height_basis` text, with no new field), `modifications: ["building bases flattened to street level", ...]` and a `modification_notice`. The receipt's `ground_offsets` gives, for buildings (and roads when converted), the count, min/median/max of the subtracted ground heights (m, source TP heights, rounded to 1 mm; median of an even count is the mean of the middle two) and `basis_counts` per basis (keys in priority order: `ground_height_attribute`, `ground_surface_lod2`, `lod1_solid_bottom`, `min_z_of_drawn_lod`), plus `ground_surface_spread` (count/min/median/max of the per-building GroundSurface max - min spread). The feature table gains `ground_offset_m`, `ground_basis` and `ground_surface_spread_m` columns, and sidecar rows carry `ground_height_m` / `ground_basis` / `ground_surface_spread_m`.
- **Shinjuku credit (Owner decision Q10 Option A, #39 comment 6324813261):** the station context config may set `attribution_text` (+ `attribution_decision`, an https URL); it replaces the source credit in the GLB copyright, scene/node/mesh extras, receipt and sidecar, must start with every selected source's exact attribution (else the run fails), and Shinjuku's is 「出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成（建物の基部を地表面の高さにそろえて表示）」; Ikebukuro keeps the plain source credit.
- **Exit-neighbour spread** (config `exit_neighbour_radius_m`, Shinjuku 30; flatten mode only): the receipt's `exit_neighbours` lists, for each window POI (`poi:exit:1..4`), the converted buildings whose footprint bbox (all vertices, every LOD, horizontal station frame) lies within that radius of one of the POI's connector nodes (closed distance; a building near two exits is listed under both): `count`, `ground_height_m` {count, min, median, max of the subtracted ground height, m}, `basis_counts` and `gml_ids`, so mismatch at the exit tops can be judged. It lives in the receipt only (not in the GLB) and is part of the run-id digest.
- **Committed Shinjuku receipts** (`docs/gis/context/context-shinjuku-r0-x300-shinjuku-station-enu-v0-{high,low}-{kind,tiles380}-bldg-*.json`, from a capped container run, 520 buildings, all from 53394525/26): high = 469 LOD2 + 51 LOD1, 83,705 triangles; low = LOD1, 14,260 triangles; `kind` = 1 draw, `tiles:380` = 6 draws (most triangles in one draw: high 45,421, low 5,284). The run id digest includes `toolFingerprint()` (a hash of `src/`, `sources/`, `frames/`, `test/`, `codebooks/` and the package files, not this README), which was `2c04ead5…` for these receipts: any later change under those paths re-keys every run id, so rerun `context-glb` after merging other `tools/gis` changes. Summary and the 31.46 m building near exits 3/4: `docs/gis/HANDOFF.md`, "Shinjuku: committed receipts".

### Running the real Ikebukuro context (memory-capped)

The real GMLs are 20-168 MB each (about 490 MB in total for the four Ikebukuro files). Do not run this on a shared host; use a container with a memory cap. Inside the container (repo mounted, `GTEKI_GIS_STORE` pointing at a store that already holds the four acquired sources):

```sh
pnpm --dir tools/gis install --frozen-lockfile
export NODE_OPTIONS=--max-old-space-size=768
pnpm --dir tools/gis gis context-glb ikebukuro --variant high   # merge kind: ctx_bldg_all + ctx_road_all
pnpm --dir tools/gis gis context-glb ikebukuro --variant low
pnpm --dir tools/gis gis context-glb ikebukuro --variant low --kinds bldg   # optional buildings-only low GLB; scans only the two bldg files
```

Run the two variants one after the other (not in parallel). Expected need per run: roughly 330-420 MB peak RSS and under a minute (each file is scanned twice at about 30 MB/s; the earlier 250 m disc run measured 327 MB RSS and 14.8 s in a `--memory 1g` container; the window selects about 1.3 times as many features, and merged meshes hold their vertex arrays until the end). Memory scales with the number of selected features, not with the file. A 1 GB `--memory` limit is generous. `context-glb` re-verifies each source's stored SHA-256 before use, so no separate `acquire --offline` is needed.

### Context overlay: station, railway and municipal boundary lines (`context-overlay`)

Visual-only 2D lines from KSJ N02-2025 (`ksj-n02-2025`) and KSJ N03-2026 (`ksj-n03-2026`), both CC BY 4.0, publish gate CONDITIONAL, in the station frame. `UNVERIFIED`, `gteki_role context`, `NOT_FOR_ROUTING`, never routable. Layers are grouped by source, so each receipt, its credit and its leak guard cover exactly one source: a station run writes one station+railway receipt and one border receipt. Overlay and context receipts hash only the station.json origin (`lat`, `lon`, `hM`, `crs`), plus the street-floor `renderElevationM` for overlay z evidence, so unrelated station.json edits do not re-key runs. A context receipt also retains the frame's historical `station_json_sha256`.

```sh
pnpm --dir tools/gis gis acquire ksj-n02-2025                        # 14.9 MB nationwide ZIP + product page + KSJ terms snapshots
pnpm --dir tools/gis gis acquire ksj-n03-2026                        # 13.2 MB Tokyo (13) ZIP + product page + KSJ terms snapshots
pnpm --dir tools/gis gis context-overlay ikebukuro                   # all kinds; selection window from overlay.window (700 m origin disc)
pnpm --dir tools/gis gis context-overlay shinjuku --kinds railway    # --kinds station|railway|border, --no-glb, --radius, --clip-radius <m>|0|none
```

- **Input:** members of each ZIP, named in the `overlay.layers` of `sources/context/<station>.json`: `N02-25_GML/UTF-8/N02-25_Station.geojson` (10,234 `LineString` features, so N02 stations are short lines, not points), `N02-25_GML/UTF-8/N02-25_RailroadSection.geojson` (21,933 features) and `N03-20260101_13.geojson` (6,904 `MultiPolygon` features, Tokyo-wide). Only those members are read; the other ZIP members are ignored.
- **Border layer:** `kind: "border"`, `geometry: "polygon_rings"` reads the rings of a `Polygon` / `MultiPolygon` as closed lines (exterior and holes alike; no ring role is kept). `select: {"kind": "municipality_code", "property": "N03_007", "code": ...}` keeps only the station's own municipality polygon (Ikebukuro 13116, Shinjuku 13104) before any geometry is parsed; the Tokyo file also holds island positions outside the Japan latitude range. The code and the property name are selection inputs only and are never copied to an output; the receipt counts the other features as `outside_selection`.
- **CRS and axis order (read from the file, never assumed):** the GeoJSON files declare `urn:ogc:def:crs:EPSG::6668` (JGD2011 geographic) and list positions as `[longitude, latitude]`. The command classifies the vertices it reads by the Japan ranges (longitude 122-154, latitude 24-46 are disjoint), fails on a missing or other CRS, on an ambiguous or out-of-range position, on mixed orders, and on a geometry that does not match the layer's `geometry` (`LineString` / `MultiLineString`, or `Polygon` / `MultiPolygon`). A file with `[lat, lon]` is also read correctly (tested).
- **Selection (`overlay.window`, both stations `{ "kind": "origin_disc", "radius_m": 700 }`):** the director's 2026-10-23 decision; it replaces the building window (250 m plus exit discs) for the overlay only, and the top-level `window` used by `context-glb` is unchanged. A feature is selected when any segment of its projected line meets the closed disc (exact segment distance); a ring whose bbox encloses the disc is not skipped by the prefilter. Without `overlay.window` the graph-derived `buildContextWindow` discs are used as before. A degree box prefilter skips most of a nationwide file before projection.
- **Clip (config `overlay.clip`, both stations `{ kind: "origin_disc", radius_m: 700 }`):** after projection each selected line is clipped in station-frame XY to the disc of that radius around the station frame origin (x = y = 0), with exact segment and circle intersections. A line that leaves and re-enters becomes several parts (a `MultiLineString`); parts shorter than 0.01 m (tangent touches, slivers) are dropped, and a feature with nothing left is dropped and counted (`dropped_by_clip`). A line wholly inside is untouched. `--clip-radius <m>` overrides the config radius; `0` or `none` disables clipping. `feature_hash` stays the hash of the whole SOURCE feature; each output feature carries `clipped` true or false. Receipt and sidecar carry `clip: {kind, radius_m, center: "station frame origin", features_clipped, vertices_before, vertices_after}` and a note that the geometry is clipped and is not the full source line; the bbox is that of the clipped geometry. Vertices are rounded to 1 mm, so a cut point can sit up to about 1 mm off the circle. The clip radius is part of the run digest.
- **Projection:** `stationLocal` for Ikebukuro (`ikebukuro-station-enu-v0`). Shinjuku has no station-enu frame (`origin.hM` null), so it uses `origin-only`: the horizontal ENU at the `station.json` origin, evaluated at height 0 (same x/y to well under a millimetre), no vertical anchor asserted.
- **z (per-station config, `overlay.z`; no DEM draping, no baked offset):** Ikebukuro constant 32.5, recorded as "render z = street floor renderElevationM" (the ordinal-0 floor of `stations/ikebukuro/gteki/station.json`; that floor has `elevationM` null and `elevationSource` unknown, so this is a render anchor and not a TP ground height). Shinjuku constant 0, recorded as "symbolic street z = 0 (no datum asserted)". The value is re-read from `station.json` on every run and a mismatch fails the run.
- **Empty results:** a source whose features all fall outside the window still writes its receipt — counts, the reason and `outputs: {}`, with no GeoJSON and no GLB. The Toshima boundary is 961 m from the Ikebukuro origin, so the Ikebukuro border run is empty by construction; the Shinjuku border run draws 1 feature (69 vertices, clipped).
- **Properties kept:** `gteki_role`, `navigation_use`, `visual_only`, `kind` (`station`, `railway` or `border`), `source_id`, `source_sha256`, `feature_hash` (sha256 of the source feature as parsed) and `credit`. No name, code, operator, line, class, municipality or other source attribute is copied, and none is written to the GeoJSON, GLB extras, sidecar or receipt. A leak guard compares every output with the keys and string values of the selected features and fails the run on a hit. N02 has no underground versus at-grade field, so rail ribbons say nothing about track level.
- **Outputs:** private store `out/overlay-<station>-r<R>[-x<Rexit>]-<frame>[-kinds]-<digest>.geojson` (station-frame `[x east, y north, z]` metres), `.glb` (flat ribbons merged per kind: `ctx_rail_all` 1.5 m, `ctx_station_all` 3 m, `ctx_border_all` 2 m; two triangles per segment; read back and checked to 1 mm) and `.provenance.json`. Public receipt `docs/gis/context/overlay-<...>.json`: counts, member and feature-hash digests, bbox, credit, z basis, frame, source sha256, output hashes.
- **Credit (wherever the overlay renders):** N02 「出典：国土交通省国土数値情報ダウンロードサイト（https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html）を加工して作成」. N03 「出典：国土交通省国土数値情報ダウンロードサイト（https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html）を加工して作成／測量法に基づく国土地理院長承認（複製）R 7JHf 351」, the notice verbatim from the product page.
- **Cost:** about 1.3 s and 350 MB peak RSS per station for N02 (the two GeoJSON members are parsed whole) and a further few seconds for the 18 MB N03 GeoJSON; run it under the shared test lock.

### Context landmarks: cultural-property points (`context-landmarks`)

Point landmarks from the Shinjuku ward cultural-property list (`tokyo-muni-shinjuku-cultural-properties-csv`, CC BY 4.0 at dataset level) as visual context only: `UNVERIFIED`, `gteki_role context`, `NOT_FOR_ROUTING`, never routable, no GLB in this version. The frame, z and projection are the overlay's, and the command refuses to run until the source's `publish_gate` leaves `HOLD`.

```sh
pnpm --dir tools/gis gis acquire tokyo-muni-shinjuku-cultural-properties-csv   # after the gate is raised
pnpm --dir tools/gis gis context-landmarks shinjuku                          # window from landmarks.window (700 m origin disc)
pnpm --dir tools/gis gis context-landmarks shinjuku --radius 500             # --radius overrides the configured disc
```

- **Input:** the one CSV the source record names (233 rows, UTF-16LE with a BOM, comma separated), read through `landmarks` in `sources/context/<station>.json`: `source_id`, the same `frame` and `z` as `overlay`, `window`, `fields` (`lat`, `lon`, `name`, `class` → the header names `緯度`, `経度`, `名称`, `文化財分類`), `credit` (`ja`, `en`) and `notes`. The section is validated strictly: an unknown key, a wrong type or a missing field fails with the field named, and a station without a `landmarks` section fails with a clear error. The director ruling itself is pinned in code (`LANDMARK_POLICIES` in `src/context-landmarks.ts`): the source id, the four column names and the exact credit must equal the pinned policy for that station, so a config edit cannot rename a column, swap the source or reword the credit, and a station with no pinned policy is refused. Header names are canonicalised once (BOM stripped, NFC, trimmed, so a full-width space goes too) before anything is compared; a name may not repeat after that, so a whitespace-shadowed second `名称` is refused rather than resolved to the first column, and each pinned column must match its canonical name exactly once. Every data row must have as many cells as the header (the error names the 1-based data row and its line, never a cell value).
- **Gate (fail closed):** the source's `publish_gate` must be `CONDITIONAL` or `GO`; the error names the gate. The stored file is re-hashed against its acquisition record before it is parsed, so a stale or altered copy never reaches the parser.
- **Coordinates and axis order:** `緯度` and `経度` must be plain signed decimals: the trimmed cell has to match `/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/` and convert to a finite number, so forms `Number()` would also read — `0x23`, `0b100011`, `0o43`, `1e1`, `Infinity`, an internal space — are not taken as coordinates. A blank, non-decimal or invalid (including `0,0`) pair is skipped and counted in `rows_invalid_coordinates`, never guessed. The file declares no CRS, so the axis check of `csv-profile` (Japan ranges 122-154 / 24-46, swapped and mixed verdicts) runs over the valid pairs and the command fails unless it reads `NOT_SWAPPED`. On top of that 90% verdict, every located pair must lie inside the Japan box as labelled, so a file with even one swapped or out-of-range pair is refused and the error names how many (the profile report's 90% threshold is unchanged).
- **CRS:** the file declares none. The values are projected as JGD2011 geographic (EPSG:6668) and every output records `crs: { declared: null, status: "UNKNOWN", assumed_for_projection: "JGD2011 geographic (EPSG:6668); JGD2011 and WGS84 differ by well under 1 m here", asserted: false }`. Unknown stays unknown.
- **Selection and projection:** the same `origin-only` projector as the Shinjuku overlay (horizontal ENU at the `station.json` origin, height 0) and the same constant z, re-read from `station.json` and re-checked on every run. A row is selected when its projected point lies inside the closed origin disc (`distance <= radius`); `--radius` overrides `window.radius_m`. x and y are rounded to 1 mm.
- **Fields shipped (director ruling 2026-10-23, nothing else):** per point `name` (`名称`, trimmed; blank → `null`, counted), `class` (`文化財分類`; blank → `null`, counted), plus `gteki_role`, `navigation_use`, `visual_only`, `kind: "landmark"`, `source_id`, `source_sha256`, `row_hash` (sha256 of the whole source row keyed by the header, in header order) and `credit` (`{ja, en}`). `説明`, `概要`, `URL`, `画像`, address, phone, owner and every other column are never copied anywhere.
- **Leak guards:** the store GeoJSON and the provenance are checked against every value of every column except `名称` and `文化財分類`; the public receipt is checked against every value of every column. All three files are built and every guard runs in memory before any of them is written, and a hit fails the run, so `説明` and the rest cannot ship. The mandated credit is fixed attribution text and contains the publisher's own ward name, which is also a whole-cell value in some columns; so no value is exempted. Instead, a copy of each text is masked first (every exact occurrence of `credit.ja` and `credit.en`, raw and JSON-escaped, becomes `<attribution-credit>`), the masked copy is scanned against the full value set, and the unmasked text is what gets written. The masked occurrence counts are recorded in `leak_guard.credit_occurrences_masked`; the same value anywhere outside the credit still fails the run. The GeoJSON is scanned from the feature objects with the `name` and `class` property POSITIONS replaced by `<shipped-field>` (a shipped name may contain another column's cell, such as a temple name holding its owner's name); masking is positional, not by value, so an equal value in any other position is untouched and still fails, the raw substrings are never masked, and the receipt is never masked at all. The count is `leak_guard.shipped_field_values_masked`. Before writing, every feature's property keys must equal `LANDMARK_PROPERTY_KEYS` exactly.
- **Outputs:** private store `out/landmarks-<station>-r<R>-<frame>-<digest>.geojson` (station-frame `[x east, y north, z]` metres, `Point` features) and `.provenance.json` (frame, z, CRS, credit, acquisition facts and a feature table of row index, row hash and station coordinates). The digest hashes the policy version `context-landmarks-v1`, the tool fingerprint, the source sha256, the station origin sha256, the radius and z. Public receipt `docs/gis/context/landmarks-<...>.json`: counts only (`rows_in_source`, `rows_invalid_coordinates`, `outside_window`, `selected`, `name_null`, `class_null`), a `classes` histogram keyed by the SHA-256 of each class value (no literal), the sha256 of the sorted row-hash list, bbox, the CRS block, frame, z basis, source facts, credit, `text_fields` (what stays out and why), output hashes and `verification: "UNVERIFIED"`. No name or class literal enters the receipt or anything under `docs/gis`.
- **Credit (wherever landmarks render):** 「出典：新宿区『文化財一覧（自治体標準データセット）』（CC BY 4.0、東京都オープンデータカタログサイト経由）。GTEki が加工して作成」 / `Source: Shinjuku City, "文化財一覧（自治体標準データセット）" (CC BY 4.0, via the Tokyo Open Data Catalog). Modified by GTEki.` The credit names 新宿区 only (director ruling).
- **Cost:** one 233-row CSV is decoded and parsed in memory; the run is a fraction of a second and a few tens of MB. Run it under the shared test lock.

## S03 drawing-transform evidence

```sh
pnpm --dir tools/gis gis s03-transform-check
```

This offline command re-hashes the stored `tokyo-s03-zip` buffer against its acquisition record and parses those exact bytes with the source's Shift_JIS ZIP-name convention. It applies the navigation affine, then the drawing affine, then the station's horizontal GRS80 ENU projection. It has no dependency on the station research scripts. The committed Shinjuku graph and station frame/floor metadata are read-only inputs to this evidence command.

Check A tests each node against its own level's polygon union, including hole and outer boundaries, and reports containment and outside-edge distances. Its fixed acceptance threshold is 95% inside overall and on every assessed level, and its `status` is three-valued: `PASS` needs the threshold on every assessed level and overall with no node left on a level without usable polygons; `INCOMPLETE` means the assessed part would pass but such nodes exist (`nodes_unassessed`, `levels_with_nodes_unassessed`) — it is never reported as PASS; `FAIL` means the assessed part already fails. A polygon feature is excluded whole from Check A on either of two director rulings, and recorded: when a ring does not repeat its first position — the complete positions are compared, including an optional third value, before z is dropped for horizontal maths — as `SOURCE_DEFECT_UNCLOSED_RING` with its horizontal ENU endpoint gap; or when one of its hole rings lies wholly outside its shell, that is at least one hole vertex is outside while no hole edge crosses or runs along the shell, as `SOURCE_DEFECT_HOLE_OUTSIDE_SHELL` with the horizontal ENU offset of the worst offending hole vertex from its shell. Rings are never closed, clipped, repaired, dropped or otherwise modified and no vertex is moved. Topology is decided on every ring of every feature before either ruling, so a feature carrying both kinds of defect fails closed rather than being excluded, and every other malformation fails closed too. A hole edge that crosses its shell, runs collinearly along it, or leaves it and re-enters through two shared positions fails the run closed (`cuts through`, `runs along` and `leaves` respectively) — a concave shell can have every hole vertex inside while an edge between two of them leaves it, and an edge that exits and returns through two shell positions shows only single-point contacts to an edge test. The hole/shell test therefore splits each hole edge at every shared position and checks the middle of each piece against the shell; a hole with no position inside or on the shell is the exclusion ruling, not an excursion. A single shared position that stays inside is a valid boundary touch, counted per hole ring in `source_defects.topology.hole_shell_touches`. The hole/shell test uses the same 2,000-vertex cap: a hole or shell above it skips the test and is counted in `source_defects.topology.rings_skipped_large`, never reported as checked. The ring check is an O(n²) simplicity test on rings of up to 2000 vertices: a proper crossing, a collinear overlap, or any contact between two non-adjacent edges makes the ring non-simple, adjacent edges may only meet at their shared position, and repeated consecutive positions are collapsed as zero-length edges first. Larger rings are counted in `source_defects.topology.rings_skipped_large` and never reported as clean, a ring left without three distinct positions fails closed as degenerate, and the counters describe the rings and hole rings of used features only. A level left without usable polygons keeps null inside metrics and a reason. The receipt states Check A coverage per level (`features_total`, `features_used`, `features_excluded_unclosed_ring`, `features_excluded_hole_outside_shell`) and overall (`features_excluded`, `features_excluded_by_kind`) plus the summary sentence naming both counts. Reversing the affine steps is a negative control that must fail; invalid geographic outputs count as outside/unprojectable with unknown distances. Check B reports reciprocal nearest compatible-floor pairs at 1, 2, 3 and 5 metres, their residuals and the unapplied mean offset; the per-pair list, which names E27 node ids, stays in the private provenance. Comparison ordinals come from the `station.json` floors, and their canonical hash (`floor_mapping_sha256`, floor id → ordinal, sorted by id) is part of the receipt identity; they are not measured elevations. The receipt also carries `internal_outside_diagnostic` (`diagnostic_only: true`, `main_check_a_modified: false`): outside nodes are classified from link structure — `l[].d` is direction (1 forward, 2 reverse, 3 both), a link is a floor transition only when its endpoints sit on different levels or its `dz` is non-zero, and a same-level `dz` of 0 stays a corridor link; the source has no stair, lift or escalator field, so device type is UNKNOWN — then summarised by position spread, nearest-edge direction and the count of distinct nearest polygons, with an optional diagnostic-only offset marked `adopted: false`. Absolute ENU means for outside nodes are written only to the private provenance, never the public receipt, and a level's public statistics are suppressed with `suppressed: "fewer than 3 nodes"` below three outside nodes. Bearings are angles, not positions: `mean_bearing_deg_ccw_from_east` is the raw `atan2(north, east)` result in degrees counter-clockwise from east, with the compass bearing (clockwise from north) recorded beside it, and `circular_spread_deg` is `sqrt(-2 ln R)`. The diagnostic is recomputed independently and cannot change Check A, its status or any other receipt field.

The receipt is `docs/gis/s03/transform-check-<digest>.json`. Its digest covers policy `s03-transform-check-v4`, `toolFingerprint()`, ZIP hash, station-origin hash, `floor_mapping_sha256` and E27 graph hash. Coefficients appear only as hashes, levels as numeric IDs, and S03 nodes as zero-based array indexes; source-defect records carry numeric ids and the ENU gap or offset only, while the untouched source positions stay in the private provenance as the complete original tuples, an optional third value included, so endpoints that differ only in z stay distinguishable. Before any output is written, `assertNoSourceValues` checks the entire public receipt against every string in every source JSON member, including localized and nested properties. Transformed positions and their provenance stay under the private store's `out/` directory. This is **evidence**, **UNVERIFIED**, **NOT_FOR_ROUTING**; the datum/epoch assumption is explicit, physical heights remain null and the source gate stays **HOLD**. Results and publication questions are in [the transform-check note](../../docs/gis/research/2026-10-24-s03-transform-check.md).

### OSM coverage evidence (`osm-coverage`)

Read-only coverage and quality evidence for the two OpenStreetMap Overpass extracts (`osm-overpass-shinjuku`, `osm-overpass-ikebukuro`, both `publish_gate: HOLD`, `license_name: unknown`, `gteki_role: evidence`). The command publishes counts only; the extract stays in the private store and nothing OSM-derived is committed, routed or shipped. The reading is in `docs/gis/research/2026-10-24-osm-coverage-odbl.md`.

```sh
pnpm --dir tools/gis gis acquire osm-overpass-shinjuku                 # 900 m disc around the station.json origin
pnpm --dir tools/gis gis acquire osm-overpass-ikebukuro
pnpm --dir tools/gis gis osm-coverage shinjuku                         # or: ikebukuro
```

- **Input:** the stored extract named by `OSM_SOURCE_IDS` (`src/osm-coverage.ts`), re-hashed against its acquisition record before parsing. A missing or altered copy fails the run; the station must have a `station.json` origin, and **both** extracts must be acquired, because the committed-text audit is run against their union. The command takes no flags; the query, the 900 m radius and both origins are recorded in the receipt. The run digest covers the tool fingerprint, each comparison list's ref, path and byte sha256, and the published comparison array, so a code, list or result change cannot reuse an earlier receipt name.
- **Person data:** the parser copies only `type`, `id`, `tags`, `timestamp`, `version`, `lat`, `lon`, `geometry` and `members`. OSM's `user`, `uid` and `changeset` are stripped at parse and never enter any parsed output; the raw Overpass response in the private store is the source as acquired and still holds them.
- **Facts:** kinds are `kind:shop`, `kind:amenity`, `kind:indoor`, `kind:has_level_tag` (any of `level`, `level:ref`, `repeat_on`), `kind:station_building`, `kind:entrance`; categories use our own `cat:*` vocabulary; level, last-edit-year and source-class histograms are emitted as number-valued pairs. Both prefixes exist because words such as `shop` and `retail` are themselves tag values of the extract, and a bare value must not appear as a JSON token. `level_key_objects` counts objects with the `level` key, and `level_objects` / `level_unparsed` split them by whether the value parsed (lists `1;2` and ranges `0-2`, `-4--2`, `B3-B1` both parse; a range with a fractional end keeps both ends and every integer between them, inventing no intermediate step).
- **Shares:** `name`, `brand`, `opening_hours`, `has_indoor` over all objects; `shop_amenity_with_level_key` and `shop_amenity_with_level_parsed` over `shop`/`amenity` objects.
- **Overlap:** `footprint_overlap_2d` is a plan-view question only — a node counts inside a station-building ring, an area when at least 90 % of its own vertices do (`CONTAINMENT_MIN_RATIO`) — so a street-level object under an underground outline is counted too: 2D overlap cannot tell the floors apart. `unassembled_polygons` counts relations with a member chain that did not close; the whole relation is left out, never returned without a hole and never guessed. `floor_aware_overlap` is the narrower question and only compares where both the object and the building carry a parseable level; with `comparable: 0` its status is `UNKNOWN`, never "zero agree".
- **Quality:** last-edit histogram and the pre-2021 share; every `source*` value classified into `srcclass:permitted_tracing` (survey or GSI; a vendor only when the value also names the imagery, e.g. Bing aerial — generic aerial wording names no permitted provider and is unresolved), `srcclass:known_restricted` (Google, Zenrin, Yahoo, MapFan, Apple Maps, shop directories) or `srcclass:unresolved` (a bare URL, a vendor mention without the imagery wording, generic aerial wording, anything else). `source_class_objects` overlaps — one object counts in every class its values name — and `source_class_exclusive` gives the objects naming at least one restricted source and those whose class set is exactly `{permitted_tracing}`; `fixme` and `note` counts.
- **Comparison:** our lists (`LIST_SPECS`) are read without checkout — the worktree file for `main`, `git show origin/<ref>:<path>` otherwise — and matched on a normalised name (NFKC, lower case, whitespace and punctuation removed; a trailing 店 is a branch suffix only after a space or in a positive branch ending such as 〜駅前店 / 〜池袋店 / 〜西口店, and never in a compound noun such as 百貨店, 書店, 商店 or 理髪店). `matched = strict_matched + name_match_only + name_match_distant + name_match_unlocatable`: strict needs our coordinates and an OSM point of that name within 150 m, name-only means we hold no coordinates, distant means we hold coordinates and every OSM object of that name is further away, unlocatable means we hold coordinates but no matching OSM object has a usable position. Candidates are ranked nearest first, then by OSM type and id, so the pair list is stable. `floor_agreement` counts only unambiguous entries — exactly one OSM object carries the name — and reports `ambiguous_excluded` rather than voting. A list that cannot be read is `unavailable`, not a zero.
- **Lead list (Shinjuku only):** polygons whose name identifies the 小田急エース 北館/南館 or 京王モール アネックス (closed rings only; an open indoor corridor is not a polygon), and the `shop`/`amenity` objects lying at least 90 % inside them, excluding the polygons themselves. When a group is absent from the extract it is reported in `missing_groups` and no area is guessed. These rows carry OSM names, so they go to the private store only.
- **Leak guards (fail closed, two of them):** the receipt is checked with `assertNoSourceValues` — no OSM tag value may appear even as a JSON string — and `auditSourceValues` then scans the research note, this README, `src/osm-coverage.ts`, the test file, `sources.yaml` and both stations' committed receipts as text against the **union** of both extracts' tag values (11,196 values). Values of 2–3 characters are audited too; only a single character and a pure number or punctuation are skipped. A hit is exempt only as one of our namespaced identifiers (`cat:`, `kind:`, `key:`, `srcclass:`), an `AUDIT_ALLOWLIST` word (tagging-scheme vocabulary, ordinary English, or names of our own such as the fixtures, the two mall names and the station ids), or text already present in `sources.yaml` on `origin/main` — that exemption is scoped to the manifest file and never covers another file. A hit from either guard means nothing is written; the receipt records the audit counts in `leak_guard`.
- **Outputs:** public receipt `docs/gis/osm/coverage-<station>-<digest>.json` (`gteki_role: evidence`, `UNVERIFIED`, `NOT_FOR_ROUTING`, source sha256, query sha256, radius, origin, extract counts, coverage, quality, comparisons, `identity` with the tool fingerprint, the comparison-inputs hash and the comparison-array hash). Private store `out/osm/coverage-<digest>.objects.json` (parsed objects, no contributor fields), `.matches.json` (pairs with OSM ids, unmatched lists) and, for Shinjuku, `shinjuku-leads-odakyu-keio-<digest>.json` / `.csv`.
- **Cost:** a JSON parse of the station's extract (6.6 MB / 1.7 MB) and of the other extract for the audit union, plus an in-memory pass; well under a second and a few hundred MB peak. Run it under the shared test lock.
