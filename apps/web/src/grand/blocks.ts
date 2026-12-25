// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { inside, type P2 } from "./nav.ts";
import { isRedrawn, type Block } from "./plan.ts";

export interface Outline { id: string; rings: number[][][]; height: number }
const ringOf = (b: Outline): P2[] => {
  const r = b.rings[0]!.map(p => [p[0]!, -p[1]!] as P2), a = r[0]!, z = r[r.length - 1]!;
  if (a[0] === z[0] && a[1] === z[1]) r.pop();
  return r;
};
/** Every building once, less those this scene draws itself. */
export function blocksFrom(...lists: readonly (readonly Outline[])[]): Block[] {
  const seen = new Set<string>(), out: Block[] = [];
  for (const b of lists.flat()) {
    if (seen.has(b.id) || isRedrawn(b.id)) continue;
    seen.add(b.id); out.push({ id: b.id, ring: ringOf(b), h: b.height });
  }
  return out;
}

/**
 * The building data stops about 100 m short of Isetan's south side, which left two Marui stores in an open field.
 * These are invented lots on Shinjuku-dōri's bearing; nothing here stands for a real building.
 */
export function filler(blocks: readonly Block[], roads: readonly (readonly P2[])[], doors: readonly { x: number; z: number }[]): Block[] {
  const T: P2 = [0.8803, 0.4744], N: P2 = [-0.4744, 0.8803], o: P2 = [447.3, -469.3], at = (t: number, n: number): P2 => [o[0] + T[0] * t + N[0] * n, o[1] + T[1] * t + N[1] * n], out: Block[] = [];
  const edge = (r: readonly P2[], x: number, z: number) => r.reduce((d, a, i) => { const b = r[(i + 1) % r.length]!, ex = b[0] - a[0], ez = b[1] - a[1], k = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1))); return Math.min(d, Math.hypot(x - a[0] - ex * k, z - a[1] - ez * k)); }, inside(r, x, z) ? 0 : 1e9);
  const near = blocks.filter(b => b.ring.some(p => p[0] > 280)), ways = roads.filter(r => r.some(p => p[0] > 200)); let k = 0;
  for (let i = -8; i < 9; i++) for (let j = -9; j < 13; j++) for (let a = 0; a < 3; a++) for (let c = 0; c < 2; c++) {
    // Blocks of six lots, nine-metre streets between them, and a wide avenue along the store front.
    const t = i * 51 + a * 14 + 4, n = (j < 0 ? j * 43 - 28 : 30 + j * 43) + c * 17, seed = Math.abs(Math.sin(++k * 12.9898) * 43758.5453) % 1, w = 13.2 - seed, d = 16.2 - seed * 1.6;
    const ring = [at(t, n), at(t + w, n), at(t + w, n + d), at(t, n + d)], pts = [...ring, at(t + w / 2, n + d / 2), at(t + w / 2, n), at(t + w / 2, n + d)];
    if (pts.some(p => p[0] < 335 || p[0] > 708 || p[1] < -640 || p[1] > 48)) continue;
    if (pts.some(p => near.some(b => edge(b.ring, p[0], p[1]) < 8) || ways.some(r => edge(r, p[0], p[1]) < 4) || doors.some(q => Math.hypot(q.x - p[0], q.z - p[1]) < 17))) continue;
    out.push({ id: `filler-${k}`, ring, h: 13 + ((seed * 7.3) % 1) * 24 + (seed > 0.94 ? 26 : 0) });
  }
  return out;
}
