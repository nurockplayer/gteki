# Replay an entrance-to-platform trip

Run from the workspace root after `pnpm install --frozen-lockfile`. The station argument
can be `shinjuku`, `ikebukuro`, `shibuya` or `tokyo`. Supply both optional POI IDs to
isolate one pair. IDs are database keys, not necessarily sign numbers.

```sh
pnpm replay:trip shinjuku
pnpm replay:trip shinjuku poi:exit:6 poi:platform:oedo
```

The last line gives the private output directory (under `GTEKI_GIS_STORE` or
`~/.gteki/gis-store`). Open `index.html` offline to choose an entrance, platform, direction
and profile. Jump to a transfer or scrub the trace. `trips.json` holds the input hashes,
source notices and the full routing result with evidence, unknowns and restrictions.
Keep both files private and respect the input licences. Invalid input fails the command.
A completed report can contain failures. Check each status, including the attempt count.

* Only exits and platforms with graph connectors enter the matrix. With no pairs there
  are zero attempts. No nearest-node link is invented. Both directions are routed afresh.
* The standard ticketed, step-free, stairs and escalator profiles share the regular router.
  The latter two exclude the other two device types. Walkways, ramps and gates are still
  possible. Two controls use only unpaid areas or require known hours. The latter checks
  evidence, not whether a passage is open now. No departure time is assumed.
* `no_path` is specific to the current graph and profile. `search_limit` is inconclusive.
  `no-scene` means routing succeeded without a supported walking scene. Only the Shinjuku
  E27 analytic scene currently drives a player. These results never grant permission.

## Interpreting a walk

The same E27 `Player` and `WalkWorld` as the station guide run continuously at 30 Hz from the
selected entrance connector to the chosen platform connector, or vice versa. Each trace
row records frame, east, north, scene height in metres and a zero-based step cursor.
Sampling is every six frames, immediately before each lift transfer, and at step changes
or termination. Selecting a lift shows the last frame before its position changes. The cursor may equal the
step count after the last step. Checkpoint errors describe where the controller accepted
a waypoint. On stairs the guide can switch targets early. Each `reachedFrame` records
the body's actual visit within the same tolerance, checked at full frame rate, including
the position before a lift transfer. Accepting a second point without reaching the first
reports `missed-checkpoint`. Consecutive lift edges can
represent stops in the same shaft. Each `liftEvents` record is an instantaneous transfer.
Only an elevator node between two lift edges, at least one crossing floors, is an
`in-car` checkpoint. It validates the controller transfer only. The shaft does not
have a static floor. Boarding, alighting and other waypoints still need ground.
`escalatorFrames` counts frames carried by the controller. Replay time excludes real lift
waits and is independent of the router's travel estimate.

A run must start and finish on ground, receive arrival, and end within 0.60 m horizontally
and 0.35 m vertically. Other outcomes include `no-ground`, `off-target`, a non-lift
displacement over 1 m in one frame (`jump`), or `stuck` after the 3D guide length at
0.5 m/s plus 60 seconds. Inspect `walk.stop` for the current target and stopped position.
The player is never restarted at a failed segment.

This checks the controller on symbolic heights and analytic walls and floors.
The standalone run omits additional prop collisions from the Three.js scene builder. It cannot certify a real shaft, operating
equipment, street elevation or step-free access. For independent floor contact at measured
coordinates use [station-landings](../../tools/gis/README.md#street-landings-and-model-coverage).
