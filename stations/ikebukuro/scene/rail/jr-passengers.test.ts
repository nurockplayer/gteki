import { readFileSync } from "node:fs";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import jr from "../../data/rail/jr.json";
import { railBundle } from "../rail.ts";
import buildJr from "./jr.ts";
import { buildCrowd, LOW_QUALITY_MAX_COUNT } from "../crowd.ts";
import { buildJrPassengers, loopLength, planJrPassengers, riderAt, riderGuards, riderPose, riderSteps, RIDER, type JrRider, type RiderIsland } from "./jr-passengers.ts";

afterEach(() => vi.unstubAllGlobals());

const lane = jr as unknown as Parameters<typeof buildJr>[1];
const enu = ({ x, y, z }: { x: number; y: number; z: number }) => [x, z, -y] as [number, number, number];
const stationBundle = () => {
  const read = (file: string) => JSON.parse(readFileSync(new URL(`../../gteki/${file}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  return railBundle(parsed.bundle);
};
const stubCanvas = () => vi.stubGlobal("document", {
  createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {}, createRadialGradient: () => ({ addColorStop() {} }) }) }),
});
/** A host with a renderer: the riders' contact shadow needs one (headless hosts get none). */
const withRenderer = { renderer: {} as THREE.WebGLRenderer };

/** The real 1F island decks, stair and escalator openings, columns, walk links and arrivals, read from the lane and bundle. */
function islandGeometry(bundle: StationBundle) {
  const height = bundle.floors.find(floor => floor.id === "jr-1f")!.renderElevationM!;
  const columnYs = [47, 58, 82, 90];
  const jrEdges = bundle.edges.filter(edge => edge.id.startsWith("rail:jr:"));
  const flights = jrEdges.filter(edge => edge.mode === "stairs" || edge.mode === "escalator").map(edge => {
    const [a, b] = [edge.geometry[0]!, edge.geometry.at(-1)!];
    const [low, high] = a.z! < b.z! ? [a, b] : [b, a];
    return { low, high, half: edge.mode === "escalator" ? 0.95 : 1.3 };
  }).filter(flight => flight.high.z === height && flight.low.z! < height);
  const islands: { id: string; left: number; right: number; south: number; north: number; columnX: number }[] = [];
  for (let i = 0; i < lane.platforms.length; i += 2) {
    const [west, east] = [lane.platforms[i]!, lane.platforms[i + 1]!];
    const center = (west.centerline![0][0] + east.centerline![0][0]) / 2;
    islands.push({
      id: `${west.number}-${east.number}`, left: center - west.width_m!, right: center + east.width_m!,
      south: west.centerline![0][1], north: west.centerline![1][1], columnX: center + 1.4,
    });
  }
  const walks = jrEdges.filter(edge => edge.mode === "walk")
    .flatMap(edge => edge.geometry.slice(1).map((b, k) => [edge.geometry[k]!, b] as const))
    .filter(([a, b]) => a.z === height && b.z === height);
  const arrivals = bundle.nodes.filter(node => node.kind === "platform" && node.floorId === "jr-1f").map(node => node.position);
  return { height, columnYs, flights, islands, walks, arrivals };
}

function riderIslands(bundle: StationBundle, kit?: string): RiderIsland[] {
  const { height, columnYs, flights, islands } = islandGeometry(bundle);
  return islands.map(island => ({
    ...island, floor: height, columnYs, kit: island.id === kit,
    wells: flights.filter(({ low, high }) => low.x > island.left && low.x < island.right
      && Math.max(low.y, high.y) > island.south && Math.min(low.y, high.y) < island.north)
      .map(({ low, high, half }) => ({ x: low.x, width: 2 * half, low: low.y, high: high.y })),
  }));
}

const segment = (x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }) => {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
};

/** Independent limits, each a little inside the planner's own so rounding cannot pass a real fault. */
function faultsAt(geometry: ReturnType<typeof islandGeometry>, rider: JrRider, x: number, y: number, kit = false) {
  const island = geometry.islands.find(s => s.id === rider.island)!;
  const standing = rider.kind === "standing";
  const out: string[] = [];
  const where = `${rider.island} ${rider.kind} at ${x.toFixed(2)}, ${y.toFixed(2)}`;
  if (rider.z !== geometry.height) out.push(`${where}: off the 1F deck height`);
  const edge = Math.min(x - island.left, island.right - x);
  // Over the track, on the 0.25–0.585 m tactile band, or (on the kit island) near its tactile line and platform doors.
  if (edge < (kit ? 2.35 : standing ? 1.2 : 1.85)) out.push(`${where}: ${edge.toFixed(2)} m from the platform edge`);
  if (y < island.south + 3.9 || y > island.north - 3.9) out.push(`${where}: on an end landing`);
  for (const { low, high, half } of geometry.flights) {
    const x0 = low.x - half, x1 = low.x + half;
    const gap = (y0: number, y1: number) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
    if (gap(Math.min(low.y, high.y), Math.max(low.y, high.y)) < 0.75) out.push(`${where}: at a stair or escalator opening`);
    const beyond = high.y + Math.sign(high.y - low.y) * 3;
    if (gap(Math.min(high.y, beyond), Math.max(high.y, beyond)) < 0.45) out.push(`${where}: on a stair or escalator landing`);
  }
  if (geometry.columnYs.some(c => Math.hypot(x - island.columnX, y - c) < 0.7)) out.push(`${where}: in a column`);
  if (geometry.walks.some(([a, b]) => segment(x, y, a, b) < (standing ? 1.15 : 0.95))) out.push(`${where}: on a walk link`);
  if (geometry.arrivals.some(p => Math.hypot(x - p.x, y - p.y) < 2.9)) out.push(`${where}: at a platform arrival`);
  return out;
}

const walkers = (riders: readonly JrRider[]) => riders.filter((r): r is Extract<JrRider, { kind: "walking" }> => r.kind === "walking");
const standers = (riders: readonly JrRider[]) => riders.filter((r): r is Extract<JrRider, { kind: "standing" }> => r.kind === "standing");

function checkPlan(geometry: ReturnType<typeof islandGeometry>, riders: readonly JrRider[], kit?: string) {
  const faults: string[] = [];
  for (const rider of standers(riders)) faults.push(...faultsAt(geometry, rider, rider.x, rider.y, rider.island === kit));
  for (const rider of walkers(riders)) {
    for (let s = 0; s < loopLength(rider.loop); s += 0.1) {
      const p = riderAt({ ...rider, speed: 1, offset: 0 }, s);
      faults.push(...faultsAt(geometry, rider, p.x, p.y));
      // Pacing riders keep a body and a step clear of everyone waiting.
      for (const other of standers(riders)) {
        if (Math.hypot(p.x - other.x, p.y - other.y) < 0.85) faults.push(`${rider.island} walker brushes a stander at ${other.x}, ${other.y}`);
      }
    }
  }
  const people = standers(riders);
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
    const gap = Math.hypot(people[i]!.x - people[j]!.x, people[i]!.y - people[j]!.y);
    if (gap < 0.6) faults.push(`standers ${i} and ${j} overlap (${gap.toFixed(2)} m)`);
  }
  return faults;
}

function buildChunk(bundle: StationBundle, host: Partial<SceneContext> = {}) {
  stubCanvas();
  const ctx = { THREE, bundle, enuToRenderer: enu, ...host } as SceneContext;
  const scene = { root: new THREE.Group(), walkable: [] };
  const chunk = buildJr(ctx, lane, scene);
  const group = chunk.root.getObjectByName("jr-platform-riders")!;
  return { chunk, scene, group, riders: group.userData.riders as JrRider[], mesh: group.getObjectByName("crowd_low") as THREE.InstancedMesh };
}

it("waits small groups and paces riders on every island deck, clear of tracks, tactile bands, wells, landings, columns and walk links", () => {
  const bundle = stationBundle();
  const geometry = islandGeometry(bundle);
  const { chunk, riders } = buildChunk(bundle);
  try {
    // The chunk lays out exactly what the lane's real islands give the planner.
    const guards = riderGuards(bundle.edges.filter(edge => edge.id.startsWith("rail:jr:")), bundle.nodes, [], geometry.height, "jr-1f");
    expect(riders).toEqual(planJrPassengers(riderIslands(bundle), guards));
    expect(checkPlan(geometry, riders).slice(0, 5)).toEqual([]);
    for (const island of geometry.islands) {
      const here = riders.filter(rider => rider.island === island.id);
      expect(standers(here).length, island.id).toBeGreaterThanOrEqual(3);
      expect(here.length, island.id).toBeLessThanOrEqual(RIDER.perIsland);
    }
    // Island 1-2 is 8 m wide: no pacing loop fits between its middle walk link and its boarding bands. The 14 m
    // islands take one loop on each side of the middle.
    expect(walkers(riders).map(rider => rider.island)).toEqual(["3-4", "3-4", "5-6", "5-6", "7-8", "7-8"]);
  } finally {
    chunk.dispose();
  }
});

it("keeps the Yamanote kit island's riders well back from both faces and never seats a boarding group there", () => {
  const bundle = stationBundle();
  const geometry = islandGeometry(bundle);
  const guards = riderGuards(bundle.edges.filter(edge => edge.id.startsWith("rail:jr:")), bundle.nodes, [], geometry.height, "jr-1f");
  const riders = planJrPassengers(riderIslands(bundle, "5-6"), guards);
  expect(planJrPassengers(riderIslands(bundle, "5-6"), guards)).toEqual(riders);
  expect(checkPlan(geometry, riders, "5-6").slice(0, 5)).toEqual([]);
  const kit = standers(riders).filter(rider => rider.island === "5-6");
  expect(kit.length).toBeGreaterThan(0);
  expect(kit.length).toBeLessThanOrEqual(4);
});

it("keeps riderAt as each loop's constant-speed path sampler: continuous, one ground speed, gradual turns; waiting riders' places never change", () => {
  const bundle = stationBundle();
  const { chunk, riders } = buildChunk(bundle);
  try {
    const dt = 1 / 30;
    for (const rider of walkers(riders)) {
      expect(rider.speed).toBeGreaterThanOrEqual(0.9);
      expect(rider.loop.r).toBeGreaterThanOrEqual(0.4);
      const before = riderAt(rider, 0, { x: 0, y: 0, dx: 0, dy: 0 });
      let turns = 0, slowest = Infinity, fastest = 0, sharpest = 0;
      for (let k = 1; k <= 900 / dt; k++) {
        const now = riderAt(rider, k * dt, { x: 0, y: 0, dx: 0, dy: 0 });
        const step = Math.hypot(now.x - before.x, now.y - before.y);
        slowest = Math.min(slowest, step);
        fastest = Math.max(fastest, step);
        expect(Math.hypot(now.dx, now.dy)).toBeCloseTo(1, 9);
        sharpest = Math.max(sharpest, Math.acos(Math.max(-1, Math.min(1, now.dx * before.dx + now.dy * before.dy))));
        if (before.dy > 0.5 && now.dy <= 0.5) turns++;
        Object.assign(before, now);
      }
      // No pause, skip or jump; a heading never turns faster than walking a semicircle of the loop's radius.
      expect(fastest).toBeLessThanOrEqual(rider.speed * dt + 1e-9);
      expect(slowest).toBeGreaterThanOrEqual(rider.speed * dt * 0.99);
      expect(sharpest).toBeLessThanOrEqual(rider.speed * dt / rider.loop.r + 1e-6);
      expect(turns).toBeGreaterThanOrEqual(Math.floor(900 * rider.speed / loopLength(rider.loop)) - 1);
      expect(turns).toBeGreaterThanOrEqual(10);
    }
    for (const rider of standers(riders)) {
      expect(riderAt(rider, 0)).toEqual(riderAt(rider, 900));
      expect(Math.hypot(...rider.face)).toBeCloseTo(1, 9);
    }
  } finally {
    chunk.dispose();
  }
});

it("draws everyone in one instanced crowd mesh at their drawn poses, walkers' gait planted while still and stepping only while they move", () => {
  const bundle = stationBundle();
  const { chunk, group, riders, mesh } = buildChunk(bundle);
  try {
    // Budget headless (no renderer): one draw, no contact shadow, nothing walkable, solid or shadow casting.
    const meshes: THREE.Mesh[] = [];
    group.traverse(object => { if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh); });
    expect(meshes).toEqual([mesh]);
    expect([mesh.count, mesh.castShadow]).toEqual([riders.length, false]);
    expect(chunk.walkable).not.toContain(mesh);
    expect(chunk.colliders).not.toContain(mesh);

    const stander = riders.findIndex(rider => rider.kind === "standing");
    const camera = new THREE.PerspectiveCamera();
    const first = riders[stander] as Extract<JrRider, { kind: "standing" }>;
    camera.position.set(...enu({ x: first.x, y: first.y, z: first.z + 12 }));
    camera.updateMatrixWorld();
    const phase = mesh.geometry.getAttribute("phase");
    const gesture = mesh.geometry.getAttribute("gesture");
    const matrix = new THREE.Matrix4(), feet = new THREE.Vector3(), scale = new THREE.Vector3();
    const seen: number[][] = riders.map(() => []);
    // A walker is still when it has not moved for the gait window (0.25 s).
    const still = (rider: JrRider, t: number) => {
      const [a, b] = [riderPose(rider, t), riderPose(rider, t - 0.25)];
      return Math.hypot(a.x - b.x, a.y - b.y) < 1e-7;
    };
    // Also a moment with some walkers still and others walking (the first on the half second).
    let mixed = 0;
    while (!(walkers(riders).some(rider => still(rider, mixed)) && walkers(riders).some(rider => !still(rider, mixed)))) mixed += 0.5;
    let stillSeen = 0, walkingSeen = 0;
    for (const elapsed of [3, 3.5, 40, 41, mixed]) {
      chunk.update(1 / 30, elapsed, camera);
      riders.forEach((rider, i) => {
        mesh.getMatrixAt(i, matrix);
        if (matrix.elements[5] === 0) return;
        seen[i]!.push(phase.getX(i));
        feet.setFromMatrixPosition(matrix);
        const at = riderPose(rider, elapsed);
        expect(feet.distanceTo(new THREE.Vector3(...enu({ x: at.x, y: at.y, z: rider.z }))), `rider ${i}`).toBeLessThan(1e-4);
        if (rider.kind === "standing") {
          expect(gesture.getX(i)).toBe(0);
          return;
        }
        // Gait phase is pi per step, by this rider's own step length (stride x body width / 2).
        const steps = riderSteps(rider, elapsed, gesture.getW(i) * scale.setFromMatrixScale(matrix).x / 2);
        expect(Math.abs(phase.getX(i) - Math.PI * steps), `rider ${i}`).toBeLessThan(2e-3);
        if (still(rider, elapsed)) {
          // Both feet down in both tiers (a whole step), arms and shoulders at rest.
          expect(Math.abs(steps - Math.round(steps)), `rider ${i}`).toBeLessThan(1e-6);
          expect(gesture.getX(i), `rider ${i}`).toBeLessThan(1e-6);
          stillSeen++;
        } else {
          expect(gesture.getX(i), `rider ${i}`).toBeGreaterThan(0);
          walkingSeen++;
        }
      });
    }
    expect([stillSeen > 0, walkingSeen > 0]).toEqual([true, true]);
    riders.forEach((rider, i) => {
      if (rider.kind === "standing") expect(seen[i]!.every(value => value === 0), `rider ${i}`).toBe(true);
      else expect(new Set(seen[i]).size, `rider ${i}`).toBeGreaterThan(1);
    });
    expect(seen[stander]!.length).toBe(5);
  } finally {
    chunk.dispose();
  }
});

it("hides riders the camera or the cat comes close to, and only those", () => {
  const bundle = stationBundle();
  const { chunk, group, riders, mesh } = buildChunk(bundle);
  try {
    const shown = (i: number) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      return matrix.elements[5] !== 0;
    };
    const people = riders.map((rider, i) => ({ rider, i })).filter(({ rider }) => rider.kind === "standing") as
      { rider: Extract<JrRider, { kind: "standing" }>; i: number }[];
    const { rider: near, i } = people[0]!;
    const far = people.reduce((best, p) => Math.hypot(p.rider.x - near.x, p.rider.y - near.y) > Math.hypot(best.rider.x - near.x, best.rider.y - near.y) ? p : best);
    expect(Math.hypot(far.rider.x - near.x, far.rider.y - near.y)).toBeGreaterThan(15);
    const camera = new THREE.PerspectiveCamera();
    const look = (x: number, y: number, z: number) => {
      camera.position.set(...enu({ x, y, z }));
      camera.updateMatrixWorld();
      chunk.update(1 / 30, 5, camera);
    };

    look(near.x + 1, near.y, near.z + 1.6);
    expect([shown(i), shown(far.i)]).toEqual([false, true]);
    look(near.x, near.y, near.z + 12);
    expect([shown(i), shown(far.i)]).toEqual([true, true]);
    // The cat walks up beside the waiting rider, with the camera well away.
    chunk.carryWalker(new THREE.Vector3(...enu({ x: near.x + 0.5, y: near.y, z: near.z })), 1 / 30);
    look(near.x, near.y, near.z + 12);
    expect([shown(i), shown(far.i)]).toEqual([false, true]);
    chunk.carryWalker(new THREE.Vector3(...enu({ x: far.rider.x + 0.5, y: far.rider.y, z: far.rider.z })), 1 / 30);
    look(near.x, near.y, near.z + 12);
    expect(shown(i)).toBe(true);
    // Past the fog the riders are neither drawn nor simulated.
    look(near.x + 400, near.y, near.z);
    expect(group.visible).toBe(false);
  } finally {
    chunk.dispose();
  }
});

it("grounds every shown rider with one instanced contact shadow on the island deck and drops it with them", () => {
  const bundle = stationBundle();
  const height = bundle.floors.find(floor => floor.id === "jr-1f")!.renderElevationM;
  const { chunk, group, riders, mesh } = buildChunk(bundle, withRenderer);
  try {
    // Budget: one extra instanced draw, one instance per rider, never walkable, solid or shadow casting.
    const shadows = group.getObjectByName("commuter-contact-shadows") as THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    const meshes: THREE.Mesh[] = [];
    group.traverse(object => { if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh); });
    expect(meshes.length).toBe(2);
    expect(meshes).toContain(mesh);
    expect(meshes).toContain(shadows);
    expect([shadows.count, shadows.castShadow, shadows.material.depthWrite]).toEqual([riders.length, false, false]);
    expect(chunk.walkable).not.toContain(shadows);
    expect(chunk.colliders).not.toContain(shadows);
    expect(riders.every(rider => rider.z === height)).toBe(true);

    const people = riders.map((rider, i) => ({ rider, i })).filter(({ rider }) => rider.kind === "standing") as
      { rider: Extract<JrRider, { kind: "standing" }>; i: number }[];
    const near = people[0]!;
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(...enu({ x: near.rider.x, y: near.rider.y, z: height + 12 }));
    camera.updateMatrixWorld();
    const body = new THREE.Matrix4(), shade = new THREE.Matrix4(), at = new THREE.Vector3(), size = new THREE.Vector3();
    const grounded = (i: number) => {
      shadows.getMatrixAt(i, shade);
      return shade.elements[0] !== 0 || shade.elements[2] !== 0;
    };
    let checked = 0;
    for (const elapsed of [3, 3.5, 40]) {
      chunk.update(1 / 30, elapsed, camera);
      riders.forEach((rider, i) => {
        mesh.getMatrixAt(i, body);
        // Hidden riders take their shadow with them.
        if (body.elements[5] === 0) {
          expect(grounded(i), `rider ${i}`).toBe(false);
          return;
        }
        expect(grounded(i), `rider ${i}`).toBe(true);
        const p = riderPose(rider, elapsed);
        // Centred on the feet, just above the deck top, as wide as the body.
        expect(at.setFromMatrixPosition(shade).distanceTo(new THREE.Vector3(...enu({ x: p.x, y: p.y, z: height + 0.012 }))), `rider ${i}`).toBeLessThan(1e-4);
        size.setFromMatrixScale(shade);
        expect(size.x, `rider ${i}`).toBeGreaterThan(0.8);
        expect(size.x).toBeCloseTo(size.z, 6);
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(riders.length);

    // The cat reaches the waiting rider: rider and shadow leave the view together.
    chunk.carryWalker(new THREE.Vector3(...enu({ x: near.rider.x + 0.5, y: near.rider.y, z: height })), 1 / 30);
    chunk.update(1 / 30, 41, camera);
    mesh.getMatrixAt(near.i, body);
    expect([body.elements[5], grounded(near.i)]).toEqual([0, false]);
  } finally {
    chunk.dispose();
  }
});

it("shades only riders standing at the JR deck height, only with a renderer, and frees the shadow with the riders", () => {
  const bundle = stationBundle();
  const height = bundle.floors.find(floor => floor.id === "jr-1f")!.renderElevationM;
  stubCanvas();
  const scene = { root: new THREE.Group(), walkable: [] };
  const riders: JrRider[] = [
    { island: "a", kind: "standing", x: 0, y: 0, z: height, face: [1, 0] },
    { island: "a", kind: "standing", x: 4, y: 0, z: height + 0.5, face: [1, 0] },
  ];
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(...enu({ x: 2, y: 0, z: height + 12 }));
  camera.updateMatrixWorld();

  const headless = buildJrPassengers({ THREE, bundle, enuToRenderer: enu } as SceneContext, scene, riders);
  expect(headless.group.getObjectByName("commuter-contact-shadows")).toBeUndefined();
  headless.dispose();

  const built = buildJrPassengers({ THREE, bundle, enuToRenderer: enu, ...withRenderer } as SceneContext, scene, riders);
  const shadows = built.group.getObjectByName("commuter-contact-shadows") as THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  const mesh = built.group.getObjectByName("crowd_low") as THREE.InstancedMesh;
  built.update(1 / 30, 2, camera);
  const matrix = new THREE.Matrix4();
  const scaleOf = (target: THREE.InstancedMesh, i: number) => {
    target.getMatrixAt(i, matrix);
    return new THREE.Vector3().setFromMatrixScale(matrix).x;
  };
  // Both riders are drawn; only the one on the deck height is grounded.
  expect([scaleOf(mesh, 0) > 0, scaleOf(mesh, 1) > 0]).toEqual([true, true]);
  expect([scaleOf(shadows, 0) > 0, scaleOf(shadows, 1)]).toEqual([true, 0]);

  let disposed = 0;
  for (const target of [shadows.geometry, shadows.material, shadows.material.map!]) target.addEventListener("dispose", () => disposed++);
  built.dispose();
  expect(disposed).toBe(3);
});

it("exists only inside the loaded JR chunk and leaves nothing behind when it unloads", () => {
  const bundle = stationBundle();
  const { chunk, scene, group, mesh } = buildChunk(bundle);
  let disposed = 0;
  mesh.geometry.addEventListener("dispose", () => disposed++);
  (mesh.material as THREE.Material).addEventListener("dispose", () => disposed++);
  // Until the rail registry mounts the chunk, the public base holds no rider.
  expect(scene.root.getObjectByName("jr-platform-riders")).toBeUndefined();
  expect(group.parent).toBe(chunk.root);
  chunk.dispose();
  expect(group.parent).toBeNull();
  expect(chunk.root.getObjectByName("jr-platform-riders")).toBeUndefined();
  expect(disposed).toBe(2);
});

const guardsOf = (bundle: StationBundle) =>
  riderGuards(bundle.edges.filter(edge => edge.id.startsWith("rail:jr:")), bundle.nodes, [], islandGeometry(bundle).height, "jr-1f");
const angle = (ax: number, ay: number, bx: number, by: number) => Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
/** Steps a walker takes per cycle for a step of `step` m: a whole number per leg. */
const stepsPerCycle = (rider: Extract<JrRider, { kind: "walking" }>, step: number) =>
  rider.tempo.bouts.reduce((sum, bout) => sum + Math.max(1, Math.round(bout.leg / step)), 0);

it("walks each pacing rider in uneven, eased stop-and-go bouts on its own safe loop, with no two setting off in step", () => {
  const bundle = stationBundle();
  const geometry = islandGeometry(bundle);
  const riders = planJrPassengers(riderIslands(bundle), guardsOf(bundle));
  const dt = 1 / 30, step = 0.55, from = -200, to = 400;
  const departures: number[] = [], faults: string[] = [];
  expect(walkers(riders).length).toBe(6);
  for (const rider of walkers(riders)) {
    const { bouts, rise, settle, period } = rider.tempo;
    const who = `${rider.island} walker at x ${rider.loop.x.toFixed(2)}`;
    // Legs close whole laps, differ in length and keep room to cruise between the ramps; waits differ, one lingers.
    expect(bouts.reduce((sum, bout) => sum + bout.leg, 0), who).toBeCloseTo(RIDER.tempo.laps * loopLength(rider.loop), 6);
    const legs = bouts.map(bout => bout.leg), waits = bouts.map(bout => bout.wait);
    expect(Math.max(...legs) / Math.min(...legs), who).toBeGreaterThan(1.3);
    expect(Math.min(...bouts.map(bout => bout.leg - bout.cruise * (rise + settle) / 2)), who).toBeGreaterThan(1);
    expect([Math.max(...waits) >= 6, Math.min(...waits) < 4], who).toEqual([true, true]);
    expect(bouts.every(bout => bout.cruise <= rider.speed && bout.cruise >= 0.85 * rider.speed), who).toBe(true);
    expect(to - from, who).toBeGreaterThan(2 * period);
    // Peak acceleration of a half-cosine ramp, and the fastest body turn while lingering.
    const accel = rider.speed * Math.PI / (2 * Math.min(rise, settle));
    const yaw = 0.75 * Math.max(...bouts.map(bout => Math.abs(bout.turn)));
    const before = riderPose(rider, from), now = { x: 0, y: 0, dx: 0, dy: 1 }, stop = { dx: 0, dy: 1 };
    const early = riderPose(rider, from - dt);
    let pace = Math.hypot(before.x - early.x, before.y - early.y) / dt;
    let stepsBefore = riderSteps(rider, from, step), stillFor = 0, stops = 0, longest = 0, leaned = 0, wraps = 0;
    for (let k = 1; from + k * dt <= to; k++) {
      const t = from + k * dt;
      riderPose(rider, t, now);
      const moved = Math.hypot(now.x - before.x, now.y - before.y), speed = moved / dt, steps = riderSteps(rider, t, step);
      expect(Math.hypot(now.dx, now.dy)).toBeCloseTo(1, 9);
      // Never past its top pace, no snap between speeds, heading turning no faster than the semicircle and a slow lean.
      expect(speed, who).toBeLessThanOrEqual(rider.speed + 1e-9);
      expect(Math.abs(speed - pace), `${who} at ${t.toFixed(2)} s`).toBeLessThanOrEqual(accel * dt + 1e-3);
      expect(Math.abs(angle(before.dx, before.dy, now.dx, now.dy)), who).toBeLessThanOrEqual(moved / rider.loop.r + yaw * dt + 1e-6);
      // The gait goes with the ground: planted on a whole step while still, one step per step length while moving.
      // (Still: under 0.1 um, the rounding of a whole lap where a cycle turns over in a wait.)
      const stepped = steps - stepsBefore;
      if (moved < 1e-7) {
        if (stepped < -0.5) wraps++;
        expect(Math.abs(stepped - 2 * Math.round(stepped / 2)), who).toBeLessThan(1e-6);
        expect(Math.abs(steps - Math.round(steps)), who).toBeLessThan(1e-6);
        if (!stillFor++) [stop.dx, stop.dy] = [before.dx, before.dy];
        leaned = Math.max(leaned, Math.abs(angle(stop.dx, stop.dy, now.dx, now.dy)));
      } else {
        expect(stepped * step / moved, `${who} at ${t.toFixed(2)} s`).toBeGreaterThan(0.9);
        expect(stepped * step / moved, `${who} at ${t.toFixed(2)} s`).toBeLessThan(1.1);
        if (stillFor) {
          // It sets off facing the way it stopped, along its loop.
          expect(Math.abs(angle(stop.dx, stop.dy, now.dx, now.dy)), who).toBeLessThan(0.01);
          stops++;
          longest = Math.max(longest, stillFor * dt);
          departures.push(t);
        }
        stillFor = 0;
      }
      if (k % 10 === 0) faults.push(...faultsAt(geometry, rider, now.x, now.y));
      pace = speed;
      stepsBefore = steps;
      Object.assign(before, now);
    }
    expect(stops, who).toBeGreaterThanOrEqual(2 * bouts.length - 1);
    expect(longest, who).toBeGreaterThanOrEqual(5.5);
    expect(leaned, who).toBeGreaterThan(0.15);
    expect(leaned, who).toBeLessThanOrEqual(RIDER.tempo.turn[1] + 1e-9);
    expect(wraps, who).toBeGreaterThanOrEqual(1);
  }
  expect(faults.slice(0, 5)).toEqual([]);
  // No wave: within any one second at most half the walkers set off.
  departures.sort((a, b) => a - b);
  const crowded = Math.max(...departures.map((t, i) => departures.filter((u, j) => j >= i && u < t + 1).length));
  expect(crowded).toBeLessThanOrEqual(3);
});

it("places everyone the same way at huge and negative times, on the cycle, and samples without allocating", () => {
  const bundle = stationBundle();
  const geometry = islandGeometry(bundle);
  const riders = planJrPassengers(riderIslands(bundle), guardsOf(bundle));
  const faults: string[] = [];
  for (const time of [-1e12, -86_400.25, -0.5, 0, 31_536_000, 1e12]) {
    for (const rider of riders) {
      const a = riderPose(rider, time), b = riderPose(rider, time);
      expect(a).toEqual(b);
      expect([a.x, a.y, a.dx, a.dy].every(Number.isFinite)).toBe(true);
      faults.push(...faultsAt(geometry, rider, a.x, a.y));
      if (rider.kind === "standing") continue;
      const steps = riderSteps(rider, time, 0.55);
      expect(steps).toBe(riderSteps(rider, time, 0.55));
      expect(steps).toBeGreaterThanOrEqual(0);
      expect(steps).toBeLessThanOrEqual(stepsPerCycle(rider, 0.55) + 1);
      if (Math.abs(time) > 1e6) continue;
      // An odd step count swaps leading feet after one cycle. Two cycles always restore the leading foot.
      const c = riderPose(rider, time + rider.tempo.period);
      for (const key of ["x", "y", "dx", "dy"] as const) expect(Math.abs(c[key] - a[key])).toBeLessThan(1e-6);
      const turned = riderSteps(rider, time + rider.tempo.period, 0.55) - steps;
      const residual = turned - stepsPerCycle(rider, 0.55);
      expect(Math.abs(residual - 2 * Math.round(residual / 2))).toBeLessThan(1e-6);
      const twoCycles = riderSteps(rider, time + 2 * rider.tempo.period, 0.55) - steps;
      expect(Math.abs(twoCycles - 2 * Math.round(twoCycles / 2))).toBeLessThan(1e-6);
    }
  }
  expect(faults.slice(0, 5)).toEqual([]);

  const out = { x: 0, y: 0, dx: 0, dy: 1 };
  expect(riderPose(walkers(riders)[0]!, 12.3, out)).toBe(out);
  const start = performance.now();
  for (let k = 0; k < 20_000; k++) for (const rider of riders) {
    riderPose(rider, k / 60, out);
    riderSteps(rider, k / 60, 0.55);
  }
  // About 1.3 million samples: well under a millisecond per simulated second of all 32-odd riders.
  expect(performance.now() - start).toBeLessThan(1500);
});

it("lets each waiting pair glance at each other together, restrained and planted, while single waiters hold their facing", () => {
  const bundle = stationBundle();
  const riders = planJrPassengers(riderIslands(bundle), guardsOf(bundle));
  const people = standers(riders);
  const pairs = new Map<string, typeof people>();
  for (const rider of people) if (rider.look) {
    const key = `${rider.look.period}:${rider.look.shift}:${rider.look.seed}`;
    pairs.set(key, [...pairs.get(key) ?? [], rider]);
  }
  expect(pairs.size).toBeGreaterThanOrEqual(2);
  const windows: string[] = [];
  for (const pair of pairs.values()) {
    expect(pair.length).toBe(2);
    pair.forEach((rider, k) => {
      const other = pair[1 - k]!, look = rider.look!;
      // Toward the partner, never more than the restrained turn.
      expect(Math.abs(look.turn)).toBeGreaterThan(0.05);
      expect(Math.abs(look.turn)).toBeLessThanOrEqual(RIDER.glance.turn + 1e-12);
      expect(Math.sign(look.turn)).toBe(Math.sign(angle(...rider.face, other.x - rider.x, other.y - rider.y)));
    });
    let on = "", glancing = 0;
    const before = pair.map(rider => riderPose(rider, 0));
    for (let k = 1; k <= 120 * 30; k++) {
      const turns = pair.map((rider, j) => {
        const p = riderPose(rider, k / 30);
        expect([p.x, p.y]).toEqual([rider.x, rider.y]);
        expect(Math.abs(angle(before[j]!.dx, before[j]!.dy, p.dx, p.dy))).toBeLessThanOrEqual(0.3 / 30);
        Object.assign(before[j]!, p);
        return angle(...rider.face, p.dx, p.dy);
      });
      // Both look in the same windows.
      expect(turns[0] !== 0).toBe(turns[1] !== 0);
      on += turns[0] ? "1" : "0";
      if (turns[0]) glancing++;
    }
    expect(glancing).toBeGreaterThan(0);
    expect(glancing).toBeLessThan(0.6 * 120 * 30);
    windows.push(on);
  }
  // Different pairs keep their own time.
  expect(new Set(windows).size).toBe(windows.length);
  for (const rider of people.filter(rider => !rider.look)) {
    for (const t of [0, 7.3, 33, 95]) expect(riderPose(rider, t)).toEqual(riderAt(rider, t));
  }
});

it("plants a high-tier walker's soles through a stop and lifts them only while it walks", () => {
  const bundle = stationBundle();
  const rider = walkers(planJrPassengers(riderIslands(bundle), guardsOf(bundle)))[0]!;
  // The first stop that holds still and straight for a second, on the rider's own clock.
  const dt = 1 / 30, prev = riderPose(rider, 0), at = { x: 0, y: 0, dx: 0, dy: 1 };
  let still = 0, stop = -1;
  for (let k = 1; stop < 0; k++) {
    riderPose(rider, k * dt, at);
    still = at.x === prev.x && at.y === prev.y && at.dx === prev.dx && at.dy === prev.dy ? still + 1 : 0;
    if (still === 30 && k * dt > 4) stop = (k - 30) * dt;
    Object.assign(prev, at);
  }
  const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
  const away = [{ id: "L", from: "a", to: "b", verification: "verified", geometry: [{ x: 0, y: -400, z: 0 }, { x: 4000, y: -400, z: 0 }] }];
  const pose = { x: 0, y: 0, dx: 0, dy: 1 };
  const person = {
    speed: rider.speed,
    steps: (time: number, step: number) => riderSteps(rider, time, step),
    sample(time: number, position: THREE.Vector3, direction: THREE.Vector3) {
      riderPose(rider, time, pose);
      position.set(pose.x, rider.z, -pose.y);
      direction.set(pose.dx, 0, -pose.dy);
      return true;
    },
  };
  const count = LOW_QUALITY_MAX_COUNT + 1;
  const crowd = buildCrowd(THREE, away as never, toRenderer, count, new THREE.Texture(), {}, undefined, [], undefined, [person]);
  try {
    const shoe = crowd.group.getObjectByName("crowd_shoe") as THREE.InstancedMesh;
    const sole = shoe.geometry.getAttribute("position");
    const matrix = new THREE.Matrix4(), v = new THREE.Vector3();
    const lowest = (side: number) => {
      shoe.getMatrixAt(count * 2 + side, matrix);
      let low = Infinity;
      for (let j = 0; j < sole.count; j++) low = Math.min(low, v.fromBufferAttribute(sole, j).applyMatrix4(matrix).y);
      return low;
    };
    const planted: THREE.Vector3[] = [];
    let lifted = 0;
    for (let t = stop - 3; t <= stop + 1 + 1e-9; t += dt) {
      crowd.update(dt, t);
      for (const side of [0, 1]) {
        const low = lowest(side);
        expect(low, `${t.toFixed(2)} s`).toBeGreaterThan(rider.z - 2e-3);
        if (t < stop - 1) lifted = Math.max(lifted, low - rider.z);
        if (t < stop + 0.3) continue;
        // Still: both soles down on the deck (the high tier's IK floor tolerance, crowd.test.ts) and not sliding.
        expect(low, `${t.toFixed(2)} s`).toBeLessThan(rider.z + 0.012);
        shoe.getMatrixAt(count * 2 + side, matrix);
        const p = new THREE.Vector3().setFromMatrixPosition(matrix);
        if (planted[side]) expect(p.distanceTo(planted[side]!)).toBeLessThan(5e-3);
        else planted[side] = p;
      }
    }
    expect(lifted).toBeGreaterThan(0.02);
  } finally {
    crowd.dispose();
  }
});
