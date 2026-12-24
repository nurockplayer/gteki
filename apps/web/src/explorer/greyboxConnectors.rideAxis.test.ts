// A station's surveyed riding line (Shinjuku unpaid NWD lift: scene root userData.liftRideAxes) moves only the generated
// rides of exactly the hinted shaft. The shaft, its doors, walls, stop squares and the visible car stay on the car-node
// centroid, and every other shaft builds as before. Any disagreement keeps the ride on the centroid.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Edge, StationBundle } from "@gteki/schema";
import { buildConnectors, type LiftRideAxisHint } from "./greyboxConnectors.ts";
import { resolveWalls } from "./walker.ts";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";

// Three stops, 0 / 4 / 8 m. Car nodes at (0, 0), (0.5, 0.75) and (-0.5, 0.75): centroid (0, 0.5), all exact in binary.
// The hint rides 0.125 m east of it. A second, unrelated one-stop lift stands 10 m east.
const CENTRE = { x: 0, y: 0.5 }, RIDE = { x: 0.125, y: 0.5 };
const HINT: LiftRideAxisHint = { edgeIds: ["lift-1", "lift-2"], nodeIds: ["start", "top", "upper"], centre: CENTRE, ride: RIDE };

function station(options: { reverse?: boolean; lift2?: Partial<Edge> } = {}): StationBundle {
  const lift = (id: string, from: string, to: string, extra: Partial<Edge> = {}) =>
    syntheticEdge(id, from, to, { mode: "elevator", verification: "verified", attributes: { sceneGap: true }, ...extra });
  const first = lift("lift-1", "start", "upper");
  if (options.reverse) [first.from, first.to] = [first.to, first.from];
  const bundle = createSyntheticBundle([first, lift("lift-2", "upper", "top", options.lift2), lift("lift-3", "b", "upper-2")]);
  const upper = bundle.floors.find((f) => f.id === "upper")!;
  bundle.floors.push({ ...upper, id: "top", elevationM: 8, renderElevationM: 8 });
  bundle.nodes.push({ ...bundle.nodes.find((n) => n.id === "upper")!, id: "top", floorId: "top", position: { x: -0.5, y: 0.75, z: 8 } });
  const at: Record<string, { x: number; y: number; z: number }> = {
    start: { x: 0, y: 0, z: 0 }, upper: { x: 0.5, y: 0.75, z: 4 }, b: { x: 10, y: 0, z: 0 }, "upper-2": { x: 10, y: 0, z: 4 },
  };
  for (const node of bundle.nodes) if (at[node.id]) node.position = at[node.id]!;
  return bundle;
}
const build = (bundle: StationBundle, hints?: LiftRideAxisHint[], traversable: (edge: Edge) => boolean = () => true) =>
  buildConnectors(bundle, traversable, { hasFloor: () => true, nearMesh: () => true, ...(hints ? { liftRideAxes: hints } : {}) }, "high");
type Built = ReturnType<typeof build>;
// Renderer frame (x, height, -north); `+ 0` folds -0 into 0.
const xyz = (p: { x: number; y: number; z: number }) => [p.x + 0, p.y + 0, p.z + 0];
const plain = (result: Built) => ({ walls: result.wallSegments, paths: [...result.pathByEdge].map(([id, path]) => [id, path.map(xyz)]) });
const positions = (meshes: readonly THREE.Object3D[]) => meshes.flatMap((root) => {
  const out: number[][] = [];
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) out.push(Array.from(m.geometry.getAttribute("position").array)); });
  return out;
});
const close = (actual: number[][], expected: number[][]) => {
  expect(actual.length).toBe(expected.length);
  actual.forEach((p, i) => p.forEach((v, k) => expect(Math.abs(v - expected[i]![k]!), `point ${i} axis ${k}`).toBeLessThanOrEqual(1e-12)));
};

describe("surveyed lift riding line", () => {
  it("rides on the hinted line between the car nodes, in both directions", () => {
    const result = build(station(), [HINT]);
    close(result.pathByEdge.get("lift-1")!.map(xyz), [[0, 0, 0], [RIDE.x, 0, -RIDE.y], [RIDE.x, 4, -RIDE.y], [0.5, 4, -0.75]]);
    close(result.pathByEdge.get("lift-2")!.map(xyz), [[0.5, 4, -0.75], [RIDE.x, 4, -RIDE.y], [RIDE.x, 8, -RIDE.y], [-0.5, 8, -0.75]]);
    const reversed = build(station({ reverse: true }), [HINT]);
    close(reversed.pathByEdge.get("lift-1")!.map(xyz), [[0.5, 4, -0.75], [RIDE.x, 4, -RIDE.y], [RIDE.x, 0, -RIDE.y], [0, 0, 0]]);
    // Control: without the hint the ride stands on the centroid.
    close(build(station()).pathByEdge.get("lift-1")!.map(xyz), [[0, 0, 0], [CENTRE.x, 0, -CENTRE.y], [CENTRE.x, 4, -CENTRE.y], [0.5, 4, -0.75]]);
  });

  it("keeps the shaft, its walls, stop squares, doors and the visible car on the centroid", () => {
    const moved = build(station(), [HINT]), source = build(station());
    expect(moved.wallSegments).toEqual(source.wallSegments);
    expect(positions(moved.walkable)).toEqual(positions(source.walkable));
    expect(positions(moved.colliders)).toEqual(positions(source.colliders));
    expect(positions([moved.root])).toEqual(positions([source.root]));
    expect(Array.from(moved.liftDecks!.mesh.instanceMatrix.array)).toEqual(Array.from(source.liftDecks!.mesh.instanceMatrix.array));
    expect(JSON.stringify(moved.stats)).toBe(JSON.stringify(source.stats));
    // The true car centre of every ride, for walkLift's occupancy and framing.
    for (const result of [moved, source]) {
      for (const id of ["lift-1", "lift-2"]) expect(result.liftCabins.get(id)).toEqual({ x: CENTRE.x, z: -CENTRE.y });
      expect(result.liftCabins.get("lift-3")!.x).toBe(10);
    }
  });

  it("stands a 0.30 m body on the riding line at every stop without a wall push", () => {
    const { wallSegments } = build(station(), [HINT]);
    for (const y of [0, 4, 8]) {
      const pushed = resolveWalls(RIDE.x, -RIDE.y, 0.3, y, 1.7, wallSegments);
      expect(Math.hypot(pushed.x - RIDE.x, pushed.z + RIDE.y), `stop ${y}`).toBeLessThanOrEqual(1e-9);
    }
  });

  it("leaves every other lift as it was", () => {
    expect(plain(build(station(), [HINT])).paths.find(([id]) => id === "lift-3")).toEqual(plain(build(station())).paths.find(([id]) => id === "lift-3"));
  });

  const ignored: [string, StationBundle, LiftRideAxisHint[], ((edge: Edge) => boolean)?][] = [
    ["a hint missing one of the shaft's edges", station(), [{ ...HINT, edgeIds: ["lift-1"] }]],
    ["a hint with another car node", station(), [{ ...HINT, nodeIds: [...HINT.nodeIds, "b"] }]],
    ["a centroid 1 cm off", station(), [{ ...HINT, centre: { x: 0.01, y: 0.5 } }]],
    ["a riding line more than 0.25 m from the centre", station(), [{ ...HINT, ride: { x: 0.375, y: 0.5 } }]],
    ["an unverified ride", station({ lift2: { verification: "synthetic" } }), [HINT]],
    ["a ride the router refuses", station(), [HINT], (edge) => edge.id !== "lift-2"],
    ["a hint for another shaft", station(), [{ edgeIds: ["lift-3"], nodeIds: ["b", "upper-2"], centre: CENTRE, ride: RIDE }]],
  ];
  it.each(ignored)("ignores %s", (_name, bundle, hints, traversable) => {
    expect(plain(build(bundle, hints, traversable))).toEqual(plain(build(bundle, undefined, traversable)));
  });
});
