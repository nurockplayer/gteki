// Every verified edge polyline can be walked by the explorer's body (#227): the web walker's own `bodyBlock`
// (apps/web/src/explorer/bodyCollision.ts, radius WALKER_BODY.radiusM), run against the collision world this scene
// produces (pipeline/walker_replay.ts `buildWorld`, the same one walker_replay.test.ts uses), refuses no step
// between consecutive 0.25 m samples. The pipeline keeps polylines 0.35 m from colliders (build_station.py
// EDGE_CLEAR); this checks that against the real colliders rather than the pipeline's 2D wall pieces.
// Within END_ALLOW of a dead-end node (a ticket gate whose gate line is the routable outline) the access fences may
// close in, as pipeline/build_access.py `route_clearance` allows; there the steps are tested against the scene with
// no fences, so walls and every other collider still count.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { bodyBlock, hitNormal } from "../../../apps/web/src/explorer/bodyCollision.ts";
import { castAll } from "../../../apps/web/src/explorer/raycast.ts";
import { enuToRenderer } from "../../../packages/geo/src/index.ts";
import { inPoly, read, routable } from "../pipeline/access_seal.ts";
import { RADIUS, ReplayWalker, SPEED, buildWorld, nearby, yawToward } from "../pipeline/walker_replay.ts";

const STEP = 0.25;
const END_ALLOW = 0.6; // m, = build_access.py END_ALLOW
type P3 = { x: number; y: number; z: number };
interface Edge { id: string; from: string; to: string; verification: string; geometry: P3[] }

/** Points every <= STEP m (in plan) along a polyline, both ends included. */
function samples(g: P3[]): P3[] {
  const out: P3[] = [g[0]!];
  for (let i = 1; i < g.length; i++) {
    const a = g[i - 1]!, b = g[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / STEP));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  return out;
}

// #227's guard in CI, so it stays out of *.heavy.test.ts (not run in CI): measured 1.7-4.6 s per file run (the test itself
// about 1.5 s), single worker under the shared test lock on a loaded host (2026-10-23).
describe("verified polylines clear the walker's body (#227)", () => {
  const all = read("gteki/graph.json").edges as Edge[];
  const edges = all.filter((e) => e.verification === "verified");
  const degree = new Map<string, number>();
  for (const e of all) for (const id of [e.from, e.to]) degree.set(id, (degree.get(id) ?? 0) + 1);

  it("walks Exit 25 both ways on the shipped treads, including the fenced last step", async () => {
    const path = edges.find(e => e.id === "ne_j__x25")!.geometry;
    const world = await buildWorld();
    const box = new THREE.Box3().setFromPoints(path.map(p => new THREE.Vector3(...enuToRenderer(p))));
    const local = nearby(world, box.getCenter(new THREE.Vector3()), box.getSize(new THREE.Vector3()).length() / 2 + 3);
    for (const flight of [path, [...path].reverse()]) {
      const walker = new ReplayWalker(local);
      expect(walker.spawn(flight[0]!)).toBe(true);
      expect(walker.pos.y).toBeCloseTo(flight[0]!.z, 2);
      for (let i = 1; i < flight.length; i++) {
        const a = flight[i - 1]!, b = flight[i]!;
        const dx = b.x - a.x, dy = b.y - a.y, run = Math.hypot(dx, dy);
        const yaw = yawToward(dx, dy), count = Math.ceil(run / 0.05);
        for (let j = 0; j < count; j++) {
          if (!walker.stepWalk(yaw, SPEED.walk, run / count / SPEED.walk)) throw new Error("Exit 25 blocked at ENU " + walker.enu().join(", "));
        }
      }
      const end = flight.at(-1)!, p = walker.pos;
      expect(Math.hypot(p.x - end.x, -p.z - end.y)).toBeLessThan(0.001);
      // Smoothed feet can lag the last riser. The physical surface below them must be the surveyed endpoint.
      expect(walker.groundAt(p.x, p.y + 0.5, p.z, 1)).toBeCloseTo(end.z, 2);
    }
  }, 60_000);

  it("walks the 20c approach both ways but seals both stair mouths at the west end", async () => {
    const path = ["n_20a__n_20c", "n_20c__x20cf"].flatMap((id, i) => edges.find(e => e.id === id)!.geometry.slice(i));
    const areas = routable();
    const covered = (x: number, y: number) => areas.some(area => inPoly(x, y, area));
    const world = await buildWorld();
    const local = nearby(world, new THREE.Vector3(-45, 27.91, -175), 15);
    for (const walk of [path, [...path].reverse()]) {
      const walker = new ReplayWalker(local);
      expect(walker.spawn(walk[0]!)).toBe(true);
      for (let i = 1; i < walk.length; i++) {
        const a = walk[i - 1]!, b = walk[i]!, dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy), n = Math.ceil(d / 0.05), yaw = yawToward(dx, dy);
        for (let j = 0; j < n; j++) {
          if (!walker.stepWalk(yaw, SPEED.walk, d / n / SPEED.walk)) throw new Error("20c blocked at " + walker.enu().join(", "));
          const [x, y, z] = walker.enu();
          expect(covered(x, y)).toBe(true);
          expect(z).toBeCloseTo(27.91, 2);
        }
        expect(Math.hypot(walker.pos.x - b.x, -walker.pos.z - b.y)).toBeLessThan(0.001);
      }
    }
    // Midpoints of the two surveyed EF_35 first risers. Both rays stay on the passage floor.
    const fenced = new ReplayWalker(local), open = new ReplayWalker(nearby(await buildWorld([]), new THREE.Vector3(-45, 27.91, -175), 15));
    for (const [id, x, y] of [["n_20c__x20cf", -52.6495, 174.423], ["n_20a__n_20c", -48.023, 181.5385]] as const) {
      const p = edges.find(e => e.id === id)!.geometry.at(-1)!;
      const from = new THREE.Vector3(...enuToRenderer(p)), to = new THREE.Vector3(x, p.z, -y);
      expect(covered(p.x, p.y)).toBe(true);
      expect(covered(x, y)).toBe(false);
      expect(fenced.blockedByColliders(from, to)).toBe(true);
      expect(open.blockedByColliders(from, to)).toBe(false);
    }
  }, 60_000);

  it("bodyBlock refuses no 0.25 m step along any verified edge", async () => {
    const world = await buildWorld();
    const unfenced = await buildWorld([]);
    const ray = new THREE.Raycaster();
    const blocked: string[] = [];
    let steps = 0;
    for (const e of edges) {
      const pts = samples(e.geometry).map((p) => new THREE.Vector3(...enuToRenderer(p)));
      const box = new THREE.Box3().setFromPoints(pts);
      const centre = box.getCenter(new THREE.Vector3());
      const reach = box.getSize(new THREE.Vector3()).length() / 2 + RADIUS + 2;
      const local = nearby(world, centre, reach);
      const open = nearby(unfenced, centre, reach);
      const walker = new ReplayWalker(local);
      // Feet on the ground the walker would stand on (a straight polyline runs below stair treads).
      const feet = pts.map((p) => new THREE.Vector3(p.x, walker.groundAt(p.x, p.y + 0.6, p.z, 1.2) ?? p.y, p.z));
      const caster = (targets: THREE.Object3D[]) => (origin: THREE.Vector3, dir: THREE.Vector3, far: number) => {
        ray.set(origin, dir);
        ray.far = far;
        const hit = castAll(ray, targets)[0];
        return hit ? { distance: hit.distance, normal: hitNormal(hit, dir) } : null;
      };
      const cast = caster(local.collider), castOpen = caster(open.collider);
      const ends = [...(degree.get(e.from) === 1 ? [feet[0]!] : []), ...(degree.get(e.to) === 1 ? [feet.at(-1)!] : [])];
      const nearEnd = (p: THREE.Vector3) => ends.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < END_ALLOW);
      for (let i = 1; i < feet.length; i++) {
        steps++;
        if (bodyBlock(feet[i - 1]!, feet[i]!, e.id !== "ne_j__x25" && e.id !== "n_20c__x20cf" && nearEnd(feet[i]!) ? castOpen : cast, RADIUS)) {
          const [x, y, z] = [feet[i]!.x, -feet[i]!.z, feet[i]!.y].map((v) => v.toFixed(2));
          blocked.push(`${e.id} step ${i} at ENU (${x}, ${y}, ${z})`);
        }
      }
    }
    expect(edges.map((e) => e.id)).toContain("ne_j__x25"); // full fenced sweep even at the last tread
    expect(edges.map((e) => e.id)).toContain("ne_j__x26"); // the stair head whose wall top is the street edge
    expect(steps).toBeGreaterThan(6000);
    expect(blocked).toEqual([]);
  }, 60_000);
});
