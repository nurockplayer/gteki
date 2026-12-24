import * as T from "three";
import type { Platform } from "../../../../stations/shared/yamanote/kit.ts";
import type { Block } from "../../../../stations/shared/yamanote/platform.ts";

export const hallHalf = 6.84,
  courtStart = 38.4,
  courtHalf = 12.24,
  hallLength = 64.8,
  monumentAt = 45.6,
  marketAt = 54.6,
  throat = 2.13,
  gateAt = 9.2,
  spacing = 1.4;
// Beyond the mural a through-shop and a junction connect two parallel galleries.
// Their stairs share a footprint, with opposite rises on each side of the wall.
export const wing = {
  lane: 8.64,
  inner: 5.9,
  outer: 11.38,
  shop: 73.8,
  shopHalf: 2.4,
  crossing: 82.8,
  split: 91.8,
  readers: 93.8,
  start: 96,
  flight: 3.75,
  landing: 1.5,
  steps: 12,
  rise: 1.98,
  get end() {
    return this.start + 2 * this.flight + this.landing;
  },
  limit: 114.8,
};
// X is measured from B1 centre, depth from the JR stair. Both sides of
// the zebra crossing feed the same pair of lanes around a city block.
export const town = {
  west: -23.6,
  east: -0.32,
  crossing: -4.07,
  curb: 123.4,
  front: 128,
  rear: 145,
  side: -19.87,
  square: -11.97,
  fountain: 149.4,
  end: 155.6,
};
export const streets = [
  { x: town.crossing, z: -130.4, lookX: town.crossing, lookZ: -142 },
  { x: -7.16, z: -147.3, lookX: town.square, lookZ: -town.fountain },
  { x: town.side, z: -141, lookX: town.side, lookZ: -129 },
];
export const destinations = [
  { x: 0, z: -wing.shop + 0.2, lookX: 0, lookZ: -wing.shop - wing.shopHalf },
  { x: 0, z: -86.3, lookX: 0, lookZ: -wing.split },
  { x: -6.3, z: -109.8, lookX: -7.2, lookZ: -128 },
  { x: 5.85, z: -108.25, lookX: 5.85, lookZ: -116 },
];
export function wingHeight(x: number, depth: number) {
  const d = depth - wing.start;
  const slope = (at: number) => T.MathUtils.clamp(at / wing.flight, 0, 1);
  return (x < 0 ? 1 : -1) * wing.rise * (slope(d) + slope(d - wing.flight - wing.landing));
}
// Stops are in hall-local coordinates. Each looks at a scene landmark,
// independent of the route chosen to reach it.
export const circuit = [
  { x: 0, z: -40.5, lookX: 0, lookZ: -monumentAt },
  { x: -6.76, z: -marketAt + 2.28, lookX: -3, lookZ: -marketAt + 2.28 },
  { x: -6.76, z: -marketAt - 2.28, lookX: -3, lookZ: -marketAt - 2.28 },
  { x: 0, z: -61.15, lookX: 0, lookZ: -hallLength },
  { x: 6.76, z: -marketAt - 2.28, lookX: 3, lookZ: -marketAt - 2.28 },
  { x: 6.76, z: -marketAt + 2.28, lookX: 3, lookZ: -marketAt + 2.28 },
];

export function districtAt(x: number, depth: number) {
  if (depth >= hallLength) {
    if (depth >= town.rear) return 13;
    if (depth >= town.curb) return x < town.square ? 14 : 12;
    if (depth > wing.limit) return 15;
    if (depth >= wing.end) return x < 0 ? 8 : 9;
    if (depth >= wing.split) return x < 0 ? 10 : 11;
    if (depth >= wing.crossing) return 7;
    if (Math.abs(x) < wing.inner) return 6;
    return x < 0 ? 10 : 11;
  }
  if (depth < courtStart) return -1;
  if (depth < marketAt - 4.66) return 0;
  if (depth > marketAt + 4.66) return 3;
  return x < 0 ? (depth < marketAt ? 1 : 2) : depth < marketAt ? 5 : 4;
}
export const courtPiers = [42, 48.6, 55.2, 61.8];
export const pierRows = [4, 14, 22, 30, 36];
export const lanes = [-2, -1, 0, 1, 2].map((i) => i * spacing);
export const counters = [-1, 1].flatMap((s) => [0, 1, 2].map((i) => s * (i + 0.5) * spacing));
export const radius = 0.196;
export const shopRows = [17.3, 23.3, 29.3, 35.3];
export const shopAisle = 3.17;
export function shopIndex(day: boolean, side: number, row: number) {
  const i = row + (side < 0 ? 0 : shopRows.length);
  return day ? i : [3, 4, 5, 7, 1, 6, 0, 2][i]!;
}
export function shopAt(day: boolean, x: number, hallZ: number) {
  if (Math.abs(x) < hallHalf) return -1;
  const row = shopRows.findIndex((r) => Math.abs(hallZ + r) < 3);
  return row === -1 ? -1 : shopIndex(day, Math.sign(x), row);
}

export function touches(x: number, z: number, b: Block, r = radius) {
  return Math.abs(x - b.x) < b.w * 0.5 + r && Math.abs(z - b.z) < b.d * 0.5 + r;
}

// Station coordinates use negative Z for the walk away from the platforms.
// The step schedule drives both the rendered flights and the continuous foot plane.
export function passage(spec: Platform, drop: number) {
  const lip = -spec.length / 2,
    half = spec.width / 2;
  const flights = Math.ceil(drop / 2.65);
  const steps = Math.ceil(drop / (flights * 0.173));
  const rise = drop / (flights * steps),
    tread = 0.313,
    landing = 1.62;
  const flight = steps * tread,
    run = flight * flights + (flights - 1) * landing;
  const bottom = lip - run;
  const gates = bottom - gateAt;
  function height(z: number, x = 0) {
    if (z < bottom) return wingHeight(x, bottom - z) - drop;
    let h = 0;
    for (let i = 0; i < flights; i++)
      h += T.MathUtils.clamp((z - bottom - i * (flight + landing)) / flight, 0, 1) * steps * rise;
    return h - drop;
  }
  function zone(z: number) {
    return z >= lip ? "platform" : z > bottom ? "stairs" : z > gates ? "gates" : "arcade";
  }
  const blocks: Block[] = [];
  function obstacle(x: number, z: number, w: number, d: number) {
    blocks.push({ x, z, w, d });
  }
  // Outside corners of each floor are solid, including a short return on
  // each side of the stairs. The route solver and camera use the same solids.
  for (const s of [-1, 1]) {
    const extent = Math.max(half, hallHalf);
    obstacle((s * (throat + extent)) / 2, (lip + bottom) * 0.5, extent - throat, run + 0.24);
    obstacle((s * (half + throat)) / 2, lip + 0.09, half - throat, 0.21);
    obstacle((s * (hallHalf + throat)) / 2, bottom - 0.05, hallHalf - throat, 0.12);
    obstacle((s * (hallHalf + 3.5)) / 2, gates, hallHalf - 3.5, 1.98);
    for (const row of pierRows) obstacle(s * 3.7, bottom - row, 0.78, 0.8);
    // Two banks of ticket machines on the public side.
    obstacle(s * 6.39, bottom - 12.5, 1.12, 3.4);
    // Beyond the ticket machines the side wall opens into eight shops.
    // A narrow entrance leads around the end of each display to a wider aisle.
    const wall = shopRows[0]! - 3;
    const aisleX = s * (hallHalf + shopAisle / 2);
    obstacle(aisleX, bottom - wall / 2, shopAisle, wall + 0.15);
    for (const row of shopRows) {
      obstacle(aisleX, bottom - row + 3, shopAisle + 0.2, 0.44);
      obstacle(s * (hallHalf + 0.405), bottom - row + s * 0.654, 0.965, 4.25);
    }
    obstacle(aisleX, bottom - shopRows.at(-1)! - 3, shopAisle + 0.2, 0.44);
  }
  for (const x of counters) obstacle(x, gates, 0.42, 2.05);
  // The arcade opens onto a full-width square. Keep the returns as actual
  // solids so a path to the far side can't cut through the backs of shops.
  const sideDepth = courtHalf - hallHalf - shopAisle;
  for (const s of [-1, 1]) {
    obstacle(s * (courtHalf - sideDepth / 2), bottom - courtStart / 2, sideDepth, courtStart);
    obstacle((s * (courtHalf + hallHalf)) / 2, bottom - courtStart, courtHalf - hallHalf, 0.25);
    obstacle(s * (courtHalf - 0.43), bottom - (courtStart + hallLength) / 2, 0.86, hallLength - courtStart);
    for (const at of courtPiers) obstacle(s * 8.64, bottom - at, 0.8, 0.8);
  }
  obstacle(0, bottom - monumentAt, 3.32, 3.32);
  obstacle(0, bottom - marketAt, 6.52, 9.32);
  // A rectangular outer bound plus solid infill keeps the visibility graph,
  // manual movement and camera probes in agreement at the concave corners.
  const { inner, outer, shop, shopHalf, crossing, split, readers, end, limit, lane } = wing;
  function wall(x: number, w: number, from: number, to: number) {
    obstacle(x, bottom - (from + to) / 2, w, to - from);
  }
  wall(0, 2 * inner, hallLength - 0.28, shop - shopHalf);
  wall(0, 2 * inner, shop + shopHalf, crossing);
  wall(0, 2 * inner, split - 0.19, end);
  wall(0, 0.64, end, limit);
  for (const s of [-1, 1]) {
    wall((s * (courtHalf + outer)) / 2, courtHalf - outer, hallLength, limit);
    wall(s * (lane + 2.47), 0.54, split, end);
    wall(s * (lane - 2.47), 0.54, split, end);
    for (const offset of [0.7, 2.1]) obstacle(lane + s * offset, bottom - readers, 0.42, 2.14);
  }
  // The platform ends at the screen doors. Only the marked crossing
  // reaches the far pavement. Infill prevents diagonal shortcuts into traffic.
  function fill(left: number, right: number, from: number, to: number) {
    wall((left + right) / 2, right - left, from, to);
  }
  fill(town.west, -courtHalf, 0, town.curb);
  fill(-courtHalf, town.crossing - 1.94, limit, town.curb);
  fill(town.crossing + 1.94, town.east, limit, town.curb);
  fill(town.east, courtHalf, limit, town.end);
  fill(town.crossing - 4.9, town.crossing - 4.5, town.curb, town.curb + 0.7);
  fill(town.west, town.side - 2.96, town.front, town.rear);
  fill(town.side + 2.96, town.crossing - 2.96, town.front, town.rear);
  fill(town.crossing + 2.96, town.east, town.front, town.rear);
  obstacle(town.square, bottom - town.fountain, 4.3, 4.3);
  const inside = (x: number, z: number, r = radius) => {
    const width = z >= lip ? half - 0.21 : z <= bottom ? courtHalf : throat;
    const left = z <= bottom ? town.west : -width;
    return x >= left + r && x <= width - r && z <= -lip - 0.23 - r && z >= bottom - town.end + r;
  };
  return {
    lip,
    drop,
    steps,
    flights,
    flight,
    rise,
    tread,
    landing,
    run,
    bottom,
    gates,
    // Public side of JR Central 1, or of the Oedo readers beyond the arcade.
    meeting: spec.station === "ikebukuro" ? new T.Vector3(0, -drop, gates - 2.3)
      : new T.Vector3(wing.lane, -drop, bottom - wing.readers + 1.85),
    zone,
    height,
    blocks,
    inside,
  };
}
export type Passage = ReturnType<typeof passage>;

// Paths are planned in XZ. The ramp height must never lift the ray above
// cabinets or let a diagonal path cut through the stairwell's outer walls.
export function route(start: T.Vector3, goal: T.Vector3, p: Passage, blocks: Block[]) {
  // On a full crossing, align with the tactile strip before entering the
  // stairs. Otherwise the shortest path hugs the inside wall and takes the
  // same narrow outer IC lane as oncoming passengers. Players who take over
  // mid-flight can still use any lane without first walking back to the top.
  function branch(endpoint: T.Vector3, other: T.Vector3) {
    if (p.bottom - endpoint.z < wing.end + radius) return;
    if (p.bottom - other.z >= wing.split && endpoint.x * other.x > 0) return;
    const x = Math.sign(endpoint.x) * wing.lane;
    return {
      hall: new T.Vector3(x, 0, p.bottom - (wing.split + wing.crossing) / 2),
      landing: new T.Vector3(x, 0, p.bottom - wing.end - 1.2),
    };
  }
  const from = branch(start, goal);
  const to = branch(goal, start);
  const path = stationPath(from?.hall ?? start, to?.hall ?? goal, p, blocks);
  if (!path.length) return [];
  if (from) {
    const approach = planarPath(start, from.landing, p, blocks);
    if (!approach.length) return [];
    path.push(from.hall, ...approach);
  }
  if (to) {
    const exit = planarPath(to.landing, goal, p, blocks);
    if (!exit.length) return [];
    path.unshift(...exit, to.landing);
  }
  return path;
}

function stationPath(start: T.Vector3, goal: T.Vector3, p: Passage, blocks: Block[]) {
  const descending = start.z > goal.z;
  const upper = descending ? start : goal;
  const lower = descending ? goal : start;
  if (upper.z < p.bottom || lower.z > p.gates - 2) return planarPath(start, goal, p, blocks);

  // Follow the yellow strips through the middle gate. The flanking lanes
  // carry the two pedestrian loops in opposite directions.
  const top = new T.Vector3(0, 0, upper.z >= p.lip + 0.7 ? p.lip + 0.7 : p.bottom - 0.7);
  const entry = new T.Vector3(0, 0, p.gates - 2);
  const a = descending ? top : entry;
  const b = descending ? entry : top;
  const first = planarPath(start, a, p, blocks);
  const last = planarPath(b, goal, p, blocks);
  return first.length && last.length ? [...last, b, ...first] : [];
}

function planarPath(start: T.Vector3, goal: T.Vector3, p: Passage, blocks: Block[]) {
  const points = [new T.Vector3(start.x, 0, start.z), new T.Vector3(goal.x, 0, goal.z)];
  function corner(x: number, z: number) {
    if (p.inside(x, z) && !blocks.some((b) => touches(x, z, b))) points.push(new T.Vector3(x, 0, z));
  }
  for (const z of [p.lip + 0.7, p.bottom - 0.7, p.gates + 1.8, p.gates - 1.8]) corner(0, z);
  for (const b of blocks)
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) corner(b.x + sx * (b.w / 2 + 0.28), b.z + sz * (b.d / 2 + 0.28));
  const costs = points.map(() => Infinity),
    parent: number[] = [];
  const pending = new Set(points.keys());
  costs[0] = 0;
  const barriers = blocks.map(
    (b) =>
      new T.Box3(
        new T.Vector3(b.x - b.w / 2 - radius, -1, b.z - b.d / 2 - radius),
        new T.Vector3(b.x + b.w / 2 + radius, 1, b.z + b.d / 2 + radius),
      ),
  );
  const ray = new T.Ray(),
    hit = new T.Vector3();
  while (pending.size) {
    let i = -1;
    for (const k of pending) if (costs[k]! < (i < 0 ? Infinity : costs[i]!)) i = k;
    if (i < 0 || i === 1) break;
    pending.delete(i);
    ray.origin.copy(points[i]!);
    for (const j of pending) {
      const d = points[i]!.distanceTo(points[j]!);
      if (costs[j]! <= costs[i]! + d) continue;
      ray.direction.subVectors(points[j]!, ray.origin).normalize();
      if (barriers.some((b) => ray.intersectBox(b, hit) && ray.origin.distanceToSquared(hit) < d * d)) continue;
      costs[j] = costs[i]! + d;
      parent[j] = i;
    }
  }
  const path: T.Vector3[] = [];
  if (costs[1] !== Infinity) for (let i = 1; i !== 0; i = parent[i]!) path.push(points[i]!);
  return path;
}
