// A station's surveyed approach for a same-level car-to-hall lift stub (Shinjuku B2 paid: scene root
// userData.liftDoorApproaches) places that stop's runtime shaft door on the approach and becomes the stub's own centre
// line. It applies only to the traversable, verified stub with its source's straight line between exactly the hinted
// nodes and positions; every other lift, stop and stub builds as before.
import { describe, expect, it } from "vitest";
import type { Edge, StationBundle } from "@gteki/schema";
import { buildConnectors, type LiftDoorApproachHint } from "./greyboxConnectors.ts";
import { resolveWalls } from "./walker.ts";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";

type XY = { x: number; y: number };
// Car at the shaft centre (0, 0); hall node 1.6 m north, outside the 2.2 m shaft. The approach turns through a door
// 0.6 m east of the straight stub: car → T (0.6, 1.0) inside the shaft → M (0.6, 1.5) outside → hall.
const APPROACH: XY[] = [{ x: 0, y: 0 }, { x: 0.6, y: 1 }, { x: 0.6, y: 1.5 }, { x: 0, y: 1.6 }];
const HINT: LiftDoorApproachHint = { edgeId: "landing-stub", from: "start", to: "a", points: APPROACH };

function station(options: { reverse?: boolean; stub?: Partial<Edge> } = {}): StationBundle {
  const stub = syntheticEdge("landing-stub", "start", "a", { mode: "elevator", verification: "verified", ...options.stub });
  if (options.reverse) [stub.from, stub.to] = [stub.to, stub.from];
  const bundle = createSyntheticBundle([
    syntheticEdge("lift", "start", "upper", { mode: "elevator", attributes: { sceneGap: true } }),
    stub,
    syntheticEdge("hall-after-stub", "a", "goal", { mode: "walk" }),
    // A second, unrelated lift and hall that the hint must not touch.
    syntheticEdge("lift-2", "b", "upper-2", { mode: "elevator", attributes: { sceneGap: true } }),
    syntheticEdge("hall-2", "b", "isolated", { mode: "walk" }),
  ]);
  const at: Record<string, { x: number; y: number; z: number }> = {
    start: { x: 0, y: 0, z: 0 }, upper: { x: 0, y: 0, z: 4 }, a: { x: 0, y: 1.6, z: 0 }, goal: { x: 0, y: 5, z: 0 },
    b: { x: 10, y: 0, z: 0 }, "upper-2": { x: 10, y: 0, z: 4 }, isolated: { x: 10, y: 5, z: 0 },
  };
  for (const node of bundle.nodes) if (at[node.id]) node.position = at[node.id]!;
  return bundle;
}
const build = (bundle: StationBundle, hints?: LiftDoorApproachHint[], traversable: (edge: Edge) => boolean = () => true) =>
  buildConnectors(bundle, traversable, { hasFloor: () => true, nearMesh: () => true, ...(hints ? { liftDoorApproaches: hints } : {}) }, "high");
// Largest wall push on a 0.30 m body walking a plan polyline at floor height (bundle axes; the wall frame's z is -y).
const push = (walls: ReturnType<typeof build>["wallSegments"], line: readonly XY[]) => {
  let worst = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.02);
    for (let k = 0; k <= steps; k++) {
      const x = a.x + (b.x - a.x) * k / steps, z = -(a.y + (b.y - a.y) * k / steps), r = resolveWalls(x, z, 0.3, 0, 1.7, walls);
      worst = Math.max(worst, Math.hypot(r.x - x, r.z - z));
    }
  }
  return worst;
};
const plain = (result: ReturnType<typeof build>) => ({ walls: result.wallSegments, paths: [...result.pathByEdge].map(([id, path]) => [id, path.map((p) => [p.x, p.y, p.z])]) });

describe("surveyed lift door approach for a same-level stub", () => {
  it("opens the stop's door on the approach and walls the stub's straight line", () => {
    const result = build(station(), [HINT]);
    expect(push(result.wallSegments, APPROACH)).toBeLessThanOrEqual(0.01);
    expect(push(result.wallSegments, [APPROACH[0]!, APPROACH.at(-1)!])).toBeGreaterThan(0.05);
    // Negative control: without the hint the door follows the straight stub, which then walks clear.
    const source = build(station());
    expect(push(source.wallSegments, [APPROACH[0]!, APPROACH.at(-1)!])).toBeLessThanOrEqual(0.01);
    expect(push(source.wallSegments, APPROACH)).toBeGreaterThan(0.05);
  });

  it("gives the stub the approach as its centre line, from its from node to its to node", () => {
    // Renderer frame (x, height, -north); `+ 0` folds -0 into 0.
    const path = build(station(), [HINT]).pathByEdge.get("landing-stub")!;
    expect(path.map((p) => [p.x + 0, p.y + 0, p.z + 0])).toEqual(APPROACH.map((p) => [p.x, 0, -p.y + 0]));
    expect(build(station()).pathByEdge.has("landing-stub")).toBe(false);
  });

  it("works for the stub in either direction", () => {
    const reversed = build(station({ reverse: true }), [{ ...HINT, from: "a", to: "start", points: [...APPROACH].reverse() }]);
    expect(reversed.wallSegments).toEqual(build(station(), [HINT]).wallSegments);
    expect(reversed.pathByEdge.get("landing-stub")!.map((p) => [p.x + 0, -p.z + 0])).toEqual([...APPROACH].reverse().map((p) => [p.x, p.y]));
  });

  const ignored: [string, StationBundle, LiftDoorApproachHint[], ((edge: Edge) => boolean)?][] = [
    ["an end 1 cm off the stub's node", station(), [{ ...HINT, points: [APPROACH[0]!, APPROACH[1]!, APPROACH[2]!, { x: 0.01, y: 1.6 }] }]],
    ["swapped ends", station(), [{ ...HINT, from: "a", to: "start" }]],
    ["an unverified stub", station({ stub: { verification: "synthetic" } }), [HINT]],
    ["a stub that is not traversable", station(), [HINT], (edge) => edge.id !== "landing-stub"],
    ["a stub already drawn through other points", station({ stub: { geometry: [{ x: 0, y: 0, z: 0 }, { x: 0.3, y: 0.8, z: 0 }, { x: 0, y: 1.6, z: 0 }] } }), [HINT]],
    ["a hint for another edge", station(), [{ ...HINT, edgeId: "hall-after-stub" }]],
    ["a hint without interior points", station(), [{ ...HINT, points: [APPROACH[0]!, APPROACH.at(-1)!] }]],
  ];
  it.each(ignored)("ignores %s", (_name, bundle, hints, traversable) => {
    expect(plain(build(bundle, hints, traversable))).toEqual(plain(build(bundle, undefined, traversable)));
  });

  it("leaves every other lift as it was", () => {
    const far = (result: ReturnType<typeof build>) => ({
      walls: result.wallSegments.filter((w) => Math.min(w.ax, w.bx) > 5),
      paths: [...result.pathByEdge].filter(([id]) => id !== "landing-stub" && id !== "lift"),
    });
    expect(far(build(station(), [HINT]))).toEqual(far(build(station())));
    expect(build(station(), [HINT]).pathByEdge.get("lift")).toEqual(build(station()).pathByEdge.get("lift"));
  });
});
