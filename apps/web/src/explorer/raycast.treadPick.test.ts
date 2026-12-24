import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { prepareRayTrees } from "./meshBvh.ts";
import { castAll, preferAuthoredGround } from "./raycast.ts";

// ik18-pick / ik18-slab (2026-12-16 JST): a visually modelled stair's own walk support yields to the station's ground 2 cm..0.21 m
// under it, on straight-down rays only, with each level face (top and, drawn DoubleSide, underside) judged on its own.
// Explorer.groundAt casts from feet + stepUp + 5 cm down 1.45 m; `walk` below is that ray.
const MAT = new THREE.MeshBasicMaterial(), BOTH = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), DOWN = new THREE.Vector3(0, -1, 0);
type V = [number, number, number];
/** One mesh from triangles, each wound to face up (+y); level quads are [y, x0, x1] over z -1..1. */
function mesh(tris: V[][], userData: Record<string, unknown> = {}, material: THREE.Material = MAT) {
  const out: number[] = [];
  for (const [a, b, c] of tris as [V, V, V][]) {
    const n = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).cross(new THREE.Vector3(...c).sub(new THREE.Vector3(...a)));
    out.push(...a, ...(n.y < 0 ? c : b), ...(n.y < 0 ? b : c));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  const m = new THREE.Mesh(g, material); Object.assign(m.userData, userData); m.updateMatrixWorld(true);
  return m;
}
const quad = (y: number, x0: number, x1: number): V[][] => [[[x0, y, -1], [x0, y, 1], [x1, y, -1]], [[x1, y, -1], [x0, y, 1], [x1, y, 1]]];
const floor = (...q: [number, number, number][]) => mesh(q.flatMap((r) => quad(...r)));
const helper = (tris: V[][], material?: THREE.Material) => mesh(tris, { connector: true, gtekiStairWalkSupport: true, edgeId: "x" }, material);
// Millimetres; `+ 0` folds -0 (a hit at 0 computed as origin - distance) into 0, so toBe(0) compares heights, not float signs.
const y3 = (v: number | null | undefined) => v === null || v === undefined ? null : Math.round(v * 1000) / 1000 + 0;
const cast = (from: V, dir: THREE.Vector3, far: number, targets: THREE.Object3D[], near = 0) => castAll(new THREE.Raycaster(new THREE.Vector3(...from), dir.clone().normalize(), near, far), targets);
const walk = (x: number, feet: number, targets: THREE.Object3D[]) => y3(cast([x, feet + 0.5, 0.3], DOWN, 1.45, targets)[0]?.point.y);
const raw = (m: THREE.Mesh, ray: THREE.Raycaster) => { const h: THREE.Intersection[] = []; THREE.Mesh.prototype.raycast.call(m, ray, h); return h.map((x) => [y3(x.distance), x.faceIndex]); };
const picked = (m: THREE.Mesh, ray: THREE.Raycaster) => { const h: THREE.Intersection[] = []; m.raycast(ray, h); return h.map((x) => [y3(x.distance), x.faceIndex]); };
const heights = (m: THREE.Mesh, ray: THREE.Raycaster, mine = true) => { const h: THREE.Intersection[] = []; (mine ? m.raycast : THREE.Mesh.prototype.raycast).call(m, ray, h); return h.map((x) => y3(x.point.y)); };
/** The generated pad: a box drawn DoubleSide (greyboxConnectors' physicalMaterial), so a straight-down ray meets top (+y) and underside (-y). */
const pad = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, BOTH); Object.assign(m.userData, { connector: true, gtekiStairWalkSupport: true, edgeId: "x" }); m.updateMatrixWorld(true); return m; };
const slab = (top: number, x0 = -2, x1 = 2) => pad(new THREE.BoxGeometry(x1 - x0, 0.08, 2).translate((x0 + x1) / 2, top - 0.04, 0));

describe("preferAuthoredGround", () => {
  it("stands the walker on the landing one riser under the support, and the support-only probe sees nothing there", () => {
    const f = floor([0, -2, 2]), h = helper(quad(0.164, -2, 2));
    expect(walk(0, 0, [h, f])).toBe(0.164);
    expect(preferAuthoredGround(h, [f])).toBe(true);
    expect(walk(0, 0, [h, f])).toBe(0);
    expect(walk(0, 0.164, [f, h])).toBe(0);
    expect(cast([0, 3, 0.3], DOWN, 6, [h])).toEqual([]);
  });

  it("keeps the support over a hole, more than a riser above the ground below, and past the ray's reach", () => {
    const f = floor([0, -2, 0]), low = floor([-0.3, 0, 1]), h = helper(quad(0.164, -2, 2));
    preferAuthoredGround(h, [f, low]);
    expect(walk(-1, 0, [h, f, low])).toBe(0);
    expect(walk(0.5, 0.164, [h, f, low])).toBe(0.164);
    expect(walk(1.5, 0.164, [h, f, low])).toBe(0.164);
    // Short probes: the ground must lie inside this ray (near..far), or the support stays.
    expect(y3(cast([-1, 0.214, 0.3], DOWN, 0.1, [h, f])[0]?.point.y)).toBe(0.164);
    expect(y3(cast([-1, 0.214, 0.3], DOWN, 0.3, [h, f])[0]?.point.y)).toBe(0);
    expect(y3(cast([-1, 0.214, 0.3], DOWN, 0.3, [h, f], 0.1)[0]?.point.y)).toBe(0);
  });

  it("drops only inside 2 cm..0.21 m: flush, higher than a riser, and under the ground stay", () => {
    for (const [lift, want] of [[0.015, 0.015], [0.025, 0], [0.205, 0], [0.215, 0.215]] as const) {
      const f = floor([0, -2, 2]), h = helper(quad(lift, -2, 2));
      preferAuthoredGround(h, [f]);
      expect(walk(0, 0, [h, f]), `lift ${lift}`).toBe(want);
    }
    const f = floor([0, -2, 2]), buried = helper(quad(-0.05, -2, 2));
    preferAuthoredGround(buried, [f]);
    expect(walk(0, 0, [buried, f])).toBe(0);
    expect(y3(cast([0, 1, 0.3], DOWN, 2, [buried])[0]?.point.y)).toBe(-0.05);
  });

  it("slopes: an up-facing ramp yields only where it is inside the band; a steep face never does", () => {
    const f = floor([0, -2, 2]);
    const ramp = helper([[[-1, 0, -1], [-1, 0, 1], [1, 0.4, -1]], [[1, 0.4, -1], [-1, 0, 1], [1, 0.4, 1]]]);
    preferAuthoredGround(ramp, [f]);
    expect(walk(-0.95, 0, [ramp, f])).toBe(0.01);
    expect(walk(-0.5, 0, [ramp, f])).toBe(0);
    expect(walk(0.1, 0.22, [ramp, f])).toBe(0.22);
    const steep = helper([[[0, 0, -1], [0, 0, 1], [0.1, 0.4, -1]], [[0.1, 0.4, -1], [0, 0, 1], [0.1, 0.4, 1]]]);
    preferAuthoredGround(steep, [f]);
    expect(walk(0.025, 0, [steep, f])).toBe(0.1);
  });

  it("double-sided 8 cm pad: top and underside each yield inside the band; sides, other rays, gaps and higher pads stay", () => {
    const f = floor([0, -2, 0]), p = slab(0.164), down = (x: number) => new THREE.Raycaster(new THREE.Vector3(x, 1, 0.3), DOWN, 0, 2);
    // The fixture meets both level faces, as the real pad did at landing1b and landing2c (top 0.164 then underside 0.084).
    expect(heights(p, down(-1), false)).toEqual([0.164, 0.084]);
    expect(walk(-1, 0, [p, f])).toBe(0.164);
    expect(preferAuthoredGround(p, [f])).toBe(true);
    expect(walk(-1, 0, [p, f])).toBe(0);
    expect(walk(-1, 0.164, [f, p])).toBe(0);
    expect(cast([-1, 1, 0.3], DOWN, 2, [p])).toEqual([]);
    expect(y3(cast([-1, 0.12, 0.3], DOWN, 1, [p, f])[0]?.point.y)).toBe(0); // from inside the pad: the underside alone yields too
    // Over the hole (f ends at x=0) both faces stay, in three's order.
    expect(heights(p, down(1))).toEqual([0.164, 0.084]);
    expect(walk(1, 0.164, [p, f])).toBe(0.164);
    // Side faces and every ray that is not straight down: three's hits, unchanged (0.05/-1 is just off straight down).
    for (const [from, dir] of [[[-3, 0.12, 0.3], new THREE.Vector3(1, 0, 0)], [[3, 0.12, 0.3], new THREE.Vector3(-1, 0, 0)], [[-1, 0.6, 0.3], new THREE.Vector3(0.3, -1, 0)],
      [[-1, 0.6, 0.3], new THREE.Vector3(0.05, -1, 0)], [[-1, -0.2, 0.3], new THREE.Vector3(0, 1, 0)]] as [V, THREE.Vector3][]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(...from), dir.clone().normalize(), 0, 5);
      expect(raw(p, ray).length, `${dir.toArray()}`).toBeGreaterThan(0);
      expect(picked(p, ray), `${dir.toArray()}`).toEqual(raw(p, ray));
    }
    // Each face on its own: [pad top, faces kept on a straight-down ray, walker on floor at 0].
    for (const [top, kept, at] of [[0.26, [0.26], 0.26], [0.105, [], 0], [0.095, [0.015], 0.015], [0.01, [0.01, -0.07], 0.01]] as const) {
      const q = slab(top), g = floor([0, -2, 2]);
      preferAuthoredGround(q, [g]);
      expect(heights(q, down(0)), `top ${top}`).toEqual(kept);
      expect(walk(0, 0, [q, g]), `top ${top}`).toBe(at);
    }
    // A steep pad (faces |normal y| 0.36) is all side: both faces stay although the lower one is 0.19 above the floor.
    const steep = pad(new THREE.BoxGeometry(0.6, 0.08, 2).rotateZ(1.2).translate(0, 0.3, 0)), g = floor([0, -2, 2]);
    preferAuthoredGround(steep, [g]);
    expect(raw(steep, down(0)).length).toBe(2);
    expect(picked(steep, down(0))).toEqual(raw(steep, down(0)));
  });

  it("hidden stairs: a support through the nosings yields to each tread mid-going and stays at the nosing, drawn or not", () => {
    for (const visible of [true, false]) {
      const treads = floor(...[0, 1, 2].map((k) => [k * 0.164, k * 0.3, k * 0.3 + 0.3] as [number, number, number]));
      treads.visible = visible;
      const h = helper([[[0, 0, -1], [0, 0, 1], [0.9, 0.492, -1]], [[0.9, 0.492, -1], [0, 0, 1], [0.9, 0.492, 1]]]);
      preferAuthoredGround(h, [treads]);
      for (let k = 0; k < 3; k++) {
        expect(walk(k * 0.3 + 0.15, k * 0.164, [h, treads]), `tread ${k} mid`).toBe(y3(k * 0.164));
        expect(walk(k * 0.3 + 0.02, k * 0.164, [h, treads]), `tread ${k} nosing`).toBe(y3((k * 0.3 + 0.02) * 0.492 / 0.9));
      }
    }
  });

  it("only straight-down rays: slanted, level and upward rays keep three's hits", () => {
    const f = floor([0, -2, 2]);
    const h = helper([...quad(0.164, -1, 1), [[1, 0, -1], [1, 0.164, -1], [1, 0, 1]], [[1, 0.164, -1], [1, 0.164, 1], [1, 0, 1]]], BOTH);
    preferAuthoredGround(h, [f]);
    for (const [from, dir] of [[[0, 0.6, 0.3], new THREE.Vector3(0.3, -1, 0)], [[0, 0.6, 0.3], new THREE.Vector3(0.06, -1, 0)], [[0, 0.08, 0.3], new THREE.Vector3(1, 0, 0)],
      [[0, -0.2, 0.3], new THREE.Vector3(0, 1, 0)]] as [V, THREE.Vector3][]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(...from), dir.clone().normalize(), 0, 5);
      expect(raw(h, ray).length, `${dir.toArray()}`).toBeGreaterThan(0);
      expect(picked(h, ray), `${dir.toArray()}`).toEqual(raw(h, ray));
    }
  });

  it("keeps three's order and drops only the hits inside the band", () => {
    const f = floor([0, -2, 2]), h = helper([...quad(0.1, -1, 1), ...quad(0.3, -1, 1), ...quad(0.005, -1, 1)]);
    const ray = new THREE.Raycaster(new THREE.Vector3(0.3, 1, 0.3), DOWN, 0, 2), before = raw(h, ray);
    preferAuthoredGround(h, [f]);
    expect(picked(h, ray)).toEqual(before.filter(([, face]) => face! >= 2));
  });

  it("other supports and connectors are not ground, and are not changed", () => {
    const f = floor([0, -2, 0]), other = helper(quad(0.05, -2, 2)), pad = mesh(quad(0.1, -2, 2), { connector: true, edgeId: "y" }), h = helper(quad(0.164, -2, 2));
    preferAuthoredGround(h, [f, other, pad, h]);
    expect(other.raycast).toBe(THREE.Mesh.prototype.raycast);
    expect(pad.raycast).toBe(THREE.Mesh.prototype.raycast);
    expect(y3(cast([1, 1, 0.3], DOWN, 2, [h])[0]?.point.y)).toBe(0.164);
    expect(cast([-1, 1, 0.3], DOWN, 2, [h])).toEqual([]);
  });

  it("an upper tier above the support is not its ground; the ground under it is", () => {
    const f = floor([0, -2, 2]), upper = floor([1, -2, 2]), h = helper(quad(0.164, -2, 2));
    preferAuthoredGround(h, [upper, f]);
    expect(cast([0, 1.5, 0.3], DOWN, 3, [h])).toEqual([]);
    expect(y3(cast([0, 1.5, 0.3], DOWN, 3, [upper, h, f])[0]?.point.y)).toBe(1);
    expect(walk(0, 1, [upper, h, f])).toBe(1);
    expect(walk(0, 0, [upper, h, f])).toBe(0);
  });

  it("uses the ray's layers, instanced and tree-tested ground, and ground added later", () => {
    const hidden = floor([0, -2, 2]); hidden.layers.set(1);
    const a = helper(quad(0.164, -2, 2));
    preferAuthoredGround(a, [hidden]);
    expect(walk(0, 0, [a])).toBe(0.164);

    const inst = new THREE.InstancedMesh(floor([0, -2, 2]).geometry, MAT, 1); inst.setMatrixAt(0, new THREE.Matrix4()); inst.updateMatrixWorld(true);
    const b = helper(quad(0.164, -2, 2));
    preferAuthoredGround(b, [inst]);
    expect(walk(0, 0, [b, inst])).toBe(0);

    const plane = new THREE.Mesh(new THREE.PlaneGeometry(4, 2, 16, 16).rotateX(-Math.PI / 2), MAT); plane.updateMatrixWorld(true);
    prepareRayTrees([plane]);
    const c = helper(quad(0.164, -2, 2));
    preferAuthoredGround(c, [plane]);
    expect(walk(0.37, 0, [c, plane])).toBe(0);

    const list: THREE.Object3D[] = [], d = helper(quad(0.164, -2, 2)), late = floor([0, -2, 2]);
    preferAuthoredGround(d, list);
    expect(walk(0, 0, [d, late])).toBe(0.164);
    list.push(late);
    expect(walk(0, 0, [d, late])).toBe(0);
  });

  it("leaves a support with its own raycast as it is", () => {
    const h = helper(quad(0.164, -2, 2)), mine = () => {};
    h.raycast = mine;
    expect(preferAuthoredGround(h, [floor([0, -2, 2])])).toBe(false);
    expect(h.raycast).toBe(mine);
  });
});
