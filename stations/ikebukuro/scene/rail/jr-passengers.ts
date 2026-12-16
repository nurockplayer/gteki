import type { SceneContext, SpawnPoint, StationScene } from "@gteki/scene-api";
import type { Edge, Node } from "@gteki/schema";
import type { Camera, Group, Vector3, WebGLRenderer } from "three";
import { contactShadow } from "../../../../apps/web/src/explorer/contactShadow.ts";
import { CAT_NPC_FADE } from "../../../../apps/web/src/explorer/followCamera.ts";
import { buildCrowd } from "../crowd.ts";
import { currentTimeBand } from "../time-band.ts";

/**
 * Riders on the JR preview islands (2026-12-16 JST; stop-and-go tempo 2026-12-17 JST). Art direction only: no passenger counts, timetable, door
 * positions or boarding. They load and unload with the JR chunk and use the station's own procedural commuters
 * (crowd.ts dressing, one instanced draw, no collision). With a DOM canvas and a renderer they add one instanced
 * blob contact shadow, under each rider only while their feet are on their island deck's flat height.
 *
 * Everyone stands on the island deck jr.ts builds, behind its tactile strip, clear of the stair and escalator wells
 * and their landings, the column line, the 1F walk links and the platform arrival points. Waiting riders keep their
 * feet planted (dressing speed 0: the crowd's idle sway, breath and head checks play); the two of a waiting pair now
 * and then turn a little toward each other, together. Pacing riders keep to their fixed safe loop (straight runs,
 * semicircle turns) in uneven bouts: each eases up to its own pace, walks its own distance, eases to a planted stop and
 * waits, now and then longer, slowly turning a little and back. The gait advances with the distance walked, a whole
 * number of steps per bout, so no one steps in place or skates. A rider's bouts add up to whole laps and repeat on a
 * cycle of its own from a start of its own, so no two set off in step. Everything is a pure function of time:
 * `riderAt` is still the constant-speed walk of a loop, for sampling its path; `riderPose` and `riderSteps` are drawn.
 */

type XY = [number, number];

/** One island deck in station ENU metres, as jr.ts lays it out. */
export interface RiderIsland {
  id: string;
  left: number;
  right: number;
  south: number;
  north: number;
  floor: number;
  columnX: number;
  columnYs: readonly number[];
  /** Flights through this deck: `low` is the y where the flight's lower end is, `high` the y of its deck landing. */
  wells: readonly { x: number; width: number; low: number; high: number }[];
  /** The Yamanote kit island: its own tactile line, fence and platform doors, so no one waits at either face. */
  kit: boolean;
}

/** Route lines and points on the island floor to keep clear. */
export interface RiderGuards {
  walks: readonly [XY, XY][];
  points: readonly XY[];
}

export interface RiderLoop {
  /** Loop centre line. */
  x: number;
  /** Straight run from `ya` to `yb`, turning on semicircles of radius `r` beyond each end. */
  ya: number;
  yb: number;
  r: number;
  /** Side of the centre line the northbound run is on. */
  hand: 1 | -1;
}

/** One bout: stand `wait` s (turning the body by up to `turn` rad and back when lingering), then walk `leg` m on, easing
 * up to `cruise` m/s and back down to a stop. */
export interface RiderBout { wait: number; turn: number; leg: number; cruise: number }

/** A walker's repeating rhythm: legs that add up to whole laps, eased over `rise` and `settle` s, every `period` s from `shift`. */
export interface RiderTempo { bouts: readonly RiderBout[]; rise: number; settle: number; period: number; shift: number }

/** A waiting pair's shared glance: both turn toward each other (`turn` rad each, signed) in the same windows. */
export interface RiderLook { period: number; shift: number; seed: number; turn: number }

export type JrRider =
  | { island: string; kind: "standing"; x: number; y: number; z: number; face: XY; look?: RiderLook }
  | { island: string; kind: "walking"; z: number; loop: RiderLoop; speed: number; offset: number; tempo: RiderTempo };
type Walker = Extract<JrRider, { kind: "walking" }>;

/** Clearances in metres, from a rider's centre (bodies are about 0.25 m in radius). */
export const RIDER = {
  /** From the deck edge: behind the bare islands' tactile band (0.25–0.585 m) with a body and a step to spare. */
  edge: 1.25,
  /** From the deck edge on the kit island (tactile line to 0.94 m, platform doors at the edge). */
  kitEdge: 2.4,
  walkerEdge: 1.9,
  /** From the 1F walk links (the routes to the stairs, lifts and platform arrivals). */
  corridor: 1.2,
  walkerCorridor: 1,
  /** From a stair or escalator opening, and from the landing apron past its top. */
  well: 0.8,
  apron: 3.2,
  landing: 0.5,
  column: 0.75,
  /** From platform arrival points and spawn points. */
  target: 3,
  /** From each island end, where the end stairs, escalators and lifts land. */
  ends: 4,
  /** Between people of different groups, and from a pacing loop's path. */
  groupGap: 1.6,
  walkerGap: 0.9,
  /** Loop centre offsets from the island's middle tried for pacing riders. */
  lanes: [2.2, 2.5, 2.8, 3.1],
  turn: [0.45, 0.6],
  loop: [10, 22],
  speed: [0.95, 1.25],
  groups: { bare: 3, kit: 1 },
  gap: [7, 14],
  /** Per island, so no island's riders depend on another's. */
  perIsland: 11,
  /**
   * Walkers' bouts: laps per cycle, mean leg (m), the chance a wait lingers, short and lingering waits (s), the body turn
   * while lingering (rad), easing up and down (s) and each leg's share of the rider's top speed.
   */
  tempo: { laps: 3, leg: 12, linger: 0.22, pause: [1.2, 3.8], long: [6, 15], turn: [0.18, 0.35], rise: [1.3, 1.8], settle: [1.4, 2], cruise: [0.88, 1] },
  /** A waiting pair's glance at each other: at most this body turn (rad), in a window of each cycle of this many seconds. */
  glance: { turn: 0.2, period: [10, 16] },
} as const;

/** Hidden when the cat comes this close (horizontal metres), as the station's staged people are. */
const CAT_CLEAR_M = 1;
/** The cat's body centre above its feet, for the crowd's camera-to-focus line. */
const CAT_FOCUS_M = 0.3;
/** Beyond this distance from the islands, past the fog, the riders are neither drawn nor updated. */
const VIEW_M = 160;
/** The concourse crowd's blob footprint, a little lighter on the open island decks. */
const RIDER_CONTACT ={ radiusM: 0.44, opacity: 0.3 } as const;
/** The floor whose render elevation is the island deck top in jr.ts. */
const RIDER_DECK_FLOOR = "jr-1f";

/**
 * The riders' contact shadow, as the concourse crowd's (scene.ts), only with a DOM canvas and a renderer; headless
 * hosts have neither. The crowd owns and disposes it.
 */
function riderContactShadow(renderer: WebGLRenderer | undefined) {
  if (typeof document === "undefined" || !renderer) return undefined;
  try {
    return contactShadow(RIDER_CONTACT.radiusM, RIDER_CONTACT.opacity);
  } catch {
    return undefined;
  }
}

function random(text: string) {
  let seed = 0x811c9dc5;
  for (const c of text) seed = Math.imul(seed ^ c.charCodeAt(0), 0x01000193);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rectGap = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) =>
  Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));

export function segmentGap(x: number, y: number, [ax, ay]: XY, [bx, by]: XY) {
  const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
  const t = length > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Each flight's deck opening, clamped to the island as jr.ts clamps its slabs, and the apron past its landing. */
export function islandOpenings(island: RiderIsland) {
  return island.wells.map(({ x, width, low, high }) => {
    const x0 = x - width / 2, x1 = x + width / 2, far = high + Math.sign(high - low) * RIDER.apron;
    return {
      well: { x0, x1, y0: Math.max(island.south, Math.min(low, high)), y1: Math.min(island.north, Math.max(low, high)) },
      apron: { x0, x1, y0: Math.min(high, far), y1: Math.max(high, far) },
    };
  });
}

/** The 1F walk links of the lane's own edges and the arrival, spawn and lift points on that floor. */
export function riderGuards(edges: readonly Edge[], nodes: readonly Node[], spawns: readonly SpawnPoint[], floor: number, floorId: string): RiderGuards {
  const on = (z: number | null | undefined) => z !== null && z !== undefined && Math.abs(z - floor) < 0.01;
  const walks = edges.filter(edge => edge.mode === "walk" || edge.mode === "gate").flatMap(edge =>
    edge.geometry.slice(1).flatMap((b, k) => {
      const a = edge.geometry[k]!;
      return on(a.z) && on(b.z) ? [[[a.x, a.y], [b.x, b.y]] as [XY, XY]] : [];
    }));
  const points: XY[] = [
    ...nodes.filter(node => node.kind === "platform" && node.floorId === floorId).map(node => [node.position.x, node.position.y] as XY),
    ...spawns.filter(spawn => Math.abs(spawn.z - floor) < 0.5).map(spawn => [spawn.x, spawn.y] as XY),
    ...edges.filter(edge => edge.mode === "elevator").flatMap(edge => edge.geometry.filter(p => on(p.z)).map(p => [p.x, p.y] as XY)),
  ];
  return { walks, points };
}

function placeable(island: RiderIsland, guards: RiderGuards, edge: number, walk: number) {
  const openings = islandOpenings(island);
  return (x: number, y: number) => {
    if (x < island.left + edge || x > island.right - edge) return false;
    if (y < island.south + RIDER.ends || y > island.north - RIDER.ends) return false;
    for (const { well, apron } of openings) {
      if (rectGap(x, y, well.x0, well.x1, well.y0, well.y1) < RIDER.well) return false;
      if (rectGap(x, y, apron.x0, apron.x1, apron.y0, apron.y1) < RIDER.landing) return false;
    }
    if (island.columnYs.some(cy => Math.hypot(x - island.columnX, y - cy) < RIDER.column)) return false;
    if (guards.walks.some(([a, b]) => segmentGap(x, y, a, b) < walk)) return false;
    return !guards.points.some(([px, py]) => Math.hypot(x - px, y - py) < RIDER.target);
  };
}

export const loopLength = ({ ya, yb, r }: RiderLoop) => 2 * (yb - ya) + 2 * Math.PI * r;

type Pose = { x: number; y: number; dx: number; dy: number };

/** Feet (ENU) and unit heading of a rider at `time` seconds, walkers at their constant `speed` (the loop's path by distance). */
export function riderAt(rider: JrRider, time: number, out: Pose = { x: 0, y: 0, dx: 0, dy: 1 }) {
  if (rider.kind === "standing") {
    out.x = rider.x;
    out.y = rider.y;
    [out.dx, out.dy] = rider.face;
    return out;
  }
  return loopAt(rider.loop, rider.offset + time * rider.speed, out);
}

/** Feet and unit heading `distance` metres around a loop from the start of its northbound run. */
function loopAt({ x, ya, yb, r, hand }: RiderLoop, distance: number, out: Pose) {
  const run = yb - ya, turn = Math.PI * r, lap = 2 * (run + turn);
  let s = distance % lap;
  if (s < 0) s += lap;
  if (s < run) {
    out.x = x + hand * r; out.y = ya + s; out.dx = 0; out.dy = 1;
  } else if ((s -= run) < turn) {
    const a = s / r;
    out.x = x + hand * r * Math.cos(a); out.y = yb + r * Math.sin(a); out.dx = -hand * Math.sin(a); out.dy = Math.cos(a);
  } else if ((s -= turn) < run) {
    out.x = x - hand * r; out.y = yb - s; out.dx = 0; out.dy = -1;
  } else {
    const a = (s - run) / r;
    out.x = x - hand * r * Math.cos(a); out.y = ya - r * Math.sin(a); out.dx = hand * Math.sin(a); out.dy = -Math.cos(a);
  }
  return out;
}

const ease = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const lerp = ([a, b]: readonly [number, number], u: number) => a + u * (b - a);

/** Seconds a bout's walk takes: half-cosine ramps cover half their time at `cruise`. */
const legSpan = ({ leg, cruise }: RiderBout, { rise, settle }: RiderTempo) => leg / cruise + (rise + settle) / 2;

/** Metres into a leg `t` s after setting off: speed eases up over `rise` s to `v` and back down over `settle` s to a stop. */
function legWalked(t: number, leg: number, v: number, rise: number, settle: number) {
  if (t < rise) return v * (t / 2 - rise / (2 * Math.PI) * Math.sin(Math.PI * t / rise));
  const brake = leg / v + (rise - settle) / 2;
  if (t < brake) return v * (t - rise / 2);
  const u = Math.min(t - brake, settle);
  return leg - v * settle / 2 + v * (u / 2 + settle / (2 * Math.PI) * Math.sin(Math.PI * u / settle));
}

const BEAT = { distance: 0, steps: 0, turn: 0 };
/**
 * A walker's place in its cycle at `time`: metres past its offset, the body turn, and (for a step of `step` m) steps
 * taken, a whole number per bout so each stop is planted. The cycle is whole laps and turns over halfway through the
 * first wait, while the rider stands still; only the steps carry its parity, and they stay within one cycle's worth (plus
 * one) for the GPU's float phase. No allocation.
 */
function beat({ tempo }: Walker, time: number, step: number) {
  const { bouts, rise, settle, period, shift } = tempo;
  const cycle = Math.floor((time + shift) / period);
  let t = Math.min(period, Math.max(0, time + shift - cycle * period)) + bouts[0]!.wait / 2, late = 0;
  if (t >= period) {
    t -= period;
    late = 1;
  }
  let distance = 0, steps = 0, whole = 0, total = 0, turn = 0, open = true;
  for (const bout of bouts) {
    const n = step > 0 ? Math.max(1, Math.round(bout.leg / step)) : 0;
    total += n;
    whole += bout.leg;
    if (!open) continue;
    const span = legSpan(bout, tempo);
    if (t < bout.wait) {
      turn = bout.turn ? bout.turn * ease(0.5, 2.5, t) * (1 - ease(bout.wait - 2.6, bout.wait - 0.6, t)) : 0;
      open = false;
    } else if ((t -= bout.wait) < span) {
      const d = legWalked(t, bout.leg, bout.cruise, rise, settle);
      distance += d;
      steps += n * d / bout.leg;
      open = false;
    } else {
      t -= span;
      distance += bout.leg;
      steps += n;
    }
  }
  // Late in a cycle, in the first half of its first wait, every leg is behind.
  BEAT.distance = distance + late * whole;
  BEAT.steps = steps + late * total + (total % 2) * (((cycle % 2) + 2) % 2);
  BEAT.turn = turn;
  return BEAT;
}

/** Body turn of a waiting pair member at `time`: shared windows in most cycles, eased in and out over 1.2 s. */
function glance({ period, shift, seed, turn }: RiderLook, time: number) {
  const u = (time + shift) / period, cycle = Math.floor(u), f = u - cycle;
  const h = cycle * 0.6180339887 + seed - Math.floor(cycle * 0.6180339887 + seed);
  if (h > 0.7) return 0;
  const start = 0.12 + 0.4 * h, length = (2.6 + 2 * h) / period, ramp = 1.2 / period;
  return turn * ease(start, start + ramp, f) * (1 - ease(start + length - ramp, start + length, f));
}

/** Feet (ENU) and unit heading of a rider at `time` seconds as drawn: walkers stop and go, waiting pairs glance. */
export function riderPose(rider: JrRider, time: number, out: Pose = { x: 0, y: 0, dx: 0, dy: 1 }) {
  let turn = 0;
  if (rider.kind === "standing") {
    riderAt(rider, time, out);
    if (rider.look) turn = glance(rider.look, time);
  } else {
    const { distance, turn: lean } = beat(rider, time, 0);
    loopAt(rider.loop, rider.offset + distance, out);
    turn = lean;
  }
  if (turn) {
    const c = Math.cos(turn), s = Math.sin(turn), dx = out.dx;
    out.dx = dx * c - out.dy * s;
    out.dy = dx * s + out.dy * c;
  }
  return out;
}

/** Gait steps a rider has taken by `time` for a step of `step` m (0 for anyone waiting); whole numbers are planted. */
export function riderSteps(rider: JrRider, time: number, step: number) {
  return rider.kind === "standing" ? 0 : beat(rider, time, step).steps;
}

/** A walker's bouts, from its own stream so the layout's draws stay as they were. */
function riderTempo(loop: RiderLoop, speed: number, rand: () => number): RiderTempo {
  const { tempo } = RIDER;
  const distance = tempo.laps * loopLength(loop);
  const weights = Array.from({ length: Math.max(5, Math.min(10, Math.round(distance / tempo.leg))) }, () => 0.55 + 0.9 * rand());
  const sum = weights.reduce((a, b) => a + b, 0);
  // At least one lingering wait per cycle.
  const linger = Math.floor(rand() * weights.length);
  let left = distance;
  const bouts = weights.map((weight, k): RiderBout => {
    const long = k === linger || rand() < tempo.linger;
    const leg = k === weights.length - 1 ? left : distance * weight / sum;
    left -= leg;
    return {
      wait: long ? lerp(tempo.long, rand()) : lerp(tempo.pause, rand()),
      turn: long ? (rand() < 0.5 ? -1 : 1) * lerp(tempo.turn, rand()) : 0,
      leg, cruise: speed * lerp(tempo.cruise, rand()),
    };
  });
  const shape = { bouts, rise: lerp(tempo.rise, rand()), settle: lerp(tempo.settle, rand()), period: 0, shift: 0 };
  shape.period = bouts.reduce((t, bout) => t + bout.wait + legSpan(bout, shape), 0);
  shape.shift = rand() * shape.period;
  return shape;
}

/** Signed body turn from `face` toward `to`, restrained. */
function glanceTurn([fx, fy]: XY, [tx, ty]: XY) {
  const a = Math.atan2(fx * ty - fy * tx, fx * tx + fy * ty);
  return Math.sign(a) * Math.min(RIDER.glance.turn, 0.6 * Math.abs(a));
}

/** `face` turned by `angle` toward `toward`. */
function turnToward([dx, dy]: XY, angle: number, [tx, ty]: XY): XY {
  const c = Math.cos(angle), s = Math.sin(angle);
  const a: XY = [dx * c - dy * s, dx * s + dy * c], b: XY = [dx * c + dy * s, -dx * s + dy * c];
  return a[0] * tx + a[1] * ty >= b[0] * tx + b[1] * ty ? a : b;
}

type Kind = "single" | "pair" | "talk" | "back";

/** A small group at `y` along one face. `side` is -1 for the west face, 1 for the east; `track` points over the edge. */
function group(kind: Kind, edge: number, side: -1 | 1, y: number, kit: boolean, rand: () => number) {
  const at = (depth: number) => edge - side * depth;
  const track: XY = [side, 0];
  const along: XY = [0, rand() < 0.5 ? 1 : -1];
  const back = kit ? RIDER.kitEdge + 0.1 : 2.3;
  if (kind === "single") {
    const d = 1.3 + 0.5 * rand();
    return [{ x: at(d), y, face: turnToward(track, 0.25 * rand(), along) }];
  }
  if (kind === "pair") {
    const d = 1.3 + 0.4 * rand();
    return [
      { x: at(d), y, face: turnToward(track, 0.12, [0, 1]) },
      { x: at(d + 0.08), y: y + 0.66, face: turnToward(track, 0.12, [0, -1]) },
    ];
  }
  if (kind === "talk") {
    const d = (kit ? back : 2) + 0.5 * rand();
    return [
      { x: at(d), y, face: turnToward([0, 1], 0.35, track) },
      { x: at(d + 0.15), y: y + 0.95, face: turnToward([0, -1], 0.35, track) },
    ];
  }
  return [{ x: at(back + 0.6 * rand()), y, face: turnToward(along, 0.2 + 0.3 * rand(), track) }];
}

/**
 * Lay out each island's pacing loops first, then the waiting groups clear of them. Deterministic per island id. Walkers'
 * bouts and pairs' glances come from streams of their own, after the layout draws, so where everyone is stays as it was.
 */
export function planJrPassengers(islands: readonly RiderIsland[], guards: RiderGuards): JrRider[] {
  const riders: JrRider[] = [];
  for (const island of islands) {
    const first = riders.length;
    const rand = random(`jr-riders:${island.id}`), tempo = random(`jr-tempo:${island.id}`), looks = random(`jr-looks:${island.id}`);
    const middle = (island.left + island.right) / 2;
    const walkable = placeable(island, guards, RIDER.walkerEdge, RIDER.walkerCorridor);
    const loops: RiderLoop[] = [];
    for (const side of [-1, 1] as const) {
      const r = RIDER.turn[0] + rand() * (RIDER.turn[1] - RIDER.turn[0]);
      let best: { x: number; from: number; to: number } | null = null;
      for (const offset of RIDER.lanes) {
        const x = middle + side * offset;
        let from = NaN;
        for (let k = 0, y = island.south; y <= island.north + 1e-9; y = island.south + ++k * 0.25) {
          const ok = walkable(x - r, y) && walkable(x, y) && walkable(x + r, y);
          if (ok && Number.isNaN(from)) from = y;
          const last = y + 0.25 > island.north + 1e-9;
          if (!Number.isNaN(from) && (!ok || last)) {
            const to = ok ? y : y - 0.25;
            if (!best || to - from > best.to - best.from) best = { x, from, to };
            from = NaN;
          }
        }
      }
      if (!best) continue;
      // The run leaves room for each semicircle inside the clear stretch.
      const room = best.to - best.from - 2 * r;
      if (room < RIDER.loop[0]) continue;
      const run = Math.min(room, RIDER.loop[0] + rand() * (RIDER.loop[1] - RIDER.loop[0]));
      const ya = best.from + r + rand() * (room - run);
      const loop: RiderLoop = { x: best.x, ya, yb: ya + run, r, hand: rand() < 0.5 ? -1 : 1 };
      const speed = RIDER.speed[0] + rand() * (RIDER.speed[1] - RIDER.speed[0]);
      const walker = { island: island.id, kind: "walking" as const, z: island.floor, loop, speed, offset: rand() * loopLength(loop) };
      const p = { x: 0, y: 0, dx: 0, dy: 1 };
      let fits = true;
      for (let s = 0; s < loopLength(loop) && fits; s += 0.2) fits = walkable(loopAt(loop, s, p).x, p.y);
      if (!fits) continue;
      loops.push(loop);
      riders.push({ ...walker, tempo: riderTempo(loop, speed, tempo) });
    }

    const standable = placeable(island, guards, island.kit ? RIDER.kitEdge : RIDER.edge, RIDER.corridor);
    const nearLoop = (x: number, y: number) => loops.some(loop => segmentGap(x, y, [loop.x, loop.ya], [loop.x, loop.yb]) - loop.r < RIDER.walkerGap);
    const placed: XY[] = [];
    const kinds: readonly Kind[] = island.kit ? ["talk", "back"] : ["single", "single", "pair", "talk", "back"];
    for (const side of [-1, 1] as const) {
      const edge = side < 0 ? island.left : island.right;
      let groups = 0;
      for (let y = island.south + RIDER.ends + 3 * rand(); y < island.north - RIDER.ends;) {
        if (groups >= (island.kit ? RIDER.groups.kit : RIDER.groups.bare)) break;
        const members = group(kinds[Math.floor(rand() * kinds.length)]!, edge, side, y, island.kit, rand);
        const fits = riders.length - first + members.length <= RIDER.perIsland && members.every(p => standable(p.x, p.y) && !nearLoop(p.x, p.y)
          && placed.every(([px, py]) => Math.hypot(p.x - px, p.y - py) >= RIDER.groupGap));
        if (!fits) {
          y += 0.75;
          continue;
        }
        const period = members.length === 2 ? lerp(RIDER.glance.period, looks()) : 0;
        const shared = period ? { period, shift: looks() * period, seed: looks() } : null;
        members.forEach(({ x: px, y: py, face }, k) => {
          const other = members[1 - k];
          riders.push({ island: island.id, kind: "standing", x: px, y: py, z: island.floor, face,
            ...(shared && other ? { look: { ...shared, turn: glanceTurn(face, [other.x - px, other.y - py]) } } : {}) });
          placed.push([px, py]);
        });
        groups++;
        y += RIDER.gap[0] + rand() * (RIDER.gap[1] - RIDER.gap[0]);
      }
    }
  }
  return riders;
}

export interface JrPassengers {
  readonly riders: readonly JrRider[];
  readonly group: Group;
  update(dt: number, elapsed: number, camera?: Camera): void;
  /** The walker (cat) position in renderer space, from the chunk's carryWalker. */
  follow(position: Vector3): void;
  dispose(): void;
}

/** Draws the riders with the station's commuters in one instanced mesh under the JR chunk. */
export function buildJrPassengers(ctx: SceneContext, scene: StationScene, riders: readonly JrRider[]): JrPassengers {
  const { THREE } = ctx;
  // enuToRenderer is a fixed frame change: keep its origin and axes and avoid per-frame arrays.
  const [ox, oy, oz] = ctx.enuToRenderer({ x: 0, y: 0, z: 0 });
  const axis = (x: number, y: number, z: number) => {
    const [ax, ay, az] = ctx.enuToRenderer({ x, y, z });
    return [ax - ox, ay - oy, az - oz] as const;
  };
  const [ex, ey, ez] = [axis(1, 0, 0), axis(0, 1, 0), axis(0, 0, 1)];
  const place = (out: Vector3, x: number, y: number, z: number) =>
    out.set(ox + x * ex[0] + y * ey[0] + z * ez[0], oy + x * ex[1] + y * ey[1] + z * ez[1], oz + x * ex[2] + y * ey[2] + z * ez[2]);
  const cat = new THREE.Vector3(Infinity, 0, 0);
  const at = { x: 0, y: 0, dx: 0, dy: 1 };
  // Contact only on the flat island deck: jr.ts lays every island's deck top at the bundle's `jr-1f` render elevation.
  // A rider at any other height, or a frame whose height varies across the deck, gets none.
  const deck = ctx.bundle?.floors.find(floor => floor.id === RIDER_DECK_FLOOR)?.renderElevationM;
  const level = Math.abs(ex[1]) < 1e-9 && Math.abs(ey[1]) < 1e-9;
  const dressing = riders.map(rider => ({
    speed: rider.kind === "walking" ? rider.speed : 0,
    ...(rider.kind === "walking" ? { steps: (time: number, step: number) => riderSteps(rider, time, step) } : {}),
    contactY: level && deck !== undefined && rider.z === deck ? oy + deck * ez[1] : undefined,
    sample(time: number, position: Vector3, direction: Vector3) {
      riderPose(rider, time, at);
      place(position, at.x, at.y, rider.z);
      direction.set(at.dx * ex[0] + at.dy * ey[0], at.dx * ex[1] + at.dy * ey[1], at.dx * ex[2] + at.dy * ey[2]).normalize();
      // Anyone the cat reaches leaves the view, as the station's staged people do.
      return !(Math.abs(position.y - cat.y) < 1.5 && (position.x - cat.x) ** 2 + (position.z - cat.z) ** 2 < CAT_CLEAR_M ** 2);
    },
  }));
  const crowd = buildCrowd(THREE, [], (x, y, z) => place(new THREE.Vector3(), x, y, z), 0, scene.generatedMeshEnvMap ?? null,
    {}, currentTimeBand(globalThis.location?.search, new Date()), [],
    dressing.some(person => person.contactY !== undefined) ? riderContactShadow(ctx.renderer) : undefined, dressing);
  crowd.group.name = "jr-platform-riders";
  crowd.group.userData.riders = riders;
  // The explorer sets the cat fade on the base scene only; the riders take the same one. Too close, they leave the view.
  crowd.setCameraNearFade(CAT_NPC_FADE.startM, CAT_NPC_FADE.endM, ctx.previewNext === true);
  // `?qaCrowd=off` hides every commuter; keep that.
  const shown = crowd.group.visible;
  const bounds = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const rider of riders) {
    const reach = rider.kind === "walking" ? [[rider.loop.x - rider.loop.r, rider.loop.ya - rider.loop.r], [rider.loop.x + rider.loop.r, rider.loop.yb + rider.loop.r]] : [[rider.x, rider.y]];
    for (const [x, y] of reach) bounds.expandByPoint(place(point, x!, y!, rider.z)).expandByPoint(place(point, x!, y!, rider.z + 2));
  }
  return {
    riders,
    group: crowd.group,
    update(dt, elapsed, camera) {
      crowd.group.visible = shown && riders.length > 0 && (!camera || bounds.distanceToPoint(camera.position) < VIEW_M);
      if (!crowd.group.visible) return;
      if (cat.x !== Infinity) crowd.setCameraFocus(cat.x, cat.y + CAT_FOCUS_M, cat.z);
      crowd.update(dt, elapsed, camera?.position);
    },
    follow(position) { cat.copy(position); },
    dispose() {
      crowd.group.removeFromParent();
      crowd.dispose();
    },
  };
}
