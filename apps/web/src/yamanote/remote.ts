import { wing, wingHeight } from "./passage.ts";
import { platformX, queueDepth } from "./service.ts";

// The away station reuses the home B2 → B1 → 1F footprint: the Metro flight
// rises beside the platform, a fare line crosses its corridor at the readers,
// the ticket hall joins both corridors and the exit flight climbs to the
// street. Coordinates are X and depth from the JR stair foot (as in the wing),
// with heights relative to the B1 floor. The platform and the square overlap
// in plan, so every query carries the current foot height.
const { lane, outer, crossing, split, readers, end, limit, rise } = wing;
export const remoteRadius = 0.196;
export const corridor = 2.2;
// Both profiles face -Z in the hall. Recess the back 23 cm inside the 30 cm
// wall and allow for the larger mobile projection (0.6546 m including reader).
export const ticketBank = {
  centres: [-2.7, -0.9, 0.9, 2.7],
  back: crossing - 0.23,
  depth: 0.655,
  halfWidth: 0.35,
};
export const gateDepth = 2.14;
export const gateBank = [0.7, 2.1].flatMap((o) => [lane - o, lane + o]).sort((a, b) => a - b);
export const gateLanes = [-1.4, 0, 1.4].map((o) => lane + o);
// The square's walkable rectangle in its own frame. Its root sits at the top
// landing of the exit flight, facing away from the station.
export const square = {
  x: -lane,
  depth: end,
  halfWidth: 14,
  length: 32,
  opening: 5.2,
  island: { x: 3.6, from: 9, to: 19 },
};
export const levels = { b2: -2 * rise, b1: 0, street: 2 * rise };
type Region = {
  name: string;
  left: number;
  right: number;
  near: number;
  far: number;
  height: (d: number) => number;
};
const flat = (h: number) => () => h;
export const regions: Region[] = [
  { name: "metro", left: 0.32, right: outer, near: end, far: limit, height: flat(levels.b2) },
  {
    name: "metro-stairs",
    left: lane - corridor,
    right: lane + corridor,
    near: split - 0.8,
    far: end + 0.6,
    height: (d) => wingHeight(1, d),
  },
  { name: "hall", left: -outer, right: outer, near: crossing, far: split, height: flat(levels.b1) },
  {
    name: "exit-stairs",
    left: -lane - corridor,
    right: -lane + corridor,
    near: split - 0.8,
    far: end + 0.6,
    height: (d) => wingHeight(-1, d),
  },
  {
    name: "street",
    left: square.x - square.halfWidth,
    right: square.x + square.halfWidth,
    near: end,
    far: end + square.length,
    height: flat(levels.street),
  },
];
export const island = {
  left: square.x - square.island.x,
  right: square.x + square.island.x,
  near: square.depth + square.island.from,
  far: square.depth + square.island.to,
};
// The square's local +X points toward station -X; local +Z runs away from the stairs.
export function fromSquare(x: number, z: number) {
  return { x: square.x - x, depth: square.depth + z };
}

function solid(x: number, d: number, r: number) {
  if (d < ticketBank.back + ticketBank.depth + r && ticketBank.centres.some((cx) => Math.abs(x - cx) < ticketBank.halfWidth + r))
    return true;
  if (x > 0 && Math.abs(d - readers) < gateDepth / 2 + r && gateBank.some((g) => Math.abs(x - g) < 0.21 + r))
    return true;
  return x > island.left - r && x < island.right + r && d > island.near - r && d < island.far + r;
}
// Floors at different levels are never within this of each other in plan.
const tolerance = 2;
export function remoteFree(x: number, d: number, y: number, r = remoteRadius) {
  if (solid(x, d, r)) return false;
  return regions.some(
    (g) =>
      x >= g.left + r &&
      x <= g.right - r &&
      d >= g.near + r &&
      d <= g.far - r &&
      Math.abs(g.height(d) - y) < tolerance,
  );
}
// The floor nearest the current foot height, so the platform below the square stays separate.
export function remoteRegion(x: number, d: number, y: number) {
  let best: Region | undefined,
    gap = tolerance;
  for (const g of regions) {
    if (x < g.left || x > g.right || d < g.near || d > g.far) continue;
    const off = Math.abs(g.height(d) - y);
    if (off < gap) [best, gap] = [g, off];
  }
  return best;
}
export function remoteHeight(x: number, d: number, y: number) {
  return remoteRegion(x, d, y)?.height(d) ?? y;
}
export function remoteLevel(y: number) {
  return y < -rise ? "B2" : y > rise ? "1F" : "B1";
}
// metro, stairs, gates, hall or street, for labels and data-zone.
export function remotePlace(x: number, d: number, y: number) {
  const name = remoteRegion(x, d, y)?.name ?? "hall";
  if (name === "metro") return "metro";
  if (name === "street") return "street";
  if (name === "metro-stairs" && Math.abs(d - readers) < 1.8) return "gates";
  if (name === "hall" || d < split + 0.6) return "hall";
  return "stairs";
}

export type Spot = { x: number; depth: number; y: number };
export type Sight = Spot & { lookX: number; lookDepth: number; lift: number };
const sight = (x: number, z: number, lookX: number, lookZ: number, lift = 0): Sight => {
  const at = fromSquare(x, z),
    look = fromSquare(lookX, lookZ);
  return { ...at, y: levels.street, lookX: look.x, lookDepth: look.depth, lift };
};
// The guided loop: the entrance facing the island, the shops on each side,
// and the vista toward the hero building beyond the square.
export const remoteStops: Sight[] = [
  sight(0, 3, 0, 14),
  sight(-8, 13, -14, 13),
  sight(0, 25, 0, 40, 0.1),
  sight(8, 13, 14, 13),
];
export const metroQueue: Spot = { x: platformX, depth: queueDepth, y: levels.b2 };
// Where a change between platforms turns back in the B1 hall, clear of the
// fare line and the exit corridor. Both junction builds mark it alike, so the
// station swaps here without anything in view changing.
export const transferSpot: Spot = { x: 4.2, depth: crossing + 2.6, y: levels.b1 };

const nodes: [number, number][] = [
  [platformX, end + 1.5],
  [lane, end - 0.4],
  ...gateLanes.flatMap((x): [number, number][] => [
    [x, readers + 2.2],
    [x, readers - 2.2],
  ]),
  [lane, crossing + 3.2],
  [0, crossing + 4.5],
  [-lane, crossing + 3.2],
  [-lane, split + 0.2],
  [-lane, end + 1],
  ...[-1, 1].flatMap((s): [number, number][] => [
    [square.x + s * (square.island.x + 0.75), island.near - 0.75],
    [square.x + s * (square.island.x + 0.75), island.far + 0.75],
  ]),
];
const anchors: Spot[] = nodes.map(([x, depth]) => {
  const g = regions.find((r) => x >= r.left && x <= r.right && depth >= r.near && depth <= r.far)!;
  return { x, depth, y: g.height(depth) };
});

// Sample the segment with the same collision test as manual movement,
// carrying the floor height so a walk can't jump between levels.
export function remoteClear(a: Spot, b: Spot, r = remoteRadius) {
  const length = Math.hypot(b.x - a.x, b.depth - a.depth);
  const n = Math.max(1, Math.ceil(length / 0.12));
  let y = a.y;
  for (let i = 1; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n,
      d = a.depth + ((b.depth - a.depth) * i) / n;
    if (!remoteFree(x, d, y, r)) return false;
    y = remoteHeight(x, d, y);
  }
  return Math.abs(y - b.y) < 0.3;
}

// Shortest clear walk, nearest waypoint first and ending at the goal.
// Empty when the goal can't be reached from where the cat stands.
export function remoteRoute(from: Spot, to: Spot, r = remoteRadius + 0.02): Spot[] {
  const points: Spot[] = [from, to, ...anchors];
  const cost = points.map(() => Infinity),
    parent: number[] = [];
  const open = new Set(points.keys());
  cost[0] = 0;
  while (open.size) {
    let i = -1;
    for (const k of open) if (i < 0 || cost[k]! < cost[i]!) i = k;
    if (cost[i]! === Infinity || i === 1) break;
    open.delete(i);
    const a = points[i]!;
    for (const j of open) {
      const b = points[j]!;
      const step = Math.hypot(b.x - a.x, b.depth - a.depth, b.y - a.y);
      if (cost[i]! + step >= cost[j]! || !remoteClear(a, b, r)) continue;
      cost[j] = cost[i]! + step;
      parent[j] = i;
    }
  }
  if (cost[1] === Infinity) return [];
  const path: Spot[] = [];
  for (let i = 1; i !== 0; i = parent[i]!) path.unshift(points[i]!);
  return path;
}
