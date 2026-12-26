// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Plan geometry shared by the station layouts: halls as rectangles in the station's own axis. */
export type Rect = readonly [x0: number, z0: number, x1: number, z1: number];
export interface Gate { readonly id: string; readonly x: number; readonly z: number; readonly half: number; readonly ja: string; readonly en: string }
export interface Side { a: [number, number]; b: [number, number]; /** Unit normal into the hall. */ n: [number, number] }
/** With an even number of lanes a cabinet occupies the centre. Aim at the lane beside it. */
export function gateLayout(width: number) {
  const cab = 0.22, pitch = 0.95 + cab, n = Math.floor((width - 0.6) / pitch);
  return { cab, pitch, n, laneOffset: n % 2 === 0 ? pitch / 2 : 0 };
}

/** Outline of the union of the halls: each rect side minus the stretches another rect continues. */
export function outline(halls: readonly Rect[], doors: readonly Rect[]): Side[] {
  const open = [...halls, ...doors], out: Side[] = [];
  for (const r of halls) {
    const [x0, z0, x1, z1] = r;
    const sides = [
      { fixed: x0, from: z0, to: z1, alongX: false, sign: 1 }, { fixed: x1, from: z0, to: z1, alongX: false, sign: -1 },
      { fixed: z0, from: x0, to: x1, alongX: true, sign: 1 }, { fixed: z1, from: x0, to: x1, alongX: true, sign: -1 },
    ];
    for (const s of sides) {
      let runs: [number, number][] = [[s.from, s.to]];
      const beyond = s.fixed - s.sign * 0.01;
      for (const q of open) {
        if (q === r) continue;
        const [a, b, lo, hi] = s.alongX ? [q[1], q[3], q[0], q[2]] : [q[0], q[2], q[1], q[3]];
        if (beyond <= a || beyond >= b) continue;
        runs = runs.flatMap(([m, n]): [number, number][] => hi <= m || lo >= n ? [[m, n]] : [[m, Math.max(m, lo)], [Math.min(n, hi), n]]).filter(([m, n]) => n - m > 0.01);
      }
      for (const [m, n] of runs) {
        // A side lying inside another hall is not a wall at all.
        out.push(s.alongX ? { a: [m, s.fixed], b: [n, s.fixed], n: [0, s.sign] } : { a: [s.fixed, m], b: [s.fixed, n], n: [s.sign, 0] });
      }
    }
  }
  return out;
}

export interface HallBay { x: number; z: number; yaw: number; w: number }
/** Shopfront bays along hall walls, centred on each wall. `skip` leaves out bays by position. */
export function wallBays(sides: readonly Side[], width: number, skip: (x: number, z: number) => boolean): HallBay[] {
  const out: HallBay[] = [];
  for (const s of sides) {
    const along: [number, number] = [s.b[0] - s.a[0], s.b[1] - s.a[1]], len = Math.hypot(...along), n = Math.floor((len - 1.2) / width);
    for (let i = 0; i < n; i++) {
      const t = (len / 2 + (i - (n - 1) / 2) * width) / len, x = s.a[0] + along[0] * t, z = s.a[1] + along[1] * t;
      if (!skip(x, z)) out.push({ x, z, yaw: Math.atan2(s.n[0], s.n[1]), w: width });
    }
  }
  return out;
}
