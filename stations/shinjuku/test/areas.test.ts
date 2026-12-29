import { createHash } from "node:crypto";
import type { StationBundle } from "@gteki/schema";
import { type Area, mountAreas } from "@gteki/scene-api/areas";
import { type SceneContext, type StationScene, WALKER_BODY } from "@gteki/scene-api";
import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bodyBlock, hitNormal, slideAlong } from "../../../apps/web/src/explorer/bodyCollision.ts";
import { currentBvh, prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castAll, type ExplorerTargets, explorerTargets, hasClippedPortals } from "../../../apps/web/src/explorer/raycast.ts";
import { acceptGround, resolveWalls, type Segment2, wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import { cityBlocks } from "../../../apps/web/src/grand/city.ts";
import { Nav, type Spot } from "../../../apps/web/src/grand/nav.ts";
import { buildNav, EXIT_W, EXITS, FLIGHTS, GATES, HALL, ISLANDS, places, S, storeDoors, TRACKS, WELL, Y } from "../../../apps/web/src/grand/plan.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import rollout from "../data/depato-rollout.json" with { type: "json" };
import { assembleScene, previewBundle } from "../gteki/scene.ts";
import { navGround } from "../scene/areas/nav-mesh.ts";
import { BOARDS, crowd, PAID } from "../scene/areas/south-hall.ts";
import { attachDepatoPreview } from "../scene/depato.ts";

const DT = 1 / 60, WALK = 1.45 * DT;
/** Where the walker's middle stops at a wall: its 0.3 m body stays on this side. Most of these walls have no floor behind them, so "not past" alone would hold without the wall. */
const BODY = -0.25;
const spots = new Map(places(storeDoors(rollout.stores)).map(place => [place.id, place.at]));
const nav = new Nav();
const ray = new THREE.Raycaster();
/** The Explorer's own walls, once its station is there too. */
let walls: Segment2[] = [];
let targets: Pick<ExplorerTargets, "ground" | "collider" | "camera">, scene: StationScene, bundle: StationBundle, before: ReturnType<typeof graph>;

const digest = (items: readonly unknown[]) => `${items.length} ${createHash("sha256").update(JSON.stringify(items)).digest("hex").slice(0, 16)}`;
const graph = (b: StationBundle) => ({ nodes: digest(b.nodes), edges: digest(b.edges), places: digest(b.pois) });

beforeAll(async () => {
  buildNav(nav, cityBlocks());
  bundle = await previewBundle(loadShinjukuBundle().bundle);
  before = graph(bundle);
  const area: Area = {
    bounds: new THREE.Box3(new THREE.Vector3(-1000, -20, -1000), new THREE.Vector3(1000, 20, 1000)),
    ground: async () => navGround(nav),
    draw: async () => ({ root: new THREE.Group() }),
  };
  const ctx = {
    bundle,
    mountChunk(chunk: Pick<StationScene, "walkable" | "colliders">) { targets = explorerTargets(chunk.walkable, chunk.colliders ?? []); },
  } as unknown as SceneContext;
  scene = mountAreas(ctx, { root: new THREE.Group(), walkable: [], dispose() {} } as unknown as StationScene, [async () => area]);
  scene.approach!(new THREE.Vector3());
  await scene.railLoadingAt!(new THREE.Vector3());
  prepareRayTrees(targets.camera);
}, 60_000);

const cast = (origin: THREE.Vector3, direction: THREE.Vector3, far: number) => {
  ray.set(origin, direction);
  ray.near = 0;
  ray.far = far;
  const hit = castAll(ray, targets.collider)[0];
  return hit ? { distance: hit.distance, normal: hitNormal(hit, direction) } : null;
};
const groundsBelow = (x: number, y: number, z: number, drop: number) => {
  ray.set(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0));
  ray.near = 0;
  ray.far = drop;
  return castAll(ray, targets.ground).map(hit => hit.point.y);
};

/** One frame of the Explorer's stepWalk: the scene carries the walker, then the walker takes its own step. */
function step(p: THREE.Vector3, toward: { x: number; z: number }, guided = false): void {
  scene.carryWalker!(p, DT, guided);
  const d = Math.hypot(toward.x - p.x, toward.z - p.z), k = Math.min(WALK, d) / (d || 1);
  let target = new THREE.Vector3(p.x + (toward.x - p.x) * k, p.y, p.z + (toward.z - p.z) * k);
  if (walls.length) {
    const clear = resolveWalls(target.x, target.z, 0.3, p.y, WALKER_BODY.bodyTopM, walls);
    target.set(clear.x, p.y, clear.z);
  }
  const block = bodyBlock(p, target, cast, 0.3);
  if (block) {
    const slid = slideAlong(p, target, block.normal);
    if (!slid) return;
    target = new THREE.Vector3(slid.x, p.y, slid.z);
    if (bodyBlock(p, target, cast, 0.3)) return;
  }
  const ground = groundsBelow(target.x, p.y + 0.5, target.z, 1.45)[0] ?? null;
  if (acceptGround(p.y, ground)) p.set(target.x, THREE.MathUtils.damp(p.y, ground!, 18, DT), target.z);
}

/** The mesh with only its triangles in the box: rays then search those and not the whole station's. Same place, sides and layers. */
function cut(o: THREE.Object3D, box: THREE.Box3): THREE.Object3D | null {
  const mesh = o as THREE.Mesh, tree = mesh.geometry && currentBvh(mesh.geometry);
  if (!tree || mesh.raycast !== THREE.Mesh.prototype.raycast || Array.isArray(mesh.material) || mesh.geometry.drawRange.count !== Infinity || hasClippedPortals(mesh)) return o;
  const { min, max } = box.clone().applyMatrix4(mesh.matrixWorld.clone().invert()), kept: number[] = [];
  tree.boxCandidates(min.x, min.y, min.z, max.x, max.y, max.z, kept);
  if (!kept.length) return null;
  const { index, attributes: { position } } = mesh.geometry, points: number[] = [];
  for (const t of kept.sort((a, b) => a - b)) for (let j = t * 3; j < t * 3 + 3; j++) {
    const i = index ? index.getX(j) : j;
    points.push(position!.getX(i), position!.getY(i), position!.getZ(i));
  }
  const part = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(points, 3)), mesh.material);
  part.matrixWorld.copy(mesh.matrixWorld);
  part.layers = mesh.layers; // Doors open and shut by their layers.
  return part;
}

/** Runs a walk with only the walls and triangles within 8 m of `p`, picked again by `pick` once it is 4 m on: no step reaches further. */
function nearby<T>(p: THREE.Vector3, walk: (pick: () => void) => T): T {
  const allWalls = walls, all = targets, boxes = new Map([...all.ground, ...all.collider].map(o => [o, new THREE.Box3().setFromObject(o)]));
  let picked: THREE.Vector3 | null = null;
  const pick = () => {
    if (picked && p.distanceTo(picked) <= 4) return;
    picked = p.clone();
    const near = new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(16, 16, 16));
    const close = (list: readonly THREE.Object3D[]) => list.filter(o => near.intersectsBox(boxes.get(o)!)).flatMap(o => cut(o, near) ?? []);
    walls = allWalls.filter(w => Math.min(w.ax, w.bx) < near.max.x && Math.max(w.ax, w.bx) > near.min.x && Math.min(w.az, w.bz) < near.max.z && Math.max(w.az, w.bz) > near.min.z);
    targets = { ...all, ground: close(all.ground), collider: close(all.collider) };
    prepareRayTrees([...targets.ground, ...targets.collider]);
  };
  try { return walk(pick); } finally { walls = allWalls; targets = all; }
}

function follow(path: readonly Spot[], from: Spot): THREE.Vector3 {
  const p = new THREE.Vector3(from.x, from.y, from.z);
  return nearby(p, pick => {
    for (const q of path) {
      for (let i = 0, best = Infinity, at = 0; ; i++) {
        const left = Math.hypot(q.x - p.x, q.z - p.z);
        if (left <= 0.12) break;
        if (left < best - 0.01) { best = left; at = i; }
        if (i - at > 400) throw new Error(`stuck at ${S.from(p.x, p.z).map(v => v.toFixed(1))}, y ${p.y.toFixed(2)}`);
        pick();
        step(p, q);
      }
    }
    return p;
  });
}
/** Three seconds of walking straight at a point. */
const push = (p: THREE.Vector3, to: { x: number; z: number }, guided: boolean) => nearby(p, pick => { for (let i = 0; i < 180; i++) { pick(); step(p, to, guided); } });

const routes = [
  ...[1, 3, 5, 8, 10, 12, 14, 16].flatMap(n => [["east-plaza", `track-${n}`], [`track-${n}`, "south-gate"]]),
  ["south-b1", "south-meeting"], ["south-meeting", "south-b1"], ["south-meeting", "west-gate"], ["east-plaza", "west-plaza"],
  ["passage", "door-lumine-2-shinjuku"], ["passage", "door-keio-shinjuku-b1"], ["east-plaza", "door-isetan-shinjuku-main"],
] as [string, string][];

describe("a Grand area under the Explorer's walker", () => {
  it.each(routes.flatMap(([a, b]) => [[a, b], [b, a]]))("walks from %s to %s", (a, b) => {
    const from = spots.get(a)!, to = spots.get(b)!;
    const end = follow(nav.route(S, from, to)!.slice(1), from);
    expect(Math.hypot(end.x - to.x, end.z - to.z)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(end.y - to.y)).toBeLessThanOrEqual(0.05);
  }, 30_000);

  it.each(TRACKS.filter(t => t.dest).map(t => [t.no, t] as const))("lets the walker through track %i's door only while it is open", (_, t) => {
    const shut = nav.walls.filter(w => w.on && S.from(w.ax, w.az)[0] * t.side < t.u * t.side && Math.abs(S.from(w.ax, w.az)[0] - t.u) < 3);
    const door = shut[Math.floor(shut.length / 2)]!;
    const [edge, w] = S.from((door.ax + door.bx) / 2, (door.az + door.bz) / 2);
    // The guide is not pushed off walls, so there only the wall meshes stop it.
    const cross = (guided = false) => {
      const [x, z] = S.to(edge - t.side, w), [tx, tz] = S.to(t.u, w);
      const p = new THREE.Vector3(x, Y.platform, z);
      push(p, { x: tx, z: tz }, guided);
      return (S.from(p.x, p.z)[0] - edge) * t.side;
    };
    for (const guided of [false, true]) expect(cross(guided)).toBeLessThan(BODY);
    t.state.open = true;
    expect(cross()).toBeGreaterThan(1);
    t.state.open = false;
    for (const guided of [false, true]) expect(cross(guided)).toBeLessThan(BODY);
  });

  it.each(GATES.flatMap(g => [[g.id, "walker", g], [g.id, "guide", g]] as const))("stops at the wall beside the %s gate as the %s", (_, who, g) => {
    const wall = nav.walls.map(w => [S.from(w.ax, w.az), S.from(w.bx, w.bz)] as const)
      .find(([a, b], i) => Math.abs(b[0] - g.u0) < 1e-6 && a[0] < g.u0 - 1 && Math.abs(a[1] - b[1]) < 1e-6 && (g.w - a[1]) * g.out > 0 && Math.abs(nav.walls[i]!.y0 - g.y) < 1e-6)!;
    const line = wall[0][1], u = g.u0 - 1;
    const [x, z] = S.to(u, line - g.out), [tx, tz] = S.to(u, line + 3 * g.out);
    const p = new THREE.Vector3(x, g.y, z);
    push(p, { x: tx, z: tz }, who === "guide");
    const past = (S.from(p.x, p.z)[1] - line) * g.out;
    expect(past).toBeLessThan(BODY);
    expect(past).toBeGreaterThan(-0.5);
  });

  it("has no stray floor at street level inside a stairwell", () => {
    const wells = [
      ...EXITS.map(e => [e.u0, e.u1, ...EXIT_W.hole] as const),
      [-75, -42, 137, 143] as const, // South approach
      ...FLIGHTS.map(f => [ISLANDS[f.island]!.u + WELL[0], ISLANDS[f.island]!.u + WELL[1], f.w0, f.w1] as const),
    ];
    // The stairs and belts themselves cross street level.
    const slopes = nav.floors.filter(f => f.a || f.b);
    const stray: string[] = [];
    for (const [u0, u1, w0, w1] of wells) for (let u = u0 + 0.25; u < u1; u += 0.5) for (let w = w0 + 0.25; w < w1; w += 0.5) {
      const [x, z] = S.to(u, w);
      if (groundsBelow(x, 0.05, z, 0.1).some(y => !slopes.some(f => Math.abs(f.a * x + f.b * z + f.c - y) < 1e-3))) stray.push(`${u.toFixed(1)}, ${w.toFixed(1)}`);
    }
    expect(stray).toEqual([]);
  });

  it("leaves the station's navigation as it was", () => {
    expect(before.nodes).toMatch(/^\d{4} /);
    expect(graph(bundle)).toEqual(before);
  });
});

describe("the west side streets in the Explorer", () => {
  /** On the pavement at the foot of Exit 1. */
  const exit1: Spot = { x: -60.73, y: 0, z: -220.5 };
  const chunks: Pick<StationScene, "walkable" | "colliders">[] = [];
  /** Grand's map with the Explorer's walls in it, to plan the walks as a player would who sees both. */
  const both = new Nav();
  let ctx: SceneContext, mounted = 0;
  /** The Explorer's place labels, as far as the area looks at them. */
  const label = (poi: string, ...names: string[]) => {
    const classes = new Set(names);
    return { classes, dataset: { poi }, classList: { toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); } } };
  };
  const labels: ReturnType<typeof label>[] = [];
  const drawing = () => scene.root.getObjectByName("west-street");
  const visit = async (at: THREE.Vector3) => { scene.approach!(at); await scene.railLoadingAt!(at); };

  beforeAll(async () => {
    const paint = new Proxy({}, { get: (_, key) => (_x: number, _y: number, w: number, h: number) =>
      key === "getImageData" ? { data: new Uint8ClampedArray(w * h * 4) } : key === "measureText" ? { width: 1 } : { addColorStop() {}, data: [] }, set: () => true });
    vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => paint }), fonts: { load: async () => [] }, querySelectorAll: (query: string) => labels.filter(l => query.slice(1).split(".").every(c => l.classes.has(c))) });
    class Pmrem { fromScene() { return new THREE.WebGLRenderTarget(1, 1); } dispose() {} }
    ctx = {
      THREE: { ...THREE, PMREMGenerator: Pmrem }, renderer: {}, bundle, baseBundle: loadShinjukuBundle().bundle, quality: "low", previewNext: true,
      enuToRenderer: ({ x, y, z }: { x: number; y: number; z: number }) => [x, z, -y],
      mountChunk: (chunk: (typeof chunks)[number]) => { chunks.push(chunk); },
    } as unknown as SceneContext;
    scene = attachDepatoPreview(ctx, await assembleScene(ctx));
    walls = scene.walls!.map(wallToRenderer);
    buildNav(both, []);
    for (const w of walls) both.wall([w.ax, w.az], [w.bx, w.bz], w.yMin, w.yMax);
    scene.root.updateMatrixWorld(true);
    await visit(new THREE.Vector3(exit1.x, exit1.y, exit1.z));
    // Lumine 2 stands over the south hall and joins the walls once the walker nears its door.
    scene.approach!(new THREE.Vector3(83, 0.02, -253.64));
    await vi.waitFor(() => expect(scene.root.getObjectByName("depato-interior:lumine-2-shinjuku")).toBeDefined(), 20_000);
    mounted = chunks.length;
    targets = explorerTargets([...scene.walkable, ...chunks.flatMap(c => c.walkable)], [...scene.colliders ?? [], ...chunks.flatMap(c => c.colliders ?? [])]);
    prepareRayTrees(targets.camera);
  }, 240_000);
  afterAll(() => { scene.dispose(); vi.unstubAllGlobals(); });

  it.each([["west-plaza", 243], ["south-meeting", 391]] as const)("walks from Exit 1 to %s and back", (id, metres) => {
    const there = spots.get(id)!;
    for (const [from, to] of [[exit1, there], [there, exit1]] as const) {
      const path = [...both.route(S, from, to)!, to]; // The planner stops up to two cells short.
      const length = path.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - path[i]!.x, q.y - path[i]!.y, q.z - path[i]!.z), 0);
      expect(Math.abs(length / metres - 1)).toBeLessThanOrEqual(0.05);
      const end = follow(path.slice(1), from);
      expect(Math.hypot(end.x - to.x, end.z - to.z)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(end.y - to.y)).toBeLessThanOrEqual(0.05);
    }
  }, 120_000);

  it("opens Lumine 2 for the south hall and keeps the rest of it", () => {
    const lumine = scene.root.getObjectByName("depato-interior:lumine-2-shinjuku")!;
    const colliders = chunks[1]!.colliders!, floors = chunks[1]!.walkable;
    const hits = (meshes: THREE.Object3D[], from: THREE.Vector3, to: THREE.Vector3) => {
      ray.set(from, to.clone().sub(from).normalize());
      ray.near = 0;
      ray.far = from.distanceTo(to);
      return ray.intersectObjects(meshes, true).length;
    };
    const at = (u: number, y: number, w: number) => { const [x, z] = S.to(u, w); return new THREE.Vector3(x, y, z); };
    // Nothing of the store stands in the hall: along it, across it and from floor to ceiling.
    const store = [lumine, ...colliders, ...floors];
    let inHall = 0;
    for (const y of [7.1, 8.2, 9.02, 10, 11.1]) {
      for (let u = HALL.u0 + 0.1; u < HALL.u1; u += 1.5) inHall += hits(store, at(u, y, PAID), at(u, y, HALL.w1));
      for (let w = PAID + 0.1; w < HALL.w1; w += 1.5) inHall += hits(store, at(HALL.u0, y, w), at(HALL.u1, y, w));
    }
    for (let u = HALL.u0 + 0.1; u < HALL.u1; u += 1.5) for (let w = PAID + 0.1; w < HALL.w1; w += 1.5) inHall += hits(store, at(u, 7.01, w), at(u, 11.19, w));
    expect(inHall).toBe(0);
    // A walker in the hall is not in the shop, whose front stays drawn. One beside the hall on 2F still is.
    expect(scene.insideIllustrativeInterior!(at(25, Y.south, 140))).toBe(false);
    expect(scene.insideIllustrativeInterior!(new THREE.Vector3(80, 4.52, -290))).toBe(true);
    // 2F and 3F end in a wall before the hall; 1F and 4F still reach over the whole plan.
    for (const y of [4.52, 9.02]) {
      expect(hits(colliders, new THREE.Vector3(92, y + 3.5, -290), new THREE.Vector3(105, y + 3.5, -290))).toBeGreaterThan(0);
      expect(hits(floors, new THREE.Vector3(80, y + 0.5, -290), new THREE.Vector3(80, y - 0.5, -290))).toBeGreaterThan(0);
    }
    for (const y of [0.02, 13.52]) expect(hits(floors, new THREE.Vector3(108, y + 0.5, -290), new THREE.Vector3(108, y - 0.5, -290))).toBeGreaterThan(0);
    // The way in from the street.
    expect(hits(colliders, new THREE.Vector3(83.4, 1.2, -251.7), new THREE.Vector3(82.2, 1.2, -257.5))).toBe(0);
  });

  const inHall = (u: number, w: number): Spot => { const [x, z] = S.to(u, w); return { x, y: Y.south, z }; };

  it("has a row of ticket gates across the south hall that lets a walker through its open lanes only", () => {
    for (const u of [16, 25, 31]) for (const [a, b] of [[123, 112], [112, 123]] as const) {
      const end = follow([inHall(u, b)], inHall(u, a));
      expect(Math.abs(S.from(end.x, end.z)[1] - b)).toBeLessThan(0.2);
    }
    // A shut lane, the rails on both sides, the column and the office.
    for (const u of [14, 10, 34.4, 36.6, 40]) for (const from of [121, 114]) {
      const start = inHall(u, from), p = new THREE.Vector3(start.x, start.y, start.z);
      push(p, inHall(u, 235 - from), false);
      expect((S.from(p.x, p.z)[1] - 117.5) * Math.sign(from - 117.5), `u ${u} from w ${from}`).toBeGreaterThan(0.2);
    }
    // What stops the walker is drawn: a machine beside every lane, from the side.
    for (let u = 13; u <= 33; u++) {
      const a = inHall(u, 117.5), b = inHall(u + 1, 117.5);
      ray.set(new THREE.Vector3(a.x, Y.south + 0.5, a.z), new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize());
      ray.near = 0;
      ray.far = 0.6;
      expect(ray.intersectObject(drawing()!, true).length, `machine beside lane ${u}`).toBeGreaterThan(0);
    }
  });

  it("signs only what can be reached the way it points, or says that it is not open", () => {
    const rows = BOARDS.flatMap(b => [...b.front.map(row => ({ b, row, out: -1 })), ...b.back.map(row => ({ b, row, out: 1 }))]);
    expect(rows.length).toBeGreaterThan(4);
    for (const { b, row, out } of rows) {
      const name = `${row.en} at u ${b.u}, w ${b.w}`;
      if (!row.to) {
        expect(row.ja, name).toContain("準備中");
        expect(row.en, name).toContain("not open");
        expect(row.arrow, name).toBeUndefined();
        continue;
      }
      const from = inHall(b.u, b.w), to = typeof row.to === "string" ? spots.get(row.to)! : row.to;
      const path = both.route(S, from, to)!;
      expect(path, name).toBeTruthy();
      const end = path.at(-1)!;
      expect(Math.hypot(end.x - to.x, end.z - to.z), name).toBeLessThanOrEqual(1.5);
      expect(groundsBelow(to.x, to.y + 0.5, to.z, 1).some(y => Math.abs(y - to.y) < 0.05), name).toBe(true);
      // Where the way leads 40 m on, seen by someone who faces the board.
      let on = path[0]!, left = 40;
      for (const q of path.slice(1)) { const d = Math.hypot(q.x - on.x, q.z - on.z); on = q; if ((left -= d) <= 0) break; }
      const [u, w] = S.from(on.x, on.z), ahead = (w - b.w) * out, right = (u - b.u) * -out;
      expect(Math.abs(ahead) >= Math.abs(right) ? (ahead > 0 ? "↑" : "↓") : right > 0 ? "→" : "←", name).toBe(row.arrow);
    }
  });

  it("keeps the people in the south hall out of its walls, its gates and the way through", () => {
    const people = crowd(), ground = chunks[0]! as unknown as StationScene;
    expect(people.length).toBeGreaterThan(9);
    const ways = [[exit1, spots.get("south-meeting")!], [inHall(25, 123), inHall(25, 112)]].map(([a, b]) => both.route(S, a!, b!)!);
    const spotsOf = (p: (typeof people)[number]) => p.path ? Array.from({ length: Math.ceil(p.path.total / 0.25) }, (_, i) => {
      let left = i * 0.25;
      const { pts } = p.path!;
      for (let j = 1; j < pts.length; j++) {
        const a = pts[j - 1]!, b = pts[j]!, d = Math.hypot(b.x - a.x, b.z - a.z);
        if (left <= d) return { x: a.x + (b.x - a.x) * left / d, y: a.y, z: a.z + (b.z - a.z) * left / d };
        left -= d;
      }
      return pts[0]!;
    }) : [p];
    for (const person of people) for (const { x, y, z } of spotsOf(person)) {
      const p = new THREE.Vector3(x, y, z), name = S.from(x, z).map(v => v.toFixed(1)).join();
      expect(groundsBelow(x, y + 0.5, z, 1), name).toContainEqual(expect.closeTo(Y.south, 2));
      ground.carryWalker!(p, 0, false);
      expect(Math.hypot(p.x - x, p.z - z), name).toBeLessThan(0.02);
      if (person.path) continue;
      for (const way of ways) for (let i = 1; i < way.length; i++) {
        const a = way[i - 1]!, b = way[i]!, dx = b.x - a.x, dz = b.z - a.z, t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        if (Math.abs(a.y - y) < 1) expect(Math.hypot(a.x + dx * t - x, a.z + dz * t - z), name).toBeGreaterThan(1.2);
      }
    }
  });

  it("does not show the label of a place under the south hall through its floor", () => {
    const oedo = ctx.bundle.pois.find(p => p.category === "platform" && p.names.some(n => /大江戸/.test(n.text)))!;
    labels.push(label(oedo.id, "poi-label", "selected", "occluded"));
    const hidden = () => labels[0]!.classes.has("under-hall");
    const camera = new THREE.PerspectiveCamera(), look = (u: number, y: number, w: number) => { const [x, z] = S.to(u, w); camera.position.set(x, y, z); scene.update!(DT, 0, camera); };
    look(25, 9, 140);
    expect(hidden()).toBe(true);
    look(25, 2, 230);
    expect(hidden()).toBe(false);
    look(25, 9, 125);
    expect(hidden()).toBe(true);
  });

  it("keeps the Explorer's stairs down at Exit 1 open", () => {
    expect(groundsBelow(-59.6, 0.5, -209.1, 0.6).filter(y => Math.abs(y) < 0.05)).toEqual([]);
  });

  it("has paving where Grand's own exits go down, which this area does not have", () => {
    const wells = EXITS.map(e => S.to((e.u0 + e.u1) / 2, (EXIT_W.hole[0] + EXIT_W.hole[1]) / 2)).filter(([x, z]) => x < 30 && z < -420);
    expect(wells.length).toBeGreaterThan(0);
    for (const [x, z] of wells) {
      expect(groundsBelow(x, 0.5, z, 0.6).some(y => Math.abs(y) < 0.05)).toBe(true);
      ray.set(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0));
      ray.near = 0;
      ray.far = 1.1;
      expect(ray.intersectObject(drawing()!, true).length).toBeGreaterThan(0);
    }
  });

  it("does not move the walker off one of its own walls into the Explorer's", () => {
    // A 0.7 m gap between an area wall and an Explorer wall.
    const own = new Nav(), host = new Nav();
    own.wall([0, -2], [0, 2], 0, 3);
    host.wall([0.7, -2], [0.7, 2], 0, 3);
    const carried = (other?: Nav) => { const p = new THREE.Vector3(0.05, 0, 0); navGround(own, other).carryWalker!(p, DT, false); return p.x; };
    expect(carried(host)).toBeCloseTo(0.32); // Room for the walker on both sides.
    host.wall([0.5, -2], [0.5, 2], 0, 3);
    expect(carried(host)).toBeCloseTo(0.05);
    expect(carried()).toBeCloseTo(0.32);
  });

  it("draws the low tier in few, small batches", () => {
    const batches: number[] = [];
    drawing()!.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const g = o.geometry as THREE.BufferGeometry, n = (g.index ?? g.getAttribute("position")).count / 3;
      batches.push(n * (o instanceof THREE.InstancedMesh ? o.count : 1));
    });
    console.info("West street, low tier:", batches.length, "draws, largest", Math.max(...batches));
    expect(batches.length).toBeGreaterThan(4);
    expect(batches.length).toBeLessThanOrEqual(30);
    expect(Math.max(...batches)).toBeLessThanOrEqual(60_000);
  });

  it("leaves nothing drawn and gives the Explorer its paving back after three visits", async () => {
    const paving = scene.root.getObjectByName("surface-ground") as THREE.Mesh;
    const material = () => paving.material as THREE.Material;
    const near = new THREE.Vector3(exit1.x, exit1.y, exit1.z), far = new THREE.Vector3(2000, 0, 2000);
    for (let i = 0; i < 3; i++) {
      await visit(near);
      expect(material().clippingPlanes).toHaveLength(4);
      const live = new Set<THREE.EventDispatcher<{ dispose: object }>>();
      drawing()!.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        for (const thing of [o.geometry, ...[o.material].flat()] as THREE.EventDispatcher<{ dispose: object }>[]) {
          live.add(thing);
          thing.addEventListener("dispose", () => live.delete(thing));
        }
      });
      await visit(far);
      expect(drawing()).toBeUndefined();
      expect(live.size).toBe(0);
      expect(material().clippingPlanes).toBeNull();
    }
    expect(labels.some(l => l.classes.has("under-hall"))).toBe(false);
    expect(chunks).toHaveLength(mounted);
  }, 60_000);

  it("adds nothing to the station's navigation", () => {
    expect(graph(ctx.bundle)).toEqual(before);
    expect(graph(bundle)).toEqual(before);
  });
});
