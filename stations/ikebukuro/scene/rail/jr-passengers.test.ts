import { readFileSync } from "node:fs";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import jr from "../../data/rail/jr.json";
import { railBundle } from "../rail.ts";
import buildJr from "./jr.ts";
import { buildJrPassengers, loopLength, planJrPassengers, riderAt, riderGuards, RIDER, type JrRider, type RiderIsland } from "./jr-passengers.ts";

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

it("moves pacing riders continuously for 15 minutes at one ground speed, turning gradually, while waiting riders never move", () => {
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

it("draws everyone in one instanced crowd mesh whose waiting riders keep planted feet and whose walkers follow their loops", () => {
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
    const matrix = new THREE.Matrix4(), feet = new THREE.Vector3();
    const seen: number[][] = riders.map(() => []);
    for (const elapsed of [3, 3.5, 40, 41]) {
      chunk.update(1 / 30, elapsed, camera);
      riders.forEach((rider, i) => {
        mesh.getMatrixAt(i, matrix);
        if (matrix.elements[5] === 0) return;
        seen[i]!.push(phase.getX(i));
        feet.setFromMatrixPosition(matrix);
        const at = riderAt(rider, elapsed);
        expect(feet.distanceTo(new THREE.Vector3(...enu({ x: at.x, y: at.y, z: rider.z }))), `rider ${i}`).toBeLessThan(1e-4);
        if (rider.kind === "standing") expect(gesture.getX(i)).toBe(0);
      });
    }
    riders.forEach((rider, i) => {
      if (rider.kind === "standing") expect(seen[i]!.every(value => value === 0), `rider ${i}`).toBe(true);
      else expect(new Set(seen[i]).size, `rider ${i}`).toBeGreaterThan(1);
    });
    expect(seen[stander]!.length).toBe(4);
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
        const p = riderAt(rider, elapsed);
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
