import { describe, expect, it } from "vitest";
import { THREE } from "../../packages/godot/src/geometry-defects.ts";
import { scanStairs } from "../../packages/godot/src/stair-defects.ts";
import { loadStairs } from "./stair-scan.ts";

/**
 * The generated rails too near the walking line on current main, in metres, as issue #2387 lists them.
 * These are defects: the change that fixes a stair deletes its line here, and nothing else in this file.
 */
const NEAR_RAILS: [connector: string, railM: number][] = [
  ["s40_j__x40", 0.09],
  ["n_e__ne_j", 0.18],
  ["ne_j__x26", 0.31],
  ["n_c__x22", 0.34],
  ["w_n__x17", 0.38],
  ["w_nw__x10", 0.38],
];
const BODY_RADIUS_M = 0.3;

describe("Ikebukuro", () => {
  it("measures the rails of #2387 and lists those inside the body as obstructions", async () => {
    const { roots, lines } = await loadStairs("ikebukuro");
    const { rows, clearance } = scanStairs(roots, lines.filter((line) => NEAR_RAILS.some(([id]) => id === line.id)));
    for (const [id, railM] of NEAR_RAILS) {
      const measured = clearance.find((c) => c.connector === id)!.generatedRailM;
      expect.soft(Math.abs(measured! - railM), `${id}: ${measured} m, listed ${railM} m`).toBeLessThanOrEqual(0.05);
      if (railM >= BODY_RADIUS_M) continue;
      const rails = rows.filter((r) => r.kind === "obstruction" && r.connector === id && r.mesh!.path.startsWith("connectors/"));
      expect.soft(rails.length, `${id} obstruction rows`).toBeGreaterThan(0);
    }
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
