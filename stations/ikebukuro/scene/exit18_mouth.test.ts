import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { enuToRenderer } from "../../../packages/geo/src/index.ts";
import graph from "../gteki/graph.json";
import { buildExit18Mouth, fromLocal, toLocal, X18_FRAME, X18_MOUTH, x18MouthQuads, type Enu } from "./exit18_mouth.ts";

const { length: L, width: Wd } = X18_FRAME, { top, wall: t } = X18_MOUTH, MM = 0.002;
const quads = x18MouthQuads(), local = quads.map((q) => q.corners.map(toLocal));
const tops = local.filter((_, i) => quads[i]!.part !== "return"), returns = local.filter((_, i) => quads[i]!.part === "return");
const range = (q: Enu[], k: 0 | 1 | 2) => [Math.min(...q.map((p) => p[k])), Math.max(...q.map((p) => p[k]))] as const;
const covers = (q: Enu[], u: number, w: number) => { const [u0, u1] = range(q, 0), [w0, w1] = range(q, 1); return u > u0 && u < u1 && w > w0 && w < w1; };

/** Every triangle of the shipped station GLB in the closure's frame (identity node transforms, as the scene loads it). */
function surveyed(): { role: string; tri: Enu[] }[] {
  const b = readFileSync(new URL("../gteki/assets/ikebukuro_b1.glb", import.meta.url)), n = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + n).toString("utf8")), bin = 28 + n, out: { role: string; tri: Enu[] }[] = [];
  const at = (a: { bufferView: number; byteOffset?: number }) => bin + (j.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0);
  for (const node of j.nodes) {
    expect(node.matrix ?? node.translation ?? node.rotation ?? node.scale).toBeUndefined();
    for (const prim of j.meshes[node.mesh].primitives) {
      const pa = j.accessors[prim.attributes.POSITION], ia = j.accessors[prim.indices], p0 = at(pa), i0 = at(ia);
      const stride = j.bufferViews[pa.bufferView].byteStride ?? 12;
      const index = (k: number) => (ia.componentType === 5125 ? b.readUInt32LE(i0 + 4 * k) : b.readUInt16LE(i0 + 2 * k));
      const point = (i: number) => toLocal([b.readFloatLE(p0 + i * stride), -b.readFloatLE(p0 + i * stride + 8), b.readFloatLE(p0 + i * stride + 4)]);
      for (let k = 0; k < ia.count; k += 3) out.push({ role: node.name, tri: [point(index(k)), point(index(k + 1)), point(index(k + 2))] });
    }
  }
  return out;
}
const survey = surveyed();
const near = (tri: Enu[], pad = 1) => tri.every(([u, w]) => u > -pad && u < L + pad && w > -pad && w < Wd + pad);

describe("Exit 18 street mouth: survey", () => {
  it("frames the closure the station draws, with x18 on it", () => {
    const lid = survey.filter((s) => s.role === "portals" && near(s.tri, 0.05) && s.tri.every((p) => Math.abs(p[2] - top) < MM));
    expect(lid.length).toBe(2);
    const corners = [[0, 0], [0, Wd], [L, Wd], [L, 0]];
    for (const p of lid.flatMap((s) => s.tri)) expect(corners.some(([u, w]) => Math.hypot(p[0] - u!, p[1] - w!) < MM)).toBe(true);
    const x18 = graph.nodes.find((node) => node.id === "x18")!.position, [u, w] = toLocal([x18.x, x18.y, x18.z]);
    expect(u).toBeGreaterThan(0); expect(u).toBeLessThan(L); expect(w).toBeGreaterThan(0); expect(w).toBeLessThan(Wd);
    expect(Math.abs(x18.z - top)).toBeLessThan(MM);
  });

  it("meets the final authored tread, the side-wall tops and the lower flight's wall where they are", () => {
    const tread = survey.filter((s) => s.role === "stairs_ramps" && near(s.tri, 0.05) && s.tri.every((p) => Math.abs(p[2] - top) < MM)).flatMap((s) => s.tri);
    expect(Math.min(...tread.map((p) => p[0]))).toBeCloseTo(0, 2); // the sill's inner edge, u = 0
    expect(range(tread, 1)[0]).toBeCloseTo(0, 2); expect(range(tread, 1)[1]).toBeCloseTo(Wd, 2);
    const walls = survey.filter((s) => s.role === "wall" && near(s.tri, 0.4)).map((s) => s.tri);
    const plane = (w: number) => walls.filter((tri) => tri.every((p) => Math.abs(p[1] - w) < 0.005)).flat();
    for (const side of [0, Wd]) expect(Math.max(...plane(side).map((p) => p[2]))).toBeCloseTo(top, 2); // coping inner edges
    expect(Math.max(...plane(-t).map((p) => p[2]))).toBeCloseTo(X18_MOUTH.lowerCeiling, 2); // left return foot
  });
});

describe("Exit 18 street mouth: seams and clearance", () => {
  it("tiles the ring around the closure exactly once, flush with the top tread, and nothing over the opening", () => {
    for (const q of tops) for (const p of q) expect(p[2]).toBeCloseTo(top, 6);
    const area = tops.reduce((s, q) => s + (range(q, 0)[1] - range(q, 0)[0]) * (range(q, 1)[1] - range(q, 1)[0]), 0);
    expect(area).toBeCloseTo((L + 2 * t) * (Wd + 2 * t) - L * Wd, 6);
    const bad: string[] = [];
    for (let u = -t - 0.01; u <= L + t + 0.01; u += 0.0137) for (let w = -t - 0.01; w <= Wd + t + 0.01; w += 0.0137) {
      const inRing = u > -t && u < L + t && w > -t && w < Wd + t && !(u > 0 && u < L && w > 0 && w < Wd);
      const edge = [u + t, u, u - L, u - L - t, w + t, w, w - Wd, w - Wd - t].some((d) => Math.abs(d) < 1e-3);
      if (!edge && tops.filter((q) => covers(q, u, w)).length !== (inRing ? 1 : 0)) bad.push(`${u.toFixed(3)},${w.toFixed(3)}`);
    }
    expect(bad).toEqual([]);
  });

  it("closes every outer edge of the ring with a return, corner to corner, and narrows nothing", () => {
    const onReturn = (u: number, w: number, z: number) => returns.some((q) => {
      const [u0, u1] = range(q, 0), [w0, w1] = range(q, 1), [z0, z1] = range(q, 2);
      return u >= u0 - 1e-6 && u <= u1 + 1e-6 && w >= w0 - 1e-6 && w <= w1 + 1e-6 && z >= z0 - 1e-6 && z <= z1 + 1e-6;
    });
    for (let s = 0; s <= 1; s += 0.01) {
      const u = -t + s * (L + 2 * t), w = -t + s * (Wd + 2 * t);
      for (const [pu, pw] of [[u, -t], [u, Wd + t], [-t, w], [L + t, w]]) expect(onReturn(pu!, pw!, top), `${pu} ${pw}`).toBe(true);
    }
    // Adjacent returns share each corner from the top down to the shallower one's foot.
    for (const [cu, cw] of [[-t, -t], [-t, Wd + t], [L + t, -t], [L + t, Wd + t]]) {
      const at = returns.filter((q) => q.some(([u, w]) => Math.abs(u - cu!) < 1e-6 && Math.abs(w - cw!) < 1e-6));
      expect(at.length).toBe(2);
      for (let z = Math.max(...at.map((q) => range(q, 2)[0])); z <= top; z += 0.05) expect(onReturn(cu!, cw!, z)).toBe(true);
    }
    // Nothing above the closure (walker, guide, camera and signs keep their space) and nothing inside the opening's prism.
    for (const q of local) {
      expect(range(q, 2)[1]).toBeLessThanOrEqual(top + 1e-6);
      const [u0, u1] = range(q, 0), [w0, w1] = range(q, 1);
      expect(u1 <= 1e-6 || u0 >= L - 1e-6 || w1 <= 1e-6 || w0 >= Wd - 1e-6).toBe(true);
    }
  });

  it("crosses no surveyed surface: every return stays outside the station's spaces", () => {
    const tol = 0.01, hits: string[] = [];
    for (const q of returns) {
      const k = range(q, 0)[1] - range(q, 0)[0] < 1e-6 ? 0 : 1, c = q[0]![k], o = (1 - k) as 0 | 1;
      const [a0, a1] = range(q, o), [z0, z1] = range(q, 2);
      for (const { role, tri } of survey) {
        if (!near(tri)) continue;
        const d = tri.map((p) => p[k] - c);
        if (d.every((x) => Math.abs(x) < 1e-3)) { // coplanar: may only meet the return's foot
          if (tri.some((p) => p[o] > a0 + tol && p[o] < a1 - tol && p[2] > z0 + tol && p[2] < z1 - tol)) hits.push(`${role} in plane`);
          continue;
        }
        const pts: number[][] = [];
        for (let i = 0; i < 3; i++) {
          const p = tri[i]!, r = tri[(i + 1) % 3]!, dp = d[i]!, dr = d[(i + 1) % 3]!;
          if (Math.abs(dp) < 1e-9) pts.push([p[o], p[2]]);
          else if (dp * dr < 0) { const s = dp / (dp - dr); pts.push([p[o] + s * (r[o] - p[o]), p[2] + s * (r[2] - p[2])]); }
        }
        if (pts.length < 2) continue;
        const [pa, pb] = [pts[0]!, pts[pts.length - 1]!];
        for (let s = 0; s <= 1; s += 0.05) {
          const x = pa[0]! + s * (pb[0]! - pa[0]!), z = pa[1]! + s * (pb[1]! - pa[1]!);
          if (x > a0 + tol && x < a1 - tol && z > z0 + tol && z < z1 - tol) { hits.push(`${role} @${x.toFixed(2)},${z.toFixed(2)}`); break; }
        }
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("Exit 18 street mouth: mesh", () => {
  it("draws the quads in renderer space as one matte stairs_ramps mesh, and frees it once", () => {
    const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(...enuToRenderer({ x, y, z }));
    const { mesh, dispose } = buildExit18Mouth(THREE, toRenderer);
    expect(mesh.userData).toMatchObject({ gteki_role: "stairs_ramps", gteki_source: "procedural" });
    expect(mesh.userData.gteki_gtao_twin).toBeInstanceOf(THREE.MeshNormalMaterial);
    const pos = mesh.geometry.getAttribute("position");
    expect(pos.count).toBe(quads.length * 6);
    const first = toRenderer(...fromLocal(-t, -t, top));
    expect([pos.getX(0), pos.getY(0), pos.getZ(0)]).toEqual([first.x, first.y, first.z].map((v) => Math.fround(v)));
    const spies = ([mesh.geometry, mesh.material, mesh.userData.gteki_gtao_twin] as { dispose(): void }[]).map((o) => vi.spyOn(o, "dispose"));
    dispose();
    for (const s of spies) expect(s).toHaveBeenCalledTimes(1);
  });

  it("backs stair071's wall mounts clear of the measured opening and existing glass guard", () => {
    const renderer = (x: number, y: number, z: number) => new THREE.Vector3(...enuToRenderer({ x, y, z }));
    const { mesh, dispose } = buildExit18Mouth(THREE, renderer);
    const cheeks = mesh.getObjectByName("ikebukuro-x18-rail-cheeks") as THREE.Mesh;
    expect(cheeks.userData.gteki_role).toBe("stairs_ramps");
    expect(cheeks.material).toBe(mesh.material);
    expect(cheeks.userData.gteki_gtao_twin).toBe(mesh.userData.gteki_gtao_twin);
    const pos = cheeks.geometry.getAttribute("position");
    // Test full triangles, not just their corners. At each side the upper stairwell glass is on
    // the 2.20 m graph cut, with 26 mm radius tubing. It ends before the head cap at u = L.
    const flight = graph.edges.find((e) => e.id === "w_n__x18")!.geometry!.slice(-2);
    const [[a, b], [c, d]] = flight.map((p) => toLocal([p.x, p.y, p.z])) as [Enu, Enu];
    const side = (u: number) => b + (d - b) * (u - a) / (c - a);
    const skew = Math.hypot(c - a, d - b) / Math.abs(c - a);
    for (let i = 0; i < pos.count; i += 3) {
      const tri = [i, i + 1, i + 2].map((k) => toLocal([pos.getX(k), -pos.getZ(k), pos.getY(k)]));
      expect(tri.every(([u, w, z]) => u >= -t - MM && u <= L + t + MM && w >= -t - MM && w <= Wd + t + MM
        && z >= top - MM && z <= top + 1)).toBe(true);
      expect(tri.every(([u]) => u > L) || tri.every(([u, w]) => w < 0 && w > side(u) - (1.1 - 0.026) * skew)
        || tri.every(([u, w]) => w > Wd && w > side(u) + (1.1 + 0.026) * skew)).toBe(true);
    }
    // The returns and two exposed mounting plates of gteki_ik_stair_n16_r164_t297_w2741_rails_wall.glb.
    for (const w of [0, Wd]) for (const [u, h, depth] of [[-0.17, 0.731, 0.089], [0.22, 0.78, 0.109], [1.64, 0.06, 0.109]] as const) {
      const at = renderer(...fromLocal(u, w, top + h));
      const toward = renderer(...fromLocal(u, w === 0 ? -t : Wd + t, top + h)).sub(at).normalize();
      const ray = new THREE.Raycaster(at, toward, 0, depth);
      expect(ray.intersectObject(cheeks)[0]?.distance).toBeCloseTo(0.085, 3);
    }
    const freed = vi.spyOn(cheeks.geometry, "dispose");
    dispose();
    expect(freed).toHaveBeenCalledTimes(1);
  });

  it("is wired into the scene as visuals only", () => {
    const src = readFileSync(new URL("./scene.ts", import.meta.url), "utf8");
    expect(src).toMatch(/root\.add\(x18Mouth\.mesh\)/);
    expect(src).toMatch(/x18Mouth\.dispose\(\)/);
    // Not in walkable, colliders, walls or camera blockers: the returned scene names it only in dispose().
    const start = src.indexOf("const scene: StationScene = {"), end = src.indexOf("dispose() {", start);
    expect(start).toBeGreaterThan(0); expect(end).toBeGreaterThan(start);
    expect(src.slice(start, end)).not.toMatch(/x18Mouth/);
  });
});
