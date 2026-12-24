import fs from "node:fs";
import { createHash } from "node:crypto";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { loadScene } from "./route-clip-audit.ts";
import { makeGreybox } from "./navmesh-greybox.ts";
import * as connectorModule from "../../../apps/web/src/explorer/greyboxConnectors.ts";
import { edgePoints } from "../../../apps/web/src/explorer/geometry.ts";
import { buildConnectors as referenceBuild } from "./fixtures/connector-reference.ts";

function connectorHash(connectors: ReturnType<typeof referenceBuild>): string {
  const hash = createHash("sha256");
  for (const root of [connectors.root, ...connectors.walkable, ...connectors.colliders]) root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const name of Object.keys(mesh.geometry.attributes).sort()) {
      const attribute = mesh.geometry.getAttribute(name);
      hash.update(name);
      hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
    }
    hash.update(JSON.stringify({ index: mesh.geometry.index && Array.from(mesh.geometry.index.array), groups: mesh.geometry.groups, data: mesh.userData }));
  });
  hash.update(JSON.stringify({ walls: connectors.wallSegments, paths: [...connectors.pathByEdge], stats: connectors.stats, skipped: connectors.skippedEdgeIds }));
  return hash.digest("hex");
}

type Built = ReturnType<typeof referenceBuild>;
type Wall = Built["wallSegments"][number];
type Hint = connectorModule.LiftDoorApproachHint;
type Axis = connectorModule.LiftRideAxisHint;
type XY = { x: number; y: number };
type V3 = { x: number; y: number; z: number };
const physical = (c: Built) => ({ walls: c.wallSegments, paths: [...c.pathByEdge], skipped: c.skippedEdgeIds });

// The one surveyed lift door approach (stations/shinjuku/scene/layout.ts LIFT_DOOR_RECEIPTS, lift-door-approach.test.ts):
// Shinjuku B2 paid stop of the toei-nwd-m2 → m3 → m6 lift (MLIT hokonavi E27). Stub e:7c3c runs from car node n:84ae to
// hall node n:0919. The landing door is car B022 a0f34010's north ring edge, shared with paid floor 0346988f, between
// structure B019 d4523859's two jambs. These waypoints are frozen here from the survey; they are not read from the build.
const STUB = "e:7c3c6af17f3a481183f183b36ba65291";
const RIDE = "e:b24ebc3e1bde40309f70486e9c99c5fd"; // The same car's ride from n:84ae (B2) up to n:b01c (m3).
const CAR = { id: "n:84ae033b5f6146ec9cc334da86d09612", x: -7.62, y: 70.9 };
const HALL = { id: "n:0919a5249d6e4dc8b4899750baafa2b3", x: -8, y: 72.35 };
const DOOR: readonly [XY, XY] = [{ x: -7.62, y: 72.16 }, { x: -6.83, y: 72.4 }];
const STEP_OUT_M = 0.45; // Pinned here independently of layout.ts LIFT_DOOR_STEP_OUT_M.
const B2_RENDER_Y = -16.2; // Both stub nodes' renderZ (graph.json), the toei-nwd-m2 floor.
const SHAFT_HALF = 1.1; // The frozen reference's greybox shaft half-size.
// T: the door centre. M: T stepped out along the door normal, away from the car (the car lies south of its north door).
const T = { x: (DOOR[0].x + DOOR[1].x) / 2, y: (DOOR[0].y + DOOR[1].y) / 2 };
const DOOR_LENGTH = Math.hypot(DOOR[1].x - DOOR[0].x, DOOR[1].y - DOOR[0].y);
const M = { x: T.x - (DOOR[1].y - DOOR[0].y) / DOOR_LENGTH * STEP_OUT_M, y: T.y + (DOOR[1].x - DOOR[0].x) / DOOR_LENGTH * STEP_OUT_M };
const WAYPOINTS: readonly XY[] = [CAR, T, M, HALL];

// The one surveyed riding line (stations/shinjuku/scene/lift-ride-axis.ts, lift-ride-axis.test.ts): the unpaid NWD lift
// 1F–B1–B2 (MLIT hokonavi E27). Its car nodes' centroid, the generated shaft centre, is 0.2334 m from the car's west
// wall, which every stop's B022 ring shares with restricted B019. The passenger rides on that centroid projected to
// body radius 0.30 + margin 0.08 = 0.38 m from the wall. These literals are frozen here; they are not read from the receipt.
const LIFT_EDGES = ["e:02f4e95f96b745f586ce2fa10929f40e", "e:ed7e56a8e6234197be06280fcb24aecc"] as const; // B2→B1, B1→1F
const LIFT_CARS = [
  { id: "n:8f02ce2fdd65421e8c6b5b6e7a36aa5f", x: -4.04, y: 4.12 }, { id: "n:cbaeded02c114348a1bd8d0c0590584c", x: -3.95, y: 3.68 },
  { id: "n:5b824a37524e4fd8abbe9cfa07654556", x: -3.84, y: 3.22 },
] as const;
const CAR_WALL: readonly [XY, XY] = [{ x: -4.38, y: 4.36 }, { x: -3.97, y: 2.91 }];
const RIDE_CLEAR_M = 0.38;
const CENTROID = { x: LIFT_CARS.reduce((s, c) => s + c.x, 0) / 3, y: LIFT_CARS.reduce((s, c) => s + c.y, 0) / 3 };
// Unit normal of the wall pointing east, into the car; the riding point moves along it until it is RIDE_CLEAR_M away.
const WALL_NORMAL = (() => { const dx = CAR_WALL[1].x - CAR_WALL[0].x, dy = CAR_WALL[1].y - CAR_WALL[0].y, k = Math.hypot(dx, dy); return { x: -dy / k, y: dx / k }; })();
const wallSide = (p: XY) => (p.x - CAR_WALL[0].x) * WALL_NORMAL.x + (p.y - CAR_WALL[0].y) * WALL_NORMAL.y;
const RIDE_POINT = { x: CENTROID.x + (RIDE_CLEAR_M - wallSide(CENTROID)) * WALL_NORMAL.x, y: CENTROID.y + (RIDE_CLEAR_M - wallSide(CENTROID)) * WALL_NORMAL.y };
// Closed form from exact decimals: |d|² = 0.41² + 1.45², n = (1.45, 0.41) / |d|, s(P) = 1.0549 / (3|d|) with
// P = (-11.83/3, 11.02/3), and the ride point is P + (0.38 - s(P)) n.
const WALL_LEN = Math.sqrt(0.41 * 0.41 + 1.45 * 1.45);
const RIDE_SHIFT = RIDE_CLEAR_M - 1.0549 / (3 * WALL_LEN);
const RIDE_CLOSED = { x: -11.83 / 3 + RIDE_SHIFT * 1.45 / WALL_LEN, y: 11.02 / 3 + RIDE_SHIFT * 0.41 / WALL_LEN };

/**
 * The frozen reference algorithm, given the surveyed approach as the stub's own drawn line: same stub, same two end
 * nodes, same level, with the door bends between them. Its door choice already follows a same-level stub's points.
 */
function surveyedReference(bundle: StationBundle, traversable: (edge: StationBundle["edges"][number]) => boolean, scope: Parameters<typeof referenceBuild>[2], tier: "high" | "low", hints: readonly Hint[]) {
  const stub = bundle.edges.find((edge) => edge.id === STUB), hint = hints.find((h) => h.edgeId === STUB);
  if (!stub || !hint) return undefined;
  const drawn = { ...stub, geometry: hint.points.map((p) => ({ x: p.x, y: p.y, z: null })) };
  const surveyed = { ...bundle, edges: bundle.edges.map((edge) => edge === stub ? drawn : edge) };
  // Traversability is the source stub's, so the drawn length cannot change it.
  const built = referenceBuild(surveyed, (edge) => traversable(edge === drawn ? stub : edge), scope, tier);
  const path = edgePoints(surveyed, drawn, new Map(bundle.nodes.map((n) => [n.id, n])), new Map(bundle.floors.map((f) => [f.id, f])));
  return { built, path };
}

/** Plan-view (renderer x/z) segment intersection, touching included. */
function crosses(p: V3, q: V3, w: Wall): boolean {
  const side = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => Math.sign((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
  return side(w.ax, w.az, w.bx, w.bz, p.x, p.z) * side(w.ax, w.az, w.bx, w.bz, q.x, q.z) <= 0
    && side(p.x, p.z, q.x, q.z, w.ax, w.az) * side(p.x, p.z, q.x, q.z, w.bx, w.bz) <= 0;
}
/** Connector walls standing at B2 body height across any leg of the path. */
const blockingWalls = (walls: readonly Wall[], path: readonly V3[]) =>
  walls.filter((w) => w.yMin <= B2_RENDER_Y + 1 && w.yMax >= B2_RENDER_Y + 1 && path.slice(1).some((q, i) => crosses(path[i]!, q, w)));

// Public station geometry, through the same live cut and connector builder as the navmesh gate.
for (const station of ["ikebukuro", "shinjuku"]) {
  it(`${station}: preserves connector meshes and walls`, async () => {
    const read = (name: string) => JSON.parse(fs.readFileSync(`stations/${station}/gteki/${name}.json`, "utf8"));
    const parsed = parseStationFiles(read("station"), read("graph"), read("pois"), read("tenants"));
    if (!parsed.ok) throw new Error("Invalid public station bundle");
    const scene = await loadScene(station, parsed.bundle, "low");
    const optimizedBuild = connectorModule.buildConnectors;
    let referenceHash: string | undefined;
    let reference: Built | undefined;
    let hints: readonly Hint[] | undefined;
    let axes: readonly Axis[] | undefined;
    let generic: Built | undefined;
    let surveyed: ReturnType<typeof surveyedReference>;
    const build = vi.spyOn(connectorModule, "buildConnectors").mockImplementation((...args) => {
      const [bundle, traversable, scope, tier] = args;
      hints = scope.liftDoorApproaches ?? [];
      axes = scope.liftRideAxes ?? [];
      // The frozen reference predates surveyed lift door approaches and ignores the scope field.
      reference = referenceBuild(bundle, traversable, scope, tier);
      referenceHash = connectorHash(reference);
      if (hints.length || axes.length) {
        // The generic algorithm on the same inputs without the hints must still be the frozen reference.
        generic = optimizedBuild(bundle, traversable, { ...scope, liftDoorApproaches: undefined, liftRideAxes: undefined }, tier);
        surveyed = surveyedReference(bundle, traversable, scope, tier, hints);
      }
      return optimizedBuild(...args);
    });
    let live: ReturnType<typeof makeGreybox>;
    try { live = makeGreybox(parsed.bundle, scene, false); }
    finally { build.mockRestore(); }
    const connectors = live.connectors;
    const digest = connectorHash(connectors);
    expect(referenceHash).toBeDefined();
    if (station === "ikebukuro") {
      expect(hints).toEqual([]);
      expect(axes).toEqual([]);
      expect(physical(connectors)).toEqual(physical(reference!));
      expect(digest).toBe(referenceHash);
    } else {
      // Exactly one approach reaches the connectors: the surveyed one, car to hall, on the frozen waypoints.
      expect(hints!.map((h) => ({ edgeId: h.edgeId, from: h.from, to: h.to, points: h.points.length }))).toEqual([{ edgeId: STUB, from: CAR.id, to: HALL.id, points: WAYPOINTS.length }]);
      hints![0]!.points.forEach((p, i) => {
        expect(Math.abs(p.x - WAYPOINTS[i]!.x), `waypoint ${i} x`).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(p.y - WAYPOINTS[i]!.y), `waypoint ${i} y`).toBeLessThanOrEqual(1e-9);
      });
      expect(M.x).toBeCloseTo(-7.3558, 4); expect(M.y).toBeCloseTo(72.7106, 4); // Cross-check of the frozen derivation.
      // Exactly one riding line reaches the connectors: the unpaid NWD lift's, on the frozen projection.
      expect(axes!.map((a) => ({ edgeIds: a.edgeIds, nodeIds: a.nodeIds }))).toEqual([{ edgeIds: [...LIFT_EDGES].sort(), nodeIds: LIFT_CARS.map((c) => c.id).sort() }]);
      const axis = axes![0]!;
      expect(Math.abs(axis.centre.x - CENTROID.x)).toBeLessThanOrEqual(1e-12); expect(Math.abs(axis.centre.y - CENTROID.y)).toBeLessThanOrEqual(1e-12);
      expect(Math.abs(axis.ride.x - RIDE_POINT.x)).toBeLessThanOrEqual(1e-9); expect(Math.abs(axis.ride.y - RIDE_POINT.y)).toBeLessThanOrEqual(1e-9);
      // Cross-check of the frozen projection against its closed form: s(P) before, a shift of 0.38 - s(P) after, along the wall normal.
      expect(Math.abs(wallSide(CENTROID) - 1.0549 / (3 * WALL_LEN))).toBeLessThanOrEqual(1e-12);
      expect(Math.abs(RIDE_POINT.x - RIDE_CLOSED.x)).toBeLessThanOrEqual(1e-12); expect(Math.abs(RIDE_POINT.y - RIDE_CLOSED.y)).toBeLessThanOrEqual(1e-12);
      expect(Math.abs(wallSide(RIDE_POINT) - RIDE_CLEAR_M)).toBeLessThanOrEqual(1e-12);
      expect(Math.abs(axis.ride.x - RIDE_CLOSED.x)).toBeLessThanOrEqual(1e-9); expect(Math.abs(axis.ride.y - RIDE_CLOSED.y)).toBeLessThanOrEqual(1e-9);
      // Today's contract, unchanged: without the hints the live builder is the frozen reference.
      expect(physical(generic!)).toEqual(physical(reference!));
      // Expected result: the frozen reference on the surveyed line, plus the stub's own path from car to hall. The live
      // builder writes it in the stub's shaft loop, so it comes right before that shaft's first ride.
      const expected = surveyed!.built, stubPath = surveyed!.path;
      expect(stubPath.length).toBe(WAYPOINTS.length);
      stubPath.forEach((p) => expect(p.y).toBe(B2_RENDER_Y));
      const paths = [...expected.pathByEdge];
      expect(paths.some(([id]) => id === STUB)).toBe(false);
      const ride = expected.pathByEdge.get(RIDE)!;
      expect(ride).toHaveLength(4);
      const centre = ride[1]!; // car → (centre at B2) → (centre at m3) → car
      expect(ride[2]!.x === centre.x && ride[2]!.z === centre.z).toBe(true);
      const firstRide = paths.findIndex(([, path]) => path.some((p) => p.x === centre.x && p.z === centre.z));
      expect(firstRide).toBeGreaterThanOrEqual(0);
      const surveyedPaths = [...paths.slice(0, firstRide), [STUB, stubPath] as const, ...paths.slice(firstRide)];
      // The riding line moves only the vertical run of the lift's two rides (on the centroid in the frozen reference) onto
      // the validated hint point. Every other path, and every vertex of these two but their interior pair, is unchanged.
      const lifts: readonly string[] = LIFT_EDGES, onCentroid = (p: V3) => Math.abs(p.x - CENTROID.x) <= 1e-9 && Math.abs(p.z + CENTROID.y) <= 1e-9;
      const expectedPaths = surveyedPaths.map(([id, path]) => {
        if (!lifts.includes(id)) return [id, path] as const;
        expect(path, id).toHaveLength(4);
        expect(onCentroid(path[1]!) && onCentroid(path[2]!), `${id} rides on the centroid in the frozen reference`).toBe(true);
        return [id, path.map((p, i) => i === 1 || i === 2 ? new THREE.Vector3(axis.ride.x, p.y, -axis.ride.y) : p)] as const;
      });
      expect(expectedPaths.filter(([id]) => lifts.includes(id))).toHaveLength(2);
      // The surveyed line changes nothing in the frozen algorithm but this shaft's north (door) face.
      expect(paths).toEqual([...reference!.pathByEdge]);
      expect(expected.skippedEdgeIds).toEqual(reference!.skippedEdgeIds);
      const tally = new Map<string, number>();
      for (const w of reference!.wallSegments) tally.set(JSON.stringify(w), (tally.get(JSON.stringify(w)) ?? 0) + 1);
      for (const w of expected.wallSegments) tally.set(JSON.stringify(w), (tally.get(JSON.stringify(w)) ?? 0) - 1);
      const changed = [...tally].filter(([, n]) => n !== 0).map(([key]) => JSON.parse(key) as Wall);
      expect(changed.length).toBeGreaterThan(0);
      const northZ = centre.z - SHAFT_HALF; // ENU north is renderer -z.
      for (const w of changed) {
        expect(Math.abs(w.az - northZ)).toBeLessThan(1e-9); expect(Math.abs(w.bz - northZ)).toBeLessThan(1e-9);
        for (const x of [w.ax, w.bx]) expect(Math.abs(x - centre.x)).toBeLessThanOrEqual(SHAFT_HALF + 1e-9);
      }
      // Known bend: the frozen corner door walls the leg through the surveyed door; the live connectors leave the whole
      // approach open at B2.
      expect(blockingWalls(reference!.wallSegments, stubPath.slice(0, 2)).length).toBeGreaterThan(0);
      expect(blockingWalls(connectors.wallSegments, stubPath)).toEqual([]);
      // The B2 boarding leg of the unpaid lift (car node → riding line) crosses no live connector wall.
      expect(blockingWalls(connectors.wallSegments, connectors.pathByEdge.get(LIFT_EDGES[0])!.slice(0, 2))).toEqual([]);
      // Exact, in order: walls (the riding line moves none), paths (the stub's direction and position, the two rides'
      // riding line) and skipped edges.
      expect(physical(connectors)).toEqual({ walls: expected.wallSegments, paths: expectedPaths, skipped: expected.skippedEdgeIds });
    }
    live.stairwellCut.dispose();
    scene.dispose();
  }, 120_000);
}
