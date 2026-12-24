// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Eye-level viewpoints for one department-store floor, derived from its authored preview plan and validated by rays
 * against the floor's own collision (walls, counters, balustrades) and walk surfaces. Pure: the caller supplies the
 * probe, so tests run against a box world. Renderer frame: x east, y up, z south, metres.
 *
 * Shots are framed from the shopper side. Each counter's open front is read from the floor's visible display boards
 * (a fascia band hangs over the front, a back panel closes the staff side), else from which side is blocked, else it
 * faces the aisle. The aisle view stands in a shop-lined aisle a step short of a foreground counter and looks down the
 * row at a three-quarter angle; the display view stands past one end of a counter on its public side and looks back
 * along its top. Both reject sight lines through display boards that are not colliders.
 */

export type ViewpointId = "aisle" | "display" | "landing" | "entrance";
export const VIEWPOINT_ORDER: readonly ViewpointId[] = ["aisle", "display", "landing", "entrance"];

export type Vec3 = readonly [number, number, number];
export type PlanXZ = readonly [number, number];

/** A counter body on this floor: centre, x and z extents, top height, and its shopper side when the caller knows it. */
export interface CounterBox { x: number; z: number; w: number; d: number; top: number; front?: PlanXZ }
/** One escalator or stair flight touching this floor (its walk surface bounds). */
export interface FlightBox { x: number; zMin: number; zMax: number; yMin: number; yMax: number }
/** One visible display piece on this floor (a box of the frontage kit), world-axis bounds. Not a collider. */
export interface PieceBox { min: Vec3; max: Vec3 }

export interface ViewProbe {
  /** Walk-surface height under (x, z) within 0.35 m of `y`, else null (well, void, outside). */
  floorAt(x: number, z: number, y: number): number | null;
  /** Distance along unit `dir` from `origin` to the first collider, or `max` when nothing is hit. */
  distance(origin: Vec3, dir: Vec3, max: number): number;
}

export interface ViewPlanInput {
  /** Floor plate height and clear height to the ceiling. */
  y: number; clear: number;
  footprint: readonly PlanXZ[];
  /** Main aisle line (the escalator bank's x on this floor). */
  aisleX: number;
  counters: readonly CounterBox[];
  flights: readonly FlightBox[];
  /** Store doors on this floor, with the horizontal unit vector pointing into the store. */
  entrances: readonly { point: PlanXZ; inward: PlanXZ }[];
  /** The floor's visible display pieces (fascias, back panels, goods), for counter fronts and sight lines. */
  pieces?: readonly PieceBox[];
}

export interface ViewPose { id: ViewpointId; eye: Vec3; target: Vec3; fov: number; score: number }

/** Standing eye height of an adult shopper. */
export const EYE_HEIGHT = 1.58;
const FAN = [-0.5, -0.33, -0.16, 0, 0.16, 0.33, 0.5];
/** Counter-height fan: how much of the lower frame is shopfront rather than bare floor. */
const LOW_FAN = [-0.55, -0.41, -0.27, -0.14, 0, 0.14, 0.27, 0.41, 0.55];
/** Rays this long found nothing: they left the building (a door, a missing wall). Stores are under ~130 m. */
const REACH = 160;
const CELL = 2;

export const forward = (yaw: number, pitch = 0): Vec3 =>
  [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
/** Yaw (three.js camera convention, looking down -z at 0) of a horizontal direction. */
export const yawOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export function insidePolygon(points: readonly PlanXZ[], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!, b = points[j]!;
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Pieces bucketed on a 2 m plan grid by centre, for local lookups around one counter. */
function pieceGrid(pieces: readonly PieceBox[]) {
  const grid = new Map<string, PieceBox[]>();
  for (const p of pieces) {
    const k = `${Math.floor((p.min[0] + p.max[0]) / 2 / CELL)},${Math.floor((p.min[2] + p.max[2]) / 2 / CELL)}`;
    const cell = grid.get(k);
    if (cell) cell.push(p); else grid.set(k, [p]);
  }
  return (x0: number, z0: number, x1: number, z1: number, visit: (p: PieceBox) => void) => {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      for (const p of grid.get(`${i},${j}`) ?? []) visit(p);
    }
  };
}

/**
 * Unit horizontal normal of each counter's shopper side, along its short axis. In order: the caller's `front`; the
 * display boards over it (a fascia band high on the front edge, a standing back panel on the staff side, the panel
 * deciding when they disagree); the one side blocked at knee height (a shared back, a wall); toward the main aisle.
 */
export function counterFronts(
  input: Pick<ViewPlanInput, "y" | "aisleX" | "counters" | "pieces" | "footprint">, probe?: Pick<ViewProbe, "distance">,
): PlanXZ[] {
  const { y, counters } = input;
  const near = pieceGrid(input.pieces ?? []);
  const zs = input.footprint.map(p => p[1]);
  const midZ = (Math.min(...zs) + Math.max(...zs)) / 2;
  return counters.map(c => {
    if (c.front) return c.front;
    const longZ = c.d >= c.w;
    const axis = (s: number, alongX = longZ): PlanXZ => alongX ? [s, 0] : [0, s];
    // Boards decide the axis too: a counter with a staff zone behind it can be deeper than it is wide.
    let best = { vote: 0, weight: 0, alongX: longZ };
    for (const k of [0, 2] as const) {
      const l = k === 0 ? 2 : 0;
      const halfS = (k === 0 ? c.w : c.d) / 2, halfL = (k === 0 ? c.d : c.w) / 2;
      const cs = k === 0 ? c.x : c.z, cl = k === 0 ? c.z : c.x;
      const reachS = halfS + 0.45, reachL = halfL + 0.1;
      let fascia = 0, panel = 0;
      near(c.x - (k === 0 ? reachS : reachL), c.z - (k === 0 ? reachL : reachS), c.x + (k === 0 ? reachS : reachL), c.z + (k === 0 ? reachL : reachS), p => {
        const o = (p.min[k]! + p.max[k]!) / 2 - cs, along = (p.min[l]! + p.max[l]!) / 2 - cl;
        if (Math.abs(o) < 0.15 || Math.abs(o) > reachS || Math.abs(along) > reachL) return;
        const sS = p.max[k]! - p.min[k]!, sL = p.max[l]! - p.min[l]!, sY = p.max[1] - p.min[1];
        // Boards only: thin across the counter, long along it.
        if (sS > 0.2 || sL < Math.min(0.5, halfL)) return;
        if (p.min[1] >= c.top + 0.8 && sY <= 0.7) fascia += Math.sign(o) * sL;
        else if (sY >= 0.45 && p.max[1] >= c.top + 0.45 && p.min[1] <= y + 1.35 && sL >= 0.7 * halfL) panel += Math.sign(o) * sL * sY;
      });
      const vote = Math.sign(fascia) - 1.5 * Math.sign(panel), weight = Math.abs(fascia) + Math.abs(panel);
      if (vote && weight > best.weight) best = { vote, weight, alongX: k === 0 };
    }
    if (best.vote) return axis(Math.sign(best.vote), best.alongX);
    const halfS = (longZ ? c.w : c.d) / 2, halfL = (longZ ? c.d : c.w) / 2;
    if (probe) {
      const blocked = [-1, 1].map(s => [-0.5, 0, 0.5].filter(f => {
        const o: Vec3 = longZ ? [c.x + s * (halfS + 0.05), y + 0.5, c.z + f * halfL] : [c.x + f * halfL, y + 0.5, c.z + s * (halfS + 0.05)];
        return probe.distance(o, longZ ? [s, 0, 0] : [0, 0, s], 1.2) < 0.8;
      }).length);
      if (blocked[0]! >= 2 && blocked[1] === 0) return axis(1);
      if (blocked[1]! >= 2 && blocked[0] === 0) return axis(-1);
    }
    return longZ ? axis(Math.sign(input.aisleX - c.x) || 1) : axis(Math.sign(midZ - c.z) || 1);
  });
}

/** Entry distance of a ray into an axis-aligned box, or `far` when it misses within `far`. */
function slab(o: Vec3, d: Vec3, min: Vec3, max: Vec3, far: number) {
  let t0 = 0, t1 = far;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]!) < 1e-9) { if (o[k]! < min[k]! || o[k]! > max[k]!) return far; continue; }
    let a = (min[k]! - o[k]!) / d[k]!, b = (max[k]! - o[k]!) / d[k]!;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return far;
  }
  return t0;
}

export function planViewpoints(input: ViewPlanInput, probe: ViewProbe): ViewPose[] {
  const { y, footprint, counters } = input;
  const eyeH = Math.min(EYE_HEIGHT, Math.max(1.2, input.clear - 0.45));
  const xs = footprint.map(p => p[0]), zs = footprint.map(p => p[1]);
  const bounds = { left: Math.min(...xs), right: Math.max(...xs), front: Math.min(...zs), back: Math.max(...zs) };

  const standable = (x: number, z: number) => {
    if (!insidePolygon(footprint, x, z)) return false;
    const floor = probe.floorAt(x, z, y);
    if (floor === null || Math.abs(floor - y) > 0.12) return false;
    // A step clear of walls and counters at knee and eye height all round.
    for (const h of [0.45, eyeH]) for (let k = 0; k < 8; k++) {
      const dir = forward(k * Math.PI / 4);
      if (probe.distance([x, y + h, z], dir, 1) < 0.5) return false;
    }
    return true;
  };
  /** A horizontal fan across the view: median depth, shortest ray and rays that leave the building. */
  const depth = (eye: Vec3, yaw: number) => {
    const d = FAN.map(o => probe.distance(eye, forward(yaw + o), REACH)).sort((a, b) => a - b);
    return { median: d[3]!, min: d[0]!, misses: d.filter(v => v >= REACH - 1e-6).length };
  };
  const counterCount = (eye: Vec3, yaw: number, near: number, far: number, half: number) => counters.filter(c => {
    const dx = c.x - eye[0], dz = c.z - eye[2], dist = Math.hypot(dx, dz);
    return dist >= near && dist <= far && Math.abs(angleDiff(yawOf(dx, dz), yaw)) <= half;
  }).length;
  const look = (eye: Vec3, yaw: number, pitch: number, dist = 12): Vec3 => {
    const f = forward(yaw, pitch);
    return [eye[0] + f[0] * dist, eye[1] + f[1] * dist, eye[2] + f[2] * dist];
  };

  // Display boards that stand in eye-level sight lines: back panels, case glass frames, fascia returns.
  const boards = (input.pieces ?? []).filter(p => {
    const sx = p.max[0] - p.min[0], sy = p.max[1] - p.min[1], sz = p.max[2] - p.min[2];
    return sy >= 0.3 && Math.max(sx, sz) >= 0.3 && p.max[1] >= y + 1.0 && p.min[1] < y + eyeH + 0.6;
  });
  const boardHit = (o: Vec3, d: Vec3, far: number) => {
    let best = far;
    for (const b of boards) {
      // Skip boxes whose nearest corner is already farther than the best hit.
      const cx = Math.max(b.min[0] - o[0], 0, o[0] - b.max[0]), cz = Math.max(b.min[2] - o[2], 0, o[2] - b.max[2]);
      if (Math.hypot(cx, cz) >= best) continue;
      best = Math.min(best, slab(o, d, b.min, b.max, best));
    }
    return best;
  };
  /** First thing the eye sees along `d`: a collider or a display board. */
  const sight = (o: Vec3, d: Vec3, max: number) => boardHit(o, d, probe.distance(o, d, max));

  const fronts = counterFronts(input, probe);
  // Each counter's frame from its front: n out to the shoppers, t along the front edge, half depth and half length.
  const geo = counters.map((c, i) => {
    const n = fronts[i]!, alongX = Math.abs(n[0]) >= Math.abs(n[1]);
    return { c, n, t: (alongX ? [0, 1] : [1, 0]) as PlanXZ, halfS: (alongX ? c.w : c.d) / 2, halfL: (alongX ? c.d : c.w) / 2 };
  });
  /** Neighbours of counter i: same shopfront line (row) and counters facing it across its aisle, ahead along sgn (0: both ways). */
  const rowOf = (i: number, sgn: number, reach: number) => {
    const { c, n, t } = geo[i]!;
    let row = 0, across = 0;
    for (const [j, g] of geo.entries()) {
      if (j === i) continue;
      const dx = g.c.x - c.x, dz = g.c.z - c.z;
      const along = dx * t[0] + dz * t[1], ahead = sgn ? along * sgn : Math.abs(along), lateral = dx * n[0] + dz * n[1];
      if (ahead < 0.5 || ahead > reach) continue;
      const same = g.n[0] * n[0] + g.n[1] * n[1];
      if (Math.abs(lateral) < 0.8 && same > 0.9) row++;
      else if (lateral > 2.2 && lateral < 10 && same < -0.9) across++;
    }
    return { row, across };
  };
  /** Counters in the view cone whose open front faces the eye, and nearby ones anywhere in the frame showing their backs. */
  const inView = (eye: Vec3, yaw: number, half: number, far: number) => {
    let shown = 0, backs = 0;
    for (const { c, n } of geo) {
      const dx = c.x - eye[0], dz = c.z - eye[2], dist = Math.hypot(dx, dz);
      const off = Math.abs(angleDiff(yawOf(dx, dz), yaw));
      if (dist < 1.2 || dist > far || off > half + 0.25) continue;
      const facing = -(n[0] * dx + n[1] * dz) / dist;
      if (facing > 0.05 && off <= half) shown++;
      else if (facing < -0.2 && dist < 12) backs++;
    }
    return { shown, backs };
  };
  const flightsHere = input.flights.filter(f => Math.abs(f.yMin - y) < 0.35 || Math.abs(f.yMax - y) < 0.35);
  /** Flights filling the near view: an escalator well in the foreground reads as an empty hall. */
  const flightsAhead = (eye: Vec3, yaw: number, far: number) => flightsHere.filter(f => [f.zMin, (f.zMin + f.zMax) / 2, f.zMax].some(z => {
    const dx = f.x - eye[0], dz = z - eye[2];
    return Math.hypot(dx, dz) < far && Math.abs(angleDiff(yawOf(dx, dz), yaw)) < 0.6;
  })).length;
  const poses: ViewPose[] = [];

  // Aisle: a three-quarter view down a shop-lined aisle from the shopper side, a foreground counter off-centre.
  let aisle: ViewPose | null = null, aisleCounter = -1;
  {
    const ranked: { eye: Vec3; yaw: number; score: number; counter: number }[] = [];
    const frame = (eye: Vec3, yaw: number) => {
      if (sight(eye, forward(yaw), 40) < 5) return null;
      const d = depth(eye, yaw);
      if (d.misses > 1 || d.median < 6) return null;
      const low: Vec3 = [eye[0], y + 0.8, eye[2]];
      const busy = LOW_FAN.filter(o => probe.distance(low, forward(yaw + o), 15) < 15 - 1e-6).length / LOW_FAN.length;
      const v = inView(eye, yaw, 0.55, 26);
      return 0.9 * Math.min(v.shown, 12) - 2 * Math.min(v.backs, 6) + 5 * busy + 0.2 * Math.min(d.median, 25)
        - 4 * flightsAhead(eye, yaw, 14) - 3 * d.misses;
    };
    const lines: { i: number; sgn: number; pre: number }[] = [];
    for (const i of geo.keys()) for (const sgn of [1, -1]) {
      const r = rowOf(i, sgn, 22);
      if (r.row >= 1) lines.push({ i, sgn, pre: Math.min(r.row, 8) + 0.7 * Math.min(r.across, 8) });
    }
    // A floor of lone stalls (a restaurant floor's kiosks): frame one of them rather than the bare hall.
    if (!lines.length) for (const i of geo.keys()) for (const sgn of [1, -1]) lines.push({ i, sgn, pre: 0.7 * Math.min(rowOf(i, sgn, 22).across, 8) - 1 });
    lines.sort((a, b) => b.pre - a.pre);
    for (const { i, sgn, pre } of lines.slice(0, 24)) {
      const { c, n, t, halfS, halfL } = geo[i]!;
      // Lateral steps keep the foreground counter about 1.6–3.5 m away.
      for (const lat of [1.5, 2.1, 2.7]) for (const back of [0.6, 1.4]) {
        const ex = c.x + n[0] * (halfS + lat) - t[0] * sgn * (halfL + back);
        const ez = c.z + n[1] * (halfS + lat) - t[1] * sgn * (halfL + back);
        if (!insidePolygon(footprint, ex, ez)) continue;
        const eye: Vec3 = [ex, y + eyeH, ez];
        for (const turn of [0.3, 0.2, 0.42]) {
          const yaw = yawOf(sgn * t[0] * Math.cos(turn) - n[0] * Math.sin(turn), sgn * t[1] * Math.cos(turn) - n[1] * Math.sin(turn));
          const score = frame(eye, yaw);
          if (score !== null) ranked.push({ eye, yaw, score: score + 0.4 * pre - 2 * Math.abs(turn - 0.3), counter: i });
        }
      }
    }
    const pick = () => ranked.sort((a, b) => b.score - a.score).slice(0, 24).find(c => standable(c.eye[0], c.eye[2]));
    let chosen = pick();
    if (!chosen) {
      // No shopfront line to stand in: the longest composed view down a main or side aisle, then across the plate.
      ranked.length = 0;
      const along = Math.max(1.5, (bounds.back - bounds.front) / 40);
      const scan = (eye: Vec3, yaw: number, bias: number) => {
        if (!insidePolygon(footprint, eye[0], eye[2])) return;
        const d = depth(eye, yaw);
        if (d.misses > 1 || d.median < 8) return;
        ranked.push({ eye, yaw, counter: -1, score: Math.min(d.median, 26) + 0.5 * Math.min(d.min, 6)
          + 1.5 * counterCount(eye, yaw, 2, 22, 0.55) - 4 * flightsAhead(eye, yaw, 14) - 6 * d.misses + bias });
      };
      for (const ox of [0, -1.4, 1.4, -3, 3]) for (let z = bounds.front + 1.5; z <= bounds.back - 1.5; z += along) {
        for (const yaw of [0, Math.PI]) scan([input.aisleX + ox, y + eyeH, z], yaw, -0.3 * Math.abs(ox));
      }
      const across = Math.max(1.5, (bounds.right - bounds.left) / 30);
      for (const z of [(bounds.front + bounds.back) / 2, bounds.front + (bounds.back - bounds.front) / 3]) {
        for (let x = bounds.left + 1.5; x <= bounds.right - 1.5; x += across) for (const yaw of [Math.PI / 2, -Math.PI / 2]) scan([x, y + eyeH, z], yaw, -4);
      }
      chosen = pick();
    }
    if (chosen) {
      aisle = { id: "aisle", eye: chosen.eye, target: look(chosen.eye, chosen.yaw, -0.06), fov: 62, score: chosen.score };
      aisleCounter = chosen.counter;
      poses.push(aisle);
    }
  }

  // Display: from the public side, past one end of a stocked counter, looking back along its top at an angle.
  {
    const aisleYaw = aisle ? yawOf(aisle.target[0] - aisle.eye[0], aisle.target[2] - aisle.eye[2]) : null;
    const near = pieceGrid(input.pieces ?? []);
    const options: ViewPose[] = [];
    const ranked = [...geo.entries()].filter(([, g]) => g.c.top >= y + 0.7 && g.c.top <= y + 1.3).map(([i, g]) => {
      const { c } = g, r = rowOf(i, 0, 8);
      let stock = 0;
      near(c.x - c.w / 2, c.z - c.d / 2, c.x + c.w / 2, c.z + c.d / 2, p => {
        const px = (p.min[0] + p.max[0]) / 2, pz = (p.min[2] + p.max[2]) / 2;
        if (Math.abs(px - c.x) <= c.w / 2 && Math.abs(pz - c.z) <= c.d / 2 && p.min[1] >= c.top - 0.08 && p.max[1] <= c.top + 0.7) stock++;
      });
      let pre = 0.5 * Math.min(r.row, 4) + 0.3 * Math.min(r.across, 4) + 0.3 * Math.min(stock, 8);
      if (aisle && aisleYaw !== null) {
        const dx = c.x - aisle.eye[0], dz = c.z - aisle.eye[2], dist = Math.hypot(dx, dz);
        if (Math.abs(angleDiff(yawOf(dx, dz), aisleYaw)) < 0.55 && dist < 20) pre += 1.5 - dist * 0.03;
        if (i === aisleCounter) pre -= 1;
      }
      return { g, pre };
    }).sort((a, b) => b.pre - a.pre).slice(0, 16);
    for (const { g: { c, n, t, halfS, halfL }, pre } of ranked) {
      // The depth and composition bonuses below are at most 5.
      if (options.length && pre + 5 < options[0]!.score) break;
      let found = false;
      for (const sgn of [1, -1]) {
        for (const [out, past] of [[1.4, 0.5], [1.9, 0.9], [1.2, 0.9], [1.6, 1.5], [2.4, 0.6]] as const) {
          const ex = c.x + n[0] * (halfS + out) + t[0] * sgn * (halfL + past);
          const ez = c.z + n[1] * (halfS + out) + t[1] * sgn * (halfL + past);
          if (!insidePolygon(footprint, ex, ez)) continue;
          const eye: Vec3 = [ex, y + eyeH - 0.06, ez];
          // Just inside the front edge, towards the far end: an oblique look along the goods, not a centred stare.
          const inset = halfS - Math.min(0.35, halfS * 0.6);
          const target: Vec3 = [c.x + n[0] * inset - t[0] * sgn * halfL * 0.55, c.top + 0.18, c.z + n[1] * inset - t[1] * sgn * halfL * 0.55];
          const to = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]] as const;
          const len = Math.hypot(...to);
          const dir: Vec3 = [to[0] / len, to[1] / len, to[2] / len];
          if (probe.distance(eye, dir, len) < len * 0.92 || boardHit(eye, dir, len) < len - 0.25) continue;
          const yaw = yawOf(to[0], to[2]);
          // Nothing tall right in the face across the middle of the frame.
          if ([-0.18, 0, 0.18].filter(o => sight(eye, forward(yaw + o), 6) < 2.2).length >= 2) continue;
          // Beyond the counter, the view should keep going (not a wall at arm's length).
          const behind = depth(eye, yaw);
          if (behind.misses > 2 || behind.median < 3.5) continue;
          if (!standable(ex, ez)) continue;
          const v = inView(eye, yaw, 0.5, 18);
          const dist = Math.hypot(ex - c.x, ez - c.z);
          options.push({ id: "display", eye, target, fov: 50, score: pre + 0.15 * Math.min(behind.median, 12)
            + 0.25 * Math.min(v.shown, 8) - 0.8 * Math.min(v.backs, 4) - 0.5 * Math.abs(dist - 2.5) });
          found = true;
          break;
        }
        if (found) break;
      }
      options.sort((a, b) => b.score - a.score);
    }
    if (options[0]) poses.push(options[0]);
  }

  // Landing: stand off the escalator mouth on this floor and look back at the flights.
  {
    const banks: { x: number; zMin: number; zMax: number }[] = [];
    for (const f of flightsHere) {
      const bank = banks.find(b => Math.abs(b.x - f.x) < 3.5 && Math.abs(b.zMin - f.zMin) < 3);
      if (bank) bank.x = (bank.x + f.x) / 2;
      else banks.push({ x: f.x, zMin: f.zMin, zMax: f.zMax });
    }
    let best: ViewPose | null = null;
    for (const b of banks) for (const [end, sign] of [[b.zMax, 1], [b.zMin, -1]] as const) {
      for (const dist of [4.5, 5.5, 3.6, 6.8]) for (const ox of [2.2, -2.2, 3.4, -3.4, 0]) {
        const ex = b.x + ox, ez = end + sign * dist;
        const eye: Vec3 = [ex, y + eyeH, ez];
        const mouth: Vec3 = [b.x, y + 1.0, end];
        const to = [mouth[0] - eye[0], mouth[1] - eye[1], mouth[2] - eye[2]] as const;
        const len = Math.hypot(...to);
        if (probe.distance(eye, [to[0] / len, to[1] / len, to[2] / len], len) < len - 0.6) continue;
        if (!standable(ex, ez)) continue;
        const score = (sign > 0 ? 2 : 0) - Math.abs(dist - 4.8) * 0.3 - Math.abs(Math.abs(ox) - 2.2) * 0.2;
        if (!best || score > best.score) best = { id: "landing", eye, target: [b.x, y + 1.25, end - sign * 3], fov: 60, score };
        break;
      }
    }
    if (best) poses.push(best);
  }

  // Entrance: just inside the threshold, looking into the store.
  {
    let best: ViewPose | null = null;
    for (const e of input.entrances) {
      const [nx, nz] = e.inward;
      for (const s of [1.4, 2.2, 0.9, 3.2]) {
        const ex = e.point[0] + nx * s, ez = e.point[1] + nz * s;
        const eye: Vec3 = [ex, y + eyeH, ez];
        const yaw = yawOf(nx, nz);
        const d = depth(eye, yaw);
        if (d.misses > 1 || d.median < 5) continue;
        if (!standable(ex, ez)) continue;
        const score = Math.min(d.median, 30) - s;
        if (!best || score > best.score) best = { id: "entrance", eye, target: look(eye, yaw, -0.03), fov: 64, score };
        break;
      }
    }
    if (best) poses.push(best);
  }
  return VIEWPOINT_ORDER.flatMap(id => poses.filter(p => p.id === id));
}

export function angleDiff(a: number, b: number) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
