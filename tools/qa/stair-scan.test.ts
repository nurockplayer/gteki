import { describe, expect, it } from "vitest";
import { THREE } from "../../packages/godot/src/geometry-defects.ts";
import { scanStairs } from "../../packages/godot/src/stair-defects.ts";
import { loadStairs } from "./stair-scan.ts";
import { B1_HALLS, X40_FOOT, unionFade } from "../../apps/web/src/explorer/astraIkebukuro.ts";

/**
 * The generated rails too near the walking line on current main, in metres, as issue #2387 lists them.
 * These are defects: the change that fixes a stair deletes its line here, and nothing else in this file.
 */
const NEAR_RAILS: [connector: string, railM: number][] = [];
const BODY_RADIUS_M = 0.3;

/** Connector steel triangles (`#aab2b5`) owned by `edgeId` with every vertex inside the renderer box. */
function edgeSteelTris(roots: THREE.Object3D[], edgeId: string, box: { x: [number, number]; y: [number, number]; z: [number, number] }): number {
  let n = 0;
  const v = new THREE.Vector3(), col = new THREE.Color();
  for (const root of roots) root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.getAttribute || !Array.isArray(m.userData?.edgeRanges)) return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
    const color = m.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
    if (!pos || !color) return;
    const index = m.geometry.index, count = index ? index.count : pos.count;
    const ranges = m.userData.edgeRanges as { start: number; end: number; edgeId?: string; edgeIds?: string[] }[];
    const owns = (vi: number) => ranges.some((r) => vi >= r.start && vi < r.end && (r.edgeId === edgeId || r.edgeIds?.includes(edgeId)));
    for (let i = 0; i + 2 < count; i += 3) {
      const vi = (k: number) => (index ? index.getX(i + k) : i + k);
      if (!owns(vi(0))) continue;
      col.fromBufferAttribute(color, vi(0));
      if (col.getHexString() !== "aab2b5") continue;
      let inside = true;
      for (let k = 0; k < 3 && inside; k++) {
        v.fromBufferAttribute(pos, vi(k)).applyMatrix4(m.matrixWorld);
        inside = v.x >= box.x[0] && v.x <= box.x[1] && v.y >= box.y[0] && v.y <= box.y[1] && v.z >= box.z[0] && v.z <= box.z[1];
      }
      if (inside) n++;
    }
  });
  return n;
}

/** Drawn connector triangles of any material owned by `edgeId` with every vertex inside the renderer box. */
function edgeTris(roots: THREE.Object3D[], edgeId: string, box: { x: [number, number]; y: [number, number]; z: [number, number] }): number {
  let n = 0;
  const v = new THREE.Vector3();
  for (const root of roots) root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.getAttribute || !Array.isArray(m.userData?.edgeRanges)) return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
    if (!pos) return;
    const index = m.geometry.index, count = index ? index.count : pos.count;
    const ranges = m.userData.edgeRanges as { start: number; end: number; edgeId?: string; edgeIds?: string[] }[];
    const owns = (vi: number) => ranges.some((r) => vi >= r.start && vi < r.end && (r.edgeId === edgeId || r.edgeIds?.includes(edgeId)));
    for (let i = 0; i + 2 < count; i += 3) {
      const vi = (k: number) => (index ? index.getX(i + k) : i + k);
      if (!owns(vi(0))) continue;
      let inside = true;
      for (let k = 0; k < 3 && inside; k++) {
        v.fromBufferAttribute(pos, vi(k)).applyMatrix4(m.matrixWorld);
        inside = v.x >= box.x[0] && v.x <= box.x[1] && v.y >= box.y[0] && v.y <= box.y[1] && v.z >= box.z[0] && v.z <= box.z[1];
      }
      if (inside) n++;
    }
  });
  return n;
}

/** Visible stairwell finish triangles (bands, rails, glass) with every vertex inside the renderer box. */
function greyboxStairwellTris(roots: THREE.Object3D[], box: { x: [number, number]; y: [number, number]; z: [number, number] }): number {
  let n = 0;
  const v = new THREE.Vector3();
  for (const root of roots) root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.getAttribute || !m.name.startsWith("greybox-stairwell") || m.name === "greybox-stairwell-seam") return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
    const index = m.geometry.index, count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      let inside = true;
      for (let k = 0; k < 3 && inside; k++) {
        v.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld);
        inside = v.x >= box.x[0] && v.x <= box.x[1] && v.y >= box.y[0] && v.y <= box.y[1] && v.z >= box.z[0] && v.z <= box.z[1];
      }
      if (inside) n++;
    }
  });
  return n;
}

/**
 * The low step riser at Exit 40's stair foot (s40_j__x40), renderer space: the wall's vertical face between the
 * deep-hall floor (y 25.93) and the landing (y 26.1), plane 0.801x + 0.599z = 183.51, at most 0.17 m high.
 */
const onRiserPlane = (p: THREE.Vector3) => Math.abs(0.801 * p.x + 0.599 * p.z - 183.51) < 0.02 && p.x > 130 && p.x < 133 && p.z > 129 && p.z < 132.5;
/** World triangles of the named mesh/role whose three vertices all lie on the riser plane, with their y span. */
function riserPlaneTris(roots: THREE.Object3D[], pick: { name?: string; role?: string }): { yLo: number; yHi: number }[] {
  const out: { yLo: number; yHi: number }[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const root of roots) root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.getAttribute) return;
    if (pick.name !== undefined ? m.name !== pick.name : m.userData.gteki_role !== pick.role) return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute, index = m.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      for (const [v, k] of [[a, 0], [b, 1], [c, 2]] as const) v.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld);
      if (!onRiserPlane(a) || !onRiserPlane(b) || !onRiserPlane(c)) continue;
      out.push({ yLo: Math.min(a.y, b.y, c.y), yHi: Math.max(a.y, b.y, c.y) });
    }
  });
  return out;
}

/** Whether an astra stone triangle covers the renderer-space point p (within 1 cm of its plane and inside it). */
function stoneCoversFace(roots: THREE.Object3D[], p: [number, number, number]): boolean {
  const P = new THREE.Vector3(...p);
  let hit = false;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), n = new THREE.Vector3();
  for (const root of roots) root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (hit || !m.isMesh || m.name !== "astra-ikb-stone" || !m.geometry?.getAttribute) return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute, index = m.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count && !hit; i += 3) {
      a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(m.matrixWorld);
      n.subVectors(b, a).cross(v0.subVectors(c, a));
      const len = n.length();
      if (len < 1e-10 || Math.abs(v1.subVectors(P, a).dot(n)) / len > 0.01) continue;
      v0.subVectors(b, a); v1.subVectors(c, a); v2.subVectors(P, a);
      const d00 = v0.dot(v0), d01 = v0.dot(v1), d11 = v1.dot(v1), d20 = v2.dot(v0), d21 = v2.dot(v1), den = d00 * d11 - d01 * d01;
      if (Math.abs(den) < 1e-12) continue;
      const u = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den;
      if (u >= -1e-4 && w >= -1e-4 && u + w <= 1 + 1e-4) hit = true;
    }
  });
  return hit;
}

/** World positions of the connector steel triangles (`#aab2b5`) owned by `edgeId`. */
function edgeSteelVertices(roots: THREE.Object3D[], edgeId: string): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const v = new THREE.Vector3(), col = new THREE.Color();
  for (const root of roots) root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.getAttribute || !Array.isArray(m.userData?.edgeRanges)) return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
    const color = m.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
    if (!pos || !color) return;
    const index = m.geometry.index, count = index ? index.count : pos.count;
    const ranges = m.userData.edgeRanges as { start: number; end: number; edgeId?: string; edgeIds?: string[] }[];
    const owns = (vi: number) => ranges.some((r) => vi >= r.start && vi < r.end && (r.edgeId === edgeId || r.edgeIds?.includes(edgeId)));
    for (let i = 0; i + 2 < count; i += 3) {
      const vi = (k: number) => (index ? index.getX(i + k) : i + k);
      if (!owns(vi(0))) continue;
      col.fromBufferAttribute(color, vi(0));
      if (col.getHexString() !== "aab2b5") continue;
      for (let k = 0; k < 3; k++) out.push(v.fromBufferAttribute(pos, vi(k)).applyMatrix4(m.matrixWorld).clone());
    }
  });
  return out;
}

/** How many drawn astra stone triangles at height `y` cover the renderer plan point (x, z). */
function stoneLayers(roots: THREE.Object3D[], x: number, z: number, y: number): number {
  let n = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const root of roots) root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name !== "astra-ikb-stone" || !m.geometry?.getAttribute) return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute, index = m.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(m.matrixWorld);
      if (Math.abs((a.y + b.y + c.y) / 3 - y) > 0.02) continue;
      const side = (p: THREE.Vector3, q: THREE.Vector3) => (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x);
      const d1 = side(a, b), d2 = side(b, c), d3 = side(c, a);
      if ((d1 >= -1e-6 && d2 >= -1e-6 && d3 >= -1e-6) || (d1 <= 1e-6 && d2 <= 1e-6 && d3 <= 1e-6)) n++;
    }
  });
  return n;
}

/** Whether a drawn astra stone triangle at height `y` covers the renderer plan point (x, z). */
function stoneCovers(roots: THREE.Object3D[], x: number, z: number, y: number): boolean {
  return stoneLayers(roots, x, z, y) > 0;
}

describe("Ikebukuro", () => {
  const built = loadStairs("ikebukuro");
  it("measures the rails of #2387 and lists those inside the body as obstructions", async () => {
    const { roots, lines } = await built;
    const { rows, clearance } = scanStairs(roots, lines.filter((line) => NEAR_RAILS.some(([id]) => id === line.id)));
    for (const [id, railM] of NEAR_RAILS) {
      const measured = clearance.find((c) => c.connector === id)!.generatedRailM;
      expect.soft(Math.abs(measured! - railM), `${id}: ${measured} m, listed ${railM} m`).toBeLessThanOrEqual(0.05);
      if (railM >= BODY_RADIUS_M) continue;
      const rails = rows.filter((r) => r.kind === "obstruction" && r.connector === id && r.mesh!.path.startsWith("connectors/"));
      expect.soft(rails.length, `${id} obstruction rows`).toBeGreaterThan(0);
    }
  }, 600_000);

  it("draws no loose rail, guard panel or cut floor inside the walking width of the surveyed stairs", async () => {
    const { roots, lines } = await built;
    // These stairs are surveyed and stay out of NEAR_RAILS; each box is renderer space around its flight and head.
    const cases: [id: string, box: { x: [number, number]; y: [number, number]; z: [number, number] }][] = [
      ["n_e__ne_j", { x: [101, 110], y: [26.0, 29.6], z: [-113, -108] }],
      ["ne_j__x26", { x: [100, 111], y: [26.0, 34.0], z: [-109, -91] }],
      ["w_n__x17", { x: [-111, -104], y: [27.5, 34.5], z: [-165, -150] }],
      ["w_nw__x10", { x: [-158, -150], y: [27.5, 34.5], z: [-167, -151] }],
      ["n_c__x22", { x: [70, 82], y: [28.0, 34.5], z: [-119, -113] }],
    ];
    for (const [id, box] of cases) {
      expect(NEAR_RAILS.map(([id]) => id)).not.toContain(id);
      const line = lines.find((l) => l.id === id)!;
      const { rows } = scanStairs(roots, [line]);
      // A connector rail or dark nosing panel, or a stairwell cut band or rail, standing inside the visitor's body.
      const drawn = rows.filter((r) => r.kind === "obstruction" && r.connector === id
        && (r.mesh!.path.startsWith("connectors/") || r.mesh!.path.includes("greybox-stairwell")));
      expect(drawn, JSON.stringify(drawn.map((r) => [r.position, r.mesh?.path]))).toEqual([]);
      // The graph well cut the floor at the stair's foot and head: no floor is lost along the walking line.
      const gaps = rows.filter((r) => r.kind === "floor-gap" && r.connector === id);
      expect(gaps, JSON.stringify(gaps.map((r) => [r.position, r.areaM2]))).toEqual([]);
      // The generated connector draws neither its flights, nor rails nor side panels for this edge.
      expect(edgeTris(roots, id, box)).toBe(0);
      // No stairwell well band, rail or glass is drawn over the stair.
      expect(greyboxStairwellTris(roots, box), id).toBe(0);
    }
  }, 600_000);

  it("lays the deep-hall stone over the landing at the foot of s40_j__x40, with no seam at the hall rect edge", async () => {
    const { roots } = await built;
    // Station floor at 26.1 m from across 28.3 m to the deep hall rect's edge at 29 m: the stone covers both sides.
    for (const [x, z, across] of [[132.47, 129.77, 28.72], [132.6, 129.9, 28.76], [132.243, 129.947, 28.99], [132.573, 130.36, 29.19]] as const) {
      expect(stoneCovers(roots, x, z, 26.1), `stone at R (${x}, 26.1, ${z}), across ${across}`).toBe(true);
    }
  }, 600_000);

  it("keeps the deep-hall stone at full strength across the landing/hall boundary and the step riser", async () => {
    const { roots } = await built;
    // The overlay fades over the union of the B1 hall rects and the Exit 40 landing rect.
    const rects = [...B1_HALLS.map((h) => h.rect), X40_FOOT];
    for (const [x, z, label] of [
      [132.243, 129.947, "landing/hall boundary, across 29.0"],
      [132.47, 129.77, "landing, across 28.7"],
      [131.9333, 129.9367, "step riser, across 29.17"],
    ] as const) {
      expect(unionFade(rects, x, z), `${label} fade at R (${x}, ${z})`).toBeGreaterThanOrEqual(0.95);
    }
    // The floor stone is laid once on both sides of the boundary.
    expect(stoneLayers(roots, 132.47 + 0.0123, 129.77 + 0.0071, 26.1), "stone layers over the landing, across 28.7").toBe(1);
    expect(stoneLayers(roots, 132.573 + 0.0123, 130.36 + 0.0071, 26.1), "stone layers in the deep hall, across 29.1").toBe(1);
    // One floor triangle slopes from the landing (26.10 m) down to the lower hall floor: bare, it shows as a brown triangle.
    expect(stoneLayers(roots, 131.86, 129.393, 26.04), "stone layers on the sloping floor triangle, across 28.8").toBe(1);
  }, 600_000);

  it("stands the s40_j__x40 side rail 0.96 m above its flight line, meets its posts, and keeps the rail clear of the body", async () => {
    const { roots, lines } = await built;
    // The stair stays out of NEAR_RAILS; its generated rail must clear the body, measured as the list test measures it.
    expect(NEAR_RAILS.map(([id]) => id)).not.toContain("s40_j__x40");
    const line = lines.find((l) => l.id === "s40_j__x40")!;
    const { rows, clearance } = scanStairs(roots, [line]);
    const entry = clearance.find((c) => c.connector === "s40_j__x40")!;
    expect(entry.generatedRailM, `s40_j__x40 generated rail at ${JSON.stringify(entry.generatedRailAt)}`).not.toBeNull();
    expect(entry.generatedRailM!, `s40_j__x40 generated rail at ${JSON.stringify(entry.generatedRailAt)}`).toBeGreaterThanOrEqual(BODY_RADIUS_M);
    expect(rows.filter((r) => r.kind === "obstruction" && r.connector === "s40_j__x40" && r.mesh!.path.startsWith("connectors/")), "s40_j__x40 rail obstruction rows").toEqual([]);

    // The steep flight leaves the 26.1 m landing at its first climb and reaches the 29.05 m landing.
    const climb = line.points.map((_, i) => i).filter((i) => line.points[i]!.y > 26.15 && line.points[i]!.y < 29.0);
    const a = line.points[climb[0]! - 1]!, b = line.points[climb.at(-1)! + 1]!;
    const plan = new THREE.Vector2(b.x - a.x, b.z - a.z), L = plan.length(), dir = plan.clone().normalize();
    const u3 = b.clone().sub(a).normalize();
    const flightY = (p: THREE.Vector3) => a.y + ((p.x - a.x) * dir.x + (p.z - a.z) * dir.y) / L * (b.y - a.y);
    const sOf = (p: THREE.Vector3) => (p.x - a.x) * dir.x + (p.z - a.z) * dir.y;
    const latOf = (p: THREE.Vector3) => -((p.x - a.x) * dir.y) + (p.z - a.z) * dir.x;
    const steel = edgeSteelVertices(roots, "s40_j__x40")
      .filter((p) => p.y > 26.2 && sOf(p) > -0.05 && sOf(p) < L + 0.05 && Math.abs(latOf(p)) < 1.2)
      .map((p) => ({ p, s: sOf(p), lat: latOf(p), h: p.y - flightY(p) }));
    // Rail: the cylinder's upper end rings (no post stands near the top; the landing guard begins just below it).
    const railTop = steel.filter((v) => v.s > L - 0.02);
    const perpX = -dir.y, perpZ = dir.x; // the direction `latOf` measures along
    for (const side of [-1, 1]) {
      const sideVerts = railTop.filter((v) => Math.sign(v.lat) === side);
      expect(sideVerts.length, `rail top vertices, side ${side}`).toBeGreaterThan(0);
      const h = sideVerts.reduce((sum, v) => sum + v.h, 0) / sideVerts.length;
      expect(Math.abs(h - 0.96), `rail height above flight line, side ${side}: ${h.toFixed(3)} m`).toBeLessThanOrEqual(0.03);
      const lat = sideVerts.reduce((sum, v) => sum + v.lat, 0) / sideVerts.length;
      // Posts stand between the flight's ends; every steel vertex there is a post corner.
      const posts = steel.filter((v) => v.s > 0.1 && v.s < L - 0.1 && Math.sign(v.lat) === side);
      expect(posts.length, `post vertices on the flight, side ${side}`).toBeGreaterThan(0);
      const axis = new THREE.Vector3(a.x + perpX * lat, a.y + h, a.z + perpZ * lat);
      const distanceToRail = (p: THREE.Vector3) => { const d = p.clone().sub(axis); return d.addScaledVector(u3, -d.dot(u3)).length(); };
      const nearestPost = Math.min(...posts.map((v) => distanceToRail(v.p)));
      // Rail tube radius is 0.026 m: the nearest post corner is inside it, so the posts meet the rail.
      expect(nearestPost, `nearest post corner to the rail axis, side ${side}: ${nearestPost.toFixed(3)} m`).toBeLessThanOrEqual(0.026);
    }
  }, 600_000);

  it("draws no loose rail or post for s40_j__x40 beside the pillar at its foot, and keeps the rest of its rail", async () => {
    const { roots } = await built;
    // The foot end of the side rail and its first post stood 0.4 m behind the foot against the pillar, at
    // R (132.57…132.67, 26.74…26.92, 129.80…129.92).
    expect(edgeSteelTris(roots, "s40_j__x40", { x: [132.45, 132.8], y: [26.2, 27.2], z: [129.65, 130.1] })).toBe(0);
    // Both side rails and their posts stay along the flight above the foot.
    expect(edgeSteelTris(roots, "s40_j__x40", { x: [133.2, 137.2], y: [27.2, 29.6], z: [125.6, 130.6] })).toBeGreaterThan(60);
  }, 600_000);

  it("gives the low step riser at Exit 40's stair foot the stone floor look, with no skirt strip on it", async () => {
    const { roots } = await built;
    // The riser is the wall's vertical face between the deep-hall floor (25.93) and the landing (26.1).
    const step = (ys: { yLo: number; yHi: number }[]) => ys.filter(({ yLo, yHi }) => yLo > 25.9 && yHi < 26.11);
    // No skirt strip lies on the step (before: two clipped triangles on the first face, the whole second face).
    expect(step(riserPlaneTris(roots, { name: "astra-ikb-skirt-wall" }))).toEqual([]);
    // The wall mesh no longer paints it pale: the step's triangles are drawn by a floor-look mesh instead.
    expect(step(riserPlaneTris(roots, { role: "wall" }))).toEqual([]);
    // That mesh shares the floor's material and stands up-facing, so the skin paints it with the floor tile.
    const floor = (() => { let m: THREE.Mesh | undefined; roots.forEach((r) => r.traverseVisible((o) => { const x = o as THREE.Mesh; if (!m && x.isMesh && x.userData.gteki_role === "floor") m = x; })); return m!; })();
    const riser = roots.map((r) => r.getObjectByName("astra-ikb-x40-riser")).find((o) => o) as THREE.Mesh | undefined;
    expect(riser?.material).toBe(floor.material);
    expect(riser!.geometry.getAttribute("normal").count).toBeGreaterThan(0);
    for (let i = 0; i < riser!.geometry.getAttribute("normal").count; i++) {
      expect(riser!.geometry.getAttribute("normal").getY(i), `riser normal ${i}`).toBeGreaterThan(0.99);
    }
    // The hall stone covers both faces of the step. Probe the centroid of each: the first face between the
    // landing edge (132.45, 26.1, 129.25) and (131.64, 25.93, 130.33), the second running down to (130.32, 25.93, 132.1).
    expect(stoneCoversFace(roots, [131.9333, 26.0433, 129.9367])).toBe(true);
    expect(stoneCoversFace(roots, [131.2233, 25.9867, 130.8867])).toBe(true);
    // The real wall above the step on the same plane keeps its paint and skirt.
    expect(riserPlaneTris(roots, { role: "wall" }).some(({ yHi }) => yHi > 26.5)).toBe(true);
    expect(riserPlaneTris(roots, { name: "astra-ikb-skirt-wall" }).some(({ yHi }) => yHi > 26.11)).toBe(true);
  }, 600_000);
});

describe("a flight in a closed shaft", () => {
  const STEPS = 10, RISER = 0.17, TREAD = 0.3, WIDTH = 2, TOP = STEPS * RISER, END = STEPS * TREAD;
  type Box = (name: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, material?: THREE.Material) => void;
  /** Ten steps up from x = 0 between two landings, with walls, end walls and a ceiling around them. */
  function kinds(leaveOut?: string, add?: (box: Box) => void, rightEdge = (_tread: number) => WIDTH / 2): string[] {
    const root = new THREE.Group();
    const box: Box = (name, x0, x1, y0, y1, z0, z1, material = new THREE.MeshBasicMaterial()) => {
      if (name === leaveOut) return;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
      mesh.name = name; mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      root.add(mesh);
    };
    const half = WIDTH / 2;
    box("lower landing", -2, 0, -0.1, 0, -half, half);
    for (let i = 0; i < STEPS; i++) {
      const y = (i + 1) * RISER;
      box(`riser ${i}`, i * TREAD - 0.01, i * TREAD, y - RISER - 0.1, y, -half, half);
      box(`tread ${i}`, i * TREAD, (i + 1) * TREAD, y - 0.05, y, -half, rightEdge(i));
    }
    box("upper landing", END, END + 2, TOP - 0.1, TOP, -half, half);
    box("left wall", -2, END + 2, -0.5, 5, -half - 0.1, -half);
    box("right wall", -2, END + 2, -0.5, 5, half, half + 0.1);
    box("lower end", -2.1, -2, -0.5, 5, -half - 0.1, half + 0.1);
    box("upper end", END + 2, END + 2.1, -0.5, 5, -half - 0.1, half + 0.1);
    box("ceiling", -2.1, END + 2.1, 5, 5.1, -half - 0.1, half + 0.1);
    add?.(box);
    const points = [[-1.5, 0], [0, 0], [END, TOP], [END + 1.5, TOP]].map(([x, y]) => new THREE.Vector3(x, y, 0));
    return [...new Set(scanStairs([root], [{ id: "flight", mode: "stairs", points, streetY: null }]).rows.map((r) => r.kind))];
  }
  it("gives no row when whole", () => expect(kinds()).toEqual([]));
  it("gives a floor gap without one tread", () => expect(kinds("tread 5")).toContain("floor-gap"));
  it("gives a void without one side wall", () => expect(kinds("right wall")).toEqual(["void"]));
  it("gives an obstruction for a beam 1.64 m over the front edge of a tread", () => {
    const front = 5 * TREAD, under = 6 * RISER + 1.64;
    expect(kinds(undefined, (box) => box("beam", front, front + 0.08, under, under + 0.2, -WIDTH / 2, WIDTH / 2))).toEqual(["obstruction"]);
  });
  it("gives a floor gap for treads that end under the body on a side with no wall", () => {
    expect(kinds("right wall", undefined, (tread) => (tread >= 4 && tread <= 6 ? 0.1 : WIDTH / 2))).toContain("floor-gap");
  });
  it("gives a void without one side wall behind a glass guard", () => {
    const glass = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
    expect(kinds("right wall", (box) => box("glass", -2, END + 2, -0.5, 5, WIDTH / 2, WIDTH / 2 + 0.02, glass))).toEqual(["void"]);
  });
});
