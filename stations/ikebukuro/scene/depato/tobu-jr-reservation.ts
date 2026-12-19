import { WALKER_BODY } from "@gteki/scene-api";
import lane from "../../data/rail/jr.json";
import type { PlanPoint } from "./layout.ts";

// 2026-12-16 JST. The representative JR Metropolitan approach (stations/ikebukuro/data/rail/jr.json, built by
// stations/ikebukuro/scene/rail/jr.ts) runs at the jr-2f deck height through Tobu's authored 2F plate. That plate
// is the PLATEAU building outline, not a surveyed sales floor, and no source places a retail↔JR passage here. So
// the 2F plate gives up a walled notch from the east perimeter edge the deck crosses. It holds the deck, the gate
// threshold, the landing and the top of the public stair. The notch has no door, and every side except the
// crossed edge is a plate wall.

/** The Tobu level whose authored plate holds the deck (jr-2f 37 m against Tobu 2F 36.91 m). */
export const TOBU_JR_LEVEL = "2F";

// Copied from scene/rail/jr.ts, which builds the deck from the lane data:
const DECK_HALF = 1.3; // walk and gate beams are 2.6 m wide
const DECK_DEPTH = 0.16; // and 0.16 m deep under the node height
const STAIR_HALF = 1.3; // stair treads are 2.6 m wide
const RAIL_HALF = 0.04; // 0.08 m steel handrails on the stair edges
const RISER = 0.18; // the stair rises in equal treads of at most 0.18 m
const THRESHOLD = 3; // the Metropolitan posts and sign stand 3 m from the public gate, toward the paid side
const POST = { offset: 1.6, halfAcross: 0.16, halfAlong: 0.18 }; // posts at gate y ± 1.6
const SIGN_HALF = 1.8; // the 3.6 m gate sign spans the threshold
// Authored: plate walls are 0.16 m boxes centred on the plate edge. Keep each wall face 0.12 m from the deck,
// rails, posts and sign.
const CLEAR = 0.2;
const WALL_HALF = 0.08;

type Lane = {
  levels: { id: string; z_m: number }[];
  gates: { id: string; position?: number[] }[];
  waypoints: { id: string; position: number[] }[];
  connectors: { from: string; to: string; kind: string; via?: number[][] }[];
};
const jr = lane as unknown as Lane;
const enu = (p: number[] | undefined, what: string) => {
  if (!p || p.length < 3) throw new Error(`JR lane has no position for ${what}`);
  return { x: p[0]!, y: p[1]!, z: p[2]! };
};
const at = (id: string) => enu(jr.waypoints.find(w => w.id === id)?.position ?? jr.gates.find(g => g.id === id)?.position, id);

const insidePolygon = (points: readonly PlanPoint[], [x, z]: PlanPoint) => {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!, b = points[j]!;
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
};
const orient = (a: PlanPoint, b: PlanPoint, c: PlanPoint) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Proper or touching intersection of two closed segments. */
const segmentsMeet = (a: PlanPoint, b: PlanPoint, c: PlanPoint, d: PlanPoint) => {
  const d1 = orient(c, d, a), d2 = orient(c, d, b), d3 = orient(a, b, c), d4 = orient(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (p: PlanPoint, q: PlanPoint, r: PlanPoint) => orient(p, q, r) === 0 &&
    Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  return on(c, d, a) || on(c, d, b) || on(a, b, c) || on(a, b, d);
};

export type TobuJrReservation = ReturnType<typeof tobuJrReservation>;

/**
 * Cut the JR deck reservation into Tobu's footprint (renderer x, z). Throws instead of returning an opening
 * that is not walled on every retail side.
 */
export function tobuJrReservation(footprint: readonly PlanPoint[]) {
  const deckTop = jr.levels.find(l => l.id === "jr-2f")?.z_m;
  if (deckTop === undefined) throw new Error("JR lane has no jr-2f level");
  const bottom = at("jr-metropolitan-public-stair-bottom"), top = at("jr-metropolitan-public-stair-top");
  const pub = at("jr-metropolitan-public"), paid = at("jr-metropolitan-paid");
  const landing = jr.connectors.find(c => c.from === "jr-metropolitan-public-stair-top" && c.to === "jr-metropolitan-public");
  const onward = jr.connectors.filter(c => c.from === "jr-metropolitan-paid" && c.kind === "walk")
    .map(c => enu(c.via?.[0], `${c.from}→${c.to}`));
  if (!landing || !onward.length) throw new Error("JR lane lost the Metropolitan landing or paid walk");
  const hall = [top, ...(landing.via ?? []).map((p, i) => enu(p, `landing via ${i}`)), pub];
  // The reservation only covers a level deck east of a north-running stair, with the paid side to the east.
  if (bottom.x !== top.x || !(top.y > bottom.y) || !(top.z > bottom.z)) throw new Error("Metropolitan stair no longer runs north up to the deck");
  if ([...hall, paid, ...onward].some(p => p.z !== deckTop)) throw new Error("Metropolitan deck is no longer level at jr-2f");
  if (paid.y !== pub.y || !(paid.x > pub.x) || onward.some(p => p.y !== paid.y || !(p.x > paid.x))) {
    throw new Error("Metropolitan paid deck no longer runs east along the gate line");
  }

  const threshold = pub.x + THRESHOLD;
  const xEast = threshold + POST.halfAlong + CLEAR;
  const xWest = Math.min(Math.min(...hall.map(p => p.x)) - DECK_HALF, top.x - STAIR_HALF - RAIL_HALF) - CLEAR;
  const ySouth = Math.min(Math.min(...hall.map(p => p.y)) - DECK_HALF, pub.y - SIGN_HALF, pub.y - POST.offset - POST.halfAcross) - CLEAR;
  const yNorth = Math.max(Math.max(...hall.map(p => p.y)) + DECK_HALF, pub.y + SIGN_HALF, pub.y + POST.offset + POST.halfAcross) + CLEAR;
  const gateY = paid.y, half = DECK_HALF + CLEAR;
  if (hall.some(p => p.x > threshold) || !(ySouth <= gateY - half && yNorth >= gateY + half)) throw new Error("Metropolitan landing no longer fits west of the gate posts");

  // Open the slab over the stair wherever a walker on a tread (one riser above the slope) reaches the deck
  // underside, which lies below Tobu's 2F floor. Tobu's interior checks that against its own 2F height.
  const rise = top.z - bottom.z, riser = rise / Math.ceil(rise / RISER), deckUnderside = deckTop - DECK_DEPTH;
  const wellFloor = deckUnderside - WALKER_BODY.bodyTopM - riser;
  const yWell = bottom.y + (wellFloor - bottom.z) / rise * (top.y - bottom.y);
  const opening = { west: top.x - STAIR_HALF - RAIL_HALF, east: top.x + STAIR_HALF + RAIL_HALF };
  const well = { west: opening.west - CLEAR, east: opening.east + CLEAR };
  if (!(yWell > bottom.y && yWell < ySouth) || well.west < xWest || well.east >= xEast) throw new Error("Metropolitan stair well no longer fits the landing");

  // Below the deck the same flight climbs through Tobu's level under the notch (1F, 32.41 m against the 27.58 m
  // stair foot). From this ENU y on, a walker's head, one riser above the slope, reaches a slab or wall bottom at
  // `height` somewhere within its radius.
  const slopeY = (height: number) => bottom.y + (height - bottom.z) / rise * (top.y - bottom.y);
  const clearUnder = (height: number) => slopeY(height - WALKER_BODY.bodyTopM - riser) - WALKER_BODY.radiusM;

  // ENU outline from the north deck edge at the gate posts, round the landing and the well, to the south deck edge.
  const ring: [number, number][] = [
    [xEast, gateY + half], [xEast, yNorth], [xWest, yNorth], [xWest, ySouth], [well.west, ySouth], [well.west, yWell],
    [well.east, yWell], [well.east, ySouth], [xEast, ySouth], [xEast, gateY - half],
  ];
  const inner = ring.map(([x, y]): PlanPoint => [x, -y])
    .filter((p, i, all) => i === 0 || p[0] !== all[i - 1]![0] || p[1] !== all[i - 1]![1]);

  // Mouth: the first footprint edge east of the posts that the deck centreline crosses.
  const z = (y: number) => -y;
  let mouth = -1, mouthX = Infinity;
  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i]!, b = footprint[(i + 1) % footprint.length]!;
    if ((a[1] - z(gateY)) * (b[1] - z(gateY)) >= 0) continue;
    const x = a[0] + (z(gateY) - a[1]) / (b[1] - a[1]) * (b[0] - a[0]);
    if (x > xEast && x < mouthX) { mouth = i; mouthX = x; }
  }
  if (mouth < 0) throw new Error("Metropolitan deck no longer crosses the Tobu footprint east of its gate");
  const a = footprint[mouth]!, b = footprint[(mouth + 1) % footprint.length]!;
  const cut = (y: number) => {
    const t = (z(y) - a[1]) / (b[1] - a[1]);
    if (!(t > 0 && t < 1)) throw new Error("Both Metropolitan deck edges must leave Tobu through one perimeter edge");
    return { t, point: [a[0] + t * (b[0] - a[0]), z(y)] as PlanPoint };
  };
  const north = cut(gateY + half), south = cut(gateY - half);
  if (!(north.point[0] > xEast && south.point[0] > xEast) || Math.min(...onward.map(p => p.x)) <= Math.max(north.point[0], south.point[0])) {
    throw new Error("Metropolitan deck turns before it leaves Tobu");
  }
  const outline = [north.point, ...inner, south.point];
  const along = north.t < south.t ? outline : [...outline].reverse();
  const plate = [...footprint.slice(0, mouth + 1), ...along, ...footprint.slice(mouth + 1)] as PlanPoint[];

  // Guards: the notch stays inside the footprint and meets the perimeter only at the crossed edge.
  if (!inner.every(p => insidePolygon(footprint, p))) throw new Error("JR reservation leaves the Tobu footprint");
  for (let j = 0; j + 1 < outline.length; j++) for (let k = 0; k < footprint.length; k++) {
    if (k !== mouth && segmentsMeet(outline[j]!, outline[j + 1]!, footprint[k]!, footprint[(k + 1) % footprint.length]!)) {
      throw new Error("JR reservation crosses a second Tobu perimeter edge");
    }
  }

  // The channel slab carries the deck edges, posts and landing pockets; only the stair opening stays open.
  const rect = (x0: number, x1: number, y0: number, y1: number): PlanPoint[] => [[x0, -y0], [x1, -y0], [x1, -y1], [x0, -y1]];
  const floor = [
    [[xEast, z(gateY + half)], north.point, south.point, [xEast, z(gateY - half)]] as PlanPoint[],
    rect(xWest, xEast, top.y, yNorth),
    ...(opening.west > xWest ? [rect(xWest, opening.west, ySouth, top.y)] : []),
    rect(opening.east, xEast, ySouth, top.y),
  ];
  const inside = (p: PlanPoint) => insidePolygon(outline, p);
  return {
    level: TOBU_JR_LEVEL, plate, outline, floor,
    opening: rect(opening.west, opening.east, yWell, top.y),
    /** Deck top and underside, and the lowest tread under the reserved well (renderer y). */
    deckTop, deckUnderside, wellFloor,
    inside,
    /**
     * The walled stairwell through the level below (renderer plan, heights in metres). Floor and ceiling open along
     * the well from where the walker's body first reaches each slab. The lowest ceiling stretch stays as a station
     * lid, and a soffit hides the upper retail floor until the deck opening. Side walls drop one step height below
     * the floor so no tread steps sideways onto retail; end walls start at the floor, above the climbing walker.
     */
    stairwell(floor: number, ceiling: number, upper: number) {
      const south = clearUnder(floor) - WALL_HALF, lid = clearUnder(ceiling), north = top.y + CLEAR;
      if (!(south > bottom.y && south < lid && lid < yWell && ceiling <= deckUnderside && upper >= deckUnderside && upper <= deckTop)) {
        throw new Error("Metropolitan stair no longer climbs through the Tobu level below the deck");
      }
      const hole = rect(well.west, well.east, south, north);
      if (!hole.every(p => insidePolygon(footprint, p)) || hole.some((p, i) => footprint.some((a, k) =>
        segmentsMeet(p, hole[(i + 1) % 4]!, a, footprint[(k + 1) % footprint.length]!)))) {
        throw new Error("Metropolitan stairwell leaves the Tobu footprint");
      }
      const box = { x0: well.west, x1: well.east, z0: z(north), z1: z(south) };
      return {
        hole, box, sideBottom: floor - WALKER_BODY.stepUpM, endBottom: floor, top: upper,
        lid: { plan: rect(well.west, well.east, south, lid), y: ceiling },
        soffit: { plan: rect(well.west, well.east, lid, yWell), y: upper - 0.02 },
        inside: ([x, pz]: PlanPoint) => x > box.x0 && x < box.x1 && pz > box.z0 && pz < box.z1,
        /** Whether a plan rectangle touches the well or its walls. */
        overlaps: (minX: number, maxX: number, minZ: number, maxZ: number) => minX <= box.x1 + WALL_HALF &&
          maxX >= box.x0 - WALL_HALF && minZ <= box.z1 + WALL_HALF && maxZ >= box.z0 - WALL_HALF,
      };
    },
    /** Whether a plan rectangle touches the channel. */
    overlaps(minX: number, maxX: number, minZ: number, maxZ: number) {
      const box: PlanPoint[] = [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]];
      if (box.some(inside) || outline.some(([x, z]) => x >= minX && x <= maxX && z >= minZ && z <= maxZ)) return true;
      return outline.some((p, i) => box.some((q, j) => segmentsMeet(p, outline[(i + 1) % outline.length]!, q, box[(j + 1) % 4]!)));
    },
  };
}
