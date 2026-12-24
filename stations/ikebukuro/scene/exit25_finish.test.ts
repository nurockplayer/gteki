import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { WALKER_BODY } from "@gteki/scene-api";
import graph from "../gteki/graph.json";
import navmesh from "../navmesh-paths.json";
import { buildWorld, nearby, ReplayWalker, SPEED, yawToward } from "../pipeline/walker_replay.ts";
import { buildExit25Finish, X25_RAIL } from "./exit25_finish.ts";
import { X25_L as L, X25_MOUTH, X25_W as W, x25Enu, x25Local, x25Pitch, x25Tread } from "./exit25_mouth.ts";
import { ringDistance, ringSides } from "./exit32_mouth.ts";

const { inner, outer, kiosk, kioskRoof, top, lowerCeiling, stair } = X25_MOUTH;
const render = (e: number, n: number, tp: number) => new THREE.Vector3(e, tp, -n);
const at = (w: number, s: number, z: number) => render(...x25Enu(w, s), z);
const local = (v: THREE.Vector3) => [...x25Local(v.x, -v.z), v.y] as const;
const build = () => buildExit25Finish(THREE, render);
const epsilon = 0.00005; // float32 rounding at E 114 m
const area = (r: readonly (readonly [number, number])[]) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]!; return a + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0);
function triangles(mesh: THREE.Mesh) {
  const p = mesh.geometry.getAttribute("position"), out: THREE.Vector3[][] = [];
  for (let i = 0; i < p.count; i += 3) out.push([0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(p, i + k)));
  return out;
}

// A conservative swept cylinder check in an orthonormal frame aligned with the opening.
// The bilinear survey coordinates describe the trim, but do not define a Euclidean metric.
const [sw, se] = [inner[0]!, inner[1]!];
const across = render(se[0] - sw[0], se[1] - sw[1], 0).normalize();
const along = new THREE.Vector3(across.z, 0, -across.x);
const origin = render(...sw, 0);
function frame(v: THREE.Vector3) {
  const delta = v.clone().sub(origin);
  return new THREE.Vector3(delta.dot(across), v.y, delta.dot(along));
}

// Walker.resolveWalls uses a horizontal disc only between bodyBottomM and bodyTopM.
// Bound every continuous step by its full vertical sweep and the rectangle enclosing its
// horizontal centreline. Triangle boxes can underestimate clearance, never overestimate it.
function checkSweep(trims: THREE.Box3[], path: THREE.Vector3[], label: string) {
  const points = path.map(frame);
  let minimum = Infinity, inFlight = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const low = Math.min(a.y, b.y) + WALKER_BODY.bodyBottomM, high = Math.max(a.y, b.y) + WALKER_BODY.bodyTopM;
    const west = Math.min(a.x, b.x), east = Math.max(a.x, b.x);
    const south = Math.min(a.z, b.z), north = Math.max(a.z, b.z);
    let clearance = Infinity;
    for (const { min, max } of trims) {
      if (max.y < low || min.y > high) continue;
      const dw = Math.max(0, min.x - east, west - max.x), ds = Math.max(0, min.z - north, south - max.z);
      clearance = Math.min(clearance, Math.hypot(dw, ds));
    }
    if (north >= 0 && south <= L) {
      expect(Number.isFinite(clearance), `${label}: untested step ${i}`).toBe(true);
      inFlight++;
    }
    minimum = Math.min(minimum, clearance);
  }
  expect(inFlight, label).toBeGreaterThan(60);
  expect(Number.isFinite(minimum), label).toBe(true);
  expect(minimum, label).toBeGreaterThan(WALKER_BODY.radiusM);
}

function steps(path: THREE.Vector3[]) {
  const points = [path[0]!];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!, n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.05));
    for (let j = 1; j <= n; j++) points.push(a.clone().lerp(b, j / n));
  }
  return points;
}

describe("Ikebukuro 25 · surveyed opening", () => {
  it("keeps the PLATEAU closure, its ring, the kiosk and the 35-tread profile as measured", () => {
    expect(Math.hypot(inner[1]![0] - inner[0]![0], inner[1]![1] - inner[0]![1])).toBeCloseTo(3.0535, 4);
    expect(Math.hypot(inner[2]![0] - inner[1]![0], inner[2]![1] - inner[1]![1])).toBeCloseTo(7.1408, 4);
    expect(area(outer)).toBeCloseTo(23.877, 2);
    expect(area(inner)).toBeGreaterThan(0); // CCW, as is outer
    for (const c of inner) expect(ringDistance(outer)(...c)).toBeGreaterThan(0.099);
    for (const c of inner) expect(ringDistance(kiosk)(...c)).toBeGreaterThan(-0.01); // the kiosk's west wall stands on the west side
    for (const [i, [w, s]] of [[0, 0], [W, 0], [W, L], [0, L]].entries()) {
      expect(x25Enu(w!, s!)[0]).toBeCloseTo(inner[i]![0], 9); expect(x25Enu(w!, s!)[1]).toBeCloseTo(inner[i]![1], 9);
    }
    const levels = new Set(Array.from({ length: 715 }, (_, i) => x25Tread(i / 100).toFixed(3)));
    expect(levels.size).toBe(20); // flight 1's last tread, the landing and flight 2's 18 risers
    expect([x25Tread(0.1), x25Tread(1), x25Tread(6.8), x25Tread(7)]).toEqual([stair.lowTread, stair.landing, expect.closeTo(32.151, 3), expect.closeTo(top, 3)]);
    const edge = graph.edges.find(e => e.id === X25_MOUTH.edgeId)!, x25 = graph.nodes.find(n => n.id === "x25")!.position;
    expect(edge.to).toBe("x25");
    expect(x25.z).toBe(top);
    // The north closure edge lies UNDER the last tread. The rear wall is on the kiosk,
    // farther north. Check both side walls, the actual rear wall and the overhead clearance.
    const [south, east, north, west] = ringSides(inner).map(f => f(x25.x, x25.y));
    expect(north).toBeCloseTo(0.20747, 5);
    expect(Math.min(south!, east!, west!)).toBeGreaterThan(WALKER_BODY.radiusM);
    expect(ringDistance(kiosk)(x25.x, x25.y)).toBeGreaterThan(WALKER_BODY.radiusM);
    expect(kioskRoof - top).toBeGreaterThan(WALKER_BODY.bodyTopM);
    expect(lowerCeiling - stair.landing).toBeGreaterThan(WALKER_BODY.bodyTopM);
  });
});

describe("Ikebukuro 25 · illustrative lining and handrails", () => {
  it("stays in the surveyed ring and under the kiosk roof, and meets the closure corners", () => {
    const { mesh, dispose } = build();
    const tris = triangles(mesh), points = tris.flat();
    for (const xy of [...inner, ...outer]) expect(points.some(v => v.distanceTo(render(...xy, top)) < epsilon)).toBe(true);
    const inOuter = ringDistance(outer), inKiosk = ringDistance(kiosk);
    expect(points.filter(v => inOuter(v.x, -v.z) < -epsilon)).toEqual([]);
    expect(points.filter(v => v.y < 28.87 || v.y > kioskRoof)).toEqual([]);
    // Above the street only the handrails and their posts, all inside the existing kiosk.
    expect(points.filter(v => v.y > top + 0.001 && inKiosk(v.x, -v.z) < -epsilon)).toEqual([]);
    expect(Math.max(...points.map(v => v.y))).toBeLessThan(top + X25_RAIL.height + 0.03);
    expect(tris.filter(t => new THREE.Triangle(...(t as [THREE.Vector3, THREE.Vector3, THREE.Vector3])).getArea() < 1e-10)).toHaveLength(0);
    expect(tris.length).toBeLessThan(5000);
    dispose();
  });

  it("leaves the whole stair width, the landing and the top step clear", () => {
    const { mesh, dispose } = build();
    const bad = triangles(mesh).map(t => t.map(local)).filter(t =>
      !(t.every(([w]) => w <= 0.1) || t.every(([w]) => w >= W - 0.1) // lining and rails against a long side
        || t.every(([, s, z]) => s <= 0.021 && z >= lowerCeiling - 0.005) // south slab-edge fascia and soffit
        || t.every(([, s, z]) => s >= L - 0.002 && Math.abs(z - top) < 0.001))); // flush sill beyond the top step
    expect(bad).toEqual([]);
    const sideDepth = Math.max(...triangles(mesh).flat().map(local).filter(([, s, z]) => s > 0.03 && s < L && z > x25Tread(s) && z < top)
      .map(([w]) => Math.min(w, W - w)));
    expect(sideDepth).toBeLessThanOrEqual(X25_RAIL.inset + X25_RAIL.radius + 0.001);
    dispose();
  });

  it("identifies the nearest ankle face as the flush north sill below the body", () => {
    const { mesh, dispose } = build();
    const x25 = graph.nodes.find(n => n.id === "x25")!.position;
    const ankle = render(x25.x, x25.y, x25Tread(x25Local(x25.x, x25.y)[1]) + WALKER_BODY.bodyBottomM);
    const closest = new THREE.Vector3();
    let gap = Infinity, witness: THREE.Vector3[] = [];
    for (const t of triangles(mesh)) {
      const d = new THREE.Triangle(t[0], t[1], t[2]).closestPointToPoint(ankle, closest).distanceTo(ankle);
      if (d < gap) { gap = d; witness = t; }
    }
    expect(gap).toBeCloseTo(0.28816, 4);
    expect(witness).toHaveLength(3);
    for (const p of witness) {
      expect(p.y).toBeCloseTo(top, 5);
      expect(local(p)[1]).toBeGreaterThan(L - 0.002);
      expect(p.y).toBeLessThan(ankle.y);
    }
    dispose();
  });

  it("clears the entire walker volume on surveyed treads, both guide paths and both walk directions", async () => {
    const { mesh, dispose } = build();
    const trims = triangles(mesh).map(t => new THREE.Box3().setFromPoints(t.map(frame)));
    const geometry = graph.edges.find(e => e.id === X25_MOUTH.edgeId)!.geometry!;
    const path = geometry.map(p => ({ ...p, z: p.z! }));
    const centreline = path.map(p => render(p.x, p.y, p.z));
    const flight = steps(centreline);
    checkSweep(trims, flight, "graph");
    checkSweep(trims, flight.map(p => {
      const s = x25Local(p.x, -p.z)[1];
      return s >= 0 && s <= L ? p.clone().setY(x25Tread(s)) : p;
    }), "surveyed treads");
    const guide = navmesh.edges.ne_j__x25;
    for (const direction of ["forward", "reverse"] as const) {
      checkSweep(trims, steps(guide[direction].map(([e, n, z]) => render(e!, n!, z!))), "guide " + direction);
    }

    // Include the actual walker's smoothed feet, the run-up under the fascia and the last tread.
    const bounds = new THREE.Box3().setFromPoints(centreline);
    const world = nearby(await buildWorld(), bounds.getCenter(new THREE.Vector3()), bounds.getSize(new THREE.Vector3()).length() / 2 + 3);
    for (const route of [path, [...path].reverse()]) {
      const walker = new ReplayWalker(world);
      expect(walker.spawn(route[0]!)).toBe(true);
      const walked = [walker.pos.clone()];
      for (let i = 1; i < route.length; i++) {
        const a = route[i - 1]!, b = route[i]!, dx = b.x - a.x, dy = b.y - a.y;
        const run = Math.hypot(dx, dy), yaw = yawToward(dx, dy), count = Math.ceil(run / 0.05);
        for (let k = 0; k < count; k++) {
          if (!walker.stepWalk(yaw, SPEED.walk, run / count / SPEED.walk)) throw new Error("Exit 25 blocked at " + walker.enu().join(", "));
          walked.push(walker.pos.clone());
        }
      }
      const end = route.at(-1)!;
      expect(Math.hypot(walker.pos.x - end.x, -walker.pos.z - end.y)).toBeLessThan(0.001);
      checkSweep(trims, walked, "walk to " + end.y);
    }
    dispose();
  }, 60_000);

  it("carries a continuous handrail on both long sides at 0.85 m over the nosings", () => {
    const { mesh, dispose } = build();
    for (let s = X25_RAIL.start + 0.05; s < X25_RAIL.end; s += 0.25) for (const side of [0, W]) {
      const z = x25Pitch(s) + X25_RAIL.height, from = at(W / 2, s, z);
      const hit = new THREE.Raycaster(from, at(side, s, z).sub(from).normalize()).intersectObject(mesh)[0];
      expect(hit, `s ${s.toFixed(2)} side ${side}`).toBeDefined();
      const [w] = local(hit!.point), depth = Math.abs(side - w);
      expect(depth).toBeGreaterThan(X25_RAIL.inset);
      expect(depth).toBeLessThan(X25_RAIL.inset + X25_RAIL.radius + 0.001);
    }
    dispose();
  });

  it("puts no rail, upstand or bar across either end of the opening", () => {
    const { mesh, dispose } = build();
    const open = (from: THREE.Vector3, to: THREE.Vector3) =>
      new THREE.Raycaster(from, to.clone().sub(from).normalize(), 0, from.distanceTo(to)).intersectObject(mesh).length === 0;
    for (const w of [0.3, W / 2, W - 0.3]) for (const h of [0.05, 0.25, 0.9, 1.2, WALKER_BODY.bodyTopM]) {
      expect(open(at(w, 6.99, top + h), at(w, L + 0.3, top + h)), `north ${w} ${h}`).toBe(true);
      expect(open(at(w, 1.0, stair.landing + h), at(w, -0.3, stair.landing + h)), `south ${w} ${h}`).toBe(true);
    }
    dispose();
  });

  it("uses a single non-colliding draw with a depth twin and releases all three resources", () => {
    const finish = build();
    const { mesh } = finish;
    expect(mesh.children).toHaveLength(0);
    expect(mesh.geometry.groups).toHaveLength(0);
    expect(mesh.userData).toMatchObject({ gteki_role: "stairs_ramps", gteki_source: "procedural" });
    expect(Object.keys(finish).sort()).toEqual(["dispose", "mesh"]);
    const twin = mesh.userData.gteki_gtao_twin as THREE.MeshNormalMaterial;
    let released = 0;
    for (const resource of [mesh.geometry, mesh.material, twin]) resource.addEventListener("dispose", () => released++);
    finish.dispose();
    expect(released).toBe(3);
  });
});
