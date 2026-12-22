// The people of the vaulted North Link passage (Apple Road), Ikebukuro B1 (2026-12-23 JST; high tier, `?next=1`).
// Decorative and invented: nobody real, no passenger data. They are `dressing` records for buildCrowd, which still owns
// their clearance, contact shadow, focus and near-camera rules; the body here replaces the shared rig for them only
// (`wear`). Everyone is cut, dressed and groomed separately, then sewn into one skinned mesh: one draw for the cast.
//
// Movement is a pure function of the scene clock. A walk is planned as footfalls: each sole is fixed at a point of the
// floor from heel strike to toe-off, on curves and through stops too, and the body travels over it. All loops share one
// lap (LAP_S), so gaps between neighbours never close however their paces, pauses and turning points differ. Skirts, coat
// skirts, bags and long hair are rehearsed over that lap as weights on springs, and read back by the clock (see poser).
import type * as THREE_NS from "three";
import type { TimeBand } from "./time-band.ts";

type ThreeNS = typeof THREE_NS;
type V3 = [number, number, number];

/* ---------------------------------------------------------------- passage frame ---------------------------------- */

/** The frame of astraIkebukuroVault.ts: s metres north, t metres east of the crown line, h above the deck. */
const FLOOR_Y = 27.91;
const HALL_C = Math.cos(Math.PI / 9), HALL_S = Math.sin(Math.PI / 9);
const plan = (a: number, c: number): [number, number] => [a * HALL_C - c * HALL_S, a * HALL_S + c * HALL_C];
const [OX, OZ] = plan(-71.27, -83.395);
const [SX, SZ] = plan(0.05666, -0.99839);
const [TX, TZ] = plan(0.99839, 0.05666);

const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const bell = (x: number, w: number) => Math.exp(-((x / w) ** 2));
const frac = (x: number) => x - Math.floor(x);
/** Slow, smooth, never quite repeating: about -1..1. */
const drift = (t: number, seed: number) => 0.6 * Math.sin(t * 0.61 + seed * 17.3) + 0.4 * Math.sin(t * 0.973 + seed * 41.9);
/** Rest at whole numbers, move between them: a weight shift, not a pendulum. -1..1. Repeats after `turns`, if given. */
const settle = (t: number, seed: number, turns = 0) => {
  const n = Math.floor(t), pick = (k: number) => 2 * frac(Math.sin((turns ? ((k % turns) + turns) % turns : k) * 12.9898 + seed * 78.233) * 43758.5453) - 1;
  return lerp(pick(n), pick(n + 1), ease(0.72, 1, t - n));
};
/** Piecewise curve through [x, y] knots, eased between them. */
const curve = (knots: ReadonlyArray<readonly [number, number]>) => (x: number) => {
  if (x <= knots[0]![0]) return knots[0]![1];
  for (let i = 1; i < knots.length; i++) {
    const [x1, y1] = knots[i]!;
    if (x > x1) continue;
    const [x0, y0] = knots[i - 1]!, m = (k: number) => {
      const a = knots[Math.max(0, k - 1)]!, b = knots[Math.min(knots.length - 1, k + 1)]!;
      return (b[1] - a[1]) / (b[0] - a[0]);
    };
    const d = x1 - x0, t = (x - x0) / d, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * d * m(i - 1) + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * d * m(i);
  }
  return knots[knots.length - 1]![1];
};

/* ---------------------------------------------------------------- the cast ---------------------------------------- */

/** What a surface is made of; the shader branches on it. */
const FACE = 0, SKIN = 1, WOOL = 2, KNIT = 3, COTTON = 4, LEATHER = 5, HAIR = 6, METAL = 7, PAPER = 8, SCREEN = 9;

type Carry = "handbag" | "briefcase" | "shopping" | "tote" | null;
type Hands = "hang" | "phone" | "pocket" | "clasp" | "strap" | "talk";
type Act = "look" | "phone" | "watch";
interface Person {
  woman: boolean; tall: number; wide: number; skin: number; seed: number;
  hair: "crop" | "parted" | "bob" | "long" | "tail" | "bun"; hairTint: number;
  /** Outer garment. hem: its height above the floor; open: a jacket front showing `inner`; tie: its colour. */
  top: { cloth: number; tint: number; hem: number; open: boolean; loose: number; flare: number; hood?: boolean; double?: boolean };
  inner: number; tie?: number; scarf?: number; belt?: boolean;
  bottom: { kind: "trousers" | "wide" | "skirt"; cloth: number; tint: number; hem: number };
  legs?: number; shoe: "oxford" | "sneaker" | "pump" | "boot"; shoeTint: number;
  carry: Carry; carrySide: 1 | -1; carryTint: number; backpack?: number; mask?: boolean; glasses?: boolean; cap?: number;
  left: Hands; right: Hands;
  /** Everyday carriage: forward stoop, arm swing, head pitch, toe-out. */
  stoop: number; swing: number; chin: number; toes: number;
}
const base = { inner: 0xe9e6de, stoop: 0.02, swing: 0.3, chin: 0.02, toes: 0.11, carry: null, carrySide: 1, carryTint: 0x3a2c25, left: "hang", right: "hang" } as const;

/** In order of appearance: the evening has the first six, midday eight, the morning all ten. */
const CAST: readonly Person[] = [
  { // Camel wrap coat, long hair, a small bag in the crook of the arm.
    ...base, woman: true, tall: 0.965, wide: 0.96, skin: 0xe9c6ab, seed: 0.13, hair: "long", hairTint: 0x2c1c14,
    top: { cloth: WOOL, tint: 0xb58d5f, hem: 0.47, open: true, loose: 0.016, flare: 0.045 }, inner: 0xeee7da, belt: true,
    bottom: { kind: "trousers", cloth: WOOL, tint: 0x2a2b30, hem: 0.1 }, shoe: "boot", shoeTint: 0x2a1c16,
    carry: "handbag", carryTint: 0x6b2a22, swing: 0.3, chin: -0.01, toes: 0.06,
  },
  { // Navy suit, parted greying hair, glasses, a briefcase.
    ...base, woman: false, tall: 1.03, wide: 1.02, skin: 0xd8ac88, seed: 0.41, hair: "parted", hairTint: 0x3b3836,
    top: { cloth: WOOL, tint: 0x25324a, hem: 0.8, open: true, loose: 0.006, flare: 0.006 }, inner: 0xe8ebf0, tie: 0x6d2130,
    bottom: { kind: "trousers", cloth: WOOL, tint: 0x232f45, hem: 0.06 }, shoe: "oxford", shoeTint: 0x3a2115,
    carry: "briefcase", carrySide: -1, carryTint: 0x3b2417, glasses: true, swing: 0.34, toes: 0.14,
  },
  { // At the shop window: cream knit, long rust skirt, both hands on a paper bag.
    ...base, woman: true, tall: 0.94, wide: 0.97, skin: 0xf0d0b6, seed: 0.67, hair: "bob", hairTint: 0x1c1512,
    top: { cloth: KNIT, tint: 0xd9cdb6, hem: 0.84, open: false, loose: 0.02, flare: 0.012 }, scarf: 0x4f6b62,
    bottom: { kind: "skirt", cloth: WOOL, tint: 0x7d3f2b, hem: 0.3 }, legs: 0x2b2422, shoe: "boot", shoeTint: 0x33231b,
    carry: "shopping", carryTint: 0xe6dcc6, left: "clasp", right: "clasp", chin: 0.05,
  },
  { // Talking as she walks: olive jacket over a dress, low tail.
    ...base, woman: true, tall: 0.955, wide: 0.95, skin: 0xe4bd9d, seed: 0.29, hair: "tail", hairTint: 0x3b2619,
    top: { cloth: COTTON, tint: 0x5e6343, hem: 0.79, open: true, loose: 0.018, flare: 0.02 }, inner: 0xe7dcc9,
    bottom: { kind: "skirt", cloth: WOOL, tint: 0x33405c, hem: 0.5 }, legs: 0x26262b, shoe: "sneaker", shoeTint: 0xe8e4da,
    carry: "tote", carrySide: -1, carryTint: 0xded3ba, left: "talk", swing: 0.22, toes: 0.07,
  },
  { // Her friend, listening: charcoal coat, one hand in the pocket.
    ...base, woman: false, tall: 1.0, wide: 0.97, skin: 0xdfb594, seed: 0.83, hair: "crop", hairTint: 0x17120f,
    top: { cloth: WOOL, tint: 0x45484d, hem: 0.56, open: true, loose: 0.014, flare: 0.02 }, inner: 0x7c8a94, scarf: 0x8b6a3f,
    bottom: { kind: "trousers", cloth: COTTON, tint: 0x353e52, hem: 0.07 }, shoe: "sneaker", shoeTint: 0x4a4b4e,
    right: "pocket", swing: 0.26, toes: 0.12,
  },
  { // Student: hoodie, backpack, a thumb under the strap, then the phone.
    ...base, woman: false, tall: 1.015, wide: 0.95, skin: 0xe2b896, seed: 0.55, hair: "crop", hairTint: 0x2b1d15,
    top: { cloth: KNIT, tint: 0x7d8288, hem: 0.83, open: false, loose: 0.022, flare: 0.0, hood: true },
    bottom: { kind: "trousers", cloth: COTTON, tint: 0x39465c, hem: 0.08 }, shoe: "sneaker", shoeTint: 0xefece4,
    backpack: 0x9a4329, right: "strap", stoop: 0.05, swing: 0.32, toes: 0.1,
  },
  { // Waiting under the ginkgo relief, reading a phone.
    ...base, woman: true, tall: 0.95, wide: 0.94, skin: 0xecc9ad, seed: 0.91, hair: "bun", hairTint: 0x231812,
    top: { cloth: WOOL, tint: 0x24302f, hem: 0.52, open: false, loose: 0.018, flare: 0.05, double: true }, scarf: 0xc9b79a,
    bottom: { kind: "wide", cloth: WOOL, tint: 0x8d8272, hem: 0.08 }, shoe: "pump", shoeTint: 0x2a2320,
    carry: "tote", carrySide: 1, carryTint: 0x2f4a48, right: "phone", chin: 0.05,
  },
  { // An older man out for a stroll: flat cap, tweed, a hand behind him.
    ...base, woman: false, tall: 0.965, wide: 1.05, skin: 0xd2a581, seed: 0.37, hair: "crop", hairTint: 0xa9a6a0, cap: 0x5d564a,
    top: { cloth: WOOL, tint: 0x6d5f4a, hem: 0.78, open: true, loose: 0.018, flare: 0.012 }, inner: 0x7b3c33,
    bottom: { kind: "trousers", cloth: COTTON, tint: 0x4b463d, hem: 0.07 }, shoe: "oxford", shoeTint: 0x4a2d1c,
    carry: "shopping", carrySide: 1, carryTint: 0xb9a57e, right: "pocket", stoop: 0.07, swing: 0.2, toes: 0.18,
  },
  { // Trench and mask, home from the office.
    ...base, woman: true, tall: 0.985, wide: 0.95, skin: 0xe6c0a2, seed: 0.73, hair: "long", hairTint: 0x15110f,
    top: { cloth: COTTON, tint: 0xa99a80, hem: 0.5, open: false, loose: 0.014, flare: 0.05, double: true }, belt: true, mask: true,
    bottom: { kind: "trousers", cloth: WOOL, tint: 0x26262b, hem: 0.1 }, shoe: "pump", shoeTint: 0x1f1b1a,
    carry: "tote", carrySide: 1, carryTint: 0x33241d, swing: 0.3, toes: 0.06,
  },
  { // Denim jacket, cream trousers, no hurry.
    ...base, woman: false, tall: 1.02, wide: 1.0, skin: 0xcf9f7a, seed: 0.05, hair: "parted", hairTint: 0x1a1411,
    top: { cloth: COTTON, tint: 0x465b78, hem: 0.87, open: true, loose: 0.014, flare: 0 }, inner: 0xf0ece2, mask: true,
    bottom: { kind: "wide", cloth: COTTON, tint: 0xb9ab8e, hem: 0.07 }, shoe: "sneaker", shoeTint: 0x2d3035,
    left: "pocket", swing: 0.34, toes: 0.15,
  },
];

/**
 * Each face's build, in the order of the cast. w: breadth of the skull; jaw, plump, cheek: fuller or leaner at the jaw's
 * corners, in the lower cheeks and over the cheekbones; long: length below the eyes; chin, brow: millimetres forward;
 * nose, wing: how far it stands out, how broad it is; deep: how deep the eyes sit; lips.
 */
interface Build { w: number; jaw: number; plump: number; cheek: number; long: number; chin: number; brow: number; nose: number; wing: number; deep: number; lips: number }
const build = (w: number, jaw: number, plump: number, cheek: number, long: number, chin: number, brow: number, nose: number, wing: number, deep: number, lips: number): Build =>
  ({ w, jaw, plump, cheek, long, chin, brow, nose, wing, deep, lips });
const BUILDS: readonly Build[] = [
  build(0.935, -0.03, -0.015, 0.025, 1.03, 0.6, 0, 1.06, 0.9, 1, 1),
  build(0.95, 0.055, -0.05, 0.04, 1.05, 1.6, 1.5, 1.18, 1.05, 1.3, 0.8),
  build(0.975, 0.01, 0.06, 0.01, 0.945, -0.8, -0.4, 0.82, 1, 0.75, 1.05),
  build(0.945, 0.02, 0.025, 0.05, 0.985, 0.3, 0, 0.94, 1.05, 0.9, 1.12),
  build(0.92, 0.035, -0.025, 0.02, 1.045, 0.9, 0.7, 1.1, 0.94, 1.05, 0.95),
  build(0.965, 0.065, 0.04, 0, 0.975, -0.2, 0.3, 0.9, 1.12, 0.9, 1),
  build(0.945, -0.065, 0, 0.045, 0.965, -0.4, -0.2, 0.9, 0.9, 0.85, 0.95),
  build(0.995, 0.07, 0.035, 0.03, 1.02, 0.7, 1.3, 1.2, 1.24, 1.4, 0.65),
  build(0.93, 0, -0.03, 0.03, 1.02, 0, 0.1, 1, 0.95, 1.05, 1),
  build(0.965, 0.08, -0.01, 0.025, 1, 1.5, 1.1, 1.02, 1.16, 1.1, 1.05),
];

/* ---------------------------------------------------------------- choreography ------------------------------------ */

/** Everyone's lap. A person's pauses take whatever their own pace leaves of it. */
const LAP_S = 64;
interface Loop {
  /** An oblong walked clockwise: up the west side, back down the east. beside: keeps abreast of that loop at this radius. */
  radius: number; beside?: number; south: number; north: number; step: number; cadence: number;
  /** Share of a lap ahead; pauses at the tips of the loop, clear of everyone else's line, as [tip, relative length, what they do]. */
  lead: number; stops: ReadonlyArray<readonly ["north" | "south", number, Act]>;
}
/** Someone who stays put: s, t, heading along s and t; side-steps to `browse` (m along s) and back. */
interface Post { s: number; t: number; to: readonly [number, number]; browse: number }
/** Leads were searched for clearance: nobody walking comes within 1.06 m, centre to centre, of anyone but their companion. */
const MID_T = -0.17;
const ROUTES: ReadonlyArray<Loop | Post> = [
  { radius: 1.18, south: 5.08, north: 23.22, step: 0.61, cadence: 1.8, lead: 0.737, stops: [["north", 1, "look"], ["south", 0.7, "look"]] },
  { radius: 1.42, south: 3.22, north: 25.08, step: 0.7, cadence: 1.82, lead: 0.942, stops: [["north", 0.8, "watch"], ["south", 1, "look"]] },
  { s: 8.05, t: -2.62, to: [0, -1], browse: 1.68 },
  { radius: 1.5, south: 2.6, north: 25.7, step: 0.58, cadence: 1.76, lead: 0.184, stops: [["north", 1, "look"], ["south", 0.8, "look"]] },
  { radius: 1.5, beside: 0.88, south: 2.6, north: 25.7, step: 0.58, cadence: 1.76, lead: 0.184, stops: [["north", 1, "look"], ["south", 0.8, "look"]] },
  { radius: 1.26, south: 4.46, north: 23.84, step: 0.66, cadence: 1.76, lead: 0.402, stops: [["north", 1.2, "phone"], ["south", 0.6, "look"]] },
  { s: 23.0, t: -2.72, to: [-0.28, 0.96], browse: 0 },
  { radius: 1.02, south: 6.32, north: 21.98, step: 0.52, cadence: 1.64, lead: 0.689, stops: [["north", 1, "look"], ["south", 0.8, "look"]] },
  { radius: 1.34, south: 3.84, north: 24.46, step: 0.62, cadence: 1.84, lead: 0.628, stops: [["north", 1, "look"], ["south", 0.7, "watch"]] },
  { radius: 1.1, south: 5.7, north: 22.6, step: 0.68, cadence: 1.7, lead: 0.43, stops: [["north", 1, "phone"], ["south", 0.6, "look"]] },
];

/** One stretch: `steps` footfalls over `length` m from `from`, then a pause. `side`: sideways, feet together each time. */
interface Leg { start: number; walkS: number; endS: number; from: number; length: number; steps: number; odd: number; side: boolean; act: Act }
interface Foot { s: number; t: number; yaw: number; pitch: number; lift: number; swing: number; s1: number; t1: number; yaw1: number; pitch0: number; pitch1: number }
const newFoot = (): Foot => ({ s: 0, t: 0, yaw: 0, pitch: 0, lift: 0, swing: -1, s1: 0, t1: 0, yaw1: 0, pitch0: 0, pitch1: 0 });
export interface Stance {
  s: number; t: number; yaw: number; feet: [Foot, Foot];
  /** Steps taken in this stretch (odd: whose turn came first), how much of a walk this is (0..1), +1 with the left foot leading, seconds into and left of a pause. */
  g: number; odd: number; walk: number; lead: number; over: number; rest: number; left: number; act: Act; along: number;
}

/** Heading as a renderer yaw (0 faces +z) from a direction in (s, t). */
const yawOf = (ds: number, dt: number) => Math.atan2(ds * SX + dt * TX, ds * SZ + dt * TZ);

/** A person's whole lap, planned once: call it with a time to get where the body and both soles are. */
export function planWalk(index: number): (time: number, out: Stance) => void {
  const route = ROUTES[index]!, person = CAST[index]!, half = (person.woman ? 0.062 : 0.078) * person.wide;
  const loop = "radius" in route ? route : null, post = loop ? null : route as Post;
  const straight = loop ? loop.north - loop.south : 0, arc = loop ? Math.PI * loop.radius : 0, lap = 2 * (straight + arc);
  const at = [0, 0, 0] as V3;
  const place = (d: number): V3 => {
    if (post) { at[0] = post.s + d; at[1] = post.t; at[2] = yawOf(...post.to); return at; }
    const { radius, south, north } = loop!, keep = loop!.beside ?? radius;
    let k = ((d % lap) + lap) % lap;
    const back = k >= lap / 2;
    if (back) k -= lap / 2;
    const w = Math.max(0, k - straight) / radius, sign = back ? -1 : 1, along = Math.min(k, straight);
    at[0] = (back ? north - along : south + along) + sign * keep * Math.sin(w);
    at[1] = MID_T - sign * keep * Math.cos(w);
    at[2] = yawOf(sign * Math.cos(w), sign * Math.sin(w));
    return at;
  };
  const legs: Leg[] = [];
  let step = 0.28, cadence = 1.5;
  if (loop) {
    ({ step, cadence } = loop);
    const { stops } = loop, share = stops.reduce((a, s) => a + s[1], 0);
    let count = 0;
    const tip = (k: number) => straight + arc / 2 + (stops[k]![0] === "south" ? lap / 2 : 0);
    stops.forEach(([, , act], i) => {
      const from = i ? tip(i - 1) : tip(stops.length - 1) - lap, length = tip(i) - from;
      let steps = Math.round(length / step) + 1;
      // An even number of footfalls in the lap, so the last sole down is the first one up.
      if (i === stops.length - 1 && (count + steps + 1) % 2) steps++;
      legs.push({ start: 0, walkS: (steps + 1) / cadence, endS: 0, from, length, steps, odd: count % 2, side: false, act });
      count += steps + 1;
    });
    const spare = LAP_S - legs.reduce((a, l) => a + l.walkS, 0);
    if (spare < 1) throw new Error(`north-link-people: route ${index} is ${(1 - spare).toFixed(1)} s too long`);
    let clock = 0;
    legs.forEach((l, i) => { l.start = clock; clock += l.walkS; l.endS = clock += spare * stops[i]![1] / share; });
  } else {
    // A browser reads one end of the window, side-steps along it and comes back. Facing west, north is on the right.
    const { browse } = post!, steps = Math.round(browse / step) * 2;
    for (const [i, dir] of [1, -1].entries()) {
      legs.push({ start: i * LAP_S * 0.46, walkS: steps / cadence, endS: i ? LAP_S : LAP_S * 0.46, from: i ? browse : 0, length: dir * browse,
        steps, odd: dir > 0 ? 1 : 0, side: true, act: "look" });
    }
  }
  const lead = loop ? loop.lead * LAP_S : 0;

  /** Footfall k of a stretch, metres along it. */
  const fall = (l: Leg, k: number): number => {
    if (l.side) return l.length * clamp(Math.ceil(k / 2) / Math.max(1, l.steps / 2), 0, 1);
    if (k <= 0) return k === 0 ? -0.03 : 0.04;
    return k >= l.steps ? l.length + (k === l.steps ? 0.04 : -0.03) : (k - 0.5) * l.length / (l.steps - 1);
  };
  /** The body, metres along: over each sole at the middle of the next swing, gathering and losing way over two steps. */
  const travel = (l: Leg, g: number): number => {
    const n = l.steps;
    if (l.side) return n ? l.length * lerp(g / n, ease(0, 1, g / n), 0.35) : 0;
    const end = n + 1, h = g < 2 ? g * g / 4 : g > end - 2 ? n - 1 - (end - g) ** 2 / 4 : g - 1;
    return h * l.length / (n - 1);
  };
  const put = (foot: Foot, l: Leg, k: number, side: number, next: boolean) => {
    const [s, t, yaw] = place(l.from + fall(l, k)), c = Math.cos(yaw), d = Math.sin(yaw);
    // Left of the walker in the renderer is (cos yaw, -sin yaw) in (x, z); back into (s, t).
    const x = c * side * half, z = -d * side * half, fs = s + x * SX + z * SZ, ft = t + x * TX + z * TZ, fy = yaw + side * person.toes;
    if (next) { foot.s1 = fs; foot.t1 = ft; foot.yaw1 = fy; } else { foot.s = fs; foot.t = ft; foot.yaw = fy; }
  };
  return (time, out) => {
    const clock = (((time + lead) % LAP_S) + LAP_S) % LAP_S;
    let l = legs[0]!;
    for (const x of legs) if (clock >= x.start) l = x;
    const n = l.steps, last = l.side ? n : n + 1, g = n ? clamp((clock - l.start) / l.walkS, 0, 1) * last : 0;
    const d = travel(l, g), len = l.side ? 1 : l.length / (n - 1);
    const [s, t, yaw] = place(l.from + d);
    out.s = s; out.t = t; out.yaw = yaw; out.g = g; out.odd = l.odd; out.act = l.act; out.along = l.from + d;
    out.walk = l.side || !n ? 0 : clamp((travel(l, Math.min(last, g + 0.25)) - travel(l, Math.max(0, g - 0.25))) / (0.5 * len), 0, 1);
    out.rest = Math.max(0, clock - l.start - l.walkS); out.left = l.endS - clock;
    out.lead = Math.cos(Math.PI * (g + l.odd)); out.over = Math.sin(Math.PI * (g + l.odd));
    // Step k (1..last) swings while g is in k - 0.9 ... k - 0.1.
    const DS = 0.1, k = Math.floor(g) + 1, q = (g - (k - 1) - DS) / (1 - 2 * DS);
    for (let foot = 0; foot < 2; foot++) {
      const f = out.feet[foot]!, side = foot ? -1 : 1;
      // Footfalls with (k + odd) even are the left foot's.
      const mine = (j: number) => ((j + l.odd) % 2 + 2) % 2 === foot;
      const swings = mine(k) && k <= last && q > 0;
      const stood = swings ? (q >= 1 ? k : k - 2) : mine(k) ? k - 2 : k - 1;
      f.swing = swings && q < 1 ? q : -1; f.lift = 0; f.pitch = 0;
      put(f, l, stood, side, false);
      if (l.side) { if (f.swing >= 0) put(f, l, k, side, true); f.pitch0 = 0.12; f.pitch1 = 0; continue; }
      const off = (j: number) => j + 2 > last ? 0 : 0.78 * clamp((travel(l, Math.min(last, j + 1 + DS)) - fall(l, j)) / (0.6 * len), 0, 1);
      const strike = (j: number) => j < 1 ? 0 : -0.3 * clamp((fall(l, j) - travel(l, j - DS)) / (0.6 * len), 0, 1);
      if (f.swing >= 0) { put(f, l, k, side, true); f.pitch0 = off(k - 2); f.pitch1 = strike(k); } else {
        const age = g - stood;
        f.pitch = strike(stood) * (1 - ease(-DS, 0.2, age)) + off(stood) * ease(Math.max(0.4, -stood), 1 + DS, age) ** 1.25;
      }
    }
  };
}
export const newStance = (): Stance => ({ s: 0, t: 0, yaw: 0, feet: [newFoot(), newFoot()], g: 0, odd: 0, walk: 0, lead: 0, over: 0, rest: 0, left: 0, act: "look", along: 0 });

/* ---------------------------------------------------------------- skeleton ---------------------------------------- */

const PELVIS = 0, SPINE = 1, CHEST = 2, NECK = 3, HEAD = 4, ARM = [5, 8] as const, THIGH = [11, 15] as const;
/** Skirts and coat skirts hang in six panels, each an upper and a lower length: DRAPE + panel, DRAPE + PANELS + panel. */
const DRAPE = 19, PANELS = 6, LOCKS = 31, BAG = 32, BONES = 33;
/** The panels' angles from the front: front, side and back, left then right of each. */
const PANEL_W = [Math.PI / 6, -Math.PI / 6, Math.PI / 2, -Math.PI / 2, Math.PI * 5 / 6, -Math.PI * 5 / 6] as const;
const HANG_Y = 0.92;
const HIP_Y = 0.9, KNEE_Y = 0.475, ANKLE_Y = 0.085, SPINE_Y = 1.04, CHEST_Y = 1.17, NECK_Y = 1.425, HEAD_Y = 1.505;
const SHOULDER_Y = 1.385, ELBOW_Y = 1.1, WRIST_Y = 0.855, BALL_Z = 0.1, HEEL_Z = -0.058;
const FACE_Y = 1.598, FACE_Z = 0.026; // centre of the skull
interface Cut { shoulder: number; hip: number; rx: (y: number) => number; rz: (y: number) => number; cz: (y: number) => number }
const WOMAN: Cut = {
  shoulder: 0.15, hip: 0.083,
  rx: curve([[0.78, 0.158], [0.88, 0.168], [0.96, 0.156], [1.07, 0.121], [1.16, 0.13], [1.25, 0.146], [1.335, 0.156]]),
  rz: curve([[0.78, 0.112], [0.88, 0.12], [0.96, 0.11], [1.07, 0.088], [1.16, 0.1], [1.25, 0.116], [1.335, 0.086]]),
  cz: curve([[0.78, -0.006], [0.88, -0.014], [0.97, -0.004], [1.07, 0.01], [1.17, 0.008], [1.25, 0.006], [1.335, -0.008]]),
};
const MAN: Cut = {
  shoulder: 0.174, hip: 0.087,
  rx: curve([[0.78, 0.152], [0.88, 0.16], [0.96, 0.157], [1.07, 0.145], [1.16, 0.158], [1.25, 0.171], [1.335, 0.18]]),
  rz: curve([[0.78, 0.112], [0.88, 0.119], [0.96, 0.113], [1.07, 0.105], [1.16, 0.112], [1.25, 0.119], [1.335, 0.094]]),
  cz: curve([[0.78, -0.004], [0.88, -0.01], [0.97, 0], [1.07, 0.008], [1.17, 0.004], [1.25, 0], [1.335, -0.01]]),
};
/** What hangs below the hips, at rest. top, middle, hem: each panel's middle line; short: a jacket, one length only; split: an open coat, whose fronts part. */
interface Hang { hem: number; mid: number; short: boolean; split: boolean; at: (y: number, w: number) => V3; top: V3[]; middle: V3[]; low: V3[] }
const hangOf = (who: Person, cut: Cut): Hang => {
  const skirt = who.bottom.kind === "skirt", hem = skirt ? who.bottom.hem : who.top.hem, short = hem > 0.7, mid = short ? hem : (HANG_Y + hem) / 2;
  const shape = skirt ? bodice(cut, hem, 0.008, 0.06) : bodice(cut, hem, 0.012 + who.top.loose, who.top.flare);
  const at = (y: number, w: number) => shape((y - hem) / (1.335 - hem), w), line = (y: number) => PANEL_W.map((w) => at(y, w));
  return { hem, mid, short, split: who.top.open && !skirt, at, top: line(short ? hem + 0.17 : HANG_Y), middle: line(mid), low: line(hem) };
};
/** A leg's half width at a height: trousers, or tights under a skirt. */
const legOf = (who: Person): ((y: number) => number) => who.bottom.kind === "skirt" ? curve([[0.08, 0.034], [0.12, 0.031], [0.2, 0.038], [0.32, 0.05], [0.42, 0.046], [0.475, 0.047], [0.56, 0.054], [0.75, 0.071], [0.93, 0.08]])
  : who.bottom.kind === "wide" ? curve([[0.06, 0.094], [0.3, 0.092], [0.475, 0.088], [0.7, 0.088], [0.93, 0.086]])
    : who.woman ? curve([[0.06, 0.044], [0.2, 0.052], [0.32, 0.059], [0.475, 0.06], [0.7, 0.077], [0.93, 0.086]])
      : curve([[0.06, 0.061], [0.2, 0.064], [0.32, 0.067], [0.475, 0.069], [0.7, 0.081], [0.93, 0.085]]);
const jointOf = (cut: Cut, hang: Hang): V3[] => {
  const j: V3[] = Array.from({ length: BONES }, () => [0, 0, 0]);
  j[PELVIS] = [0, HIP_Y, 0]; j[SPINE] = [0, SPINE_Y, 0]; j[CHEST] = [0, CHEST_Y, 0]; j[NECK] = [0, NECK_Y, -0.012]; j[HEAD] = [0, HEAD_Y, 0.004];
  for (const i of [0, 1]) {
    const s = i ? -1 : 1, x = s * cut.shoulder, a = ARM[i]!, l = THIGH[i]!;
    j[a] = [x, SHOULDER_Y, -0.008]; j[a + 1] = [x + s * 0.012, ELBOW_Y, -0.012]; j[a + 2] = [x + s * 0.014, WRIST_Y, 0];
    j[l] = [s * cut.hip, HIP_Y, 0]; j[l + 1] = [s * cut.hip, KNEE_Y, 0.004]; j[l + 2] = [s * cut.hip, ANKLE_Y, -0.01]; j[l + 3] = [s * cut.hip, 0.014, BALL_Z - 0.01];
  }
  for (let k = 0; k < PANELS; k++) { j[DRAPE + k] = hang.top[k]!; j[DRAPE + PANELS + k] = hang.middle[k]!; }
  j[LOCKS] = [0, FACE_Y - 0.03, -0.075];
  return j;
};

type Skin = Array<[number, number]>;
const inTorso = (y: number): Skin => {
  const a = ease(0.97, 1.1, y), b = ease(1.08, 1.24, y);
  return [[PELVIS, 1 - a], [SPINE, a * (1 - b)], [CHEST, b]];
};
const inSkirt = (hang: Hang) => (x: number, y: number, z: number): Skin => {
  const k = ease(1.0, 0.82, y);
  if (k < 0.02) return inTorso(y);
  const a = Math.atan2(x, z * 1.4), aa = Math.abs(a), i = a < 0 ? 1 : 0, step = Math.PI / 6;
  const front = 1 - ease(step, step * 3, aa), back = ease(step * 3, step * 5, aa);
  // Across the middle of the front and back both sides share the cloth, unless the front is open.
  const f = hang.split ? 0 : 0.5 * (1 - ease(0, step * 0.55, aa)), b = 0.5 * (1 - ease(0, step, Math.PI - aa));
  const share: Skin = [[i, front * (1 - f)], [1 - i, front * f], [2 + i, 1 - front - back], [4 + i, back * (1 - b)], [5 - i, back * b]];
  const low = hang.short ? 0 : ease(hang.mid + 0.07, hang.mid - 0.07, y), out: Skin = [[PELVIS, (1 - k) * (1 - ease(0.97, 1.1, y))]];
  for (const [p, h] of share) if (h > 0) out.push([DRAPE + p, k * h * (1 - low)], [DRAPE + PANELS + p, k * h * low]);
  return out;
};
const inLeg = (i: number, y: number): Skin => {
  const b = THIGH[i]!, a = ease(0.98, 0.86, y), k = ease(KNEE_Y + 0.055, KNEE_Y - 0.055, y), f = ease(0.105, 0.06, y);
  return [[PELVIS, 1 - a], [b, a * (1 - k)], [b + 1, a * k * (1 - f)], [b + 2, a * k * f]];
};
const inArm = (i: number, y: number): Skin => {
  const b = ARM[i]!, a = lerp(0.4, 1, ease(1.41, 1.31, y)), e = ease(ELBOW_Y + 0.05, ELBOW_Y - 0.05, y), w = ease(WRIST_Y + 0.018, WRIST_Y - 0.012, y);
  return [[CHEST, 1 - a], [b, a * (1 - e)], [b + 1, a * e * (1 - w)], [b + 2, a * e * w]];
};

/* ---------------------------------------------------------------- cutting and sewing ------------------------------ */

const linear = (hex: number): V3 => [16, 8, 0].map((k) => {
  const c = ((hex >> k) & 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}) as V3;
const shade = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];

/** Which way a piece creases: a small one hardly, a body or skirt, a sleeve, a trouser leg. */
const BODY = 1, SLEEVE = 2, LEG = 3;
/** The same slot for skin: a finger nail; an ear or a finger, thin enough for light to come through. */
const NAIL = 4, THIN = 5;
interface Cloth { kind: number; part?: number; tint: V3 | ((p: V3, u: number, v: number) => V3); skin: (p: V3, u: number, v: number) => Skin; wrap?: boolean; face?: V3; uv?: (u: number, v: number) => [number, number] }
/** Bind-pose geometry of the whole cast. */
export class Sewing {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly tint: number[] = [];
  /** [what it is, u, v, whose]. A face has millimetres across and up an average face for u and v; a body's v is metres above its hem. */
  readonly wear: number[] = [];
  readonly part: number[] = [];
  readonly bone: number[] = [];
  readonly hold: number[] = [];
  readonly index: number[] = [];
  /** What to add to a place and its normal for the hand's other shape: zero everywhere else. */
  readonly regrip: number[] = [];
  readonly regripN: number[] = [];
  who = 0;

  /** A grid of (nu + 1) x (nv + 1) points with smooth normals that face away from each row's own middle (or along `face`). */
  sheet(nu: number, nv: number, at: (u: number, v: number) => V3, cloth: Cloth): void {
    const first = this.pos.length / 3, w = nu + 1, count = w * (nv + 1), P: V3[] = [], N: V3[] = Array.from({ length: count }, () => [0, 0, 0]);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(at(i / nu, j / nv));
    const tris: number[] = [];
    const tri = (a: number, b: number, c: number) => {
      const p = P[a]!, q = P[b]!, r = P[c]!, ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
      const n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      if (Math.hypot(...n) < 1e-10) return;
      tris.push(a, b, c);
      for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[i]![k]! += n[k]!;
    };
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = j * w + i;
      tri(a, a + 1, a + w);
      tri(a + 1, a + w + 1, a + w);
    }
    let away = 0;
    for (let j = 0; j <= nv; j++) {
      const row = j * w, c: V3 = [0, 0, 0];
      if (cloth.wrap) for (let k = 0; k < 3; k++) N[row]![k] = N[row + nu]![k] = N[row]![k]! + N[row + nu]![k]!;
      for (let i = 0; i < w; i++) for (let k = 0; k < 3; k++) c[k]! += P[row + i]![k]! / w;
      // A pole: one normal for the whole row.
      if (P.slice(row, row + w).every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < 1e-6)) {
        const m: V3 = [0, 0, 0];
        for (let i = 0; i < w; i++) for (let k = 0; k < 3; k++) m[k]! += N[row + i]![k]!;
        for (let i = 0; i < w; i++) N[row + i] = [...m];
      }
      for (let i = 0; i < w; i++) {
        const n = N[row + i]!, p = P[row + i]!, f = cloth.face;
        away += f ? n[0] * f[0] + n[1] * f[1] + n[2] * f[2] : n[0] * (p[0] - c[0]) + n[1] * (p[1] - c[1]) + n[2] * (p[2] - c[2]);
      }
    }
    const flip = away < 0 ? -1 : 1;
    for (let i = 0; i < count; i++) {
      const p = P[i]!, n = N[i]!, l = (Math.hypot(...n) || 1) * flip, u = (i % w) / nu, v = Math.floor(i / w) / nv;
      const tint = typeof cloth.tint === "function" ? cloth.tint(p, u, v) : cloth.tint, uv = cloth.uv?.(u, v) ?? [u, v];
      const held = cloth.skin(p, u, v).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = held.reduce((a, h) => a + h[1], 0);
      while (held.length < 4) held.push([0, 0]);
      this.pos.push(...p);
      this.regrip.push(0, 0, 0);
      this.regripN.push(0, 0, 0);
      this.nrm.push(n[0] / l, n[1] / l, n[2] / l);
      this.tint.push(...tint);
      this.wear.push(cloth.kind, uv[0], uv[1], this.who);
      this.part.push(cloth.part ?? 0);
      for (const [b, k] of held) { this.bone.push(this.who * BONES + b); this.hold.push(k / sum); }
    }
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i]! + first, tris[i + 1]! + first, tris[i + 2]! + first];
      if (flip > 0) this.index.push(a, b, c); else this.index.push(a, c, b);
    }
  }

  /** Round pieces about a path: rows of [centre, half width x, half depth z], square-ish as `n` grows. */
  tube(rows: ReadonlyArray<readonly [V3, number, number]>, seg: number, cloth: Cloth, n = 2): void {
    const nv = rows.length - 1;
    this.sheet(seg, nv, (u, v) => {
      const [c, a, b] = rows[Math.round(v * nv)]!, w = u * TAU, x = Math.sin(w), z = Math.cos(w);
      return [c[0] + a * Math.sign(x) * Math.abs(x) ** (2 / n), c[1], c[2] + b * Math.sign(z) * Math.abs(z) ** (2 / n)];
    }, { wrap: true, ...cloth });
  }

  /** A cord or strap along a path, any direction. */
  cord(path: readonly V3[], rx: number, rz: number, seg: number, cloth: Cloth): void {
    const nv = path.length - 1;
    this.sheet(seg, nv, (u, v) => {
      const k = Math.round(v * nv), p = path[k]!, a = path[Math.max(0, k - 1)]!, b = path[Math.min(nv, k + 1)]!;
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, [dx, dy, dz] = d.map((x) => x / l) as V3;
      // One side vector kept near +x, the other square to it and the path.
      let sx = 1 - dx * dx, sy = -dx * dy, sz = -dx * dz;
      if (Math.hypot(sx, sy, sz) < 0.2) { sx = -dz * dx; sy = -dz * dy; sz = 1 - dz * dz; }
      const sl = Math.hypot(sx, sy, sz); sx /= sl; sy /= sl; sz /= sl;
      const ux = dy * sz - dz * sy, uy = dz * sx - dx * sz, uz = dx * sy - dy * sx, c = Math.cos(u * TAU) * rx, e = Math.sin(u * TAU) * rz;
      return [p[0] + sx * c + ux * e, p[1] + sy * c + uy * e, p[2] + sz * c + uz * e];
    }, { wrap: true, ...cloth });
  }

  ball(c: V3, r: V3, seg: number, rows: number, cloth: Cloth): void {
    this.sheet(seg, rows, (u, v) => {
      const a = u * TAU, f = v * Math.PI;
      return [c[0] + r[0] * Math.sin(f) * Math.sin(a), c[1] + r[1] * Math.cos(f), c[2] + r[2] * Math.sin(f) * Math.cos(a)];
    }, { wrap: true, ...cloth });
  }
}

const only = (bone: number) => (): Skin => [[bone, 1]];

/** A garment's surface: r 0..1 from the hem up to the chest line, 1..2 over the shoulders to the neck; w is the angle from the front. */
function bodice(cut: Cut, hem: number, out: number, flare: number) {
  const LINE = 1.335, drop = Math.min(0.78, hem);
  return (r: number, w: number, lift = 0): V3 => {
    const sx = Math.sin(w), cz = Math.cos(w), n = 2 / 2.35, px = Math.sign(sx) * Math.abs(sx) ** n, pz = Math.sign(cz) * Math.abs(cz) ** n;
    const o = out + lift;
    if (r <= 1) {
      const y = lerp(hem, LINE, r), k = clamp((0.98 - y) / 0.3, 0, 1.6), fall = Math.max(y, drop);
      // Below the hips cloth hangs from them; gathers grow towards the hem.
      // Uneven flutes, only ever outwards, so the cloth keeps its clearance from the legs.
      const flute = Math.min(0.012, flare * 0.24) * ease(0.93, 0.55, y) * (0.5 + 0.5 * Math.sin(w * 6 + 1.7 * Math.sin(w * 2 + hem * 9) + y * 2));
      const pleat = flare * k * (0.75 + 0.25 * Math.sin(w * 7 + 1.3) * ease(0.8, 0.5, y)) + flute;
      return [px * (cut.rx(fall) + o + pleat), y, pz * (cut.rz(fall) + o * 1.1 + pleat) + cut.cz(fall)];
    }
    const t = r - 1, x = lerp(cut.rx(LINE) + o, 0.057 + o * 0.4, t) * px, z = lerp(cut.rz(LINE) + o * 1.1, 0.056 + o * 0.5, t ** 0.85) * pz + lerp(cut.cz(LINE), -0.014, t);
    // Shoulders slope to the arm; front and back climb to the collar.
    const side = 1.449 - 0.375 * Math.max(0, Math.abs(x) - 0.055) + o * 0.5, middle = lerp(LINE, cz > 0 ? 1.418 : 1.446, t ** 0.8);
    return [x, lerp(middle, side, Math.abs(px) ** 1.6 * ease(0, 0.25, t)), z];
  };
}

/** Occlusion painted into the dye: under the arms, inside a front opening, low on the back. */
const tuck = (tint: V3, cut: Cut) => (p: V3): V3 =>
  shade(tint, 1 - 0.3 * bell(p[1] - 1.24, 0.14) * ease(cut.shoulder * 0.62, cut.shoulder * 0.95, Math.abs(p[0])));

function dress(m: Sewing, who: Person, cut: Cut): void {
  const { top, bottom } = who, dye = linear(top.tint), under = linear(who.inner);
  const long = top.hem < 0.7, coat = bodice(cut, top.hem, 0.012 + top.loose, top.flare), shirt = bodice(cut, 0.95, 0.006, 0);
  const hung = inSkirt(hangOf(who, cut)), skinOf = (p: V3): Skin => p[1] < 1.0 ? hung(...p) : inTorso(p[1]);
  // How far a jacket front stands open at r: closed at the button, a V above it, falling away a little below.
  const button = (1.03 - top.hem) / (1.335 - top.hem);
  const gap = (r: number) => !top.open ? 0 : r < button ? 0.05 + (long ? 0.22 : 0.3) * ease(button, 0, r) ** 1.5
    : r <= 1 ? lerp(0.05, 0.5, ((r - button) / (1 - button)) ** 1.1) : lerp(0.5, 1.2, (r - 1) ** 1.2);
  const rows = long ? 20 : 16, rAt = (v: number) => v * 2;
  // Hem turned under, then up to the neck.
  m.sheet(long ? 46 : 34, rows + 1, (u, v) => {
    const j = Math.round(v * (rows + 1)), r = j ? rAt((j - 1) / rows) : 0, g = gap(r), w = g + u * (TAU - 2 * g), p = coat(r, w);
    // A few long folds: from the chest to the button, and across the small of the back.
    const y = p[1], fold = 0.0035 * Math.sin(w * 5 + y * 21 + who.seed * 9) * bell(y - 1.08, 0.12) + 0.003 * Math.sin(w * 3 - y * 30) * bell(y - 1.24, 0.08);
    p[0] *= 1 + fold / 0.15; p[2] *= 1 + fold / 0.11;
    if (!j) { p[0] *= 0.93; p[2] *= 0.93; p[1] += 0.012; }
    return p;
  }, { kind: top.cloth, part: BODY, tint: tuck(dye, cut), skin: skinOf, wrap: !top.open, uv: (u, v) => [u, Math.max(0, Math.round(v * (rows + 1)) - 1) / rows * 2 * (1.335 - top.hem)] });
  const along = (r0: number, r1: number, n: number, w: (r: number) => number, h: number): V3[] =>
    Array.from({ length: n + 1 }, (_, k) => { const r = lerp(r0, r1, k / n); return coat(r, w(r), h); });
  if (top.open) {
    m.sheet(24, 14, (u, v) => shirt(v * 2, u * TAU), { kind: top.cloth === WOOL ? COTTON : KNIT, tint: (p) => shade(under, 0.62 + 0.38 * ease(0.16, 0.02, Math.abs(p[0]))), skin: (p) => inTorso(p[1]), wrap: true });
    for (const s of [1, -1]) {
      // Lapel: rolls out of the front edge, widest at the notch.
      m.sheet(3, 9, (u, v) => {
        const r = lerp(button + 0.02, 1.62, v), wide = (0.03 + (who.woman ? 0.27 : 0.3) * Math.sin(Math.PI * clamp(v * 0.62 + 0.03, 0, 1)) ** 1.4) * (v > 0.86 ? 0.72 : 1);
        return coat(r, s * (gap(r) - 0.035 + u * wide), 0.004 + 0.012 * Math.sin(Math.PI * Math.min(1, u * 0.8 + 0.2)));
      }, { kind: top.cloth, tint: (_p, u) => shade(dye, 1.08 - 0.32 * bell(u, 0.16)), skin: skinOf, face: [s * 0.3, 0.2, 1] });
    }
    if (who.tie) {
      const silk = linear(who.tie);
      m.sheet(4, 10, (u, v) => {
        const r = lerp(0.12, 1.86, v), w = (v > 0.93 ? 0.11 : lerp(0.2, 0.085, v / 0.93)) * (r > 1 ? 1 + 0.9 * (r - 1) : 1), p = shirt(r, (u - 0.5) * 2 * w, 0.006 + (v > 0.9 ? 0.008 : 0) + 0.004 * Math.sin(u * Math.PI));
        return p;
      }, { kind: WOOL, tint: silk, skin: (p) => inTorso(p[1]), face: [0, 0, 1] });
    }
    // Shirt or tee collar: a stand, and for a shirt its two points.
    m.tube([[[0, 1.41, -0.008], 0.068, 0.068], [[0, 1.45, -0.012], 0.061, 0.062], [[0, 1.462, -0.014], 0.06, 0.061]], 16,
      { kind: COTTON, tint: under, skin: () => [[CHEST, 0.6], [NECK, 0.4]] });
    if (who.tie) for (const s of [1, -1]) m.sheet(1, 1, (u, v) => {
      const a: V3 = [s * 0.006, 1.446, 0.054], b: V3 = [s * 0.052, 1.462, 0.03], c: V3 = [s * 0.036, 1.392, 0.078], d: V3 = [s * 0.066, 1.428, 0.046];
      return [0, 1, 2].map((k) => lerp(lerp(a[k]!, b[k]!, u), lerp(c[k]!, d[k]!, u), v)) as V3;
    }, { kind: COTTON, tint: under, skin: only(CHEST), face: [0, 0, 1] });
  }
  if (top.cloth !== KNIT) {
    // Turned-down collar, from one lapel round the neck to the other.
    const w0 = top.open ? 0.95 : 0.12;
    m.sheet(18, 4, (u, v) => {
      const w = w0 + u * (TAU - 2 * w0), back = ease(0.4, -1, Math.cos(w)), stand = lerp(0.012, 0.034, back);
      const [x, y, z] = coat(2, w), k = [0, 0.35, 0.6, 0.85, 1][Math.round(v * 4)]!;
      const rise = stand * Math.sin(Math.PI * Math.min(1, k * 1.15)) - 0.026 * ease(0.5, 1, k), spread = 1 + (0.03 + 0.42 * k * k) * (0.8 + 0.2 * back);
      return [x * spread, y + rise, z * spread + 0.004];
    }, { kind: top.cloth, tint: (_p, _u, v) => shade(dye, 0.8 + 0.28 * v), skin: () => [[CHEST, 0.9], [NECK, 0.1]] });
  } else {
    // Ribbed neck.
    m.tube([[[0, 1.418, -0.01], 0.074, 0.074], [[0, 1.446, -0.013], 0.066, 0.067], [[0, 1.458, -0.014], 0.061, 0.062], [[0, 1.444, -0.012], 0.056, 0.057]], 18,
      { kind: KNIT, tint: shade(dye, 0.9), skin: () => [[CHEST, 0.75], [NECK, 0.25]], uv: (u) => [u, 9] });
  }
  if (top.hood) m.sheet(16, 6, (u, v) => {
    // A hood lying down the back.
    const w = Math.PI + (u - 0.5) * 3.9, f = v * Math.PI * 1.25, back = Math.max(0, -Math.cos(w)), r = 0.03 + 0.028 * back;
    return [Math.sin(w) * (0.083 + r * Math.sin(f)), 1.432 + 0.014 * back + r * 1.05 * Math.cos(f) - 0.03 * back * ease(1, 3.4, f), Math.cos(w) * (0.08 + r * 1.35 * Math.sin(f)) - 0.02];
  }, { kind: KNIT, tint: (_p, _u, v) => shade(dye, 1 - 0.35 * bell(v, 0.2)), skin: () => [[CHEST, 1]] });
  const horn = linear(top.cloth === COTTON && !top.double ? 0xb48a55 : 0x2a211b);
  const stud = (r: number, w: number) => m.ball(coat(r, w, 0.004), [0.0105, 0.0105, 0.005], 8, 4, { kind: LEATHER, tint: horn, skin: skinOf });
  if (top.double) for (const y of [0.92, 1.06, 1.2]) for (const s of [1, -1]) stud((y - top.hem) / (1.335 - top.hem), s * 0.42);
  else if (top.open && !who.belt) for (const y of long ? [0.98, 0.86] : [1.015, 0.925]) stud((y - top.hem) / (1.335 - top.hem), gap((y - top.hem) / (1.335 - top.hem)) + 0.07);
  if (!top.open && top.cloth !== KNIT) m.cord(along(0, 1.9, 14, () => 0.14, 0.0015), 0.002, 0.003, 4, { kind: top.cloth, tint: shade(dye, 0.55), skin: skinOf });
  // Pocket flaps, breast pocket.
  if (top.cloth !== KNIT) for (const s of [1, -1]) m.sheet(4, 2, (u, v) => {
    const y = lerp(long ? 0.9 : 0.93, long ? 0.86 : 0.892, v) - 0.012 * u;
    return coat((y - top.hem) / (1.335 - top.hem), s * lerp(0.62, 1.18, u), 0.003 + 0.004 * v);
  }, { kind: top.cloth, tint: (_p, _u, v) => shade(dye, 0.72 + 0.34 * v), skin: skinOf, face: [s, 0, 0.6] });
  if (who.belt) {
    const r = (1.045 - top.hem) / (1.335 - top.hem), h = 0.024 / (1.335 - top.hem);
    m.sheet(26, 3, (u, v) => coat(r + (v - 0.5) * 2 * h, u * TAU, 0.004 + 0.004 * Math.sin(Math.PI * v)), { kind: top.cloth, tint: shade(dye, 0.88), skin: skinOf, wrap: true });
    for (const [w, d] of [[0.16, 0.2], [0.3, 0.27]] as const) m.sheet(2, 6, (u, v) => coat(r - v * d / (1.335 - top.hem), w + (u - 0.5) * 0.19 - v * 0.06, 0.01 + 0.006 * Math.sin(v * 5)), { kind: top.cloth, tint: shade(dye, 0.95), skin: skinOf, face: [0.2, 0, 1] });
    m.ball(coat(r, 0.2, 0.008), [0.028, 0.03, 0.013], 10, 6, { kind: top.cloth, tint: shade(dye, 0.9), skin: skinOf });
  }

  // Sleeves: a rounded crown, a soft elbow, creases inside it, a cuff showing the shirt.
  const full = top.loose + (who.woman ? 0 : 0.006), sleeve: ReadonlyArray<readonly [number, number]> =
    [[1.404, 0.008], [1.4, 0.03], [1.386, 0.048], [1.357, 0.058], [1.31, 0.06], [1.25, 0.056], [1.19, 0.053], [1.145, 0.051], [1.115, 0.051], [1.085, 0.05], [1.05, 0.049], [0.99, 0.046], [0.93, 0.042], [0.878, 0.039], [0.88, 0.032]];
  for (const i of [0, 1]) {
    const s = i ? -1 : 1, n = sleeve.length - 1, X = (y: number) => s * (cut.shoulder - 0.012 * ease(1.34, 1.4, y) + 0.012 * ease(1.4, 1.1, y) + (top.loose + 0.004) * 0.7);
    m.sheet(12, n, (u, v) => {
      const k = Math.round(v * n), [y, r0] = sleeve[k]!, w = u * TAU, r = r0 + (k > 1 ? full * 0.55 : 0) * (top.cloth === KNIT && k > n - 3 ? 0.1 : 1);
      const crease = 0.0045 * bell(y - ELBOW_Y, 0.1) * Math.sin(y * 150 + who.seed * 7 + Math.sin(w) * 2) * (0.6 + 0.4 * Math.cos(w)) + 0.003 * bell(y - 0.92, 0.05) * Math.sin(y * 190 + w);
      return [X(y) + Math.sin(w) * (r * 0.94 + crease), y - (k < 3 ? 0.012 * Math.sin(w) * s : 0), -0.01 + 0.012 * ease(1.1, 0.86, y) + Math.cos(w) * (r * 1.06 + crease)];
    }, { kind: top.cloth, part: SLEEVE, wrap: true, skin: (p) => inArm(i, p[1]),
      tint: (p) => shade(dye, (1 - 0.34 * bell(p[1] - 1.26, 0.12) * ease(0, 0.045, X(p[1]) * s - p[0] * s)) * (1 - 0.18 * bell(p[1] - 1.382, 0.013))),
      uv: (u, v) => [u, top.cloth === KNIT && v > 0.86 ? 9 : v] });
    if (who.tie) m.tube([[[X(0.88), 0.885, 0.002], 0.036, 0.038], [[X(0.86), 0.862, 0.002], 0.0345, 0.037], [[X(0.86), 0.864, 0.002], 0.028, 0.03]], 12, { kind: COTTON, tint: under, skin: (p) => inArm(i, p[1]) });
  }

  // Trousers, or a skirt over tights.
  const cloth = linear(bottom.tint);
  if (bottom.kind === "skirt") {
    const skirt = bodice(cut, bottom.hem, 0.008, 0.06), p0 = (v: number) => -0.02 * ease(top.hem - 0.05, top.hem + 0.03, lerp(bottom.hem, 1.335, v));
    // Gathers of uneven width that open towards the hem.
    const gather = (u: number) => Math.sin(u * TAU * 9 + 1.5 * Math.sin(u * TAU * 2 + who.seed * 9) + 0.7 * Math.sin(u * TAU * 5));
    m.sheet(58, 13, (u, v) => {
      const p = skirt(Math.min(0.92, v), u * TAU, p0(v)), k = ease(0.95, bottom.hem, p[1]), pleat = 1.01 + 0.052 * k * gather(u);
      if (!v) return [p[0] * 0.96 * pleat, p[1] + 0.008, p[2] * 0.96 * pleat];
      return [p[0] * pleat, p[1], p[2] * pleat];
    }, { kind: bottom.cloth, part: BODY, tint: (_p, u, v) => shade(cloth, 0.86 + 0.17 * gather(u) * (1 - v)), skin: (p) => hung(...p), wrap: true, uv: (u, v) => [u, v * (1.335 - bottom.hem)] });
  } else {
    m.sheet(16, 6, (u, v) => {
      const y = lerp(1.05, 0.8, v), w = u * TAU, k = v > 0.99 ? 0.12 : 1 - 0.12 * ease(0.6, 1, v);
      return [Math.sin(w) * (cut.rx(Math.max(0.8, y)) + 0.002) * k, y, Math.cos(w) * (cut.rz(Math.max(0.8, y)) + 0.002) * k + cut.cz(Math.max(0.8, y))];
    }, { kind: bottom.cloth, tint: (_p, _u, v) => shade(cloth, 1 - 0.35 * v), skin: () => [[PELVIS, 1]], wrap: true });
  }
  const bare = bottom.kind === "skirt", leg = legOf(who);
  const hose = linear(who.legs ?? 0), foot = bare ? 0.1 : bottom.hem;
  const ys = [foot + 0.01, foot, foot + 0.035, foot + 0.075, 0.24, 0.33, 0.405, 0.445, 0.475, 0.505, 0.55, 0.65, 0.76, 0.86, 0.95];
  for (const i of [0, 1]) {
    const s = i ? -1 : 1;
    m.sheet(14, ys.length - 1, (u, v) => {
      const k = Math.round(v * (ys.length - 1)), y = ys[k]!, w = u * TAU, sx = Math.sin(w), cz = Math.cos(w), r = leg(y) * (k ? 1 : 0.86);
      const press = bare ? 0 : 0.0045 * Math.abs(cz) ** 6 * ease(0.95, 0.7, y);
      const slump = bare ? 0 : 0.0045 * bell(y - foot - 0.05, 0.07) * Math.sin(y * 170 + sx * 2 + who.seed * 5) + 0.004 * bell(y - KNEE_Y, 0.07) * Math.sin(y * 120 + sx * 3) * (0.6 - 0.4 * cz);
      const calf = -0.012 * bell(y - 0.31, 0.12), inner = Math.min(r, cut.hip * 0.985);
      return [s * cut.hip + (sx * s < 0 ? sx * inner : sx * r) + sx * slump, y, calf - 0.004 + cz * (r * 1.06 + press + slump)];
    }, { kind: bare ? COTTON : bottom.cloth, part: bare ? 0 : LEG, tint: (p) => shade(bare ? hose : cloth, (1 - 0.3 * ease(0.03, -0.05, (p[0] - s * cut.hip) * s) * ease(0.5, 0.85, p[1])) * (bare ? 1 - 0.45 * ease(bottom.hem - 0.08, bottom.hem + 0.06, p[1]) : 1)), skin: (p) => inLeg(i, p[1]), wrap: true });
    shoe(m, who, cut, i);
  }
}

function shoe(m: Sewing, who: Person, cut: Cut, i: number): void {
  const s = i ? -1 : 1, x = s * cut.hip, hide = linear(who.shoeTint), foot = THIGH[i]! + 2, k = who.woman ? 0.92 : 1;
  const skin = (p: V3): Skin => { const t = ease(BALL_Z - 0.03, BALL_Z + 0.01, p[2]); return [[foot, 1 - t], [foot + 1, t]]; };
  const sport = who.shoe === "sneaker", pointed = who.shoe === "pump", sole = sport ? 0.026 : 0.014;
  const half = curve([[-0.07, 0.022], [-0.055, 0.031], [-0.02, 0.034], [0.04, 0.036], [0.1, 0.046], [0.15, 0.041], [0.185, pointed ? 0.02 : 0.028], [0.2, 0.006]]);
  const height = curve([[-0.07, 0.05], [-0.05, 0.075], [0.0, 0.078], [0.035, 0.07], [0.08, 0.052], [0.13, 0.039], [0.18, 0.032], [0.2, 0.02]]);
  const bend = (z: number) => s * 0.012 * ease(0.02, 0.17, z);
  // Upper: a loft from heel to toe with a domed top, open under the trouser.
  const zs = [-0.0701, -0.07, -0.062, -0.045, -0.015, 0.02, 0.055, 0.09, 0.125, 0.155, 0.18, 0.195, 0.2];
  m.sheet(10, zs.length - 1, (u, v) => {
    const z = zs[Math.round(v * (zs.length - 1))]!, w = (u - 0.5) * Math.PI * 1.06, h = half(z) * k * (v ? 1 : 0.1), top = (v ? height(z) : 0.016) * (who.shoe === "boot" ? 1.12 : 1);
    return [x - bend(z) + Math.sin(w) * h, sole * 0.7 + Math.max(0, Math.cos(w)) ** 0.62 * (top - sole * 0.7), z * k];
  }, { kind: sport ? COTTON : LEATHER, tint: (p) => shade(hide, 1 - 0.3 * ease(0.03, 0.012, p[1])), skin, face: [0, 1, 0] });
  // Sole and welt.
  const outline = (w: number): [number, number] => {
    const c = Math.cos(w), z = 0.066 + 0.138 * Math.sign(c) * Math.abs(c) ** 0.82;
    return [Math.sign(Math.sin(w)) * (half(clamp(z, -0.069, 0.196)) * k + 0.003) * Math.min(1, Math.abs(Math.sin(w)) * 2.4), z];
  };
  const slab = linear(sport ? 0xe9e5da : 0x1b1613);
  m.sheet(18, 3, (u, v) => {
    const [px, z] = outline(u * TAU), j = Math.round(v * 3), toe = 0.006 * ease(0.15, 0.2, z);
    return [x - bend(z) + px * (j === 3 ? 0 : 1), j === 0 ? sole + toe : toe + (j === 1 ? 0.002 : 0), j === 3 ? 0.06 : z * k];
  }, { kind: LEATHER, tint: slab, skin, wrap: true });
  if (who.shoe === "boot" && who.bottom.kind === "skirt") m.tube([[[x, 0.06, -0.012], 0.04, 0.046], [[x, 0.12, -0.012], 0.041, 0.045], [[x, 0.19, -0.014], 0.047, 0.05], [[x, 0.2, -0.014], 0.047, 0.05], [[x, 0.195, -0.014], 0.036, 0.038]], 12,
    { kind: LEATHER, tint: hide, skin: (p) => inLeg(i, Math.min(p[1] + 0.02, 0.2)) });
  if (sport) for (let j = 0; j < 4; j++) {
    const z = 0.045 + j * 0.018, y = height(z) + 0.002;
    m.cord([[x - bend(z) - 0.02 * k, y - 0.009, z * k], [x - bend(z), y + 0.001, z * k + 0.003], [x - bend(z) + 0.02 * k, y - 0.009, z * k]], 0.0025, 0.0032, 4, { kind: COTTON, tint: linear(0xe4e0d6), skin });
  }
}

/** Skin as it is dyed: a little less orange than the swatch, since the passage's own light is warm. */
const fleshOf = (who: Person): V3 => {
  const c = linear(who.skin), g = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
  return [lerp(c[0], g, 0.1), lerp(c[1], g, 0.06), lerp(c[2], g, 0.16)];
};

/**
 * Hands are modelled in their own frame, metres on a man's hand: p out of the palm, d from the wrist to the fingertips,
 * t across to the thumb's side. The arm hangs with the palm to the thigh and the thumb forward.
 */
type Grip = "relax" | "open" | "grip" | "phone" | "strap" | "pocket" | "point";
/** bend: at the knuckle, the middle and the last joint, and sideways, from the forefinger to the little one. thumb: its knuckle, joint and tip; nail: which way its back faces. */
interface Grasp { bend: ReadonlyArray<readonly [number, number, number, number]>; thumb: readonly [V3, V3, V3]; nail: V3 }
const GRASPS: Record<Grip, Grasp> = {
  // The arc of a hand at rest deepens finger by finger.
  relax: { bend: [[0.2, 0.36, 0.2, 0.05], [0.3, 0.46, 0.26, 0.01], [0.38, 0.55, 0.3, -0.03], [0.44, 0.58, 0.32, -0.09]], thumb: [[0.012, 0.052, 0.04], [0.017, 0.08, 0.046], [0.021, 0.106, 0.041]], nail: [-0.4, -0.1, 0.9] },
  open: { bend: [[0.02, 0.2, 0.12, 0.13], [0.1, 0.26, 0.16, 0.03], [0.17, 0.32, 0.2, -0.07], [0.2, 0.34, 0.2, -0.19]], thumb: [[0.007, 0.05, 0.045], [0.01, 0.075, 0.061], [0.013, 0.098, 0.07]], nail: [-0.5, -0.3, 0.8] },
  // Hooked round a bar that lies across the fingers (BAR): each bend was solved for touching it.
  grip: { bend: [[0.3, 1.65, 0.8, 0], [0.42, 1.78, 0.9, 0], [0.38, 1.75, 0.88, 0], [0.25, 0.8, 1.25, -0.02]], thumb: [[0.021, 0.05, 0.038], [0.043, 0.072, 0.036], [0.061, 0.092, 0.022]], nail: [0.6, -0.1, 0.75] },
  // Behind the phone, their ends round its far edge; the thumb over the glass (PHONE).
  phone: { bend: [[0.05, 0.08, 0.14, 0.03], [0.04, 0.36, 1.0, 0], [0.02, 0.92, 1.25, -0.01], [0.08, 0.85, 1.25, -0.04]], thumb: [[0.014, 0.051, 0.04], [0.034, 0.08, 0.041], [0.0355, 0.101, 0.023]], nail: [0.85, -0.1, 0.5] },
  strap: { bend: [[0.34, 0.62, 0.3, 0.03], [0.4, 0.72, 0.36, 0], [0.46, 0.78, 0.4, -0.02], [0.5, 0.8, 0.4, -0.06]], thumb: [[0.017, 0.05, 0.039], [0.033, 0.074, 0.041], [0.047, 0.094, 0.034]], nail: [0.2, -0.3, 0.92] },
  pocket: { bend: [[0.75, 1.1, 0.5, 0], [0.8, 1.15, 0.55, 0], [0.85, 1.2, 0.55, 0], [0.9, 1.2, 0.55, -0.03]], thumb: [[0.017, 0.05, 0.039], [0.03, 0.076, 0.038], [0.042, 0.097, 0.028]], nail: [0.2, -0.3, 0.92] },
  point: { bend: [[0.08, 0.14, 0.1, 0.03], [0.62, 1.1, 0.55, 0], [0.78, 1.25, 0.6, 0], [0.85, 1.25, 0.6, -0.03]], thumb: [[0.018, 0.052, 0.038], [0.036, 0.076, 0.035], [0.049, 0.094, 0.02]], nail: [0.6, -0.1, 0.75] },
};
/** Where a held handle crosses the fingers, and where the phone's middle lies on them: p, d, t. The phone leans LEAN off the line of the fingers, towards the thumb. */
const BAR: V3 = [0.027, 0.1, 0], PHONE: V3 = [0.021, 0.098, 0.012], LEAN = 0.733, PHONE_WIDTH = 0.072;
const handScale = (who: Person) => who.woman ? 0.9 : 1;
/** Rows along a finger, closer together towards its round end; its thickness there, and the thumb's in metres. */
const JOINTED = [0, 0.1, 0.2, 0.3, 0.39, 0.47, 0.55, 0.64, 0.72, 0.79, 0.86, 0.92, 0.965, 0.99, 1];
const FINGER = curve([[0, 1.04], [0.14, 1], [0.3, 0.91], [0.47, 0.99], [0.6, 0.86], [0.74, 0.9], [0.85, 0.86], [0.92, 0.74], [0.965, 0.54], [0.99, 0.28], [1, 0.04]]);
const THUMB = curve([[0, 0.0145], [0.2, 0.0138], [0.38, 0.0114], [0.55, 0.0094], [0.72, 0.0101], [0.85, 0.0097], [0.93, 0.008], [0.97, 0.0055], [0.992, 0.0028], [1, 0.0004]]);
/** Across the palm, from the wrist to the knuckle, the three bones, half a finger's breadth. */
const FINGERS: ReadonlyArray<readonly [number, number, V3, number]> = [
  [0.0275, 0.082, [0.04, 0.024, 0.021], 0.0088], [0.0095, 0.088, [0.044, 0.027, 0.022], 0.009], [-0.0085, 0.085, [0.041, 0.026, 0.021], 0.0085], [-0.0255, 0.076, [0.032, 0.019, 0.019], 0.0075],
];
const PALM = [-0.055, -0.03, -0.008, 0.012, 0.03, 0.046, 0.06, 0.072, 0.082, 0.09, 0.097, 0.1015];
const palmHalf = curve([[-0.055, 0.029], [-0.008, 0.0265], [0.012, 0.0285], [0.035, 0.034], [0.06, 0.0375], [0.084, 0.0385], [0.097, 0.0355], [0.1015, 0.03]]);
const palmBack = curve([[-0.055, 0.023], [-0.008, 0.0185], [0.03, 0.0145], [0.06, 0.0115], [0.085, 0.0092], [0.097, 0.0072], [0.1015, 0.002]]);
const palmFront = curve([[-0.055, 0.022], [-0.008, 0.0175], [0.03, 0.0135], [0.06, 0.0115], [0.085, 0.0112], [0.097, 0.0092], [0.1015, 0.002]]);
const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const across = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** One hand in one shape: wrist and palm, four fingers, a thumb and the web to it, nails. Every shape has the same points in the same order. */
function handIn(m: Sewing, who: Person, cut: Cut, i: number, grasp: Grasp): void {
  const s = i ? -1 : 1, x = s * (cut.shoulder + 0.014 + who.top.loose * 0.6), k = handScale(who), fine = who.woman ? 0.93 : 1, flesh = fleshOf(who), skin = only(ARM[i]! + 2);
  // Let the pads flatten against the rigid rim. The phone keeps its size even on smaller hands.
  const at = ([p, d, t]: V3): V3 => {
    if (grasp === GRASPS.phone) {
      const e = Math.sin(LEAN), c = Math.cos(LEAN), side = ((d - PHONE[1]) * e - (t - PHONE[2]) * c) * k;
      const depth = (p - PHONE[0]) * k, edge = Math.abs(side);
      const pressure = ease(0.024, 0.031, edge) * ease(0.0085, 0.004, Math.abs(depth));
      const pad = pressure * Math.sign(side) * Math.max(0, PHONE_WIDTH / 2 - edge) / k;
      d += pad * e;
      t -= pad * c;
    }
    return [x - s * p * k, WRIST_Y - d * k, t * k];
  };
  const dyed = (dark: number, red: number): V3 => [flesh[0] * dark ** 0.85 * (1 + 0.25 * red), flesh[1] * dark * (1 - red), flesh[2] * dark ** 1.08 * (1 - 0.9 * red)];
  // The palm is hollow along its length and drops to the little finger's side.
  const arch = (d: number, t: number) => 0.003 * ease(-0.004, -0.034, t) * ease(0.03, 0.08, d);
  const knuckles = (d: number, t: number) => FINGERS.reduce((a, [ft, fd]) => a + bell(t - ft, 0.0052) * bell(d - fd, 0.0075), 0);
  const n = PALM.length - 1;
  m.sheet(20, n, (u, v) => {
    const d = PALM[Math.round(v * n)]!, w = u * TAU, c = Math.cos(w), q = Math.sin(w), t = palmHalf(d) * Math.sign(c) * Math.abs(c) ** 0.8, h = Math.abs(q) ** 0.8;
    const p = q > 0 ? h * palmFront(d) + q * (0.0085 * bell(d - 0.04, 0.024) * bell(t - 0.02, 0.013) + 0.0045 * bell(d - 0.042, 0.03) * bell(t + 0.024, 0.011) + 0.0018 * bell(d - 0.084, 0.008) - 0.0035 * bell(t - 0.002, 0.011) * bell(d - 0.055, 0.024))
      : -h * palmBack(d) + q * 0.0028 * knuckles(d, t);
    return at([p + arch(d, t), d, t]);
  }, { kind: SKIN, wrap: true, skin: (p) => inArm(i, p[1]), tint: (_p, u, v) => {
    const d = PALM[Math.round(v * n)]!, q = Math.sin(u * TAU), t = palmHalf(d) * Math.cos(u * TAU);
    return q > 0 ? dyed(1 - 0.1 * q * bell(t, 0.014) * bell(d - 0.055, 0.025), 0.05 * q * ease(0, 0.03, d)) : dyed(1 - 0.05 * ease(0.09, 0.1, d), 0.07 * knuckles(d, t));
  } });

  /** A finger from its frame at q (0 the knuckle, 1 the tip): the middle line, sideways, and out of its back. */
  const limb = (frame: (q: number) => readonly [V3, V3, V3], half: (q: number) => number, joints: readonly number[], nail: readonly [number, number]) => {
    const off = ([c, S, O]: readonly [V3, V3, V3], a: number, b: number) => at([c[0] + S[0] * a + O[0] * b, c[1] + S[1] * a + O[1] * b, c[2] + S[2] * a + O[2] * b]);
    const last = JOINTED.length - 1, joint = (q: number, w: number) => joints.reduce((a, j) => a + bell(q - j, w), 0);
    m.sheet(10, last, (u, v) => {
      const q = JOINTED[Math.round(v * last)]!, w = u * TAU, up = Math.sin(w), r = half(q), knob = joint(q, 0.06);
      return off(frame(q), Math.cos(w) * r, up * r * (up > 0 ? 0.9 + 0.08 * knob : 0.98 - 0.07 * knob));
    }, { kind: SKIN, part: THIN, wrap: true, skin, tint: (_p, u, v) => {
      const q = JOINTED[Math.round(v * last)]!, up = Math.sin(u * TAU), back = Math.max(0, up), pad = Math.max(0, -up), j = joint(q, 0.045);
      return dyed(1 - 0.2 * Math.abs(Math.cos(u * TAU)) * ease(0.42, 0.05, q) - 0.1 * pad * j, 0.08 * j * back + 0.08 * ease(0.72, 1, q) + 0.04 * pad);
    } });
    // A nail lies in the finger's own curve, hardly proud of it.
    const O = frame(nail[0])[2], r0 = half(nail[0]);
    m.sheet(4, 3, (u, v) => {
      const a = (u - 0.5) * 1.9;
      return off(frame(lerp(nail[0], nail[1], v)), Math.sin(a) * r0 * 0.95 * (1 - 0.1 * v), Math.cos(a) * r0 * 0.9 * (1 - 0.2 * v * v) + 0.0004);
    }, { kind: SKIN, part: NAIL, skin, face: [-s * O[0], -O[1], O[2]], tint: (_p, u, v) => {
      const edge = 1 - 0.1 * Math.abs(u * 2 - 1) ** 3, pale = v > 0.9 ? 0.05 : 0.02;
      return [flesh[0] * 0.98 * edge + pale, flesh[1] * 0.9 * edge + pale, flesh[2] * 0.92 * edge + pale];
    } });
  };

  FINGERS.forEach(([t0, d0, bones, r], f) => {
    // Bends are spread over each joint, so the finger curves instead of breaking.
    const [a0, a1, a2, splay] = grasp.bend[f]!, total = bones[0] + bones[1] + bones[2], N = 60, c = Math.cos(splay), e = Math.sin(splay), way: V3[] = [], turn: number[] = [];
    let p = 0.001 + arch(d0, t0), d = d0, t = t0;
    for (let j = 0; j <= N; j++) {
      const l = total * j / N, a = a0 + a1 * ease(bones[0] - 0.007, bones[0] + 0.007, l) + a2 * ease(bones[0] + bones[1] - 0.006, bones[0] + bones[1] + 0.006, l), h = total / N;
      way.push([p, d, t]); turn.push(a);
      p += Math.sin(a) * h; d += Math.cos(a) * c * h; t += Math.cos(a) * e * h;
    }
    limb((q) => { const j = Math.round(q * N), a = turn[j]!; return [way[j]!, [0, -e, c], [-Math.cos(a), Math.sin(a) * c, Math.sin(a) * e]]; },
      (q) => FINGER(q) * r * fine, [bones[0] / total, (bones[0] + bones[1]) / total], [1 - 0.0145 / total, 1 - 0.0045 / total]);
  });

  const [T1, T2, T3] = grasp.thumb, line = [0, 1, 2].map((j) => curve([[0, [0.004, 0.018, 0.019][j]!], [0.38, T1[j]!], [0.72, T2[j]!], [1, T3[j]!]])), thumb = (q: number): V3 => [line[0]!(q), line[1]!(q), line[2]!(q)];
  limb((q) => {
    const a = thumb(Math.max(0, q - 0.04)), b = thumb(Math.min(1, q + 0.04)), D = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), o = grasp.nail, k1 = o[0] * D[0] + o[1] * D[1] + o[2] * D[2];
    const O = unit([o[0] - D[0] * k1, o[1] - D[1] * k1, o[2] - D[2] * k1]);
    return [thumb(q), across(D, O), O];
  }, (q) => THUMB(q) * fine, [0.38, 0.71], [0.84, 0.955]);
  // The web: a fold of skin from the thumb's knuckle to the forefinger's, thinner and more hollow towards its edge.
  m.sheet(10, 5, (u, v) => {
    const a = thumb(v * 0.48), d = lerp(0.024, 0.08, v), b: V3 = [0.001, d, 0.032], w = u * TAU, c = Math.cos(w), q = Math.sin(w), h = lerp(0.011, 0.0022, v);
    return at([(a[0] + b[0]) / 2 + (a[0] - b[0]) / 2 * c + q * h, (a[1] + b[1]) / 2 + (a[1] - b[1]) / 2 * c - 0.012 * v * q * q, (a[2] + b[2]) / 2 + (a[2] - b[2]) / 2 * c]);
  }, { kind: SKIN, wrap: true, skin, tint: (_p, _u, v) => dyed(1 - 0.08 * v, 0.03) });
}

/** A hand as it mostly is, and what it changes to when its owner's `knack` says so. */
function hand(m: Sewing, who: Person, cut: Cut, i: number, rest: Grip, other: Grip | null): void {
  const first = m.pos.length;
  handIn(m, who, cut, i, GRASPS[rest]);
  if (!other) return;
  const b = new Sewing();
  handIn(b, who, cut, i, GRASPS[other]);
  for (let j = 0; j < b.pos.length; j++) { m.regrip[first + j] = b.pos[j]! - m.pos[first + j]!; m.regripN[first + j] = b.nrm[j]! - m.nrm[first + j]!; }
}

/** The skull's surface in direction (a: from the face round to the left ear, f: from the crown), relative to its centre. flat: before this face's own proportions, where the shader paints. */
function visage(woman: boolean, own: Build, a: number, f: number, features = true, flat = false): V3 {
  const dx = Math.sin(f) * Math.sin(a), dy = Math.cos(f), dz = Math.sin(f) * Math.cos(a), low = Math.max(0, -dy), front = ease(-0.1, 0.75, dz);
  let x = dx * (0.0735 - (woman ? 0.002 : 0)) * (1 - (woman ? 0.4 : 0.31) * low ** 1.7), y = dy * (dy < 0 ? 0.113 : 0.111), z = dz * (dz > 0 ? 0.088 : 0.1);
  // Cheekbones, a flatter brow and temples, the jaw's underside running back to the neck, an occiput.
  x *= 1 + 0.035 * bell(dy + 0.12, 0.25) * front - 0.02 * bell(dy - 0.45, 0.3) * front;
  z *= dz > 0 ? 1 - 0.06 * bell(dy - 0.75, 0.3) + 0.1 * bell(dy + 0.72, 0.22) - 0.03 * low : 1 - 0.34 * low ** 1.2 + 0.04 * bell(dy - 0.15, 0.4);
  const fit = (): V3 => {
    if (flat) return [x, y, z];
    const wide = own.w * (1 + own.jaw * bell(y + 0.068, 0.027) + own.plump * bell(y + 0.042, 0.024) + own.cheek * bell(y + 0.017, 0.02));
    return [x * wide, y < 0 ? y * own.long : y, z + front * 0.001 * (own.chin * bell(y + 0.086, 0.017) + own.brow * bell(y - 0.024, 0.012))];
  };
  if (!features || dz < 0.2) return fit();
  const ax = Math.abs(x), g = (cx: number, cy: number, wx: number, wy: number) => Math.exp(-(((ax - cx) / wx) ** 2) - ((y - cy) / wy) ** 2);
  // The nose: a narrow bridge that broadens to the tip, its ball, a wing each side, and a step back to the lip.
  const t = clamp((0.012 - y) / 0.044, 0, 1), on = ease(0.026, 0.004, y) * ease(-0.0415, -0.0345, y);
  z += on * own.nose * lerp(0.0045, woman ? 0.0165 : 0.019, t ** 1.35) * bell(x, lerp(0.0068, 0.0043 + 0.0043 * own.wing, t));
  z += 0.0026 * own.nose * g(0, -0.0287, 0.0075, 0.006) + 0.0062 * g(0.0122 * own.wing, -0.0312, 0.0048, 0.0052) - 0.0012 * g(0.0185 * own.wing, -0.029, 0.0035, 0.008);
  // The socket, and in it the round of the eye under its lids; deepest beside the bridge. A fuller fold above, a softer one below.
  z += -0.0078 * own.deep * g(0.03, 0.0045, 0.0175, 0.0115) + 0.0058 * g(0.0312, 0.0018, 0.0125, 0.0082) - 0.002 * own.deep * g(0.0152, 0.0045, 0.0045, 0.007);
  z += 0.0011 * g(0.0325, 0.0125, 0.013, 0.0036) + 0.0009 * g(0.031, -0.0085, 0.011, 0.003) + (woman ? 0.0014 : 0.0028) * g(0.026, 0.0215, 0.02, 0.006);
  z += 0.0042 * g(0.036, -0.024, 0.017, 0.015) - 0.0022 * g(0.03, -0.05, 0.011, 0.016);
  // The mouth stands on the round of the teeth: two lips, the lower fuller, drawn in at the corners and under the lower one.
  z += 0.0032 * g(0, -0.052, 0.024, 0.017) + own.lips * (0.0027 * g(0.0045, -0.0492, 0.0108, 0.0033) + 0.0036 * g(0, -0.0592, 0.0118, 0.004)) - 0.002 * g(0, -0.0539, 0.019, 0.0018);
  z += -0.0022 * g(0.0245, -0.0532, 0.0044, 0.005) - 0.0007 * g(0, -0.0428, 0.0028, 0.005) - 0.0029 * g(0, -0.0688, 0.0145, 0.0046);
  z += (woman ? 0.0034 : 0.005) * g(0, -0.087, 0.015, 0.012);
  // Hollow beside the mouth, where the cheek ends.
  z -= 0.0014 * g(0.0295, -0.05, 0.006, 0.013);
  return fit();
}

function head(m: Sewing, who: Person): void {
  const flesh = fleshOf(who), skin = only(HEAD), w = who.woman, own = BUILDS[m.who]!;
  const lifted = (p: V3): V3 => [p[0], p[1] + FACE_Y, p[2] + FACE_Z];
  // Most columns and rows go to the face, some 2.5 mm apart there: enough for lids, wings and lips to be shapes.
  const turn = (u: number) => { const x = u * 2 - 1; return Math.PI * (0.34 * x + 0.66 * x ** 3); };
  const down = curve([[0, 0], [0.09, 0.7], [0.17, 1.2], [0.5, 1.74], [0.84, 2.3], [1, Math.PI]]);
  m.sheet(72, 64, (u, v) => lifted(visage(w, own, turn(u), down(v))), { kind: FACE, tint: flesh, skin, wrap: true,
    uv: (u, v) => { const p = visage(w, own, turn(u), down(v), true, true); return [p[0] * 1000, p[1] * 1000]; } });
  m.tube([[[0, 1.395, -0.014], 0.066, 0.06], [[0, 1.43, -0.012], w ? 0.05 : 0.057, w ? 0.051 : 0.057], [[0, 1.47, -0.005], w ? 0.047 : 0.055, w ? 0.05 : 0.057], [[0, 1.51, 0.002], w ? 0.05 : 0.058, 0.057], [[0, 1.545, 0.004], 0.054, 0.058]], 16,
    { kind: SKIN, tint: (p) => {
      // In the jaw's shadow skin goes redder, not grey.
      const k = (0.6 + 0.36 * ease(1.505, 1.435, p[1])) * (1 + 0.07 * bell(Math.abs(p[0]) - 0.026 - 0.25 * (p[1] - 1.42), 0.009) * ease(0.01, 0.03, p[2]));
      return [flesh[0] * k ** 0.82, flesh[1] * k, flesh[2] * k ** 1.1];
    }, skin: (p) => { const h = ease(1.46, 1.53, p[1]), n = ease(1.4, 1.45, p[1]); return [[CHEST, 1 - n], [NECK, n * (1 - h)], [HEAD, n * h]]; } });
  if (who.hair !== "bob" && who.hair !== "long") for (const s of [1, -1]) {
    // An ear: joined to the cheek in front, open behind. From the edge in: the rolled rim, the groove, the inner fold, the bowl.
    m.sheet(18, 8, (u, v) => {
      const a = u * TAU, j = Math.round(v * 8), r = [0.9, 1, 0.93, 0.8, 0.64, 0.5, 0.36, 0.18, 0][j]!, c = Math.cos(a), d = Math.sin(a), front = ease(0.05, 0.95, d);
      const out = [-0.004, 0.0085, 0.0135, 0.0105, 0.0122, 0.0085, 0.003, 0.001, 0.0005][j]! * (1 - 0.72 * front) + (j > 3 && j < 7 ? 0.0045 * bell(c + 0.15, 0.3) * front : 0);
      const y = c * 0.031 * r, z = d * (0.0165 + 0.0035 * c) * r;
      return lifted([s * (0.0685 * own.w + out + 0.004 * ease(0.01, -0.016, z)), y - 0.007, z - 0.012 - 0.18 * y]);
    }, { kind: SKIN, part: THIN, skin, face: [s, 0, 0], tint: (_p, u, v) => {
      const k = [0.8, 1, 1, 0.84, 0.97, 0.8, 0.6, 0.5, 0.48][Math.round(v * 8)]!, red = 0.1 + 0.05 * ease(0, -1, Math.cos(u * TAU));
      return [flesh[0] * k ** 0.8, flesh[1] * k * (1 - red), flesh[2] * k * (1 - red)];
    } });
  }

  if (who.mask) m.sheet(14, 8, (u, v) => {
    // Pleated mask: over the nose, under the chin, in to the ears.
    const x = u * 2 - 1, y = lerp(-0.012, -0.099, v), a = x * 1.12, f = Math.acos(clamp(y / 0.113, -0.96, 1)), p = visage(w, own, a, f), side = Math.abs(x) ** 3;
    const air = 0.006 + 0.007 * (1 - side) * Math.sin(Math.PI * clamp(v * 0.9 + 0.08, 0, 1)) + 0.0013 * Math.sin(v * 26) * (1 - side);
    const bridge = 0.0165 * bell(x, 0.17) * ease(0.5, 0.05, v) * 0.35;
    return lifted([p[0] * 1.03, p[1] - 0.006 * side * (v - 0.5), Math.max(p[2], lerp(0.062, 0.084, 1 - x * x)) + air + bridge]);
  }, { kind: PAPER, tint: (_p, u) => shade(linear(0xf1f3f3), 0.94 + 0.06 * Math.sin(u * 3)), skin, face: [0, 0, 1] });
  if (who.mask) for (const s of [1, -1]) for (const y of [-0.024, -0.084]) m.cord([lifted([s * 0.06, y, 0.052]), lifted([s * 0.074, y * 0.7, 0.02]), lifted([s * 0.077, -0.006 + (y < -0.05 ? -0.026 : 0.022), -0.008])], 0.0011, 0.0011, 4, { kind: COTTON, tint: linear(0xe8eaea), skin });
  if (who.glasses) {
    const frame = { kind: LEATHER, tint: linear(0x1c1917), skin };
    for (const s of [1, -1]) {
      m.cord(Array.from({ length: 17 }, (_, k): V3 => {
        const a = k / 16 * TAU, c = Math.cos(a), d = Math.sin(a), x = 0.0318 + 0.0215 * Math.sign(c) * Math.abs(c) ** 0.7;
        return lifted([s * x, -0.001 + 0.0155 * Math.sign(d) * Math.abs(d) ** 0.75, 0.0925 - 5 * x * x]);
      }), 0.0014, 0.0016, 5, frame);
      m.cord([lifted([s * 0.053, 0.006, 0.0785]), lifted([s * 0.0735, 0.006, 0.055]), lifted([s * 0.0765, 0.005, 0]), lifted([s * 0.0765, -0.004, -0.017])], 0.0014, 0.002, 4, frame);
    }
    m.cord([lifted([-0.0105, 0.004, 0.0925]), lifted([0, 0.0065, 0.097]), lifted([0.0105, 0.004, 0.0925])], 0.0013, 0.0016, 4, frame);
  }
  hairdo(m, who, lifted);
}

/** Hair as one combed surface: from the crown to a hairline, and for longer cuts on down past it as a curtain. */
function hairdo(m: Sewing, who: Person, lifted: (p: V3) => V3): void {
  const own = BUILDS[m.who]!, style = who.hair, ink = linear(who.hairTint), short = style === "crop" || style === "parted", tied = style === "tail" || style === "bun", loose = style === "bob" || style === "long";
  const seed = who.seed * 40, part = style === "parted" ? 0.55 : style === "long" ? -0.25 : style === "bob" ? 0.35 : 0.1;
  // Height of the hair's edge round the head: forehead, temple, in front of the ear, nape.
  const line = short ? curve([[0, 0.066], [0.5, 0.062], [0.85, 0.046], [1.12, 0.016], [1.3, -0.016], [1.5, 0.018], [1.85, 0.0], [2.2, -0.048], [Math.PI, -0.07]])
    : tied ? curve([[0, 0.071], [0.6, 0.062], [1.0, 0.032], [1.25, 0.006], [1.5, 0.02], [1.9, -0.01], [2.4, -0.055], [Math.PI, -0.062]])
      : curve([[0, 0.064], [0.5, 0.06], [0.85, 0.043], [1.08, 0.006], [1.26, -0.05], [Math.PI, -0.06]]);
  const reach = style === "long" ? 0.29 : style === "bob" ? 0.118 : 0;
  const fringe = style === "bob" ? 0.034 : style === "crop" ? 0.026 : style === "long" ? 0.008 : 0;
  const thick = short ? curve([[0, 0.016], [0.8, 0.0175], [1.25, 0.0115], [1.7, 0.0065], [Math.PI, 0.003]]) : tied ? () => 0.0085 : curve([[0, 0.014], [1.1, 0.016], [1.6, 0.016], [Math.PI, 0.014]]);
  const NU = loose ? 62 : 56, NV = loose ? 18 : 13;
  m.sheet(NU, NV, (u, v) => {
    const a0 = (u * 2 - 1) * Math.PI, aa = Math.abs(a0), wave = Math.sin(a0 * 7 + seed) * 0.45 + Math.sin(a0 * 12 + seed * 2.1 + Math.sin(a0 * 3)) * 0.35 + Math.sin(a0 * 19 + seed * 3.3) * 0.2;
    const drape = loose ? ease(0.96, 1.24, aa) : 0, bangs = fringe * ease(0.85, 0.45, aa) * (1 - 0.7 * bell(a0 - part, 0.16));
    const edge = line(aa) - bangs + 0.004 * wave * ease(0.5, 1, v) - (short ? 0.004 : 0.002) * wave;
    // On the scalp for the first part of the comb, then straight down.
    const split = 1 - 0.45 * drape, f1 = Math.acos(clamp((drape > 0 ? lerp(edge, -0.02, drape) : edge) / 0.111, -1, 1)), k = Math.min(1, v / split), f = f1 * k, p = visage(who.woman, own, a0, f, false);
    const over = Math.max(0, v - split) / (1 - split || 1), groove = 1 - 0.55 * bell(a0 - part * 1.4, 0.13) * ease(0.1, 0.35, f) * ease(1.35, 0.9, f);
    let t = thick(f) * groove * (1 + (tied ? 0.12 : 0.3) * wave * ease(0.12, 0.8, k)) + (short ? 0.004 * Math.sin(a0 * 5 + f * 9 + seed) * ease(1.2, 0.5, f) : 0);
    if (who.cap) t *= lerp(0.15, 1, ease(1.1, 1.45, f));
    // Swept off the parting at the front; the last row tucks under so the edge has no gap.
    if (style === "parted") t += 0.011 * bell(a0 + 0.35, 0.6) * bell(f - 0.95, 0.35);
    if (v > 0.999 && !drape) t = bangs > 0.006 ? 0.004 : -0.003;
    const r = Math.hypot(...p) || 1, q: V3 = [p[0] * (1 + t / r), p[1] * (1 + t / r), p[2] * (1 + t / r)];
    if (bangs > 0.006) q[2] += 0.003 * ease(0.7, 1, k);
    if (over > 0) {
      const fall = reach * (1 + 0.05 * wave - 0.12 * ease(1.6, 0.9, aa)) * over, tuckIn = style === "bob" ? 0.2 * ease(0.55, 1, over) - 0.12 * Math.sin(over * 3) : -0.07 * over + 0.16 * ease(0.75, 1, over);
      q[1] -= fall; q[0] *= 1 - tuckIn; q[2] = q[2] * (1 - tuckIn) - (style === "long" ? 0.012 * over * ease(1.4, 2.4, aa) - 0.03 * over * ease(1.7, 1.0, aa) : 0);
      const swell = 1 + 0.085 * wave * over;
      q[0] *= swell; q[2] *= swell;
    }
    return lifted(q);
  }, { kind: HAIR, tint: (_p, u, v) => shade(ink, (0.72 + 0.28 * ease(0, 0.4, v)) * (1 - 0.3 * bell((u * 2 - 1) * Math.PI - part * 1.4, 0.07) * ease(0.5, 0.2, v))), wrap: true,
    uv: (u, v) => [u * 22, v],
    skin: (p) => { const k = ease(FACE_Y - 0.06, FACE_Y - 0.25, p[1]); return [[HEAD, 1 - 0.75 * k], [LOCKS, 0.3 * k], [CHEST, 0.45 * k]]; } });
  // Loose locks lie over the mass and break its outline: a tapering strip from angle a, f0 down the comb, swept sideways.
  const lock = (i: number, a: number, f0: number, len: number, sweep: number, wide: number, h0: number, h1: number) => m.sheet(3, 6, (u, v) => {
    const f = f0 + len * v, p = visage(who.woman, own, a + sweep * v * v + (u - 0.5) * wide * (1 - 0.88 * v * v) * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, v * 2 + 0.2))), f, false);
    const h = 1 + (lerp(h0, h1, v) + 0.0035 * Math.sin(Math.PI * u) * (1 - v)) / Math.hypot(...p);
    return lifted([p[0] * h, p[1] * h, p[2] * h]);
  }, { kind: HAIR, tint: (_p, u, v) => shade(ink, 0.82 + 0.2 * Math.sin(Math.PI * u) + 0.1 * v), skin: only(HEAD), face: [0.7 * Math.sin(a), 0.5, 0.8 * Math.cos(a)], uv: (u, v) => [u * 1.4 + i * 1.7, v] });
  const vary = (i: number, k: number) => Math.sin(i * k + seed);
  if (short && !who.cap) for (let i = 0; i < 17; i++) {
    const a = lerp(-1.15, 1.15, i / 16) + 0.06 * vary(i, 7), edge = Math.abs(a) > 0.95 ? 1.18 : 1;
    if (style === "parted") lock(i, a, 0.42 + 0.1 * vary(i, 5), (0.5 + 0.1 * vary(i, 3)) * edge, a < 0.5 ? -0.55 : 0.4, 0.3, 0.017, 0.0075);
    else lock(i, a, 0.5 + 0.14 * vary(i, 5), (0.6 + 0.12 * vary(i, 3)) * edge, 0.3 * vary(i, 2.4) + 0.12, 0.27, 0.018, 0.007);
  }
  if (style === "bob") for (let i = 0; i < 11; i++) lock(i, lerp(-0.72, 0.72, i / 10) + 0.03 * vary(i, 7), 0.62 + 0.08 * vary(i, 5), 0.66 + 0.06 * vary(i, 3), 0.1 * vary(i, 2.4), 0.2, 0.016, 0.0075);
  // Swept from the parting across the temple.
  if (style === "long") for (let i = 0; i < 8; i++) { const s = i % 2 ? 1 : -1, n = i >> 1; lock(i, part * 1.4 + s * (0.1 + 0.13 * n), 0.42 + 0.1 * n, 0.72 - 0.06 * n + 0.05 * vary(i, 3), s * (0.62 + 0.05 * n), 0.17, 0.0155, 0.0135); }
  // Tied back: a few short hairs escape at the temples and the nape.
  if (tied) for (let i = 0; i < 8; i++) { const s = i % 2 ? 1 : -1, n = i >> 1; lock(i, s * [0.75, 1.0, 1.12, 2.6][n]!, [0.95, 1.1, 1.28, 1.9][n]!, [0.3, 0.36, 0.42, 0.32][n]! + 0.05 * vary(i, 3), s * [0.22, 0.12, -0.05, 0.1][n]!, 0.07, 0.0085, 0.004); }
  if (style === "tail") {
    m.sheet(10, 9, (u, v) => {
      const w = u * TAU, r = 0.021 * Math.sin(Math.PI * clamp(v * 0.86 + 0.14, 0, 1)) ** 0.6 * (1 + 0.1 * Math.sin(w * 3 + seed)) + 0.001;
      return lifted([Math.sin(w) * r * 1.15, -0.026 - 0.235 * v, -0.103 - 0.026 * Math.sin(v * 2.2) + Math.cos(w) * r * 0.85]);
    }, { kind: HAIR, tint: ink, skin: (_p, _u, v) => [[HEAD, 1 - ease(0.05, 0.5, v)], [LOCKS, ease(0.05, 0.5, v)]], wrap: true, uv: (u, v) => [u * 8, v] });
    m.ball(lifted([0, -0.03, -0.106]), [0.014, 0.009, 0.013], 8, 5, { kind: LEATHER, tint: linear(0x7a2f2a), skin: only(HEAD) });
  }
  if (style === "bun") m.sheet(16, 10, (u, v) => {
    const a = u * TAU, f = v * Math.PI, r = 0.036 * (1 + 0.07 * Math.sin(a * 2 + f * 7));
    return lifted([Math.sin(f) * Math.sin(a) * r, 0.012 + Math.cos(f) * r * 0.9, -0.112 - Math.sin(f) * Math.cos(a) * r * 0.8]);
  }, { kind: HAIR, tint: (_p, _u, v) => shade(ink, 0.85 + 0.2 * Math.sin(v * 20)), skin: only(HEAD), wrap: true, uv: (u, v) => [v * 9 + u * 3, u] });
  if (who.cap) {
    // Flat cap: a soft crown pulled to a short peak.
    const tweed = linear(who.cap);
    m.sheet(24, 8, (u, v) => {
      const a = (u * 2 - 1) * Math.PI, f = v * 1.32, p = visage(false, own, a, f, false), k = 1 + (0.011 + 0.014 * Math.sin(Math.min(1, v * 1.1) * Math.PI) * (0.7 + 0.5 * Math.cos(a))) / (Math.hypot(...p) || 1);
      return lifted([p[0] * k, p[1] * k + 0.004 + 0.02 * Math.cos(a) * -bell(v - 0.3, 0.4) * ease(0, 0.3, v), p[2] * k + 0.008]);
    }, { kind: WOOL, tint: tweed, skin: only(HEAD), wrap: true });
    m.sheet(12, 3, (u, v) => {
      const a = (u - 0.5) * 2.0, r = 0.096 + 0.05 * Math.sin(Math.PI * v / 2) * Math.cos(a) ** 0.7;
      return lifted([Math.sin(a) * r * 0.86, 0.049 - 0.013 * v - 0.012 * Math.sin(a) ** 2, Math.cos(a) * r + 0.006]);
    }, { kind: WOOL, tint: shade(tweed, 0.85), skin: only(HEAD), face: [0, 1, 0.3] });
  }
}

function extras(m: Sewing, who: Person, cut: Cut): void {
  if (who.scarf) {
    const wool = linear(who.scarf), skin = (): Skin => [[CHEST, 0.8], [NECK, 0.2]];
    for (const [r, y, tilt, fat] of [[0.079, 1.442, 0.016, 0.026], [0.083, 1.416, -0.014, 0.028]] as const) m.sheet(22, 8, (u, v) => {
      const a = u * TAU, b = v * TAU, k = fat * (1 + 0.14 * Math.sin(a * 5 + y * 90) + 0.1 * Math.sin(b * 3 + a * 2));
      return [Math.sin(a) * (r + Math.cos(b) * k * 0.72), y + tilt * Math.cos(a) + Math.sin(b) * k, Math.cos(a) * (r * 1.04 + Math.cos(b) * k * 0.72) - 0.008];
    }, { kind: KNIT, tint: (_p, _u, v) => shade(wool, 0.86 + 0.14 * Math.sin(v * TAU)), skin, wrap: true });
    // Under an open coat the ends lie on the shirt, below the coat's cloth all the way: its fronts close over them, and both
    // run on past the V. The shirt surface is the one dress() sews.
    if (who.top.open) {
      const shirt = bodice(cut, 0.95, 0.006, 0);
      for (const [w0, half, len, over] of [[-0.15, 0.17, 0.36, 0], [0.13, 0.19, 0.42, 0.003]] as const) m.sheet(6, 12, (u, v) => {
        const x = u * 2 - 1, y = 1.41 - v * len * (1 - 0.05 * x * x), r = y > 1.335 ? 1 + (y - 1.335) / 0.09 : (y - 0.95) / 0.385;
        // Gathered where it leaves the loop; fuller on the chest, flat before the coat's edges reach it.
        const plump = lerp(0.006, 0.014, ease(1.24, 1.36, y)) * Math.sqrt(1 - x * x) + 0.0015 * Math.sin(u * 13 + v * 2);
        return shirt(Math.min(r, 1.75), w0 + x * half * lerp(0.78, 1, ease(0, 0.4, v)), 0.004 + over + plump);
      }, { kind: KNIT, tint: (p, u) => shade(wool, (0.86 + 0.14 * Math.sin(u * 13 + 1)) * (1 - 0.3 * ease(1.24, 1.06, p[1]))), skin: (p) => inTorso(p[1]), face: [0, 0, 1] });
    } else {
      const front = bodice(cut, who.top.hem, 0.012 + who.top.loose, who.top.flare);
      for (const [w0, len] of [[0.14, 0.3], [-0.2, 0.22]] as const) m.sheet(4, 9, (u, v) => {
        const y = 1.41 - v * len, r = y > 1.335 ? 1 + (y - 1.335) / 0.09 : (y - who.top.hem) / (1.335 - who.top.hem);
        return front(Math.min(r, 1.75), w0 + (u - 0.5) * 0.5, 0.014 + 0.006 * Math.sin(u * 9 + v * 3) + 0.004 * Math.sin(v * 6));
      }, { kind: KNIT, tint: (_p, u) => shade(wool, 0.84 + 0.16 * Math.sin(u * 9 + 1)), skin: (p) => inTorso(p[1]), face: [0, 0, 1] });
    }
  }
  if (who.backpack) {
    const nylon = linear(who.backpack), dark = linear(0x2a211d), skin = (p: V3): Skin => inTorso(p[1] + 0.02);
    const box = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, tint: V3, kind = COTTON) => m.sheet(18, 10, (u, v) => {
      const a = u * TAU, f = v * Math.PI, q = (x: number, n: number) => Math.sign(x) * Math.abs(x) ** n, ring = q(Math.sin(f), 0.42);
      return [cx + rx * ring * q(Math.sin(a), 0.5), cy + ry * q(Math.cos(f), 0.6), cz + rz * ring * q(Math.cos(a), 0.55) - 0.012 * ry * Math.cos(f)];
    }, { kind, tint: (p) => shade(tint, 0.8 + 0.25 * ease(cz + rz * 0.6, cz - rz, p[2])), skin, wrap: true });
    box(0, 1.165, -0.208, 0.148, 0.225, 0.078, nylon);
    box(0, 1.075, -0.283, 0.112, 0.1, 0.03, shade(nylon, 0.86));
    m.cord([[-0.1, 1.175, -0.293], [0, 1.186, -0.3], [0.1, 1.175, -0.293]], 0.0035, 0.0035, 5, { kind: METAL, tint: linear(0x9a8a6a), skin });
    m.cord([[-0.03, 1.38, -0.2], [-0.02, 1.42, -0.2], [0.02, 1.42, -0.2], [0.03, 1.38, -0.2]], 0.006, 0.006, 6, { kind: COTTON, tint: dark, skin });
    const body = bodice(cut, who.top.hem, 0.012 + who.top.loose, 0);
    for (const s of [1, -1]) m.cord([[s * 0.085, 1.37, -0.14], [s * 0.095, 1.432, -0.055], [s * 0.1, 1.438, 0.0], ...[1.36, 1.28, 1.2, 1.12].map((y): V3 => {
      const r = y > 1.335 ? 1 + (y - 1.335) / 0.1 : (y - who.top.hem) / (1.335 - who.top.hem);
      return body(r, s * lerp(0.72, 0.98, (1.36 - y) / 0.24), 0.008);
    }), [s * 0.165, 1.05, -0.02], [s * 0.13, 1.0, -0.14]], 0.021, 0.006, 8, { kind: COTTON, tint: shade(nylon, 0.62), skin: (p) => inTorso(p[1]) });
  }
  if (!who.carry) return;
  // Bags hang from their own bone: the origin is where the fingers, forearm or shoulder take the handle.
  const hide = linear(who.carryTint), skin = only(BAG), brass = { kind: METAL, tint: linear(0xc79b52), skin };
  const bag = (w: number, h: number, d: number, top: number, taper: number, kind: number, tint: V3, soft = 0) => {
    const rows = [0, 0.02, 0.1, 0.35, 0.65, 0.92, 1, 1, 0.9];
    m.sheet(24, rows.length - 1, (u, v) => {
      const j = Math.round(v * (rows.length - 1)), k = rows[j]!, a = u * TAU, q = (x: number) => Math.sign(x) * Math.abs(x) ** 0.28, wide = lerp(1, taper, k), inside = j === rows.length - 1 ? 0.92 : j === 0 ? 0 : 1;
      const sag = soft * (Math.sin(k * 5 + a * 2) * 0.35 - bell(k - 0.8, 0.3) * 0.5);
      return [q(Math.sin(a)) * (d * wide / 2 + sag) * inside, top - h + k * h, q(Math.cos(a)) * (w * wide / 2) * inside];
    }, { kind, tint: (p, _u, v) => shade(tint, (0.78 + 0.22 * ease(top - h, top - h * 0.6, p[1])) * (v > 0.95 ? 0.4 : 1)), skin, wrap: true });
  };
  /** square: how level the handle runs where it is held; its two halves meet there, off a hand's breadth or not. */
  const loops = (span: number, foot: number, high: number, off: number, r: number, kind: number, tint: V3, square = 0.7, meet = 0.2) => {
    for (const s of [1, -1]) m.cord(Array.from({ length: 11 }, (_, k): V3 => {
      const w = k / 10 * Math.PI, c = Math.cos(w);
      return [s * off * (1 - Math.sin(w) * (1 - meet)), foot + (high - foot) * Math.sin(w) ** square, Math.sign(c) * Math.abs(c) ** 0.8 * span / 2];
    }), r, r, 6, { kind, tint, skin });
  };
  if (who.carry === "handbag") {
    bag(0.24, 0.17, 0.095, -0.1, 0.82, LEATHER, hide);
    loops(0.13, -0.11, 0.012, 0.03, 0.0045, LEATHER, shade(hide, 0.8));
    // Flap and clasp on the outer face.
    for (const s of [1, -1]) m.sheet(8, 4, (u, v) => [s * (0.043 + 0.008 * Math.sin(v * 2.4)), -0.097 - v * 0.085 * (1 - 0.35 * (2 * u - 1) ** 4), (u - 0.5) * 0.2], { kind: LEATHER, tint: shade(hide, 1.12), skin, face: [s, 0, 0] });
    for (const s of [1, -1]) m.ball([s * 0.054, -0.172, 0], [0.004, 0.009, 0.013], 8, 5, brass);
  } else if (who.carry === "briefcase") {
    bag(0.4, 0.29, 0.085, -0.045, 0.96, LEATHER, hide);
    loops(0.15, -0.05, 0.006, 0.012, 0.0075, LEATHER, shade(hide, 0.7));
    for (const s of [1, -1]) {
      m.sheet(10, 4, (u, v) => [s * (0.0425 + 0.006 * Math.sin(v * 2.6)), -0.042 - v * 0.13, (u - 0.5) * 0.375], { kind: LEATHER, tint: shade(hide, 1.15), skin, face: [s, 0, 0] });
      for (const z of [-0.1, 0.1]) m.ball([s * 0.05, -0.168, z], [0.004, 0.012, 0.01], 8, 5, brass);
    }
  } else if (who.carry === "shopping") {
    bag(0.25, 0.31, 0.115, -0.105, 1, PAPER, hide);
    loops(who.left === "clasp" ? 0.2 : 0.13, -0.115, 0.004, 0.045, 0.0034, COTTON, linear(0x5d4630), who.left === "clasp" ? 0.25 : 0.35, 0.07);
    // A plain printed leaf-green band and tissue at the mouth.
    for (const s of [1, -1]) m.sheet(4, 1, (u, v) => [s * 0.0588, -0.3 - v * 0.035, (u - 0.5) * 0.235], { kind: PAPER, tint: linear(0x2f5d52), skin, face: [s, 0, 0] });
    m.sheet(14, 4, (u, v) => [(u - 0.5) * 0.09 + 0.008 * Math.sin(v * 9), -0.112 + 0.045 * Math.abs(Math.sin(u * 13 + v * 5)) * Math.sin(Math.PI * v), (v - 0.5) * 0.21], { kind: PAPER, tint: linear(0xf4eee0), skin, face: [0, 1, 0] });
  } else {
    bag(0.34, 0.33, 0.1, -0.29, 1.06, who.carryTint > 0x900000 ? COTTON : LEATHER, hide, 0.012);
    loops(0.17, -0.31, 0.008, 0.028, 0.0065, LEATHER, shade(hide, 0.62));
  }
}

/** The phone lies in the right hand, aslant across the fingers, its glass away from the palm. Walkers draw it for a pause: it then rides the unused bag bone. */
function phone(m: Sewing, who: Person, cut: Cut): void {
  const k = handScale(who), x = -(cut.shoulder + 0.014 + who.top.loose * 0.6) + PHONE[0] * k, skin = only(who.right === "phone" ? ARM[1] + 2 : BAG), c = Math.cos(LEAN), e = Math.sin(LEAN);
  const slab = (d0: number, d1: number, h: number, w: number, kind: number, tint: V3) => {
    const on = (u: number, v: number): [number, number] => {
      const a = u * TAU, q = (t: number) => Math.sign(t) * Math.abs(t) ** 0.22, j = Math.round(v * 3), full = j === 0 || j === 3 ? 0 : 0.5;
      return [q(Math.sin(a)) * w * full, q(Math.cos(a)) * h * full];
    };
    m.sheet(16, 3, (u, v) => {
      const [side, up] = on(u, v);
      return [x + (Math.round(v * 3) < 2 ? d0 : d1), WRIST_Y - PHONE[1] * k - c * up - e * side, PHONE[2] * k + e * up - c * side];
    }, { kind, tint, skin, wrap: true, uv: on });
  };
  slab(-0.0045, 0.004, 0.148, PHONE_WIDTH, LEATHER, linear(0x22262c));
  slab(0.0041, 0.0046, 0.14, 0.066, SCREEN, [1, 1, 1]);
}

const usesPhone = (i: number) => { const r = ROUTES[i]!; return CAST[i]!.right === "phone" || ("stops" in r && r.stops.some((s) => s[2] === "phone")); };

/** What each hand holds, and what it changes to: a phone taken out, a word spoken, something pointed at. */
const gripsOf = (i: number, side: 0 | 1): readonly [Grip, Grip | null] => {
  const who = CAST[i]!, own = side ? who.right : who.left;
  if (own === "clasp") return ["grip", side ? "point" : null];
  if ((who.carry === "briefcase" || who.carry === "shopping") && who.carrySide === (side ? -1 : 1)) return ["grip", null];
  if (own === "phone") return ["phone", null];
  if (own === "talk") return ["relax", "open"];
  return [own === "strap" ? "strap" : own === "pocket" ? "pocket" : "relax", side && usesPhone(i) ? "phone" : null];
};

/** Everyone from `first` to `count`, sewn. Exported for tests: no renderer needed. */
export function sewCast(count: number, first = 0): Sewing {
  const m = new Sewing();
  for (let i = first; i < count; i++) {
    const who = CAST[i]!, cut = who.woman ? WOMAN : MAN;
    m.who = i;
    dress(m, who, cut);
    head(m, who);
    extras(m, who, cut);
    hand(m, who, cut, 0, ...gripsOf(i, 0));
    hand(m, who, cut, 1, ...gripsOf(i, 1));
    if (usesPhone(i)) phone(m, who, cut);
  }
  return m;
}

/* ---------------------------------------------------------------- posing ------------------------------------------ */

/** Shoulder pitch (forward), abduction, inward turn, elbow, supination, wrist. */
type ArmPose = readonly [number, number, number, number, number, number];
const ARMS: Record<Hands | "crook" | "grip" | "shoulder" | "watch", ArmPose> = {
  hang: [0.03, 0.1, 0.16, 0.24, 0, 0.08], grip: [0.0, 0.1, 0.05, 0.12, 0, 0], phone: [0.23, 0.2, 0.67, 1.71, 1.29, 0.16],
  pocket: [-0.33, 0.07, 0.27, 1.16, 0.26, -0.51], clasp: [0.44, -0.05, 1.4, 0.32, -0.29, -0.26], strap: [-0.19, 0.25, 0.19, 2.32, 0.46, 0.53],
  talk: [0.34, 0.16, 0.38, 1.35, 0.8, 0], crook: [0.1, 0.2, 0.08, 1.5, 0.35, -0.25], shoulder: [-0.06, 0.25, 0.25, 0.5, 0, 0], watch: [0.55, 0.2, 0.95, 1.6, -0.5, 0.1],
};

/**
 * Cloth, bags and hair have weight. Each walker's lap is rehearsed once, when they are made: hanging panels are chains of
 * two masses in the passage's own frame, so a start, a turn or a stop leaves them behind; gravity, the cloth's stiffness, its
 * neighbours and the air act on them, and the thighs push them out but never pull. The lap repeats, so what is kept is one
 * lap of offsets at RATE per second, read back by the scene clock: any time can be asked for, in any order.
 */
const RATE = 32, FRAMES = LAP_S * RATE, REACH = PANELS * 2, BAG_LANE = REACH * 2, LOCK_LANE = BAG_LANE + 2, LANES = LOCK_LANE + 2;
/** Per second (drag by still air, damping within the cloth) and per second squared (stiffness against bending, pull between neighbours). */
interface Weight { drag: number; damp: number; bend: number; web: number }
const weightOf = (who: Person, short: boolean): Weight => {
  const skirt = who.bottom.kind === "skirt", kind = skirt ? who.bottom.cloth : who.top.cloth;
  if (skirt) return { drag: 1.05, damp: 3, bend: 3, web: 42 };
  const w = kind === WOOL ? { drag: 0.45, damp: 3.3, bend: 5, web: 55 } : kind === COTTON ? { drag: 0.85, damp: 4.4, bend: 15, web: 75 } : { drag: 0.4, damp: 7, bend: 40, web: 90 };
  return short ? { ...w, damp: w.damp + 3, bend: w.bend + 30 } : w;
};
/** Swinging length, stiffness of the grip, damping, and how far below the shoulder it is held. */
const LOADS: Record<NonNullable<Carry>, readonly [number, number, number, number]> = { handbag: [0.2, 45, 5, 0.25], briefcase: [0.21, 50, 7.5, 0.56], shopping: [0.27, 14, 3.6, 0.56], tote: [0.42, 22, 4.5, 0.04] };

/** How a hand is turned, in the wearer's own frame, when what it holds decides that and not the forearm: where its fingers point and its palm faces. */
const facing = (THREE: ThreeNS, s: number, fingers: V3, palm: V3): THREE_NS.Quaternion => {
  const F = unit(fingers), along = palm[0] * F[0] + palm[1] * F[1] + palm[2] * F[2], P = unit([palm[0] - F[0] * along, palm[1] - F[1] * along, palm[2] - F[2] * along]);
  const x = new THREE.Vector3(...P).multiplyScalar(-s), y = new THREE.Vector3(...F).negate();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
};
/** The phone's glass looks up at the reader. */
const GLASS: V3 = [0, 0.77, -0.64], READING: V3 = [Math.sin(LEAN), 0.64 * Math.cos(LEAN), 0.77 * Math.cos(LEAN)];

/** Bone matrices of one person at a time, column-major at `into[from...]`. mood: blink, gaze x and y, (free). mien: mouth open, smile, brows, how readily they meet your eye. knack: at this person's place, how far their hands are in their other shape. */
export function poser(THREE: ThreeNS, index: number) {
  const who = CAST[index]!, cut = who.woman ? WOMAN : MAN, hang = hangOf(who, cut), joint = jointOf(cut, hang), stance = newStance(), walkAt = planWalk(index);
  const route = ROUTES[index]!, pair = index === 3 ? 1 : index === 4 ? -1 : 0, loop = "radius" in route;
  const seed = who.seed, M = Array.from({ length: BONES }, () => new THREE.Matrix4()), root = new THREE.Matrix4(), tmp = new THREE.Matrix4();
  const e = new THREE.Euler(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), dir = new THREE.Vector3();
  const pole = new THREE.Vector3(), hips = [new THREE.Vector3(), new THREE.Vector3()], knees = [new THREE.Vector3(), new THREE.Vector3()], ankles = [new THREE.Vector3(), new THREE.Vector3()], X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), swingV = new THREE.Vector3();
  const scale = new THREE.Vector3(who.tall * who.wide, who.tall, who.tall * who.wide), arms: number[][] = [[], []];
  const small = handScale(who), carried = who.carry === "briefcase" || who.carry === "shopping", clasped = who.left === "clasp";
  const toRead = facing(THREE, -1, READING, GLASS), toStrap = facing(THREE, -1, [0.35, 0.92, -0.15], [0.35, 0, -1]), toClasp = [facing(THREE, 1, [0, -1, 0], [0, 0, -1]), facing(THREE, -1, [0, -1, 0], [0, 0, -1])] as const;
  const aimQ = new THREE.Quaternion(), wristQ = new THREE.Quaternion(), plumb = new THREE.Quaternion(), gripAt = new THREE.Vector3(), otherAt = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  /** Turn a hand about its wrist towards aimQ. */
  const aim = (hand: number, k: number) => {
    if (k <= 0) return;
    wristQ.setFromRotationMatrix(M[hand]!).slerp(aimQ, Math.min(1, k));
    M[hand]!.compose(gripAt.setFromMatrixPosition(M[hand]!), wristQ, one);
  };
  /** Where a handle crosses the fingers of hand i. */
  const barOf = (i: 0 | 1, out: THREE_NS.Vector3) => { const s = i ? -1 : 1; return out.set(s * (who.top.loose * 0.6 - BAR[0] * small), -(BAR[1] + (who.carry === "shopping" ? 0.003 : 0)) * small, 0).applyMatrix4(M[ARM[i] + 2]!); };
  /** Place bone b on its parent, turned by Euler angles at its own joint. */
  const set = (b: number, parent: number, rx: number, ry: number, rz: number, order: THREE_NS.EulerOrder = "YXZ", dx = 0, dy = 0, dz = 0) => {
    const j = joint[b]!, a = joint[parent]!;
    q.setFromEuler(e.set(rx, ry, rz, order));
    M[b]!.compose(p.set(j[0] - a[0] + dx, j[1] - a[1] + dy, j[2] - a[2] + dz), q, one).premultiply(M[parent]!);
  };
  const swinging = () => stance.walk * Math.cos(Math.PI * (stance.g + stance.odd - 0.07 - 0.05 * seed));
  /** Pauses: how far into one (0..1), which leg has the weight (-1..1), leaning in to look (0..1). All repeat with the lap, as what hangs from the hips must. */
  const poise = { pause: 0, shift: 0, examine: 0 }, turns = Math.round(LAP_S / (6 + 3 * seed));
  const attend = (time: number) => {
    poise.pause = loop ? ease(0.1, 1.1, stance.rest) * ease(0.05, 0.9, stance.left) : 1;
    poise.shift = (1 - stance.walk) * settle(time / LAP_S * turns, seed, turns) * poise.pause;
    const look = frac(time / 16 + seed * 3);
    poise.examine = loop || who.right === "phone" ? 0 : ease(0.25, 0.4, look) * ease(0.85, 0.7, look);
  };
  /** The pelvis: highest over each planted foot, swung to it and dropped on the free side; at rest the weight sinks on one leg. */
  const carriage = (shift: number, examine: number) => {
    const { walk: w, lead, over, g } = stance, bob = -0.018 * w - 0.015 * w * Math.cos(TAU * g) - 0.006 - 0.012 * Math.abs(shift) - 0.02 * who.stoop;
    q.setFromEuler(e.set((0.012 + who.stoop * 0.5 + 0.022 * w) * 0.4 + 0.1 * examine, -0.085 * w * lead + 0.08 * shift, 0.045 * w * over + 0.05 * shift, "YXZ"));
    M[PELVIS]!.compose(p.set(0.019 * w * over + 0.028 * shift, HIP_Y + bob, -0.035 * examine - who.stoop * 0.1), q, one);
  };
  /** Both legs, from the pelvis to the planned soles. */
  const stride = () => {
    const { yaw } = stance;
    for (const i of [0, 1] as const) {
      const s = i ? -1 : 1, f = stance.feet[i], b = THIGH[i]!, hip = hips[i]!, knee = knees[i]!, ankle = ankles[i]!;
      // The ankle from the sole: rolling over the heel at the strike, over the ball at the push.
      const ankleOf = (fs: number, ft: number, fy: number, pitch: number, out: THREE_NS.Vector3) => {
        const c = Math.cos(pitch), d = Math.sin(pitch), pz = pitch > 0 ? BALL_Z : HEEL_Z, py = pitch > 0 ? 0.012 : 0, ry = ANKLE_Y - py, rz = -0.01 - pz;
        const y = py + ry * c - rz * d, z = pz + ry * d + rz * c, wx = (fs - stance.s) * SX + (ft - stance.t) * TX, wz = (fs - stance.s) * SZ + (ft - stance.t) * TZ;
        const cy = Math.cos(yaw), sy = Math.sin(yaw), lx = (wx * cy - wz * sy) / scale.x, lz = (wx * sy + wz * cy) / scale.z, turn = fy - yaw;
        return out.set(lx + Math.sin(turn) * z, y, lz + Math.cos(turn) * z);
      };
      let pitch = f.pitch, heading = f.yaw;
      if (f.swing >= 0) {
        const k = f.swing, along = ease(0, 1, k) * 0.7 + k * 0.3;
        ankleOf(f.s, f.t, f.yaw, f.pitch0, ankle);
        ankleOf(f.s1, f.t1, f.yaw1, f.pitch1, swingV);
        const span = Math.hypot(swingV.x - ankle.x, swingV.z - ankle.z);
        ankle.lerp(swingV, along);
        ankle.y += Math.min(0.055, 0.02 + 0.05 * span) * Math.sin(Math.PI * k) ** 1.1;
        pitch = lerp(f.pitch0, f.pitch1, ease(0.05, 0.85, k));
        heading += Math.atan2(Math.sin(f.yaw1 - f.yaw), Math.cos(f.yaw1 - f.yaw)) * along;
      } else ankleOf(f.s, f.t, f.yaw, pitch, ankle);
      // Two-bone reach, knee over the toes.
      const j = joint[b]!, L1 = HIP_Y - KNEE_Y, L2 = KNEE_Y - ANKLE_Y, turn = heading - yaw;
      hip.set(j[0], 0, 0).applyMatrix4(M[PELVIS]!);
      dir.subVectors(ankle, hip);
      const want = dir.length(), len = clamp(want, 0.3, (L1 + L2) * 0.9985);
      dir.divideScalar(want);
      if (want > len) ankle.copy(hip).addScaledVector(dir, len);
      const cosA = clamp((L1 * L1 + len * len - L2 * L2) / (2 * L1 * len), -1, 1);
      pole.set(Math.sin(turn) + s * 0.04, 0, Math.cos(turn)).addScaledVector(dir, -(pole.x * dir.x + pole.z * dir.z)).normalize();
      knee.copy(hip).addScaledVector(dir, L1 * cosA).addScaledVector(pole, L1 * Math.sqrt(1 - cosA * cosA));
      const bone = (n: number, a: THREE_NS.Vector3, c: THREE_NS.Vector3) => {
        Y.subVectors(a, c).normalize();
        X.set(Math.cos(turn), 0, -Math.sin(turn)); Z.crossVectors(X, Y).normalize(); X.crossVectors(Y, Z);
        M[n]!.makeBasis(X, Y, Z).setPosition(a);
      };
      bone(b, hip, knee);
      bone(b + 1, knee, ankle);
      q.setFromEuler(e.set(pitch, turn, 0, "YXZ"));
      M[b + 2]!.compose(ankle, q, one);
      // Toes stay flat on the floor while the heel is up.
      set(b + 3, b + 2, -Math.max(0, pitch) * (f.swing >= 0 ? 1 - ease(0, 0.4, f.swing) : 0.94), 0, 0);
    }
  };

  const atRest = (b: V3, a: V3) => new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const upper = hang.top.map((a, k) => atRest(hang.middle[k]!, a)), lower = hang.middle.map((a, k) => atRest(hang.low[k]!, a));
  const rehearse = (): Float32Array => {
    const dt = 1 / RATE, table = new Float32Array(FRAMES * LANES), levels = hang.short ? 1 : 2, { drag, damp, bend, web } = weightOf(who, hang.short);
    const girth = legOf(who), gap = who.bottom.kind === "skirt" ? 0.013 : 0.017, cadence = loop ? route.cadence : 1.5;
    const links: Array<readonly [number, number]> = [[0, 2], [2, 4], [1, 3], [3, 5], [4, 5]];
    if (!hang.split) links.push([0, 1]);
    // Where the cloth is kept off the legs: down the middle of each panel and halfway between neighbours.
    const probes = [...PANEL_W.map((w, i) => [i, i, w] as const), ...links.map(([i, j]) => [i, j, i === 4 ? Math.PI : (PANEL_W[i]! + PANEL_W[j]!) / 2] as const)]
      .map(([i, j, w]) => ({ i, j, x: Math.sin(w), z: Math.cos(w), bulge: [hang.middle, hang.low].map((row, l) => {
        // How far the cloth stands out there from midway between the two panels.
        const c = hang.at(l ? hang.hem : hang.mid, w), a = row[i]!, b = row[j]!;
        return { x: c[0] - (a[0] + b[0]) / 2, z: c[2] - (a[2] + b[2]) / 2 };
      }) }));
    // Passage frame, bind-pose metres: x, z of each panel's middle, then of each hem; the bag; the hair. off: from where they would hang at rest.
    const N = REACH + 2, at = new Float64Array(N * 2), speed = new Float64Array(N * 2), rest = new Float64Array(N * 2), was = new Float64Array(N * 2), off = new Float64Array(N * 2), pull = new Float64Array(N * 2);
    const load = who.carry ? LOADS[who.carry] : null, side = who.carrySide, own = side > 0 ? who.left : who.right;
    const reach = load && who.carry !== "handbag" && who.carry !== "tote" ? ARMS[own === "clasp" ? "clasp" : "grip"][0] : 0.1;
    const first = -4 * RATE, legX = [0, 0, 0, 0], legZ = [0, 0, 0, 0], legR = [0, 0, 0, 0], SOFT = 0.045, girths = [girth(hang.mid) + gap, girth(hang.hem) + gap], kneeR = girth(KNEE_Y + 0.03) + gap + 0.01;
    const step = (n: number) => {
      walkAt(n * dt, stance); attend(n * dt); carriage(poise.shift, poise.examine); stride();
      const { yaw, walk: w, g } = stance, cy = Math.cos(yaw), sy = Math.sin(yaw), E = M[PELVIS]!.elements, ex = E[12]!, drop = E[13]! - HIP_Y;
      const x0 = (stance.s * SX + stance.t * TX) / scale.x, z0 = (stance.s * SZ + stance.t * TZ) / scale.x;
      const put = (i: number, x: number, z: number) => { rest[i * 2] = x0 + x * cy + z * sy; rest[i * 2 + 1] = z0 - x * sy + z * cy; };
      for (let k = 0; k < PANELS; k++) {
        const a = hang.top[k]!, u = upper[k]!, l = lower[k]!;
        p.set(a[0], a[1] - HIP_Y, a[2]).applyMatrix4(M[PELVIS]!);
        put(k, p.x + u.x, p.z + u.z); put(PANELS + k, p.x + u.x + l.x, p.z + u.z + l.z);
      }
      const free = own === "clasp" ? 0.16 : who.carry === "briefcase" ? 0.42 : 0.16;
      put(REACH, ex + side * cut.shoulder, load ? load[3] * Math.sin(reach - who.swing * free * side * swinging()) : 0);
      put(REACH + 1, ex * 0.8, -0.09);
      if (n === first) { at.set(rest); was.set(rest); }
      for (let i = 0; i < N * 2; i++) off[i] = at[i]! - rest[i]!;
      // Heavier as the body rises, lighter as it sinks.
      const weight = 9.81 + 0.015 * w * (TAU * cadence) ** 2 * Math.cos(TAU * g);
      for (let c = 0; c < 2; c++) {
        for (let k = 0; k < PANELS; k++) {
          const i = k * 2 + c, j = i + REACH, k1 = weight / -upper[k]!.y, k2 = levels > 1 ? weight / -lower[k]!.y : 0, bent = off[j]! - off[i]!;
          pull[i] = -(k1 * levels + bend) * off[i]! + (levels > 1 ? (k2 + bend) * bent : 0);
          pull[j] = -(k2 + bend) * bent;
        }
        for (const [a, b] of links) for (let l = 0; l < levels; l++) {
          const i = (a + l * PANELS) * 2 + c, j = (b + l * PANELS) * 2 + c, t = web * (off[j]! - off[i]!);
          pull[i]! += t; pull[j]! -= t;
        }
        if (load) pull[REACH * 2 + c] = -(weight / load[0] + load[1]) * off[REACH * 2 + c]!;
        pull[REACH * 2 + 2 + c] = -(weight / 0.2 + 12) * off[REACH * 2 + 2 + c]!;
      }
      for (let i = 0; i < N * 2; i++) {
        const cloth = i < REACH * 2, loss = cloth ? damp : i < REACH * 2 + 2 ? load?.[2] ?? 0 : 4, air = cloth ? drag : i < REACH * 2 + 2 ? 0.15 : 0.9;
        speed[i] = speed[i]! + (pull[i]! - loss * (speed[i]! - (rest[i]! - was[i]!) / dt) - air * speed[i]!) * dt;
        at[i]! += speed[i]! * dt; off[i] = at[i]! - rest[i]!;
      }
      was.set(rest);
      for (let l = 0; l < levels; l++) {
        // Against each leg where this length ends; a raised knee between the two lengths reaches further than either.
        const low = (l ? hang.hem : hang.mid) + drop, posts = l ? 4 : 2;
        for (let leg = 0; leg < posts; leg++) {
          const k = knees[leg % 2]!, y = leg < 2 ? low : clamp(k.y, low, hang.mid + drop), from = y > k.y ? hips[leg % 2]! : k, to = y > k.y ? k : ankles[leg % 2]!, t = clamp((from.y - y) / (from.y - to.y), 0, 1);
          legX[leg] = lerp(from.x, to.x, t); legZ[leg] = lerp(from.z, to.z, t); legR[leg] = leg < 2 ? girths[l]! : kneeR;
        }
        for (let pass = 0, touched = true; pass < 3 && touched; pass++) {
          touched = false;
          for (const probe of probes) {
            const a = (probe.i + l * PANELS) * 2, b = (probe.j + l * PANELS) * 2, ox = (at[a]! + at[b]!) / 2 - x0, oz = (at[a + 1]! + at[b + 1]!) / 2 - z0, bulge = probe.bulge[l]!;
            const x = bulge.x + ox * cy - oz * sy, z = bulge.z + ox * sy + oz * cy;
            let push = 0;
            for (let leg = 0; leg < posts; leg++) {
              const wide = legR[leg]!, rx = x - legX[leg]!, rz = z - legZ[leg]!, out = rx * probe.x + rz * probe.z, across = rx * rx + rz * rz - out * out;
              if (across < wide * wide) push = Math.max(push, Math.sqrt(wide * wide - across) - out);
              // Air and lining give a little before the leg itself arrives.
              if (!pass && across < (wide + SOFT) ** 2) push = Math.max(push, 0.25 * (Math.sqrt((wide + SOFT) ** 2 - across) - out));
            }
            if (push < 1e-5) continue;
            touched = true;
            // Moved off the leg, and carried on at most of its pace.
            const wx = (probe.x * cy + probe.z * sy) * push, wz = (-probe.x * sy + probe.z * cy) * push;
            for (let e = 0; e < (a === b ? 1 : 2); e++) for (let q = e ? b : a; q < REACH * 2; q += REACH) {
              at[q]! += wx; at[q + 1]! += wz; off[q]! += wx; off[q + 1]! += wz; speed[q]! += wx * 0.7 / dt; speed[q + 1]! += wz * 0.7 / dt;
            }
          }
        }
      }
      if (n < 0) return;
      const row = n * LANES, keep = (lane: number, x: number, z: number, per: number) => { table[row + lane] = (x * cy - z * sy) / per; table[row + lane + 1] = (x * sy + z * cy) / per; };
      for (let k = 0; k < PANELS; k++) {
        const i = k * 2, j = i + REACH;
        keep(i, off[i]!, off[i + 1]!, 1);
        if (levels > 1) keep(j, off[j]! - off[i]!, off[j + 1]! - off[i + 1]!, 1);
      }
      if (load) keep(BAG_LANE, off[REACH * 2]!, off[REACH * 2 + 1]!, load[0]);
      keep(LOCK_LANE, off[REACH * 2 + 2]!, off[REACH * 2 + 3]!, 0.2);
    };
    for (let n = first; n < FRAMES; n++) step(n);
    return table;
  };
  const rehearsed = rehearse(), sway = new Float32Array(LANES), tip = new THREE.Vector3(), Q = new THREE.Quaternion();
  /** The rehearsal at any time, curved between its frames. */
  const recall = (time: number) => {
    const x = (((time % LAP_S) + LAP_S) % LAP_S) * RATE, n = Math.floor(x), t = x - n, t2 = t * t, t3 = t2 * t, row = (k: number) => (n + k + FRAMES) % FRAMES * LANES;
    const a = row(-1), b = row(0), c = row(1), d = row(2), wa = (2 * t2 - t3 - t) / 2, wb = (3 * t3 - 5 * t2 + 2) / 2, wc = (4 * t2 - 3 * t3 + t) / 2, wd = (t3 - t2) / 2;
    for (let i = 0; i < LANES; i++) sway[i] = wa * rehearsed[a + i]! + wb * rehearsed[b + i]! + wc * rehearsed[c + i]! + wd * rehearsed[d + i]!;
  };
  /** Turn a length of cloth from where it hangs at rest to its offset; it does not stretch, so it rises as it swings. Leaves its lower end in tip. */
  const swung = (length: THREE_NS.Vector3, lane: number, out: THREE_NS.Quaternion) => {
    const l = length.length();
    tip.set(length.x + sway[lane]!, 0, length.z + sway[lane + 1]!);
    const flat = Math.hypot(tip.x, tip.z), most = 0.8 * l;
    if (flat > most) tip.multiplyScalar(most / flat);
    tip.y = -Math.sqrt(l * l - Math.min(flat, most) ** 2);
    out.setFromUnitVectors(X.copy(length).divideScalar(l), Y.copy(tip).divideScalar(l));
  };
  return (time: number, into: Float32Array, from: number, mood: THREE_NS.Vector4, mien?: THREE_NS.Vector4, knack?: Float32Array) => {
    walkAt(time, stance); attend(time); recall(time);
    const { walk: w, lead, over, yaw, g, odd } = stance, idle = 1 - w, clock = time + seed * 50;
    const x0 = OX + stance.s * SX + stance.t * TX, z0 = OZ + stance.s * SZ + stance.t * TZ;
    // What a pause is for, eased in after the feet settle and out before they leave.
    const { pause, shift, examine } = poise;
    const reading = who.right === "phone" ? 1 - 0.85 * ease(0.55, 0.62, frac(clock / 23)) * ease(0.86, 0.79, frac(clock / 23)) : 0;
    const breath = Math.sin(clock * (1.45 + 0.3 * seed));
    const lean = 0.012 + who.stoop * 0.5 + 0.022 * w;
    q.setFromEuler(e.set(0, yaw, 0));
    root.compose(p.set(x0, FLOOR_Y, z0), q, scale);
    carriage(shift, examine);
    stride();
    const swing = swinging();

    // Where to look. Along the way, mostly; at the shop, the reliefs, a friend, a screen.
    const glance = Math.sin(Math.floor(clock / 5.3) * 2.4 + seed * 9) * ease(0.1, 0.24, frac(clock / 5.3)) * ease(0.62, 0.46, frac(clock / 5.3));
    const say = who.left === "talk" ? ease(-0.15, 0.55, drift(time * 0.9, 0.93)) : 0, beat = drift(time * 3.1, seed);
    let toFriend = 0;
    let gy = 0.42 * glance + 0.06 * drift(clock, seed), gx = who.chin + 0.05 * Math.abs(glance) + 0.02 * drift(clock * 0.8, seed + 0.4), eyes = 0.5 * glance;
    if (loop) {
      const { s, t } = stance, west = yaw - yawOf(1, 0), north = Math.cos(west) > 0;
      // Passing the lit window or the relief opposite: some turn to it.
      const near = north ? bell(s - 7.4 - 1.5 * seed, 1.9) * ease(-0.6, -1.0, t) : bell(s - 21 + 3 * seed, 2.4) * ease(0.5, 0.9, t);
      if (seed < 0.6 || !north) gy += w * near * 0.72 * (1 - Math.abs(pair));
      if (pair) {
        toFriend = ease(-0.1, 0.5, drift(time * 0.9, 0.31 + 0.2 * pair)) * (pair > 0 ? 0.8 : 1);
        // North-bound the friend walks on her right; the loop turns clockwise so it stays that way.
        gy = lerp(gy * 0.5, -pair * 0.82, toFriend * 0.9); gx += 0.035 * pair * toFriend + 0.05 * Math.sin(time * 5.2) * ease(0.75, 1, Math.sin(time * 0.47)) * toFriend;
        eyes = lerp(eyes, -pair * 0.6, toFriend);
      }
      if (stance.act === "look") gy += pause * 0.75 * settle(stance.rest / 1.7, seed + 0.2);
      else { gx += pause * 0.42; gy += pause * (stance.act === "watch" ? 0.22 : -0.06); eyes *= 1 - pause; }
    } else if (reading) {
      gx = lerp(gx, 0.46 + 0.02 * drift(clock, seed), reading); gy = lerp(0.8 * settle(clock / 1.9, seed), -0.06, reading); eyes = lerp(eyes, 0, reading);
    } else {
      gy = 0.48 * settle(clock / 2.9, seed); gx = 0.1 + 0.2 * settle(clock / 3.7, seed + 0.5) + 0.06 * examine; eyes = 0.4 * settle(clock / 1.3, seed + 0.7);
    }
    gy = clamp(gy, -1.05, 1.05);
    const twist = 0.15 * swing, slack = 0.012 * breath * (0.4 + 0.6 * idle), talkNod = 0.03 * drift(clock * 1.7, seed);
    set(SPINE, PELVIS, lean * 0.5 + 0.02 * examine, 0.42 * twist + 0.1 * gy * idle, -0.02 * w * over - 0.05 * shift);
    set(CHEST, SPINE, lean * 0.6 + who.stoop * 0.8 + slack + 0.1 * reading, 0.78 * twist + 0.12 * gy, -0.018 * w * over - 0.035 * shift + (who.carry === "tote" ? -0.025 * who.carrySide : 0));
    const facing = gy - 1.2 * twist * 0.8 - 0.22 * gy + 0.085 * w * lead;
    set(NECK, CHEST, 0.4 * gx - lean * 0.6 - who.stoop * 0.4, 0.42 * facing, 0.01 * w * over);
    set(HEAD, NECK, 0.6 * gx - lean * 0.6 - who.stoop * 0.6 + 0.008 * w * Math.cos(TAU * g) + talkNod * Math.abs(pair) + 0.04 * beat * say, 0.58 * facing, -0.06 * gy + 0.025 * drift(clock * 0.7, seed + 0.9) + 0.03 * shift - 0.05 * pair * toFriend * (1 - say));
    set(LOCKS, HEAD, -0.5 * gx - clamp(sway[LOCK_LANE + 1]!, -0.4, 0.12), -0.25 * facing, clamp(sway[LOCK_LANE]!, -0.4, 0.4));

    // A bag swings by its own weight: out from the body but hardly into it; held in front, hardly back. The hand that holds it
    // goes with it, so the handle stays in the fingers.
    const ahead = clamp(sway[BAG_LANE + 1]!, clasped ? -0.03 : who.carry === "handbag" ? -0.06 : -0.32, 0.32), aside = who.carrySide * clamp(who.carrySide * sway[BAG_LANE]!, who.carry === "tote" ? -0.02 : -0.04, 0.2);
    plumb.setFromEuler(e.set(-ahead, 0, aside, "YXZ"));
    const chest = M[CHEST]!.elements, chestYaw = Math.atan2(chest[8]!, chest[10]!), reach = !who.carry && loop && stance.act === "phone" ? pause : 0;
    let pointing = 0;
    for (const i of [0, 1] as const) {
      const s = i ? -1 : 1, b = ARM[i]!, bagged = who.carry && who.carrySide === s, own = i ? who.right : who.left, a = arms[i]!;
      const rest = ARMS[bagged && who.carry === "handbag" ? "crook" : bagged && who.carry === "tote" ? "shoulder" : bagged && own !== "clasp" ? "grip" : own];
      for (let k = 0; k < 6; k++) a[k] = rest[k]!;
      // The arm falls behind the leg; the forearm behind the arm. Loads, pockets and straps calm it.
      const free = own === "hang" && !bagged ? 1 : own === "talk" ? 0.25 : bagged && who.carry === "briefcase" ? 0.42 : 0.16, back = -s * swing;
      const lag = -s * w * Math.cos(Math.PI * (g + odd - 0.26));
      a[0]! += who.swing * free * back * (back > 0 ? 1 : 0.85) + 0.02 * idle * drift(clock, seed + i * 0.3); a[1]! += 0.02 * Math.abs(swing) * free;
      a[3]! += free * (0.2 * lag + 0.1 * w); a[5]! += 0.1 * free * lag;
      const mix = (to: ArmPose, k: number) => { for (let j = 0; j < 6; j++) a[j] = lerp(a[j]!, to[j]!, k); };
      if (own === "talk") {
        // Speaking hands: rise with a phrase, open, fall back to the side.
        mix(ARMS.hang, 1 - say);
        a[0]! += who.swing * 0.5 * back * (1 - say); a[0]! += 0.16 * beat * say; a[2]! += 0.24 * drift(time * 2.3, 0.2) * say; a[3]! += 0.26 * drift(time * 2.7, 0.6) * say; a[4]! += 0.4 * beat * say; a[5]! += 0.25 * drift(time * 3.7, 0.1) * say;
      }
      if (loop && pause > 0) {
        if (stance.act === "phone" && i === 1 && !bagged) mix(ARMS.phone, pause);
        if (stance.act === "watch" && i === 0) mix(ARMS.watch, pause);
      }
      if (own === "phone") { mix(ARMS.crook, (1 - reading) * 0.35); a[3]! += 0.02 * drift(clock * 2, 0.5); }
      if (own === "strap") a[3]! += 0.03 * swing;
      // At the window she frees a hand now and then to point at something.
      if (own === "clasp" && i === 1) { const look = frac(time / 16 + seed * 3), k = ease(0.4, 0.46, look) * ease(0.66, 0.6, look); pointing = k; mix([0.95, 0.12, 0.2, 0.85, 0.1, -0.2], k); }
      set(b, CHEST, -a[0]!, 0, s * a[1]!, "XZY", 0, 0.003 * breath + 0.004 * a[0]! + 0.006 * idle * Math.max(0, drift(clock * 0.8, seed + 0.15)) + 0.007 * say * Math.max(0, beat), 0.012 * a[0]!);
      tmp.makeRotationY(-s * a[2]!); M[b]!.multiply(tmp);
      set(b + 1, b, -a[3]!, s * a[4]! * 0.6, 0, "XYZ");
      set(b + 2, b + 1, -a[5]!, s * a[4]! * 0.4, 0, "XYZ");
      if (own === "clasp") { aimQ.setFromAxisAngle(UP, chestYaw).premultiply(plumb).multiply(toClasp[i]); aim(b + 2, i ? 1 - pointing : 1); }
      else if (bagged && carried) { aimQ.setFromEuler(e.set(0, 0, s * 0.05)).premultiply(plumb); aim(b + 2, 1); }
      if (own === "strap") { aimQ.setFromRotationMatrix(M[CHEST]!).multiply(toStrap); aim(b + 2, 0.85 * (1 - reach)); }
      if (i && !bagged && (own === "phone" || reach > 0)) { aimQ.setFromRotationMatrix(M[CHEST]!).multiply(toRead); aim(b + 2, own === "phone" ? 0.4 + 0.6 * reading : reach); }
    }
    if (knack) knack[index] = clasped ? pointing : who.left === "talk" ? say : ease(0.12, 0.42, reach);

    for (let k = 0; k < PANELS; k++) {
      const a = hang.top[k]!;
      p.set(a[0], a[1] - HIP_Y, a[2]).applyMatrix4(M[PELVIS]!);
      swung(upper[k]!, k * 2, q);
      M[DRAPE + k]!.compose(p, q, one);
      p.add(tip);
      if (!hang.short) swung(lower[k]!, REACH + k * 2, q);
      M[DRAPE + PANELS + k]!.compose(p, q, one);
    }
    if (who.carry) {
      // A bag hangs plumb from its grip and swings by its own weight.
      const i = who.carrySide > 0 ? 0 : 1, s = who.carrySide, b = ARM[i]!, loose = who.top.loose, out = who.carry === "tote" ? 0.1 : who.carry === "handbag" ? 0.02 : 0.05;
      let heading = 0;
      if (who.carry === "handbag") {
        // Over the forearm: its handles lie across the sleeve, wherever that points.
        const sleeve = M[b + 1]!.elements;
        heading = Math.atan2(-sleeve[4]!, -sleeve[6]!) + Math.PI / 2;
        p.set(s * loose * 0.8, -0.185, 0.051).applyMatrix4(M[b + 1]!);
      } else if (who.carry === "tote") p.set(s * (0.012 + loose), 0.062, 0).applyMatrix4(M[b]!);
      else {
        barOf(i, p);
        // In both hands it hangs between them; when one lets go it slides to the other.
        if (clasped) { heading = chestYaw + Math.PI / 2; p.lerp(barOf(i ? 0 : 1, otherAt), 0.5 * (1 - pointing)); }
        p.y -= 0.005;
      }
      Q.setFromEuler(e.set(0.012 * drift(clock * 1.6, seed), heading, s * out + 0.012 * drift(clock * 1.3, seed + 0.2), "YXZ"));
      q.copy(plumb).multiply(Q);
      M[BAG]!.compose(p, q, one);
    }
    const drawn = !who.carry && loop && stance.act === "phone" ? ease(0.3, 0.45, pause) : 0;

    for (let b = 0; b < BONES; b++) {
      const j = joint[b]!;
      if (b !== BAG) M[b]!.multiply(tmp.makeTranslation(-j[0], -j[1], -j[2]));
      else if (!who.carry) {
        // The phone, out of the pocket only while it is read: shrunk into the palm otherwise.
        const y = WRIST_Y - PHONE[1] * small, x = -(cut.shoulder + 0.014 + who.top.loose * 0.6) + PHONE[0] * small, z = PHONE[2] * small;
        M[b]!.copy(M[ARM[1] + 2]!).multiply(tmp.makeTranslation(x, y, z)).multiply(tmp.makeScale(drawn, drawn, drawn)).multiply(tmp.makeTranslation(-x, -y, -z));
      }
      tmp.multiplyMatrices(root, M[b]!).toArray(into, from + b * 16);
    }
    const blink = frac(clock / (3.1 + 1.7 * seed)) * (3.1 + 1.7 * seed), low = reading || (stance.act !== "look" && loop) ? 0.45 * Math.max(reading, pause) : 0;
    // Shut fast, opened slower. Eyes are never quite still.
    mood.x = Math.max(low, ease(0, 0.07, blink) * ease(0.25, 0.1, blink));
    mood.y = clamp(eyes + 0.09 * settle(clock * 1.7, seed + 0.3), -1, 1); mood.z = -low * 0.8 + 0.16 * (1 - low) * settle(clock * 1.1, seed + 0.6);
    // Syllables while she speaks; a smile that comes and goes with the talk; brows with a glance or a point made.
    mien?.set(say * (0.2 + 0.8 * Math.abs(Math.sin(time * 11.3 + 1.4 * Math.sin(time * 4.1)))) * ease(-0.75, 0, drift(time * 2.6, 0.4)),
      pair ? 0.15 + 0.75 * toFriend : 0.25 * drift(clock * 0.4, seed + 0.7), 0.5 * Math.abs(glance) + 0.7 * say * Math.max(0, beat) - 0.35 * low,
      (1 - Math.min(1, low * 2.5)) * (1 - 0.8 * toFriend) * ease(-0.25, 0.25, drift(clock * 0.55, seed + 0.6)));
  };
}

/* ---------------------------------------------------------------- light and cloth --------------------------------- */

const f = (v: number) => v.toFixed(5);
/** Shared by the look and its depth twin: the ordered dither of the crowd's near-camera fade. */
const FADE_GLSL = /* glsl */ `if (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))>=vShown) discard;`;

/** Faces in the order of the cast, millimetres: half a brow's thickness, its arch, how far the upper lid opens, the lift of the mouth's corners. */
const TRAITS: ReadonlyArray<readonly [number, number, number, number]> = [
  [2.0, 3.2, 6.4, 1.8], [2.8, 1.4, 5.4, 1.0], [2.1, 2.2, 6.6, 2.2], [2.3, 3.0, 6.3, 2.8], [3.1, 1.6, 5.8, 2.1],
  [2.9, 2.3, 6.0, 1.3], [1.9, 2.8, 6.1, 1.4], [3.0, 1.8, 5.1, 2.4], [2.1, 2.6, 6.2, 1.5], [3.0, 2.0, 5.7, 1.5],
];

/** What years and habit leave, in the same order: age 0..1, beard shadow, tilt of the brows (+ lifts their outer ends), fullness of the lips. */
const YEARS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.12, 0, 0.5, 1], [0.7, 0.5, -0.7, 0.8], [0.15, 0, 1, 1.05], [0.2, 0, 0.3, 1.1], [0.15, 0.32, -0.3, 0.95],
  [0, 0.12, 0.2, 1], [0.15, 0, 0.3, 0.95], [1, 0.55, 0.9, 0.65], [0.35, 0, -0.2, 1], [0.25, 0.65, -0.5, 1.05],
];

/** Eyes, in the same order: how marked the fold of the upper lid is, how far the eye's outer end rises (mm per mm), a dark to a lighter brown. */
const LIDS: ReadonlyArray<readonly [number, number, number]> = [
  [0.8, 0.055, 0.35], [0.45, 0.03, 0.2], [0.25, 0.06, 0.3], [1, 0.05, 0.75], [0.35, 0.045, 0.15],
  [0.2, 0.05, 0.4], [0.6, 0.058, 0.25], [0.9, 0.015, 0.5], [0.7, 0.05, 0.1], [0.5, 0.04, 0.3],
];

function material(THREE: ThreeNS, mood: THREE_NS.Vector4[], mien: THREE_NS.Vector4[], knack: Float32Array): THREE_NS.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "north-link-people",
    side: THREE.DoubleSide,
    uniforms: { mood: { value: mood }, mien: { value: mien }, knack: { value: knack } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      attribute vec4 wear;
      attribute vec3 dye, regrip, regripN;
      attribute float part;
      uniform float knack[${CAST.length}];
      uniform vec4 mood[${CAST.length}], mien[${CAST.length}];
      varying vec4 vWear, vMood, vMien;
      varying vec3 vDye, vBind, vNormalS, vPosS, vEye, vFacing, vAcross, vUp;
      varying float vShown, vPart;
      vec3 passage(vec3 v){ return vec3(v.x*${f(SX)}+v.z*${f(SZ)},v.x*${f(TX)}+v.z*${f(TZ)},v.y); }
      void main(){
        float other = knack[int(wear.w+.5)];
        #include <beginnormal_vertex>
        objectNormal += other*regripN;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        transformed += other*regrip;
        #include <skinning_vertex>
        vec3 world = (modelMatrix*vec4(transformed,1.)).xyz;
        vMood = mood[int(wear.w+.5)]; vMien = mien[int(wear.w+.5)]; vShown = vMood.w; vPart = part;
        // The viewer as this bone sees them: whom the eyes may meet.
        vFacing = transpose(mat3(skinMatrix))*(cameraPosition-world);
        // This bone's own right-to-left and upwards, in the passage: fine relief on a face is tilted along them.
        vAcross = passage(mat3(modelMatrix)*(mat3(skinMatrix)*vec3(1.,0.,0.))); vUp = passage(mat3(modelMatrix)*(mat3(skinMatrix)*vec3(0.,1.,0.)));
        vWear = wear; vDye = dye; vBind = position;
        vNormalS = passage(mat3(modelMatrix)*objectNormal);
        vPosS = passage(world-vec3(${f(OX)},${f(FLOOR_Y)},${f(OZ)}));
        vEye = passage(cameraPosition-vec3(${f(OX)},${f(FLOOR_Y)},${f(OZ)}));
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
        if (vShown<=0.) gl_Position = vec4(0.,0.,2.,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vWear, vMood, vMien;
      varying vec3 vDye, vBind, vNormalS, vPosS, vEye, vFacing, vAcross, vUp;
      varying float vShown, vPart;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), u = fract(p); u = u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);
      }
      float fade(float lo, float hi, float x){ return 1.-smoothstep(lo,hi,x); }
      float hump(float x, float w){ x /= w; return exp(-x*x); }
      /** Folds of cloth, 0 in the crease to 1 on the round of the fold; about a fold to a unit of p.x, long in p.y. */
      float folds(vec2 p){
        float n = abs(2.*noise(p+vec2(.9*noise(p.yx*.6+7.),0.))-1.);
        n = min(1.,n*1.7); return n*(2.-n);
      }
      const vec3 CREAM = vec3(1.,.905,.755), WARM = vec3(1.,.735,.45);
      const float LAMP[4] = float[4](5.08,11.06,17.45,23.96);
      const vec4 TRAITS[${CAST.length}] = vec4[${CAST.length}](${CAST.map((_, i) => `vec4(${TRAITS[i]!.map(f).join(",")})`).join(",")});
      const vec4 YEARS[${CAST.length}] = vec4[${CAST.length}](${YEARS.map((y) => `vec4(${y.map(f).join(",")})`).join(",")});
      // Brow colour, and 1 for a woman.
      const vec4 BROWS[${CAST.length}] = vec4[${CAST.length}](${CAST.map((who) => { const c = linear(who.hairTint); return `vec4(${f(c[0] * 0.55 + 0.02)},${f(c[1] * 0.55 + 0.013)},${f(c[2] * 0.55 + 0.009)},${who.woman ? "1." : "0."})`; }).join(",")});
      // The lids' fold, their tilt, the breadth of the nose's wings, how light the iris is.
      const vec4 LIDS[${CAST.length}] = vec4[${CAST.length}](${CAST.map((_, i) => { const [fold, tilt, iris] = LIDS[i]!; return `vec4(${[fold, tilt, BUILDS[i]!.wing, iris].map(f).join(",")})`; }).join(",")});
      /** How much of a pixel w wide at y lies between lo and hi. */
      float band(float lo, float hi, float y, float w){ return clamp((min(y+.5*w,hi)-max(y-.5*w,lo))/w,0.,1.); }
      /** The same for a disc of radius r, d from its middle. */
      float disc(float d, float r, float w){ return clamp((r-d)/w+.5,0.,1.)*min(1.,3.14*r*r/(w*w)); }
      // One face's own numbers, looked up once.
      vec4 years, trait, lids;
      /** The edges of the upper and the lower lid, millimetres from the eye's axis, u from its middle (+ outwards). */
      vec2 lidsAt(float u){
        float arch = max(0.,(u+14.)*(14.5-u)/203.), smile = max(vMien.y,0.);
        float foot = -(3.-.25*trait.w-.8*smile)*pow(arch,.85)+(lids.y-.008)*u;
        float top = mix(trait.z*.95-.5*smile+.6*max(vMien.z,0.),-2.9,vMood.x)*pow(arch,mix(.58,.8,vMood.x))+(lids.y+.008)*u;
        return vec2(max(top,foot),foot);
      }
      /** Height over the seam of the lips, their fullness here, how far they are parted. */
      vec3 mouthAt(vec2 m){
        float ax = abs(m.x), q = min(ax/23.,1.);
        return vec3(m.y+53.7-(trait.w*.4+vMien.y*1.5)*q*q-.35*sin(vWear.w*7.3)*m.x/23.,pow(max(1.-q*q,0.),.7)*years.w,4.6*vMien.x*max(1.-q*q*1.15,0.));
      }
      vec2 nostril(vec2 m){ vec2 n = vec2(abs(m.x)-6.5*sqrt(lids.z),m.y+35.4); return vec2(.9*n.x+.43*n.y,.9*n.y-.43*n.x); }
      /** Relief finer than the mesh, millimetres: rims and fold of the lids, wings of the nose, lips, and what habit has drawn. */
      float relief(vec2 m){
        float ax = abs(m.x), u = ax-31., y = m.y-2.2, smile = max(vMien.y,0.);
        vec2 L = lidsAt(u), n = nostril(m); vec3 M = mouthAt(m);
        float h = smoothstep(-15.,-8.,u)*fade(10.,18.,u)*(.55*hump(y-L.x-1.1,1.25)-.8*lids.x*(1.-.8*vMood.x)*hump(y-L.x-3.4-.04*u,.9)
          +.5*hump(y-L.y+1.5,1.2)-(.2+.5*years.x)*hump(y-L.y+6.+.02*u*u,1.7));
        float wing = length(vec2(ax-11.*lids.z,(m.y+31.)*.85));
        h -= .8*hump(wing-6.8,1.3)*smoothstep(11.,14.,ax)*smoothstep(-37.,-33.,m.y);
        h -= 1.5*exp(-n.x*n.x/7.-n.y*n.y/2.4);
        h += (.32*hump(ax-3.4,1.3)-.3*hump(m.x,1.6))*hump(m.y+43.,4.);
        h += .75*M.y*hump(M.x-2.5*M.y,1.9)+1.05*M.y*hump(M.x+M.z+3.4*M.y,2.4)-1.1*hump(M.x+.5*M.z,1.)*fade(17.,25.,ax);
        h -= .7*exp(-(ax-24.5)*(ax-24.5)/9.-M.x*M.x/7.)+.5*hump(m.y+66.5,2.6)*hump(m.x,13.);
        h -= (.16+.75*years.x+.35*smile)*hump(ax-17.+(m.y+33.)*.55,2.1)*hump(m.y+41.,10.);
        return h-.35*years.x*smoothstep(26.,33.,m.y)*fade(50.,58.,m.y)*fade(24.,40.,ax)*pow(.5+.5*sin(m.y*.9+.004*m.x*m.x),6.);
      }
      // The passage as the lining sees it (astraIkebukuroVault.ts): washed vaults overhead, a lantern on every rib, the
      // shop window to the west, and warm light coming back off brick and floor. soft: how far light wraps round a form.
      vec3 light(vec3 q, vec3 n, float soft){
        float open = .5+.5*cos((q.x-2.05)*1.02);
        vec3 E = CREAM*(.205+.10*n.z)+CREAM*(.24+.22*open)*pow(max(.5+.5*n.z,0.),1.25);
        E += vec3(.95,.76,.53)*.15*max(-n.z+.35,0.)*fade(0.,1.7,q.z);
        for (int i=0;i<4;i++) {
          vec3 d = vec3(LAMP[i],0.,2.55)-q;
          float r2 = dot(d,d);
          E += WARM*2.1*max((dot(n,d)/sqrt(r2)+soft)/(1.+soft),0.)/(r2+.7);
        }
        // Brick wall to the east, bright and close: a broad side light that models faces.
        E += vec3(1.,.86,.66)*.17*max((n.y+soft)/(1.+soft),0.);
        vec3 d = vec3(clamp(q.x,7.,10.4),-3.27,clamp(q.z,.7,2.1))-q;
        float r2 = dot(d,d);
        E += vec3(1.,.83,.60)*1.5*max((dot(n,d)/sqrt(r2+.01)+soft)/(1.+soft),0.)/(r2+.75);
        return E*(.80+.20*smoothstep(0.,.7,q.z));
      }
      vec3 room(vec3 q, vec3 r){
        float up = smoothstep(-.15,.75,r.z), open = .5+.5*cos((q.x+r.x*1.4-2.05)*1.02);
        return mix(vec3(.24,.205,.15),CREAM*(.42+.42*open),up)+vec3(1.,.8,.55)*.9*pow(max(dot(r,normalize(vec3(clamp(q.x,7.,10.4)-q.x,-3.2-q.y,1.4-q.z))),0.),12.)*step(abs(q.x-8.7),4.);
      }
      /** Tilt n by the slope of a height h (metres) over the surface. */
      vec3 emboss(vec3 n, float h, vec3 p){
        vec3 px = dFdx(p), py = dFdy(p), a = cross(py,n), b = cross(n,px);
        float det = dot(px,a);
        return normalize(abs(det)*n-sign(det)*(dFdx(h)*a+dFdy(h)*b));
      }
      void main(){
        ${FADE_GLSL}
        vec3 V = vEye-vPosS, N = normalize(vNormalS), albedo = vDye;
        if (!gl_FrontFacing) N = -N;
        float dist = length(V), px = max(length(fwidth(vBind)),1e-5), near = 1.-smoothstep(.0012,.006,px);
        // Millimetres of bind pose per pixel, across and up, a quarter wide for a softer filter. Depth stays out of it: a
        // cheek turning away must not blur the eyes.
        vec2 mm = max(vec2(length(vec2(dFdx(vBind.x),dFdy(vBind.x))),length(vec2(dFdx(vBind.y),dFdy(vBind.y))))*1250.,vec2(.3));
        V /= max(dist,1e-4);
        int kind = int(vWear.x+.5);
        float soft = .22, gloss = .03, sharp = 12., sheen = 0., cavity = 1., scatter = 0., thin = 0.;
        vec3 b = vBind, extra = vec3(0.);
        float person = vWear.w*7.3;
        if (kind==${FACE} || kind==${SKIN}) {
          soft = .2; gloss = .024; sharp = 15.; scatter = 1.; sheen = .03;
          // Blood lies unevenly under skin, in patches of a centimetre or two; pigment hardly varies. Gone before it could speckle.
          float patchy = noise(b.xy*60.+b.z*50.+person), grain = noise(b.xy*210.+b.z*160.+person);
          albedo *= mix(vec3(1.),vec3(.985+.03*patchy,.94+.10*patchy+.025*grain,.93+.11*patchy+.03*grain),near);
          int bit = int(vPart+.5);
          if (bit==${NAIL}) { gloss = .042; sharp = 42.; sheen = 0.; scatter = .5; }
          if (bit==${THIN}) thin = .32;
          if (kind==${FACE}) {
            // Features on the face's own surface, millimetres from the middle of the skull. Each is averaged over the pixel, so
            // with distance it softens into the right tone and neither shimmers nor drops out.
            vec2 m = vWear.yz;
            years = YEARS[int(vWear.w+.5)]; trait = TRAITS[int(vWear.w+.5)]; lids = LIDS[int(vWear.w+.5)];
            vec4 ink = BROWS[int(vWear.w+.5)];
            // The passage's axes are left-handed, hence the order.
            vec3 across = normalize(vAcross), up = normalize(vUp), ahead = normalize(cross(up,across));
            float z = (b.z-${f(FACE_Z)})*1000., ax = abs(m.x), side = m.x<0. ? -1. : 1., u = ax-31., y = m.y-2.2, fem = ink.w, w = max(mm.x,mm.y), close = 1.-smoothstep(1.2,3.5,w);
            float front = smoothstep(38.,58.,z), keep = front*(1.-smoothstep(10.,22.,w)), lid = vMood.x, smile = max(vMien.y,0.);
            // Relief tilts the light by its slope, taken across at least most of a pixel, and is let go before it is too fine to see.
            float e = clamp(w*.7,.35,1.5), h0 = relief(m);
            vec2 slope = clamp((vec2(relief(m+vec2(e,0.)),relief(m+vec2(0.,e)))-h0)/e,-1.,1.)*front*(1.-smoothstep(1.4,4.5,w));
            N = normalize(N-max(dot(N,ahead),0.)*(across*slope.x+up*slope.y));
            // Warm where blood is near: cheeks, the nose's tip and wings, the chin. Cooler round the eyes and a man's jaw, sallow above.
            albedo *= mix(vec3(1.),vec3(1.035,.84,.80),front*(.42*exp(-(u-6.)*(u-6.)/250.-(m.y+21.)*(m.y+21.)/210.)+.34*exp(-m.x*m.x/110.-(m.y+31.)*(m.y+31.)/45.)+.16*exp(-m.x*m.x/160.-(m.y+82.)*(m.y+82.)/90.)));
            albedo *= mix(vec3(1.),vec3(.93,.93,.97),front*.55*exp(-(u+3.)*(u+3.)/130.-(m.y+6.)*(m.y+6.)/40.));
            albedo *= mix(vec3(1.),vec3(.92,.95,.97),(1.-fem)*front*(1.-smoothstep(-52.,-34.,m.y)));
            float jaw = (1.-smoothstep(-43.,-30.,m.y+.16*ax))*smoothstep(-6.,34.,z)*(1.-.75*exp(-m.x*m.x/420.-(m.y+54.)*(m.y+54.)/40.));
            albedo *= mix(vec3(1.),vec3(.70,.755,.80),years.y*jaw*(.82+.36*mix(.5,noise(b.xy*420.),near)));
            albedo *= mix(vec3(1.),vec3(1.,.98,.935),front*smoothstep(22.,44.,m.y));
            // Oil on the forehead, down the nose and on the cheekbones; the rest of a face is matt.
            float oil = front*(.7*exp(-m.x*m.x/500.-(m.y-38.)*(m.y-38.)/260.)+exp(-m.x*m.x/22.)*smoothstep(-34.,-28.,m.y)*fade(8.,18.,m.y)+.55*exp(-(u-5.)*(u-5.)/90.-(m.y+13.)*(m.y+13.)/45.));
            gloss += .014*oil-.006; sharp += 13.*oil;
            // Broad shade that still reads across the passage: the sockets, deepest by the nose; the nose's flanks; under the
            // cheekbones; the turn of the face; the fold from nose to mouth; under the nose and the lower lip. Skin keeps its red in it.
            float fold = ax-17.+(m.y+33.)*.55;
            float shade = .17*exp(-u*u/270.-(m.y-6.)*(m.y-6.)/85.)+.16*exp(-(ax-14.5)*(ax-14.5)/30.-(m.y-7.)*(m.y-7.)/70.)
              +.10*exp(-(ax-12.5)*(ax-12.5)/16.-(m.y+15.)*(m.y+15.)/170.)+.10*exp(-(ax-45.)*(ax-45.)/150.-(m.y+42.)*(m.y+42.)/190.)
              +.06*(1.-smoothstep(40.,68.,z))+(.06+.15*years.x+.05*smile)*exp(-fold*fold/11.-(m.y+42.)*(m.y+42.)/90.)
              +(.03+.15*years.x)*exp(-(u+3.)*(u+3.)/90.-(m.y+9.5-.03*u*u)*(m.y+9.5-.03*u*u)/9.)
              +.12*years.x*close*smoothstep(26.,34.,m.y)*fade(48.,58.,m.y)*fade(24.,40.,ax)*pow(.5+.5*sin(m.y*.9+.004*m.x*m.x),6.)
              +.14*years.x*exp(-(ax-25.-.10*(m.y+60.))*(ax-25.-.10*(m.y+60.))/7.-(m.y+62.)*(m.y+62.)/60.)
              +.20*exp(-m.x*m.x/90.-(m.y+38.8)*(m.y+38.8)/8.)+.14*exp(-m.x*m.x/130.-(m.y+66.5)*(m.y+66.5)/14.);
            float wing = length(vec2(ax-11.*lids.z,(m.y+31.)*.85));
            shade += .15*hump(wing-6.9,1.4+.5*w)*smoothstep(11.,14.,ax)*smoothstep(-37.,-33.,m.y);
            albedo *= 1.-front*min(shade,.6)*vec3(.72,1.,1.08);
            vec2 n = nostril(m), wide = vec2(7.,2.2)+w*w*.4;
            albedo *= 1.-front*.66*sqrt(7.*2.2/(wide.x*wide.y))*exp(-n.x*n.x/wide.x-n.y*n.y/wide.y)*vec3(.86,1.,1.03);
            // Hair does not start at a line: roots thicken towards it over a centimetre or so, on the brow and at the temples.
            float roots = smoothstep(56.,73.,m.y+5.*noise(vec2(m.x*.32,m.y*.08))+.20*max(0.,62.-z))*step(0.,m.y);
            roots = max(roots,.75*fade(14.,34.,z+5.*noise(b.yz*300.))*smoothstep(-14.,8.,m.y));
            albedo *= 1.-.16*smoothstep(38.,62.,m.y);
            albedo = mix(albedo,ink.rgb*.8+albedo*.16,.58*roots);
            // Lips: colour gathers towards the seam and fades into the skin at their edge; the upper faces down and is the darker.
            vec3 M = mouthAt(m);
            float my = M.x, full = M.y, gape = M.z, bow = 1.2*exp(-(ax-4.5)*(ax-4.5)/12.)-.7*exp(-m.x*m.x/4.);
            float upper = band(0.,(5.2+bow)*full,my,mm.y+1.1), lower = band(-7.*full-gape,-gape,my,mm.y+1.4), lips = min(1.,upper+lower);
            albedo *= mix(vec3(1.),mix(vec3(.93,.73,.71),vec3(.90,.57,.56),fem),lips*keep*(.72+.28*hump(my+.5*gape,4.)));
            float seam = band(-.55-gape,.5,my,mm.y+.25)*fade(17.,24.5,ax);
            albedo *= 1.-keep*max(mix(.58,.9,min(1.,gape*.6))*seam,.13*upper+.2*exp(-(ax-23.8)*(ax-23.8)/9.-my*my/8.))*vec3(.88,1.,1.);
            // Speaking shows the edge of the teeth, in the lip's shadow.
            albedo = mix(albedo,vec3(.36,.33,.29),keep*.8*smoothstep(1.,3.,gape)*band(-.55*gape,-.3,my,mm.y+.3)*fade(8.,14.,ax));
            gloss += .022*lips*front*close; sharp += 12.*lips;

            // Eyes. The lids' edges open on a ball that is lit as a ball, in the lids' own shadow; the iris lies a little behind it.
            float inner = u+14., outer = 14.5-u, within = smoothstep(-.4,.9,min(inner,outer));
            vec2 L = lidsAt(u); float top = L.x, foot = L.y;
            // Someone who notices you, close by and nearly ahead, meets your eye for a while.
            vec3 to = normalize(vFacing);
            float meet = vMien.w*fade(3.5,5.5,dist)*smoothstep(.80,.92,to.z);
            vec2 look = mix(vec2(vMood.y*3.4,vMood.z*2.),clamp(12.*to.xy,vec2(-4.4,-2.),vec2(4.4,2.)),meet);
            float eye = band(foot,top,y,mm.y+.25)*within*keep;
            vec2 cornea = vec2(m.x-31.*side,y-1.9)-look, at = cornea-1.2*clamp(to.xy/max(to.z,.45),-1.2,1.2);
            float r = length(at), iris = disc(r,5.7,w+.6), pupil = disc(r,2.,w+.4);
            vec3 white = mix(vec3(.54,.50,.465),vec3(.50,.27,.235),.8*fade(1.,4.5,inner))*(.70+.30*smoothstep(0.,7.,min(inner,outer)));
            vec3 brown = mix(vec3(.075,.036,.018),vec3(.17,.085,.042),lids.w)*(.65+.75*fade(-4.5,3.,at.y))*(1.-.55*smoothstep(3.9,5.5,r));
            float roofed = (.36+.64*smoothstep(-.6,4.8,top-y))*(.80+.20*smoothstep(0.,1.8,y-foot));
            // The lid itself: thinner skin, a shade darker and pinker, folded where it opens; a wet pink rim below.
            float reach = smoothstep(-15.,-9.,u)*fade(12.,18.,u)*keep;
            albedo *= mix(vec3(1.),vec3(.95,.885,.88),reach*band(top,top+3.6,y,mm.y+1.));
            albedo *= 1.-.24*lids.x*(1.-.8*lid)*reach*band(top+2.9+.04*u,top+3.9+.04*u,y,mm.y+.5)*vec3(.8,1.,1.05);
            albedo *= mix(vec3(1.),vec3(1.02,.83,.80),band(foot-1.3,foot,y,mm.y+.4)*within*keep);
            albedo = mix(albedo,mix(white,mix(brown,vec3(.006),pupil),iris)*mix(roofed,sqrt(roofed),iris),eye);
            N = normalize(mix(N,normalize(across*(m.x-31.*side)/13.+up*(m.y-4.)/13.+ahead),.85*eye));
            soft = mix(soft,.45,eye); scatter = mix(1.,.2,eye); sheen *= 1.-eye; gloss = mix(gloss,.03,eye); sharp = mix(sharp,24.,eye);
            // Lashes: a soft dark edge, fuller outwards and on a woman; hardly any below.
            float lash = band(top-.25,top+mix(.8,1.45,fem)*(.6+.4*smoothstep(4.,24.,inner)),y,mm.y+.35)*smoothstep(-.5,4.,inner)*smoothstep(-2.,.8,outer);
            float under = band(foot-.7,foot,y,mm.y+.4)*smoothstep(4.,16.,inner)*smoothstep(-1.,1.,outer);
            albedo *= 1.-keep*max(mix(.66,.82,fem)*lash,.17*under);
            // The lanterns ahead, small on the cornea and always where they would be seen; a thread of light along the tears.
            vec3 glow = vec3(0.);
            for (int i=0;i<4;i++) {
              vec3 d = vec3(LAMP[i],0.,2.55)-vPosS; float r2 = dot(d,d);
              glow += d/sqrt(r2)*max(dot(d,ahead)/sqrt(r2),0.)/(r2+1.);
            }
            vec3 H = normalize(normalize(glow+ahead*.002)+V);
            vec2 spot = vec2(dot(H,across),dot(H,up))*7.8;
            spot *= min(1.,4.2/max(length(spot),.01));
            extra += CREAM*eye*(.55*disc(length(cornea-spot),.85,w+.3)*smoothstep(.004,.04,length(glow))+.06*close*band(foot,foot+.6,y,mm.y+.2)*(1.-lid));

            // Brows of short hairs, in the colour of the hair, thinning to the temple.
            float ba = u+2., bl = m.y-20.-1.6*vMien.z-(.035+.045*years.z)*ba-trait.y*exp(-(ba-7.)*(ba-7.)/60.), thick = trait.x*(1.-.55*smoothstep(4.,17.,ba));
            float hairs = mix(noise(vec2(m.x*1.6-m.y*.9,m.y*.35)),.5,smoothstep(.5,1.4,w));
            float brow = band(-thick,thick,bl,mm.y+1.9)*smoothstep(-16.,-8.,ba)*(1.-smoothstep(8.,18.,ba));
            albedo = mix(albedo,ink.rgb,brow*keep*(.48+.44*hairs));
          }
          albedo = min(albedo,vec3(.86));
        } else if (kind==${HAIR}) {
          // Locks, then strands, then single hairs, each only while it spans pixels; two highlights slide along them, broken
          // by the locks, the lower one in the colour of the hair.
          float fine = fade(.0006,.0016,px), mid = fade(.003,.009,px);
          float clump = noise(vec2(vWear.y*1.3+person,vWear.z*1.6+person)), strand = mix(.5,noise(vec2(vWear.y*4.7+person,vWear.z*2.4)),mid), hairs = mix(.5,noise(vec2(vWear.y*26.+person,vWear.z*3.)),fine);
          float lay = .45*clump+.35*strand+.20*hairs;
          albedo *= .42+1.12*lay; albedo += .006;
          vec3 T = normalize(vec3(.02,0.,-1.)-N*dot(N,vec3(.02,0.,-1.))+vec3(.002,0.,0.));
          vec3 L = normalize(vec3(.12,.35,1.)), H = normalize(L+V);
          float th = dot(T,H)+.34*(lay-.5);
          float s1 = pow(max(0.,1.-(th-.06)*(th-.06)),44.), s2 = pow(max(0.,1.-(th+.14)*(th+.14)),15.);
          extra = CREAM*(.05*s1+.75*s2*(vDye+.012))*(.25+1.1*lay*lay)*(.35+.65*max(N.z+.35,0.));
          N = normalize(N+(.55*(clump-.5)+.45*mid*(strand-.5))*normalize(cross(T,N)+1e-4));
          soft = .25; gloss = .012; cavity = .86;
        } else if (kind==${SCREEN}) {
          vec2 g = vec2(0.,fract(vWear.z*60.));
          albedo = vec3(.02);
          extra = mix(vec3(.62,.72,.80),vec3(.18,.24,.30),step(.45,g.y)*step(hash(vec2(3.,floor(vWear.z*60.))),.7)*step(abs(vWear.y),.026))*.9;
        } else if (kind==${METAL}) {
          albedo *= .4; extra = vDye*room(vPosS,reflect(-V,N))*.9; gloss = .2; sharp = 60.;
        } else if (kind==${LEATHER}) {
          float grain = noise(b.zy*420.+b.x*200.)*.6+noise(b.zy*150.+b.x*90.)*.4;
          albedo *= .9+.2*mix(.5,grain,near);
          N = emboss(N,.00022*grain*near,vPosS);
          gloss = .055; sharp = 34.;
        } else if (kind==${PAPER}) {
          albedo *= .97+.05*noise(b.zy*60.); soft = .4;
        } else {
          // Cloth. Folds come from where a garment is pulled or crushed: hanging from the hip, drawn from shoulder to button,
          // bunched at the elbow, behind the knee and over the shoe. Then the weave of each stuff once it can be seen.
          vec3 c = b+person;
          int part = int(vPart+.5);
          // Folded about the middle so nothing jumps down the back; b.x keeps the two sides different.
          float a = abs(atan(b.x,b.z)), crease, deep, firm = kind==${KNIT} ? .8 : kind==${COTTON} ? 1.15 : 1.;
          gloss = .004; sharp = 6.;
          if (part==${BODY}) {
            float hang = fade(.78,1.0,b.y), waist = hump(b.y-1.05,.07);
            float fall = folds(vec2(a*4.1+b.x*3.+c.x,b.y*1.5+person)), drawn = folds(vec2(abs(b.x)*10.+b.y*11.+b.z*4.+c.x*.3,b.y*5.-abs(b.x)*9.+person));
            crease = mix(drawn,fall,hang); deep = mix(.0030+.0022*waist,.0058,hang);
          } else if (part==${SLEEVE}) {
            crease = folds(vec2((b.y+.5*b.z)*23.+person,abs(b.x)*8.-b.z*9.+b.x*3.));
            deep = .0015+.0050*hump(b.y-1.09,.085)+.0028*hump(b.y-.90,.04)+.0024*hump(b.y-1.30,.05);
          } else if (part==${LEG}) {
            crease = folds(vec2((b.y-.35*b.z)*20.+b.x*7.+person,b.x*9.+b.z*8.));
            deep = .0013+.0042*hump(b.y-.47,.075)+.0046*fade(.10,.25,b.y)+.0034*smoothstep(.70,.84,b.y);
          } else { crease = folds(vec2(a*3.+c.y*5.+b.x*6.,c.y*11.)); deep = .0012; }
          deep *= firm;
          float seen = fade(.005,.016,px), h = deep*crease*seen;
          // In a crease the light is shut out: this reads at a distance where the slope alone would not.
          cavity = 1.-.46*min(1.,deep/.0058)*(1.-crease)*fade(.008,.03,px);
          if (part==${BODY}) {
            // Turned hem, and the side seam below the arm.
            float line = band(.0225,.0255,vWear.z,px)+band(-.0014,.0014,(a-1.62)*.17,px)*fade(1.12,1.2,b.y);
            cavity *= 1.-.38*min(1.,line);
          }
          if (kind==${KNIT}) {
            bool rib = vWear.z>5.;
            vec2 k = rib ? vec2(a*26.,c.y*0.) : vec2((abs(b.z)>.05 ? b.x : b.z)*150.,b.y*190.);
            float loops = rib ? .5+.5*sin(k.x*6.283) : abs(sin(k.x*3.1416))*(.55+.45*abs(sin(k.y*3.1416+1.5*abs(fract(k.x)-.5))));
            loops = mix(.55,loops,rib ? fade(.006,.02,px) : fade(.0011,.0026,px));
            h += (rib ? .0014 : .0011)*loops; albedo *= .74+.44*loops; sheen = .10; soft = .34;
          } else if (kind==${WOOL}) {
            float tw = sin((b.x+b.y+b.z*.8)*1500.)*.5+.5, fluff = noise(c.xy*330.+c.z*210.);
            tw = mix(.5,tw,fade(.0006,.0016,px)); fluff = mix(.5,fluff,near);
            h += .00016*tw+.00035*fluff*near; albedo *= .86+.12*tw+.16*fluff; albedo = albedo*.97+.004; sheen = .11; soft = .28;
          } else {
            float tw = sin((b.x*.8+b.y*1.2+b.z)*2100.)*.5+.5, wash = noise(c.xy*vec2(9.,5.)+c.z*7.);
            tw = mix(.5,tw,fade(.0005,.0012,px));
            h += .00012*tw; albedo *= .86+.14*tw+.13*wash; sheen = .04; gloss = .012; sharp = 9.; soft = .2;
          }
          N = emboss(N,h,vPosS);
          albedo *= .95+.10*noise(c.xy*vec2(13.,8.)+c.z*9.);
        }
        float ndv = clamp(dot(N,V),0.,1.), rim = pow(1.-ndv,3.);
        vec3 E = light(vPosS,N,soft);
        if (scatter>0.) {
          // Light bleeding through skin: red reaches further round every edge.
          vec3 wide = light(vPosS,N,.72);
          E = mix(E,wide,vec3(.46,.20,.12)*scatter);
        }
        vec3 c = albedo*E*cavity;
        // What falls on the far side of an ear or a finger comes through it, red.
        if (thin>0.) c += albedo*vec3(.42,.09,.045)*light(vPosS,-N,.6)*thin;
        c += sheen*rim*(.35+vDye)*E+extra;
        float fr = gloss+(1.-gloss)*gloss*4.*pow(1.-ndv,5.);
        vec3 R = reflect(-V,N);
        c += room(vPosS,R)*fr*(.55+.45*smoothstep(-.2,.4,R.z));
        for (int i=0;i<4;i++) {
          vec3 L = normalize(vec3(LAMP[i],0.,2.55)-vPosS);
          c += WARM*gloss*2.4*pow(max(dot(N,normalize(L+V)),0.),sharp)*step(abs(LAMP[i]-vPosS.x),7.);
        }
        gl_FragColor = vec4(mix(c,vec3(.26,.256,.247),smoothstep(5.,48.,dist)*.33),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** GTAO draws normals with one override material; this twin keeps the same dither, so a faded person leaves no dark halo, and the same hands. */
function depthTwin(THREE: ThreeNS, mood: THREE_NS.Vector4[], knack: Float32Array): THREE_NS.MeshNormalMaterial {
  const twin = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending });
  twin.allowOverride = false;
  twin.onBeforeCompile = (shader) => {
    shader.uniforms.mood = { value: mood };
    shader.uniforms.knack = { value: knack };
    shader.vertexShader = shader.vertexShader.replace("void main() {", `attribute vec4 wear;\nattribute vec3 regrip, regripN;\nuniform vec4 mood[${CAST.length}];\nuniform float knack[${CAST.length}];\nvarying float vShown;\nvoid main() {\nvShown = mood[int(wear.w+.5)].w;\nfloat other = knack[int(wear.w+.5)];`)
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nobjectNormal += other*regripN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed += other*regrip;");
    shader.fragmentShader = shader.fragmentShader.replace("void main() {", `varying float vShown;\nvoid main() {\n${FADE_GLSL}`);
  };
  twin.customProgramCacheKey = () => "north-link-people-normal";
  return twin;
}

export interface NorthLinkPeople {
  /** Records for buildCrowd: where each person is, and the hook that dresses them. */
  dressing: {
    speed: number; contactY: number;
    sample(time: number, position: THREE_NS.Vector3, direction: THREE_NS.Vector3): boolean;
    wear(time: number, shown: number): void;
  }[];
  mesh: THREE_NS.SkinnedMesh;
  dispose(): void;
}

export const northLinkCount = (band: TimeBand): number => band === "morning" ? 10 : band === "midday" ? 8 : 6;

export function northLinkPeople(THREE: ThreeNS, band: TimeBand): NorthLinkPeople {
  const count = northLinkCount(band), cut = sewCast(count), geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(cut.pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(cut.nrm, 3));
  geometry.setAttribute("dye", new THREE.Float32BufferAttribute(cut.tint, 3));
  geometry.setAttribute("wear", new THREE.Float32BufferAttribute(cut.wear, 4));
  geometry.setAttribute("part", new THREE.Float32BufferAttribute(cut.part, 1));
  geometry.setAttribute("regrip", new THREE.Float32BufferAttribute(cut.regrip, 3));
  geometry.setAttribute("regripN", new THREE.Float32BufferAttribute(cut.regripN, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(cut.bone, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(cut.hold, 4));
  geometry.setIndex(cut.index);
  const mood = CAST.map(() => new THREE.Vector4(0, 0, 0, 0)), mien = CAST.map(() => new THREE.Vector4(0, 0, 0, 0)), knack = new Float32Array(CAST.length), look = material(THREE, mood, mien, knack), twin = depthTwin(THREE, mood, knack);
  const mesh = new THREE.SkinnedMesh(geometry, look);
  mesh.name = "north-link-people";
  mesh.userData = { gteki_role: "ambient_crowd", gteki_gtao_twin: twin, astraSkin: false };
  mesh.raycast = () => {};
  // Poses are written straight into the bone texture, in the group's space: no Bone objects in the scene to update.
  const slots = count * BONES, skeleton = new THREE.Skeleton(Array.from({ length: slots }, () => new THREE.Bone()), Array.from({ length: slots }, () => new THREE.Matrix4()));
  skeleton.computeBoneTexture();
  skeleton.update = () => {};
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(skeleton, new THREE.Matrix4());
  // The cast never leaves the passage, so the whole draw drops out with it.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(OX + 14.4 * SX - 0.6 * TX, FLOOR_Y + 1, OZ + 14.4 * SZ - 0.6 * TZ), 15.5);
  // The trajectory and fades run at every step. Bones, clothing and expressions
  // are sampled at an absolute time, once across the colour and depth passes.
  const due: number[] = [], posed: number[] = [];
  const poses = Array.from({ length: count }, (_, i) => poser(THREE, i));
  mesh.onBeforeRender = () => {
    let changed = false;
    for (let i = 0; i < count; i++) {
      const time = due[i];
      if (time === undefined || time === posed[i]) continue;
      poses[i]!(time, skeleton.boneMatrices!, i * BONES * 16, mood[i]!, mien[i]!, knack);
      posed[i] = time;
      changed = true;
    }
    if (changed) skeleton.boneTexture!.needsUpdate = true;
  };
  const dressing = Array.from({ length: count }, (_, i): NorthLinkPeople["dressing"][number] => {
    const at = newStance(), walkAt = planWalk(i), route = ROUTES[i]!;
    return {
      speed: "radius" in route ? route.step * route.cadence : 0, contactY: FLOOR_Y,
      sample(time, position, direction) {
        walkAt(time, at);
        position.set(OX + at.s * SX + at.t * TX, FLOOR_Y, OZ + at.s * SZ + at.t * TZ);
        direction.set(Math.sin(at.yaw), 0, Math.cos(at.yaw));
        return true;
      },
      wear(time, shown) {
        mood[i]!.w = shown;
        if (shown > 0) due[i] = time;
      },
    };
  });
  return { dressing, mesh, dispose() { geometry.dispose(); look.dispose(); twin.dispose(); skeleton.dispose(); } };
}
