import { describe, expect, it } from "vitest";
import { THREE } from "../../packages/godot/src/geometry-defects.ts";
import { scanStairs } from "../../packages/godot/src/stair-defects.ts";
import { loadStairs } from "./stair-scan.ts";

/**
 * The generated rails too near the walking line on current main, in metres, as issue #2387 lists them.
 * These are defects: the change that fixes a stair deletes its line here, and nothing else in this file.
 */
const NEAR_RAILS: [connector: string, railM: number][] = [
  ["n_e__ne_j", 0.18],
  ["ne_j__x26", 0.31],
  ["n_c__x22", 0.34],
  ["w_n__x17", 0.38],
  ["w_nw__x10", 0.38],
];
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

/** Whether a drawn astra stone triangle at height `y` covers the renderer plan point (x, z). */
function stoneCovers(roots: THREE.Object3D[], x: number, z: number, y: number): boolean {
  let hit = false;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const root of roots) root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (hit || !m.isMesh || m.name !== "astra-ikb-stone" || !m.geometry?.getAttribute) return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute, index = m.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count && !hit; i += 3) {
      a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(m.matrixWorld);
      if (Math.abs((a.y + b.y + c.y) / 3 - y) > 0.02) continue;
      const side = (p: THREE.Vector3, q: THREE.Vector3) => (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x);
      const d1 = side(a, b), d2 = side(b, c), d3 = side(c, a);
      if ((d1 >= -1e-6 && d2 >= -1e-6 && d3 >= -1e-6) || (d1 <= 1e-6 && d2 <= 1e-6 && d3 <= 1e-6)) hit = true;
    }
  });
  return hit;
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

  it("lays the deep-hall stone over the landing at the foot of s40_j__x40, with no seam at the hall rect edge", async () => {
    const { roots } = await built;
    // Station floor at 26.1 m from across 28.3 m to the deep hall rect's edge at 29 m: the stone covers both sides.
    for (const [x, z, across] of [[132.47, 129.77, 28.72], [132.6, 129.9, 28.76], [132.243, 129.947, 28.99], [132.573, 130.36, 29.19]] as const) {
      expect(stoneCovers(roots, x, z, 26.1), `stone at R (${x}, 26.1, ${z}), across ${across}`).toBe(true);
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
