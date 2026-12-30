import type { Nav, P2 } from "../../../../apps/web/src/grand/nav.ts";
import { B1, EAST, F, ROOF, STAIR } from "./m08-platform-plan.ts";

/** B1 plan in the gate frame. The first aisle of each bank leads out of the paid hall. */
export const BANKS = [
  { z: 0, rows: [[-2.9, -1.93, -0.96, 0.04], [1.46, 2.43, 3.4]] },
  { z: -7.15, rows: [[-1.8, -0.8, 0.2, 1.2, 2.2]] },
];
export const LANES = BANKS.flatMap(({ z, rows }) => {
  let dir = z ? -1 : 1;
  return rows.flatMap(row => row.slice(1).map((right, i) => {
    const left = row[i]!, lane = { left, right, z, dir };
    dir = -dir;
    return lane;
  }));
});
export const PILLARS = [[-5.2, 4.4], [5.2, 4.4], [-5.2, 10], [5.2, 10], [4.75, -5.4], [0.75, -0.2]] as const;
const landing = (u: number, w: number) => EAST.from(...F.to(u, w));
export const LINK: P2[] = [
  landing(STAIR.back, -STAIR.half), landing(61.3, -STAIR.half), [-6, -6.2],
  [-6, -1.35], landing(61.3, STAIR.half), landing(STAIR.back, STAIR.half),
];

/** All walk surfaces arrive together, including both banks and the public side. */
export function addEastHall(nav: Nav, walkerZ: () => number) {
  const link = LINK.map(p => EAST.to(...p));
  nav.floor({ id: "m08-landing", zone: "m08", poly: link, a: 0, b: 0, c: B1 });
  for (const i of [0, 1, 3, 4]) nav.wall(link[i]!, link[i + 1]!, B1, ROOF);
  nav.slab("m08-paid", "m08", EAST, -6, 6, -9.6, 0, B1);
  nav.slab("m08-public", "m08", EAST, -8, 8, 0, 14.4, B1);
  const line = (x: number, z: number, x1: number, z1: number) => nav.line(EAST, x, z, x1, z1, B1, ROOF);
  line(-8, 14.4, 8, 14.4);
  for (const s of [-1, 1]) line(s * 8, 0, s * 8, 14.4);
  line(-6, -9.6, 6, -9.6);
  line(6, -9.6, 6, 0);
  line(-6, -9.6, -6, -6.2);
  line(-6, -1.35, -6, 0);
  for (const [x, z] of PILLARS) nav.ring(Array.from({ length: 12 }, (_, i) =>
    EAST.to(x + 0.42 * Math.cos(i * Math.PI / 6), z + 0.42 * Math.sin(i * Math.PI / 6))), B1, ROOF);
  for (const { z, rows } of BANKS) {
    const half = z ? 6 : 8;
    let end = -half;
    for (const row of rows) {
      line(end, z, row[0]!, z);
      for (const x of row) nav.block(EAST, x - 0.11, x + 0.11, z - 0.76, z + 0.76, B1, B1 + 1);
      end = row[row.length - 1]!;
    }
    line(end, z, half, z);
  }
  // A shutter behind the crossing walker closes as their centre passes the reader.
  const shutters = new Set<() => boolean>();
  for (const { left, right, z, dir } of LANES) {
    const closed = () => (walkerZ() - EAST.z - z) * dir > 0;
    shutters.add(closed);
    nav.line(EAST, left, z, right, z, B1, B1 + 1, closed);
  }
  return shutters;
}
