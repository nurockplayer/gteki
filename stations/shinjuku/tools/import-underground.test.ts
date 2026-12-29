import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("places a decoded LOD4 vertex at its independent EPSG:6697 survey position", async () => {
  // bdry_d7c5c46c-bdec-4e4d-a08e-f919a6683b02, first CityGML vertex
  // (35.692174736175296, 139.69878405584387, TP 30.451), plateau-section vertex 2.
  const { undergroundEnu } = await import("./import-underground.ts");
  const p = undergroundEnu(-3955168.7933088825, 3354371.3719187565, 3700545.167835166);
  expect(p.x).toBeCloseTo(-55.751, 2);
  expect(p.y).toBeCloseTo(574.154, 2);
  expect(p.z).toBeCloseTo(30.451 - 37.5, 1);
});

it("retains the surveyed B1 Promenade floor height in the derived file", () => {
  // 53394536_ubld_6697_op.gml, bdry_fda39502-89a8-4595-b6e4-27a77f75ae1a, TP 30.261.
  const { levels } = JSON.parse(readFileSync(new URL("../data/rail/evidence/underground.json", import.meta.url), "utf8"));
  const floor = Object.entries<unknown[][]>(levels).find(([, rows]) => rows.some(([id]) => id === "fda39502"));
  expect(Number(floor?.[0])).toBeCloseTo(30.261 - 37.5, 1);
});
