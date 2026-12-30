// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Nav, P2 } from "./nav.ts";
import { EXITS, ISLANDS, S, Y, type Door } from "./plan.ts";
import { POSE, route, type Person } from "./people.ts";

export function crowd(low: boolean, nav: Nav, doors: readonly Door[]): Person[] {
  const walkable = (x: number, z: number) => nav.at(x, z, 0)?.floor.id === "street" && nav.clear(x, z, 0, 1.4);
  const list: Person[] = [], n = low ? 0.35 : 1, P = (u: number, y: number, w: number) => { const [x, z] = S.to(u, w); return { x, y, z }; };
  ISLANDS.forEach((s, i) => { for (let k = 0; k < 44 * n; k++) { const side = k % 2 ? 1 : -1, w = s.w0 + 20 + ((k * 37 + i * 11) % Math.floor(s.w1 - s.w0 - 40)), p = P(s.u + side * (2.55 + ((k * 7) % 5) * 0.12), Y.platform, w); if (s.u + 1.9 > s.u && w % 5 < 0) continue; list.push({ ...p, ry: S.angle - (side * Math.PI) / 2 + ((k * 13) % 7) * 0.1 - 0.3, pose: k % 3 ? POSE.phone : POSE.stand, speed: 1 }); } });
  const loop = (pts: [number, number][], y: number, count: number, inner = 0.5, spacing = 0.32) => { const r = route([...pts, ...[...pts].reverse()].map(([u, w]) => P(u, y, w))); for (let k = 0; k < count * n; k++) list.push({ x: 0, y, z: 0, ry: 0, pose: POSE.walk, speed: 1 + ((k * 7) % 5) * 0.12, path: r, s: (r.total * ((k * 0.618) % 1)), side: inner + ((k * 5) % 7) * spacing }); return r; };
  loop([[-95, -63], [105, -63]], Y.b1, 60, 1.55, 0.145).roundEnds = true;
  loop([[-95, -55.5], [105, -55.5]], Y.b1, 26); loop([[-36, -29], [38, -29]], Y.b1, 26); loop([[-30, 3], [37, 3]], Y.b1, 18); loop([[-38, 91], [86, 91]], Y.south, 30); loop([[24, 112], [24, 121], [20, 128], [20, 148]], Y.south, 22);
  const W = (pts: P2[], count: number, spacing = 0.4) => { const r = route([...pts, ...[...pts].reverse()].map(([x, z]) => ({ x, y: 0, z }))); for (let k = 0; k < count * n; k++) list.push({ x: 0, y: 0, z: 0, ry: 0, pose: POSE.walk, speed: 0.95 + ((k * 7) % 5) * 0.12, path: r, s: r.total * ((k * 0.618) % 1), side: 0.4 + ((k * 5) % 7) * spacing }); };
  for (const exit of EXITS) {
    const u = exit.head + (exit.head > exit.foot ? 5 : -5);
    let north = -48, south = -48;
    while (north > -66 && walkable(...S.to(u, north - 1))) north--;
    while (south < -30 && walkable(...S.to(u, south + 1))) south++;
    if (south - north > 12) W([S.to(u, north), S.to(u, south)], 9, exit.id === "west" ? 1 / 6 : 0.4);
  }
  for (const d of doors) if (d.y === 0) { const a = d.x - d.in[0] * 4.2, b = d.z - d.in[1] * 4.2, tx = -d.in[1], tz = d.in[0]; let l = 0, r = 0; while (l < 45 && walkable(a - tx * (l + 2), b - tz * (l + 2))) l += 2; while (r < 45 && walkable(a + tx * (r + 2), b + tz * (r + 2))) r += 2; if (l + r > 12) W([[a - tx * l, b - tz * l], [a + tx * r, b + tz * r]], 12); }
  return list;
}
