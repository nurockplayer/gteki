// Ambient pedestrians for immersion. They walk only along verified graph edge polylines
// (with a small lateral offset), so the crowd never suggests a route the data lacks.
// Presentation: smooth procedural commuters in the style of the player avatar (lathe / superellipsoid
// parts, jacket over shirt, hair cap, rounded shoes with a darker sole, elbow and knee joints), drawn as
// one InstancedMesh per part with per-instance colour; no per-agent objects, no physics.
import type * as THREE_NS from "three";
import type { StationScene } from "@gteki/scene-api";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { buildTripTable, pickDestination, queueLimit } from "./crowd-trips.ts";
import type { TimeBand } from "./time-band.ts";
import { createNpcCast, type NpcStation } from "../../shared/npc/runtime.ts";

interface P3 { x: number; y: number; z: number | null }
interface Edge { id: string; from: string; to: string; verification: string; geometry: P3[]; steps?: boolean; mode?: string }

/** cum: 3D arc length (walking speed); hcum: horizontal distance, the axis crowd_lanes.json is sampled on. */
interface Path { pts: THREE_NS.Vector3[]; cum: number[]; hcum: number[]; length: number; from: string; to: string; lane?: Lane; aisle?: Aisle }
/** Safe lateral extent (m) over each stepM interval of horizontal distance along an edge (the last ends at the end node), from pipeline/build_station.py. */
export interface Lane {
  stepM: number; left: number[]; right: number[];
  /**
   * Opt-in (Shinjuku `?next=1` street runs, 2026-12-16 JST): left/right are measured body clearance. The walker's centre keeps
   * `LANE_SHOULDER_M` (0.2 m) inside each side, so a side under that pushes the centre across the line (signed bounds). The
   * bounds ease between intervals at `LANE_EASE` (0.35 m per m) and always stay inside every interval's own clearance. The
   * caller guarantees left.length === right.length and, for every pair of intervals g metres apart (0 when adjacent),
   * left[j] + right[i] + 0.35 * g >= 0.4, so min <= max everywhere.
   */
  signed?: true;
}
/** Room (m) a walker keeps between its centre and the lane edge. */
const LANE_SHOULDER_M = 0.2;
/** Signed lanes: lateral metres a bound may move per horizontal metre walked. */
const LANE_EASE = 0.35;
/**
 * Measured station lanes (Ikebukuro: multi-interval, unsigned, on a positive TP floor, excluding steps; 2026-12-17 JST).
 * A pinch interval narrows the bound at LANE_PINCH_EASE per metre instead of in one step. Near a corner (a polyline vertex,
 * or the node joining another path) the centre keeps within CORNER_JUMP_M / (2 sin(turn / 2)) of the line, widening by
 * CORNER_EASE per metre away from it, so switching segment or path moves a drawn walker by at most CORNER_JUMP_M.
 */
const LANE_PINCH_EASE = 0.8, CORNER_EASE = 0.8, CORNER_JUMP_M = 0.06;
/** Measured lanes: lateral speed limit of a drawn walker (m/s; walkcurve17, 2026-12-17 JST). Bounds still win when they
 * tighten, which they do at LANE_PINCH_EASE / CORNER_EASE per metre, so a relaxing bound, a cap that stops applying, a turn
 * back or a sidestep moves a walker sideways at most this fast instead of in one frame. */
const LANE_SLEW_MPS = 1.2;
/**
 * Stairs whose guided walk follows the middle (2026-12-30 JST, #2736): people keep at least AISLE_M to their own left of the
 * line, both ways, so the walk between them stays open. The keep-left rule eases in between `from` and `to` metres along the
 * edge. From interval `at` on, left/right replace the lane's clearance. The walkable grid the lanes come from loses the
 * flight between its cells and reads 0 there, which put everyone on the middle line.
 */
interface Aisle { from: number; to: number; at: number; left: number[]; right: number[] }
const AISLE_M = 0.5;
const AISLES: Record<string, Aisle> = {
  // Exit 35, from e_low up. Drawn wall (left, less 0.17 m for its handrail) and parapet (right), less 0.07 m so that a 0.27 m
  // half body fits inside LANE_SHOULDER_M. Intervals 19 to 31; the flight starts at 21.5 m.
  e_low__x35: {
    from: 4, to: 12, at: 19,
    left: [0.94, 0.9, 0.9, 0.91, 0.89, 0.88, 0.86, 0.84, 0.83, 0.81, 0.79, 0.77, 0.76],
    right: [0.56, 0.63, 0.61, 0.62, 0.64, 0.66, 0.69, 0.71, 0.74, 0.76, 0.79, 0.81, 0.84],
  },
};
/** The lane walkers use on an edge: the generated one, with an aisle's drawn clearance in place of its flight. */
export function walkedLane(id: string, lanes: Record<string, Lane>): Lane | undefined {
  const lane = lanes[id], aisle = AISLES[id];
  return lane && aisle ? { ...lane, left: [...lane.left.slice(0, aisle.at), ...aisle.left], right: [...lane.right.slice(0, aisle.at), ...aisle.right] } : lane;
}
/** Aisle corners: half the length (m) of the chord a walker's direction is read from, so a bend never shifts their side at once. */
const AISLE_CHORD_M = 0.6;
/** A polyline segment is level when it rises no more than the graph's 1 mm z precision (plus rounding) at under 0.5 %. */
const LEVEL_RISE_M = 1.5e-3;
const cornerCap = (ax: number, az: number, bx: number, bz: number) => {
  const sinHalf = Math.sqrt(Math.max(0, (1 - (ax * bx + az * bz)) / 2));
  return sinHalf > 1e-6 && Number.isFinite(sinHalf) ? CORNER_JUMP_M / (2 * sinHalf) : Infinity;
};

/**
 * Signed-lane centre bound on one side at horizontal distance `along`: the lowest of every interval's clearance less the
 * shoulder, each raised by LANE_EASE per metre between `along` and that interval. Never above the current interval's own
 * clearance less the shoulder, and continuous along the path (no step when an interval changes).
 */
function signedLaneBound(values: readonly number[], stepM: number, k: number, along: number, ease = LANE_EASE) {
  let bound = values[k]! - LANE_SHOULDER_M;
  for (const step of [-1, 1]) {
    for (let j = k + step; j >= 0 && j < values.length; j += step) {
      const gap = Math.max(0, step < 0 ? along - (j + 1) * stepM : j * stepM - along);
      // Clearances are never negative, so no farther interval can bound tighter than -shoulder + ease * gap.
      if (ease * gap - LANE_SHOULDER_M >= bound) break;
      bound = Math.min(bound, values[j]! - LANE_SHOULDER_M + ease * gap);
    }
  }
  return bound;
}
/** phase: gait phase in radians, advanced by distance walked (one cycle per two steps). bobPhase: the earlier build's bob phase
 * (one cycle per ~1.45 m); it only feeds the near-camera / visibility decisions, which must not change with the new pose. */
interface Agent {
  path: number; forward: boolean; s: number; speed: number; offset: number; phase: number; bobPhase: number; hiddenUntil: number;
  waiting: number;
  stalledAt: { path: number; s: number; time: number } | null;
  /** Path this walker was turned back on by a head-on group turn; it keeps priority there. */
  retreat: number;
  /** Rendered heading while easing into a traffic turn. */
  turnHeading?: number;
  /** Corner cap (see CORNER_JUMP_M) at the node this walker joined `path` from (its `from` end when `forward`), either way along it. */
  bend?: { path: number; forward: boolean; cap: number };
  /** Node this commuter is walking to (a dead-end), or null when it has no onward route to one. */
  dest: string | null;
  /** Seconds spent standing at the front of a gate line this visit. */
  hold: number;
  /** Passed the gate queue on this trip: walks on to the dead-end without queueing again. */
  through: boolean;
}

/** Gate queue (#627): stop this far short of the gate, keep this gap to the person ahead, hold this long. */
export const QUEUE_STOP_M = 1.0;
export const QUEUE_GAP_M = 0.7;
// Centreline clearance for two walkers following opposite sides of a
// pinch. The nearest point may be along the taper, not directly across.
const PASSING_LANES_M = QUEUE_GAP_M * Math.hypot(1, LANE_PINCH_EASE);
export const GATE_HOLD_S = 4;
export const QUEUE_MAX = 6;
/** A queueing walker settles onto a planted gait within this long (s). */
const PLANT_EASE_S = 0.3;
/** A stop-and-go staged walker's gait weight is the share of their speed walked over this long (s). */
const GAIT_WINDOW_S = 0.25;
const WALKER_GAP_M = 0.51;
const PASSING_GAP_M = 0.40;
/** Give non-queue traffic 4 s to make 0.25 m of progress, starting recovery after one quarter of the budget. */
const STALL_RECOVERY_S = 4.0;
const ARRIVAL_GAP_M = 1.0;
const REPLY_CLEARANCE_M = 0.72;
/** Camera distances between which a staged person with a body of their own (`wear`) thins out: gone, whole. */
const WEAR_NEAR_M = 0.9, WEAR_WHOLE_M = 1.4;

/* ------------------------------------------------------------------------------------------ */
/* appearance palettes (sRGB hex; albedos kept realistic so nothing washes out to grey)        */
/* ------------------------------------------------------------------------------------------ */

const SUIT = [0x26364b, 0x38435a, 0x21242b, 0x50433c, 0x1b3151, 0x48555e, 0x234344];
const CASUAL = [0x3a4a3a, 0x54402f, 0x1f2a3a, 0x666a72, 0x76282c, 0x2c4a63, 0x82724f, 0x2b2c30, 0xada791, 0x3a4252];
const KNIT = [0x82858c, 0x2b3a55, 0x6a3835, 0x33503d, 0xcfc8ba, 0x1b1b1e, 0x45506b, 0x8a6a4a, 0x5b4660];
const TRENCH = [0xbfa882, 0xad9670, 0x8a8372, 0xd0c6b0, 0x474c54, 0x2a2f3a, 0x6d5a45];
const SHIRT = [0xe4e5e2, 0xe4e5e2, 0xe4e5e2, 0xbccce2, 0xdcd5c6, 0xd9c3cb, 0x9aa2af, 0xa8bfd8];
const TEE = [0xe4e5e2, 0x2a2c33, 0x7a2a2e, 0x2c4a63, 0xcfc8ba, 0x6b7a5e, 0xc9a24a];
const PANTS = [0x1b1d22, 0x2c3442, 0x5e5649, 0x2f4466, 0x41454c, 0xb0a48a, 0x3b3631, 0x26324a];
const SKIRT = [0x1b1d22, 0x2a3350, 0x6a5a48, 0x80858f, 0xc2b69c, 0x4a2f3a, 0x30343c];
const SKIN = [0xe0bfa3, 0xd5ad8c, 0xc99b7a, 0xe8cdb5, 0xdcb596, 0xc79a79];
const HAIR = [0x16130f, 0x16130f, 0x221b15, 0x2a1f16, 0x3a2b1f, 0x5a4636, 0x8f8f8f, 0x6b4a2e];
const SHOE = [0x14141a, 0x14141a, 0x14141a, 0x3a2a20, 0xdcdcd8, 0x70747b, 0x1f2a44, 0x5a3b2a];
const BAG = [0x292329, 0x25555a, 0x7e4a2b, 0x344864, 0x804139, 0xab895a];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/* ------------------------------------------------------------------------------------------ */
/* small math                                                                                  */
/* ------------------------------------------------------------------------------------------ */

const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const gauss = (x: number, s: number) => Math.exp(-((x * x) / (s * s)));
const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/* ------------------------------------------------------------------------------------------ */
/* gestures: per-person analytic motion from the shared clock, a static seed and the gait      */
/* (no random stream is drawn, so where everyone walks and how they look are unchanged)        */
/* ------------------------------------------------------------------------------------------ */

const frac = (x: number) => x - Math.floor(x);
/** Static gesture seed in [0, 1) for person i (an integer hash, independent of every random stream). */
function gestureSeed(i: number): number {
  let h = Math.imul(i + 0x51ed27, 0x9e3779b1);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
/** Intermittent head check, -1..1: mostly facing ahead, every 3.4-6.6 s a 1-2 s look to one side. */
function headCheck(t: number, seed: number): number {
  const u = t / (3.4 + 3.2 * frac(seed * 5.31)) + seed * 3;
  const f = frac(u);
  return Math.sin(Math.floor(u) * 2.399 + seed * TAU) * smoothstep(0.02, 0.14, f) * (1 - smoothstep(0.34, 0.5, f));
}
const LOW_TWIST = 0.05, LOW_SWAY = 0.03, LOW_GLANCE = 0.12, LOW_CHECK = 0.5;
/** Phone tier: rigid yaw of the whole upper body (shoulder counter-twist walking, slow sway standing) and the
 * head's own yaw on top of it. The vertex shader's crowdTurns() evaluates the same expressions. */
function lowTurns(phase: number, pace: number, seed: number, life: number, t: number, out: { body: number; head: number }) {
  const twist = -LOW_TWIST * (0.8 + 0.4 * frac(seed * 11.3)) * Math.sin(phase + (frac(seed * 7.13) - 0.5) * 0.5) * pace;
  const sway = LOW_SWAY * (1 - pace) * Math.sin(t * (0.45 + 0.25 * frac(seed * 3.7)) + seed * TAU);
  out.body = life * (twist + sway);
  out.head = life * (-0.7 * twist + LOW_GLANCE * pace * Math.sin(t * (0.3 + 0.3 * frac(seed * 2.17)) + seed * 2 * TAU)
    + LOW_CHECK * (1 - pace) * headCheck(t, seed));
}

/** Smooth 1-D function through (x, y) knots (Catmull-Rom). */
function tableFn(pts: readonly (readonly [number, number])[]): (x: number) => number {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  return (x: number) => {
    if (x <= p[0]![0]) return p[0]![1];
    for (let i = 1; i < p.length; i++) {
      if (p[i]![0] >= x) {
        const a = p[Math.max(0, i - 2)]!, b = p[i - 1]!, c = p[i]!, d = p[Math.min(p.length - 1, i + 1)]!;
        return cr(a[1], b[1], c[1], d[1], (x - b[0]) / Math.max(1e-9, c[0] - b[0]));
      }
    }
    return p[p.length - 1]![1];
  };
}

/* ------------------------------------------------------------------------------------------ */
/* body dimensions (m); the model is authored facing +Z, origin on the floor                   */
/* ------------------------------------------------------------------------------------------ */

const HIPS_Y = 0.945; // pelvis pivot height at rest
const THIGH_X = 0.088; // lateral offset of each hip joint
const THIGH_DY = -0.04; // hip joint below the pelvis pivot
const L_THIGH = 0.435;
const L_SHIN = 0.405;
const ANKLE_H = 0.072; // ankle pivot above the sole
const CHEST_DY = 0.14; // chest pivot above the pelvis pivot
const CHEST_Y = HIPS_Y + CHEST_DY; // torso geometry is authored in world y minus this
const SHOULDER_X = 0.165;
const SHOULDER_DY = 0.288;
const L_UPPER_ARM = 0.29;
const L_FOREARM = 0.26;
const HEAD_PIVOT_DY = 0.44; // head pivot above the chest pivot
const HEAD_SCALE = 1.08;
const TORSO_DEPTH = 0.72; // z radius / x radius of the torso section
const TAIL_TOP = 0.99; // waist line where a long coat / skirt starts
const RUB_DROP = 0.36;
const RUB_HIP_BACK = 0.13;

/* ------------------------------------------------------------------------------------------ */
/* walk cycle (foot trajectory after the player avatar: stance is linear so planted feet do not */
/* slide; the swing is a Hermite arc; heel-strike then toe-off pitch)                           */
/* ------------------------------------------------------------------------------------------ */

const BETA = 0.6; // stance fraction of the cycle
interface FootSample { f: number; lift: number; pitch: number }

function sampleFoot(phi: number, stride: number, out: FootSample) {
  const p = phi - Math.floor(phi);
  if (p < BETA) {
    const u = p / BETA;
    out.f = stride * (BETA / 2 - p);
    out.lift = 0;
    out.pitch = 0.3 * (1 - smoothstep(0, 0.22, u)) - 0.29 * smoothstep(0.45, 1, u); // toes up positive
  } else {
    const q = (p - BETA) / (1 - BETA);
    const f0 = (-stride * BETA) / 2, f1 = (stride * BETA) / 2, m = -stride * (1 - BETA);
    const q2 = q * q, q3 = q2 * q;
    out.f = (2 * q3 - 3 * q2 + 1) * f0 + (q3 - 2 * q2 + q) * m + (-2 * q3 + 3 * q2) * f1 + (q3 - q2) * m;
    out.lift = 0.09 * Math.sin(Math.PI * (q + 0.07 * Math.sin(TAU * q))) ** 1.2;
    out.pitch = lerp(-0.29, 0.3, smoothstep(0.1, 0.9, q));
  }
}

/** Nearest gait phase (radians, near `phase`) where both feet are planted in both quality tiers: high-quality
 * double support (cycle fraction in [0, 0.1) or [0.5, 0.6)) and no low-tier swing lift (sin(phase) = 0, i.e.
 * a multiple of pi). */
function plantedPhase(phase: number): number {
  const lower = Math.floor(phase / Math.PI) * Math.PI;
  const upper = lower + Math.PI;
  return phase - lower <= upper - phase ? lower : upper;
}

// The planted foot is a rigid shoe that rolls about its lowest support point: the heel while the toes are up
// (heel-strike, pitch > 0) and the toe edge of the sole while the heel is up (toe-off, pitch < 0), so no sole
// vertex ever goes below the floor and the contact point stays fixed on it. The support points are the actual
// sole vertices of the shoe geometry in use (low and high quality differ), as (z, y) pairs relative to the ankle
// in the flat-foot pose; toe points to +Z.
/** Ankle displacement (from its flat-foot position) that puts the lowest sole vertex on the floor, fixed in z, at pitch th (toes up positive). */
function pivotOffset(th: number, sole: Float64Array, out: { dy: number; dz: number; z0?: number }) {
  const c = Math.cos(th), s = Math.sin(th);
  let low = Infinity, z0 = 0, z1 = 0;
  for (let k = 0; k < sole.length; k += 2) {
    const z = sole[k]!, y = sole[k + 1]!;
    const ry = y * c + z * s;
    if (ry < low) { low = ry; z0 = z; z1 = -y * s + z * c; }
  }
  out.dy = -ANKLE_H - low;
  out.dz = z0 - z1;
  out.z0 = z0; // the contact vertex, at ft.f + z0 along the floor
}

/* ------------------------------------------------------------------------------------------ */
/* geometry                                                                                    */
/* ------------------------------------------------------------------------------------------ */

type V3 = [number, number, number];
/** A cross-section: points c + a cos(t) + b sin(t) (superellipse). a = b = 0 is a pole. */
interface Ring { c: V3; a: V3; b: V3 }
const Yring = (y: number, rx: number, rz = rx, cz = 0, cx = 0): Ring => ({ c: [cx, y, cz], a: [rx, 0, 0], b: [0, 0, rz] });
const Zring = (z: number, hw: number, hh: number, cy: number, cx = 0): Ring => ({ c: [cx, cy, z], a: [hw, 0, 0], b: [0, hh, 0] });

/** The face budget of the whole person, by part: radial segments of each lofted piece (high quality). */
const SEG_HIGH = { torso: 14, torus: 10, head: 14, hair: 10, limb: 8, thigh: 9, shin: 8, shoe: 8, hand: 7, pack: 8 };
/** Low quality: coarser sections (even counts keep the soles flat), one cap step, fewer stations. */
const SEG_LOW = { torso: 8, torus: 6, head: 8, hair: 6, limb: 6, thigh: 6, shin: 6, shoe: 6, hand: 4, pack: 6 };
/** The quality is the one the scene already selects through the head-count: 56 on low, 150 on high. */
export const LOW_QUALITY_MAX_COUNT = 80;

function makeGeometry(THREE: typeof THREE_NS, low: boolean) {
  const SEG = low ? SEG_LOW : SEG_HIGH;
  const CS = low ? 1 : 2; // elliptical cap steps
  const subdivide = (rs: Ring[], sub: number): Ring[] => {
    if (sub <= 1 || rs.length < 3) return rs;
    const flat = rs.map((r) => [...r.c, ...r.a, ...r.b]);
    const out: number[][] = [];
    for (let i = 0; i < flat.length - 1; i++) {
      const p0 = flat[Math.max(0, i - 1)]!, p1 = flat[i]!, p2 = flat[i + 1]!, p3 = flat[Math.min(flat.length - 1, i + 2)]!;
      for (let s = 0; s < sub; s++) out.push(p1.map((_, k) => cr(p0[k]!, p1[k]!, p2[k]!, p3[k]!, s / sub)));
    }
    out.push(flat[flat.length - 1]!);
    return out.map((v) => ({ c: [v[0]!, v[1]!, v[2]!], a: [v[3]!, v[4]!, v[5]!], b: [v[6]!, v[7]!, v[8]!] }));
  };

  /** Round both ends of a ring sequence with elliptical caps (heights in m along the end tangent). */
  const caps = (rs: Ring[], h0: number, h1: number, steps: number): Ring[] => {
    const n = rs.length;
    const out = [...rs];
    const end = (last: Ring, prev: Ring, h: number, put: (r: Ring) => void) => {
      const d: V3 = [last.c[0] - prev.c[0], last.c[1] - prev.c[1], last.c[2] - prev.c[2]];
      const l = Math.hypot(...d) || 1;
      for (let k = 1; k <= steps; k++) {
        const ang = (k / steps) * (Math.PI / 2), sc = Math.cos(ang), sh = Math.sin(ang) * h / l;
        put({
          c: [last.c[0] + d[0] * sh, last.c[1] + d[1] * sh, last.c[2] + d[2] * sh],
          a: [last.a[0] * sc, last.a[1] * sc, last.a[2] * sc],
          b: [last.b[0] * sc, last.b[1] * sc, last.b[2] * sc],
        });
      }
    };
    if (h1 > 0) end(rs[n - 1]!, rs[n - 2]!, h1, (r) => out.push(r));
    if (h0 > 0) end(rs[0]!, rs[1]!, h0, (r) => out.unshift(r));
    return out;
  };

  /** Smooth closed surface through a ring sequence (poles collapse to one vertex). */
  const loft = (rings: Ring[], seg: number, n = 2, closed = false): THREE_NS.BufferGeometry => {
    const pos: number[] = [], idx: number[] = [], start: number[] = [], size: number[] = [];
    const cs: number[] = [], sn: number[] = [];
    for (let k = 0; k < seg; k++) {
      const c = Math.cos((k / seg) * TAU), s = Math.sin((k / seg) * TAU);
      cs.push(Math.sign(c) * Math.abs(c) ** (2 / n));
      sn.push(Math.sign(s) * Math.abs(s) ** (2 / n));
    }
    for (const r of rings) {
      start.push(pos.length / 3);
      if (!closed && Math.abs(r.a[0]) + Math.abs(r.a[1]) + Math.abs(r.a[2]) + Math.abs(r.b[0]) + Math.abs(r.b[1]) + Math.abs(r.b[2]) < 1e-6) {
        pos.push(...r.c);
        size.push(1);
      } else {
        for (let k = 0; k < seg; k++) pos.push(r.c[0] + r.a[0] * cs[k]! + r.b[0] * sn[k]!, r.c[1] + r.a[1] * cs[k]! + r.b[1] * sn[k]!, r.c[2] + r.a[2] * cs[k]! + r.b[2] * sn[k]!);
        size.push(seg);
      }
    }
    const last = closed ? rings.length : rings.length - 1;
    for (let i = 0; i < last; i++) {
      const j = (i + 1) % rings.length;
      const A = start[i]!, B = start[j]!, na = size[i]!, nb = size[j]!;
      if (na === 1 && nb === 1) continue;
      for (let k = 0; k < seg; k++) {
        const k1 = (k + 1) % seg;
        if (na === 1) idx.push(A, B + k, B + k1);
        else if (nb === 1) idx.push(A + k, B, A + k1);
        else idx.push(A + k, B + k, A + k1, A + k1, B + k, B + k1);
      }
    }
    // Orient outward: a closed surface has positive signed volume.
    let vol = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
      vol += pos[a]! * (pos[b + 1]! * pos[c + 2]! - pos[b + 2]! * pos[c + 1]!) - pos[a + 1]! * (pos[b]! * pos[c + 2]! - pos[b + 2]! * pos[c]!) + pos[a + 2]! * (pos[b]! * pos[c + 1]! - pos[b + 1]! * pos[c]!);
    }
    if (vol < 0) for (let t = 0; t < idx.length; t += 3) { const x = idx[t + 1]!; idx[t + 1] = idx[t + 2]!; idx[t + 2] = x; }
    return finish(pos, idx);
  };

  const finish = (pos: number[], idx: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.setAttribute("color", new THREE.Float32BufferAttribute(new Array(pos.length).fill(1), 3));
    return g;
  };

  /** Multiply a baked shading term (ambient occlusion / painted tone, optionally tinted) into the vertex colours. */
  const bake = (g: THREE_NS.BufferGeometry, fn: ((x: number, y: number, z: number, nx: number, ny: number, nz: number) => number) | null, tint?: [number, number, number]) => {
    const p = g.getAttribute("position"), nr = g.getAttribute("normal"), col = g.getAttribute("color");
    for (let i = 0; i < p.count; i++) {
      const v = fn ? fn(p.getX(i), p.getY(i), p.getZ(i), nr.getX(i), nr.getY(i), nr.getZ(i)) : 1;
      col.setXYZ(i, col.getX(i) * v * (tint ? tint[0] : 1), col.getY(i) * v * (tint ? tint[1] : 1), col.getZ(i) * v * (tint ? tint[2] : 1));
    }
    return g;
  };
  const dark = (g: THREE_NS.BufferGeometry, k: number) => bake(g, null, [k, k, k]);

  const merge = (list: THREE_NS.BufferGeometry[]): THREE_NS.BufferGeometry => {
    let nv = 0, ni = 0;
    for (const g of list) { nv += g.getAttribute("position").count; ni += g.index!.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
    let ov = 0, oi = 0;
    for (const g of list) {
      const n = g.getAttribute("position").count;
      pos.set(g.getAttribute("position").array as Float32Array, ov * 3);
      nor.set(g.getAttribute("normal").array as Float32Array, ov * 3);
      col.set(g.getAttribute("color").array as Float32Array, ov * 3);
      const gi = g.index!.array;
      for (let i = 0; i < gi.length; i++) idx[oi + i] = gi[i]! + ov;
      ov += n; oi += gi.length;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    return out;
  };

  const ellipsoid = (rx: number, ry: number, rz: number, seg: number, rows: number) => {
    const rs: Ring[] = [];
    for (let j = 0; j <= rows; j++) {
      const ang = -Math.PI / 2 + (j / rows) * Math.PI;
      rs.push(Yring(ry * Math.sin(ang), rx * Math.cos(ang), rz * Math.cos(ang)));
    }
    return loft(rs, seg);
  };

  /** Torus around a vertical axis (collars). rx, rz: ring radii; tube: half-width and half-height of the section. */
  const torus = (y: number, rx: number, rz: number, tw: number, th: number, seg: number, tubeSeg: number, cz = 0) => {
    const rs: Ring[] = [];
    for (let k = 0; k < seg; k++) {
      const phi = (k / seg) * TAU, rad = Math.hypot(Math.cos(phi) * rz, Math.sin(phi) * rx) || 1;
      const nx = (Math.cos(phi) * rz) / rad, nz = (Math.sin(phi) * rx) / rad; // radial direction in the xz plane
      rs.push({ c: [rx * Math.cos(phi), y, rz * Math.sin(phi) + cz], a: [nx * tw, 0, nz * tw], b: [0, th, 0] });
    }
    return loft(rs, tubeSeg, 2, true);
  };

  /** A tapered limb hanging from its pivot (y = 0) down to -len, ball-capped at both ends. */
  const limb = (len: number, rTop: number, rows: readonly (readonly [number, number])[], rBot: number, seg: number, zs = 1, capBot = rBot) => {
    // low quality keeps only the widest station between the ends
    const kept = low ? [rows.reduce((m, r) => (r[1] > m[1] ? r : m))] : rows;
    const rs: Ring[] = [Yring(0, rTop, rTop * zs), ...kept.map(([t, r]) => Yring(-t * len, r, r * zs)), Yring(-len, rBot, rBot * zs)];
    return loft(caps(rs, rTop, capBot, CS), seg);
  };

  /** Ribbon along a smoothed path (straps). */
  const strap = (pts: V3[], halfW: number, halfT: number, outward: (p: V3) => V3) => {
    const sub = low ? 1 : 2;
    const path: V3[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[Math.min(pts.length - 1, i + 2)]!;
      for (let s = 0; s < sub; s++) path.push([0, 1, 2].map((k) => cr(p0[k]!, p1[k]!, p2[k]!, p3[k]!, s / sub)) as V3);
    }
    path.push(pts[pts.length - 1]!);
    const rs: Ring[] = path.map((p, i) => {
      const q = path[Math.min(path.length - 1, i + 1)]!, o = path[Math.max(0, i - 1)]!;
      const t = new THREE.Vector3(q[0] - o[0], q[1] - o[1], q[2] - o[2]).normalize();
      const on = outward(p);
      const n = new THREE.Vector3(on[0], on[1], on[2]);
      n.addScaledVector(t, -n.dot(t)).normalize();
      const w = new THREE.Vector3().crossVectors(t, n).normalize();
      return { c: p, a: [w.x * halfW, w.y * halfW, w.z * halfW], b: [n.x * halfT, n.y * halfT, n.z * halfT] };
    });
    return loft(caps(rs, halfT, halfT, 1), 4, 5);
  };

  /* ---------------- torso: jacket / coat body, shirt, tail ---------------- */
  const JACKET_HIGH: [number, number][] = [
    [0.85, 0.185], [0.93, 0.176], [1.02, 0.151], [1.12, 0.148], [1.22, 0.161], [1.3, 0.168], [1.36, 0.179], [1.4, 0.172], [1.432, 0.117], [1.453, 0.068],
  ];
  const JACKET: [number, number][] = low ? JACKET_HIGH.filter(([y]) => ![0.93, 1.12, 1.3].includes(y)) : JACKET_HIGH;
  const rJ = tableFn(JACKET);
  const ly = (y: number) => y - CHEST_Y;
  const rLin = (y: number) => {
    for (let i = 1; i < JACKET.length; i++) if (y <= JACKET[i]![0]) return lerp(JACKET[i - 1]![1], JACKET[i]![1], (y - JACKET[i - 1]![0]) / (JACKET[i]![0] - JACKET[i - 1]![0]));
    return JACKET[JACKET.length - 1]![1];
  };
  const torso = loft(caps(JACKET.map(([y, r]) => Yring(ly(y), r, r * TORSO_DEPTH)), 0.014, 0.022, CS), SEG.torso, 2.3);
  bake(torso, (x, y, z, _nx, ny) => {
    const wy = y + CHEST_Y;
    let f = 0.74 + 0.26 * smoothstep(0.85, 1.08, wy);
    f *= 1 - 0.34 * gauss(Math.abs(x) - 0.15, 0.05) * gauss(wy - 1.27, 0.075); // armpit
    f *= 1 - 0.3 * smoothstep(1.43, 1.47, wy); // neck base
    if (z > 0.02 && Math.abs(x) < 0.014 && wy > 0.88 && wy < 1.42) f *= 0.72; // zip / placket line
    f *= 0.9 + 0.1 * smoothstep(-0.1, 0.1, z); // back slightly deeper in tone
    // Tailoring, broad enough for 14 / 8 sections: pressed shoulder line, lapel roll (light edge beside the
    // open V, soft crease outside it), waist drag at the button, hem turn-up and a shoulder-blade drape.
    const ax = Math.abs(x), front = smoothstep(-0.02, 0.04, z);
    const lap = lerp(0.04, 0.12, smoothstep(1.05, 1.42, wy));
    f *= 1 + 0.1 * smoothstep(0.07, 0.13, ax) * gauss(wy - 1.42, 0.035);
    f *= 1 + front * smoothstep(1.02, 1.12, wy) * (0.12 * gauss(ax - lap, 0.03) - 0.15 * gauss(ax - lap - 0.05, 0.03));
    // Form and seams for the flat IBL: sides turn away from the key, a shoulder-yoke seam, a back centre seam, a stronger up-facing lift.
    f *= 1 - 0.1 * smoothstep(0.1, 0.17, ax) * smoothstep(0.9, 1.1, wy) - 0.07 * gauss(wy - 1.355, 0.02) - 0.06 * (1 - front) * gauss(x, 0.02) * smoothstep(0.95, 1.1, wy);
    f *= 1 - 0.07 * front * gauss(wy - 1.04, 0.05) * gauss(ax - 0.1, 0.05);
    f *= 1 - 0.1 * gauss(wy - 0.86, 0.03);
    f *= 1 - 0.06 * (1 - front) * gauss(wy - 1.2, 0.06);
    return f * (1 + 0.1 * clamp(ny, 0, 1));
  });

  // Open-collar shirt: light V panel just proud of the coat front + a collar band around the neck.
  const panelCols = low ? 4 : 5;
  const ppos: number[] = [], pidx: number[] = [];
  const panelYs = low ? [1.452, 1.435, 1.4, 1.36, 1.22, 1.02] : [1.452, 1.435, 1.4, 1.36, 1.3, 1.22, 1.12, 1.03]; // includes the jacket's own stations: no chord cuts a corner
  const panelRows = panelYs.length;
  for (let j = 0; j < panelRows; j++) {
    const y = panelYs[j]!;
    const w = lerp(0.0, 0.44, smoothstep(1.02, 1.42, y) ** 0.8);
    for (let i = 0; i < panelCols; i++) {
      // on the lofted surface (linear between the stations, superellipse section), a little proud of it
      const phi = lerp(-w, w, i / (panelCols - 1)), r = rLin(y) + 0.009;
      ppos.push(r * Math.sign(phi) * Math.abs(Math.sin(phi)) ** (2 / 2.3), ly(y), r * TORSO_DEPTH * Math.cos(phi) ** (2 / 2.3));
    }
  }
  for (let j = 0; j < panelRows - 1; j++) for (let i = 0; i < panelCols - 1; i++) {
    const a = j * panelCols + i, b = a + 1, c = a + panelCols, d = c + 1;
    pidx.push(a, c, b, b, c, d);
  }
  let panel = finish(ppos, pidx);
  if (panel.getAttribute("normal").getZ(Math.floor(panelCols / 2)) < 0) { // face outward (+Z at the front)
    for (let t = 0; t < pidx.length; t += 3) { const x = pidx[t + 1]!; pidx[t + 1] = pidx[t + 2]!; pidx[t + 2] = x; }
    panel.dispose();
    panel = finish(ppos, pidx);
  }
  bake(panel, (x, y) => {
    const wy = y + CHEST_Y;
    // + the neck hollow above the V stays in shadow so the lit panel edge reads against the coat
    return (0.7 + 0.3 * smoothstep(1.0, 1.4, wy)) * (1 - 0.4 * smoothstep(0.03, 0.06, Math.abs(x)) * smoothstep(1.46, 1.3, wy)) * (1 - 0.18 * smoothstep(1.41, 1.45, wy));
  });
  const collar = torus(ly(1.452), 0.062, 0.055, 0.012, 0.019, SEG.torus, low ? 3 : 4);
  bake(collar, (_x, _y, z, _nx, ny) => (0.85 + 0.15 * smoothstep(-0.05, 0.05, z)) * (0.82 + 0.18 * smoothstep(-0.6, 0.6, ny))); // lit top edge, shaded under-roll
  const shirt = merge([panel, collar]);

  // Cut a single bell into matching front/back panels after smoothing. The second
  // desktop instance faces backwards. Phones draw the complete bell once.
  const HIP_Y = HIPS_Y + THIGH_DY;
  const skirt = loft(
    caps([Yring(TAIL_TOP - HIP_Y, .139, .074), Yring(0, .16, .099), Yring(.85 - HIP_Y, .177, .117),
      Yring(.80 - HIP_Y, .181, .141), Yring(.68 - HIP_Y, .201, .18), Yring(.5 - HIP_Y, .225, low ? .26 : .225)], .012, .01, 1),
    low ? SEG.thigh : 2 * SEG.thigh, 3.2,
  );
  if (!low) {
    const triangles = skirt.getIndex()!, points = skirt.getAttribute("position"), front: number[] = [];
    for (let t = 0; t < triangles.count; t += 3) {
      const a = triangles.getX(t), b = triangles.getX(t + 1), c = triangles.getX(t + 2);
      if (points.getZ(a) + points.getZ(b) + points.getZ(c) > 0) front.push(a, b, c);
    }
    skirt.setIndex(front);
  }
  // Three soft drape folds opening toward the hem, and the hem's turned edge.
  bake(skirt, (x, y, z) => (0.66 + 0.34 * smoothstep(-0.45, -0.02, y)) * (0.92 + 0.08 * smoothstep(-0.1, 0.1, z))
    * (1 - 0.07 * smoothstep(-0.05, -0.4, y) * (0.5 + 0.5 * Math.cos(3 * Math.atan2(x, z)))) * (1 - 0.08 * smoothstep(-0.38, -0.43, y)));

  /* ---------------- head: skull + neck + ears + eyes ---------------- */
  const HC = 0.05; // skull centre above the head pivot
  const wx = 0.0775, wz = 0.098, hh = 0.1075;
  // Face contour: cheekbone width, then a jaw that tapers under the cheek to a narrower chin set a little forward.
  const kx = (ny: number) => 1 - 0.4 * (ny < 0 ? -ny : 0) ** 1.4 + 0.025 * gauss(ny + 0.1, 0.25);
  const kz = (ny: number) => 1 - 0.2 * (ny < 0 ? -ny : 0) ** 1.4;
  const cz = (ny: number) => 0.004 + 0.012 * smoothstep(-0.35, -0.85, ny);
  const skullRings: Ring[] = [];
  const SROWS = low ? 6 : 10;
  for (let j = 0; j <= SROWS; j++) {
    const ang = -Math.PI / 2 + (j / SROWS) * Math.PI, ny = Math.sin(ang), sc = Math.cos(ang);
    skullRings.push(Yring(HC + ny * hh, wx * kx(ny) * sc, wz * kz(ny) * sc, cz(ny)));
  }
  const frontZ = (x: number, y: number) => {
    const ny = clamp((y - HC) / hh, -1, 1), nx = x / (wx * kx(ny));
    return Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)) * wz * kz(ny) + cz(ny);
  };
  const skull = loft(skullRings, SEG.head);
  bake(skull, (x, y, z, _nx, ny) => {
    let f = 1 - 0.26 * smoothstep(-0.2, -0.9, ny) * smoothstep(HC - 0.03, HC - 0.07, y);
    if (Math.abs(x) > 0.07) f *= 0.93;
    // Painted relief on the front only: eye sockets, upper-lid crease, forehead toward the hairline, temples.
    const m = smoothstep(0.03, 0.07, z), ax = Math.abs(x), u = (y - HC) / hh;
    f *= 1 - m * (0.1 * gauss(ax - 0.031, 0.015) * gauss(y - HC - 0.006, 0.014) + 0.07 * gauss(ax - 0.031, 0.016) * gauss(y - HC - 0.017, 0.009)
      + 0.16 * smoothstep(0.35, 0.7, u) + 0.08 * gauss(ax - 0.055, 0.015) * gauss(y - HC - 0.04, 0.02));
    // Baked top-front key (the station IBL is flat): deeper eye sockets under a lit brow ridge, the groove beside each
    // nostril and the shadow under the nose, a hollow under each cheekbone, a darker jawline and the dent under the lip.
    // Widths stay above the 14 x 10 (8 x 6 phone) skull grid; every term is a shadow (<= 1), so the dark eye / brow / mouth marks stay the darkest on the face.
    f *= 1 - m * (0.07 * gauss(ax - 0.03, 0.022) * gauss(y - HC - 0.002, 0.02) + 0.1 * gauss(ax, 0.03) * gauss(y - HC + 0.036, 0.014)
      + 0.08 * gauss(ax - 0.03, 0.016) * gauss(y - HC + 0.02, 0.022) + 0.1 * gauss(ax - 0.052, 0.022) * gauss(y - HC + 0.038, 0.024)
      + 0.1 * gauss(ax, 0.03) * gauss(y - HC + 0.072, 0.014));
    // Jawline under the cheek: the contour verts sit at z ~ 0.04 / ax ~ 0.046, outside the front-only gate above, so it gets its own side-reaching gate.
    f *= 1 - 0.14 * smoothstep(0.03, 0.05, ax) * smoothstep(HC - 0.01, HC - 0.06, y) * smoothstep(0.02, 0.045, z);
    return f;
  });
  const neck = loft(caps([Yring(-0.1, 0.058, 0.055, 0.008), Yring(-0.01, 0.05, 0.048, 0.008), Yring(0.04, 0.046, 0.045, 0.008)], 0.01, 0.01, 1), low ? 5 : 8);
  // Chin / jaw cast shadow starting lower on the throat, the front of the neck a little under its sides.
  bake(neck, (_x, y, z) => (1 - 0.5 * smoothstep(-0.06, 0.04, y) - 0.1 * smoothstep(-0.06, -0.1, y)) * (1 - 0.1 * smoothstep(0.0, 0.05, z)));
  // Nose: lit bridge, shaded underside and wings (normal-driven, so it reads from the side and from the front).
  const nose = bake(ellipsoid(0.0082, 0.015, 0.010, low ? 4 : 6, low ? 2 : 4).rotateX(-0.39).translate(0, HC - 0.016, frontZ(0, HC - 0.016) - 0.003),
    (_x, _y, _z, nx, ny) => 0.78 + 0.22 * smoothstep(-0.7, 0.5, ny) - 0.1 * smoothstep(0.4, 0.95, Math.abs(nx)));
  const ears = low ? [] : [-1, 1].map((s) => dark(ellipsoid(0.0075, 0.023, 0.0145, 5, 4).translate(s * (wx - 0.001), HC - 0.004, 0.008), 0.88));
  // Eyes, brows and mouth are flat slivers seated on the face (yawed to the surface); same head triangles as the old eye balls (high 436: eyes 4 + brows 4 + mouth 4 segments), low nose one row coarser (low 142).
  const sliver = (seg: number, rx: number, ry: number, rz: number, x: number, y: number, tilt: number, k: number) =>
    dark(ellipsoid(rx, ry, rz, low ? 4 : seg, 2).rotateZ(tilt).rotateY(Math.asin(clamp(x / 0.1, -1, 1))).translate(x, y, frontZ(x, y) + 0.0005), k);
  const eyes = [-1, 1].map((s) => sliver(4, 0.009, 0.003, 0.002, s * 0.031, HC + 0.006, s * 0.04, 0.49));
  const brows = low ? [] : [-1, 1].map((s) => sliver(4, 0.013, 0.002, 0.002, s * 0.032, HC + 0.0215, -s * 0.09, 0.4));
  const mouth = sliver(4, 0.0155, 0.002, 0.0015, 0, HC - 0.052, 0, 0.6);
  const head = merge([skull, neck, nose, ...ears, ...eyes, ...brows, mouth]);

  /* ---------------- hair: three silhouettes (short, long, ponytail) ---------------- */
  const hairCap = (part: number) => {
    const all = [
      Yring(-0.04, 0.062, 0.068, -0.036), Yring(-0.005, 0.075, 0.081, -0.031), Yring(0.03, 0.082, 0.089, -0.022), Yring(0.065, 0.088, 0.094, -0.016),
      Yring(0.10, 0.087, 0.113, -0.002), Yring(0.137, 0.075, 0.095, 0), Yring(0.16, 0.045, 0.06, -0.005),
    ];
    const rs = low ? [all[0]!, all[2]!, all[4]!, all[5]!, all[6]!] : all; // keep the crown ring: it covers the skull top
    // Offset the part and sweep the fringe up from the temples, clear of the eyelids.
    const cap = loft(caps(rs, 0.012, 0.014, CS), SEG.hair);
    const p = cap.getAttribute("position");
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
      const fringe = smoothstep(.04,.09,z) * gauss(y-.1,.027);
      p.setXYZ(j, x + part * .012 * smoothstep(.092,.174,y),
        y + fringe * (.012 + part * .18 * x - .012 * gauss(x + part * .044, .021)), z);
    }
    cap.computeVertexNormals();
    return cap;
  };
  // Hairline relief, moved along the surface normal (<= 6 mm, front half only): sideburns in front of the ear, a soft
  // fringe over the forehead centre, and a shallow recession at each temple corner.
  const hairContour = (g: THREE_NS.BufferGeometry) => {
    const p = g.getAttribute("position"), n = g.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i), m = smoothstep(0.0, 0.05, z);
      const d = m * (0.006 * smoothstep(0.05, 0.07, x) * smoothstep(0.02, 0.045, y) * smoothstep(0.09, 0.07, y)
        + 0.004 * gauss(x, 0.03) * gauss(y - 0.085, 0.015) - 0.005 * gauss(x - 0.052, 0.014) * gauss(y - 0.1, 0.02));
      p.setXYZ(i, p.getX(i) + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
    }
    g.computeVertexNormals();
    return g;
  };
  // Lit crown band (stronger toward the face) and a darker nape under-layer shape the cap.
  const hairShade = (g: THREE_NS.BufferGeometry) => bake(hairContour(g),(x, y, z) => (0.5 + 0.5 * smoothstep(-0.1, 0.15, y)) * (0.92 + 0.08 * Math.sin(x * 120 + z * 80 + y * 50))
    * (1 + 0.16 * gauss(y - 0.1, 0.03) * (0.6 + 0.4 * smoothstep(-0.08, 0.06, z))) * (1 - 0.12 * smoothstep(-0.04, -0.09, z) * smoothstep(0.03, -0.04, y)));
  const hair0 = hairShade(hairCap(1));
  const hair1 = hairShade(merge([hairCap(-1), loft(caps([Yring(0.05, 0.075, 0.045, -0.075), Yring(-0.03, 0.085, 0.05, -0.085), Yring(-0.1, 0.09, 0.052, -0.09), Yring(-0.16, 0.088, 0.045, -0.085)], 0.02, 0.03, CS), low ? 5 : 8)]));
  const hair2 = hairShade(merge([hairCap(0), loft(caps([Yring(0.1, 0.02, 0.02, -0.1), Yring(0.04, 0.026, 0.026, -0.12), Yring(-0.03, 0.024, 0.024, -0.125), Yring(-0.1, 0.016, 0.016, -0.12)], 0.03, 0.03, CS), low ? 4 : 6)]));

  /* ---------------- limbs ---------------- */
  const upperArm = limb(L_UPPER_ARM, 0.052, [[0.15, 0.056], [0.55, 0.05]], 0.046, SEG.limb);
  // + sleeve-head seam under the shoulder and inner-elbow bunching on both sides of the joint.
  bake(upperArm, (x, y, z) => (1 - 0.3 * smoothstep(0.0, 0.05, Math.abs(x)) * smoothstep(-0.02, -0.12, y) * 0.8) * (1 - 0.1 * smoothstep(-0.24, -0.3, y))
    * (1 - 0.14 * gauss(y + 0.02, 0.025)) * (1 - 0.08 * smoothstep(0.0, 0.03, z) * gauss(y + 0.27, 0.04))
    * (1 - 0.08 * smoothstep(0.02, 0.05, Math.abs(x)) * smoothstep(-0.05, -0.15, y))); // armscye seam, then the sleeve's inner side turning from the key
  const foreArm = limb(L_FOREARM, 0.046, [[0.15, 0.045], [0.6, 0.038]], 0.0345, SEG.limb, 1, 0.014);
  bake(foreArm, (_x, y, z) => (y < -0.235 ? 0.78 : 1) * (1 - 0.07 * smoothstep(0.0, 0.03, z) * gauss(y + 0.02, 0.03)));
  // Full palm tapering into loosely bent fingers, with the thumb on the leading edge.
  const hand = loft(caps([Yring(-0.012, 0.022, 0.028), Yring(-0.05, 0.023, 0.043, .006), Yring(-0.092, 0.022, 0.038, .004), Yring(-0.124, 0.015, 0.029, -.009)], 0.01, 0.022, CS), SEG.hand);
  bake(hand, (_x, y) => 0.86 + 0.14 * smoothstep(-0.17, -0.05, y));
  const thigh = limb(L_THIGH, 0.07, [[0.14, 0.08], [0.55, 0.066]], 0.054, SEG.thigh);
  bake(thigh, (x, y, z) => {
    let f = 1;
    if (y > -0.04) f *= 0.8 + 0.2 * smoothstep(0.1, -0.04, y);
    if (z > 0.03 && y < -0.38) f *= 0.88;
    return f * (1 + 0.06 * smoothstep(0.03, 0.06, z) * gauss(x, 0.025)); // pressed front crease
  });
  const shin = limb(L_SHIN, 0.053, [[0.15, 0.054], [0.6, 0.044]], 0.039, SEG.shin);
  bake(shin, (x, y, z) => (y < -0.36 ? 0.86 + 0.14 * smoothstep(-0.405, -0.36, y) : 1) * (z > 0.03 && y > -0.1 ? 0.9 : 1)
    * (z < -0.02 && y > -0.08 ? 0.9 : 1) * (1 + 0.05 * smoothstep(0.02, 0.045, z) * gauss(x, 0.02)));

  /* ---------------- shoe: rounded upper + darker sole ---------------- */
  const upperTop = tableFn([[-0.08, -0.012], [-0.056, 0.014], [-0.02, 0.026], [0.025, 0.022], [0.065, 0.008], [0.105, -0.008], [0.142, -0.022], [0.176, -0.032]]);
  const half = tableFn([[-0.08, 0.034], [-0.06, 0.041], [-0.02, 0.045], [0.04, 0.047], [0.09, 0.05], [0.13, 0.05], [0.178, 0.04]]);
  const shoeRings = (low ? [-0.08, 0.0, 0.1, 0.176] : [-0.08, -0.03, 0.04, 0.11, 0.176]).map((z) => {
    const top = upperTop(z), bot = -0.052;
    return Zring(z, half(z), (top - bot) / 2, (top + bot) / 2);
  });
  const upper = loft(caps(shoeRings, 0.006, 0.006, CS), SEG.shoe, 2.6);
  bake(upper, (_x, y) => 0.8 + 0.2 * smoothstep(-0.05, 0.0, y));
  const soleRings = (low ? [-0.084, 0.1, 0.18] : [-0.084, 0.0, 0.1, 0.18]).map((z, i) => Zring(z, (low ? [0.035, 0.052, 0.04] : [0.035, 0.048, 0.052, 0.04])[i]!, 0.015, -0.057));
  const sole = dark(loft(caps(soleRings, 0.004, 0.004, 1), SEG.shoe, 3.4), 0.34);
  const shoe = merge([upper, sole]);
  // Rigid-foot support points: every vertex in the lower part of the shoe as (z, y), with duplicates folded.
  const solePts = (() => {
    const p = shoe.getAttribute("position"), seen = new Set<string>(), out: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i), y = p.getY(i);
      if (y > -0.045) continue;
      const key = `${Math.round(z * 1e4)},${Math.round(y * 1e4)}`;
      if (!seen.has(key)) { seen.add(key); out.push(z, y); }
    }
    return new Float64Array(out);
  })();

  /* ---------------- bags ---------------- */
  const outward = (p: V3): V3 => {
    const r = rJ(p[1] + CHEST_Y);
    return [p[0] / (r * r), 0.18, p[2] / (r * r * TORSO_DEPTH * TORSO_DEPTH)];
  };
  const surf = (y: number, phi: number, inset = 0): V3 => {
    const r = rJ(y) - inset;
    return [r * Math.sin(phi), ly(y), r * TORSO_DEPTH * Math.cos(phi)];
  };
  const backpackBody = loft(caps([Yring(ly(1.0), 0.13, 0.06, -0.19), Yring(ly(1.12), 0.146, 0.07, -0.19), Yring(ly(1.3), 0.146, 0.07, -0.19), Yring(ly(1.4), 0.128, 0.062, -0.19)], 0.03, 0.03, CS), SEG.pack, 4.2);
  const pocket = loft(caps([Yring(ly(1.05), 0.09, 0.025, -0.255), Yring(ly(1.17), 0.1, 0.028, -0.255)], 0.02, 0.02, 1), low ? 6 : 8, 4);
  const straps = [-1, 1].map((s) => strap([
    [s * 0.1, ly(1.37), -0.17], [s * 0.098, ly(1.45), -0.06], surf(1.39, Math.PI - s * 0.95, -0.004), surf(1.25, Math.PI - s * 1.3, -0.004), [s * 0.14, ly(1.08), -0.08],
  ], 0.021, 0.006, outward));
  const backpack = merge([backpackBody, pocket, ...straps]);
  // Sewn panels: piped top seam, side gusset seams, and the pocket's top lip shadow on its back face.
  bake(backpack, (x, y, z) => {
    let f = (0.78 + 0.22 * smoothstep(ly(1.0), ly(1.3), y)) * (z > -0.15 ? 0.82 : 1);
    if (z <= -0.15) {
      const wy = y + CHEST_Y;
      f *= 1 - 0.12 * gauss(wy - 1.4, 0.02);
      f *= 1 - 0.1 * smoothstep(0.11, 0.14, Math.abs(x));
      f *= 1 - 0.15 * gauss(wy - 1.17, 0.025) * smoothstep(-0.24, -0.27, z);
    }
    return f;
  });

  const bagBody = loft(caps([Yring(0.86 - CHEST_Y, 0.052, 0.14, -0.01, 0.275), Yring(0.95 - CHEST_Y, 0.057, 0.16, -0.01, 0.275), Yring(1.04 - CHEST_Y, 0.052, 0.15, -0.01, 0.275)], 0.03, 0.02, CS), SEG.pack, 3.2);
  const bagStrap = strap([
    [0.27, ly(1.04), 0.1], [0.226, ly(1.2), 0.083], [0.174, ly(1.37), 0.068], [0.125, ly(1.436), 0], [0.174, ly(1.37), -0.068], [0.226, ly(1.2), -0.09], [0.27, ly(1.04), -0.12],
  ], 0.014, 0.006, (p) => [p[0] - 0.1, 0.6, p[2] * 4]);
  const shoulderBag = merge([bagBody, bagStrap]);
  // + the flap edge across the outer face.
  bake(shoulderBag, (x, y) => (0.7 + 0.3 * smoothstep(0.86 - CHEST_Y, 1.04 - CHEST_Y, y)) * (1 - 0.12 * gauss(y + CHEST_Y - 0.95, 0.02) * smoothstep(0.29, 0.32, x)));

  return { torso, shirt, skirt, head, hair0, hair1, hair2, upperArm, foreArm, hand, thigh, shin, shoe, solePts, backpack, shoulderBag };
}

export interface ShopkeeperPlacement {
  position: THREE_NS.Vector3;
  yaw: number;
  accent: string;
}

// Work in the head's rest frame on both rigs. The lids close quickly, then
// open more slowly. The glint, lids and colour fall off together at a distance.
function portrait(shader: Parameters<THREE_NS.Material["onBeforeCompile"]>[0], time: { value: number }, bind: string) {
  shader.uniforms.portraitTime = time;
  shader.vertexShader = shader.vertexShader.replace("void main() {", `
    uniform float portraitTime;
    varying vec4 vPortrait;
    void main() {
      ${bind}
      float tick=mod(portraitTime+7.8*person,3.25+1.9*person);
      float lid=smoothstep(.0,.058,tick)*(1.-smoothstep(.084,.191,tick));
      vPortrait=vec4(facePoint,lid);`);
  shader.fragmentShader = shader.fragmentShader.replace("void main() {", "varying vec4 vPortrait;\nvoid main() {")
    .replace("#include <color_fragment>", `#include <color_fragment>
      vec3 f=vPortrait.xyz*1000.;
      float blur=clamp(.55*fwidth(f.x)+.35*fwidth(f.y),.6,10.);
      if (f.z>45. && abs(f.x)<74. && f.y> -28.) {
        float u=abs(f.x)-31.;
        float rim=smoothstep(45.,72.,f.z)*(1.-smoothstep(60.,74.,abs(f.x)));
        float cheek=exp(-.0024*(u-9.)*(u-9.)-.0033*(f.y-28.)*(f.y-28.));
        float smile=f.y+1.6-.013*f.x*f.x;
        float lip=(1.-smoothstep(1.,3.+blur,abs(smile)))*(1.-smoothstep(11.,19.,abs(f.x)));
        vec3 colour=diffuseColor.rgb*vec3(1.06,1.015,.985);
        colour*=1.+cheek*vec3(.15,-.095,-.07);
        colour=mix(colour,vec3(.19,.054,.041),.85*lip);
        float brow=f.y-72.+.018*u*u+.09*u;
        float arch=(1.-smoothstep(1.1,2.3+blur,abs(brow)))*(1.-smoothstep(10.,16.,abs(u)));
        colour*=1.-.71*arch;
        float y=f.y-56.-.06*u, span=1.-smoothstep(8.,13.+blur,abs(u));
        float opening=mix(5.4,.3,vPortrait.w);
        float eye=(1.-smoothstep(opening-.8,opening+blur,abs(y)+.025*u*u))*span;
        float iris=1.-smoothstep(4.,5.5+blur,length(vec2(u,y)));
        float line=1.-smoothstep(.7,1.4+blur,abs(y-opening+1.2+.026*u*u));
        vec3 ink=vec3(.034,.019,.016);
        vec3 pupil=mix(vec3(.80,.64,.48),ink,iris)+vec3(.88)*(1.-smoothstep(.7,1.55+blur,length(vec2(u+1.6*sign(f.x),y-1.7))));
        colour=mix(colour,pupil,eye*(1.-vPortrait.w));
        colour=mix(colour,ink,line*span);
        diffuseColor.rgb=mix(diffuseColor.rgb,colour,rim*(1.-smoothstep(6.,10.,blur)));
      }`);
}

/** Keep the stance and the counter fixed while the attendant looks up from work. */
export function buildShopkeepers(THREE: typeof THREE_NS, stretches: readonly (readonly ShopkeeperPlacement[])[]) {
  const { solePts: _solePts, ...geo } = makeGeometry(THREE, true);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const time = { value: 0 };
  material.onBeforeCompile = shader => {
    portrait(shader, time, "vec3 facePoint=staffFace; float person=duty.z;");
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 duty; attribute vec3 staffFace;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float t=portraitTime+person*13.;
        float work=smoothstep(-.42,.55,sin(t*(.83+.3*person)));
        vec2 forward=vec2(sin(duty.y),cos(duty.y));
        vec2 side=vec2(forward.y,-forward.x);
        float upper=smoothstep(.90,1.45,duty.x);
        transformed.xz+=forward*(.034*work+.007*sin(1.7*t))*upper+side*(.022*sin(.94*t))*upper;
        transformed.y+=upper*(.005*sin(t*1.51)-.011*work);
        if(dot(staffFace,staffFace)>0.) {
          float yaw=.29*sin(t*1.14), pitch=.34*work;
          float z=facePoint.y*sin(pitch)+facePoint.z*cos(pitch);
          transformed.y+=facePoint.y*(cos(pitch)-1.)-facePoint.z*sin(pitch);
          transformed.xz+=side*(facePoint.x*(cos(yaw)-1.)+z*sin(yaw))
            +forward*(z*cos(yaw)-facePoint.x*sin(yaw)-facePoint.z);
        }
        if (duty.w==2.) vPortrait=vec4(0.); // The hair follows the head but carries no face paint.
        float serve=duty.w==2. ? 0. : duty.w*work;
        transformed.xz+=side*serve*.046*sin(3.2*t);
        transformed.y+=abs(serve)*.034*(.5+.5*sin(3.2*t+.75));`);
  };
  const shirts = [0xf4dbc2, 0xb3cbcd, 0xd9ad9e, 0xd9c68e, 0xadc4a3, 0xd4bed6];
  const hair = [geo.hair0, geo.hair2, geo.hair1];
  const apron = new THREE.PlaneGeometry(0.25, 0.38, 6, 2).translate(0, 1.12, 0);
  const bib = apron.getAttribute("position");
  for (let v = 0; v < bib.count; v++) {
    const taper = 1 - 0.28 * (bib.getY(v) - 0.93) / 0.38;
    const x = bib.getX(v) * taper;
    bib.setXYZ(v, x, bib.getY(v), .135 - 1.9 * x * x + .012 * smoothstep(1.12, .93, bib.getY(v)));
  }
  apron.setAttribute("color", new THREE.BufferAttribute(new Float32Array(bib.count * 3).fill(1), 3));
  apron.deleteAttribute("uv");
  const strap = new THREE.PlaneGeometry(.023, .15, 1, 4);
  const ribbon = strap.getAttribute("position");
  for (let v = 0; v < ribbon.count; v++) {
    const y = ribbon.getY(v);
    ribbon.setZ(v, .132 - .068 * smoothstep(.021, .075, y));
  }
  strap.computeVertexNormals();
  strap.deleteAttribute("uv");
  strap.setAttribute("color", new THREE.BufferAttribute(new Float32Array(ribbon.count * 3).fill(1), 3));
  const badge = new THREE.PlaneGeometry(.057, .022);
  badge.deleteAttribute("uv");
  badge.setAttribute("color", new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));

  const meshes: THREE_NS.Mesh[] = [];
  let index = 2; // Preserve the kit-row variants after removing the two opening figures.
  for (const stretch of stretches) {
    if (!stretch.length) continue;
    const parts: THREE_NS.BufferGeometry[] = [];
    for (const { position, yaw, accent } of stretch) {
      const i = index++;
      const height = 0.96 + 0.02 * (i % 4);
      const tint = new THREE.Color();
      const seed = gestureSeed(i + Math.round(position.x * 10));
      const add = (source: THREE_NS.BufferGeometry, colour: THREE_NS.ColorRepresentation, pose: THREE_NS.Matrix4, arm = 0) => {
        const part = source.clone().applyMatrix4(pose).scale(1, height, 1).rotateY(yaw).translate(position.x, position.y, position.z);
        const colors = part.getAttribute("color");
        const normals = part.getAttribute("normal");
        const duty = new THREE.BufferAttribute(new Float32Array(colors.count * 4), 4);
        const face = new THREE.BufferAttribute(new Float32Array(colors.count * 3), 3);
        part.setAttribute("duty", duty);
        part.setAttribute("staffFace", face);
        const local = source.getAttribute("position");
        const wig = hair.includes(source);
        const onHead = source === geo.head || wig;
        tint.set(colour);
        for (let v = 0; v < colors.count; v++) {
          const reach = source === geo.foreArm ? smoothstep(0, L_FOREARM, -local.getY(v)) : 1;
          duty.setXYZW(v, (part.getAttribute("position").getY(v) - position.y) / height, yaw, seed, wig ? 2 : arm * reach);
          if (onHead) face.setXYZ(v, local.getX(v), local.getY(v), local.getZ(v));
          // Warm light from the canopy, cool fill from the aisle. Bake both into the same batch.
          const key = Math.max(0, .75 * normals.getY(v) + .64 * (Math.sin(yaw - .42) * normals.getX(v) + Math.cos(yaw - .42) * normals.getZ(v)));
          colors.setXYZ(v, colors.getX(v) * tint.r * (.54 + key * .88), colors.getY(v) * tint.g * (.55 + key * .67), colors.getZ(v) * tint.b * (.62 + key * .43));
        }
        parts.push(part);
      };
      const shirt = shirts[i % shirts.length]!;
      const skin = SKIN[i % SKIN.length]!;
      const head = new THREE.Matrix4().makeTranslation(0, CHEST_Y + HEAD_PIVOT_DY, 0);
      add(geo.torso, shirt, new THREE.Matrix4().makeTranslation(0, CHEST_Y, 0));
      add(apron, accent, new THREE.Matrix4());
      add(badge, 0xffebc7, new THREE.Matrix4().makeRotationY(.16).setPosition(.042, 1.267, .136));
      add(geo.head, skin, head);
      add(hair[i % hair.length]!, HAIR[i % HAIR.length]!, head);
      for (const side of [-1, 1]) {
        const forward = (i % 2 === 0 ? side === 1 : side === -1);
        add(strap, accent, new THREE.Matrix4().makeTranslation(side * .073, 1.37, 0));
        const shoulder = new THREE.Matrix4().makeRotationX(forward ? .27 : .32)
          .setPosition(side * SHOULDER_X, CHEST_Y + SHOULDER_DY, 0);
        const elbow = shoulder.clone().multiply(new THREE.Matrix4().makeRotationY(-side * .29).setPosition(0, -L_UPPER_ARM, 0))
          .multiply(new THREE.Matrix4().makeRotationX(forward ? -1.85 : -1.63));
        const wrist = elbow.clone().multiply(new THREE.Matrix4().makeRotationX(.52).setPosition(0, -L_FOREARM, 0));
        add(geo.upperArm, shirt, shoulder);
        add(geo.foreArm, shirt, elbow, side);
        add(geo.hand, skin, wrist, side);
        const hip = HIPS_Y + THIGH_DY;
        const legX = side * THIGH_X;
        add(geo.thigh, PANTS[i % PANTS.length]!, new THREE.Matrix4().makeTranslation(legX, hip, 0));
        add(geo.shin, PANTS[i % PANTS.length]!, new THREE.Matrix4().makeTranslation(legX, hip - L_THIGH, 0));
        add(geo.shoe, SHOE[i % SHOE.length]!, new THREE.Matrix4().makeTranslation(legX, ANKLE_H, 0));
      }
    }
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, material);
    mesh.name = "kit_shopkeepers";
    meshes.push(mesh);
    for (const part of parts) part.dispose();
  }
  for (const part of Object.values(geo)) part.dispose();
  apron.dispose();
  strap.dispose();
  badge.dispose();
  return { meshes, update(dt: number) { time.value += dt; }, dispose: () => {
    for (const mesh of meshes) mesh.geometry.dispose();
    material.dispose();
  } };
}

interface Look {
  sh: number; sw: number; stride: number; stoop: number; headPitch: number; glance: number; glanceRate: number;
  hair: 0 | 1 | 2; open: boolean; tail: number; carry: "backpack" | "shoulderBag" | null; bagSide: 1 | -1;
}

/**
 * Game simulation, art direction: not real or live passenger data (#627). density scales the head-count;
 * suitBias shifts the outfit draw toward suits (positive) or away from them (negative).
 */
export const CROWD_BANDS: Record<TimeBand, { density: number; suitBias: number; toGate: number }> = {
  morning: { density: 1, suitBias: 0.25, toGate: 0.85 },
  midday: { density: 0.6, suitBias: -0.2, toGate: 0.5 },
  evening: { density: 0.4, suitBias: 0, toGate: 0.35 },
};

export function buildCrowd(
  THREE: typeof THREE_NS,
  edges: Edge[],
  toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3,
  maxCount: number,
  envMap: THREE_NS.Texture | null,
  lanes: Record<string, Lane> = {},
  band?: TimeBand,
  gates: readonly string[] = [],
  contact?: THREE_NS.Mesh<THREE_NS.PlaneGeometry, THREE_NS.MeshBasicMaterial>,
  dressing: readonly {
    speed: number;
    coat?: number;
    /**
     * Renderer-space height of the flat deck this person stands on (opt-in). With a `contact` mesh they get the contact
     * shadow whenever their sampled feet are at that height, and none anywhere else. Without it, the elevation rule below.
     */
    contactY?: number;
    sample(time: number, position: THREE_NS.Vector3, direction: THREE_NS.Vector3): boolean;
    /**
     * Opt-in stop-and-go gait (2026-12-17 JST): steps taken by `time` for this person's step of `step` m, matching the
     * distance `sample` moves them. Whole numbers are planted stances in both tiers. The gait weight is the share of `speed`
     * walked over the last GAIT_WINDOW_S, read from this clock. Without it a walker steps at `speed` and never stops.
     */
    steps?(time: number, step: number): number;
    /**
     * Opt-in body of their own (2026-12-23 JST, north-link-people.ts): called instead of the shared rig's pose with the scene
     * clock and how solid they are (0 hidden .. 1). Position, clearance, contact shadow and hiding stay here, with two
     * differences from other staged people: made to be seen close, they stay until WEAR_NEAR_M from the camera, and they thin
     * out (there, and across the focus line) instead of leaving outright.
     */
    wear?(time: number, shown: number): void;
  }[] = [],
  catReactions = false,
  walkSeed = 7,
  setCommuterUpperBodySource?: (source: NonNullable<StationScene["forEachCommuterUpperBody"]>) => void,
  // `seeds` (opt-in): the paths the seeded start is spread over, in their given order. Other paths, such as runs a preview
  // appends, start empty and fill through the usual out-of-view relocation, so the seeded start (and the opening walker
  // found in it) is the one these paths alone would give. Arrivals on them alternate direction (see `relocate`). Once frames
  // render, the runs among them that leave the station also take a few walkers ahead of time (see `fillApproach`).
  openingWalk?: { id: string; forward: boolean; inCorridor(position: { x: number; z: number }): boolean; seeds?(pathId: string): boolean },
  // Preferred starts on verified paths, measured from geometry[0]. Offset is to the walker's right in metres.
  arrivals?: readonly { id: string; fraction: number; forward: boolean; offset: number }[],
  site?: NpcStation,
) {
  const preset = band ? CROWD_BANDS[band] : { density: 1, suitBias: 0, toGate: 0.5 };
  const ambientCount = maxCount === 0 ? 0 : Math.max(1, Math.round(maxCount * preset.density));
  const count = ambientCount + dressing.length;
  // measured: see LANE_PINCH_EASE; level[k]: segment k (pts[k] to pts[k + 1]) is level; caps[k]: corner cap at vertex k.
  // sloped: a walk/ramp edge with a non-level segment; its feet stand on the polyline floor at their own XY.
  const paths: (Path & { id: string; flatAbove: boolean; measured: boolean; level: boolean[]; caps: number[]; sloped: boolean })[] = [];
  for (const e of edges) {
    if (e.verification !== "verified" || e.geometry.some((p) => p.z === null)) continue;
    const pts = e.geometry.map((p) => toRenderer(p.x, p.y, p.z as number));
    const cum = [0], hcum = [0];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!;
      cum.push(cum[i - 1]! + b.distanceTo(a));
      hcum.push(hcum[i - 1]! + Math.hypot(b.x - a.x, b.z - a.z));
    }
    const aisle = lanes[e.id] && AISLES[e.id];
    const lane = walkedLane(e.id, lanes);
    const h = (k: number) => hcum[k + 1]! - hcum[k]!;
    const caps = pts.map((b, k) => (!aisle || hcum[k]! < aisle.from) && k && k < pts.length - 1 && h(k - 1) > 1e-6 && h(k) > 1e-6 ? cornerCap((b.x - pts[k - 1]!.x) / h(k - 1), (b.z - pts[k - 1]!.z) / h(k - 1),
      (pts[k + 1]!.x - b.x) / h(k), (pts[k + 1]!.z - b.z) / h(k)) : Infinity);
    if (cum[cum.length - 1]! > 1) paths.push({ id: e.id, pts, cum, hcum, flatAbove: pts[0]!.y > 0 && pts.every(pt => pt.y === pts[0]!.y), length: cum[cum.length - 1]!, from: e.from, to: e.to, lane, aisle,
      // A gate approach also meets a corner at its public end. Stair
      // flights retain their own single-file yielding at narrow landings,
      // except an aisle, where both directions have room to pass.
      measured: !!lane && !lane.signed && lane.left.length > 1 && pts.every(pt => pt.y > 0) && (!e.steps || !!aisle),
      level: pts.slice(1).map((b, k) => Math.abs(b.y - pts[k]!.y) <= Math.min(LEVEL_RISE_M, 0.005 * h(k))), caps,
      sloped: (e.mode === "walk" || e.mode === "ramp") && pts.some((b, k) => k > 0 && h(k - 1) > 1e-6 && b.y !== pts[k - 1]!.y) });
  }
  const byNode = new Map<string, number[]>();
  paths.forEach((p, i) => {
    for (const n of [p.from, p.to]) byNode.set(n, [...(byNode.get(n) ?? []), i]);
  });

  // Ends of the graph (exits): where people enter and leave.
  const deadEnds: { path: number; forward: boolean }[] = [];
  paths.forEach((p, i) => {
    if (byNode.get(p.from)?.length === 1) deadEnds.push({ path: i, forward: true });
    if (byNode.get(p.to)?.length === 1) deadEnds.push({ path: i, forward: false });
  });
  // Trips (#627): each commuter aims at a dead-end. Destinations use their own random stream, like the
  // appearance stream `vr` below, so the walking stream (`rand`) is consumed exactly as it was.
  const table = buildTripTable(paths);
  const tr = rng(0x627d3e5);

  // Gate queues: a gate is a dead-end node whose single path carries everyone heading through it.
  interface GateLine { id: string; path: number; agents: number[]; rems: number[]; occupied: boolean; twoWay: boolean }
  const gateLines: GateLine[] = [];
  const gateIndex = new Map<string, number>();
  const pathGate = new Int32Array(paths.length).fill(-1);
  for (const id of gates) {
    const at = byNode.get(id);
    if (at?.length !== 1 || gateIndex.has(id)) continue;
    gateIndex.set(id, gateLines.length);
    pathGate[at[0]!] = gateLines.length;
    gateLines.push({ id, path: at[0]!, agents: [], rems: [], occupied: false, twoWay: false });
  }
  const entrances = deadEnds.filter(exit => pathGate[exit.path]! < 0);
  /** Horizontal unit direction walking along path k away from (out) or into `node`. */
  const endDir = (k: number, node: string, out: boolean) => {
    const { pts, hcum } = paths[k]!, n = pts.length, atFrom = paths[k]!.from === node;
    const a = atFrom ? pts[0]! : pts[n - 2]!, b = atFrom ? pts[1]! : pts[n - 1]!, len = Math.max(1e-9, atFrom ? hcum[1]! : hcum[n - 1]! - hcum[n - 2]!);
    const sign = atFrom === out ? 1 : -1;
    return [sign * (b.x - a.x) / len, sign * (b.z - a.z) / len] as const;
  };
  /** Corner cap where a walker on path `from` reaches `node` and walks on along path `to`. */
  const turnCap = (from: number, to: number, node: string) => {
    const [ax, az] = endDir(from, node, false), [bx, bz] = endDir(to, node, true);
    return cornerCap(ax, az, bx, bz);
  };

  /** Pick the destination for the node ahead of `a`, from the node ahead and the one behind. */
  function setDest(a: Agent) {
    const p = paths[a.path]!;
    const ahead = a.forward ? p.to : p.from;
    const behind = a.forward ? p.from : p.to;
    a.dest = pickDestination(table, ahead, behind, gates, preset.toGate, tr);
    a.hold = 0;
    a.through = false;
  }

  const rand = rng(walkSeed);
  const total = paths.reduce((s, p) => s + p.length, 0);
  const seedPaths = paths.flatMap((p, i) => !openingWalk?.seeds || openingWalk.seeds(p.id) ? [i] : []);
  if (!seedPaths.length) seedPaths.push(...paths.keys());
  const seeded = new Set(seedPaths);
  // Every path when nothing is opted out: the same sum, added in the same order, as `total`.
  const seedTotal = seedPaths.reduce((s, k) => s + paths[k]!.length, 0);
  // Independent patrol paths, such as shop counters, can each keep one resident walker.
  const patrol = paths.length >= ambientCount && deadEnds.length === paths.length * 2;
  // A crowded straight path without a passing lane can circulate in single file.
  const singleFile = paths.length === 1 && paths[0]!.pts.length === 2 && !paths[0]!.lane &&
    !gates.length && ambientCount * WALKER_GAP_M > total / 2;
  const freePaths = patrol ? paths.map((_, i) => i) : [];
  const agents: Agent[] = [];
  for (let i = 0; i < ambientCount; i++) {
    // place proportionally to path length
    let r = rand() * seedTotal, j = 0;
    while (j < seedPaths.length - 1 && r > paths[seedPaths[j]!]!.length) r -= paths[seedPaths[j++]!]!.length;
    let k = seedPaths[j] ?? 0;
    if (patrol) {
      const fraction = r / paths[k]!.length;
      k = freePaths.splice(freePaths.length === 1 ? 0 : Math.floor(rand() * freePaths.length), 1)[0]!;
      r = fraction * paths[k]!.length;
    }
    agents.push({ path: k, forward: rand() < 0.5, s: r, speed: 1.15 + rand() * 0.5, offset: (rand() * 2 - 1) * 0.9, phase: 0, bobPhase: 0, hiddenUntil: -1, dest: null, hold: 0, through: false, waiting: 0, stalledAt: null, retreat: -1 });
    const a = agents[i]!;
    if (singleFile) {
      a.forward = agents[0]!.forward;
      a.speed = agents[0]!.speed;
    }
    const gate = pathGate[k]!;
    if (gate >= 0) a.forward = paths[k]!.to === gateLines[gate]!.id;
    a.phase = a.bobPhase = rand() * 6.28;
    setDest(a);
  }
  const openingWalker = openingWalk && agents.find(a =>
    paths[a.path]!.id === openingWalk.id && a.forward === openingWalk.forward);
  for (const person of dressing) {
    agents.push({ path: 0, forward: true, s: 0, speed: person.speed, offset: 0, phase: 0, bobPhase: 0, hiddenUntil: -1, dest: null, hold: 0, through: false, waiting: 0, stalledAt: null, retreat: -1 });
  }

  const low = maxCount <= LOW_QUALITY_MAX_COUNT;
  const geo = makeGeometry(THREE, low);
  // One material per surface type. Albedos are real-world values; the envMap is the only light, so it is
  // held down a little to keep light coats from washing out. Near-black albedos (suits, hair, bags) get their
  // diffuse response restored in the shared fragment patch below instead, colour-keyed so both tiers match.
  // Specular is cut back (MeshPhysicalMaterial.specularIntensity): with F0 = 0.04 against a bright studio envMap,
  // the fresnel term alone would turn a navy coat mid-grey.
  const mat = (rough: number, envMapIntensity: number, specularIntensity: number) =>
    new THREE.MeshPhysicalMaterial({ roughness: rough, metalness: 0, envMap, envMapIntensity, specularIntensity, vertexColors: true });
  const nearFade = { value: new THREE.Vector2(0, 0) };
  const M = { cloth: mat(0.95, 0.7, 0.22), skin: mat(0.6, 0.7, 0.5), hair: mat(0.6, 0.7, 0.45), shoe: mat(0.5, 0.7, 0.6), bag: mat(0.85, 0.7, 0.3) };

  // Appearance has its own random stream: the walking stream (`rand`) is consumed exactly as before, so
  // where everyone walks and when is unchanged.
  const vr = rng(0x2f6e2b1);
  const dressingLook = rng(0x71b7);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(vr() * a.length)]!;
  const looks: Look[] = [];
  const suits = new Set<number>();
  const cols: Record<string, number[]> = {};
  const colorOf = (key: string, i: number, hex: number) => { (cols[key] ??= [])[i] = hex; };
  const jitter = (hex: number, amt: number) => new THREE.Color(hex).multiplyScalar(1 - amt + vr() * 2 * amt).getHex();
  for (let i = 0; i < count; i++) {
    // legacy draws (carry choice, then 15 colour draws) keep the walking stream aligned with earlier builds
    const r = i < ambientCount ? rand() : dressingLook();
    if (i < ambientCount) {
      rand(); // coat
      if (!(rand() < 0.6)) rand(); // trousers
      rand(); rand(); // skin, hair
      for (let k = 0; k < 11; k++) rand(); // bag colour per part
    }
    const male = vr() < 0.52;
    const o = Math.min(0.999, Math.max(0, vr() - preset.suitBias));
    const streetCoat = dressing[i - ambientCount]?.coat;
    // 0 suit, 1 casual jacket, 2 hoodie / knit, 3 trench, 4 skirt outfit
    const outfit = streetCoat !== undefined ? (o < 0.4 ? 1 : o < 0.75 ? 2 : male ? 3 : 4)
      : male ? (o < 0.36 ? 0 : o < 0.68 ? 1 : o < 0.85 ? 2 : 3) : o < 0.1 ? 0 : o < 0.28 ? 1 : o < 0.42 ? 2 : o < 0.64 ? 3 : 4;
    let coat: number, shirtHex = 0, open = false, tail = 0, leg: number;
    if (outfit === 0) {
      suits.add(i);
      coat = pick(SUIT); open = vr() < 0.88; shirtHex = pick(SHIRT);
      leg = vr() < 0.7 ? jitter(coat, 0.1) : pick(PANTS.slice(0, 5));
    } else if (outfit === 1) {
      coat = pick(CASUAL); open = vr() < 0.4; shirtHex = pick(TEE); leg = pick(PANTS);
    } else if (outfit === 2) {
      coat = pick(KNIT); leg = pick(PANTS);
    } else if (outfit === 3) {
      coat = pick(TRENCH); open = vr() < 0.55; shirtHex = pick(male ? SHIRT : TEE); tail = 2; leg = male ? pick(PANTS.slice(0, 5)) : vr() < 0.5 ? 0x25262b : pick(PANTS.slice(0, 5));
    } else {
      coat = pick(vr() < 0.5 ? SUIT : vr() < 0.5 ? KNIT : CASUAL); open = vr() < 0.55; shirtHex = pick(SHIRT);
      tail = 1; leg = vr() < 0.55 ? 0x26272c : vr() < 0.5 ? 0x4a4a52 : pick(SKIN);
    }
    coat = jitter(streetCoat ?? coat, 0.06);
    const skin = pick(SKIN);
    const hairHex = jitter(pick(HAIR), 0.1);
    const hairR = vr();
    const hair = male ? 0 : hairR < 0.2 ? 0 : hairR < 0.65 ? 1 : 2;
    const sh = male ? 0.98 + vr() * 0.08 : 0.92 + vr() * 0.08;
    const sw = sh * (male ? 0.98 + vr() * 0.1 : 0.9 + vr() * 0.1);
    const speed = agents[i]!.speed;
    looks.push({
      sh, sw, stride: speed === 0 ? 0.30 : Math.min(0.75 + 0.31 * speed, 1.3) * (male ? 1 : 0.94), stoop: vr() < 0.2 ? 0.05 + vr() * 0.08 : vr() * 0.04, headPitch: vr() < 0.14 ? 0.25 + vr() * 0.2 : vr() * 0.06,
      glance: vr() * 6.28, glanceRate: 0.25 + vr() * 0.4, hair: hair as 0 | 1 | 2, open, tail,
      carry: r < 0.3 ? "backpack" : r < 0.55 ? "shoulderBag" : null, bagSide: vr() < 0.5 ? 1 : -1,
    });
    colorOf("coat", i, coat);
    colorOf("shirt", i, shirtHex);
    colorOf("tail", i, tail === 1 ? pick(SKIRT) : coat);
    colorOf("skin", i, skin);
    colorOf("hair", i, hairHex);
    colorOf("leg", i, leg);
    colorOf("shoe", i, pick(SHOE));
    colorOf("bag", i, pick(BAG));
  }
  // Gesture state: a static seed per person and the walked fraction of their own speed, eased (1 walking freely,
  // 0 standing in a line or stalled). Arm swing and shoulder twist follow it down; idle life fades in.
  const seeds = Float32Array.from({ length: count }, (_, i) => gestureSeed(i));
  const pace = Float32Array.from(agents, (a) => (a.speed > 0 ? 1 : 0));
  const crowdClock = { value: 0 };
  const turns = { body: 0, head: 0 };

  /** One InstancedMesh per part. per = instances per person (2 for left/right); slots map people to instances for optional parts. */
  interface Part { mesh: THREE_NS.InstancedMesh; per: number; slots: Int32Array | null }
  const group = new THREE.Group();
  group.name = "ikebukuro_crowd";
  // QA captures keep commuters out of both stations, regardless of elapsed frames.
  const params = new URLSearchParams(globalThis.location?.search);
  group.visible = params.get("qaCrowd") !== "off";
  const shadows = contact && new THREE.InstancedMesh(contact.geometry, contact.material, site && !low ? count * 3 : count);
  if (shadows) {
    shadows.name = "commuter-contact-shadows";
    shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    shadows.frustumCulled = false;
    shadows.renderOrder = 1;
    group.add(shadows);
  }
  const diagnostics = params.get("qaSceneQuery") === "1";
  const edgeAt = (agent: number) => paths[agents[agent]!.path]!.id;
  const c = new THREE.Color();
  const owned: THREE_NS.BufferGeometry[] = [];
  const make = (name: string, g: THREE_NS.BufferGeometry, m: THREE_NS.Material, per: number, has: ((l: Look, i: number) => boolean) | null, colorKey: string): Part => {
    owned.push(g);
    let slots: Int32Array | null = null, people = count;
    if (has) {
      slots = new Int32Array(count).fill(-1);
      people = 0;
      for (let i = 0; i < count; i++) if (has(looks[i]!, i)) slots[i] = people++;
    }
    const n = people * per;
    // Keep the garment coordinate in the bind pose. The shirt is a compacted
    // subset of the torsos, so carry the wearer's tie colour across the remap.
    const trim = !low && m === M.cloth ? new Float32Array(Math.max(1, people)) : null;
    g.setAttribute("openingFade", new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, people)).fill(1), 1, false, per).setUsage(THREE.DynamicDrawUsage));
    const mesh = new THREE.InstancedMesh(g, m, Math.max(1, n));
    mesh.count = n;
    mesh.name = `crowd_${name}`;
    for (let i = 0; i < count; i++) {
      for (let s = 0; s < per; s++) {
        const who = slots ? slots[i]! : i;
        if (who < 0) continue;
        if (trim) trim[who] = name === "torso" ? 1 : name === "shirt" ? (suits.has(i) ? 3 + i % 3 : 2) : 0;
        mesh.setColorAt(who * per + s, c.setHex(cols[colorKey]![i]!));
      }
    }
    if (trim) g.setAttribute("tailoring", new THREE.InstancedBufferAttribute(trim, 1, false, per));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.userData.gteki_role = "ambient_crowd";
    if (diagnostics) {
      const peopleBySlot = slots && Array.from(slots.keys()).filter(i => slots[i]! >= 0);
      mesh.userData.instanceDataId = (instance: number) => {
        const slot = Math.floor(instance / per);
        return edgeAt(peopleBySlot ? peopleBySlot[slot]! : slot);
      };
    }
    if (!low) group.add(mesh);
    return { mesh, per, slots };
  };
  const P = {
    torso: make("torso", geo.torso, M.cloth, 1, null, "coat"),
    shirt: make("shirt", geo.shirt, M.cloth, 1, (l) => l.open, "shirt"),
    skirt: make("skirt", geo.skirt, M.cloth, 2, (l) => l.tail > 0, "tail"),
    head: make("head", geo.head, M.skin, 1, null, "skin"),
    hair0: make("hair_short", geo.hair0, M.hair, 1, (l) => l.hair === 0, "hair"),
    hair1: make("hair_long", geo.hair1, M.hair, 1, (l) => l.hair === 1, "hair"),
    hair2: make("hair_tail", geo.hair2, M.hair, 1, (l) => l.hair === 2, "hair"),
    upperArm: make("upper_arm", geo.upperArm, M.cloth, 2, null, "coat"),
    foreArm: make("forearm", geo.foreArm, M.cloth, 2, null, "coat"),
    hand: make("hand", geo.hand, M.skin, 2, null, "skin"),
    thigh: make("thigh", geo.thigh, M.cloth, 2, null, "leg"),
    shin: make("shin", geo.shin, M.cloth, 2, null, "leg"),
    shoe: make("shoe", geo.shoe, M.shoe, 2, null, "shoe"),
    backpack: make("backpack", geo.backpack, M.bag, 1, (l) => l.carry === "backpack", "bag"),
    shoulderBag: make("shoulder_bag", geo.shoulderBag, M.bag, 1, (l) => l.carry === "shoulderBag", "bag"),
  };
  const parts = Object.values(P);
  const hairParts = [P.hair0, P.hair1, P.hair2];

  // Phone: one merged rest figure, a packed per-person palette, and simple GPU limb swings.
  // Optional pieces collapse to zero area in the same draw; desktop keeps its full CPU IK pose.
  let lowMesh: THREE_NS.InstancedMesh | undefined;
  let lowPhase: THREE_NS.InstancedBufferAttribute | undefined;
  let lowReaction: THREE_NS.InstancedBufferAttribute | undefined;
  let lowGesture: THREE_NS.InstancedBufferAttribute | undefined;
  if (low) {
    const pieces: THREE_NS.BufferGeometry[] = [];
    const add = (g: THREE_NS.BufferGeometry, color: number, variant: number, x: number, y: number, scale = 1, pivot = 0, swing = 0) => {
      const rest = g.clone().scale(scale, scale, scale).translate(x, y, 0);
      const meta = Array.from({ length: rest.getAttribute("position").count }, () => [color, variant, pivot, swing]).flat();
      rest.setAttribute("part", new THREE.Float32BufferAttribute(meta, 4));
      pieces.push(rest);
    };
    add(geo.torso, 0, 0, 0, CHEST_Y);
    add(geo.shirt, 1, 1, 0, CHEST_Y);
    const neck = CHEST_Y + HEAD_PIVOT_DY;
    add(geo.head, 3, 0, 0, neck, HEAD_SCALE, catReactions ? -neck : 0);
    add(geo.hair0, 4, 0, 0, neck, HEAD_SCALE, catReactions ? -neck : 0);
    add(geo.shoulderBag, 7, 7, 0, CHEST_Y);
    add(geo.skirt, 2, 2, 0, HIPS_Y + THIGH_DY);
    for (const side of [1, -1]) {
      const hip = HIPS_Y + THIGH_DY, shoulder = CHEST_Y + SHOULDER_DY;
      add(geo.thigh, 5, 0, side * THIGH_X, hip, 1, hip, side * 0.32);
      add(geo.shin, 5, catReactions ? -1 : 0, side * THIGH_X, hip - L_THIGH, 1, hip, side * 0.32);
      add(geo.shoe, 6, 0, side * THIGH_X, ANKLE_H, 1, hip, side * 0.32);
      add(geo.upperArm, 0, 0, side * SHOULDER_X, shoulder, 1, shoulder, -side * 0.25);
      add(geo.foreArm, 0, 8, side * SHOULDER_X, shoulder - L_UPPER_ARM, 1, shoulder, -side * 0.25);
      add(geo.hand, 3, 9, side * SHOULDER_X, shoulder - L_UPPER_ARM - L_FOREARM, 1, shoulder, -side * 0.25);
    }
    const merged = mergeGeometries(pieces)!;
    pieces.forEach((g) => g.dispose());
    owned.push(merged);
    const paletteKeys = ["coat", "shirt", "tail", "skin", "hair", "leg", "shoe", "bag"];
    for (let half = 0; half < 2; half++) {
      const colors = looks.flatMap((_, i) => paletteKeys.slice(half * 4, half * 4 + 4).map((key) => cols[key]![i]!));
      merged.setAttribute(`palette${half}`, new THREE.InstancedBufferAttribute(new Float32Array(colors), 4));
    }
    const variants = looks.flatMap((l) => [Number(l.open), l.tail, l.hair, l.carry ? 2 * l.bagSide : 0]);
    merged.setAttribute("look", new THREE.InstancedBufferAttribute(new Float32Array(variants), 4));
    lowPhase = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
    merged.setAttribute("phase", lowPhase);
    // (pace, seed, life, stride): see lowTurns(); life fades gestures out during a cat reply. The stride is static,
    // packed here to save a vertex attribute slot (setXYZ at runtime leaves .w alone).
    lowGesture = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < count; i++) lowGesture.setXYZW(i, pace[i]!, seeds[i]!, 1, looks[i]!.stride);
    merged.setAttribute("gesture", lowGesture);
    if (catReactions) {
      lowReaction = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage);
      merged.setAttribute("catReaction", lowReaction);
    }
    merged.setAttribute("openingFade", new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
    M.cloth.onBeforeCompile = (shader) => {
      shader.uniforms.uCrowdClock = crowdClock;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
        attribute vec4 part, palette0, palette1, look;
        attribute float phase;
        attribute vec4 gesture;
        uniform float uCrowdClock;
        // lowTurns() and headCheck() in crowd.ts, term for term (the CPU upper-body mirror uses those).
        float crowdCheck() {
          float u = uCrowdClock / (3.4 + 3.2 * fract(gesture.y * 5.31)) + gesture.y * 3.0;
          float f = fract(u);
          return sin(floor(u) * 2.399 + gesture.y * ${TAU}) * smoothstep(0.02, 0.14, f) * (1.0 - smoothstep(0.34, 0.5, f));
        }
        vec2 crowdTurns() {
          float pace = gesture.x, seed = gesture.y;
          float twist = -${LOW_TWIST.toFixed(4)} * (0.8 + 0.4 * fract(seed * 11.3)) * sin(phase + (fract(seed * 7.13) - 0.5) * 0.5) * pace;
          float sway = ${LOW_SWAY.toFixed(4)} * (1.0 - pace) * sin(uCrowdClock * (0.45 + 0.25 * fract(seed * 3.7)) + seed * ${TAU});
          float head = -0.7 * twist + ${LOW_GLANCE.toFixed(4)} * pace * sin(uCrowdClock * (0.3 + 0.3 * fract(seed * 2.17)) + seed * ${2 * TAU})
            + ${LOW_CHECK.toFixed(4)} * (1.0 - pace) * crowdCheck();
          return gesture.z * vec2(twist + sway, head);
        }
        // Torso, shirt, arms, head, hair and bag turn as one rigid piece about the body's vertical axis.
        bool crowdUpper() { return part.x == 0.0 || part.x == 1.0 || part.x == 3.0 || part.x == 4.0 || part.x == 7.0; }
        bool crowdHead() { return (part.x == 3.0 || part.x == 4.0) && part.w == 0.0; }
        vec2 crowdYaw(vec2 v) {
          vec2 t = crowdTurns();
          float a = t.x + (crowdHead() ? t.y : 0.0);
          return vec2(cos(a) * v.x + sin(a) * v.y, -sin(a) * v.x + cos(a) * v.y);
        }
        // Arm swing: per-person amplitude, left/right balance and lag, scaled by pace; a small drift standing.
        float crowdArm() {
          float side = part.w < 0.0 ? 1.0 : -1.0;
          float amp = (0.78 + 0.4 * fract(gesture.y * 13.7)) * (1.0 + side * (fract(gesture.y * 29.3) - 0.5) * 0.24);
          if (abs(look.w) == 2.0 && side * look.w > 0.0) amp *= 0.35; // the strap hand swings little
          float drift = 0.035 * (1.0 - gesture.x) * gesture.z * sin(uCrowdClock * (0.5 + 0.3 * fract(gesture.y * 3.7)) + gesture.y * ${TAU} + side * 1.3);
          return sin(phase + (fract(gesture.y * 7.13) - 0.5) * 0.5) * part.w * amp * gesture.x + drift;
        }
        ${catReactions ? "attribute vec2 catReaction;" : ""}
        ${catReactions ? `
        // Two-bone bend in the sagittal plane, with the ankle fixed at its rest position.
        vec2 crowdKneeAngles() {
          float rise = ${HIPS_Y + THIGH_DY - ANKLE_H} - ${RUB_DROP} * catReaction.y;
          float back = ${RUB_HIP_BACK} * catReaction.y;
          float lengthSq = rise * rise + back * back;
          float distance = sqrt(lengthSq);
          float tilt = atan(back, rise);
          float thigh = acos(clamp((lengthSq + ${L_THIGH ** 2 - L_SHIN ** 2}) / (${2 * L_THIGH} * distance), -1.0, 1.0));
          float shin = acos(clamp((lengthSq + ${L_SHIN ** 2 - L_THIGH ** 2}) / (${2 * L_SHIN} * distance), -1.0, 1.0));
          return vec2(-tilt - thigh, shin - tilt);
        }` : ""}
        float crowdLegPhase() { return mod(phase + (part.w < 0.0 ? ${Math.PI} : 0.0), ${TAU}); }
        float crowdFootForward() {
          ${catReactions ? "if (catReaction.x > 0.0) return 0.0;" : ""}
          float p = crowdLegPhase() / ${TAU};
          float stride = gesture.w;
          // Phase advances by speed / (stride * body width): world stance velocity is exactly -speed.
          if (p >= 0.5) return stride * (0.75 - p);
          float u = p * 2.0;
          return stride * (-0.25 - 0.5 * u + 3.0 * u * u - 2.0 * u * u * u);
        }
        float crowdAngle() {
          ${catReactions ? `if (part.z < 0.0) return catReaction.x;
          if (catReaction.y > 0.0) {
            if (part.x == 5.0) {
              vec2 angles = crowdKneeAngles();
              return part.y < 0.0 ? angles.y : angles.x;
            }
            if (part.w > 0.0 && part.z > ${HIPS_Y}) return -0.30 * catReaction.y;
          }
          if (catReaction.x > 0.0) return 0.0;` : ""}
          if (part.x == 6.0) return 0.0; // a flat sole has a fixed contact vertex throughout stance
          if (part.x == 5.0) return -asin(crowdFootForward() / (${HIPS_Y + THIGH_DY - ANKLE_H}));
          return part.w == 0.0 ? 0.0 : crowdArm();
        }
        vec2 crowdBend(vec2 v, float angle) {
          return mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*v;
        }
        vec3 crowdSwing(vec3 v, float point) {
          float a = crowdAngle();
          if (part.w!=0. && part.z>${HIPS_Y}) {
            // Tags 8 and 9 share the elbow. A zero pivot offset rotates normals.
            float side=-sign(part.w);
            float brace=side*look.w>1.5 ? gesture.z : 0.;
            if (part.y>=8.) {
              v.y+=point*${L_UPPER_ARM};
              if (part.y==9.) {
                v.y+=point*${L_FOREARM};
                v.yz=crowdBend(v.yz,mix(.11,1.17,brace)*gesture.z);
                v.y-=point*${L_FOREARM};
              }
              float flex=.32+.11*side*cos(phase-.7)*gesture.x;
              v.yz=crowdBend(v.yz,-mix(flex,1.78,brace)*gesture.z);
              v.y-=point*${L_UPPER_ARM};
            }
            v.yz=crowdBend(v.yz,a+mix(.11,.335,brace)*gesture.z);
            v.x-=point*side*${SHOULDER_X};
            v.xy=crowdBend(v.xy,side*mix(.074,.29,brace)*gesture.z);
            v.x+=point*side*${SHOULDER_X};
            return v;
          }
          v.yz=crowdBend(v.yz,a);
          return v;
        }
        float crowdLegOffset() {
          ${catReactions ? "if (catReaction.x > 0.0) return 0.0;" : ""}
          if (part.x != 5.0 && part.x != 6.0) return 0.0;
          float a = crowdAngle();
          float low = 1e9;
          ${Array.from({ length: geo.solePts.length / 2 }, (_, i) => {
            const y = geo.solePts[i * 2 + 1]!;
            return `low = min(low, (${ANKLE_H} - part.z) * cos(a) + ${y.toFixed(9)});`;
          }).join("\n")}
          return -part.z - low + ${LOW_SWING_LIFT} * max(0.0, sin(phase) * sign(part.w));
        }
      `).replace("#include <color_vertex>", `#include <color_vertex>
        int slot = int(part.x);
        float hex = slot < 4 ? palette0[slot] : palette1[slot - 4];
        vec3 rgb = mod(floor(hex / vec3(65536.0, 256.0, 1.0)), 256.0) / 255.0;
        vColor.rgb *= mix(rgb / 12.92, pow((rgb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), rgb));
      `).replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        if (part.y == 7.0 && look.w < 0.0) objectNormal.xz *= -1.0;
        objectNormal = crowdSwing(objectNormal,0.);
        if (crowdUpper()) objectNormal.xz = crowdYaw(objectNormal.xz);
      `).replace("#include <begin_vertex>", `#include <begin_vertex>
        float tag = part.y;
        bool shown = tag <= 0.0 || tag >= 8.0 || (tag == 1.0 && look.x > 0.5) || (tag == 2.0 && look.y > 0.5)
          || (tag >= 3.0 && tag <= 5.0 && tag - 3.0 == look.z)
          || (tag == 6.0 && look.w == 1.0) || (tag == 7.0 && abs(look.w) == 2.0);
        if (tag == 2.0 && look.y == 1.0) transformed.y = ${TAIL_TOP} + (transformed.y - ${TAIL_TOP}) * 0.77;
        if (tag == 7.0 && look.w < 0.0) transformed.xz *= -1.0;
        float pivot = abs(part.z);
        ${catReactions ? `if (tag < 0.0 && catReaction.y > 0.0) pivot -= ${L_THIGH};` : ""}
        transformed.y -= pivot;
        transformed = crowdSwing(transformed,1.);
        transformed.y += pivot;
        if (crowdUpper()) transformed.xz = crowdYaw(transformed.xz);
        // Ground the flat sole and align its rigid leg's ankle; only the swing side lifts.
        transformed.y += crowdLegOffset();
        if (part.x == 6.0) transformed.z += crowdFootForward();
        ${catReactions ? `
          if (catReaction.y > 0.0 && part.x != 6.0) {
            if (tag < 0.0) {
              float shin = crowdKneeAngles().y;
              transformed.y += ${ANKLE_H} + ${L_SHIN} * cos(shin) - pivot;
              transformed.z += ${L_SHIN} * sin(shin);
            } else {
              transformed.y -= ${RUB_DROP} * catReaction.y;
              float lean = part.x == 5.0 ? 0.0 : clamp((transformed.y + ${RUB_DROP} * catReaction.y - ${HIPS_Y}) * 0.43, 0.0, 0.28);
              transformed.z += (lean - ${RUB_HIP_BACK}) * catReaction.y;
            }
          }
        ` : ""}
        if (!shown) transformed = vec3(0.0);
      `);
    };
    lowMesh = new THREE.InstancedMesh(merged, M.cloth, count);
    lowMesh.name = "crowd_low";
    lowMesh.frustumCulled = false;
    lowMesh.userData.gteki_role = "ambient_crowd";
    if (diagnostics) lowMesh.userData.instanceDataId = edgeAt;
    lowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(lowMesh);
  }

  for (const material of Object.values(M)) {
    const previous = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      previous.call(material, shader, renderer);
      shader.uniforms.uNearFade = nearFade;
      if (material === M.skin || (low && material === M.cloth)) {
        const bind = low ? `part.x==3. && part.w==0. ? (position-vec3(0.,${CHEST_Y + HEAD_PIVOT_DY},0.))/${HEAD_SCALE} : vec3(0.)` : "position";
        portrait(shader, crowdClock, `vec3 facePoint=${bind}; float person=fract(.317+float(gl_InstanceID)*.618034);`);
      }
      if (material === M.cloth) {
        // Phone already packs every part into one draw. Use its slot, never another attribute.
        const panel = low ? `vec4(position,part.x == 1. ? 2. : (part.x == 0. && part.w == 0. ? 1. : 0.))`
          : `vec4(position.x,position.y+${CHEST_Y},position.z,tailoring)`;
        shader.vertexShader = shader.vertexShader.replace("void main() {", `
          ${low ? "" : "attribute float tailoring;"}
          varying vec4 vPanel;
          void main() {
            vPanel = ${panel};`);
        shader.fragmentShader = shader.fragmentShader
          .replace("void main() {", "varying vec4 vPanel;\nvoid main() {")
          .replace("#include <color_fragment>", `#include <color_fragment>
            float x = vPanel.x, y = vPanel.y, ax = abs(x);
            float px = clamp(fwidth(x)+fwidth(y),.002,.05);
            if (vPanel.w == 1.) {
              float front = smoothstep(.04,.085,vPanel.z);
              float notch = abs(ax-.027-.22*clamp(y-1.07,0.,.36));
              float lapel = (1.-smoothstep(.005,.012+px,notch))*smoothstep(1.01,1.15,y);
              float welt = (1.-smoothstep(.002,.006+px,abs(y-.978-.14*ax)))*smoothstep(.04,.06,ax);
              float placket = 1.-smoothstep(.001,.004+px,ax);
              float yoke = 1.-smoothstep(.001,.005+px,abs(y-1.33-.23*ax));
              float seam = mix(yoke+placket,welt+placket+lapel,front);
              float button = 1.-smoothstep(.005,.008+px,length(vec2(x-.013,mod(y-.966,.081)-.04)));
              diffuseColor.rgb *= 1.-min(.58,seam*.44)*(.003/px+.33);
              diffuseColor.rgb += vec3(.21,.153,.098)*button*front*(1.-smoothstep(1.16,1.20,y))*min(1.,.009/px);
              diffuseColor.rgb += vec3(.025,.023,.021)*front*lapel;
            } else if (vPanel.w >= 2. && vPanel.z > .058) {
              float collar = 1.-smoothstep(.003,.008+px,abs(y-1.369-.96*ax));
              float width = .012+.008*(1.-smoothstep(1.12,1.32,y))+.006*smoothstep(1.36,1.40,y);
              float tie = (1.-smoothstep(width-.003,width+px*.55,ax))*(1.-smoothstep(1.39,1.425,y));
              vec3 silk = vPanel.w < 3.5 ? vec3(.19,.025,.037) : vPanel.w < 4.5 ? vec3(.024,.086,.123) : vec3(.093,.059,.034);
              diffuseColor.rgb *= 1.-.36*collar;
              if (vPanel.w > 2.5) diffuseColor.rgb = mix(diffuseColor.rgb,silk,tie);
            }`);
      }
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", "attribute float openingFade;\nvarying float vOpeningFade;\nvoid main() {\nvOpeningFade = openingFade;");
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", "uniform vec2 uNearFade;\nvarying float vOpeningFade;\nvoid main() {")
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
          if (vOpeningFade <= 1.0 && (uNearFade.y > uNearFade.x || vOpeningFade < 1.0)) {
            float crowdFade = vOpeningFade * (uNearFade.y > uNearFade.x ? smoothstep(uNearFade.x, uNearFade.y, length(vViewPosition)) : 1.0);
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (ign >= crowdFade) discard;
          }`)
        // The strip lights leave navy coats almost black at Central B1. Shape a cool weave highlight
        // with the normal, only at low albedos. Both tiers still receive the station's light and AO.
        .replace("#include <lights_physical_fragment>", `
          float crowdDark = exp(-dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.035);
          vec3 crowdUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float crowdKey = dot(normal, crowdUp);
          float crowdRim = 1.0 - clamp(dot(normal, isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition)), 0.0, 1.0);
          vec3 crowdWeave = 3.5 * diffuseColor.rgb + vec3(0.028, 0.031, 0.035);
          diffuseColor.rgb += crowdWeave * crowdDark * max(0.4, 0.8 + 0.3 * crowdKey + 0.45 * crowdRim * crowdRim * (0.6 + 0.4 * crowdKey));
          #include <lights_physical_fragment>`)
        // Floor bounce: the lit floor returns part of the overhead light to down-facing cloth (view factor of the
        // floor plane, ~0.25 albedo). Taken from the envMap's own up-facing irradiance, so a dark zone stays dark.
        .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
          #if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
            iblIrradiance += 0.25 * clamp(0.5 - 0.5 * crowdKey, 0.0, 1.0) * (0.4 + 0.6 * crowdDark) * getIBLIrradiance(crowdUp);
          #endif`)
        .replace("#include <opaque_fragment>", `
          // The diffuse station probes alone lose shape under a dim ceiling.
          // A broad side key, warm shoulder light and soft return from the floor.
          vec3 windowDir = mat3(viewMatrix)*vec3(-.58,.68,.45);
          float faceLight = max(0.,dot(normal,windowDir));
          float rim = crowdRim*crowdRim*(.6+.4*crowdKey);
          vec3 clothLight = vec3(.17,.18,.215)+vec3(.55,.405,.25)*faceLight;
          outgoingLight = outgoingLight*.85+diffuseColor.rgb*clothLight;
          outgoingLight += (vec3(.075,.062,.047)+.14*diffuseColor.rgb)*rim;
          #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => low && material === M.cloth
      ? (catReactions ? "crowd-near-fade-low-cat-g4" : "crowd-near-fade-low-g4")
      : material === M.cloth ? "crowd-near-fade-tailored" : material === M.skin ? "crowd-near-fade-face" : "crowd-near-fade";
  }

  // GTAO draws the scene with one override material, which would ignore that discard and put the whole person
  // into its depth/normal buffers (a dark halo on the walls behind a faded pedestrian). Each high-tier part is
  // therefore drawn with this normal-material twin instead (`allowOverride = false` keeps GTAO's override off
  // it), carrying the same dither on the same nearFade uniform. `meshnormal` has no vViewPosition without
  // FLAT_SHADED, so the twin carries its own view-space varying. One twin for every part: one program, no
  // allocation per frame. Low tier has no GTAO.
  let normalTwin: THREE_NS.MeshNormalMaterial | undefined;
  if (!low) {
    normalTwin = new THREE.MeshNormalMaterial();
    normalTwin.blending = THREE.NoBlending;
    normalTwin.allowOverride = false;
    normalTwin.onBeforeCompile = (shader) => {
      shader.uniforms.uNearFade = nearFade;
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", "attribute float openingFade;\nvarying float vOpeningFade;\nvoid main() {\nvOpeningFade = openingFade;")
        .replace("#include <common>", `varying vec3 vCrowdView;\n#include <common>`)
        .replace("#include <project_vertex>", `#include <project_vertex>\nvCrowdView = -mvPosition.xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", "uniform vec2 uNearFade;\nvarying float vOpeningFade;\nvarying vec3 vCrowdView;\nvoid main() {")
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
          if (vOpeningFade <= 1.0 && (uNearFade.y > uNearFade.x || vOpeningFade < 1.0)) {
            float crowdFade = vOpeningFade * (uNearFade.y > uNearFade.x ? smoothstep(uNearFade.x, uNearFade.y, length(vCrowdView)) : 1.0);
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (ign >= crowdFade) discard;
          }`);
    };
    normalTwin.customProgramCacheKey = () => "crowd-near-fade-normal";
    for (const part of parts) part.mesh.userData.gteki_gtao_twin = normalTwin;
  }

  const pos = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3();
  const catTargets = catReactions ? Array.from({ length: count }, () => new THREE.Vector3(Infinity, 0, 0)) : null;
  type PassingObstacle = { feet: THREE_NS.Vector3; cat: THREE_NS.Vector3 };
  const stagedByPath = new Map<Path, PassingObstacle[]>();
  const replyOffsets = catReactions ? new Float64Array(ambientCount) : null;
  const walkerPositions = Array.from({ length: count }, () => new THREE.Vector3(Infinity, 0, 0));
  const dressingDirections = dressing.map(() => new THREE.Vector3());
  const walkOrder = agents.map((_, i) => i);
  let initialized = false;
  const catReactionSeconds = 2.70;
  let reaction: { index: number; cat: THREE_NS.Vector3; until: number; rub: boolean; feet: THREE_NS.Vector3 } | null = null;
  let along = 0; // horizontal distance from the edge start at the last sample()
  const q = new THREE.Quaternion(), base = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const bodyScale = new THREE.Vector3();
  // Camera position as last rendered (onBeforeRender gives the camera without any API change);
  // pedestrians that would fill the lens are hidden instead of blocking the view.
  const cam = new THREE.Vector3(1e9, 0, 0);
  let cameraFocus: THREE_NS.Vector3 | null = null;
  let avatarPosition: THREE_NS.Vector3 | null = null;
  let openingZone: { camera: THREE_NS.Camera; floorY: number } | null = null;
  let openingWalkHeld = false;
  const openingFades = new Float32Array(count).fill(1);
  const focusFades = new Float32Array(count).fill(1);
  const renderFades = new Float32Array(count).fill(1);
  const openingHeld = new Uint8Array(count);
  let cameraSignFocus: { x: number; y: number; z: number; halfWidthX: number; halfWidthZ: number; halfHeight: number } | null = null;
  const projected = new THREE.Vector3();
  const focusSegment = new THREE.Vector3(), focusBody = new THREE.Vector3();
  const focusBounds = new THREE.Box3();
  const camForward = new THREE.Vector3(0, 0, -1), camHeading = new THREE.Vector3();
  const frustum = new THREE.Frustum(), viewProj = new THREE.Matrix4();
  let renders = 0;
  (lowMesh ?? P.torso.mesh).onBeforeRender = (_r, _s, camera) => {
    renders++;
    cam.setFromMatrixPosition(camera.matrixWorld);
    camHeading.setFromMatrixColumn(camera.matrixWorld, 2).negate(); // the camera looks down its local -Z
    camHeading.y = 0;
    if (camHeading.lengthSq() > 1e-8) camForward.copy(camHeading).normalize(); // straight down/up: keep the last heading
    frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  };
  // A fixed head-count spread over every verified passage is ~1 person per 30 m on phones. Instead,
  // people far from the camera and out of view step back in 6-40 m away on low tier, or 12-40 m
  // on high tier. Low tier prefers landings ahead of the camera and walks toward the camera
  // along the local path tangent, so a person beyond the top of the frame can walk into it.
  const FAR_M = 50, SPAWN_MIN_M = low ? 6 : 12, SPAWN_MAX_M = 40, MAX_MOVES_PER_FRAME = 2;
  // The camera's actual view volume, padded by a body-sized sphere (any aspect ratio or FOV).
  const body = new THREE.Sphere(new THREE.Vector3(), 1.2);
  // The pad grows ~7° with distance: the view used is the last rendered one, a frame behind a fast turn.
  const inView = (p: THREE_NS.Vector3) =>
    frustum.intersectsSphere(body.set(body.center.set(p.x, p.y + 0.9, p.z), 1.2 + 0.12 * p.distanceTo(cam)));
  function blocker(i: number, gap = WALKER_GAP_M, from?: THREE_NS.Vector3, passingGapSq = gap * gap) {
    const gapSq = gap * gap;
    const { x, y, z } = pos;
    const walker = agents[i]!;
    for (let j = 0; j < count; j++) {
      if (j === i) continue;
      const other = walkerPositions[j]!;
      const dx = x - other.x;
      if (Math.abs(dx) >= gap) continue;
      const dz = z - other.z;
      if (Math.abs(dz) >= gap) continue;
      const dy = y - other.y;
      const distance = dx * dx + dy * dy + dz * dz;
      if (distance < gapSq && (!from || distance <= other.distanceToSquared(from))) {
        const obstacle = agents[j]!;
        if (distance < passingGapSq || j >= ambientCount || pathGate[obstacle.path]! >= 0 ||
            (obstacle.path === walker.path && obstacle.forward === walker.forward)) return j;
      }
    }
    return -1;
  }

  // The lateral room to pass at a junction cannot buy a second place in
  // the same gate slot. Reserve longitudinal space even before the next
  // collectGateLines, including the dense fallback during initial placement.
  function gateSlotBlocker(i: number, path: number, s: number) {
    if (pathGate[path]! < 0) return -1;
    for (let j = 0; j < ambientCount; j++) {
      if (j === i || walkerPositions[j]!.x === Infinity) continue;
      const other = agents[j]!;
      if (other.path === path && Math.abs(s - other.s) < QUEUE_GAP_M) return j;
    }
    return -1;
  }

  function movementBlocker(i: number, path: number, from: THREE_NS.Vector3, joining = false) {
    if (pathGate[path]! >= 0) {
      if (joining) {
        const occupied = gateSlotBlocker(i, path, agents[i]!.s);
        if (occupied >= 0) return occupied;
      }
      for (let j = 0; j < ambientCount; j++) {
        if (j === i || agents[j]!.path !== path) continue;
        const other = walkerPositions[j]!;
        const distance = other.distanceToSquared(pos);
        if (distance < QUEUE_GAP_M ** 2 && distance <= other.distanceToSquared(from)) return j;
      }
    }
    return blocker(i, WALKER_GAP_M, from);
  }

  function relocate(i: number, a: Agent): boolean {
    for (let attempt = 0; attempt < (low ? 32 : 8); attempt++) {
      let r = rand() * total, k = 0;
      while (k < paths.length - 1 && r > paths[k]!.length) r -= paths[k++]!.length;
      // Ticket gates drain their queues. New passengers enter at the station's other ends.
      if (pathGate[k]! >= 0) continue;
      sample(paths[k]!, r);
      const dx = pos.x - cam.x, dy = pos.y + 1.1 - cam.y, dz = pos.z - cam.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < SPAWN_MIN_M || d > SPAWN_MAX_M || Math.abs(dy) > 6 || inView(pos)) continue;
      const behind = dx * camForward.x + dz * camForward.z < 0;
      // Phone arrivals favour the view ahead, while still admitting walkers on rear passages.
      if (low && attempt < 24 && behind) continue;
      const towardCamera = -dir.x * dx - dir.z * dz;
      let forward = !low || Math.abs(towardCamera) < 1e-6 ? rand() < 0.5 : towardCamera > 0;
      if (!seeded.has(k)) {
        // A path left out of the seeded start has no walkers but these arrivals, and on phones the camera rule above sends them
        // all one way where the path ahead is in view. Each arrival takes the direction fewer of its walkers have, so it carries
        // people both ways. No random draw: the walking stream is consumed as before.
        let lead = 0;
        for (let j = 0; j < ambientCount; j++) if (j !== i && agents[j]!.path === k) lead += agents[j]!.forward ? 1 : -1;
        if (lead) forward = lead < 0;
      }
      sampleWalker(paths[k]!, a, r, null, 0, 0, k, forward);
      if (blocker(i, ARRIVAL_GAP_M) >= 0 || inView(pos) ||
          clearanceSq(pos, reaction, stagedByPath.get(paths[k]!)) < REPLY_CLEARANCE_M ** 2) continue;
      let locals = 0;
      for (let j = 0; j < ambientCount; j++) {
        if (j !== i && walkerPositions[j]!.distanceToSquared(pos) < 64) locals++;
      }
      if (locals >= (low && behind ? 3 : 7)) continue;
      a.forward = forward;
      a.path = k;
      a.s = Math.min(paths[k]!.length, r);
      a.hiddenUntil = renders;
      a.waiting = 0;
      setDest(a);
      return true;
    }
    return false;
  }
  const NEAR_CAM_M = 1.2;
  const up = new THREE.Vector3(0, 1, 0);

  function sample(p: Path, s: number) {
    let i = 1;
    while (i < p.cum.length - 1 && p.cum[i]! < s) i++;
    const t = Math.min(1, Math.max(0, (s - p.cum[i - 1]!) / Math.max(1e-6, p.cum[i]! - p.cum[i - 1]!)));
    pos.lerpVectors(p.pts[i - 1]!, p.pts[i]!, t);
    along = p.hcum[i - 1]! + t * (p.hcum[i]! - p.hcum[i - 1]!);
    if (p.aisle && along > p.aisle.from) dir.subVectors(pointAt(p, s + AISLE_CHORD_M, chordA), pointAt(p, s - AISLE_CHORD_M, chordB)).setY(0).normalize();
    else dir.subVectors(p.pts[i]!, p.pts[i - 1]!).setY(0).normalize();
  }

  const chordA = new THREE.Vector3(), chordB = new THREE.Vector3();
  function pointAt(p: Path, s: number, out: THREE_NS.Vector3) {
    let i = 1;
    while (i < p.cum.length - 1 && p.cum[i]! < s) i++;
    return out.lerpVectors(p.pts[i - 1]!, p.pts[i]!, clamp((s - p.cum[i - 1]!) / Math.max(1e-6, p.cum[i]! - p.cum[i - 1]!), 0, 1));
  }

  function levelAt(p: (typeof paths)[number], s: number) {
    let i = 1;
    while (i < p.cum.length - 1 && p.cum[i]! < s) i++;
    return p.level[i - 1]!;
  }

  /** Last drawn feet of the walker being stepped (null while spawning, relocated or hidden): see LANE_SLEW_MPS. */
  let slewFrom: THREE_NS.Vector3 | null = null;
  function sampleWalker(p: Path, a: Agent, s: number, obstacle: PassingObstacle | null, lastOffset: number, dt: number,
    pathIndex = a.path, forward = a.forward) {
    sample(p, s);
    const measured = (p as (typeof paths)[number]).measured;
    if (!forward) dir.negate();
    side.crossVectors(dir, up);
    let off = -0.3 + a.offset * 0.4;
    const gateHere = pathGate[pathIndex]!;
    if (gateHere >= 0 && (forward ? p.to : p.from) === gateLines[gateHere]!.id) {
      off *= Math.max(0, Math.min(1, (forward ? p.length - s : s) / 6));
    }
    let min = 0, max = 0;
    if (p.lane?.left.length) {
      // Lane bounds use horizontal distance, and leave room for shoulders.
      const k = Math.min(p.lane.left.length - 1, Math.floor(along / p.lane.stepM));
      const signed = p.lane.signed;
      const left = signed ? signedLaneBound(p.lane.left, p.lane.stepM, k, along)
        : Math.max(0, measured ? signedLaneBound(p.lane.left, p.lane.stepM, k, along, LANE_PINCH_EASE) : p.lane.left[k]! - LANE_SHOULDER_M);
      const right = signed ? signedLaneBound(p.lane.right, p.lane.stepM, k, along)
        : Math.max(0, measured ? signedLaneBound(p.lane.right, p.lane.stepM, k, along, LANE_PINCH_EASE) : p.lane.right[k]! - LANE_SHOULDER_M);
      min = forward ? -left : -right;
      max = forward ? right : left;
      if (measured) {
        // Corners: every inner vertex, the node ahead (the path this walker's trip takes on, else the sharpest choice
        // there) and the node it joined this path from.
        const caps = (p as (typeof paths)[number]).caps, end = p.hcum[p.hcum.length - 1]!, node = forward ? p.to : p.from;
        let cap = Infinity, ahead = Infinity;
        for (let v = 1; v < caps.length - 1; v++) cap = Math.min(cap, caps[v]! + CORNER_EASE * Math.abs(along - p.hcum[v]!));
        const wanted = a.dest === null ? undefined : table.row(a.dest)?.next.get(node);
        if (wanted !== undefined && wanted !== pathIndex) ahead = turnCap(pathIndex, wanted, node);
        else for (const q of byNode.get(node) ?? []) if (q !== pathIndex) ahead = Math.min(ahead, turnCap(pathIndex, q, node));
        cap = Math.min(cap, ahead + CORNER_EASE * (forward ? end - along : along));
        if (a.bend?.path === pathIndex) cap = Math.min(cap, a.bend.cap + CORNER_EASE * (a.bend.forward ? along : end - along));
        min = Math.max(min, -cap);
        max = Math.min(max, cap);
      }
      if (p.aisle) {
        const keep = smoothstep(p.aisle.from, p.aisle.to, along);
        if (keep > 0) max = Math.max(min, Math.min(max, lerp(max, -AISLE_M, keep)));
      }
    }
    // The spare side of a gate spur can change along a queue
    // (Central 2 narrows on the left at the reader and on the right at
    // the junction). Reserve room on the opposite side for walkers
    // coming back out when the gate stays in view. Offsets are in each
    // walker's own frame. At a pinch, the measured bounds still win.
    const twoWay = gateHere >= 0 && (gateLines[gateHere]!.twoWay || (forward ? p.from : p.to) === gateLines[gateHere]!.id);
    if (measured && twoWay && dt > 0) {
      off = Math.max(off, (min + max + PASSING_LANES_M) / 2);
    }
    off = clamp(off, min, max);
    let desired = off;
    for (const staged of stagedByPath.get(p) ?? []) desired = bypassOffset(staged, desired, min, max);
    const shift = obstacle ? bypassOffset(obstacle, desired, min, max) - off : desired !== off ? desired - off
      : Math.sign(lastOffset) * Math.max(0, Math.abs(lastOffset) - dt * 1.15);
    let placed = clamp(off + shift, min, max);
    // Ease into the return lane at a dead end instead of popping across
    // the queue in one frame. Bounds still take precedence at corners.
    if (measured && (gateHere < 0 || twoWay) && slewFrom && dt > 0 && !obstacle && desired === off) {
      const was = (slewFrom.x - pos.x) * side.x + (slewFrom.z - pos.z) * side.z;
      placed = clamp(clamp(placed, was - LANE_SLEW_MPS * dt, was + LANE_SLEW_MPS * dt), min, max);
    }
    pos.addScaledVector(side, placed);
    return placed - off;
  }

  function bypassOffset(obstacle: PassingObstacle, offset: number, min: number, max: number) {
    if (Math.abs(pos.y - obstacle.feet.y) >= 0.7) return offset;
    const ax = obstacle.feet.x - pos.x, az = obstacle.feet.z - pos.z;
    const bx = obstacle.cat.x - pos.x, bz = obstacle.cat.z - pos.z;
    const aheadA = ax * dir.x + az * dir.z, aheadB = bx * dir.x + bz * dir.z;
    const acrossA = ax * side.x + az * side.z, acrossB = bx * side.x + bz * side.z;
    const ahead = Math.max(0, Math.min(aheadA, aheadB), -Math.max(aheadA, aheadB));
    // Stay on one side of the whole pair as the walker advances along the lane.
    const left = Math.min(acrossA, acrossB) - 0.76;
    const right = Math.max(acrossA, acrossB) + 0.76;
    if (offset <= left || offset >= right) return offset;
    const bypass = left >= min && (right > max || offset - left <= right - offset) ? left : right <= max ? right
      : min - left < right - max ? min : max;
    return lerp(offset, bypass, 1 - smoothstep(0.72, 1.95, ahead));
  }

  function replyDistanceSq(walker: THREE_NS.Vector3, feet: THREE_NS.Vector3, cat: THREE_NS.Vector3) {
    const x = cat.x - feet.x, z = cat.z - feet.z;
    const dx = walker.x - feet.x, dz = walker.z - feet.z;
    const lengthSq = x * x + z * z;
    const t = lengthSq ? clamp((dx * x + dz * z) / lengthSq, 0, 1) : 0;
    return Math.abs(walker.y - lerp(feet.y, cat.y, t)) < 0.7 ? (dx - t * x) ** 2 + (dz - t * z) ** 2 : Infinity;
  }

  function clearanceSq(walker: THREE_NS.Vector3, reply: PassingObstacle | null, staged?: PassingObstacle[]) {
    let clearance = reply ? replyDistanceSq(walker, reply.feet, reply.cat) : Infinity;
    for (const person of staged ?? []) clearance = Math.min(clearance, replyDistanceSq(walker, person.feet, person.cat));
    return clearance;
  }

  /* ---------------- pose: chained pivot matrices per person ---------------- */
  const eul = new THREE.Euler(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion();
  const vp = new THREE.Vector3(), vs = new THREE.Vector3(1, 1, 1), vsc = new THREE.Vector3(), axisX = new THREE.Vector3(1, 0, 0);
  const mHipsL = new THREE.Matrix4(), mHips = new THREE.Matrix4(), mHipsInv = new THREE.Matrix4(), mChest = new THREE.Matrix4(), mHead = new THREE.Matrix4();
  const mT = new THREE.Matrix4(), mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), mC = new THREE.Matrix4();
  const ftL: FootSample = { f: 0, lift: 0, pitch: 0 }, ftR: FootSample = { f: 0, lift: 0, pitch: 0 };
  const gnd = { dy: 0, dz: 0, z0: 0 };
  // Sole extent (shoe frame z, toe +Z) and per-foot floor under the sole: [contact rise, slope pitch] in body units.
  let soleZ0 = Infinity, soleZ1 = -Infinity;
  for (let k = 0; k < geo.solePts.length; k += 2) { soleZ0 = Math.min(soleZ0, geo.solePts[k]!); soleZ1 = Math.max(soleZ1, geo.solePts[k]!); }
  const footFloor = new Float64Array(4);
  /** World floor rise (m) from the walker's point at arc s on p to the point (ox, oz) metres away horizontally, read off the
   * polyline's own elevation at that point's projected horizontal distance (the floor the walker is drawn on, extended with
   * the end segments' grade past either end). */
  function floorRise(p: Path, s: number, ox: number, oz: number) {
    const { pts, cum, hcum } = p, n = pts.length;
    let i = 1;
    while (i < n - 1 && cum[i]! < s) i++;
    const a = pts[i - 1]!, b = pts[i]!, hl = hcum[i]! - hcum[i - 1]!;
    if (hl < 1e-6) return 0;
    const t = clamp((s - cum[i - 1]!) / Math.max(1e-6, cum[i]! - cum[i - 1]!), 0, 1);
    const h = hcum[i - 1]! + t * hl + (ox * (b.x - a.x) + oz * (b.z - a.z)) / hl;
    let j = i;
    while (j < n - 1 && h > hcum[j]!) j++;
    while (j > 1 && h < hcum[j - 1]!) j--;
    const c = pts[j - 1]!, d = pts[j]!;
    return c.y + (d.y - c.y) * (h - hcum[j - 1]!) / Math.max(1e-6, hcum[j]! - hcum[j - 1]!) - (a.y + t * (b.y - a.y));
  }
  const d3 = new THREE.Vector3(), u3 = new THREE.Vector3(), n3 = new THREE.Vector3(), t3 = new THREE.Vector3();
  const xAx = new THREE.Vector3(), yAx = new THREE.Vector3(), zAx = new THREE.Vector3();
  let clock = 0;

  /** local = translation * rotation (YXZ euler), written into out. */
  const loc = (out: THREE_NS.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
    eul.set(rx, ry, rz, "YXZ");
    return out.makeRotationFromEuler(eul).setPosition(x, y, z);
  };
  const put = (part: Part, i: number, side: number, m: THREE_NS.Matrix4) => {
    const who = part.slots ? part.slots[i]! : i;
    if (who >= 0) part.mesh.setMatrixAt(who * part.per + side, m);
  };
  const hideParts = (i: number) => {
    if (lowMesh) { lowMesh.setMatrixAt(i, hidden); return; }
    for (const part of parts) {
      if (part.per === 2) { put(part, i, 0, hidden); put(part, i, 1, hidden); } else put(part, i, 0, hidden);
    }
  };

  const hide = (i: number) => {
    shadows?.setMatrixAt(i, hidden);
    dressing[i - ambientCount]?.wear?.(clock, 0);
    hideParts(i);
  };
  const cast = site && band && typeof document !== "undefined"
    ? createNpcCast(site, band, low, M.bag, normalTwin) : undefined;
  if (cast) group.add(cast.group);

  /** Two-bone leg to an ankle target given in the pelvis frame; writes the thigh quaternion and the knee flexion. */
  function legIK(s: number, tx: number, ty: number, tz: number, qThigh: THREE_NS.Quaternion): number {
    d3.set(tx - s * THIGH_X, ty - THIGH_DY, tz);
    const len = clamp(d3.length(), Math.abs(L_THIGH - L_SHIN) + 0.02, (L_THIGH + L_SHIN) * 0.994);
    u3.copy(d3).normalize();
    const cosKnee = (L_THIGH * L_THIGH + L_SHIN * L_SHIN - len * len) / (2 * L_THIGH * L_SHIN);
    const flex = Math.PI - Math.acos(clamp(cosKnee, -1, 1));
    const cosA = (L_THIGH * L_THIGH + len * len - L_SHIN * L_SHIN) / (2 * L_THIGH * len);
    const ang = Math.acos(clamp(cosA, -1, 1));
    // the knee points forward (a little outward); the bend plane holds the hip-ankle line and that direction
    const fwd = n3.set(s * 0.1, 0, 1).normalize();
    const fx = fwd.x, fy = fwd.y, fz = fwd.z;
    n3.addScaledVector(u3, -n3.dot(u3)).normalize();
    t3.copy(u3).multiplyScalar(Math.cos(ang)).addScaledVector(n3, Math.sin(ang));
    yAx.copy(t3).negate();
    xAx.set(yAx.y * fz - yAx.z * fy, yAx.z * fx - yAx.x * fz, yAx.x * fy - yAx.y * fx);
    if (xAx.lengthSq() < 1e-8) xAx.set(1, 0, 0);
    xAx.normalize();
    zAx.crossVectors(xAx, yAx);
    mC.makeBasis(xAx, yAx, zAx);
    qThigh.setFromRotationMatrix(mC);
    return flex;
  }

  const qThigh = new THREE.Quaternion(), qKnee = new THREE.Quaternion(), qFoot = new THREE.Quaternion(), qHipsL = new THREE.Quaternion();

  function pose(i: number, a: Agent, L: Look, bodyBase: THREE_NS.Matrix4, paused: boolean, glanceDown: number, crouch: number, life: number, ground: Path | null) {
    const cyc = a.phase / TAU, ph = cyc - Math.floor(cyc);
    const standing = paused || a.speed === 0;
    if (standing) {
      ftL.f = ftL.lift = ftL.pitch = 0;
      ftR.f = ftR.lift = ftR.pitch = 0;
    } else {
      sampleFoot(ph, L.stride, ftL);
      sampleFoot(ph + 0.5, L.stride, ftR);
    }
    // Each planted sole rests on the floor under its own heel and toe (the chord between them: exact on a plane, a
    // few mm under a ridge), not on a level plane through the walker's point, which put soles ±1.5 cm off a 7 % ramp.
    footFloor.fill(0);
    if (ground) {
      const e = bodyBase.elements;
      for (let sd = 0; sd < 2; sd++) {
        const ft = sd === 0 ? ftL : ftR, x = (sd === 0 ? 1 : -1) * 0.095;
        pivotOffset(ft.pitch, geo.solePts, gnd);
        const zH = ft.f + soleZ0, zT = ft.f + soleZ1, ox = x * e[0]!, oz = x * e[2]!;
        const rH = floorRise(ground, a.s, ox + zH * e[8]!, oz + zH * e[10]!) / L.sh;
        const g = (floorRise(ground, a.s, ox + zT * e[8]!, oz + zT * e[10]!) / L.sh - rH) / (soleZ1 - soleZ0);
        footFloor[sd * 2] = rH + g * (gnd.z0 - soleZ0);
        footFloor[sd * 2 + 1] = Math.atan(g);
      }
    }
    const F = (L.stride * BETA) / 2;
    const fl = ftL.f / F; // fore-aft fraction of the left foot, ~ -1 (back) .. 1 (front)
    const stanceSide = standing ? 0 : Math.cos(TAU * (ph - BETA / 2)); // +1 over the left (+X) foot, -1 over the right
    const bob = Math.cos(2 * TAU * (ph - BETA / 2)); // pelvis rises over each stance foot
    // Gestures (feet untouched: their IK targets are in the body frame). w: eased pace; idle: standing life,
    // faded out by a cat reply (life). The shoulders and arms ride a smooth pendulum lagging the legs per person,
    // instead of the stance foot's linear track, and shrink with pace.
    const seed = seeds[i]!, w = pace[i]!, idle = (1 - w) * life;
    const shift = idle * Math.sin(clock * TAU / (5 + 4 * frac(seed * 2.9)) + seed * TAU); // weight onto the left (+) / right (-) leg
    const breath = life * (0.4 + 0.6 * (1 - w)) * Math.sin(clock * TAU / (3.4 + 1.2 * frac(seed * 4.3)) + seed * 9.1);
    const drive = standing ? 0 : w * Math.cos(TAU * (ph - 0.03 - 0.05 * frac(seed * 7.13)));
    const twist = 0.11 * (0.8 + 0.4 * frac(seed * 11.3)) * drive;

    // pelvis: bob, sway towards the stance foot, roll, counter-rotating yaw; standing, a slow weight shift
    // A foot planted below the walker's point (behind it uphill, ahead downhill) lowers the pelvis with it, so the leg still reaches.
    const hipsY = (standing ? ANKLE_H - THIGH_DY + (L_THIGH + L_SHIN) * 0.992 : 0.918 + 0.026 * bob - L.stoop * 0.12) + Math.min(0, footFloor[0]!, footFloor[2]!);
    loc(mHipsL, 0.012 * stanceSide + 0.014 * shift, hipsY - RUB_DROP * crouch - 0.006 * idle, -RUB_HIP_BACK * crouch,
      0.02, -0.075 * fl, 0.035 * stanceSide + 0.03 * shift);
    mHips.multiplyMatrices(bodyBase, mHipsL);
    mHipsInv.copy(mHipsL).invert();
    qHipsL.setFromRotationMatrix(mHipsL);

    // chest: lean and breath, counter-twist following the arms, counter-roll, strap shoulder a little hitched
    const hitch = L.carry === "shoulderBag" ? 0.018 * L.bagSide : 0;
    loc(mT, 0, CHEST_DY, 0, 0.03 + L.stoop + 0.30 * crouch + 0.012 * breath, twist - 0.05 * shift, -0.5 * 0.035 * stanceSide - 0.02 * shift + hitch);
    mChest.multiplyMatrices(mHips, mT);
    // head: stabilised against the trunk, a slow look-around, optional phone-down tilt; standing, it checks
    // to one side now and then instead of sweeping
    // Rest on a direction between short glances. The neck absorbs the shoulder
    // roll and part of the vertical stride instead of carrying the skull rigidly.
    const glance = life * headCheck(clock * (1 + L.glanceRate * .4), seed);
    const gaze = .055 * Math.sin(clock * L.glanceRate * 3 + L.glance);
    loc(mT, 0, HEAD_PIVOT_DY - .009 * w * bob, .01,
      -(0.03 + L.stoop) * .7 + L.headPitch + glanceDown + .046 * Math.abs(glance) + .014 * breath,
      -.62 * twist + .058 * fl + gaze + (.34 + .24 * idle) * glance + .03 * shift,
      -.013 * stanceSide - .035 * glance + .012 * shift - hitch * .65);
    mT.scale(vsc.setScalar(HEAD_SCALE));
    mHead.multiplyMatrices(mChest, mT);

    put(P.torso, i, 0, mChest);
    put(P.shirt, i, 0, mChest);
    put(P.head, i, 0, mHead);
    for (const h of hairParts) put(h, i, 0, mHead);
    if (L.carry === "backpack") put(P.backpack, i, 0, mChest);
    else if (L.carry === "shoulderBag") {
      if (L.bagSide > 0) put(P.shoulderBag, i, 0, mChest);
      else put(P.shoulderBag, i, 0, mA.multiplyMatrices(mChest, mB.makeRotationY(Math.PI)));
    }
    // arms: counter-swing to the same-side leg, elbow flexes more as the hand comes forward; each person's own
    // amplitude, left/right balance and elbow carry, a little less under a backpack
    const elbow = 0.85 + 0.35 * frac(seed * 17.9);
    for (let sd = 0; sd < 2; sd++) {
      const s = sd === 0 ? 1 : -1; // +X is the person's left
      const fs = s * drive;
      const bagArm = L.carry === "shoulderBag" && L.bagSide === s;
      const amp = .35 * (L.carry === "backpack" ? 0.84 : 1) *
        (0.78 + 0.4 * frac(seed * 13.7)) * (1 + s * (frac(seed * 29.3) - 0.5) * 0.24);
      const drift = 0.035 * idle * Math.sin(clock * (0.5 + 0.3 * frac(seed * 3.7)) + seed * TAU + s * 1.3);
      const reach = s === -1 ? crouch : 0;
      // A delayed elbow and an even later wrist soften the ends of the swing.
      // On the carrying side the forearm rests on the bag, releasing it for a cat reply.
      const brace = bagArm ? 1 - reach : 0;
      const delay = standing ? 0 : s * w * Math.cos(a.phase - .66 - .24 * seed);
      const abduct = lerp(.086 + .034 * Math.abs(fs), .29, brace);
      const pitch = lerp(.105 + fs * amp - drift, .335 + .027 * fs, brace);
      const flexion = lerp((.34 - .138 * delay) * elbow, 1.78 + .027 * fs, brace);
      eul.set(pitch - .58 * reach, 0, s * abduct, "XZY");
      mT.makeRotationFromEuler(eul).setPosition(s * SHOULDER_X, SHOULDER_DY + .004 * breath - .005 * fs, -.012 * fs);
      mA.multiplyMatrices(mChest, mT); // upper arm
      put(P.upperArm, i, sd, mA);
      loc(mT, 0, -L_UPPER_ARM, 0, -flexion * (1 - reach), 0, -s * lerp(.055, .27, brace));
      mB.multiplyMatrices(mA, mT); // forearm
      put(P.foreArm, i, sd, mB);
      loc(mT, 0, -L_FOREARM, 0, lerp(.11 + .075 * delay, 1.17, brace), s * .23, -s * .09);
      put(P.hand, i, sd, mC.multiplyMatrices(mB, mT));
    }

    // legs: foot trajectory -> two-bone IK -> thigh / shin / foot matrices
    let leftSlope = 0;
    for (let sd = 0; sd < 2; sd++) {
      const s = sd === 0 ? 1 : -1;
      const ft = sd === 0 ? ftL : ftR;
      pivotOffset(ft.pitch, geo.solePts, gnd);
      // The ankle sits off its contact vertex as on a level floor, turned with the floor's slope (zero off slopes).
      const th = footFloor[sd * 2 + 1]!, c = Math.cos(th), sn = Math.sin(th), vz = gnd.dz - gnd.z0, vy = ANKLE_H + gnd.dy;
      vp.set(s * 0.095, footFloor[sd * 2]! + vy * c + vz * sn + ft.lift, ft.f + gnd.z0 + vz * c - vy * sn).applyMatrix4(mHipsInv);
      const flex = legIK(s, vp.x, vp.y, vp.z, qThigh);
      qKnee.setFromAxisAngle(axisX, flex);
      // foot orientation in the body frame: toe-out yaw * pitch; expressed relative to the shin
      eul.set(-ft.pitch - th, s * 0.1, 0, "YXZ");
      qb.setFromEuler(eul);
      qa.copy(qHipsL).multiply(qThigh).multiply(qKnee).invert();
      qFoot.multiplyQuaternions(qa, qb);
      mT.compose(vp.set(s * THIGH_X, THIGH_DY, 0), qThigh, vs);
      mA.multiplyMatrices(mHips, mT); // thigh
      put(P.thigh, i, sd, mA);
      if (L.tail > 0) {
        // Both panels drape over the same pair of thighs. Follow the mean lean
        // and open the hem as the knees separate, without pulling the seams apart.
        const slope = mT.elements[6] / Math.max(.58, mT.elements[5]);
        if (sd === 0) leftSlope = slope;
        else {
          const k = L.tail === 2 ? 1 : .77;
          const depth = .92 + .44 * k * Math.min(1.15, Math.abs(leftSlope - slope));
          const y = THIGH_DY + (TAIL_TOP - HIPS_Y - THIGH_DY) * (1 - k);
          for (let panel = 0; panel < 2; panel++) {
            const side = panel ? -1 : 1;
            mT.makeScale(side, k, side * depth).setPosition(0, y, 0);
            mT.elements[6] = k * clamp(.43 * (leftSlope + slope), -.42, .42);
            put(P.skirt, i, panel, mC.multiplyMatrices(mHips, mT));
          }
        }
      }
      mT.compose(vp.set(0, -L_THIGH, 0), qKnee, vs);
      mB.multiplyMatrices(mA, mT); // shin
      put(P.shin, i, sd, mB);
      qc.copy(qFoot);
      mT.compose(vp.set(0, -L_SHIN, 0), qc, vs);
      put(P.shoe, i, sd, mC.multiplyMatrices(mB, mT));
    }
  }

  let nearby = 0;
  // Gate line membership this frame (reused; no per-frame objects). lineOf: gate index or -1.
  const lineOf = new Int32Array(agents.length).fill(-1);
  const lineLead = new Uint8Array(agents.length);
  const lineLimit = new Float64Array(agents.length);
  let queued = 0;

  function collectGateLines() {
    for (const gl of gateLines) {
      // Keep the same line until the approach empties. Otherwise everyone
      // standing still would slide back as soon as the returner left.
      if (!gl.occupied) gl.twoWay = false;
      gl.occupied = false;
      gl.agents.length = gl.rems.length = 0;
    }
    lineOf.fill(-1);
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i]!;
      if (walkerPositions[i]!.x === Infinity) continue;
      const gate = pathGate[a.path]!;
      if (gate >= 0) {
        const line = gateLines[gate]!;
        line.occupied = true;
        if ((a.forward ? paths[a.path]!.from : paths[a.path]!.to) === line.id) line.twoWay = true;
      }
      if (a.through || a.dest === null) continue;
      const gi = gateIndex.get(a.dest);
      if (gi === undefined) continue;
      const gl = gateLines[gi]!;
      const p = paths[a.path]!;
      if (a.path !== gl.path) continue;
      if (!(a.forward ? p.to === gl.id : p.from === gl.id)) continue;
      const rem = a.forward ? p.length - a.s : a.s;
      gl.agents.push(0);
      gl.rems.push(0);
      let k = gl.agents.length - 1;
      while (k > 0 && gl.rems[k - 1]! > rem) { gl.rems[k] = gl.rems[k - 1]!; gl.agents[k] = gl.agents[k - 1]!; k--; }
      gl.agents[k] = i;
      gl.rems[k] = rem;
    }
    for (let g = 0; g < gateLines.length; g++) {
      const gl = gateLines[g]!;
      for (let k = 0; k < gl.agents.length; k++) {
        const i = gl.agents[k]!;
        lineOf[i] = g;
        lineLead[i] = k === 0 ? 1 : 0;
        lineLimit[i] = k === 0 ? QUEUE_STOP_M : queueLimit(gl.rems[k - 1]!, QUEUE_GAP_M);
      }
    }
  }

  function placeWalker(i: number, a: Agent) {
    const offset = a.offset;
    // Try the station's arrival once, before the camera starts tracking. A missing path or occupied spot
    // leaves this commuter on their ordinary trip. No spawning a second population or replaying a loop.
    const start = arrivals?.[i];
    if (start && a !== openingWalker && !singleFile && start.fraction >= 0 && start.fraction <= 1) {
      const k = paths.findIndex(p => p.id === start.id);
      const path = paths[k];
      if (path) {
        const s = path.length * start.fraction;
        a.offset = (start.offset + 0.3) / 0.4; // inverse of sampleWalker's lane preference
        sampleWalker(path, a, s, null, 0, 0, k, start.forward);
        if (gateSlotBlocker(i, k, s) < 0 && blocker(i, 1.05) < 0 && clearanceSq(pos, reaction, stagedByPath.get(path)) >= REPLY_CLEARANCE_M ** 2) {
          a.path = k;
          a.forward = start.forward;
          a.s = s;
          setDest(a);
          walkerPositions[i]!.copy(pos);
          return;
        }
        a.offset = offset;
      }
    }
    const place = (path: number, s: number, gap: number) => {
      if (gateSlotBlocker(i, path, s) >= 0) return false;
      const p = paths[path]!;
      const gate = pathGate[path]!;
      // Fallbacks can spill in from a different edge. Seat them towards
      // the gate, never between the stop mark and the gate itself.
      const forward = gate < 0 ? a.forward : p.to === gateLines[gate]!.id;
      if (gate >= 0 && (forward ? p.length - s : s) < QUEUE_STOP_M) return false;
      for (const lateral of [0, -0.2, 0.2, -0.6, 0.6, -1.3, 1.3, -2.5, 2.5, -4, 4]) {
        a.offset = offset + lateral;
        sampleWalker(p, a, s, null, 0, 0, path, forward);
        if (blocker(i, gap) >= 0) continue;
        if (a.path !== path) {
          a.path = path;
          a.forward = forward;
          setDest(a);
        }
        a.s = s;
        walkerPositions[i]!.copy(pos);
        return true;
      }
      return false;
    };
    // The network-wide spacing for open corridors is several metres.
    // Applying it on a short, single-file approach pushes people with
    // valid queue slots back into the crossing at the mouth of the spur.
    const spread = pathGate[a.path]! >= 0 ? QUEUE_GAP_M
      : Math.max(WALKER_GAP_M, Math.min(16, seedTotal / ambientCount / 4));
    if (place(a.path, a.s, spread)) return;
    const p = paths[a.path]!;
    for (let d = spread / 2; d < p.length; d += spread / 2) {
      if (a.s + d <= p.length && place(a.path, a.s + d, spread)) return;
      if (a.s - d >= 0 && place(a.path, a.s - d, spread)) return;
    }
    for (let j = 0; j < paths.length; j++) {
      const path = (a.path + j) % paths.length;
      for (let s = 0; s < paths[path]!.length; s += 0.25) {
        if (place(path, s, WALKER_GAP_M)) return;
      }
    }
    // The graph can start full. Admit this walker at its entrance once space opens up.
    a.offset = offset;
  }

  function admitWalker(i: number, a: Agent) {
    const p = paths[a.path]!;
    const s = a.forward ? 0 : p.length;
    sampleWalker(p, a, s, null, 0, 0);
    if (gateSlotBlocker(i, a.path, s) >= 0 || blocker(i, ARRIVAL_GAP_M) >= 0 || cam.x < 1e8 && inView(pos)) return;
    a.s = s;
    a.hiddenUntil = renders;
    walkerPositions[i]!.copy(pos);
  }

  // People already out on the street (2026-12-16 JST). Paths left out of the seeded start (`openingWalk.seeds`) fill only by
  // out-of-view relocation, and along a long straight everything ahead of a walking camera is in view, so arrivals land behind
  // it and a guide walking at 3.4 m/s never meets anyone coming the other way. The unseeded runs that leave the station (those
  // joining a seeded path) therefore get evenly spaced slots, alternately outbound and inbound: one per APPROACH_SPACING_M,
  // at most a quarter of the ambient walkers. Slots are placed from rendered frames only (never the seeded start or a
  // headless opening hold), each one the first frame it is out of view and beyond FAR_M, by an existing walker that is itself
  // out of view and beyond FAR_M (never the opening walker or a held one). A slot the camera has come within FAR_M of is
  // dropped unfilled, so no one is placed where the approach already is. No random draw is taken.
  // A placed walker keeps its slot's run until it first comes within FAR_M of the camera, walks onto a seeded path, is
  // relocated for being stuck, or APPROACH_HOLD_S passes; only then can far relocation take it.
  const APPROACH_SPACING_M = 20, APPROACH_HOLD_S = 180;
  const joinsSeeded = (node: string) => byNode.get(node)!.some((k) => seeded.has(k));
  const approachPaths = paths.flatMap((p, k) => !seeded.has(k) && pathGate[k]! < 0 && (joinsSeeded(p.from) || joinsSeeded(p.to)) ? [k] : []);
  const approachLength = approachPaths.reduce((sum, k) => sum + paths[k]!.length, 0);
  const approachSlots: { path: number; s: number; forward: boolean }[] = [];
  const slotCount = Math.min(Math.floor(ambientCount / 4), Math.floor(approachLength / APPROACH_SPACING_M));
  for (let j = 0; j < slotCount; j++) {
    let r = (j + 0.5) * approachLength / slotCount, n = 0;
    while (n < approachPaths.length - 1 && r > paths[approachPaths[n]!]!.length) r -= paths[approachPaths[n++]!]!.length;
    const k = approachPaths[n]!;
    // Outbound walks away from the station's side of the run.
    approachSlots.push({ path: k, s: Math.min(paths[k]!.length, r), forward: (j % 2 === 0) === joinsSeeded(paths[k]!.from) });
  }
  /** Clock time each walker's approach slot hold ends, 0 when it holds none. */
  const heldUntil = new Float64Array(count);
  const beyondFar = (p: THREE_NS.Vector3) => {
    const dx = p.x - cam.x, dy = p.y + 1.1 - cam.y, dz = p.z - cam.z;
    return dx * dx + dy * dy + dz * dz > FAR_M * FAR_M;
  };

  function fillApproach() {
    let donor = 0;
    for (let j = 0; j < approachSlots.length; j++) {
      const slot = approachSlots[j]!, p = paths[slot.path]!;
      sample(p, slot.s);
      if (!beyondFar(pos)) {
        approachSlots.splice(j--, 1); // the camera has reached it: too late to place anyone there
        continue;
      }
      if (donor >= ambientCount || inView(pos)) continue;
      for (; donor < ambientCount; donor++) {
        const a = agents[donor]!, feet = walkerPositions[donor]!;
        if (a === openingWalker || heldUntil[donor]! > 0 || openingHeld[donor] || reaction?.index === donor ||
            feet.x === Infinity || pathGate[a.path]! >= 0 || !beyondFar(feet) || inView(feet)) continue;
        sampleWalker(p, a, slot.s, null, 0, 0, slot.path, slot.forward);
        if (blocker(donor, ARRIVAL_GAP_M) >= 0 || inView(pos) || !beyondFar(pos)) break; // the slot waits; the donor stays
        a.path = slot.path;
        a.forward = slot.forward;
        a.s = slot.s;
        a.hiddenUntil = renders;
        a.waiting = 0;
        a.stalledAt = null;
        a.retreat = -1;
        a.turnHeading = undefined;
        setDest(a);
        feet.copy(pos);
        heldUntil[donor] = clock + APPROACH_HOLD_S;
        approachSlots.splice(j--, 1);
        donor++;
        break;
      }
    }
  }

  function update(dt: number, elapsed: number, nearCamera = cam) {
    let near = 0, moves = 0;
    let signMinX = Infinity, signMaxX = -Infinity, signMinY = Infinity, signMaxY = -Infinity;
    const sign = cameraSignFocus;
    const softenFocus = !openingZone && !sign;
    // Between renders the walker camera keeps moving. Sign and opening tests
    // still use the eye that belongs to their cached projection.
    const focusEye = softenFocus ? nearCamera : cam;
    const focusDepthSq = softenFocus && avatarPosition ? avatarPosition.distanceToSquared(focusEye) : Infinity;
    if (sign) for (let x = -1; x <= 1; x += 2) for (let y = -1; y <= 1; y += 2) {
      projected.set(sign.x + x * sign.halfWidthX, sign.y + y * sign.halfHeight, sign.z + x * sign.halfWidthZ).applyMatrix4(viewProj);
      signMinX = Math.min(signMinX, projected.x); signMaxX = Math.max(signMaxX, projected.x);
      signMinY = Math.min(signMinY, projected.y); signMaxY = Math.max(signMaxY, projected.y);
    }
    const hideRadius = Math.max(NEAR_CAM_M, nearFade.value.x);
    clock += dt;
    crowdClock.value = clock;
    if (reaction && clock >= reaction.until) reaction = null;
    for (let i = 0; i < dressing.length; i++) {
      const feet = walkerPositions[ambientCount + i]!;
      if (!dressing[i]!.sample(elapsed, feet, dressingDirections[i]!)) feet.x = Infinity;
    }
    for (let i = 0; i < ambientCount; i++) {
      if (walkerPositions[i]!.x !== Infinity) continue;
      if (!initialized) placeWalker(i, agents[i]!);
      else if (dt > 0) admitWalker(i, agents[i]!);
    }
    initialized = true;
    if (approachSlots.length && renders > 0 && cam.x < 1e8) fillApproach();
    if (singleFile) {
      const direction = agents[0]!.forward ? -1 : 1;
      walkOrder.sort((i, j) => direction * (agents[i]!.s - agents[j]!.s));
    }
    if (gateLines.length) collectGateLines();
    queued = 0;
    slewFrom = null;
    for (const i of walkOrder) {
      const a = agents[i]!;
      const person = dressing[i - ambientCount];
      const target = catTargets?.[i];
      if (target) target.x = Infinity;
      const answer = reaction?.index === i ? reaction : null;
      const paused = answer !== null;
      const obstacle = !answer && !person ? reaction : null;
      const lastOffset = replyOffsets?.[i] ?? 0;
      const previous = walkerPositions[i]!;
      if (previous.x === Infinity) {
        hide(i);
        continue;
      }
      let relocated = false;
      if (heldUntil[i]! > 0 && (clock > heldUntil[i]! || seeded.has(a.path))) heldUntil[i] = 0;
      if (!answer && !person && moves < MAX_MOVES_PER_FRAME && cam.x < 1e8) {
        sample(paths[a.path]!, a.s);
        const far = beyondFar(pos);
        if (!far) heldUntil[i] = 0; // the camera has reached this approach walker: the usual rules from here on
        if ((far && !heldUntil[i] || a.waiting > 2 && lineOf[i]! < 0) && !inView(pos) && relocate(i, a)) {
          heldUntil[i] = 0;
          moves++;
          relocated = true;
          previous.copy(pos);
          lineOf[i] = -1; // its line membership was collected for the path it just left
        }
      }
      let p = paths[a.path]!;
      const L = looks[i]!;
      slewFrom = relocated || a.hiddenUntil >= 0 ? null : previous;
      // Walk by the distance actually walked: a queued person stands still, and a stand-holding
      // person's feet keep their phase instead of skating.
      const step = person || paused ? 0 : a.speed * dt;
      const gi = lineOf[i]!;
      const beforePath = a.path, beforeForward = a.forward, beforeS = a.s, beforeOffset = a.offset;
      const beforeDest = a.dest, beforeHold = a.hold, beforeThrough = a.through, beforeHidden = a.hiddenUntil, beforeBend = a.bend;
      let move = step;
      if (gi >= 0) {
        const rem = a.forward ? p.length - a.s : a.s;
        // Ease down at 1.8 m/s² to a short final step (0.6 m/s) instead of hitting the line at full stride.
        const room = Math.max(0, rem - lineLimit[i]!);
        move = Math.min(step, room, dt * Math.sqrt(0.36 + 3.6 * room));
      }
      const staged = stagedByPath.get(p);
      if ((obstacle || staged) && move > 0) {
        const next = a.s + (a.forward ? move : -move);
        sampleWalker(p, a, next, obstacle, lastOffset, dt);
        const nextDistance = clearanceSq(pos, obstacle, staged);
        if (nextDistance < REPLY_CLEARANCE_M ** 2) {
          sampleWalker(p, a, a.s, obstacle, lastOffset, dt);
          if (nextDistance <= clearanceSq(pos, obstacle, staged)) move = 0;
        }
      }
      a.s += (a.forward ? 1 : -1) * move;
      const crossedEnd = !person && (a.s > p.length || a.s < 0);
      if (crossedEnd && singleFile) {
        previous.x = Infinity;
        admitWalker(i, a);
        if (previous.x === Infinity) {
          hide(i);
          continue;
        }
      } else if (crossedEnd) {
        const node = a.s > p.length ? p.to : p.from;
        const other = p.from === node ? p.to : p.from;
        const options = (byNode.get(node) ?? []).filter((j) => j !== a.path);
        // The walking stream is drawn exactly as before (only when there is a choice to make).
        const draw = options.length ? Math.floor(rand() * options.length) : -1;
        let next = draw >= 0 ? options[draw]! : a.path;
        const wanted = a.dest === null ? undefined : table.row(a.dest)?.next.get(node);
        if (wanted !== undefined) next = wanted;
        const atGate = pathGate[next]!;
        if (wanted !== undefined && next !== a.path && atGate >= 0 && gateLines[atGate]!.agents.length >= QUEUE_MAX) {
          // The line at this gate is full: choose another destination, never this gate.
          const gateId = gateLines[atGate]!.id;
          a.dest = pickDestination(table, node, other, gates, preset.toGate, tr, [gateId]);
          a.hold = 0;
          a.through = false;
          const again = a.dest === null ? undefined : table.row(a.dest)?.next.get(node);
          next = again ?? (draw >= 0 ? options[draw]! : a.path);
        }
        if (next === a.path && (patrol || !deadEnds.length)) {
          a.forward = !a.forward;
          a.s = Math.min(p.length, Math.max(0, a.s));
          setDest(a);
        } else if (next === a.path) {
          // Dead end = an exit stair top: this person leaves; someone else enters at another exit,
          // one out of view. With every exit in view, they turn back instead.
          let enter: (typeof deadEnds)[number] | null = null;
          const start = Math.floor(rand() * entrances.length);
          for (let attempt = 0; attempt < entrances.length && !enter; attempt++) {
            const e = entrances[(start + attempt) % entrances.length]!;
            const q = paths[e.path]!;
            sampleWalker(q, a, e.forward ? 0 : q.length, null, 0, 0, e.path, e.forward);
            if ((cam.x > 1e8 || !inView(pos)) && blocker(i, ARRIVAL_GAP_M) < 0 &&
                clearanceSq(pos, obstacle, stagedByPath.get(q)) >= REPLY_CLEARANCE_M ** 2) enter = e;
          }
          if (enter) {
            a.path = enter.path;
            p = paths[enter.path]!;
            a.forward = enter.forward;
            a.s = a.forward ? 0 : p.length;
            a.hiddenUntil = renders;
            setDest(a);
          } else {
            a.forward = !a.forward;
            a.s = Math.min(p.length, Math.max(0, a.s));
            setDest(a);
          }
        } else {
          a.bend = { path: next, forward: paths[next]!.from === node, cap: turnCap(a.path, next, node) };
          a.path = next;
          p = paths[next]!;
          a.forward = p.from === node;
          a.s = a.forward ? 0 : p.length;
        }
      }
      if (person) {
        pos.copy(previous);
        dir.copy(dressingDirections[i - ambientCount]!);
        a.phase = person.steps ? Math.PI * person.steps(elapsed, L.stride * L.sw / 2) : elapsed * person.speed * TAU / (L.stride * L.sw);
      } else if (answer) {
        sample(p, a.s);
        if (!a.forward) dir.negate();
        pos.copy(answer.feet);
      } else {
        let shift = sampleWalker(p, a, a.s, obstacle, relocated ? 0 : lastOffset, dt);
        // Ease changes in world space: both the reply bypass and path joins can move the lane sideways.
        if (catReactions && low && a.hiddenUntil < 0) {
          const distance = previous.distanceTo(pos);
          const maxStep = 5.4 * dt;
          if (distance > maxStep) pos.lerp(previous, 1 - maxStep / distance);
        }
        let otherIndex = movementBlocker(i, a.path, previous, beforePath !== a.path);
        let stall = gi < 0 && !relocated ? a.stalledAt : null;
        // Off-screen traffic already has relocation available. In view, walk out of the blockage.
        const visibleBlockage = otherIndex >= 0 && gi < 0 && step > 0 && cam.x < 1e8 && inView(previous);
        if (visibleBlockage) {
          stall ??= { path: beforePath, s: beforeS, time: clock };
        } else if (otherIndex >= 0) {
          stall = null;
        }
        const stallTime = stall ? clock - stall.time : 0;
        const squeeze = stallTime >= STALL_RECOVERY_S / 4;
        let sidestepping = false;
        if (otherIndex >= 0 && squeeze && move > 0 && p.lane && pathGate[a.path]! < 0 && pathGate[beforePath]! < 0) {
          // Keep following distance while using the space beside opposing or crossing traffic.
          const gap = Math.max(PASSING_GAP_M, WALKER_GAP_M * clamp(STALL_RECOVERY_S / 2 - stallTime, 0, 1));
          const blocked = blocker(i, WALKER_GAP_M, previous, gap * gap);
          if (blocked < 0 && clearanceSq(pos, obstacle, stagedByPath.get(p)) >= REPLY_CLEARANCE_M ** 2) otherIndex = -1;
        }
        if (otherIndex >= 0 && move > 0 && a.path === beforePath && a.forward === beforeForward && p.lane) {
          // Try a small step across the lane before stopping or yielding the passage.
          let offset = a.offset;
          const stagedHere = stagedByPath.get(p);
          if (p.measured && pathGate[a.path]! < 0 && !obstacle && !stagedHere && slewFrom) {
            // At a pinch or after a turn, the target lane can be far from
            // the last drawn feet. Start evasive steps at the actual feet,
            // or both choices can slew in the same (blocked) direction.
            sample(p, beforeS);
            side.crossVectors(dir, up);
            const across = (previous.x - pos.x) * side.x + (previous.z - pos.z) * side.z;
            offset = ((a.forward ? across : -across) + 0.3) / 0.4;
          }
          for (const direction of [-1, 1]) {
            a.offset = offset + direction * dt * 7.5;
            const sidestep = sampleWalker(p, a, a.s, obstacle, lastOffset, dt);
            if (movementBlocker(i, a.path, previous) >= 0 ||
                clearanceSq(pos, obstacle, stagedHere) < REPLY_CLEARANCE_M ** 2) continue;
            shift = sidestep;
            otherIndex = -1;
            break;
          }
          if (otherIndex >= 0) {
            // If a diagonal step is blocked, gain clearance sideways before taking it.
            // With every exit in view, a commuter can return along a gate
            // spur against its line. When the returner is already at the
            // lane edge, the inbound walker must be able to step aside at
            // the same queue position. The gate gap still applies.
            const oncoming = gi >= 0 && otherIndex < ambientCount && agents[otherIndex]!.path === a.path &&
              agents[otherIndex]!.forward !== a.forward;
            // A measured passage behind the camera can still be close
            // enough to stay populated. Its opposing streams need the same
            // side step when neither can advance or back out.
            if (visibleBlockage || oncoming || (p.measured && pathGate[a.path]! < 0 && cam.x < 1e8)) {
              const away = side.dot(previous) > side.dot(walkerPositions[otherIndex]!) ? 1 : -1;
              for (const direction of [away, -away]) {
                a.offset = offset + direction * dt * 7.5;
                const lateral = sampleWalker(p, a, beforeS, obstacle, lastOffset, dt);
                const distance = previous.distanceTo(pos);
                if (distance <= 1e-6 || movementBlocker(i, a.path, previous) >= 0 ||
                    clearanceSq(pos, obstacle, stagedHere) < REPLY_CLEARANCE_M ** 2) continue;
                // Two walkers on a bend, or abreast at a stair pinch
                // (Exit 43), can repeat and undo the same lateral step.
                // After the squeeze threshold a step in place must gain
                // clearance. Otherwise use the normal yield/recovery.
                const blockedBy = walkerPositions[otherIndex]!;
                const other = agents[otherIndex]!;
                const abreast = other.path === a.path && other.forward === a.forward;
                if (squeeze && (p.measured || abreast) && pathGate[a.path]! < 0 &&
                    pos.distanceToSquared(blockedBy) <= previous.distanceToSquared(blockedBy)) continue;
                a.s = beforeS;
                shift = lateral;
                move = distance;
                otherIndex = -1;
                sidestepping = true;
                break;
              }
            }
            if (otherIndex >= 0) a.offset = beforeOffset;
          }
        }
        if (otherIndex >= 0) {
          a.path = beforePath;
          a.forward = beforeForward;
          a.s = beforeS;
          a.offset = beforeOffset;
          a.dest = beforeDest;
          a.hold = beforeHold;
          a.through = beforeThrough;
          a.hiddenUntil = beforeHidden;
          a.bend = beforeBend;
          p = paths[a.path]!;
          sampleWalker(p, a, a.s, obstacle, lastOffset, dt);
          pos.copy(previous);
          move = 0;
          a.waiting += dt;
          const other = agents[otherIndex]!;
          const headOn = otherIndex < ambientCount && other.path === a.path && other.forward !== a.forward;
          // Follow same-direction traffic; if a narrow path is blocked, turn back and give way.
          const otherInQueue = lineOf[otherIndex]! >= 0;
          // At a measured gate the oncoming walker first needs a few
          // frames to step clear. An immediate reversal puts a returner
          // back into the queue, sometimes inside its stop mark.
          const resolvingGate = headOn && p.measured && pathGate[a.path]! >= 0 && !squeeze;
          const shouldTurn = headOn ? otherInQueue || i > otherIndex || other.waiting > 0
            : other.path !== a.path && a.waiting >= 0.3 + (i % 7) * 0.1;
          const stalled = a.waiting >= 0.75 && (squeeze || !gateIndex.has(a.dest ?? ""));
          if (headOn && squeeze && pathGate[a.path]! < 0) {
            // Give priority to the walker nearer the end it entered from. The
            // opposing leader and its followers turn together so the rear can move first.
            const entered = a.forward ? a.s : p.length - a.s;
            const otherEntered = other.forward ? other.s : p.length - other.s;
            let yielding = entered > otherEntered || (entered === otherEntered && i > otherIndex) ? a : other;
            // Never turn a group that is already retreating from an earlier encounter back into it.
            const retreats = (head: Agent) => agents.some((f, j) => j < ambientCount && f.retreat === a.path &&
              f.path === a.path && f.forward === head.forward && (head.forward ? f.s <= head.s : f.s >= head.s));
            const holding = yielding === a ? other : a;
            // Two queues can meet again while both are retreating. Turning in place
            // isn't progress: keep the stall age until they physically separate.
            const turningBack = retreats(yielding);
            const deadlock = turningBack && retreats(holding);
            if (turningBack && !deadlock) yielding = holding;
            const forward = yielding.forward;
            for (let j = 0; j < ambientCount; j++) {
              const follower = agents[j]!;
              if (follower.path !== a.path || follower.forward !== forward ||
                  (forward ? follower.s > yielding.s : follower.s < yielding.s)) continue;
              sample(p, follower.s);
              follower.turnHeading ??= Math.atan2(forward ? dir.x : -dir.x, forward ? dir.z : -dir.z);
              follower.forward = !forward;
              follower.offset = 1.5 - follower.offset;
              follower.waiting = 0;
              if (!deadlock) follower.stalledAt = null;
              follower.retreat = a.path;
              setDest(follower);
            }
            if (yielding === a && !deadlock) stall = null;
            sampleWalker(p, a, a.s, obstacle, lastOffset, dt);
            pos.copy(previous);
          } else if (gi < 0 && !resolvingGate && (shouldTurn || stalled) && step > 0) {
            const previousHeading = Math.atan2(dir.x, dir.z);
            a.forward = !a.forward;
            a.offset = 1.5 - a.offset; // keep the same side of the path when turning around
            const back = a.s + (a.forward ? step : -step);
            shift = sampleWalker(p, a, back, obstacle, lastOffset, dt);
            // A retreat on a bend can briefly bring walkers closer before they move apart.
            const blockedBack = squeeze && pathGate[a.path]! < 0
              ? blocker(i, WALKER_GAP_M, previous, PASSING_GAP_M ** 2)
              : movementBlocker(i, a.path, previous);
            if (back >= 0 && back <= p.length && blockedBack < 0 &&
                clearanceSq(pos, obstacle, stagedByPath.get(p)) >= REPLY_CLEARANCE_M ** 2) {
              a.s = back;
              move = step;
              if (replyOffsets) replyOffsets[i] = shift;
              a.waiting = 0;
              a.turnHeading ??= previousHeading;
              setDest(a);
            } else {
              // Stay facing the route if there is no room to retreat. The other walker can yield.
              a.forward = beforeForward;
              a.offset = beforeOffset;
              dir.negate();
              pos.copy(previous);
            }
          }
        } else {
          if (replyOffsets) replyOffsets[i] = shift;
          a.waiting = sidestepping ? a.waiting + dt : 0;
        }
        if (stall && (a.path !== stall.path || Math.abs(a.s - stall.s) >= (squeeze ? 2 * WALKER_GAP_M : 0.25))) stall = null;
        if (a.stalledAt !== stall) a.stalledAt = stall;
        a.phase += (move * TAU) / (L.stride * L.sw);
        a.bobPhase += (move * TAU) / 1.45;
        if (gi >= 0 && a.path === beforePath && a.forward === beforeForward && lineLead[i]) {
          const rem = a.forward ? p.length - a.s : a.s;
          if (rem <= QUEUE_STOP_M + 1e-6) {
            a.hold += dt;
            if (a.hold >= GATE_HOLD_S) { a.hold = 0; a.through = true; }
          } else a.hold = 0;
        }
        if (move <= 1e-9 && (a.waiting > 0 || gi >= 0 && !a.through)) {
          const d = plantedPhase(a.phase) - a.phase;
          a.phase += Math.sign(d) * Math.min(Math.abs(d), ((Math.PI / 2) / PLANT_EASE_S) * dt);
          if (gi >= 0) queued++;
        }
      }
      if (!person) previous.copy(pos);
      if (person?.steps) {
        // Straight from the person's own clock, so it is the same at any frame rate and after any time jump.
        const stepM = L.stride * L.sw / 2;
        pace[i] = person.speed > 0
          ? clamp((a.phase / Math.PI - person.steps(elapsed - GAIT_WINDOW_S, stepM)) * stepM / (GAIT_WINDOW_S * person.speed), 0, 1) : 0;
      } else if (dt > 0) {
        const walked = person ? (person.speed > 0 ? 1 : 0) : answer ? 0 : clamp(move / (a.speed * dt), 0, 1);
        pace[i] = pace[i]! + (walked - pace[i]!) * Math.min(1, dt / 0.4);
      }
      let heading = Math.atan2(dir.x, dir.z);
      if (a.turnHeading !== undefined) {
        const delta = heading - a.turnHeading;
        const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
        if (Math.abs(turn) <= TAU * dt) {
          a.turnHeading = undefined;
        } else {
          heading = a.turnHeading += Math.sign(turn) * TAU * dt;
        }
      }
      let glanceDown = 0;
      let crouch = 0;
      let life = 1;
      if (answer) {
        const remaining = answer.until - clock;
        const elapsedReply = catReactionSeconds - remaining;
        life = 1 - clamp(Math.min(elapsedReply / 0.25, remaining / 0.42), 0, 1);
        const weight = Math.min(1, elapsedReply / 0.32, remaining / 0.42);
        const turn = Math.atan2(answer.cat.x - pos.x, answer.cat.z - pos.z) - heading;
        const bodyTurn = answer.rub ? weight : Math.min(1, elapsedReply / 0.55, remaining / 0.42);
        heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * bodyTurn;
        const nod = Math.sin(Math.PI * clamp((elapsedReply - 0.34) / 0.55, 0, 1));
        glanceDown = (answer.rub ? 0.84 : 0.64 + 0.32 * nod) * weight;
        crouch = answer.rub ? weight : 0;
      }
      q.setFromAxisAngle(up, heading);
      base.compose(pos, q, bodyScale.set(L.sw, L.sh, L.sw)); // rendered pose: the feet stand on the true floor
      // Visibility and proximity decisions keep the earlier build's small vertical bob so who gets hidden
      // near the camera (and who counts as nearby) is unchanged; the pose above does not use it.
      const floorY = pos.y;
      pos.y += Math.abs(Math.cos(a.bobPhase)) * 0.025;
      const dx = pos.x - cam.x, dz = pos.z - cam.z, dy = pos.y + 1.1 - cam.y;
      // Simulation can step several times between renders. Near hiding follows the simulation pose.
      const nearDistanceSq = nearCamera.distanceToSquared(focusBody.set(pos.x, pos.y + 1.1, pos.z));
      if (dx * dx + dz * dz + dy * dy < 64) near++;
      // Someone who just moved stays hidden until a frame rendered after the move shows the spot out
      // of view: a turn of any speed between the move and the next frame never shows the jump.
      let shown = true;
      if (a.hiddenUntil >= 0) {
        if (renders > a.hiddenUntil && !inView(pos)) a.hiddenUntil = -1;
        else shown = false;
      }
      pos.y = floorY;
      // A reply can start with a walker already inside the clearance, especially in a narrow lane.
      // Keep it off screen until its walking path has cleared the pair.
      const insideReply = (obstacle || staged) && clearanceSq(pos, obstacle, staged) < REPLY_CLEARANCE_M ** 2;
      let blocksFocus = false;
      if (cameraFocus && !answer) {
        focusBody.set(pos.x, floorY + 0.9, pos.z).sub(focusEye);
        // A guide can aim beyond the cat, where a commuter cannot occlude it.
        if (focusBody.lengthSq() < focusDepthSq) {
          focusSegment.copy(cameraFocus).sub(focusEye);
          const lengthSq = focusSegment.lengthSq();
          const t = lengthSq > 0 ? focusBody.dot(focusSegment) / lengthSq : -1;
          blocksFocus = t >= 0 && t <= 1 && focusBody.addScaledVector(focusSegment, -t).lengthSq() <= 0.45 * 0.45;
        }
      }
      // A leg or shoe can cross the target even when the body's centre is behind it.
      focusBounds.min.set(pos.x - 0.65 * L.sw, floorY, pos.z - 0.65 * L.sw);
      focusBounds.max.set(pos.x + 0.65 * L.sw, floorY + 1.95 * L.sh, pos.z + 0.65 * L.sw);
      if (!answer && !blocksFocus && sign && focusBounds.distanceToPoint(cam) ** 2 < focusSegment.set(sign.x, sign.y, sign.z).distanceToSquared(cam)) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let x = -1; x <= 1; x += 2) for (let y = 0; y <= 1; y++) for (let z = -1; z <= 1; z += 2) {
          projected.set(pos.x + x * 0.65 * L.sw, floorY + y * 1.95 * L.sh, pos.z + z * 0.65 * L.sw).applyMatrix4(viewProj);
          minX = Math.min(minX, projected.x); maxX = Math.max(maxX, projected.x);
          minY = Math.min(minY, projected.y); maxY = Math.max(maxY, projected.y);
        }
        blocksFocus = minX <= signMaxX && maxX >= signMinX && minY <= signMaxY && maxY >= signMinY;
      }
      let excluded = false;
      if (openingZone) {
        focusBody.set(pos.x, floorY + 0.9 * L.sh, pos.z);
        const distanceSq = focusBody.distanceToSquared(cam);
        excluded = distanceSq < 25
          || (distanceSq < 64 && floorY < openingZone.floorY && inView(pos));
        if (!excluded && cameraFocus) {
          focusSegment.copy(cameraFocus).sub(cam);
          const length = focusSegment.length();
          if (length > 0) {
            focusSegment.multiplyScalar((length + 1) / length);
            focusBody.sub(cam);
            const t = clamp(focusBody.dot(focusSegment) / focusSegment.lengthSq(), 0, 1);
            excluded = focusBody.addScaledVector(focusSegment, -t).lengthSq() <= 0.6 * 0.6;
          }
        }
      }
      if (openingHeld[i]) {
        focusBody.set(pos.x, floorY + 0.9 * L.sh, pos.z);
        if (!avatarPosition || focusBody.distanceToSquared(avatarPosition) < 9) excluded = true;
        else openingHeld[i] = 0;
      }
      if (openingWalk && a === openingWalker && openingWalkHeld) {
        openingWalkHeld = openingWalk.inCorridor(pos);
        if (openingWalkHeld) excluded = true;
      }
      // The opening hold keeps its half-second return. A moving focus line fades over 0.2 s
      // in either direction so a single update across a commuter cannot erase their body.
      // Staged people remain opaque and leave the view outright if they get too close or cross the cat.
      if (person && !person.wear && (excluded || blocksFocus || nearDistanceSq < (nearFade.value.y + 1.2) ** 2)) {
        hide(i);
        continue;
      }
      const openingFade = excluded ? 0 : Math.min(1, openingFades[i]! + dt / 0.5);
      const focusFade = (!person || person.wear) && softenFocus ? clamp(focusFades[i]! + (blocksFocus ? -dt : dt) / 0.2, 0, 1) : 1;
      const fade = Math.min(openingFade, focusFade);
      // A value above one keeps the answering commuter solid through the near-camera dither.
      const renderFade = answer && !excluded ? 2 : Math.fround(fade);
      if (renderFade !== renderFades[i]) {
        renderFades[i] = renderFade;
        if (lowMesh) {
          const attr = lowMesh.geometry.getAttribute("openingFade") as THREE_NS.InstancedBufferAttribute;
          attr.setX(i, renderFade); attr.needsUpdate = true;
        } else for (const part of parts) {
          const who = part.slots ? part.slots[i]! : i;
          if (who < 0) continue;
          const attr = part.mesh.geometry.getAttribute("openingFade") as THREE_NS.InstancedBufferAttribute;
          attr.setX(who, renderFade); attr.needsUpdate = true;
        }
      }
      openingFades[i] = openingFade;
      focusFades[i] = focusFade;
      const hideFocus = blocksFocus && (!softenFocus || focusFade === 0);
      if (excluded || !shown || hideFocus || insideReply || (!answer && nearDistanceSq < (person?.wear ? WEAR_NEAR_M : hideRadius) ** 2)) {
        hide(i);
        continue;
      }
      target?.copy(pos);
      // Retain authored actors, cat responses and slope IK. The shared visual layer only
      // replaces the body once ready. All sight lines, footsteps and shadows stay here.
      if (cast && !person && !answer && !p.sloped) {
        // Only bobPhase accumulates distance without artificial queue-stop phase easing.
        cast.consider(i, p, nearDistanceSq, pos, heading, a.bobPhase * 1.45 / TAU, pace[i]!, renderFade, inView(pos));
      }
      if (lowMesh) {
        lowMesh.setMatrixAt(i, base);
        lowPhase!.setX(i, a.phase);
        lowReaction?.setXY(i, glanceDown, crouch);
        lowGesture!.setXYZ(i, pace[i]!, seeds[i]!, life);
      } else if (person?.wear) {
        // The shared parts stay collapsed.
        hide(i);
        person.wear(elapsed, fade * smoothstep(WEAR_NEAR_M, WEAR_WHOLE_M, Math.sqrt(nearDistanceSq)));
      } else pose(i, a, L, base, paused, glanceDown, crouch, life, !person && p.sloped ? p : null);
      if (shadows) {
        // Shinjuku's street is at zero. Ikebukuro uses absolute elevations, including its indoor B1. Staged people
        // above it opt in with their own deck height (`contactY`), and only while their feet are on that deck.
        const deck = person?.contactY;
        // Measured lanes: per level segment of the polyline (a ramp segment gets none).
        if (floorY < -.9 || (person ? deck !== undefined && Math.abs(floorY - deck) < 1e-3 : p.flatAbove || p.measured && levelAt(p, a.s))) {
          mT.compose(pos.setY(floorY + .012), q, vsc.set(L.sw * fade, 1, L.sw * fade));
          shadows.setMatrixAt(i, mT);
        } else shadows.setMatrixAt(i, hidden);
      }
    }
    let slot = count;
    cast?.finish(elapsed, (i, actor) => {
      hideParts(i);
      if (!shadows || low || actor.tier !== "full" || actor.fade.value <= 0) return;
      const y = actor.root.position.y;
      actor.root.updateMatrixWorld(true);
      for (const { ankle, toe } of actor.feet) {
        pos.setFromMatrixPosition(ankle.matrixWorld);
        dir.setFromMatrixPosition(toe.matrixWorld);
        pos.lerp(dir, .58);
        const contact = clamp((.14 - (pos.y - y)) / .09, 0, 1) * Math.min(1, actor.fade.value);
        if (contact <= 0) continue;
        shadows.setMatrixAt(slot++, mT.makeRotationY(actor.root.rotation.y)
          .scale(vsc.set(.32 * contact, 1, .61 * contact)).setPosition(pos.x, y + .017, pos.z));
      }
    }, hide);
    if (shadows) shadows.count = slot;
    slewFrom = null;
    if (lowMesh) {
      lowMesh.instanceMatrix.needsUpdate = true;
      lowPhase!.needsUpdate = true;
      lowGesture!.needsUpdate = true;
      if (lowReaction) lowReaction.needsUpdate = true;
    } else for (const part of parts) part.mesh.instanceMatrix.needsUpdate = true;
    if (shadows) shadows.instanceMatrix.needsUpdate = true;
    nearby = near;
  }
  update(0, 0);

  if (setCommuterUpperBodySource) {
    const vertices = (geometry: THREE_NS.BufferGeometry) => {
      const position = geometry.getAttribute("position");
      return Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i));
    };
    const coat = vertices(geo.torso);
    const openCoat = [...coat, ...vertices(geo.shirt)];
    const head = vertices(geo.head);
    const heads = [geo.hair0, geo.hair1, geo.hair2].map(hair => [...head, ...vertices(hair)]);
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Matrix4();
    const yaw = new THREE.Matrix4();
    const posed = Array.from({ length: Math.max(openCoat.length, ...heads.map(h => h.length)) }, () => new THREE.Vector3());
    const lowVertices: THREE_NS.Vector3[] = [];
    const neck = CHEST_Y + HEAD_PIVOT_DY;
    setCommuterUpperBodySource(visit => {
      if (!group.visible) return;
      cast?.visitUpperBody(visit);
      const torsoMesh = lowMesh ?? P.torso.mesh;
      for (let i = 0; i < torsoMesh.count; i++) {
        torsoMesh.getMatrixAt(i, matrix);
        if (matrix.elements[5] === 0 || renderFades[i] === 0) continue;
        matrix.premultiply(torsoMesh.matrixWorld);
        const look = looks[i]!;
        const torso = look.open ? openCoat : coat;
        const hairAndHead = lowMesh && look.hair !== 0 ? head : heads[look.hair]!;
        if (lowMesh) {
          const crouch = lowReaction?.getY(i) ?? 0;
          const glance = lowReaction?.getX(i) ?? 0;
          rotation.makeRotationX(glance);
          lowTurns(lowPhase!.getX(i), lowGesture!.getX(i), lowGesture!.getY(i), lowGesture!.getZ(i), Math.fround(crowdClock.value), turns);
          // Match the merged phone mesh's neck pivot, upper-body and head yaw, crouch and lean.
          for (const [part, scale, height] of [[torso, 1, CHEST_Y], [hairAndHead, HEAD_SCALE, neck]] as const) {
            lowVertices.length = part.length;
            yaw.makeRotationY(height === neck ? turns.body + turns.head : turns.body);
            for (let j = 0; j < part.length; j++) {
              const p = posed[j]!.copy(part[j]!).multiplyScalar(scale);
              if (height === neck) p.applyMatrix4(rotation);
              p.applyMatrix4(yaw);
              p.y += height;
              p.z += (clamp((p.y - HIPS_Y) * 0.43, 0, 0.28) - RUB_HIP_BACK) * crouch;
              p.y -= RUB_DROP * crouch;
              lowVertices[j] = p;
            }
            visit(lowVertices, matrix, i);
          }
        } else {
          visit(torso, matrix, i);
          P.head.mesh.getMatrixAt(i, matrix);
          visit(hairAndHead, matrix.premultiply(P.head.mesh.matrixWorld), i);
        }
      }
    });
  }
  return {
    group,
    update,
    holdOpeningWalk() { openingWalkHeld = true; },
    commuterParts: { geo, THIGH_X, THIGH_DY, L_THIGH, L_SHIN, ANKLE_H, CHEST_DY, SHOULDER_X, SHOULDER_DY,
      L_UPPER_ARM, L_FOREARM, HEAD_PIVOT_DY, HEAD_SCALE },
    setStagedCommuter(feet: THREE_NS.Vector3) {
      for (const path of paths) {
        if (!path.pts.some((point, i) => i > 0 && replyDistanceSq(feet, path.pts[i - 1]!, point) < 3 ** 2)) continue;
        const person = { feet, cat: feet };
        const staged = stagedByPath.get(path);
        if (staged) staged.push(person);
        else stagedByPath.set(path, [person]);
      }
    },
    ...(catTargets ? { reactToCat: (verb: "meow" | "rub", cat: THREE_NS.Vector3): THREE_NS.Vector3 | null => {
      let best = verb === "rub" ? 0.8 ** 2 : 2 ** 2;
      let index = -1;
      let clearIndex = -1, clearDistance = best;
      for (let i = 0; i < ambientCount; i++) {
        const target = catTargets[i]!;
        if (Math.abs(target.y - cat.y) > 0.55) continue;
        const distance = target.distanceToSquared(cat);
        if (distance >= Math.max(best, clearDistance) || (renders > 0 && !inView(target))) continue;
        if (distance < best) { best = distance; index = i; }
        if (distance < clearDistance && !catTargets.some((other, j) =>
          j !== i && replyDistanceSq(other, target, cat) < REPLY_CLEARANCE_M ** 2)) {
          clearDistance = distance;
          clearIndex = i;
        }
      }
      if (clearIndex >= 0) index = clearIndex;
      if (index < 0) return null;
      const rub = verb === "rub";
      const feet = catTargets[index]!.clone();
      reaction = { index, cat: cat.clone(), rub, feet, until: clock + catReactionSeconds };
      return feet;
    } } : {}),
    setCameraFocus(x: number | null, y = 0, z = 0, sign: { x: number; y: number; z: number; halfWidthX: number; halfWidthZ: number; halfHeight: number } | null = null, opening: { camera: THREE_NS.Camera; floorY: number } | null = null, avatar?: { x: number; y: number; z: number } | null) {
      const released = openingZone !== null && opening === null;
      if (released) {
        for (let i = 0; i < count; i++) openingHeld[i] = openingFades[i]! < 1 ? 1 : 0;
      }
      if (x === null) cameraFocus = null;
      else (cameraFocus ??= new THREE.Vector3()).set(x, y, z);
      cameraSignFocus = sign;
      avatarPosition = avatar ? (avatarPosition ?? new THREE.Vector3()).copy(avatar) : null;
      openingZone = opening;
      if (opening) {
        // Apply before the first render too: the usual camera callback is one frame behind.
        opening.camera.updateMatrixWorld(true);
        cam.setFromMatrixPosition(opening.camera.matrixWorld);
        frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(opening.camera.projectionMatrix, opening.camera.matrixWorldInverse));
      }
      if (opening || released) update(0, clock);
    },
    setCameraNearFade(startM: number, endM: number, previewNext = false) {
      // A collapsed fade band culls the whole commuter at its outer edge.
      nearFade.value.set(previewNext ? endM : startM, endM);
    },
    /** Pedestrians within 8 m of the last rendered camera (for ambience). */
    nearby: () => nearby,
    /** People currently standing in gate lines (for tests and QA). */
    queued: () => queued,
    dispose() {
      cast?.dispose();
      owned.forEach((g) => g.dispose());
      Object.values(M).forEach((m) => m.dispose());
      parts.forEach((p) => p.mesh.dispose());
      normalTwin?.dispose();
      lowMesh?.dispose();
      shadows?.dispose();
      contact?.geometry.dispose();
      contact?.material.map?.dispose();
      contact?.material.dispose();
    },
  };
}

const LOW_SWING_LIFT = 0.05;

/** Phone vertex shader transform for the non-optional legs/shoes; sole points are ankle-relative (z, y) pairs. */
export function transformLowCrowdVertex(position: readonly number[], part: readonly number[], phase: number, sole: Float64Array, stride: number): V3 {
  const [x, y, z] = position as V3;
  const [slot, , pivot, swing] = part as [number, number, number, number];
  const p = ((phase + (swing < 0 ? Math.PI : 0)) / TAU) % 1;
  const u = p * 2;
  const forward = stride * (p >= 0.5 ? 0.75 - p : -0.25 - 0.5 * u + 3 * u * u - 2 * u * u * u);
  const a = slot === 6 ? 0 : slot === 5 ? -Math.asin(forward / (HIPS_Y + THIGH_DY - ANKLE_H)) : Math.sin(phase) * swing;
  const c = Math.cos(a), s = Math.sin(a);
  let dy = 0;
  if (slot === 5 || slot === 6) {
    const support = { dy: 0, dz: 0 };
    pivotOffset(0, sole, support);
    dy = support.dy + (ANKLE_H - pivot) * (1 - c) + LOW_SWING_LIFT * Math.max(0, Math.sin(phase) * Math.sign(swing));
  }
  return [x, pivot + (y - pivot) * c - z * s + dy, (y - pivot) * s + z * c + (slot === 6 ? forward : 0)];
}
