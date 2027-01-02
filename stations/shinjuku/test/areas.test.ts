import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import type { StationBundle } from "@gteki/schema";
import { type Area, mountAreas } from "@gteki/scene-api/areas";
import { WALKER_BODY, type SceneContext, type StationScene } from "@gteki/scene-api";
import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bodyBlock, hitNormal, slideAlong } from "../../../apps/web/src/explorer/bodyCollision.ts";
import { currentBvh, prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castAll, type ExplorerTargets, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { acceptGround, resolveWalls, wallToRenderer, type Segment2 } from "../../../apps/web/src/explorer/walker.ts";
import { blocksFrom } from "../../../apps/web/src/grand/blocks.ts";
import { cityBlocks } from "../../../apps/web/src/grand/city.ts";
import { Kit, Signs, type Draw, type G } from "../../../apps/web/src/grand/kit.ts";
import { buildDepatoInterior } from "../../ikebukuro/scene/depato/interior.ts";
import { createSearchIndex } from "@gteki/search";
import { depatoPreviewBundle, layouts } from "../scene/depato.ts";
import { inside, Nav, type P2, type Spot } from "../../../apps/web/src/grand/nav.ts";
import { buildStreet, outward } from "../../../apps/web/src/grand/street.ts";
import polygonClipping from "polygon-clipping";
import { B1_GATES, buildNav, CORRIDOR, deckEdge, DECK, EXIT_W, EXITS, EXPLORER_SOUTH, FLIGHTS, GATES, HALL, ISLANDS, LOBBY, PASS, places, S, SOUTH_FRONT, storeDoors, TRACKS, WELL, WORKS, Y } from "../../../apps/web/src/grand/plan.ts";
import { southWalk } from "../../../apps/web/src/grand/southWalk.ts";
import { MOUTH_AT } from "../../../apps/web/src/explorer/southLink.ts";
import { currentFloorId } from "../../../apps/web/src/ui/minimapGeometry.ts";
import { floorDisplayName } from "@gteki/navigation";
import { movingSteps, previewBasement } from "../../../apps/web/src/grand/station.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import departments from "../data/department-stores.json" with { type: "json" };
import rollout from "../data/depato-rollout.json" with { type: "json" };
import surface from "../data/surface.json" with { type: "json" };
import eastDistrict from "../../../apps/web/src/grand/east-district.json" with { type: "json" };
import { DECK_RING, PAVED, STAIRS } from "../scene/areas/west-street.ts";
import { dressWestStreet, type DressMark, type WestStreetDress } from "../scene/areas/west-street-dress.ts";
import { assembleScene, previewBundle } from "../gteki/scene.ts";
import { attachDepatoPreview } from "../scene/depato.ts";
import { attachRailScene } from "../scene/rail-registry.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";
import { navGround } from "../scene/areas/nav-mesh.ts";
import { BOARDS, crowd, PAID } from "../scene/areas/south-hall.ts";

const DT = 1 / 60, WALK = 1.45 * DT;
/** Where the walker's middle stops at a wall: its 0.3 m body stays on this side. Most of these walls have no floor behind them, so "not past" alone would hold without the wall. */
const BODY = -0.25;
const spots = new Map(places(storeDoors(rollout.stores)).map(place => [place.id, place.at]));
const nav = new Nav();
const ray = new THREE.Raycaster();
/** Height of the east ramp of the Kōshū-kaidō deck at world x, z, on the plane of its two end points. */
function rampY(x: number, z: number): number {
  const [ax, az, ay] = DECK[6]!, [bx, bz, by] = DECK[7]!;
  const dx = bx - ax, dz = bz - az;
  return ay + (by - ay) * ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
}
let push = wallResolver([]);
let targets: ReturnType<typeof replayTargets>, scene: StationScene, bundle: StationBundle, before: ReturnType<typeof graph>;

// All probes in a short stretch of the walk share a search box. Only exclude a
// static mesh when none of its triangles can meet the box. Keep the original
// mesh order and let castAll check the live door layers on every ray.
function localTargets(objects: THREE.Object3D[]) {
  const box = new THREE.Box3(), end = new THREE.Vector3(), triangle = new THREE.Triangle();
  let local: THREE.Object3D[] = [];
  return (probe: THREE.Raycaster) => {
    const { origin } = probe.ray;
    probe.ray.at(probe.far, end);
    if (box.containsPoint(origin) && box.containsPoint(end)) return local;
    box.setFromPoints([origin, end]).expandByScalar(.8);
    local = objects.filter(object => {
      if (!(object instanceof THREE.Mesh) || object.raycast !== THREE.Mesh.prototype.raycast) return true;
      const tree = currentBvh(object.geometry);
      if (!tree) return true;
      const bounds = box.clone().applyMatrix4(object.matrixWorld.clone().invert()).expandByScalar(1e-6);
      const { min, max } = bounds, ids: number[] = [];
      tree.boxCandidates(min.x, min.y, min.z, max.x, max.y, max.z, ids);
      const vertex = (i: number) => object.geometry.index?.getX(i) ?? i;
      return ids.some(id => {
        triangle.setFromAttributeAndIndices(object.geometry.getAttribute("position"), vertex(id * 3), vertex(id * 3 + 1), vertex(id * 3 + 2));
        return bounds.intersectsTriangle(triangle);
      });
    });
    return local;
  };
}

function replayTargets(all: ExplorerTargets) {
  prepareRayTrees(all.camera);
  return { all, collider: localTargets(all.collider), ground: localTargets(all.ground) };
}

const digest = (items: readonly unknown[]) => `${items.length} ${createHash("sha256").update(JSON.stringify(items)).digest("hex").slice(0, 16)}`;
const graph = (b: StationBundle) => ({ nodes: digest(b.nodes), edges: digest(b.edges), places: digest(b.pois) });

// Index the first possible contact only. Once a push is possible, resolve
// against the entire ordered list, including walls beyond this cell.
function wallResolver(walls: Segment2[]) {
  const cells = new Map<string, Segment2[]>();
  const cell = (x: number) => Math.floor(x / 2);
  for (const w of walls) {
    for (let i = cell(Math.min(w.ax, w.bx) - .3); i <= cell(Math.max(w.ax, w.bx) + .3); i++)
      for (let j = cell(Math.min(w.az, w.bz) - .3); j <= cell(Math.max(w.az, w.bz) + .3); j++) {
        const key = `${i},${j}`, list = cells.get(key) ?? [];
        list.push(w);
        cells.set(key, list);
      }
  }
  return (x: number, z: number, y: number) => {
    const near = cells.get(`${cell(x)},${cell(z)}`);
    const contact = near?.some(w => w.yMax >= y + WALKER_BODY.bodyBottomM && w.yMin <= y + 1.7);
    return resolveWalls(x, z, .3, y, 1.7, contact ? walls : []);
  };
}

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
    mountChunk(chunk: Pick<StationScene, "walkable" | "colliders">) { targets = replayTargets(explorerTargets(chunk.walkable, chunk.colliders ?? [])); },
  } as unknown as SceneContext;
  scene = mountAreas(ctx, { root: new THREE.Group(), walkable: [], dispose() {} } as unknown as StationScene, [async () => area]);
  scene.approach!(new THREE.Vector3());
  await scene.railLoadingAt!(new THREE.Vector3());
}, 180_000);

const cast = (origin: THREE.Vector3, direction: THREE.Vector3, far: number) => {
  ray.set(origin, direction);
  ray.near = 0;
  ray.far = far;
  const hit = castAll(ray, targets.collider(ray))[0];
  return hit ? { distance: hit.distance, normal: hitNormal(hit, direction) } : null;
};
const groundsBelow = (x: number, y: number, z: number, drop: number) => {
  ray.set(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0));
  ray.near = 0;
  ray.far = drop;
  return castAll(ray, targets.ground(ray)).map(hit => hit.point.y);
};

/** One frame of the Explorer's stepWalk: the scene carries the walker, then the walker takes its own step. */
function step(p: THREE.Vector3, toward: { x: number; z: number }, guided = false): void {
  scene.carryWalker!(p, DT, guided);
  const d = Math.hypot(toward.x - p.x, toward.z - p.z), k = Math.min(WALK, d) / (d || 1);
  const pushed = push(p.x + (toward.x - p.x) * k, p.z + (toward.z - p.z) * k, p.y);
  let target = new THREE.Vector3(pushed.x, p.y, pushed.z);
  const block = bodyBlock(p, target, cast, 0.3);
  if (block) {
    const slid = slideAlong(p, target, block.normal);
    if (!slid) return;
    const along = push(slid.x, slid.z, p.y);
    target = new THREE.Vector3(along.x, p.y, along.z);
    if (bodyBlock(p, target, cast, 0.3)) return;
  }
  const ground = groundsBelow(target.x, p.y + 0.5, target.z, 1.45)[0] ?? null;
  if (acceptGround(p.y, ground)) p.set(target.x, THREE.MathUtils.damp(p.y, ground!, 18, DT), target.z);
}

function follow(path: readonly Spot[], from: Spot): THREE.Vector3 {
  const p = new THREE.Vector3(from.x, from.y, from.z);
  for (const q of path) {
    for (let i = 0, best = Infinity, at = 0; ; i++) {
      const left = Math.hypot(q.x - p.x, q.z - p.z);
      if (left <= 0.12) break;
      if (left < best - 0.01) { best = left; at = i; }
      if (i - at > 400) throw new Error(`stuck at ${S.from(p.x, p.z).map(v => v.toFixed(1))}, y ${p.y.toFixed(2)}`);
      step(p, q);
    }
  }
  return p;
}

const routes = [
  ...[1, 3, 5, 8, 10, 12, 14, 16].flatMap(n => [["east-plaza", `track-${n}`], [`track-${n}`, "south-gate"]]),
  ["south-b1", "south-meeting"], ["south-meeting", "west-gate"], ["east-plaza", "west-plaza"],
  ["passage", "door-lumine-2-shinjuku"], ["passage", "door-keio-shinjuku-b1"], ["east-plaza", "door-isetan-shinjuku-main"],
] as [string, string][];

// Room for a busy host only: walks of 4 s took 62 s on one. follow() itself throws when a walk stops advancing.
vi.setConfig({ testTimeout: 180_000 });

describe("a Grand area under the Explorer's walker", () => {
  it.each(routes.flatMap(([a, b]) => [[a, b], [b, a]]))("walks from %s to %s", (a, b) => {
    const from = spots.get(a)!, to = spots.get(b)!;
    const end = follow(nav.route(S, from, to)!.slice(1), from);
    expect(Math.hypot(end.x - to.x, end.z - to.z)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(end.y - to.y)).toBeLessThanOrEqual(0.05);
  });

  it.each(TRACKS.filter(t => t.dest).map(t => [t.no, t] as const))("lets the walker through track %i's door only while it is open", (_, t) => {
    const shut = nav.walls.filter(w => w.on && S.from(w.ax, w.az)[0] * t.side < t.u * t.side && Math.abs(S.from(w.ax, w.az)[0] - t.u) < 3);
    const door = shut[Math.floor(shut.length / 2)]!;
    const [edge, w] = S.from((door.ax + door.bx) / 2, (door.az + door.bz) / 2);
    // The guide is not pushed off walls, so there only the wall meshes stop it.
    const cross = (guided = false) => {
      const [x, z] = S.to(edge - t.side, w), [tx, tz] = S.to(t.u, w);
      const p = new THREE.Vector3(x, Y.platform, z);
      for (let i = 0; i < 180; i++) step(p, { x: tx, z: tz }, guided);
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
    for (let i = 0; i < 180; i++) step(p, { x: tx, z: tz }, who === "guide");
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
  /** Three seconds of walking straight at a point. */
  const pushToward = (p: THREE.Vector3, to: { x: number; z: number }, guided: boolean) => { for (let i = 0; i < 180; i++) step(p, to, guided); };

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
    const walls = scene.walls!.map(wallToRenderer);
    push = wallResolver(walls);
    buildNav(both, []);
    for (const w of walls) both.wall([w.ax, w.az], [w.bx, w.bz], w.yMin, w.yMax);
    scene.root.updateMatrixWorld(true);
    await visit(new THREE.Vector3(exit1.x, exit1.y, exit1.z));
    // Lumine 2 stands over the south hall and joins the walls once the walker nears its door.
    scene.approach!(new THREE.Vector3(83, 0.02, -253.64));
    await vi.waitFor(() => expect(scene.root.getObjectByName("depato-interior:lumine-2-shinjuku")).toBeDefined(), 20_000);
    mounted = chunks.length;
    targets = replayTargets(explorerTargets([...scene.walkable, ...chunks.flatMap(c => c.walkable)], [...scene.colliders ?? [], ...chunks.flatMap(c => c.colliders ?? [])]));
  }, 240_000);
  afterAll(() => { scene.dispose(); vi.unstubAllGlobals(); });

  /** The Explorer's recorded hall and its live collision: floors, walls and the gates the walker meets there. */
  const F = EXPLORER_SOUTH.frame;
  const inHall = (u: number, w: number): Spot => { const [x, z] = F.to(u, w); return { x, y: Y.south, z }; };
  let live: ReturnType<typeof southWalk>, hall: ReturnType<typeof southWalk>["nav"], hallGroup: THREE.Object3D;
  interface BoardFace { key: string; matrix: THREE.Matrix4; rows: { arrow?: string; ja: string }[] }
  const boards: BoardFace[] = [];
  beforeAll(() => {
    live = southWalk(0, true);
    hall = live.nav;
    const add = Signs.prototype.add;
    Signs.prototype.add = function (m, w, h, key, draw, o) {
      if (/^(transfer-|odakyu-|south-turn$)/.test(key)) {
        const words: string[] = [];
        draw(new Proxy({}, { get: (_t, call) => (s: string) => { if (call === "fillText") words.push(s); }, set: () => true }) as G, 1000, 1000 * h / w);
        const rows: { arrow?: string; ja: string }[] = [];
        let arrow: string | undefined;
        for (const s of words) {
          if (/^[←→↑↓]$/.test(s)) { arrow = s; continue; }
          if (!/[\u3040-\u30ff\u4e00-\u9faf]/.test(s)) continue;
          rows.push({ arrow, ja: s });
          arrow = undefined;
        }
        boards.push({ key, matrix: m.clone(), rows });
      }
      return add.call(this, m, w, h, key, draw, o);
    };
    try { hallGroup = live.build().group; } finally { Signs.prototype.add = add; }
    hallGroup.visible = true;
    hallGroup.updateMatrixWorld(true);
  });

  it("names the street and the South Gate hall at the hall front, not Lumine 2 3F", () => {
    const at = (u: number, w: number) => {
      const [x, z] = F.to(u, w);
      return floorDisplayName(bundle.floors.find(f => f.id === currentFloorId(bundle, Y.south, x, -z)), "ja");
    };
    expect(at(25, 168)).toBe("地上");
    expect(at(25, 140)).toBe("南口ホール");
  });

  /** The player's eye at (u, w) on the walk, looking in `dir` (+1 east, −1 west). */
  const eyeAt = (u: number, w: number, dir: number): THREE.PerspectiveCamera => {
    const run = EXPLORER_SOUTH.runs.find(r => u >= r.a && u <= r.b)!;
    const floor = run.low + (run.high - run.low) * (u - run.a) / (run.b - run.a);
    const camera = new THREE.PerspectiveCamera(60, 1280 / 720, 0.05, 400);
    const [x, z] = F.to(u, w), [lx, lz] = F.to(u + dir * 10, w);
    camera.position.set(x, floor + WALKER_BODY.eyeM, z);
    camera.lookAt(lx, floor + WALKER_BODY.eyeM, lz);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    return camera;
  };
  /** The passage boards facing a player, with the rows they show and their boxes on a 1280x720 screen. */
  const seen = (camera: THREE.PerspectiveCamera) => {
    const out: { face: BoardFace; rows: { arrow?: string; ja: string }[]; box: [number, number, number, number] }[] = [];
    for (const face of boards) {
      const center = new THREE.Vector3().setFromMatrixPosition(face.matrix);
      const normal = new THREE.Vector3(0, 0, 1).transformDirection(face.matrix);
      if (normal.dot(camera.position.clone().sub(center)) <= 0) continue;
      const corners = ([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const).map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(face.matrix));
      if (corners.some(v => v.clone().applyMatrix4(camera.matrixWorldInverse).z > -0.05)) continue;
      const ndc = corners.map(v => v.clone().project(camera));
      const xs = ndc.map(p => (p.x + 1) * 640), ys = ndc.map(p => (1 - p.y) * 360);
      const box: [number, number, number, number] = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys)), Math.min(1280, Math.max(...xs)), Math.min(720, Math.max(...ys))];
      if (box[2] <= box[0] || box[3] <= box[1]) continue;
      out.push({ face, rows: face.rows, box });
    }
    return out;
  };

  it("shows each passage board by itself from the hall end to the Odakyu front, and still signs the choices both ways", () => {
    for (const u of [8, 0, -6]) {
      const views = seen(eyeAt(u, 140, -1));
      for (let i = 0; i < views.length; i++) for (let j = i + 1; j < views.length; j++) {
        const a = views[i]!, b = views[j]!;
        const shared = a.rows.find(r => b.rows.some(s => s.ja === r.ja));
        if (!shared) continue;
        const ox = Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]);
        const oy = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]);
        expect(ox > 0 && oy > 0, `${a.face.key} and ${b.face.key} both read ${shared.ja} at u ${u}: ${ox.toFixed(0)}x${oy.toFixed(0)} px`).toBe(false);
      }
    }
    const has = (u: number, dir: number, ja: RegExp, arrow: string) =>
      seen(eyeAt(u, 140, dir)).some(v => v.rows.some(r => ja.test(r.ja) && r.arrow === arrow));
    // Walking west: straight on to Toei / Keio at the hall mouth and before the Odakyu opening, right to the Odakyu South Gate at the opening.
    expect(has(8, -1, /都営線・京王新線/, "↑"), "Toei / Keio at the hall end").toBe(true);
    expect(has(-6, -1, /都営線・京王新線/, "↑"), "Toei / Keio before the Odakyu front").toBe(true);
    expect(has(-6, -1, /小田急線 南口改札/, "→"), "Odakyu South Gate before the opening").toBe(true);
    // Walking east: left to the Odakyu South Gate, straight on to the JR South Gate from the top of the steps and past the opening.
    expect(has(-27, 1, /小田急線 南口改札/, "←"), "Odakyu South Gate from the west").toBe(true);
    expect(has(-27, 1, /JR.*南改札/, "↑"), "JR South Gate from the west").toBe(true);
    expect(has(-6, 1, /JR.*南改札/, "↑"), "JR South Gate past the opening").toBe(true);
  });

  it("finishes the wall beside the Odakyu front with the passage's own brick, band and skirting at the same heights", () => {
    const meshes: THREE.Mesh[] = [];
    hallGroup.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    const cast = (from: readonly [number, number, number], to: readonly [number, number, number]) => {
      const [fx, fz] = F.to(from[0], from[2]), [tx, tz] = F.to(to[0], to[2]);
      ray.set(new THREE.Vector3(fx, from[1], fz), new THREE.Vector3(tx - fx, to[1] - from[1], tz - fz).normalize());
      ray.near = 0;
      ray.far = 60;
      const hit = ray.intersectObjects(meshes, false)[0];
      expect(hit, `wall at u ${from[0]} w ${from[2]} y ${from[1].toFixed(2)}`).toBeDefined();
      const mesh = hit!.object as THREE.InstancedMesh;
      const color = new THREE.Color().fromBufferAttribute(mesh.instanceColor!, hit!.instanceId!);
      return "#" + color.getHexString();
    };
    // The passage's brick wall beside the Odakyu front, east of the opening.
    const passage = (h: number) => cast([5, Y.south + h, 140], [5, Y.south + h, 136]);
    expect(passage(0.17), "passage skirting").toBe("#565c5e");
    expect(passage(1.18), "passage band").toBe("#287881");
    expect(passage(0.6), "passage brick").toBe("#e3e4df");
    // Across the opening: its back wall and both returns show the same brick, skirting and band at the same heights.
    // [name, from u (or fixed u), from w (or fixed w), to u (returns) or to w (back wall)]
    const surfaces: readonly [string, number, number, number][] = [
      ["back wall west", -20, 130.8, 128.5],
      ["back wall middle", -15, 130.8, 128.5],
      ["back wall east", -10, 130.8, 128.5],
      ["west return", -20.5, 133, -24],
      ["east return", -8.5, 133, -5],
    ];
    for (const h of [0.1, 0.17, 0.25, 0.6, 1.1, 1.18, 1.26, 1.6, 2.5]) {
      for (const [name, a, b, c] of surfaces) {
        const along = name.includes("return");
        const y = Y.south + h;
        const hit = along ? cast([a, y, b], [c, y, b]) : cast([a, y, b], [a, y, c]);
        expect(hit, `${name} at ${h} m`).toBe(passage(h));
      }
    }
    // At both corners of the opening the band and skirting of the returns meet the passage wall at its face plane, with no stub past the brick.
    for (const h of [0.17, 1.18]) for (const u of [-21.98, -7.02]) {
      const y = Y.south + h, [fx, fz] = F.to(u, 138), [tx, tz] = F.to(u, 130);
      ray.set(new THREE.Vector3(fx, y, fz), new THREE.Vector3(tx - fx, 0, tz - fz).normalize());
      ray.near = 0; ray.far = 60;
      const hit = ray.intersectObjects(meshes, false)[0];
      expect(hit, `corner at u ${u} ${h} m`).toBeDefined();
      const mesh = hit!.object as THREE.InstancedMesh;
      const colour = "#" + new THREE.Color().fromBufferAttribute(mesh.instanceColor!, hit!.instanceId!).getHexString();
      const [, w] = F.from(hit!.point.x, hit!.point.z);
      expect(colour, `corner at u ${u} ${h} m`).toBe(passage(h));
      expect(w, `corner face at u ${u} ${h} m`).toBeCloseTo(137, 1);
    }
  });

  it("walks from Exit 1 to west-plaza and back", () => {
    const there = spots.get("west-plaza")!, metres = 243;
    for (const [from, to] of [[exit1, there], [there, exit1]] as const) {
      const path = [...both.route(S, from, to)!, to]; // The planner stops up to two cells short.
      const length = path.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - path[i]!.x, q.y - path[i]!.y, q.z - path[i]!.z), 0);
      expect(Math.abs(length / metres - 1)).toBeLessThanOrEqual(0.05);
      const end = follow(path.slice(1), from);
      expect(Math.hypot(end.x - to.x, end.z - to.z)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(end.y - to.y)).toBeLessThanOrEqual(0.05);
    }
  }, 120_000);

  it("walks from Exit 1 to the south hall's front on the deck and back", () => {
    // On the deck before the askew front, inside the area's floor over the front.
    const there = inHall(25, 160);
    for (const [from, to] of [[exit1, there], [there, exit1]] as const) {
      const path = [...both.route(S, from, to)!, to];
      const end = follow(path.slice(1), from);
      expect(Math.hypot(end.x - to.x, end.z - to.z)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(end.y - to.y)).toBeLessThanOrEqual(0.05);
    }
  }, 120_000);

  type Leg = ReturnType<ReturnType<typeof southWalk>["build"]>;
  const spotOf = (p: { x: number; y: number; z: number }): Spot => ({ x: p.x, y: p.z, z: -p.y });
  /**
   * The Explorer's walk with the live hall: the passage's own motion inside it (southWalk leg.move), the Explorer's ground
   * and walls outside it. Throws on a stuck step or a fall below `low`.
   */
  function walkLeg(leg: Leg, from: Spot, to: Spot, low = -Infinity): THREE.Vector3 {
    const p = new THREE.Vector3(from.x, from.y, from.z);
    const total = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.08) + 80;
    for (let i = 0; i < total; i++) {
      leg.update(p, 0, undefined);
      const dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz), at = F.from(p.x, p.z).map(v => v.toFixed(1));
      if (d < 0.12) break;
      expect(p.y, `fell at ${at}`).toBeGreaterThan(low);
      if (leg.move(p, dx / d * 0.08, dz / d * 0.08, 0)) { expect(p.y, `fell at ${at}`).toBeGreaterThan(low); continue; }
      const was = `${p.x},${p.z}`;
      step(p, to);
      if (`${p.x},${p.z}` === was) throw new Error(`stuck at ${at}, y ${p.y.toFixed(2)}, inside ${leg.inside}`);
    }
    leg.update(p, 0, undefined);
    expect(Math.hypot(to.x - p.x, to.z - p.z)).toBeLessThanOrEqual(0.2);
    expect(Math.abs(to.y - p.y)).toBeLessThanOrEqual(0.05);
    return p;
  }

  it("walks from the street into the south hall and back out to the street", () => {
    const leg = live.build(), street = inHall(25, 160), inside = inHall(25, 140);
    try {
      let p = walkLeg(leg, street, inside, 6.8);
      expect(leg.inside).toBe(true);
      expect(hall.at(p.x, p.z, p.y)?.y).toBeCloseTo(Y.south, 2);
      p = walkLeg(leg, inside, street, 6.8);
      expect(leg.inside).toBe(false);
      expect(groundsBelow(p.x, p.y + 0.5, p.z, 1)).toContainEqual(expect.closeTo(Y.south, 1));
    } finally { leg.dispose(); }
  });

  it("walks from the street through the hall to platform 14 and back to the street", () => {
    const leg = live.build(), street = inHall(25, 160);
    const stops: Spot[] = [inHall(25, 139), ...live.platform(14).points.map(spotOf)];
    try {
      let p = walkLeg(leg, street, stops[0]!, 6.8);
      expect(leg.inside).toBe(true);
      for (let i = 1; i < stops.length; i++) p = walkLeg(leg, stops[i - 1]!, stops[i]!, 1.0);
      expect(leg.boarding(p)).toBe(14);
      for (let i = stops.length - 2; i >= 0; i--) p = walkLeg(leg, stops[i + 1]!, stops[i]!, 1.0);
      p = walkLeg(leg, stops[0]!, street, 6.8);
      expect(leg.inside).toBe(false);
    } finally { leg.dispose(); }
  });

  it("walks from the street through the hall to B1 and back", () => {
    const leg = live.build(), street = inHall(25, 160);
    const [mx, mz] = S.to(MOUTH_AT.u, MOUTH_AT.w + 1), b1 = { x: mx, y: EXPLORER_SOUTH.b1, z: mz };
    const stops: Spot[] = [inHall(25, 139), ...live.points.slice(0, -2).reverse().map(spotOf), b1];
    try {
      let p = walkLeg(leg, street, stops[0]!, 6.8);
      expect(leg.inside).toBe(true);
      for (let i = 1; i < stops.length; i++) {
        p = walkLeg(leg, stops[i - 1]!, stops[i]!, EXPLORER_SOUTH.b1 - 0.2);
        if (i === stops.length - 1) expect(leg.inside).toBe(false);
      }
      expect(p.y).toBeCloseTo(EXPLORER_SOUTH.b1, 2);
      for (let i = stops.length - 2; i >= 0; i--) p = walkLeg(leg, stops[i + 1]!, stops[i]!, EXPLORER_SOUTH.b1 - 0.2);
      p = walkLeg(leg, stops[0]!, street, 6.8);
      expect(leg.inside).toBe(false);
    } finally { leg.dispose(); }
  });

  it("opens Lumine 2 for the south hall and keeps the rest of it", () => {
    const lumine = scene.root.getObjectByName("depato-interior:lumine-2-shinjuku")!;
    const colliders = chunks[1]!.colliders!, floors = chunks[1]!.walkable;
    const hits = (meshes: THREE.Object3D[], from: THREE.Vector3, to: THREE.Vector3) => {
      ray.set(from, to.clone().sub(from).normalize());
      ray.near = 0;
      ray.far = from.distanceTo(to);
      return ray.intersectObjects(meshes, true).length;
    };
    const at = (u: number, y: number, w: number) => { const [x, z] = F.to(u, w); return new THREE.Vector3(x, y, z); };
    // Nothing of the store stands in the live hall, its gates or the paid concourse: along, across and ceiling to floor.
    const store = [lumine, ...colliders, ...floors];
    let inHall = 0;
    for (const y of [7.1, 8.2, 9.02, 10, 11.1]) {
      for (let u = HALL.u0 + 0.1; u < HALL.u1 - 0.1; u += 1.5) inHall += hits(store, at(u, y, HALL.w0), at(u, y, SOUTH_FRONT(u) - 0.1));
      for (let w = HALL.w0 + 0.1; w < 157; w += 1.5) inHall += hits(store, at(HALL.u0, y, w), at(HALL.u1, y, w));
      for (let u = -1.5; u < 81.5; u += 1.5) inHall += hits(store, at(u, y, 77.5), at(u, y, 115.5));
      for (let w = 77.5; w < 115.5; w += 1.5) inHall += hits(store, at(-1.5, y, w), at(81.5, y, w));
    }
    for (let u = HALL.u0 + 0.1; u < HALL.u1 - 0.1; u += 1.5) for (let w = HALL.w0 + 0.1; w < SOUTH_FRONT(u) - 0.1; w += 1.5) inHall += hits(store, at(u, 7.01, w), at(u, 11.19, w));
    for (let u = -1.5; u < 81.5; u += 1.5) for (let w = 77.5; w < 115.5; w += 1.5) inHall += hits(store, at(u, 7.01, w), at(u, 11.19, w));
    expect(inHall).toBe(0);
    // A walker in the hall is not in the shop, whose front stays drawn. One in the wing left to 2F and 3F still is.
    expect(scene.insideIllustrativeInterior!(at(25, Y.south, 140))).toBe(false);
    expect(scene.insideIllustrativeInterior!(at(50, 4.52, 140))).toBe(true);
    // 2F and 3F end in a wall before the hall and have no floor there; 1F and 4F still reach over the whole plan.
    for (const y of [4.52, 9.02]) {
      expect(hits(colliders, at(41, y + 3.5, 130), at(45, y + 3.5, 130))).toBeGreaterThan(0);
      expect(hits(floors, at(30, y + 0.5, 138), at(30, y - 0.5, 138))).toBe(0);
      expect(hits(floors, at(50, y + 0.5, 140), at(50, y - 0.5, 140))).toBeGreaterThan(0);
    }
    for (const y of [0.02, 13.52]) expect(hits(floors, at(30, y + 0.5, 138), at(30, y - 0.5, 138))).toBeGreaterThan(0);
    // The way in from the street.
    expect(hits(colliders, new THREE.Vector3(83.4, 1.2, -251.7), new THREE.Vector3(82.2, 1.2, -257.5))).toBe(0);
  });

  it("names any Lumine 2 shop on 2F or 3F with no 3D bay on the smaller floor and keeps it in the directory and search data", () => {
    const plan = layouts.find(l => l.input.store.id === "lumine-2-shinjuku")!;
    const floors = plan.input.store.floors as { level: string; tenants: { ja: string }[] }[];
    const loaded = loadShinjukuBundle();
    const interior = buildDepatoInterior({ THREE, bundle: depatoPreviewBundle(loaded.bundle),
      enuToRenderer: ({ x, y, z }: { x: number; y: number; z: number }) => [x, z, -y], quality: "low" } as SceneContext, plan);
    try {
      const { level, point: [x, z] } = plan.input.entrances[0]!;
      interior.setAvatar({ x, y: plan.height(level), z });
      interior.update(new THREE.PerspectiveCamera());
      const capacity = interior.root.userData.depato.capacity as { level: string; gap: number; reason: string }[];
      const directory = readFileSync(new URL("../data/depato-tenants/lumine-2-shinjuku.tsv", import.meta.url), "utf8")
        .split(/\r?\n/).map(line => line.split("\t"));
      const search = createSearchIndex(loaded.bundle).search;
      const noBay: { level: string; name: string }[] = [];
      for (const level of ["2F", "3F"]) {
        const tenants = floors.find(f => f.level === level)!.tenants;
        const signed = new Set<number>();
        interior.root.traverse(object => {
          if (!(object instanceof THREE.Mesh) || object.name !== `retail-tenant-signs-${level}`) return;
          const count = (object.geometry.getAttribute("position") as THREE.BufferAttribute).count;
          for (let i = 0; i < count; i += 6) signed.add(object.userData.listings[i / 6]);
        });
        expect(capacity.find(c => c.level === level)!.gap, level).toBe(0);
        expect(capacity.find(c => c.level === level)!.reason, level).toBe("");
        tenants.forEach((tenant, i) => { if (!signed.has(i)) noBay.push({ level, name: tenant.ja }); });
      }
      for (const { level, name } of noBay) {
        expect(directory.some(row => row[0] === level && row[1] === name), `${level} ${name} directory`).toBe(true);
        expect(search(name).length, `${level} ${name} search`).toBeGreaterThan(0);
      }
      expect(noBay).toEqual([]);
    } finally { interior.dispose(); }
  });

  it("has a row of ticket gates across the south hall that lets a walker through its open lanes only", () => {
    const walk = (from: Spot, to: Spot, steps = 200) => {
      const p = { ...from };
      for (let i = 0; i < steps; i++) {
        const dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz);
        if (d < 0.08) break;
        hall.move(p, dx / d * 0.08, dz / d * 0.08);
      }
      return F.from(p.x, p.z);
    };
    for (const u of [16, 25, 31]) for (const [a, b] of [[123, 112], [112, 123]] as const) {
      const [uEnd, wEnd] = walk(inHall(u, a), inHall(u, b));
      expect(Math.abs(uEnd - u), `lane ${u}`).toBeLessThan(0.1);
      expect(Math.abs(wEnd - b), `lane ${u}`).toBeLessThan(0.2);
    }
    // Machine centres and the bay's ends stop the walker from both sides of the gate line.
    for (const u of [10.5, 14.5, 25.5, 39.5]) for (const from of [121, 114]) {
      const [, w] = walk(inHall(u, from), inHall(u, 235 - from));
      expect((w - 117.5) * Math.sign(from - 117.5), `u ${u} from w ${from}`).toBeGreaterThan(0.2);
    }
    for (const u of [9.5, 40.5]) for (const from of [121, 114]) {
      const [, w] = walk(inHall(u, from), inHall(u, 235 - from));
      expect((w - 119) * Math.sign(from - 119), `u ${u} from w ${from}`).toBeGreaterThan(0.2);
    }
    // What stops the walker is drawn: a machine beside every lane, from the side.
    for (let u = 13; u <= 33; u++) {
      const a = inHall(u, 117.5), b = inHall(u + 1, 117.5);
      ray.set(new THREE.Vector3(a.x, Y.south + 0.5, a.z), new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize());
      ray.near = 0;
      ray.far = 0.6;
      expect(ray.intersectObject(hallGroup, true).length, `machine beside lane ${u}`).toBeGreaterThan(0);
    }
  });

  it("signs only what can be reached the way it points, or says that it is not open", () => {
    const rows = BOARDS.flatMap(b => [...b.front.map(row => ({ b, row, out: -1 })), ...b.back.map(row => ({ b, row, out: 1 }))]);
    expect(rows.length).toBeGreaterThan(4);
    // No board in the one hall says a way or a platform is closed.
    expect(rows.filter(({ row }) => row.ja.includes("準備中") || row.en.includes("not open"))).toHaveLength(0);
    // The live hall's own front; the area's floor carries the walker across the askew wall onto the deck beyond.
    const mouth = inHall(25, 157), deck = inHall(25, 161);
    for (const { b, row, out } of rows) {
      const name = `${row.en} at u ${b.u}, w ${b.w}`;
      if (!row.to) {
        expect(row.ja, name).toContain("準備中");
        expect(row.en, name).toContain("not open");
        expect(row.arrow, name).toBeUndefined();
        continue;
      }
      const from = inHall(b.u, b.w), to = typeof row.to === "string" ? spots.get(row.to)! : row.to;
      const inside = hall.at(to.x, to.z, to.y) !== null;
      let path: Spot[];
      if (inside) path = hall.route(F, from, to) ?? [];
      else {
        const out = hall.route(F, from, mouth), rest = both.route(S, deck, to);
        expect(out, name).toBeTruthy();
        expect(rest, name).toBeTruthy();
        path = [...out!, deck, ...rest!];
      }
      expect(path.length, name).toBeGreaterThan(0);
      const end = path.at(-1)!;
      expect(Math.hypot(end.x - to.x, end.z - to.z), name).toBeLessThanOrEqual(1.5);
      if (inside) expect(hall.at(to.x, to.z, to.y)?.y, name).toBeCloseTo(to.y, 2);
      else expect(groundsBelow(to.x, to.y + 0.5, to.z, 1).some(y => Math.abs(y - to.y) < 0.05), name).toBe(true);
      // Where the way leads 40 m on, or as far as it goes, in the hall's frame, seen by someone who faces the board.
      let on = path[0]!, left = 40;
      for (const q of path.slice(1)) { const d = Math.hypot(q.x - on.x, q.z - on.z); on = q; if ((left -= d) <= 0) break; }
      const [u, w] = F.from(on.x, on.z), ahead = (w - b.w) * out, right = (u - b.u) * -out;
      expect(Math.abs(ahead) >= Math.abs(right) ? (ahead > 0 ? "↑" : "↓") : right > 0 ? "→" : "←", name).toBe(row.arrow);
    }
  });

  it("keeps the people in the south hall out of its walls, its gates and the way through", () => {
    const people = crowd();
    expect(people.length).toBeGreaterThan(9);
    const ways = [both.route(S, exit1, inHall(25, 160))!, hall.route(F, inHall(25, 152), inHall(25, 100))!];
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
      const name = `${F.from(x, z).map(v => v.toFixed(1)).join()}, y ${y.toFixed(1)}`;
      expect(y, name).toBeCloseTo(Y.south, 2);
      expect(hall.at(x, z, y)?.y, name).toBeCloseTo(Y.south, 2);
      expect(hall.clear(x, z, Y.south), name).toBe(true);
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
    const camera = new THREE.PerspectiveCamera(), look = (u: number, y: number, w: number) => { const [x, z] = F.to(u, w); camera.position.set(x, y, z); scene.update!(DT, 0, camera); };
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

  it("leaves the West Exit's stairs to JR B1 open, with paving on both sides", () => {
    const west = EXITS.find(e => e.id === "west")!, u = (west.u0 + west.u1) / 2, [w0, w1] = EXIT_W.hole;
    for (const [w, paved] of [[w0 - 1.5, true], [(w0 + w1) / 2, false], [w1 + 1.5, true]] as const) {
      const [x, z] = S.to(u, w);
      expect(groundsBelow(x, 0.5, z, 0.6).some(y => Math.abs(y) < 0.05), `ground at w ${w}`).toBe(paved);
      ray.set(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0));
      ray.near = 0;
      ray.far = 1.1;
      expect(ray.intersectObject(drawing()!, true).length > 0, `drawing at w ${w}`).toBe(paved);
    }
  });

  it("does not move the walker off one of its own walls into the Explorer's", () => {
    // A 0.7 m gap between an area wall and an Explorer wall.
    const own = new Nav(), host = new Nav();
    own.wall([0, -2], [0, 2], 0, 3);
    host.wall([0.7, -2], [0.7, 2], 0, 3);
    const carried = (other?: Nav) => { const p = new THREE.Vector3(0.05, 0, 0); navGround(own, undefined, other).carryWalker!(p, DT, false); return p.x; };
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

  it("marks the west streets with illustrative kerbs, lane lines, a crossing and a guard rail clear of the walks", () => {
    const root = drawing()!, dress = root.userData.westStreetDress as WestStreetDress;
    expect(dress).toBeDefined();
    const of = (kind: DressMark["kind"]) => dress.marks.filter(m => m.kind === kind);
    expect(of("kerb").length).toBeGreaterThan(50);
    expect(of("edge").length).toBeGreaterThan(20);
    expect(of("dash").length).toBeGreaterThan(20);
    expect(of("stripe").length).toBeGreaterThanOrEqual(3);
    expect(dress.rails.length).toBeGreaterThanOrEqual(2);

    // Drawn into the kit's instanced batches, in the dress's own colours.
    const drawn = new Set<THREE.Mesh>();
    const lit = (hex: number) => {
      const ref = new THREE.Color(hex); let n = 0;
      root.traverse(o => {
        if (!(o instanceof THREE.InstancedMesh) || !o.instanceColor) return;
        const c = o.instanceColor;
        for (let i = 0; i < o.count; i++) {
          const col = new THREE.Color().setRGB(c.getX(i), c.getY(i), c.getZ(i));
          if (Math.abs(col.r - ref.r) < 0.02 && Math.abs(col.g - ref.g) < 0.02 && Math.abs(col.b - ref.b) < 0.02) { n++; drawn.add(o); }
        }
      });
      return n;
    };
    const KERB = 0xaba79f, LINE = 0xd6d4cc, DARK = 0x21313b, GOLD = 0xe9ad36, STEEL = 0xb4bec3, PANEL = 0x536178;
    const posts = dress.rails.reduce((s, r) => s + r.posts + 1, 0), panels = dress.rails.reduce((s, r) => s + r.posts, 0);
    expect(lit(KERB)).toBeGreaterThanOrEqual(of("kerb").length);
    expect(lit(LINE)).toBeGreaterThanOrEqual(of("edge").length + of("dash").length + of("stripe").length);
    expect(lit(DARK)).toBeGreaterThanOrEqual(posts);
    expect(lit(GOLD)).toBeGreaterThanOrEqual(posts);
    expect(lit(STEEL)).toBeGreaterThanOrEqual(dress.rails.length);
    expect(lit(PANEL)).toBeGreaterThanOrEqual(panels);
    expect(drawn.size).toBeLessThanOrEqual(6); // at most six extra draw calls

    // Wide roads carry lanes out to the middle, not only beside the kerb.
    const fromKerb = (m: DressMark) => Math.min(...of("kerb").map(q => {
      const x = (m.a[0] + m.b[0]) / 2, z = (m.a[1] + m.b[1]) / 2, dx = q.b[0] - q.a[0], dz = q.b[1] - q.a[1];
      const t = Math.max(0, Math.min(1, ((x - q.a[0]) * dx + (z - q.a[1]) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - q.a[0] - dx * t, z - q.a[1] - dz * t);
    }));
    expect(of("dash").filter(m => fromKerb(m) > 6).length).toBeGreaterThan(20);

    // None of it lies in a building, a stair opening, the works, the deck or its ramp, or outside the paving.
    const blocks = blocksFrom(departments.buildings, surface.buildings, [], [], []);
    const holes = [CORRIDOR, DECK_RING, ...STAIRS];
    const blocked = (x: number, z: number) => !inside(PAVED, x, z) || holes.some(h => inside(h, x, z)) || blocks.some(b => inside(b.ring, x, z)) || inside(WORKS, x, z);
    const across = (m: { a: P2; b: P2; width: number }) => {
      const dx = m.b[0] - m.a[0], dz = m.b[1] - m.a[1], l = Math.hypot(dx, dz) || 1;
      return [-m.width / 2, 0, m.width / 2].flatMap(off => Array.from({ length: 11 }, (_, i) => {
        const t = i / 10;
        return [m.a[0] + dx * t - dz / l * off, m.a[1] + dz * t + dx / l * off] as P2;
      }));
    };
    for (const m of dress.marks) for (const [x, z] of across(m)) expect(blocked(x, z), `${m.kind} at ${x.toFixed(1)},${z.toFixed(1)}`).toBe(false);
    for (const r of dress.rails) for (const [x, z] of across(r)) expect(blocked(x, z), `rail at ${x.toFixed(1)},${z.toFixed(1)}`).toBe(false);

    // No rail or kerb crosses an existing walking route, and the rail keeps clear of every route.
    const there = spots.get("west-plaza")!, front = inHall(25, 160);
    const pairs: [Spot, Spot][] = [[exit1, there], [there, exit1], [exit1, front], [front, exit1]];
    const routes = pairs.map(([a, b]) => [...both.route(S, a, b)!, b].map(p => [p.x, p.z] as P2));
    const segs = routes.flatMap(r => r.slice(1).map((q, i) => [r[i]!, q] as const));
    const dseg = (x: number, z: number, c: P2, e: P2) => {
      const dx = e[0] - c[0], dz = e[1] - c[1], dd = dx * dx + dz * dz, t = dd ? Math.max(0, Math.min(1, ((x - c[0]) * dx + (z - c[1]) * dz) / dd)) : 0;
      return Math.hypot(x - c[0] - dx * t, z - c[1] - dz * t);
    };
    const crosses = (a: P2, b: P2, c: P2, e: P2) => {
      const d1 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), d2 = (b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]);
      const d3 = (e[0] - c[0]) * (a[1] - c[1]) - (e[1] - c[1]) * (a[0] - c[0]), d4 = (e[0] - c[0]) * (b[1] - c[1]) - (e[1] - c[1]) * (b[0] - c[0]);
      return d1 * d2 < 0 && d3 * d4 < 0;
    };
    const solid: { kind: string; a: P2; b: P2 }[] = [...of("kerb"), ...dress.rails.map(r => ({ kind: "rail", a: r.a, b: r.b }))];
    for (const m of solid) for (const [c, e] of segs) {
      const [au, aw] = S.from(m.a[0], m.a[1]), [bu, bw] = S.from(m.b[0], m.b[1]);
      const [cu, cw] = S.from(c[0], c[1]), [eu, ew] = S.from(e[0], e[1]);
      expect(crosses(m.a, m.b, c, e), `${m.kind} S(${au.toFixed(1)},${aw.toFixed(1)})->S(${bu.toFixed(1)},${bw.toFixed(1)}) crosses walk S(${cu.toFixed(1)},${cw.toFixed(1)})->S(${eu.toFixed(1)},${ew.toFixed(1)})`).toBe(false);
    }
    for (const r of dress.rails) for (const [x, z] of across(r)) for (const [c, e] of segs) expect(dseg(x, z, c, e), "rail near a walk").toBeGreaterThanOrEqual(0.3);
  });

  it("makes the Exit 1 walking side legible in the first metres and keeps the opening clear", () => {
    const root = drawing()!, dress = root.userData.westStreetDress as WestStreetDress;
    const exitNode = S.from(-59.9, -211.96), [, ew] = exitNode, [, nw] = exitNode;
    const along = (m: DressMark, n = 21) => Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1);
      return S.from(m.a[0] + (m.b[0] - m.a[0]) * t, m.a[1] + (m.b[1] - m.a[1]) * t);
    });
    const of = (kind: DressMark["kind"]) => dress.marks.filter(m => m.kind === kind);
    const samples = dress.marks.flatMap(m => along(m, 5).flatMap(([u, w]) => [-m.width / 2, 0, m.width / 2].map(off => S.to(u + off, w))));
    const nearKerb = of("kerb").map(m => along(m)).find(pts => pts.some(([u, w]) => w <= ew && w >= ew - 7.5 && u > -149 && u < -146.5));
    expect(nearKerb, "kerb along the Exit 1 walking side within 7.5 m").toBeDefined();
    const ku = nearKerb!.reduce((s, p) => s + p[0], 0) / nearKerb!.length;
    const edgeAhead = (w0: number) => of("edge").map(m => along(m)).some(pts => pts.some(([u, w]) => w <= w0 && w >= w0 - 7.5 && u - ku > 0.35 && u - ku < 0.65));
    expect(edgeAhead(ew), "white edge line on the road side within 7.5 m of Exit 1").toBe(true);
    const p2 = S.from(-61.6, -249.4), [, w2] = p2;
    expect(of("kerb").map(m => along(m)).some(pts => pts.some(([u, w]) => w <= w2 && w >= w2 - 7.5 && Math.abs(u - ku) < 0.4)), "kerb at the second route point").toBe(true);
    expect(edgeAhead(w2), "edge line at the second route point").toBe(true);
    const pave = of("pave").map(m => along(m));
    expect(pave.some(pts => pts.some(([u, w]) => w <= nw + 0.1 && w >= nw - 1.2 && u > -160 && u < -148)), "paving from the Exit 1 mouth").toBe(true);
    // Drawn, not just counted: kerb cap, its darker face, the white edge line and the paving are all hit by rays.
    const meshes: THREE.Mesh[] = [];
    root.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    const shot = (x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number) => {
      ray.set(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, dy, dz).normalize());
      ray.near = 0; ray.far = far;
      const hit = ray.intersectObjects(meshes, false)[0];
      if (!hit) return null;
      const mesh = hit.object as THREE.InstancedMesh;
      const col = mesh.instanceColor && hit.instanceId != null ? new THREE.Color().fromBufferAttribute(mesh.instanceColor, hit.instanceId) : null;
      return { y: hit.point.y, hex: col?.getHexString() ?? "" };
    };
    const wAt = ew - 3.5, [kx, kz] = S.to(ku, wAt), [rx, rz] = S.to(ku + 1, wAt);
    const cap = shot(kx, 0.5, kz, 0, -1, 0, 0.8);
    expect(cap?.hex, "lit kerb top").toBe("aba79f");
    const face = shot(rx, 0.06, rz, kx - rx, 0, kz - rz, 2);
    expect(face?.hex, "darker kerb face").toBe("6f6b63");
    const lum = (hex: string) => { const c = new THREE.Color(`#${hex}`); return c.r + c.g + c.b; };
    expect(lum(face!.hex), "kerb face darker than its top").toBeLessThan(lum(cap!.hex));
    const [ex, ez] = S.to(ku + 0.5, wAt);
    expect(shot(ex, 0.5, ez, 0, -1, 0, 0.8)?.hex, "white edge stripe on the carriageway").toBe("d6d4cc");
    const [px, pz] = S.to(-154.5, wAt);
    expect(["b8b0a1", "a39b8c"], "paved walking strip").toContain(shot(px, 0.5, pz, 0, -1, 0, 0.8)?.hex);
    // The stair opening and the crossing where the return walk meets the kerb line stay clear.
    const hole = STAIRS[0]!;
    expect(samples.some(([x, z]) => inside(hole, x, z)), "dress marks inside the Exit 1 stair opening").toBe(false);
    const holeMinW = Math.min(...hole.map(p => S.from(p[0], p[1])[1]));
    expect(Math.max(...pave.map(pts => Math.max(...pts.map(([, w]) => w)))), "paving past the stair mouth").toBeLessThanOrEqual(holeMinW - 0.1);
    const there = spots.get("west-plaza")!;
    const back = [...both.route(S, there, exit1)!, exit1].map(p => S.from(p.x, p.z));
    let crossW: number | null = null;
    for (let i = 1; i < back.length; i++) {
      const [u0, w0] = back[i - 1]!, [u1, w1] = back[i]!;
      if ((u0 - ku) * (u1 - ku) <= 0 && u0 !== u1) { crossW = w0 + (w1 - w0) * (ku - u0) / (u1 - u0); break; }
    }
    expect(crossW, "return walk crosses the kerb line").not.toBeNull();
    for (const pts of of("kerb").concat(of("taper")).map(m => along(m))) {
      expect(pts.some(([u, w]) => Math.abs(u - ku) < 0.6 && Math.abs(w - crossW!) < 0.5), "kerb across the return walk").toBe(false);
    }
  });

  it("ramps each end of the walking-side kerb linearly down to the paving and keeps the level opening clear", () => {
    const root = drawing()!, dress = root.userData.westStreetDress as WestStreetDress;
    const tapers = dress.marks.filter(m => m.kind === "taper"), kerbs = dress.marks.filter(m => m.kind === "kerb");
    expect(tapers.length, "walking-side kerb tapers").toBe(4);
    const taperMesh = root.getObjectByName("west-street-kerb-taper") as THREE.Mesh;
    expect(taperMesh, "taper mesh").toBeDefined();
    const over = (x: number, z: number) => {
      ray.set(new THREE.Vector3(x, 0.5, z), new THREE.Vector3(0, -1, 0));
      ray.near = 0; ray.far = 0.6;
      return ray.intersectObject(taperMesh, false)[0];
    };
    const TOP0 = 0.018, TOP1 = 0.13;
    for (const m of tapers) {
      const dx = m.b[0] - m.a[0], dz = m.b[1] - m.a[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l;
      expect(l, "taper length").toBeCloseTo(1, 3);
      for (const t of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        const expected = TOP0 + (TOP1 - TOP0) * t;
        for (const off of [-(m.width / 2 - 0.01), 0, m.width / 2 - 0.01]) {
          const hit = over(m.a[0] + dx * t + nx * off, m.a[1] + dz * t + nz * off);
          expect(hit, `taper top at t ${t}, offset ${off}`).toBeDefined();
          expect(hit!.point.y, `taper top at t ${t}, offset ${off}`).toBeCloseTo(expected, 3);
        }
      }
      // Top and side share the full width: no lip, and the side face stands directly under the top's edge.
      const t = 0.5, y = TOP0 + (TOP1 - TOP0) * t, cx = m.a[0] + dx * t, cz = m.a[1] + dz * t;
      for (const sgn of [-1, 1]) {
        ray.set(new THREE.Vector3(cx + nx * sgn * 0.6, y - 0.01, cz + nz * sgn * 0.6), new THREE.Vector3(-nx * sgn, 0, -nz * sgn));
        ray.near = 0; ray.far = 1.2;
        const side = ray.intersectObject(taperMesh, false)[0];
        expect(side, `taper side at ${sgn}`).toBeDefined();
        expect(Math.hypot(side!.point.x - cx, side!.point.z - cz), "taper side flush with the top edge").toBeCloseTo(m.width / 2, 2);
        // The side face is plumb on its own: a normal touched by the sloping top would shear the stone tiles.
        expect(side!.normal, `taper side normal at ${sgn}`).toBeDefined();
        expect(Math.abs(side!.normal!.y), `taper side plumb at ${sgn}`).toBeLessThan(0.001);
        expect(side!.normal!.x * nx * sgn + side!.normal!.z * nz * sgn, `taper side faces outward at ${sgn}`).toBeGreaterThan(0.999);
      }
      // Beyond the join the straight kerb stays level at KERB_TOP.
      ray.set(new THREE.Vector3(m.b[0] + (dx / l) * 0.25, 0.5, m.b[1] + (dz / l) * 0.25), new THREE.Vector3(0, -1, 0));
      ray.near = 0; ray.far = 0.6;
      const level = ray.intersectObject(root, true)[0];
      expect(level, "straight kerb past the join").toBeDefined();
      expect(level!.point.y, "level kerb past the join").toBeCloseTo(TOP1, 3);
      for (const p of [m.a, m.b]) expect(Math.abs(S.from(p[0], p[1])[0] + 147.8), "taper on the walking-side kerb line").toBeLessThan(0.05);
    }
    // The level opening between the two walking-side kerb pieces stays clear of kerb and taper geometry.
    const walking = kerbs.map(m => ({ a: S.from(m.a[0], m.a[1]), b: S.from(m.b[0], m.b[1]) }))
      .filter(({ a, b }) => Math.abs(a[0] + 147.8) < 0.05 && Math.abs(b[0] + 147.8) < 0.05)
      .map(({ a, b }) => [Math.min(a[1], b[1]), Math.max(a[1], b[1])] as [number, number]).sort((a, b) => a[0] - b[0]);
    expect(walking.length, "walking-side kerb pieces").toBe(2);
    const gap0 = walking[0]![1], gap1 = walking[1]![0];
    expect(gap1 - gap0, "level opening width").toBeGreaterThan(15);
    for (let w = gap0 + 0.4; w <= gap1 - 0.4; w += 2) {
      const [x, z] = S.to(-147.8, w);
      ray.set(new THREE.Vector3(x, 0.5, z), new THREE.Vector3(0, -1, 0));
      ray.near = 0; ray.far = 0.6;
      for (const hit of ray.intersectObject(root, true)) expect(hit.point.y, `geometry above the level opening at w ${w.toFixed(1)}`).toBeLessThan(0.03);
    }
  });

  it("parks a short instanced queue on the kerb-side lane clear of every walk, stair and the kerb opening", async () => {
    const root = drawing()!, dress = root.userData.westStreetDress as WestStreetDress;
    const cars = root.getObjectByName("west-street-cars");
    expect(cars, "one instanced car queue while the area is drawn").toBeInstanceOf(THREE.InstancedMesh);
    const queue = cars as THREE.InstancedMesh;
    expect(queue.count, "vehicles in the queue").toBeGreaterThanOrEqual(3);
    expect(queue.count, "vehicles in the queue").toBeLessThanOrEqual(5);
    expect(queue.frustumCulled, "frustum-culled queue").toBe(true);
    const mat = queue.material as THREE.MeshStandardMaterial;
    expect(mat, "vertex-colour road material").toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.vertexColors).toBe(true);
    expect(mat.roughness).toBeCloseTo(0.28, 2);
    expect(mat.metalness).toBeCloseTo(0.35, 2);
    queue.geometry.computeBoundingBox();
    const box = queue.geometry.boundingBox!;
    expect(queue.geometry.getAttribute("color"), "vertex-coloured body").toBeDefined();
    expect(box.max.x - box.min.x, "body width").toBeCloseTo(1.8, 1);
    expect(box.max.z - box.min.z, "body length").toBeCloseTo(4.61, 1);

    // Readable, distinct body tints, one per vehicle.
    expect(queue.instanceColor, "per-vehicle tints").not.toBeNull();
    const tints = new Set<string>();
    for (let i = 0; i < queue.count; i++) {
      const c = new THREE.Color().fromBufferAttribute(queue.instanceColor!, i);
      tints.add(c.getHexString());
      expect(Math.max(c.r, c.g, c.b), `tint of car ${i}`).toBeGreaterThan(0.5);
    }
    expect(tints.size, "distinct tints").toBeGreaterThanOrEqual(3);

    // The road union the street and dress are drawn from, minus the holes cut out of it.
    const holes = [CORRIDOR, DECK_RING, ...STAIRS];
    type Poly = [number, number][][];
    const P = (r: readonly P2[]): Poly => [r.map(p => [p[0], p[1]] as [number, number])];
    const pieces: Poly[] = [];
    for (const lane of (surface.roads as unknown as { id: string; rings: number[][][] }[]).map(r => r.rings[0]!.map((p): P2 => [p[0]!, -p[1]!]))) {
      pieces.push(...(polygonClipping.intersection(polygonClipping.difference(P(lane), ...holes.map(h => P(h))), P(PAVED)) as unknown as Poly[]));
    }
    const union = (pieces.length ? polygonClipping.union(pieces[0]!, ...pieces.slice(1)) : []) as unknown as Poly[];
    const roadOn = (x: number, z: number) => union.some(poly => inside(poly[0]! as P2[], x, z) && !poly.slice(1).some(h => inside(h as P2[], x, z)));
    const blocks = blocksFrom(departments.buildings, surface.buildings, [], [], []);
    const blocked = (x: number, z: number) => !inside(PAVED, x, z) || holes.some(h => inside(h, x, z)) || blocks.some(b => inside(b.ring, x, z)) || inside(WORKS, x, z);
    const dist = (x: number, z: number, a: P2, b: P2) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], dd = dx * dx + dz * dz;
      const t = dd ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / dd)) : 0;
      return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
    };
    const paints: { kind: string; a: P2; b: P2; width: number }[] = [...dress.marks, ...dress.rails.map(r => ({ kind: "rail", a: r.a, b: r.b, width: r.width }))];
    // Stored walks and fresh Explorer routes, the return from the plaza included.
    const stored = JSON.parse(readFileSync(new URL("../data/west-street-walks.json", import.meta.url), "utf8")) as P2[][];
    const there = spots.get("west-plaza")!, front = inHall(25, 160);
    const pairs: [Spot, Spot][] = [[exit1, there], [there, exit1], [exit1, front], [front, exit1]];
    const fresh = pairs.map(([a, b]) => [...both.route(S, a, b)!, b].map(p => [p.x, p.z] as P2));
    const segs = [...stored, ...fresh].flatMap((r, ri) => r.slice(1).map((q, i) => ({ ri, a: r[i]!, b: q })));
    // The level opening south edge and the Exit 1 kerb approach and return crossing.
    const walking = dress.marks.filter(m => m.kind === "kerb").map(m => ({ a: S.from(m.a[0], m.a[1]), b: S.from(m.b[0], m.b[1]) }))
      .filter(({ a, b }) => Math.abs(a[0] + 147.8) < 0.05 && Math.abs(b[0] + 147.8) < 0.05)
      .map(({ a, b }) => [Math.min(a[1], b[1]), Math.max(a[1], b[1])] as [number, number]).sort((a, b) => a[0] - b[0]);
    const gap0 = walking[0]![1];
    const [appX, appZ] = S.to(-146.3, 181.925), [crossX, crossZ] = S.to(-147.8, 181.3);

    const at = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), m4 = new THREE.Matrix4(), dir = new THREE.Vector3(), corner = new THREE.Vector3();
    const len = box.max.z - box.min.z, wid = box.max.x - box.min.x;
    const centres: { u: number; w: number }[] = [];
    queue.updateMatrixWorld(true);
    for (let i = 0; i < queue.count; i++) {
      queue.getMatrixAt(i, m4);
      m4.decompose(at, q, sc);
      expect(sc.x, `car ${i} unscaled`).toBeCloseTo(1, 3);
      expect(sc.y).toBeCloseTo(1, 3);
      expect(sc.z).toBeCloseTo(1, 3);
      // Wheels touch the road deck, which the street builder draws at y 0.012.
      expect(at.y + box.min.y, `car ${i} wheels on the road`).toBeCloseTo(0.012, 2);
      // Nose along the lane toward the plaza (-w), in the left-hand kerb lane.
      dir.set(0, 0, 1).applyQuaternion(q);
      const [hu0, hw0] = S.from(at.x, at.z), [hu1, hw1] = S.from(at.x + dir.x, at.z + dir.z);
      expect(hu1 - hu0, `car ${i} along the lane`).toBeCloseTo(0, 2);
      expect(hw1 - hw0, `car ${i} faces the plaza`).toBeCloseTo(-1, 2);
      expect(q.x, `car ${i} upright`).toBeCloseTo(0, 4);
      expect(q.z).toBeCloseTo(0, 4);
      centres.push({ u: hu0, w: hw0 });
      // Oriented body footprint from the geometry's own width and length, sampled along edges and through the body.
      const local = (lx: number, lz: number): P2 => { corner.set(lx, 0, lz).applyMatrix4(m4); return [corner.x, corner.z]; };
      const samples: P2[] = [];
      for (let t = 0; t <= 1.0001; t += 0.05) {
        for (const lx of [box.min.x, box.max.x]) samples.push(local(lx, box.min.z + len * t));
        for (const lz of [box.min.z, box.max.z]) samples.push(local(box.min.x + wid * t, lz));
      }
      for (const fx of [0, 0.25, 0.5, 0.75, 1]) for (const fz of [0, 0.25, 0.5, 0.75, 1]) samples.push(local(box.min.x + wid * fx, box.min.z + len * fz));
      for (const [x, z] of samples) {
        const [u, w] = S.from(x, z);
        expect(blocked(x, z), `car ${i} body blocked at S(${u.toFixed(1)},${w.toFixed(1)})`).toBe(false);
        expect(roadOn(x, z), `car ${i} body off the asphalt at S(${u.toFixed(1)},${w.toFixed(1)})`).toBe(true);
        expect(w, `car ${i} south of the kerb opening at S(${u.toFixed(1)},${w.toFixed(1)})`).toBeLessThanOrEqual(gap0 - 0.5);
        expect(Math.hypot(x - appX, z - appZ), `car ${i} at the Exit 1 kerb approach`).toBeGreaterThan(5);
        expect(Math.hypot(x - crossX, z - crossZ), `car ${i} at the kerb return crossing`).toBeGreaterThan(5);
        for (const p of paints) expect(dist(x, z, p.a, p.b) - p.width / 2, `car ${i} over ${p.kind} at S(${u.toFixed(1)},${w.toFixed(1)})`).toBeGreaterThan(0.25);
        for (const s of segs) expect(dist(x, z, s.a, s.b), `car ${i} on walk ${s.ri} at S(${u.toFixed(1)},${w.toFixed(1)})`).toBeGreaterThan(0.8);
      }
    }
    // One even line in the same lane, spaced like parked or waiting cars rather than scattered across the road.
    centres.sort((a, b) => b.w - a.w);
    const laneU = centres[0]!.u;
    for (let i = 0; i < centres.length; i++) {
      expect(Math.abs(centres[i]!.u - laneU), `car ${i} in the same lane`).toBeLessThan(0.5);
      if (!i) continue;
      const gap = centres[i - 1]!.w - centres[i]!.w - len;
      expect(gap, `gap before car ${i}`).toBeGreaterThan(0.5);
      expect(gap, `gap before car ${i}`).toBeLessThan(4);
    }
    // Only while the area is drawn.
    const far = new THREE.Vector3(2000, 0, 2000);
    await visit(far);
    expect(drawing()).toBeUndefined();
    expect(scene.root.getObjectByName("west-street-cars")).toBeUndefined();
    await visit(new THREE.Vector3(exit1.x, exit1.y, exit1.z));
    expect(drawing()!.getObjectByName("west-street-cars")).toBeInstanceOf(THREE.InstancedMesh);
  });

  it("slopes the deck retaining wall continuously between the deck's own end heights with its base fixed", () => {
    const wall = drawing()!.getObjectByName("west-street-deck-wall") as THREE.Mesh;
    expect(wall, "deck retaining wall mesh").toBeDefined();
    wall.geometry.computeBoundingBox();
    expect(wall.geometry.boundingBox!.min.y, "retaining wall base").toBeCloseTo(-0.4, 3);
    const topAt = (x: number, z: number, expected: number) => {
      ray.set(new THREE.Vector3(x, expected + 1.5, z), new THREE.Vector3(0, -1, 0));
      ray.near = 0; ray.far = 3;
      return ray.intersectObject(wall, false)[0];
    };
    // Both ramps, north and south edges, at the joins between the old flat-topped ~4 m panels.
    for (const [i, at] of [[0, [6, 14, 22]], [6, [4, 12, 20, 24]]] as const) {
      const [p, q] = [DECK[i]!, DECK[i + 1]!], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 4);
      for (const side of [deckEdge.north, deckEdge.south]) {
        const A = side[i]!, B = side[i + 1]!;
        for (const t of at) {
          const f = t / n, x = A[0] + (B[0] - A[0]) * f, z = A[1] + (B[1] - A[1]) * f;
          const expected = p[2] + (q[2] - p[2]) * f - 0.4;
          const hit = topAt(x, z, expected);
          expect(hit, `wall top on stretch ${i} at f ${f.toFixed(3)}`).toBeDefined();
          expect(Math.abs(hit!.point.y - expected), `sloping wall top on stretch ${i} at f ${f.toFixed(3)}`).toBeLessThan(0.003);
        }
      }
    }
    // Side faces stay plumb on the slopes: the stone projection keys off the surface normal, so a side
    // normal shared with the sloping top would shear the tile joints.
    for (const [i, f] of [[0, 0.5], [6, 0.5]] as const) {
      const top = DECK[i]![2] + (DECK[i + 1]![2] - DECK[i]![2]) * f - 0.4;
      for (const side of [deckEdge.north, deckEdge.south]) {
        const A = side[i]!, B = side[i + 1]!, dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l;
        const x = A[0] + dx * f, z = A[1] + dz * f;
        for (const frac of [0.25, 0.75]) {
          ray.set(new THREE.Vector3(x + nx, -0.4 + (top + 0.4) * frac, z + nz), new THREE.Vector3(-nx, 0, -nz));
          ray.near = 0; ray.far = 2;
          const hit = ray.intersectObject(wall, false)[0];
          expect(hit, `sloping wall side on stretch ${i} at frac ${frac}`).toBeDefined();
          expect(hit!.normal, `sloping wall side normal on stretch ${i} at frac ${frac}`).toBeDefined();
          expect(Math.abs(hit!.normal!.y), `sloping wall side plumb on stretch ${i} at frac ${frac}`).toBeLessThan(0.003);
          expect(hit!.normal!.x * nx + hit!.normal!.z * nz, `sloping wall side faces outward on stretch ${i} at frac ${frac}`).toBeGreaterThan(0.999);
        }
      }
    }
    // Half-metre thickness centred on the deck edge on the level plateau.
    for (const side of [deckEdge.north, deckEdge.south]) {
      const A = side[3]!, B = side[4]!, dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l;
      const x = A[0] + dx * 0.5, z = A[1] + dz * 0.5;
      ray.set(new THREE.Vector3(x + nx, 3, z + nz), new THREE.Vector3(-nx, 0, -nz));
      ray.near = 0; ray.far = 2;
      const hit = ray.intersectObject(wall, false)[0];
      expect(hit, "retaining wall side").toBeDefined();
      expect(hit!.distance, "retaining wall half thickness").toBeCloseTo(0.75, 2);
    }
  });

  it("paves the Exit 1 landing across the mouth and the west flank without covering the stair", () => {
    const root = drawing()!;
    const meshes: THREE.Mesh[] = [];
    root.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    const landing = (x: number, z: number, far: number) => {
      ray.set(new THREE.Vector3(x, 0.5, z), new THREE.Vector3(0, -1, 0));
      ray.near = 0; ray.far = far;
      const hit = ray.intersectObjects(meshes, false)[0];
      if (!hit) return null;
      const mesh = hit.object as THREE.Mesh;
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      const col = mesh instanceof THREE.InstancedMesh && mesh.instanceColor && hit.instanceId != null
        ? new THREE.Color().fromBufferAttribute(mesh.instanceColor, hit.instanceId)
        : mat.color.clone();
      return { y: hit.point.y, hex: col.getHexString() };
    };
    // Step-out line: first 0.3 m south of the z=-212 rim, across the stair mouth width.
    for (const x of [-60.6, -59.5, -58.4]) for (const z of [-212.1, -212.2, -212.3]) {
      const h = landing(x, z, 0.7);
      expect(h?.hex, `stone landing at (${x}, ${z})`).toBe("b8b0a1");
      expect(h!.y, `landing grade at (${x}, ${z})`).toBeGreaterThan(0.01);
      expect(h!.y, `landing grade at (${x}, ${z})`).toBeLessThan(0.025);
    }
    // West flank between the stair and the shop frontage, up to the stair rear.
    for (const [x, z] of [[-62.5, -212.1], [-63.0, -211.0], [-64.0, -209.0], [-65.0, -208.0], [-62.5, -207.4], [-65.3, -211.4]] as const) {
      const h = landing(x, z, 0.7);
      expect(h?.hex, `stone flank at (${x}, ${z})`).toBe("b8b0a1");
      expect(h!.y, `flank grade at (${x}, ${z})`).toBeGreaterThan(0.01);
      expect(h!.y, `flank grade at (${x}, ${z})`).toBeLessThan(0.025);
    }
    // No new geometry over the stair void.
    for (const x of [-60.4, -59.5, -58.4]) for (const z of [-211.6, -209.5, -207.4]) {
      const hit = landing(x, z, 0.55);
      expect(hit, `stair void open at (${x}, ${z})`).toBeNull();
    }
  });

  it("attributes road clipping failures to the source road and keeps the rest of the street", () => {
    const blocks = blocksFrom(departments.buildings, surface.buildings, [], [], []);
    const roads = (surface.roads as unknown as { id: string; rings: number[][][] }[]);
    const build = (kit: Kit) => { const root = new THREE.Group(); return { root, dress: dressWestStreet(root, kit, blocks, PAVED, STAIRS, CORRIDOR, DECK_RING) }; };
    const base = build(new Kit("s1-base"));
    const baseStreet = new THREE.Group();
    buildStreet(baseStreet, new Kit("s1-street"), blocks, () => 0.5, PAVED, STAIRS, EXPLORER_SOUTH.frame);
    const baseVerts = (() => { let n = 0; baseStreet.traverse(o => { if (o instanceof THREE.Mesh && (o.material as THREE.Material & { type?: string }).type === "MeshStandardMaterial" && o.geometry.getAttribute("position")) n += o.geometry.getAttribute("position").count; }); return n; })();
    const fake = { id: "test-degenerate-road", rings: [[]] };
    roads.push(fake);
    try {
      // A genuine clipping failure fails tests naming its road and cause, in both the dress and the street builder.
      let thrown: unknown;
      try { build(new Kit("s1-bad")); } catch (e) { thrown = e; }
      expect(String(thrown), "clipping error names its source road").toContain(fake.id);
      expect(String(thrown), "clipping error carries the clipping cause").toContain("Input geometry is not a valid Polygon or MultiPolygon");
      expect((thrown as Error).cause, "clipping error keeps the cause").toBeInstanceOf(Error);
      let thrownStreet: unknown;
      try { buildStreet(new THREE.Group(), new Kit("s1-bad-street"), blocks, () => 0.5, PAVED, STAIRS, EXPLORER_SOUTH.frame); } catch (e) { thrownStreet = e; }
      expect(String(thrownStreet), "street clipping error names its source road").toContain(fake.id);
      expect(String(thrownStreet), "street clipping error carries the clipping cause").toContain("Input geometry is not a valid Polygon or MultiPolygon");
      expect((thrownStreet as Error).cause, "street clipping error keeps the cause").toBeInstanceOf(Error);
      // An unrelated programming error in a clipping call still retains its message.
      const spy = vi.spyOn(polygonClipping, "difference").mockImplementation(() => { throw new TypeError("programming bug"); });
      try { expect(() => build(new Kit("s1-type"))).toThrow(/programming bug/); } finally { spy.mockRestore(); }
      // In production the failing road is reported and skipped; every other road still draws.
      vi.stubEnv("MODE", "production");
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const prod = build(new Kit("s1-prod"));
        expect(err.mock.calls.map(c => c.map(String).join(" ")).some(s => s.includes(fake.id) && s.includes("Input geometry is not a valid Polygon or MultiPolygon"))).toBe(true);
        expect(JSON.stringify(prod.dress.marks)).toBe(JSON.stringify(base.dress.marks));
        const prodStreet = new THREE.Group();
        buildStreet(prodStreet, new Kit("s1-prod-street"), blocks, () => 0.5, PAVED, STAIRS, EXPLORER_SOUTH.frame);
        let verts = 0;
        prodStreet.traverse(o => { if (o instanceof THREE.Mesh && (o.material as THREE.Material & { type?: string }).type === "MeshStandardMaterial" && o.geometry.getAttribute("position")) verts += o.geometry.getAttribute("position").count; });
        expect(verts, "rest of the street still draws").toBe(baseVerts);
      } finally { vi.unstubAllEnvs(); err.mockRestore(); }
    } finally { roads.pop(); }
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


  it("opens the way west out of the south hall along the whole approach and keeps the buildings beside and above it", async () => {
    await visit(new THREE.Vector3(exit1.x, exit1.y, exit1.z));
    const facades: THREE.Mesh[] = [];
    scene.root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      if (o.name.startsWith("surface-facade") || /^department-store:[^:]+:\d+:(facade|street|sign)$/.test(o.name)) facades.push(o);
    });
    expect(facades.length).toBeGreaterThan(4);
    const F = EXPLORER_SOUTH.frame;
    const floorAt = (run: (typeof EXPLORER_SOUTH.runs)[number], u: number) => run.low + (run.high - run.low) * (u - run.a) / (run.b - run.a);
    const inPassage = (p: THREE.Vector3) => {
      const [u, w] = F.from(p.x, p.z);
      if (w < 136.85 || w > 143.15) return false;
      const run = EXPLORER_SOUTH.runs.find(r => u > r.a && u < r.b);
      if (!run) return false;
      const floor = floorAt(run, u);
      return p.y > floor + 0.03 && p.y < floor + 4.3;
    };
    // What is still drawn of any facade inside the passage, floor to ceiling, wall to wall, along every run of the approach.
    const kept: string[] = [];
    const scan = (from: THREE.Vector3, to: THREE.Vector3) => {
      ray.set(from, to.clone().sub(from).normalize());
      ray.near = 0;
      ray.far = from.distanceTo(to);
      for (const hit of ray.intersectObjects(facades, false)) if (inPassage(hit.point)) {
        const [u, w] = F.from(hit.point.x, hit.point.z);
        kept.push(`${hit.object.name} at u ${u.toFixed(1)} w ${w.toFixed(1)} y ${hit.point.y.toFixed(1)}`);
      }
    };
    for (const run of EXPLORER_SOUTH.runs) for (let u = run.a + 0.5; u < run.b - 0.4; u += 1.2) {
      const floor = floorAt(run, u);
      for (const w of [137.4, 140, 142.6]) for (const dy of [0.6, 2.1, 3.6]) {
        const y = floor + dy, [x, z] = F.to(u, w), from = new THREE.Vector3(x, y, z);
        for (const [du, dw] of [[0.9, 0], [0, 2.8]] as const) for (const sign of [1, -1]) {
          const [tx, tz] = F.to(u + sign * du, w + sign * dw);
          scan(from, new THREE.Vector3(tx, y, tz));
        }
      }
    }
    expect(kept.slice(0, 8)).toEqual([]);
    // The same facades stay whole beside the passage and above its ceiling.
    const facadeOf = (prefix: string) => {
      let mesh: THREE.Mesh | undefined;
      scene.root.traverse(o => { if (!mesh && o instanceof THREE.Mesh && o.name.startsWith(prefix) && o.name.endsWith(":facade")) mesh = o; });
      expect(mesh, prefix).toBeDefined();
      return mesh!;
    };
    const along = (mesh: THREE.Mesh, w: number, y: number) => {
      const [ax, az] = F.to(10, w), [bx, bz] = F.to(-45, w);
      ray.set(new THREE.Vector3(ax, y, az), new THREE.Vector3(bx - ax, 0, bz - az).normalize());
      ray.near = 0;
      ray.far = 60;
      return ray.intersectObject(mesh, false).length;
    };
    for (const prefix of ["department-store:bldg_df40b0c1", "department-store:bldg_6c808c9c", "surface-facade-4"]) {
      const mesh = prefix === "surface-facade-4" ? facades.find(o => o.name === prefix)! : facadeOf(prefix);
      expect(mesh, `${prefix} above the passage`).toBeDefined();
      expect(along(mesh, 139, 15), `${prefix} above the passage`).toBeGreaterThan(0);
      expect(along(mesh, 133, 8.5), `${prefix} beside the passage`).toBeGreaterThan(0);
    }
    // Unmounting gives the Explorer its facades back, with no clipping left on them.
    await visit(new THREE.Vector3(2000, 0, 2000));
    expect(along(facadeOf("department-store:bldg_df40b0c1"), 139, 8.5), "restored facade").toBeGreaterThan(0);
    expect(along(facades.find(o => o.name === "surface-facade-4")!, 139, 8.5), "restored facade").toBeGreaterThan(0);
    for (const mesh of facades) for (const m of [mesh.material].flat() as THREE.Material[]) expect(m.clippingPlanes ?? null, mesh.name).toBeNull();
  }, 60_000);

  it("keeps the Explorer's road and ground out of the east deck ramp and leaves them outside it", async () => {
    await visit(new THREE.Vector3(exit1.x, exit1.y, exit1.z));
    const groundMeshes: THREE.Mesh[] = [];
    const root = scene.root.getObjectByName("surface-render-only");
    for (const o of root?.children ?? []) if (o instanceof THREE.Mesh && /^(surface-(ground|asphalt|paint|stone)|astra-street-mirror)$/.test(o.name)) groundMeshes.push(o);
    expect(groundMeshes.length).toBeGreaterThanOrEqual(4);
    const below = (x: number, z: number) => {
      ray.set(new THREE.Vector3(x, 11, z), new THREE.Vector3(0, -1, 0));
      ray.near = 0;
      ray.far = 12;
      return ray.intersectObjects(groundMeshes, false);
    };
    // On the ramp between its high end at x 200 and its foot at x 300, and on the Explorer's road north of it.
    // At x 268 the ramp is 2.2 m above the street, where the Explorer's road may lie below it, but never within 0.05 m of the ramp surface.
    expect(below(268, -284).filter(h => h.point.y > rampY(268, -284) - 0.05), "inside the ramp").toEqual([]);
    expect(below(268, -236).length, "outside the ramp").toBeGreaterThan(0);
    // Unmounting gives the Explorer its road and ground back under the ramp.
    await visit(new THREE.Vector3(2000, 0, 2000));
    expect(below(268, -284).length, "restored road under the ramp").toBeGreaterThan(0);
  }, 60_000);

  it("keeps street floor under the raised deck west of the south hall and the Explorer's road out of the ramp foot", async () => {
    const far = new THREE.Vector3(2000, 0, 2000);
    const under = [[225, -262], [225, -268], [225, -275], [215, -275], [235, -275], [250, -265]] as const;
    const raised = [268, -284] as const;
    const foot = [[299.81, -293.94], [303.06, -283.95]] as const;
    const places = [...under, raised, ...foot] as const;
    // The Explorer's street meshes: the floor this area leaves to the Explorer or clips and cuts.
    const ground = () => {
      const meshes: THREE.Mesh[] = [];
      for (const o of scene.root.getObjectByName("surface-render-only")?.children ?? [])
        if (o instanceof THREE.Mesh && /^(surface-(ground|asphalt|paint|stone)|astra-street-mirror)$/.test(o.name)) meshes.push(o);
      return meshes;
    };
    // A hit the harness would draw: the mesh and material are shown and the material's clipping planes keep it.
    const drawn = (h: THREE.Intersection) => {
      const mesh = h.object as THREE.Mesh;
      if (!mesh.visible) return false;
      const mats = [mesh.material].flat() as THREE.Material[];
      const m = Array.isArray(mesh.material) ? mats[h.face?.materialIndex ?? 0] ?? mats[0]! : mats[0]!;
      if (m.visible === false) return false;
      const planes = m.clippingPlanes;
      if (!planes?.length) return true;
      const d = planes.map(p => p.distanceToPoint(h.point));
      return m.clipIntersection ? !d.every(v => v < 0) : !d.some(v => v < 0);
    };
    const below = (x: number, z: number, fromY: number, farY: number) => {
      ray.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0));
      ray.near = 0;
      ray.far = fromY - farY;
      return ray.intersectObjects(ground(), false);
    };
    const asItWas = (x: number, z: number) => below(x, z, 12, -1).filter(drawn).filter(h => h.point.y < 0.5)
      .map(h => `${h.object.name}@${h.point.y.toFixed(3)}`);
    // Before the area takes over, record the Explorer's ground and road at every probe.
    await visit(far);
    scene.root.updateMatrixWorld(true);
    const before = places.map(([x, z]) => asItWas(x, z));
    expect(before.filter(h => h.length === 0), "Explorer ground before mounting").toEqual([]);

    await visit(new THREE.Vector3(exit1.x, exit1.y, exit1.z));
    scene.root.updateMatrixWorld(true);
    // 1. Under the raised deck a ray straight down from just below its surface reaches visible street floor.
    for (const [x, z] of under) {
      const floor = below(x, z, rampY(x, z) - 0.12, -1).filter(drawn).filter(h => h.point.y > -0.5 && h.point.y < 0.5);
      expect(floor.map(h => `${h.object.name}@${h.point.y.toFixed(3)}`), `street floor under the deck at ${x},${z}`).not.toEqual([]);
    }
    // 2. At the raised ramp and at two points at its foot, no Explorer road or ground lies above the ramp surface or within 0.05 m below it.
    const surface = (x: number, z: number) => {
      ray.set(new THREE.Vector3(x, 11, z), new THREE.Vector3(0, -1, 0));
      ray.near = 0;
      ray.far = 12;
      const hit = ray.intersectObject(drawing()!, true)[0];
      expect(hit, `ramp surface at ${x},${z}`).toBeDefined();
      return hit!.point.y;
    };
    for (const [x, z] of [raised, ...foot] as const) {
      const paving = surface(x, z);
      const near = below(x, z, 11, -1).filter(h => h.point.y > paving - 0.05);
      expect(near.map(h => `${h.object.name}@${h.point.y.toFixed(3)}`), `Explorer road near the ramp surface at ${x},${z}`).toEqual([]);
    }
    // 3. Leaving the area gives the Explorer its road and ground back at every probe as it was.
    await visit(far);
    scene.root.updateMatrixWorld(true);
    expect(places.map(([x, z]) => asItWas(x, z))).toEqual(before);
  }, 60_000);

  it("leaves the deck parapet open across the hall front and keeps it beside the hall", async () => {
    await visit(new THREE.Vector3(exit1.x, exit1.y, exit1.z));
    drawing()!.updateWorldMatrix(true, true);
    const rail: { u: number; w: number }[] = [];
    drawing()!.traverse(o => {
      if (!(o instanceof THREE.InstancedMesh)) return;
      const m = new THREE.Matrix4(), p = new THREE.Vector3();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        m.premultiply(o.matrixWorld);
        p.setFromMatrixPosition(m);
        if (p.y < Y.south + 0.45 || p.y > Y.south + 1.2) continue;
        // The Explorer's deck edge: Kōshū-kaidō's north side along the station front, in the hall's frame.
        const [uS, wS] = S.from(p.x, p.z), u = uS + 40, w = wS - 9;
        if (w > 150 && w < 170 && u > HALL.u0 - 60 && u < HALL.u1 + 60) rail.push({ u, w });
      }
    });
    // None of the parapet's posts or top bars stand in the hall mouth between its walls.
    expect(rail.filter(({ u }) => u > HALL.u0 && u < HALL.u1).map(({ u, w }) => `u ${u.toFixed(1)} w ${w.toFixed(1)}`)).toEqual([]);
    // Beside the hall both ways the parapet still stands where the deck has its real edge.
    expect(rail.filter(({ u }) => u < HALL.u0 - 1.5).length, "west of the hall").toBeGreaterThan(0);
    expect(rail.filter(({ u }) => u > HALL.u1 + 1.5).length, "east of the hall").toBeGreaterThan(0);
  });

  it("draws no gate-front surface in a plane the live hall already draws", async () => {
    await visit(new THREE.Vector3(exit1.x, exit1.y, exit1.z));
    drawing()!.updateWorldMatrix(true, true);
    hallGroup.updateWorldMatrix(true, true);
    interface Part { label: string; c: THREE.Vector3; a: THREE.Vector3[]; h: number[] }
    /** World boxes of every kit instance standing at the gate front (centres in the hall frame). */
    const parts = (root: THREE.Object3D, side: string) => {
      const out: Part[] = [];
      root.traverse(o => {
        if (!(o instanceof THREE.InstancedMesh) || o.geometry.type !== "BoxGeometry") return;
        const m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion();
        const color = new THREE.Color();
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); m.decompose(p, q, s);
          const a = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map(v => v.applyQuaternion(q));
          const h = [Math.abs(s.x) / 2, Math.abs(s.y) / 2, Math.abs(s.z) / 2];
          const [cu, cw] = F.from(p.x, p.z);
          // The hall front: its floor to the canopy, from the gates to the building wall.
          if (p.y < Y.south - 0.5 || p.y > Y.southCeil + 1.3 || cu < HALL.u0 - 6 || cu > HALL.u1 + 6 || cw < 110 || cw > 163) continue;
          if (o.instanceColor) color.setRGB(o.instanceColor.getX(i), o.instanceColor.getY(i), o.instanceColor.getZ(i));
          out.push({ label: `${side} ${(o.material as THREE.Material).name} #${color.getHexString()} u${cu.toFixed(2)} w${cw.toFixed(2)} y${p.y.toFixed(2)}`, c: p.clone(), a, h });
        }
      });
      return out;
    };
    interface Face { n: THREE.Vector3; p: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; hu: number; hv: number }
    const faces = (b: Part): Face[] => {
      const out: Face[] = [];
      for (let i = 0; i < 3; i++) for (const sign of [-1, 1]) {
        const j = (i + 1) % 3, k = (i + 2) % 3;
        out.push({ n: b.a[i]!.clone().multiplyScalar(sign), p: b.c.clone().addScaledVector(b.a[i]!, sign * b.h[i]!), u: b.a[j]!, v: b.a[k]!, hu: b.h[j]!, hv: b.h[k]! });
      }
      return out;
    };
    /** Area of the overlap of two coplanar rectangles, in the plane of `f`. */
    const sharedArea = (f: Face, g: Face) => {
      const rel = (p: THREE.Vector3) => new THREE.Vector2(p.clone().sub(f.p).dot(f.u), p.clone().sub(f.p).dot(f.v));
      const c2 = rel(g.p), du = rel(f.p.clone().add(g.u)).multiplyScalar(g.hu), dv = rel(f.p.clone().add(g.v)).multiplyScalar(g.hv);
      let poly: THREE.Vector2[] = [[-f.hu, -f.hv], [f.hu, -f.hv], [f.hu, f.hv], [-f.hu, f.hv]].map(([x, y]) => new THREE.Vector2(x!, y!));
      const clip = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => c2.clone().addScaledVector(du, sx!).addScaledVector(dv, sy!));
      const side = (a: THREE.Vector2, b: THREE.Vector2, q: THREE.Vector2) => (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
      const ccw = side(clip[0]!, clip[1]!, clip[2]!) > 0;
      for (let i = 0; i < clip.length && poly.length; i++) {
        const a = clip[i]!, b = clip[(i + 1) % clip.length]!;
        const next: THREE.Vector2[] = [];
        for (let k = 0; k < poly.length; k++) {
          const p = poly[k]!, q = poly[(k + 1) % poly.length]!;
          const ps = side(a, b, p) * (ccw ? 1 : -1), qs = side(a, b, q) * (ccw ? 1 : -1);
          if (ps >= 0) next.push(p);
          if ((ps > 0) !== (qs > 0)) { const t = ps / (ps - qs); next.push(p.clone().lerp(q, t)); }
        }
        poly = next;
      }
      let area = 0;
      for (let i = 0; i < poly.length; i++) { const p = poly[i]!, q = poly[(i + 1) % poly.length]!; area += p.x * q.y - q.x * p.y; }
      return Math.abs(area) / 2;
    };
    const area = parts(drawing()!, "area"), live = parts(hallGroup, "hall");
    const clash: string[] = [];
    for (const d of area) for (const l of live) for (const df of faces(d)) for (const lf of faces(l)) {
      if (df.n.dot(lf.n) < 0.9999 || df.n.y > 0.5 || df.p.y < Y.south || Math.abs(df.n.dot(lf.p.clone().sub(df.p))) > 1e-3) continue;
      const shared = sharedArea(df, lf);
      if (shared > 0.02) clash.push(`${d.label}  //  ${l.label}  (${shared.toFixed(2)} m2)`);
    }
    expect(clash).toEqual([]);
  }, 60_000);

  it("adds nothing to the station's navigation", () => {
    expect(graph(ctx.bundle)).toEqual(before);
    expect(graph(bundle)).toEqual(before);
  });

  it("hides the distant exit and underground labels on the west street, slope, deck and hall, restoring them below, away and after dispose", async () => {
    await visit(new THREE.Vector3(exit1.x, exit1.y, exit1.z));
    for (const id of ["poi:exit:1", "poi:exit:2", "poi:gate:1", "poi:platform:oedo", "poi:exit:5"]) {
      expect(ctx.bundle.pois.some(p => p.id === id), id).toBe(true);
    }
    const exit1L = label("poi:exit:1", "poi-label");
    const exit2L = label("poi:exit:2", "poi-label", "selected");
    const gateL = label("poi:gate:1", "poi-label", "selected", "occluded");
    const oedoL = label("poi:platform:oedo", "poi-label", "selected", "occluded");
    const exit5L = label("poi:exit:5", "poi-label");
    labels.push(exit1L, exit2L, gateL, oedoL, exit5L);
    const hidden = (l: ReturnType<typeof label>) => l.classes.has("area-hidden");
    const camera = new THREE.PerspectiveCamera();
    const at = (x: number, y: number, z: number) => { camera.position.set(x, y, z); scene.update!(DT, 0, camera); };

    // On the street at the mouth of Exit 1: Exit 2 is 74 m behind, underground places lie below the paving.
    at(-59, 2, -220.5);
    expect(hidden(exit1L)).toBe(false);
    expect(hidden(exit2L)).toBe(true);
    expect(hidden(gateL)).toBe(true);
    expect(hidden(oedoL)).toBe(true);
    expect(hidden(exit5L)).toBe(true);
    expect(exit2L.classes.has("selected")).toBe(true);
    expect(gateL.classes.has("selected")).toBe(true);
    expect(oedoL.classes.has("selected")).toBe(true);
    expect(oedoL.classes.has("occluded")).toBe(true);

    // At Exit 2's own mouth, Exit 2 is the nearby exit and Exit 1 is hidden instead.
    at(-58.1, 2.2, -149);
    expect(hidden(exit1L)).toBe(true);
    expect(hidden(exit2L)).toBe(false);

    // A label rebuilt while the visitor stands still is picked up on the next update.
    const fresh = label("poi:gate:1", "poi-label", "selected");
    labels.push(fresh);
    at(-58.1, 2.2, -149);
    expect(hidden(fresh)).toBe(true);
    expect(fresh.classes.has("selected")).toBe(true);

    // On the slope above the deck and on the deck, lower street exits and underground places stay hidden.
    at(-55, 5, -184);
    expect(hidden(exit1L)).toBe(true);
    expect(hidden(exit2L)).toBe(true);
    expect(hidden(gateL)).toBe(true);
    expect(hidden(oedoL)).toBe(true);
    at(100, 8.5, -238);
    expect(hidden(exit1L)).toBe(true);
    expect(hidden(exit2L)).toBe(true);
    expect(hidden(oedoL)).toBe(true);

    // Inside the south hall, below-ground labels do not shine through the floor.
    const [hx, hz] = F.to(25, 140);
    at(hx, 9, hz);
    expect(hidden(exit1L)).toBe(true);
    expect(hidden(exit2L)).toBe(true);
    expect(hidden(gateL)).toBe(true);
    expect(hidden(oedoL)).toBe(true);

    // Down in JR B1, the B1 gate and the elevated same-level Exit 5 return; the Oedo platform stays hidden.
    at(-64.3, -6.2, -182.3);
    expect(hidden(gateL)).toBe(false);
    expect(hidden(exit5L)).toBe(false);
    expect(hidden(oedoL)).toBe(true);

    // Back on the street, Exit 1 returns and Exit 2 is hidden again.
    at(-59, 2, -220.5);
    expect(hidden(exit1L)).toBe(false);
    expect(hidden(exit2L)).toBe(true);
    expect(hidden(gateL)).toBe(true);

    // On the east plaza, outside every west footprint while the area stays resident, all labels are restored.
    at(225, 2, -450);
    expect(labels.some(l => l.classes.has("area-hidden"))).toBe(false);
    expect(exit2L.classes.has("selected")).toBe(true);
    expect(gateL.classes.has("selected")).toBe(true);
    expect(oedoL.classes.has("selected")).toBe(true);

    // Re-entering the west street applies the area's labels again.
    at(-59, 2, -220.5);
    expect(hidden(exit1L)).toBe(false);
    expect(hidden(exit2L)).toBe(true);
    expect(hidden(gateL)).toBe(true);
    expect(hidden(oedoL)).toBe(true);

    // Leaving the area restores every label and leaves selection state untouched.
    await visit(new THREE.Vector3(2000, 0, 2000));
    expect(labels.some(l => l.classes.has("area-hidden"))).toBe(false);
    expect(exit2L.classes.has("selected")).toBe(true);
    expect(gateL.classes.has("selected")).toBe(true);
    expect(oedoL.classes.has("selected")).toBe(true);
  }, 60_000);
});

describe("JR B1", () => {
  it("names the exit ahead and points to the JR gates on every passage sign, walking either way", () => withCanvasStub(() => {
    const faces: { u: number; east: boolean; words: string[] }[] = [];
    class Reader extends Signs {
      override add(m: THREE.Matrix4, w: number, h: number, key: string, draw: Draw) {
        const at = new THREE.Vector3().setFromMatrixPosition(m);
        if (!key.startsWith("pass-")) return;
        const words: string[] = [];
        draw(new Proxy({}, { get: (_t, call) => (s: string) => { if (call === "fillText") words.push(s); if (call === "arc") words.push("U-turn"); }, set: () => true }) as G, 1000, 1000 * h / w);
        // A walker reads the face that looks back at them.
        faces.push({ u: Math.round(at.x), east: new THREE.Vector3(0, 0, 1).transformDirection(m).x < 0, words });
      }
    }
    previewBasement(new Kit("signs", new Reader(new THREE.Group())), true);
    movingSteps(); // empties the shared step list
    const read = (east: boolean) => faces.filter(f => f.east === east).sort((a, b) => a.u - b.u)
      .map(({ u, words }) => [u, words.find(s => /^[東西]口$/.test(s)), words.filter(s => /^(←|→|↑|U-turn)$/.test(s))[1]]);
    // West gates lie at u -20..-4, East gates at 44..62, both south of the passage: on the right walking east.
    expect(read(true)).toEqual([[-84, "東口", "↑"], [-52, "東口", "↑"], [-10, "東口", "→"], [44, "東口", "→"], [82, "東口", "U-turn"]]);
    expect(read(false)).toEqual([[-84, "西口", "U-turn"], [-52, "西口", "U-turn"], [-10, "西口", "←"], [44, "西口", "←"], [82, "西口", "↑"]]);
  }));

  let preview: StationScene;
  const chunks: Parameters<NonNullable<SceneContext["mountChunk"]>>[0][] = [];
  beforeAll(() => withCanvasStub(() => {
    const ctx = {
      THREE, bundle, baseBundle: loadShinjukuBundle().bundle, previewNext: true, quality: "low",
      enuToRenderer: ({ x, y, z }) => [x, z, -y],
      mountChunk: chunk => { chunks.push(chunk); },
    } as SceneContext;
    const layoutBakeText = gunzipSync(readFileSync(new URL("../data/layout-baked.bin", import.meta.url))).toString("utf8");
    const base = assembleScene(ctx, undefined, undefined, { layoutBakeText });
    preview = attachRailScene(ctx, attachDepatoPreview(ctx, base));
  }), 60_000);

  it("crosses JR B1 both ways in the low-tier Explorer preview", { timeout: 60_000 }, async () => withCanvasStub(async () => {
    const point = (u: number, w: number, y: number = Y.b1) => {
      const [x, z] = S.to(u, w);
      return new THREE.Vector3(x, y, z);
    };
    const path = [point(-113, -51, 0), point(-96, -51), point(-96, -63), point(108, -63), point(108, -51), point(125, -51, 0)];
    const old = { scene, targets, push };
    scene = preview;
    const enter = async () => {
      scene.approach!(path[0]!);
      await scene.railLoadingAt!(path[0]!);
      scene.root.updateMatrixWorld(true);
      return scene.root.children.find(c => c.name === "jr-b1");
    };
    try {
      Object.assign(document, { fonts: { load: async () => [] } });
      // Lumine Est stands over the passage's east end and joins the walls once the walker nears its door.
      scene.approach!(new THREE.Vector3(169.9, .02, -472));
      await vi.waitFor(() => expect(scene.root.getObjectByName("depato-interior:lumine-est-shinjuku")).toBeDefined(), 20_000);
      const est = chunks.find(c => (c as StationScene).root?.name === "depato-interior:lumine-est-shinjuku") as StationScene & Pick<ReturnType<typeof buildDepatoInterior>, "connectorRoot" | "update">;
      expect(est).toBeDefined();
      // Its drawing is built on the first frame near the door.
      const eye = new THREE.PerspectiveCamera();
      eye.position.set(169.9, 1.6, -472);
      est.update(eye, 0, 0);
      scene.root.updateMatrixWorld(true);
      const parts = new Set<THREE.Object3D>([...est.walkable, ...est.colliders!]);
      for (const group of [est.root, est.connectorRoot]) group.traverse(o => parts.add(o));
      const root = await enter();
      targets = replayTargets(explorerTargets([scene, ...chunks].flatMap(c => c.walkable), [scene, ...chunks].flatMap(c => c.colliders ?? [])));
      push = wallResolver(scene.walls!.map(wallToRenderer));
      expect(root?.userData.illustrative).toBe(true);
      // Every triangle of the store, drawn, walked on or bumped into, against the open space from floor to ceiling.
      const open = ([[PASS.u0, PASS.u1, PASS.w0, PASS.w1], [LOBBY.u1, PASS.u1, PASS.w1, LOBBY.w1]] as const)
        .map(([u0, u1, w0, w1]) => new THREE.Box3(new THREE.Vector3(u0, Y.b1 + .01, w0), new THREE.Vector3(u1, Y.b1Ceil - .01, w1)));
      expect([...parts].map(o => o.name)).toEqual(expect.arrayContaining(["retail-shell-B1", "retail-escalators-B1"]));
      const inside = new Set<string>(), corner = new THREE.Triangle(), placed = new THREE.Matrix4();
      for (const o of parts) if (o instanceof THREE.Mesh) {
        const at = o.geometry.getAttribute("position"), index = o.geometry.index, count = index?.count ?? at.count;
        for (let n = 0; n < (o instanceof THREE.InstancedMesh ? o.count : 1); n++) {
          placed.copy(o.matrixWorld);
          if (o instanceof THREE.InstancedMesh) { o.getMatrixAt(n, placed); placed.premultiply(o.matrixWorld); }
          for (let i = 0; i < count; i += 3) {
            [corner.a, corner.b, corner.c].forEach((v, k) => {
              v.fromBufferAttribute(at, index?.getX(i + k) ?? i + k).applyMatrix4(placed);
              const [u, w] = S.from(v.x, v.z);
              v.set(u, v.y, w);
            });
            if (open.some(box => box.intersectsTriangle(corner))) { inside.add(o.name || String(o.userData.gteki_role)); break; }
          }
        }
      }
      expect.soft([...inside]).toEqual([]);
      for (const route of [path, [...path].reverse()]) {
        const start = route[0]!, to = route.at(-1)!;
        expect(groundsBelow(start.x, .1, start.z, .2)[0]).toBeCloseTo(0, 4);
        const end = follow(route.slice(1), start);
        expect(Math.hypot(end.x - to.x, end.z - to.z)).toBeLessThanOrEqual(1.5);
        expect(Math.abs(end.y - to.y)).toBeLessThanOrEqual(.05);
      }
      // The shop starts behind the lobby's wall, and its B1 is still closed on every side with a floor, a ceiling and both flights.
      expect(scene.insideIllustrativeInterior!(point(80, -45))).toBe(false);
      expect(scene.insideIllustrativeInterior!(new THREE.Vector3(155, -4.48, -455))).toBe(true);
      const meets = (meshes: THREE.Object3D[], from: number[], to: number[]) => {
        const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
        ray.set(a, b.clone().sub(a).normalize());
        ray.near = 0;
        ray.far = a.distanceTo(b);
        return ray.intersectObjects(meshes, false).length > 0;
      };
      for (let x = 146; x < 171; x++) for (const z of [-470, -440]) expect(meets(est.colliders!, [x, -1.8, -455], [x, -1.8, z])).toBe(true);
      for (const x of [140, 180]) expect(meets(est.colliders!, [160, -1.8, -455], [x, -1.8, -455])).toBe(true);
      const well = (x: number, z: number) => Math.abs(x - 165) < 2.2 && z > -459.8 && z < -451.8;
      for (let x = 145.5; x < 171; x += .5) for (let z = -459.9; z < -450.2; z += .5) if (!well(x, z)) {
        expect(meets(est.walkable, [x, -4.2, z], [x, -4.8, z])).toBe(true);
        expect(meets(est.colliders!, [x, -1.8, z], [x, -.4, z])).toBe(true);
        expect(meets(est.walkable, [x, .3, z], [x, -.3, z])).toBe(true);
      }
      // Both lower flights walk from floor to floor, and 1F closed over the old well.
      for (const [y0, y1] of [[-8.98, -4.48], [-4.48, .02]] as const) {
        const up = follow([new THREE.Vector3(164.05, y1, -451)], new THREE.Vector3(164.05, y0, -460.8));
        expect(up.y).toBeCloseTo(y1, 1);
        const down = follow([new THREE.Vector3(165.95, y0, -451)], new THREE.Vector3(165.95, y1, -460.8));
        expect(down.y).toBeCloseTo(y0, 1);
      }
      expect(meets(est.walkable, [157, .3, -483], [157, -.3, -483])).toBe(true);
      for (const g of B1_GATES) for (const dir of [-1, 1]) {
        const cross = (u: number) => {
          const p = point(u, g.w - dir * 3.5), to = point(u, g.w + dir * 3.5);
          for (let i = 0; i < 300; i++) step(p, to);
          return (S.from(p.x, p.z)[1] - g.w) * dir;
        };
        expect(cross(g.u0 + 1)).toBeGreaterThan(3);
        expect(cross(g.u0 + 3)).toBeLessThanOrEqual(0);
        expect(cross(g.u0 + .5)).toBeLessThanOrEqual(-.95);
        expect(cross(g.u0 - 1)).toBeLessThanOrEqual(-2);
      }
      const street = scene.root.getObjectByName("surface-render-only")!.children.filter(c => c instanceof THREE.Mesh);
      prepareRayTrees(street);
      const wellTargets = [...targets.all.ground, ...street];
      for (const e of EXITS) for (let u = e.u0 + .25; u < e.u1; u += .5) for (let w = EXIT_W.hole[0] + .25; w < EXIT_W.hole[1]; w += .5) {
        ray.set(point(u, w, .05), new THREE.Vector3(0, -1, 0));
        ray.far = .12;
        expect(castAll(ray, wellTargets).length).toBe(0);
      }
      expect(graph(bundle)).toEqual(before);
      for (let i = 0; i < 3; i++) {
        const drawing = i ? await enter() : root;
        const live = new Set<THREE.BufferGeometry | THREE.Texture>();
        const track = (r: THREE.BufferGeometry | THREE.Texture) => {
          live.add(r);
          r.addEventListener("dispose", () => live.delete(r));
        };
        let draws = 0;
        drawing!.traverse(o => {
          if (!(o instanceof THREE.Mesh)) return;
          draws++;
          track(o.geometry);
          for (const value of Object.values(o.material)) if (value instanceof THREE.Texture && value !== scene.generatedMeshEnvMap) track(value);
          const triangles = (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
          expect(triangles * (o instanceof THREE.InstancedMesh ? o.count : 1)).toBeLessThanOrEqual(60_000);
        });
        console.log({draws, resources: live.size});
        expect(draws).toBeLessThanOrEqual(30);
        scene.approach!(new THREE.Vector3(600, 0, 0));
        expect(live.size).toBe(0);
      }
    } finally {
      scene.dispose();
      ({ scene, targets, push } = old);
    }
  }));
});

describe("the east side streets in the Explorer", () => {
  let preview: StationScene;
  const chunks: Parameters<NonNullable<SceneContext["mountChunk"]>>[0][] = [];
  beforeAll(async () => {
    const paint = new Proxy({}, { get: (_, key) => (_x: number, _y: number, w: number, h: number) =>
      key === "getImageData" ? { data: new Uint8ClampedArray(w * h * 4) } : key === "measureText" ? { width: 1 } : { addColorStop() {}, data: [] }, set: () => true });
    vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => paint }), fonts: { load: async () => [] }, querySelectorAll: () => [] });
    class Pmrem { fromScene() { return new THREE.WebGLRenderTarget(1, 1); } dispose() {} }
    const ctx = {
      THREE: { ...THREE, PMREMGenerator: Pmrem }, renderer: {}, bundle, baseBundle: loadShinjukuBundle().bundle, previewNext: true, quality: "low",
      enuToRenderer: ({ x, y, z }: { x: number; y: number; z: number }) => [x, z, -y],
      mountChunk: (chunk: (typeof chunks)[number]) => { chunks.push(chunk); },
    } as unknown as SceneContext;
    const layoutBakeText = gunzipSync(readFileSync(new URL("../data/layout-baked.bin", import.meta.url))).toString("utf8");
    const base = assembleScene(ctx, undefined, undefined, { layoutBakeText });
    preview = attachRailScene(ctx, attachDepatoPreview(ctx, base));
  }, 240_000);
  afterAll(() => { preview?.dispose(); vi.unstubAllGlobals(); });

  const LANDING = new THREE.Vector3(209.5, 0.02, -478);
  const ISETAN = { x: 446.14, z: -467.17 };
  /** Landing, plaza (221,-484), side streets, Shinjuku-dori and Isetan's front: each leg clear of every block and inside the paving. */
  const WAY: [number, number][] = [
    [209.5, -478], [221, -484], [240, -479], [267.4, -475.6], [275, -483], [282, -500], [290.2, -511.6],
    [289, -518], [289, -523], [289, -526.5], [303, -526.5], [320, -518], [340, -510], [370, -495], [410, -473],
    [ISETAN.x, ISETAN.z],
  ];

  /** Re-enters the preview at `at` with the Explorer's own globals, then restores them. Call inside withCanvasStub. */
  const enter = async (at: THREE.Vector3) => {
    const old = { scene, targets, push };
    scene = preview;
    scene.approach!(at);
    await scene.railLoadingAt!(at);
    scene.root.updateMatrixWorld(true);
    scene.update?.(0, 0);
    targets = replayTargets(explorerTargets(
      [scene, ...chunks].flatMap(c => c.walkable ?? []),
      [scene, ...chunks].flatMap(c => c.colliders ?? []),
    ));
    push = wallResolver((scene.walls ?? []).map(wallToRenderer));
    return { root: scene.root.getObjectByName("east-street"), leave: () => ({ scene, targets, push } = old) };
  };

  it("walks from the landing across the plaza to Isetan's front and back", { timeout: 120_000 }, async () => {
    const { root, leave } = await enter(LANDING);
    try {
      expect(root).toBeDefined();
      // Continuous floor height from the JR B1 landing across the seam onto the area's paving.
      for (const x of [200, 204, 207, 208.2, 209]) {
        const ys = groundsBelow(x, 0.5, -478, 1);
        expect(ys.length, `floor at ${x}`).toBeGreaterThan(0);
        expect(Math.abs(ys[0]!), `height at ${x}`).toBeLessThan(0.05);
      }
      const there = WAY.map(([x, z]) => ({ x, y: 0, z }));
      const arrived = follow(there, there[0]!);
      expect(Math.hypot(arrived.x - ISETAN.x, arrived.z - ISETAN.z)).toBeLessThan(0.15);
      expect(Math.abs(arrived.y)).toBeLessThan(0.05);
      const back = follow([...there].reverse(), there.at(-1)!);
      expect(Math.hypot(back.x - 209.5, back.z + 478)).toBeLessThan(0.15);
      expect(Math.abs(back.y)).toBeLessThan(0.05);
    } finally { leave(); }
  });

  it("blocks a straight walk into a street building and leaves both stair openings open", { timeout: 60_000 }, async () => {
    const { root, leave } = await enter(LANDING);
    try {
      expect(root).toBeDefined();
      // Straight north from the open ground at (380,-481) into the block at (380,-478).
      const block = eastDistrict.buildings.find(b => b.id.startsWith("bldg_bcc5de05"))!;
      const ring: [number, number][] = block.rings[0]!.map(([x, y]) => [x, -y!] as [number, number]);
      const inside = (x: number, z: number) => {
        let c = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, zi] = ring[i]!, [xj, zj] = ring[j]!;
          if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
        }
        return c;
      };
      const toRing = (x: number, z: number) => Math.min(...ring.map(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length]!, dx = bx - ax, dz = bz - az;
        const t = dx || dz ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))) : 0;
        return Math.hypot(x - ax - dx * t, z - az - dz * t);
      }));
      const p = new THREE.Vector3(380, 0, -481);
      expect(inside(p.x, p.z)).toBe(false);
      for (let i = 0; i < 360; i++) step(p, { x: 383, z: -470 });
      expect(inside(p.x, p.z)).toBe(false);
      expect(toRing(p.x, p.z)).toBeGreaterThan(0.2);
      expect(Math.hypot(p.x - 383, p.z + 470)).toBeGreaterThan(4);
      expect(Math.hypot(p.x - 380, p.z + 481)).toBeGreaterThan(0.5);
      expect(Math.abs(p.y)).toBeLessThan(0.05);
      // Neither the East Exit nor the West Exit stair opening is paved over.
      for (const e of EXITS) {
        for (let u = e.u0 + 0.5; u < e.u1; u += 0.5) for (let w = EXIT_W.hole[0] + 0.5; w < EXIT_W.hole[1]; w += 0.5) {
          const [x, z] = S.to(u, w);
          expect(groundsBelow(x, 0.05, z, 0.12), `floor over stair at ${u},${w}`).toEqual([]);
          const down = new THREE.Raycaster(new THREE.Vector3(x, 0.05, z), new THREE.Vector3(0, -1, 0), 0, 0.12);
          expect(down.intersectObject(root!, true), `paint over stair at ${u},${w}`).toHaveLength(0);
        }
      }
    } finally { leave(); }
  });

  it("draws facades on both sides of the corridor, none of them a building the Explorer already draws", { timeout: 60_000 }, async () => {
    const { root, leave } = await enter(LANDING);
    try {
      expect(root).toBeDefined();
      const ids = root!.userData.buildings as string[];
      expect(ids.length).toBeGreaterThan(10);
      const stores = new Set(departments.buildings.map(b => b.id));
      const drawn = new Set(surface.buildings.map(b => b.id));
      for (const id of ids) {
        expect(stores.has(id), id).toBe(false);
        expect(drawn.has(id), id).toBe(false);
        expect(scene.root.getObjectByName(`department-store:${id}`), id).toBeUndefined();
      }
      const facades = root!.children.find(o => o.name === "facades");
      expect(facades).toBeInstanceOf(THREE.Mesh);
      const mesh = facades as THREE.Mesh;
      const pos = mesh.geometry.getAttribute("position");
      const route = WAY.map(([x, z]) => [x, z] as const);
      let near = 0, left = 0, right = 0;
      for (let i = 0; i < pos.count; i += 3) {
        const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
        const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
        let best = Infinity, side = 0;
        for (let s = 0; s + 1 < route.length; s++) {
          const [ax, az] = route[s]!, [bx, bz] = route[s + 1]!;
          const dx = bx - ax, dz = bz - az, t = THREE.MathUtils.clamp(((cx - ax) * dx + (cz - az) * dz) / (dx * dx + dz * dz), 0, 1);
          const d = Math.hypot(cx - ax - dx * t, cz - az - dz * t);
          if (d < best) { best = d; side = dx * (cz - az) - dz * (cx - ax); }
        }
        if (best > 25) continue;
        near++;
        if (side > 0.05) left++;
        else if (side < -0.05) right++;
      }
      expect(near).toBeGreaterThan(100);
      expect(left).toBeGreaterThan(20);
      expect(right).toBeGreaterThan(20);
    } finally { leave(); }
  });

  it("stays within low-tier draw and triangle limits and restores what it hid on release", { timeout: 60_000 }, async () => {
    const FAR = new THREE.Vector3(2000, 0, 2000);
    const { root: first, leave } = await enter(LANDING);
    const live = new Set<THREE.BufferGeometry | THREE.Texture>();
    const track = (r: THREE.BufferGeometry | THREE.Texture) => { live.add(r); r.addEventListener("dispose", () => live.delete(r)); };
    try {
      expect(first).toBeDefined();
      await vi.waitFor(() => expect(scene.root.getObjectByName("surface-ground")).toBeDefined(), { timeout: 30_000 });
      const paving = scene.root.getObjectByName("surface-ground") as THREE.Mesh;
      scene.update?.(0, 0);
      expect((paving.material as THREE.Material).polygonOffset).toBe(true);
      // Release once, then take the Explorer's own state as the baseline for a second mount.
      scene.approach!(FAR); await scene.railLoadingAt!(FAR); scene.root.updateMatrixWorld(true); scene.update?.(0, 0);
      expect(scene.root.getObjectByName("east-street")).toBeUndefined();
      const mat = paving.material as THREE.Material;
      const was = { on: mat.polygonOffset, factor: mat.polygonOffsetFactor, units: mat.polygonOffsetUnits, geometry: paving.geometry.uuid };
      // Mount again, measure, and release.
      scene.approach!(LANDING); await scene.railLoadingAt!(LANDING); scene.root.updateMatrixWorld(true); scene.update?.(0, 0);
      const root = scene.root.getObjectByName("east-street");
      expect(root).toBeDefined();
      expect((paving.material as THREE.Material).polygonOffset).toBe(true);
      let draws = 0, most = 0;
      root!.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        draws++;
        track(o.geometry);
        for (const value of Object.values(o.material)) if (value instanceof THREE.Texture && value !== scene.generatedMeshEnvMap) track(value);
        const triangles = (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 * (o instanceof THREE.InstancedMesh ? o.count : 1);
        most = Math.max(most, triangles);
        expect(triangles).toBeLessThanOrEqual(60_000);
      });
      console.log({ draws, most, resources: live.size, buildings: (root!.userData.buildings as string[]).length });
      expect(draws).toBeLessThanOrEqual(30);
      const chunkCount = chunks.length;
      scene.approach!(FAR); await scene.railLoadingAt!(FAR); scene.root.updateMatrixWorld(true); scene.update?.(0, 0);
      expect(scene.root.getObjectByName("east-street")).toBeUndefined();
      expect(live.size).toBe(0);
      expect(chunks.length).toBe(chunkCount);
      const after = paving.material as THREE.Material;
      expect(after.polygonOffset).toBe(was.on);
      expect(after.polygonOffsetFactor).toBe(was.factor);
      expect(after.polygonOffsetUnits).toBe(was.units);
      expect(paving.geometry.uuid).toBe(was.geometry);
    } finally { leave(); }
  });

  it("reads every shop band to the viewer's right from both sides of the wall, first at the wall by x 264.6, z -499.0", { timeout: 60_000 }, async () => {
    const { root, leave } = await enter(LANDING);
    try {
      expect(root).toBeDefined();
      const facades = root!.children.find(o => o.name === "facades") as THREE.Mesh;
      expect(facades).toBeInstanceOf(THREE.Mesh);
      // The compiled facade shader is the lettering's only source: a back face mirrors u unless it flips it.
      const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
      (facades.material as THREE.MeshStandardMaterial).onBeforeCompile!(shader, null as never);
      const flipsBack = /gl_FrontFacing\s*\?\s*fx\s*:\s*1\.\s*-\s*fx/.test(shader.fragmentShader);
      const g = facades.geometry, pos = g.getAttribute("position"), nor = g.getAttribute("normal"), uv = g.getAttribute("aUv"), q = g.getAttribute("aQ");
      const LOOK = [264.6, -499.0] as const;
      const walls: { cx: number; cz: number; n: THREE.Vector3; dir: THREE.Vector3; d: number }[] = [];
      for (let i = 0; i < pos.count; i += 3) {
        if (Math.abs((nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3) > 0.5) continue; // roofs
        if (q.getY(i) < 9) continue; // walls without a shop band
        let dir: THREE.Vector3 | null = null;
        for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
          const du = uv.getX(i + b) - uv.getX(i + a);
          if (Math.abs(du) < 1e-4) continue;
          const dx = (pos.getX(i + b) - pos.getX(i + a)) * Math.sign(du), dz = (pos.getZ(i + b) - pos.getZ(i + a)) * Math.sign(du), len = Math.hypot(dx, dz);
          if (len > 0.1) { dir = new THREE.Vector3(dx / len, 0, dz / len); break; }
        }
        if (!dir) continue;
        const n = new THREE.Vector3((nor.getX(i) + nor.getX(i + 1) + nor.getX(i + 2)) / 3, 0, (nor.getZ(i) + nor.getZ(i + 1) + nor.getZ(i + 2)) / 3).normalize();
        const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3, cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
        walls.push({ cx, cz, n, dir, d: Math.hypot(cx - LOOK[0], cz - LOOK[1]) });
      }
      expect(walls.length).toBeGreaterThan(100);
      walls.sort((a, b) => a.d - b.d);
      // The nearest wall to the reported look spot: the west wall of bldg_76ab28f6, whose back side the spot sits against.
      expect(walls[0]!.d).toBeLessThan(4);
      const up = new THREE.Vector3(0, 1, 0);
      const readsRight = (w: (typeof walls)[number], side: 1 | -1) => {
        const target = new THREE.Vector3(w.cx, 3.5, w.cz), eye = target.clone().addScaledVector(w.n, 5 * side);
        const view = target.clone().sub(eye).normalize(), right = view.cross(up); // the viewer's right hand
        const read = side > 0 || !flipsBack ? w.dir : w.dir.clone().negate();
        return read.dot(right);
      };
      const bad = walls.filter(w => readsRight(w, 1) <= 0.5 || readsRight(w, -1) <= 0.5);
      const first = bad[0];
      expect(bad.length, first ? `mirrored shop band at wall x ${first.cx.toFixed(1)}, z ${first.cz.toFixed(1)}; nearest to the look spot x 264.6, z -499.0` : "").toBe(0);
    } finally { leave(); }
  });

  it("shows upright shop signs on its own blocks and one cat screen facing the plaza, at low quality too", { timeout: 60_000 }, async () => {
    const { root, leave } = await enter(LANDING);
    try {
      expect(root).toBeDefined();
      // The preview runs at quality "low" (see the context above), the tier phones use.
      const ids = root!.userData.buildings as string[], drawn = new Set(ids);
      const blocks = cityBlocks();
      const mine = new Set(blocks.filter(b => drawn.has(b.id)).map(b => b.id));
      expect(mine.size).toBe(ids.length);
      const seg = (ring: readonly (readonly [number, number])[]) => ring.map((a, i) => {
        const b = ring[(i + 1) % ring.length]!, dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
        return { a, b, dx, dz, l2 };
      });
      const distToRing = (ring: readonly (readonly [number, number])[], x: number, z: number) => {
        let best = Infinity;
        for (const s of seg(ring)) {
          const t = Math.max(0, Math.min(1, ((x - s.a[0]) * s.dx + (z - s.a[1]) * s.dz) / s.l2));
          best = Math.min(best, Math.hypot(x - s.a[0] - s.dx * t, z - s.a[1] - s.dz * t));
        }
        return best;
      };
      const drawnRings = blocks.filter(b => drawn.has(b.id)).map(b => b.ring);
      const otherRings = blocks.filter(b => !drawn.has(b.id) && (departments.buildings.some(d => d.id === b.id) || surface.buildings.some(s => s.id === b.id))).map(b => b.ring);
      const signRoot = root!.getObjectByName("east-street-signs");
      expect(signRoot).toBeDefined();
      const quads: THREE.Vector3[] = [];
      signRoot!.traverse(o => {
        if (!(o instanceof THREE.Mesh) || !o.name.startsWith("signs-")) return;
        const p = o.geometry.getAttribute("position");
        for (let i = 0; i + 3 < p.count; i += 4) quads.push(new THREE.Vector3((p.getX(i) + p.getX(i + 1) + p.getX(i + 2) + p.getX(i + 3)) / 4, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2) + p.getY(i + 3)) / 4, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2) + p.getZ(i + 3)) / 4));
      });
      expect(quads.length).toBeGreaterThan(120);
      for (const p of quads) {
        const onMine = Math.min(...drawnRings.map(r => distToRing(r, p.x, p.z)));
        expect(onMine, `sign at ${p.x.toFixed(1)}, ${p.z.toFixed(1)} hangs off this area's own blocks`).toBeLessThan(1.5);
        for (const r of otherRings) expect(inside(r, p.x, p.z), `sign at ${p.x.toFixed(1)}, ${p.z.toFixed(1)} inside a store the Explorer draws`).toBe(false);
      }
      const screens: THREE.Object3D[] = [];
      root!.traverse(o => { if (o.name === "screen") screens.push(o); });
      expect(screens).toHaveLength(1);
      const screen = screens[0]!;
      root!.updateMatrixWorld(true);
      const facing = new THREE.Vector3(0, 0, 1).transformDirection(screen.matrixWorld);
      const plaza = S.to(150, -52);
      const toPlaza = new THREE.Vector3(plaza[0] - screen.position.x, 0, plaza[1] - screen.position.z);
      expect(facing.dot(toPlaza)).toBeGreaterThan(0);
      let shader: THREE.ShaderMaterial | undefined;
      screen.traverse(o => { if (o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial) shader = o.material; });
      expect(shader).toBeDefined();
      const light = shader!.uniforms.uLight!.value as number;
      expect(light).toBeGreaterThan(0.3);
      expect(light).toBeLessThan(1.25); // dimmer than Grand's daylight screen so it does not wash out the night street
      // The cat keeps moving while the area is mounted.
      const t = () => shader!.uniforms.t!.value as number;
      const before = t();
      scene.update?.(0.25, 0);
      expect(t() - before).toBeGreaterThan(0.2);
    } finally { leave(); }
  });

  it("shows the whole cat screen over the walking street with nothing in front of it, clear of the signs and inside its wall and roof", { timeout: 120_000 }, async () => {
    const { root, leave } = await enter(LANDING);
    try {
      expect(root).toBeDefined();
      root!.updateMatrixWorld(true);
      const screen = root!.getObjectByName("screen");
      expect(screen, "the area holds a cat screen").toBeDefined();
      const facing = new THREE.Vector3(0, 0, 1).transformDirection(screen!.matrixWorld).setY(0).normalize();
      const origin = screen!.position.clone();
      const m = origin.clone().addScaledVector(facing, -0.7);
      const drawnIds = new Set(root!.userData.buildings as string[]);
      const blocks = cityBlocks();
      let wall: { b: (typeof blocks)[number]; p: P2; q: P2; l: number; t: THREE.Vector3 } | undefined;
      for (const b of blocks) {
        if (!drawnIds.has(b.id)) continue;
        const ring = outward(b.ring);
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i]!, q = ring[(i + 1) % ring.length]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (Math.hypot((p[0] + q[0]) / 2 - m.x, (p[1] + q[1]) / 2 - m.z) > 0.1) continue;
          wall = { b, p, q, l, t: new THREE.Vector3(q[0] - p[0], 0, q[1] - p[1]).divideScalar(l) };
        }
      }
      expect(wall, "the screen hangs on a wall of a block this area draws").toBeDefined();
      const w = wall!;
      const wallN = new THREE.Vector3(-w.t.z, 0, w.t.x);
      expect(wallN.dot(facing), "the screen faces out of its wall").toBeGreaterThan(0.99);
      let plane: THREE.Mesh | undefined;
      screen!.traverse(o => { if (o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial) plane = o; });
      expect(plane).toBeDefined();
      plane!.geometry.computeBoundingBox();
      const pb = plane!.geometry.boundingBox!;
      // The plane's centre and four corners in the world: what the street has to see.
      const targets = [
        new THREE.Vector3((pb.min.x + pb.max.x) / 2, (pb.min.y + pb.max.y) / 2, (pb.min.z + pb.max.z) / 2),
        new THREE.Vector3(pb.min.x, pb.min.y, pb.min.z), new THREE.Vector3(pb.max.x, pb.min.y, pb.min.z),
        new THREE.Vector3(pb.max.x, pb.max.y, pb.max.z), new THREE.Vector3(pb.min.x, pb.max.y, pb.max.z),
      ].map(v => v.applyMatrix4(plane!.matrixWorld));
      const center = targets[0]!, topY = Math.max(...targets.map(v => v.y));
      // No part of the screen reaches past the wall's ends or above the block's roof.
      screen!.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        const pos = o.geometry.getAttribute("position");
        for (let i = 0; i < pos.count; i++) {
          const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(o.matrixWorld);
          const along = (v.x - w.p[0]) * w.t.x + (v.z - w.p[1]) * w.t.z;
          expect(along, `screen reaches past the wall end at ${along.toFixed(2)} m along a ${w.l.toFixed(1)} m wall`).toBeGreaterThanOrEqual(-0.01);
          expect(along, `screen reaches past the wall end at ${along.toFixed(2)} m along a ${w.l.toFixed(1)} m wall`).toBeLessThanOrEqual(w.l + 0.01);
          expect(v.y, `screen at ${v.y.toFixed(2)} m rises above the roof at ${w.b.h.toFixed(1)} m`).toBeLessThanOrEqual(w.b.h + 0.01);
        }
      });
      // No upright sign meets the screen: every sign quad on the screen's wall, checked in the screen's own frame.
      const toScreen = screen!.matrixWorld.clone().invert();
      const halfW = (pb.max.x - pb.min.x) / 2, halfH = (pb.max.y - pb.min.y) / 2;
      const signRoot = root!.getObjectByName("east-street-signs")!;
      signRoot.traverse(o => {
        if (!(o instanceof THREE.Mesh) || !o.name.startsWith("signs-")) return;
        const pos = o.geometry.getAttribute("position");
        for (let i = 0; i + 3 < pos.count; i += 4) {
          const quad = [0, 1, 2, 3].map(k => new THREE.Vector3(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k)).applyMatrix4(o.matrixWorld));
          const c = quad.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(4);
          const out = c.clone().sub(m).dot(wallN), along = (c.x - w.p[0]) * w.t.x + (c.z - w.p[1]) * w.t.z;
          if (out < 0 || out > 2.5 || along < 0 || along > w.l) return;
          const loc = quad.map(v => v.clone().applyMatrix4(toScreen));
          const xs = loc.map(v => v.x), ys = loc.map(v => v.y), zs = loc.map(v => v.z);
          const meets = Math.max(...xs) > -halfW - 0.2 && Math.min(...xs) < halfW + 0.2 && Math.max(...ys) > -halfH - 0.2 && Math.min(...ys) < halfH + 0.2 && Math.max(...zs) > -0.4 && Math.min(...zs) < 0.5;
          expect(meets, `a sign at world ${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)} meets the screen`).toBe(false);
        }
      });
      // What apart from the screen itself the area and the Explorer draw in front of it.
      const carved = new Set<THREE.Object3D>();
      for (let o: THREE.Object3D | null = screen!; o; o = o.parent) carved.add(o);
      const drawn = (o: THREE.Object3D) => {
        for (let p: THREE.Object3D | null = o; p && p !== scene.root; p = p.parent) {
          if (p.name.startsWith("department-store:") || p.name === "surface-render-only") return true;
        }
        return false;
      };
      const occluders: THREE.Mesh[] = [];
      root!.traverse(o => { if (o instanceof THREE.Mesh && !carved.has(o)) occluders.push(o); });
      scene.root.traverse(o => { if (o instanceof THREE.Mesh && drawn(o)) occluders.push(o); });
      // The area's own block walls as prisms: a quick test of which street points can see the whole screen.
      const hitPrism = (eye: THREE.Vector3, target: THREE.Vector3, ring: readonly P2[], h: number) => {
        const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
        let bestT = Infinity;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [ax, az] = ring[j]!, [bx, bz] = ring[i]!;
          const sx = bx - ax, sz = bz - az, den = dx * sz - dz * sx;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((ax - eye.x) * sz - (az - eye.z) * sx) / den, u = ((ax - eye.x) * dz - (az - eye.z) * dx) / den;
          if (t > 1e-4 && t < 1 && u >= 0 && u <= 1) bestT = Math.min(bestT, t);
        }
        if (!isFinite(bestT)) return false;
        const y = eye.y + bestT * dy;
        return y >= 0 && y <= h;
      };
      const ringDistance = (ring: readonly P2[], x: number, z: number) => {
        let best = Infinity;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]!, b = ring[(i + 1) % ring.length]!, dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
          const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
          best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
        }
        return best;
      };
      const segs = WAY.map(([x, z], i) => ({ a: [x, z] as P2, b: WAY[Math.min(i + 1, WAY.length - 1)]! }));
      const raycaster = new THREE.Raycaster(), distance = (a: THREE.Vector3, b: THREE.Vector3) => a.distanceTo(b);
      let seen: { eye: P2; dist: number; rise: number; yaw: number } | undefined, blocked = "";
      const tried = new Set<string>();
      const rise = Math.tan(35 * Math.PI / 180);
      outer: for (const s of segs) {
        const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l = Math.hypot(dx, dz);
        if (l < 1e-6) continue;
        const px = -dz / l, pz = dx / l;
        for (let d = 0; d <= l; d += 1) for (const off of [-3, -2, -1, 0, 1, 2, 3]) {
          const x = s.a[0] + (dx / l) * d + px * off, z = s.a[1] + (dz / l) * d + pz * off, id = `${x.toFixed(1)},${z.toFixed(1)}`;
          if (tried.has(id)) continue; tried.add(id);
          const eye = new THREE.Vector3(x, 0.9, z), hDist = Math.hypot(center.x - x, center.z - z);
          if (hDist < 15 || hDist > 60) continue;
          if ((eye.x - m.x) * wallN.x + (eye.z - m.z) * wallN.z <= 0) continue; // in front of the screen
          if (topY - 0.9 > hDist * rise + 1e-6) continue; // screen no higher than 35° above the eye
          if (((center.x - x) * dx + (center.z - z) * dz) / (l * hDist) <= 0.25) continue; // ahead of a walker heading toward Isetan, not behind
          if (blocks.some(b => hitPrism(eye, center, b.ring, b.h))) continue;
          if (blocks.some(b => inside(b.ring, x, z))) continue;
          // A point the walker can stand on: clear of every block by its body, with the area's floor under it.
          if (blocks.some(b => ringDistance(b.ring, x, z) < WALKER_BODY.radiusM)) continue;
          if (!groundsBelow(x, 0.5, z, 0.6).some(y => Math.abs(y) < 0.05)) continue;
          let ok = true;
          for (const target of targets) {
            const dir = target.clone().sub(eye).normalize(), far = distance(eye, target);
            raycaster.set(eye, dir); raycaster.near = 0; raycaster.far = far + 0.3;
            const hit = raycaster.intersectObjects(occluders, false).find(h => h.distance < far - 0.05);
            if (hit) {
              ok = false;
              const name = hit.object.name || hit.object.parent?.name || hit.object.type;
              blocked ||= `at (${x.toFixed(1)}, ${z.toFixed(1)}) a ray to the screen hits ${name} at ${hit.distance.toFixed(1)} m before ${far.toFixed(1)} m`;
              break;
            }
          }
          if (ok) { seen = { eye: [x, z], dist: hDist, rise: Math.atan2(topY - 0.9, hDist) * 180 / Math.PI, yaw: Math.atan2(center.x - x, center.z - z) * 180 / Math.PI }; break outer; }
        }
      }
      expect(seen, `no walkable point 15 to 60 m in front sees the whole cat screen past other drawn meshes${blocked ? `; ${blocked}` : ""}`).toBeDefined();
    } finally { leave(); }
  });

  it("adds at most 12 draws for its signs and screen and leaves nothing of them after three visits", { timeout: 120_000 }, async () => {
    const FAR = new THREE.Vector3(2000, 0, 2000);
    const addedOf = (r: THREE.Object3D) => {
      const list: THREE.Mesh[] = [];
      r.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        for (let p: THREE.Object3D | null = o; p && p !== r; p = p.parent) if (p.name === "east-street-signs" || p.name === "screen") { list.push(o); break; }
      });
      return list;
    };
    let firstCount = 0;
    for (let cycle = 0; cycle < 3; cycle++) {
      const { root, leave } = await enter(LANDING);
      const live = new Set<THREE.BufferGeometry | THREE.Texture | THREE.Material>();
      const track = (v: THREE.BufferGeometry | THREE.Texture | THREE.Material) => { live.add(v); v.addEventListener("dispose", () => live.delete(v)); };
      try {
        expect(root).toBeDefined();
        const added = addedOf(root!);
        expect(added.length).toBeGreaterThan(0);
        expect(added.length, `draws added by signs and screen on visit ${cycle + 1}`).toBeLessThanOrEqual(12);
        if (cycle === 0) firstCount = added.length;
        expect(added.length).toBe(firstCount);
        for (const m of added) {
          track(m.geometry);
          for (const mat of [m.material].flat() as THREE.Material[]) {
            track(mat);
            for (const v of Object.values(mat)) if (v instanceof THREE.Texture && v !== scene.generatedMeshEnvMap) track(v);
          }
        }
        scene.approach!(FAR); await scene.railLoadingAt!(FAR); scene.root.updateMatrixWorld(true); scene.update?.(0, 0);
        expect(scene.root.getObjectByName("east-street")).toBeUndefined();
        expect(scene.root.getObjectByName("screen")).toBeUndefined();
        expect(live.size, `meshes, materials or textures left after visit ${cycle + 1}`).toBe(0);
      } finally { leave(); }
    }
  });

  it("keeps the area's drawing code out of the first load", () => {
    const area = readFileSync(new URL("../scene/areas/east-street.area.ts", import.meta.url), "utf8");
    // The registry sees only the bounds; the drawing module and Grand's code arrive on approach.
    expect(area).not.toMatch(/from\s+"\.\/east-street\.ts"/);
    const staticImports = [...area.matchAll(/^import[^;]*?from\s+"([^"]+)"/gm)].map(m => m[1]).sort();
    expect(staticImports).toEqual(["@gteki/scene-api/areas", "three"]);
    expect(area).toMatch(/await import\("\.\/east-street\.ts"\)/);
    const index = readFileSync(new URL("../scene/areas/index.ts", import.meta.url), "utf8");
    expect(index).toMatch(/import\.meta\.glob\("\.\/\*\.area\.ts"/);
    expect(index).not.toMatch(/from\s+"\.\/east-street/);
  });
});
