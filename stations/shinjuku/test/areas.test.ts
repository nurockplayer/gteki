import { createHash } from "node:crypto";
import type { StationBundle } from "@gteki/schema";
import { type Area, mountAreas } from "@gteki/scene-api/areas";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import * as THREE from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { bodyBlock, hitNormal, slideAlong } from "../../../apps/web/src/explorer/bodyCollision.ts";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castAll, type ExplorerTargets, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { acceptGround } from "../../../apps/web/src/explorer/walker.ts";
import { cityBlocks } from "../../../apps/web/src/grand/city.ts";
import { Nav, type Spot } from "../../../apps/web/src/grand/nav.ts";
import { buildNav, EXIT_W, EXITS, FLIGHTS, GATES, ISLANDS, places, S, storeDoors, TRACKS, WELL, Y } from "../../../apps/web/src/grand/plan.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import rollout from "../data/depato-rollout.json" with { type: "json" };
import { previewBundle } from "../gteki/scene.ts";
import { navGround } from "../scene/areas/nav-mesh.ts";

const DT = 1 / 60, WALK = 1.45 * DT;
/** Where the walker's middle stops at a wall: its 0.3 m body stays on this side. Most of these walls have no floor behind them, so "not past" alone would hold without the wall. */
const BODY = -0.25;
const spots = new Map(places(storeDoors(rollout.stores)).map(place => [place.id, place.at]));
const nav = new Nav();
const ray = new THREE.Raycaster();
let targets: ExplorerTargets, scene: StationScene, bundle: StationBundle, before: ReturnType<typeof graph>;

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
}, 180_000);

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
