# Gate pilot: Ikebukuro, JR Central 2 Gate → Exit 35

**Status: gate 1 passed. The Owner approved the cases and the scope on 2026-12-27 JST.** Rules: [gates.md](gates.md). Facts read on main b7b3c4ef6. No row has been judged yet.

**What the visitor gets:** someone who opens Ikebukuro for the first time gets from JR Central 2 Gate to the street at Exit 35 in one tap, always knows where to go next, and can walk back.

The routed path is 199.1 m (`stations/ikebukuro/scene/routing.test.ts`): B1 passage, then the stairs up.

## Acceptance cases

In the order a visitor meets them. Each is judged on desktop 1280x800 and phone 390x844, on the default address with no `next` key, in Japanese and English where text is involved.

| # | The visitor… | Passes when | Judged by | Known today |
|---|---|---|---|---|
| E1 | opens the station | Stands at Central 2 Gate as the cat. The gate sign is readable. One main action | person | Sign is in view on the first screen (#2570) |
| E2 | starts the walk | One tap on "Guide to Exit 35" starts it. No covering panel stays open | script | A test uses this button, with `next=1` in the address |
| E3 | searches instead | "35", "Exit 35", "35番出口" and every label shown on the route find the right place | script | Some visible labels elsewhere find nothing, such as "Exit 13 (stair foot)" (#2570) |
| E4 | walks guided | Arrives at the top of the stairs without stopping, turning round or restarting | script | Covered from platform 6 and from the first screen |
| E5 | reaches a turn | The next sign and the cue agree, and both are visible before the turn. No label or button covers the sign | person, on frames of every turn | Overlaps reported elsewhere in the station (#1976, #2481) |
| E6 | watches the cat | The cat is in view in at least 95% of samples. No paw sinks or slides visibly | script + person | Not measured on this route |
| E7 | climbs the stairs | No hole, floating slab, or rail through a step. The camera stays outside the walls | script + person | Exit 35 looks right in the read-only check of 2026-12-27 (#2570) |
| E8 | comes out on the street | The stair opening has a visible edge. Exit 35 is recognisable from the street | person | **Open:** the opening reads as a hole in the asphalt (#2488) |
| E9 | walks by hand | Can walk the route both ways without getting stuck or leaving the floor. After leaving the line, the way back is shown | script | "Walk freely" keeps the old route and says "Off route" after 3 m (#2363) |
| E10 | goes back | One tap returns to Central 2 Gate along the same path | script | Return covered to platform 6; return to the gate not confirmed |
| E11 | plays without stutter | Recorded, not blocking: longest freeze, against the 0.5 s target. Blocking: no slower than the baseline | script, real GPU | Not measured: `perf-replay` has no Ikebukuro walk. In Shinjuku a walk by hand froze 0.5–1.2 s (#2162) |
| E12 | uses a real phone | E1–E11 hold on one physical iPhone, played from start to end | Owner | No recorded result; the station README lists only emulated phones |

## Sample for gate 3

The last 20–30 m: the end of the passage, the Exit 35 stairs and the first view of the street. It holds the hardest parts together: stairs, camera, cat, sign, and the change from indoors to daylight.

## Not in this slice

Department stores, trains, other exits, the Sunshine walk beyond Exit 35, new props or crowd types, step-free routing, real opening hours. The route stays labelled as desk-checked and not verified on site.

## Paused during the pilot

- **Stopped:** new stations (Tokyo's 23 wards, Shin-koenji and others), department store expansion, and the Shinjuku street dressing in #2449. Work in progress is kept, neither deleted nor merged.
- **Goes on:** the pilot, #2570 and #2423.

The pause ends with the pilot. The Owner then decides what resumes.

## Work, in order

1. **Test cameras first.** `ike-x35` looks away from the stairwell and still passes; `ike-c_g2` misses its sign. Fix both, and show that each test fails when the subject leaves the frame (#2570).
2. **Baseline.** Record the route once per device at one commit. Add an Ikebukuro walk to `perf-replay`. Fill in E1–E11 as PASS, FAIL or not judged.
3. **Fix** only the failing rows, beginning with E8 (#2488), E9 (#2363) and E3 (#2570).
4. **Gate 3** with the Owner, then the rest of the route, then gate 5.

## When the pilot ends

At gate 5, or after two failed fix rounds on the same row, whichever comes first. The report says what each gate caught, what slipped past it, how many fix rounds each row took, and whether the speed limits were realistic. The Owner judges the gate 3 sample, E8 and E12 in person, then keeps, changes or drops the gates.
