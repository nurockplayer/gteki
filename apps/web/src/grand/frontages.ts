// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import surface from "../../../../stations/shinjuku/data/surface.json";
import maruiMen from "./marui-men.json";
import type { Outline } from "./blocks.ts";
import type { P2 } from "./nav.ts";

export const ringOf = (b: Outline): P2[] => {
  const r = b.rings[0]!.map(p => [p[0]!, -p[1]!] as P2), a = r[0]!, z = r[r.length - 1]!;
  if (a[0] === z[0] && a[1] === z[1]) r.pop();
  return r;
};

// PLATEAU 2025 meshes 53394536 and 53394526. Store matches and door positions
// are illustrative. Use the same wall and inward normal inside and outside.
function frontage(id: string, building: Outline, start: number, end: number, fraction: number) {
  const footprint = ringOf(building), a = footprint[start]!, b = footprint[end]!;
  const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
  const point = [a[0] + dx * fraction, a[1] + dz * fraction], inward = [dz / length, -dx / length];
  return { id, footprint, entrance: { level: "1F", point, inward }, note: "入口位置為示意" };
}

const south = surface.buildings.find(b => b.id === "bldg_2bfa431f-9051-426a-9f48-c63c17b8246d:0")!;
export const modeledStores = [
  frontage("shinjuku-marui-men", maruiMen, 2, 3, 0.5), // south wall
  frontage("takashimaya-shinjuku-south", south, 7, 6, 0.3), // west wall
];
