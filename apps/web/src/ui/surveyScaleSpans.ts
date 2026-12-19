// Short unrouted clear patches on the measured floor for an opt-in people-for-scale view. Pure geometry:
// no graph, entrances, routes, actors or authored spots. Computed once when the mode is enabled, never per frame.
import { Vector3 } from "three";
import type { surveyEyeGround } from "./surveyEyeGround.ts";

export type ScaleSpan = { a: Vector3; b: Vector3 };
// Lattice step, points per span (2.4–7.8 m), nearest segment distance, clear gap between padded
// rectangles, endpoint margin (as in sweep), search radius cap, result cap, direction sectors.
const STEP = 0.6, FEW = 5, MANY = 14, NEAR = 2.5, GAP = 1.2, PAD = 0.68, LIMIT = 30, COUNT = 16, SECTORS = 8;

/** Lattice anchored at foot, only on its own level. Every candidate is swept at most once. */
export function surveyScaleSpans(ground: ReturnType<typeof surveyEyeGround>, foot: Vector3, max: number): ScaleSpan[] {
  if (![foot.x, foot.y, foot.z, max].every(Number.isFinite) || max <= 0) return [];
  const n = Math.floor(Math.min(LIMIT, max) / STEP), w = 2 * n + 1, ok = new Uint8Array(w * w);
  const at = (i: number, j: number) => new Vector3(foot.x + i * STEP, foot.y, foot.z + j * STEP);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    if (i * i + j * j <= n * n) { const p = at(i, j); ok[(i + n) * w + j + n] = ground.sweep(p, p, true) === null ? 0 : 1; }
  }
  type Pick = ScaleSpan & { lo: Vector3; hi: Vector3; score: number; sector: number };
  const found: Pick[] = [];
  const push = (a: Vector3, b: Vector3) => {
    const d = b.clone().sub(a), t = Math.max(0, Math.min(1, foot.clone().sub(a).dot(d) / d.lengthSq()));
    if (a.clone().addScaledVector(d, t).distanceTo(foot) < NEAR) return;
    const mid = a.clone().add(b).multiplyScalar(0.5), r = Math.hypot(mid.x - foot.x, mid.z - foot.z);
    const angle = Math.atan2(mid.z - foot.z, mid.x - foot.x) + Math.PI;
    found.push({ a, b, lo: a.clone().min(b).subScalar(PAD), hi: a.clone().max(b).addScalar(PAD),
      score: d.length() / 16 - Math.abs(r - 8) / 8, sector: Math.floor(angle / (2 * Math.PI) * SECTORS) % SECTORS });
  };
  // Maximal runs of clear lattice points along each row (E-W) and column (N-S), cut into overlapping windows.
  for (const ns of [false, true]) for (let u = -n; u <= n; u++) {
    let run = 0;
    for (let t = -n; t <= n + 1; t++) {
      if (t <= n && ok[ns ? (u + n) * w + t + n : (t + n) * w + u + n]) { run++; continue; }
      for (let s = t - run; s + FEW <= t; s += 2) {
        const e = Math.min(t, s + MANY) - 1;
        push(ns ? at(u, s) : at(s, u), ns ? at(u, e) : at(e, u));
      }
      run = 0;
    }
  }
  found.sort((p, q) => q.score - p.score); // stable, so ties keep lattice order
  const chosen: Pick[] = [], free = (p: Pick) => chosen.every(o =>
    p.lo.x - GAP >= o.hi.x || o.lo.x - GAP >= p.hi.x || p.lo.z - GAP >= o.hi.z || o.lo.z - GAP >= p.hi.z);
  // Round-robin over direction sectors so every open direction, including straight ahead, gets a patch.
  for (let added = true; added && chosen.length < COUNT;) {
    added = false;
    for (let s = 0; s < SECTORS && chosen.length < COUNT; s++) {
      for (const p of found) {
        if (p.sector !== s || !free(p)) continue;
        const y = ground.sweep(p.a, p.b, true); // whole swept rectangle, not only the lattice squares
        if (y === null) { p.sector = -1; continue; } // test each candidate at most once
        // Retain the datum for every sample. The rig seats its actual position on the checked floor.
        chosen.push(p);
        added = true;
        break;
      }
    }
  }
  // In a narrow hall a single lane can occupy an entire sightline. Leave one
  // long walk intact and use opposite ends of a second lane for depth cues.
  const spans = chosen.map(({ a, b }) => ({ a, b }));
  const reach = STEP * (FEW - 1);
  if (spans.length < SECTORS) {
    const pair = spans.filter(({ a, b }) => a.distanceTo(b) >= 2 * (reach + PAD) + GAP)[1];
    if (pair) {
      const { a, b } = pair, delta = b.clone().sub(a).setLength(reach);
      pair.b = a.clone().add(delta);
      spans.push({ a: b.clone().sub(delta), b });
    }
  }
  return spans;
}
