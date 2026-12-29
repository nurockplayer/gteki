import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import type { StationBundle } from "@gteki/schema";
import { type Area, mountAreas } from "@gteki/scene-api/areas";
import { WALKER_BODY, type SceneContext, type StationScene } from "@gteki/scene-api";
import * as THREE from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { bodyBlock, hitNormal, slideAlong } from "../../../apps/web/src/explorer/bodyCollision.ts";
import { currentBvh, prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castAll, type ExplorerTargets, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { acceptGround, resolveWalls, wallToRenderer, type Segment2 } from "../../../apps/web/src/explorer/walker.ts";
import { cityBlocks } from "../../../apps/web/src/grand/city.ts";
import { Kit, Signs, type Draw, type G } from "../../../apps/web/src/grand/kit.ts";
import type { buildDepatoInterior } from "../../ikebukuro/scene/depato/interior.ts";
import { Nav, type Spot } from "../../../apps/web/src/grand/nav.ts";
import { B1_GATES, buildNav, EXIT_W, EXITS, FLIGHTS, GATES, ISLANDS, LOBBY, PASS, places, S, storeDoors, TRACKS, WELL, Y } from "../../../apps/web/src/grand/plan.ts";
import { movingSteps, previewBasement } from "../../../apps/web/src/grand/station.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import rollout from "../data/depato-rollout.json" with { type: "json" };
import { assembleScene, previewBundle } from "../gteki/scene.ts";
import { attachDepatoPreview } from "../scene/depato.ts";
import { attachRailScene } from "../scene/rail-registry.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";
import { navGround } from "../scene/areas/nav-mesh.ts";

const DT = 1 / 60, WALK = 1.45 * DT;
/** Where the walker's middle stops at a wall: its 0.3 m body stays on this side. Most of these walls have no floor behind them, so "not past" alone would hold without the wall. */
const BODY = -0.25;
const spots = new Map(places(storeDoors(rollout.stores)).map(place => [place.id, place.at]));
const nav = new Nav();
const ray = new THREE.Raycaster();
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
