// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * The plan everything else is drawn on: metres, x = east, z = -north of 35.687 N 139.6994 E, y = 0 at street level.
 *
 * From data: building outlines and heights, the axis and spacing of tracks 7–16 (the platform canopies in the
 * PLATEAU model), street polygons, store doors except Marui Men and Times Square South (illustrative).
 * Track numbers and services: stations/shinjuku/data/rail/plans/jr.json.
 * Illustrative: everything indoors in the JR station, tracks 1–6 (they lie under buildings), stairs, gates, heights.
 */
import { Frame, inside, type Floor, type Nav, type P2 } from "./nav.ts";
import { modeledStores } from "./frontages.ts";
import { SERIES, type Series } from "../../../../stations/shared/rolling-stock/series.ts";

export { SERIES };

export const S = new Frame(80, -420, 0.0749);
export const Y = { platform: 1.1, b1: -4.4, b1Ceil: -1.4, south: 7, southCeil: 11.2, train: 1.14 } as const;
export const HALF = 4.3, TRACK = 5.9, CAR = 20, DOORS = [-7.5, -2.5, 2.5, 7.5] as const, DOOR = 1.3;

export type LineId = "yamanote" | "chuo" | "sobu" | "saikyo" | "azusa" | "nex";
export interface Line { ja: string; en: string; code: string; color: string; cars: number; express?: boolean; series?: Series }
export const LINES: Record<LineId, Line> = {
  yamanote: { ja: "山手線", en: "Yamanote Line", code: "JY", color: "#9acd32", cars: 11, series: "e235" },
  chuo: { ja: "中央線快速", en: "Chūō Line Rapid", code: "JC", color: "#f15a22", cars: 10, series: "e233" },
  sobu: { ja: "中央・総武線各駅停車", en: "Chūō-Sōbu Line", code: "JB", color: "#ffd400", cars: 10 },
  saikyo: { ja: "埼京線・湘南新宿ライン", en: "Saikyō / Shōnan-Shinjuku", code: "JA", color: "#00ac9a", cars: 10, series: "e233" },
  azusa: { ja: "中央線特急 あずさ・かいじ", en: "Ltd. Exp. Azusa / Kaiji", code: "", color: "#5b2d8e", cars: 10, express: true },
  nex: { ja: "成田エクスプレス", en: "Narita Express", code: "", color: "#d7000f", cars: 10, express: true },
};
export type Dest = "ikebukuro" | "tokyo";
export interface Track { no: number; line: LineId; ja: string; en: string; /** +1 leaves toward the south. */ dir: 1 | -1; dest?: Dest; island: number; side: 1 | -1; u: number; wc: number; state: TrainState }
export interface TrainState { offset: number; doors: number; open: boolean; visible: boolean }

/** Each line's stations next to Shinjuku, north then south. The expresses pass theirs without stopping. */
export const NEIGHBOURS: Record<LineId, [string, string]> = { yamanote: ["新大久保", "代々木"], sobu: ["大久保", "代々木"], chuo: ["中野", "四ツ谷"], saikyo: ["池袋", "渋谷"], azusa: ["立川", "四ツ谷"], nex: ["池袋", "渋谷"] };
/** What a train here says over its doors: the next stop where it is known, or else only its direction. */
export const nextStop = (t: Pick<Track, "line" | "ja"> & Partial<Pick<Track, "dir">>) =>
  !t.dir || LINES[t.line].express ? t.ja : "つぎは　" + NEIGHBOURS[t.line][t.dir < 0 ? 0 : 1];

const face = (no: number, line: LineId, ja: string, en: string, dir: 1 | -1, dest?: Dest) => ({ no, line, ja, en, dir, ...(dest ? { dest } : {}) });
/** West to east; the higher number is the west face. */
export const ISLANDS = [
  { u: -31.2, w0: -112, w1: 112, roof: [-111, 94], faces: [face(16, "sobu", "中野・三鷹方面", "for Nakano, Mitaka", -1), face(15, "yamanote", "池袋・上野方面", "for Ikebukuro, Ueno", -1, "ikebukuro")] },
  { u: -14.9, w0: -112, w1: 112, roof: [-111, 94], faces: [face(14, "yamanote", "渋谷・品川方面", "for Shibuya, Shinagawa", 1), face(13, "sobu", "御茶ノ水・千葉方面", "for Ochanomizu, Chiba", 1)] },
  { u: 0.4, w0: -112, w1: 112, roof: [-50, 104], faces: [face(12, "chuo", "高尾方面", "for Takao", -1), face(11, "chuo", "高尾方面", "for Takao", -1)] },
  { u: 15.3, w0: -112, w1: 112, roof: [-50, 102], faces: [face(10, "azusa", "甲府・松本方面", "for Kōfu, Matsumoto", -1), face(9, "azusa", "甲府・松本方面", "for Kōfu, Matsumoto", -1)] },
  { u: 31.5, w0: -112, w1: 112, roof: [-24, 99], faces: [face(8, "chuo", "四ツ谷・東京方面", "for Yotsuya, Tōkyō", 1, "tokyo"), face(7, "chuo", "四ツ谷・東京方面", "for Yotsuya, Tōkyō", 1, "tokyo")] },
  { u: 48, w0: 100, w1: 324, roof: null, faces: [face(6, "nex", "成田空港方面", "for Narita Airport", 1), face(5, "nex", "成田空港方面", "for Narita Airport", 1)] },
  { u: 64, w0: 100, w1: 324, roof: null, faces: [face(4, "saikyo", "池袋・大宮方面", "for Ikebukuro, Ōmiya", -1, "ikebukuro"), face(3, "saikyo", "池袋・大宮方面", "for Ikebukuro, Ōmiya", -1, "ikebukuro")] },
  { u: 80, w0: 100, w1: 324, roof: null, faces: [face(2, "saikyo", "渋谷・横浜方面", "for Shibuya, Yokohama", 1), face(1, "saikyo", "渋谷・新木場方面", "for Shibuya, Shin-Kiba", 1)] },
] as const;
export const TRACKS: Track[] = ISLANDS.flatMap((s, island) => s.faces.map((f, i) => {
  const side = i ? 1 : -1;
  return { ...f, island, side, u: s.u + side * TRACK, wc: (s.w0 + s.w1) / 2, state: { offset: 0, doors: 0, open: false, visible: true } } as Track;
}));
export const trackNo = (n: number) => TRACKS.find(t => t.no === n)!;
export const carCentres = (t: Track) => { const n = LINES[t.line].cars; return Array.from({ length: n }, (_, i) => t.wc + (i - (n - 1) / 2) * CAR); };
/** −1 for the first car, whose cab faces −w, +1 for the last, 0 between. */
export const carEnd = (i: number, cars: number): -1 | 0 | 1 => i === 0 ? -1 : i === cars - 1 ? 1 : 0;
export const doorOffsets = (line: LineId, end: -1 | 0 | 1 = 0): readonly number[] => {
  const l = LINES[line], s = l.series && SERIES[l.series];
  if (!s) return l.express ? [-8.2, 8.2] : DOORS;
  return end < 0 ? s.lead : end > 0 ? s.lead.map(d => -d).reverse() : s.mid;
};
export const cabDepth = (line: LineId) => { const s = LINES[line].series; return s ? SERIES[s].cab : 0; };
const boardingDoors = (t: Track) => carCentres(t).flatMap((c, i, all) => doorOffsets(t.line, carEnd(i, all.length)).map(d => c + d));

/** Stairs (2.2 m) with an escalator (1 m) beside them, relative to the island axis. */
export const STAIR = [-2.1, 0.1] as const, BELT = [0.5, 1.5] as const, WELL = [-2.3, 1.7] as const;
export interface Flight { island: number; w0: number; w1: number; y0: number; y1: number; belt: 1 | -1; /** Slab opening on the platform. */ open: [number, number] }
export const FLIGHTS: Flight[] = [
  ...[0, 1, 2, 3, 4].flatMap(island => [
    { island, w0: 6, w1: 18, y0: Y.b1, y1: Y.platform, belt: 1, open: [11.4, 18] },
    { island, w0: -20, w1: -8, y0: Y.platform, y1: Y.b1, belt: 1, open: [-20, -13.4] },
    { island, w0: 74, w1: 86, y0: Y.platform, y1: Y.south, belt: 1, open: [74, 86] },
  ] as Flight[]),
  ...[5, 6, 7].map(island => ({ island, w0: 116, w1: 128, y0: Y.south, y1: Y.platform, belt: -1, open: [116, 128] }) as Flight),
];
/** Whether B1 can be seen from here: below the platforms, or on a platform close enough to a stair well to look down into it. At 30 m the well mouth is a few pixels, so B1 does not pop in. */
export function seesB1(x: number, y: number, z: number): boolean {
  if (y < 0.6) return true;
  if (y > Y.platform + 0.5) return false;
  const [u, w] = S.from(x, z);
  return FLIGHTS.some(f => {
    if (f.y0 !== Y.b1 && f.y1 !== Y.b1) return false;
    const c = ISLANDS[f.island]!.u;
    return u > c + WELL[0] - 5 && u < c + WELL[1] + 5 && w > f.open[0] - 30 && w < f.open[1] + 30;
  });
}

// B1 stands where P1 measured the two gates (jr-west-gate and jr-east-gate in stations/shinjuku/data/rail/positions.ts).
// The paid concourse has a bay on its east side for the east gate. The free passage runs north of the gates and widens
// into a lobby at each end, beside the paid block. The outlines between the gates are illustrative.
export const B1 = { u0: -40, u1: 42, w0: -46, w1: 24 }, BAY = { u1: 62, w1: -24 };
export const PASS = { u0: -100, u1: 112, w0: -75, w1: -51 }, LOBBY = { u0: B1.u0, u1: BAY.u1, w1: -36 };
export const SOUTH = { u0: -42, u1: 90, w0: 86, w1: 116 };
export const HALL = { u0: 8, u1: 42, w0: 119, w1: 166 };
// Illustrative section, west to east. Reverse landmark order from JR East's
// https://media.jreast.co.jp/articles/5644. Only the order, not the run or rise, is surveyed by the source.
const southRuns = (b1: number) => {
  const foot = -60 - (1.6 - b1) / 0.5; // The first climb keeps its slope from any B1.
  return [
    { id: "south-b1", a: -87, b: foot, low: b1, high: b1 },
    { id: "south-rise-1", a: foot, b: -60, low: b1, high: 1.6 },
    { id: "south-landing", a: -60, b: -55, low: 1.6, high: 1.6 },
    { id: "south-rise-2", a: -55, b: -41, low: 1.6, high: 8.65 },
    { id: "south-top", a: -41, b: -32, low: 8.65, high: 8.65 },
    { id: "south-short", a: -32, b: -28, low: 8.65, high: Y.south },
    { id: "odakyu-front", a: -28, b: HALL.u0, low: Y.south, high: Y.south },
  ];
};
export const SOUTH_APPROACH = southRuns(Y.b1);

/** Where the public south hall, its gates and the approach stand. The paid hall and the platforms stay in `S`. */
export interface SouthPlace { frame: Frame; /** The hall's shift in `S`. */ du: number; dw: number; b1: number; runs: typeof SOUTH_APPROACH }
const southPlace = (du: number, dw: number, b1: number): SouthPlace =>
  ({ frame: new Frame(...S.to(du, dw), S.angle), du, dw, b1, runs: southRuns(b1) });
export const GRAND_SOUTH = southPlace(0, 0, Y.b1);
/** jr-south-gate and odakyu-south-gate in stations/shinjuku/data/rail/positions.ts, from the E27 B1 floor. Illustrative. */
export const EXPLORER_SOUTH = southPlace(-40, 9, -7.8);
/** The hall's front in the Explorer's place: the station building's wall, askew across HALL.u0..HALL.u1 (HALL frame). */
export const SOUTH_FRONT = (u: number) => 160.823 - 0.1227 * u;

export function southApproach(nav: Nav, open = false, speed = 0.62, place = GRAND_SOUTH) {
  const S = place.frame;
  for (const {id, a, b, low, high} of place.runs) {
    if (low === high) nav.slab(id, "transfer", S, a, b, 137, 143, low);
    else if (low > high) nav.ramp(id, "transfer", S, a, b, 137, 143, low, high, true);
    else {
      nav.ramp(id + "-stairs", "transfer", S, a, b, 140, 143, low, high, true);
      nav.ramp(id + "-belt", "transfer", S, a, b, 138.35, 139.65, low, high, true, speed / Math.hypot(1, (high - low) / (b - a)));
      nav.ramp(id + "-down", "transfer", S, a, b, 137, 138.25, low, high, true, -speed / Math.hypot(1, (high - low) / (b - a)));
      for (const w of [138.3, 139.85]) nav.line(S, a - 0.35, w, b + 0.35, w, low, high + 1);
    }
    for (const w of [137, 143]) {
      if (w === 137 && id === "odakyu-front") continue;
      nav.line(S, a, w, b, w, Math.min(low,high), Math.max(low,high) + 3);
    }
  }
  if (!open) nav.line(S, -87, 137, -87, 143, place.b1, place.b1 + 4);
  // Recess for the Odakyu gates. The private side is outside this walk.
  nav.slab("odakyu-apron", "transfer", S, -22, -7, 133, 137, Y.south);
  for (const [a,b] of [[-28,-22],[-7,8]] as const) nav.line(S, a, 137, b, 137, 7, 11);
  for (const u of [-22,-7]) nav.line(S, u, 133, u, 137, 7, 11);
  nav.line(S, -22, 133, -7, 133, 7, 11);
}

/** Ticket gates: machine centres sit on half metres, so each aisle centre is a whole metre. */
export const GATES = [
  { id: "west", ja: "西改札", en: "West Gate", u0: -20, u1: -4, w: -48.5, y: Y.b1, out: -1 },
  { id: "east", ja: "東改札", en: "East Gate", u0: 44, u1: 62, w: -48, y: Y.b1, out: -1 },
  { id: "south", ja: "南改札", en: "South Gate", u0: 10, u1: 40, w: 117.5, y: Y.south, out: 1 },
] as const;
export const redGateLamp = (machine: number) => machine % 5 === 2;
export const B1_GATES = [GATES[0], GATES[1]] as const;
export const EXITS = [
  { id: "east", ja: "東口", en: "East Exit", u0: 112, u1: 124, foot: 112, head: 124 },
  { id: "west", ja: "西口", en: "West Exit", u0: -112, u1: -100, foot: -100, head: -112 },
] as const;
export const EXIT_W = { stair: [-56, -46], up: [-44.5, -43.5], down: [-42.5, -41.5], hole: [-56.4, -41] } as const;

/** Kōshū-kaidō crosses the tracks on a deck: centreline x, z, height, then the half widths north and south. */
export const DECK = [[-105, -165, 0, 13, 13], [-5, -203, 6.95, 13, 13], [40, -219, 7, 15, 13], [62, -226, 7, 21, 13], [100, -238, 7, 21, 13], [150, -250, 7, 20, 13], [200, -262, 6.95, 13, 13], [300, -294, 0, 13, 13]] as const;
export const deckEdge = (() => {
  const north: P2[] = [], south: P2[] = [];
  DECK.forEach((p, i) => {
    const a = DECK[Math.max(0, i - 1)]!, b = DECK[Math.min(DECK.length - 1, i + 1)]!, d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (b[1] - a[1]) / d, nz = -(b[0] - a[0]) / d; // left of travel = north
    north.push([p[0] + nx * p[3], p[1] + nz * p[3]]); south.push([p[0] - nx * p[4], p[1] - nz * p[4]]);
  });
  return { north, south };
})();
/** The cutting the tracks run in, open to the sky north of the deck. */
export const CORRIDOR: P2[] = [S.to(-41.5, -330), S.to(41.5, -330), S.to(41.5, 96), S.to(92, 96), S.to(92, 345), S.to(-41.5, 345)];
export const inCorridor = (x: number, z: number) => inside(CORRIDOR, x, z);
export const GROUND: P2[] = [[-330, -700], [720, -700], [720, 170], [-330, 170]];

export interface Door { id: string; x: number; z: number; y: number; /** Unit vector into the building. */ in: P2; level: string; note?: string }
interface RolloutRow { id: string; entrance: { point: number[]; inward: number[]; level: string }; note?: string }
export function storeDoors(rows: readonly RolloutRow[]): Door[] {
  const doors: Door[] = [...rows, ...modeledStores].map(r => ({
    id: r.id, x: r.entrance.point[0]!, z: r.entrance.point[1]!, y: r.id === "lumine-2-shinjuku" ? Y.south : 0,
    in: [r.entrance.inward[0]!, r.entrance.inward[1]!] as P2, level: r.entrance.level,
    note: r.note,
  }));
  const south = [S.sin, S.cos] as const;
  for (const [id, u] of [["lumine-est-shinjuku", 66], ["keio-shinjuku", -84]] as const) {
    const [x, z] = S.to(u, LOBBY.w1);
    doors.push({ id, x, z, y: Y.b1, in: south, level: "B1" });
  }
  return doors;
}

export interface Block { id: string; ring: P2[]; h: number }
/** Canopies are redrawn as platforms; the former Odakyū main building is a work site. */
const REDRAWN = /^bldg_(4712e66f|b1a6073a|8ec3c42d|c3c5dbf3|f4460f5e|8a1926c9|6afa62a2|aaead465|5b085dcc|633705e1|a72cedc4|ac4cd51d|5fbe86cb|af1ca9e7)/;
export const isRedrawn = (id: string) => REDRAWN.test(id);
export const WORKS: P2[] = [[-9, -300], [27, -304], [25, -440], [17, -452], [-13, -452], [-12, -400]];

function platformFloor(nav: Nav, i: number, start: number = ISLANDS[i]!.w0, end: number = ISLANDS[i]!.w1, beltSpeed = .62) {
  const s = ISLANDS[i]!, own = FLIGHTS.filter(f => f.island === i && f.w0 >= start && f.w1 <= end);
  nav.slab(`platform-${s.faces[0].no}-${s.faces[1].no}`, "platform", S, s.u - HALF, s.u + HALF, start, end, Y.platform, {
    holes: own.map(f => S.rect(s.u + WELL[0], s.u + WELL[1], f.open[0], f.open[1])),
  });
  for (const w of [start, end]) nav.line(S, s.u - HALF, w, s.u + HALF, w, 0, 4);
  for (const f of own) {
    const lowIsB1 = f.y0 === Y.b1 || f.y1 === Y.b1, bottom = Math.min(f.y0, f.y1), top = Math.max(f.y0, f.y1);
    nav.ramp(`stair-${i}-${f.w0}`, lowIsB1 ? "b1" : "south", S, s.u + STAIR[0], s.u + STAIR[1], f.w0, f.w1, f.y0, f.y1);
    nav.ramp(`belt-${i}-${f.w0}`, lowIsB1 ? "b1" : "south", S, s.u + BELT[0], s.u + BELT[1], f.w0, f.w1, f.y0, f.y1, false, beltSpeed * f.belt);
    for (const u of [WELL[0], (STAIR[1] + BELT[0]) / 2, WELL[1]]) nav.line(S, s.u + u, f.w0, s.u + u, f.w1, bottom, top + 1.1);
    // The closed end of the well: under the flight below, behind the parapet above.
    const high = f.y1 > f.y0 ? f.w1 : f.w0, low = f.y1 > f.y0 ? f.w0 : f.w1;
    nav.line(S, s.u + WELL[0], high, s.u + WELL[1], high, bottom, top - 2.2);
    if (lowIsB1) { const e = f.open[0] === high ? f.open[1] : f.open[0]; nav.line(S, s.u + WELL[0], e, s.u + WELL[1], e, Y.platform, Y.platform + 1.1); }
    else nav.line(S, s.u + WELL[0], low, s.u + WELL[1], low, Y.platform + 2.6, top);
  }
}

function gateFloor(nav: Nav, g: typeof GATES[number], S: Frame) {
  const [a, b] = g.id === "south" ? [SOUTH.w1, HALL.w0] : [PASS.w1, B1.w0];
  nav.slab(`gate-${g.id}`, g.id === "south" ? "south" : "b1", S, g.u0, g.u1, a, b, g.y);
  for (let u = g.u0 + 0.5; u < g.u1; u++) nav.block(S, u - 0.11, u + 0.11, g.w - 0.95, g.w + 0.95, g.y, g.y + 1.1);
  for (const u of [g.u0, g.u1]) nav.line(S, u, a, u, b, g.y, g.y + 3);
}

function wallBut(nav: Nav, w: number, u0: number, u1: number, y: number, gaps: (readonly [number, number])[], frame = S) {
  let at = u0;
  for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) { nav.line(frame, at, w, a, w, y, y + 3); at = b; }
  nav.line(frame, at, w, u1, w, y, y + 3);
}

/** Roof columns along an island's platform: every 10 m from r0 + 5 to r1, clear of its stairwells. */
export function platformColumns(i: number, r0: number, r1: number) {
  const own = FLIGHTS.filter(f => f.island === i), out: number[] = [];
  for (let w = r0 + 5; w < r1 - 1; w += 10) if (!own.some(f => w > f.open[0] - 1.2 && w < f.open[1] + 1.2) && !(w > 82 && w < 118)) out.push(w);
  return out;
}
/** Vending machines or benches along an island's platform: every 19 m from w0 + 9, clear of its stairwells. */
export function platformStops(i: number) {
  const s = ISLANDS[i]!, own = FLIGHTS.filter(f => f.island === i), out: number[] = [];
  for (let w = s.w0 + 9; w < s.w1 - 6; w += 19) if (!own.some(f => w > f.open[0] - 4 && w < f.open[1] + 4) && !(w > 80 && w < 130)) out.push(w);
  return out;
}

// Trains stand at the two Yamanote islands and the two Chuo rapid islands the South Gate's stairs reach: 12 and 8.
export const SOUTH_TRACKS = [14, 15] as const;
export const SOUTH_OPEN = [14, 15, 12, 8] as const;
export type SouthTrack = typeof SOUTH_OPEN[number];
/** The South tracks of a line, in platform order west to east. */
export const southTracks = (line: LineId): readonly SouthTrack[] => SOUTH_OPEN.filter(no => trackNo(no).line === line);
/** The islands those flights stand on, west to east. */
export const SOUTH_ISLANDS = [...new Set(SOUTH_OPEN.map(no => trackNo(no).island))].sort((a, b) => a - b);
export const SOUTH_PLATFORM_START = 55;
export function southFlight(no: SouthTrack) {
  const t = trackNo(no), island = ISLANDS[t.island]!;
  const flight = FLIGHTS.find(f => f.island === t.island && f.y1 === Y.south)!;
  const doors = boardingDoors(t).filter(w => w >= SOUTH_PLATFORM_START && w < flight.w1);
  return { no, t, island, flight, doors };
}

/** What stands on the South rehearsal's tracks: the E235, the shared JY train when the E235 files cannot be loaded,
 * or the Chūō Rapid E233 (bodies or its simple stand-in, which share one door list). */
export type SouthTrain = "classic" | "e235" | "e233";
/** The train kind a line stands, given what is standing now. */
export function southStanding(no: SouthTrack, standing: readonly SouthTrain[]): SouthTrain | null {
  const order: readonly SouthTrain[] = trackNo(no).line === "chuo" ? ["e233"] : ["e235", "classic"];
  return order.find(kind => standing.includes(kind)) ?? null;
}
/** The shared JY train has one door pitch, so its doors stand up to 0.24 m off the platform doors. */
export function southDoors(no: SouthTrack, train: SouthTrain): readonly number[] {
  const { t, doors } = southFlight(no), pitch = doors[1]! - doors[0]!;
  if (train !== "classic") return doors;
  return doors.map((_, i) => t.side > 0 ? doors.at(-1)! - (doors.length - 1 - i) * pitch : doors[0]! + i * pitch);
}

/** The openings, floor and sides of one kind of train, while it stands there. */
function southTrain(nav: Nav, no: SouthTrack, train: SouthTrain, on: () => boolean) {
  const { t, island, flight, doors: screens } = southFlight(no), doors = southDoors(no, train);
  const across = (k: number) => island.u + t.side * k, edge = across(3.82), near = across(TRACK - 1.42), far = across(TRACK + 1.42);
  const pitch = doors[1]! - doors[0]!, fence = Y.platform + 1.25, top = Y.train + 2.3;
  // The shared train's cab and last door lie beyond the two platform fences.
  const { cars, series } = LINES[t.line];
  const [w0, w1] = series ? [t.wc - (cars * CAR) / 2, t.wc + (cars * CAR) / 2]
    : [doors[0]! - pitch, doors.at(-1)! + pitch];
  let screen: number = SOUTH_PLATFORM_START, side = w0;
  doors.forEach((d, i) => {
    const s = screens[i]!;
    nav.line(S, edge, screen, edge, s - .95, Y.platform, fence, on);
    nav.line(S, near, side, near, d - DOOR / 2, Y.platform, top, on);
    // Nobody steps sideways between the platform doors and the car.
    for (const k of [-1, 1]) nav.line(S, edge, s + k * .95, near, d + k * DOOR / 2, Y.platform, fence, on);
    screen = s + .95; side = d + DOOR / 2;
  });
  nav.line(S, edge, screen, edge, flight.w1, Y.platform, fence, on);
  nav.line(S, near, side, near, w1, Y.platform, top, on);
  nav.line(S, far, w0, far, w1, Y.platform, top, on);
  const lip = across(HALF);
  nav.slab(`train-${no}`, `train-${no}`, S, Math.min(lip, far), Math.max(lip, far), w0, w1, Y.train, { on });
  const cab = series ? .25 + cabDepth(t.line) : 0;
  for (const w of [w0 + cab, w1 - cab]) nav.line(S, near, w, far, w, Y.platform, top, on);
  // Between cars only the gangway is open.
  const joints = series ? carCentres(t).slice(1).map(c => c - CAR / 2) : [(w0 + w1) / 2];
  for (const w of joints) for (const [a, b] of [[near, across(TRACK - .5)], [across(TRACK + .5), far]] as const) nav.line(S, a, w, b, w, Y.platform, top, on);
}

/** The way from the hall's gates to a platform's stairs, for someone walking in. */
export function southTurn(no: SouthTrack, place: SouthPlace) {
  const across = southFlight(no).island.u + (STAIR[0] + STAIR[1]) / 2 - ((GATES[2].u0 + GATES[2].u1) / 2 + place.du);
  return Math.abs(across) < 3 ? "↑" : across < 0 ? "←" : "→";
}

/** `standing` tells which trains stand now. Without one a track's platform doors stay shut. */
export function southTransfer(nav: Nav, speed: number, place = GRAND_SOUTH, standing: () => readonly SouthTrain[] = () => []) {
  const g = GATES[2], { du, frame } = place, w1 = SOUTH.w1 + place.dw;
  gateFloor(nav, g, frame);
  wallBut(nav, HALL.w0, HALL.u0, HALL.u1, Y.south, [[g.u0, g.u1]], frame);
  nav.slab("south", "south", S, SOUTH.u0, HALL.u1, SOUTH.w0, w1, Y.south);
  wallBut(nav, w1, SOUTH.u0, HALL.u1, Y.south, [[g.u0 + du, g.u1 + du]]);
  for (const u of [SOUTH.u0, HALL.u1]) nav.line(S, u, SOUTH.w0, u, w1, Y.south, Y.southCeil);
  for (let u = -36; u < HALL.u1; u += 14) nav.block(S, u-.45, u+.45, 107.55, 108.45, Y.south, Y.southCeil);
  const kindsFor = (line: LineId): readonly SouthTrain[] => line === "chuo" ? ["e233"] : ["classic", "e235"];
  const mouths = SOUTH_OPEN.map(no => {
    const { t, island: { u }, flight: f } = southFlight(no);
    platformFloor(nav, t.island, SOUTH_PLATFORM_START, f.w1, speed / Math.hypot(1, (f.y1-f.y0)/(f.w1-f.w0)));
    for (const side of [-1, 1]) {
      const edge = u + side * (t.side === side ? 3.82 : HALF);
      // Only a track that can hold a train opens its platform edge, and only while one stands there.
      nav.line(S, edge, SOUTH_PLATFORM_START, edge, f.w1, Y.platform, Y.platform+1.25, t.side === side ? () => southStanding(no, standing()) === null : undefined);
    }
    for (const kind of kindsFor(t.line)) southTrain(nav, no, kind, () => southStanding(no, standing()) === kind);
    return [u + WELL[0], u + WELL[1]] as const;
  });
  // Roof columns and the paired vending machines / benches, where the island's platform draws them.
  for (const i of SOUTH_ISLANDS) {
    const s = ISLANDS[i]!, r0 = s.roof ? s.roof[0]! : s.w0;
    for (const w of platformColumns(i, r0, SOUTH.w0)) if (w >= SOUTH_PLATFORM_START) nav.block(S, s.u-.21, s.u+.21, w-.21, w+.21, Y.platform, 5);
    for (const w of platformStops(i)) if (w >= SOUTH_PLATFORM_START && w < SOUTH.w0) nav.block(S, s.u-1.2, s.u+1.2, w-1.3, w+1.3, Y.platform, Y.platform+2);
  }
  wallBut(nav, SOUTH.w0, SOUTH.u0, HALL.u1, Y.south, mouths);
}

/** One platform with its flights, its two trains, their doors and the platform edges. */
function platformArea(nav: Nav, i: number) {
  platformFloor(nav, i);
  for (const t of TRACKS.filter(t => t.island === i)) {
    const s = ISLANDS[t.island]!, edge = s.u + t.side * HALF, near = t.u - t.side * 1.42, far = t.u + t.side * 1.42;
    const spans = boardingDoors(t), shut = () => !t.state.open;
    let from = s.w0;
    for (const d of spans) {
      nav.line(S, edge, from, edge, d - DOOR / 2, Y.platform, 3); nav.line(S, near, from, near, d - DOOR / 2, Y.platform, 3);
      nav.line(S, edge, d - DOOR / 2, edge, d + DOOR / 2, Y.platform, 3, shut);
      from = d + DOOR / 2;
    }
    nav.line(S, edge, from, edge, s.w1, Y.platform, 3); nav.line(S, near, from, near, s.w1, Y.platform, 3);
    const n = LINES[t.line].cars, w0 = t.wc - (n * CAR) / 2, w1 = t.wc + (n * CAR) / 2, a = Math.min(edge, far), b = Math.max(edge, far);
    nav.slab(`train-${t.no}`, `train-${t.no}`, S, a, b, w0, w1, Y.train, { on: () => t.state.open });
    nav.line(S, far, w0, far, w1, Y.platform, 3); nav.line(S, a, w0, b, w0, Y.platform, 3); nav.line(S, a, w1, b, w1, Y.platform, 3);
    // The wall behind each cab of a series car (trains.ts builds it 0.25 m in from the car end plus the cab's depth).
    const cab = cabDepth(t.line);
    if (cab) for (const w of [w0 + 0.25 + cab, w1 - 0.25 - cab]) nav.line(S, a, w, b, w, Y.platform, 3);
  }
}

/** B1: paid concourse, free passage and the two gates between them. */
function b1Area(nav: Nav) {
  const flightHole = (f: Flight) => S.rect(ISLANDS[f.island]!.u + WELL[0], ISLANDS[f.island]!.u + WELL[1], f.w0, f.w1);
  const wells = FLIGHTS.filter(f => f.y0 === Y.b1 || f.y1 === Y.b1).map(flightHole);
  nav.slab("concourse", "b1", S, B1.u0, BAY.u1, B1.w0, B1.w1, Y.b1, { holes: [...wells, S.rect(B1.u1, BAY.u1, BAY.w1, B1.w1)] });
  nav.slab("passage", "b1", S, PASS.u0, PASS.u1, PASS.w0, LOBBY.w1, Y.b1, { holes: [S.rect(LOBBY.u0, LOBBY.u1, PASS.w1, LOBBY.w1)] });
  for (const g of B1_GATES) gateFloor(nav, g, S);
  const b1Gates = B1_GATES.map(g => [g.u0, g.u1] as const);
  for (const w of [B1.w0, PASS.w1]) wallBut(nav, w, B1.u0, BAY.u1, Y.b1, b1Gates);
  wallBut(nav, B1.w1, B1.u0, B1.u1, Y.b1, []); wallBut(nav, BAY.w1, B1.u1, BAY.u1, Y.b1, []);
  wallBut(nav, PASS.w0, PASS.u0, PASS.u1, Y.b1, []); wallBut(nav, LOBBY.w1, PASS.u0, PASS.u1, Y.b1, [[LOBBY.u0, LOBBY.u1]]);
  for (const [u, a, b] of B1_SIDES) nav.line(S, u, a, u, b, Y.b1, Y.b1 + 3);
  for (const [u, w] of COLUMNS) nav.block(S, u - 0.45, u + 0.45, w - 0.45, w + 0.45, Y.b1, Y.b1 + 3);
  const { first, count, width, back, depth } = WEST_LOCKERS;
  nav.block(S, first - width / 2, first + (count - 0.5) * width, back - depth, back, Y.b1, Y.b1 + 2.01);
}

/** A street exit: one stair and two escalators from the passage. */
function exitArea(nav: Nav, e: typeof EXITS[number]) {
  const flat = (id: string, w: readonly [number, number], belt = 0) => {
    const up = e.head > e.foot, [y0, y1] = up ? [Y.b1, 0] : [0, Y.b1];
    nav.ramp(`exit-${e.id}-${id}`, "b1", S, e.u0, e.u1, w[0], w[1], y0, y1, true, belt * (up ? 1 : -1));
    for (const k of w) nav.line(S, e.u0, k, e.u1, k, Y.b1, 1.1);
  };
  flat("stair", EXIT_W.stair); flat("up", EXIT_W.up, 0.62); flat("down", EXIT_W.down, -0.62);
  nav.line(S, e.foot, PASS.w0, e.foot, EXIT_W.stair[0], Y.b1, Y.b1 + 3); nav.line(S, e.foot, EXIT_W.stair[1], e.foot, EXIT_W.up[0], Y.b1, Y.b1 + 3);
  nav.line(S, e.foot, EXIT_W.up[1], e.foot, EXIT_W.down[0], Y.b1, Y.b1 + 3); nav.line(S, e.foot, EXIT_W.down[1], e.foot, LOBBY.w1, Y.b1, Y.b1 + 3);
  nav.line(S, e.foot, EXIT_W.hole[0], e.foot, EXIT_W.hole[1], 0, 1.1);
  for (const k of EXIT_W.hole) nav.line(S, e.u0, k, e.u1, k, 0, 1.1);
}

/** The south concourse, its gate, and its public hall on the deck. */
function southArea(nav: Nav) {
  gateFloor(nav, GATES[2], S);
  southApproach(nav);
  nav.slab("south", "south", S, SOUTH.u0, SOUTH.u1, SOUTH.w0, SOUTH.w1, Y.south);
  nav.slab("south-hall", "south", S, HALL.u0, HALL.u1, HALL.w0, HALL.w1, Y.south);
  const mouth = (list: number[]) => list.map(i => [ISLANDS[i]!.u + WELL[0], ISLANDS[i]!.u + WELL[1]] as const);
  wallBut(nav, SOUTH.w0, SOUTH.u0, SOUTH.u1, Y.south, mouth([0, 1, 2, 3, 4]));
  wallBut(nav, SOUTH.w1, SOUTH.u0, SOUTH.u1, Y.south, [[GATES[2].u0, GATES[2].u1], ...mouth([5, 6, 7])]);
  for (const u of [SOUTH.u0, SOUTH.u1]) nav.line(S, u, SOUTH.w0, u, SOUTH.w1, Y.south, Y.south + 3);
  // The façade ends at w = 153. The exposed edge of the hall floor continues
  // to the sloping north edge of the deck. Keep the walker's full radius on it.
  const kerb = deckEdge.north.map(([x, z]) => S.from(x, z));
  for (const u of [HALL.u0, HALL.u1]) {
    const i = kerb.findIndex(([x]) => x >= u), [u0, w0] = kerb[i - 1]!, [u1, w1] = kerb[i]!;
    const w = w0 + (w1 - w0) * (u - u0) / (u1 - u0);
    if (u === HALL.u0) {
      nav.line(S, u, HALL.w0, u, 137, Y.south, Y.south + 3);
      nav.line(S, u, 143, u, w, Y.south, Y.south + 3);
    } else nav.line(S, u, HALL.w0, u, w, Y.south, Y.south + 3);
  }
  wallBut(nav, HALL.w0, HALL.u0, HALL.u1, Y.south, [[GATES[2].u0, GATES[2].u1]]);
}

/** The parts of the JR station. Each builds on its own; together they are the whole. */
export type AreaId = `platform-${number}` | "b1" | `exit-${typeof EXITS[number]["id"]}` | "south";
export const AREAS: { id: AreaId; nav: (nav: Nav) => void }[] = [
  ...ISLANDS.map((_, i) => ({ id: `platform-${i}` as const, nav: (nav: Nav) => platformArea(nav, i) })),
  { id: "b1", nav: b1Area },
  ...EXITS.map(e => ({ id: `exit-${e.id}` as const, nav: (nav: Nav) => exitArea(nav, e) })),
  { id: "south", nav: southArea },
];

// Seven bottom-back anchored locker bays, clear of the Keio entrance trim.
export const WEST_LOCKERS = { first: -98.6, width: 1.52, count: 7, back: LOBBY.w1 - 0.14, depth: 0.616 };

export function buildNav(nav: Nav, blocks: readonly Block[]) {
  for (const area of AREAS) area.nav(nav);
  streetNav(nav, blocks);
}

/**
 * What the station stands in: the south deck, the street and the city's blocks. With a `part`, the street is only that
 * piece of it and ends in the open, for a host that has its own buildings and ground around it. The station's exits are
 * not cut out of a part: a host that has their stairs passes them in `holes`.
 */
export function streetNav(nav: Nav, blocks: readonly Block[], part?: { ring: P2[]; holes: P2[][] }) {
  // Deck: a fan of quads, each on its own plane.
  const { north, south } = deckEdge;
  for (let i = 0; i + 1 < DECK.length; i++) {
    const p = DECK[i]!, q = DECK[i + 1]!, dx = q[0] - p[0], dz = q[1] - p[1], k = (q[2] - p[2]) / (dx * dx + dz * dz);
    nav.floor({ id: `deck-${i}`, zone: "street", poly: [north[i]!, north[i + 1]!, south[i + 1]!, south[i]!], a: k * dx, b: k * dz, c: p[2] - k * (dx * p[0] + dz * p[1]) });
    const hall = S.to(HALL.u0, HALL.w1), hallEnd = S.to(HALL.u1, HALL.w1);
    for (const [side, e] of [[north, 0], [south, 1]] as const) {
      const a = side[i]!, b = side[i + 1]!;
      const cut = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      for (let t = 0; t < 40; t++) {
        const m = cut((t + 0.5) / 40), h = p[2] + (q[2] - p[2]) * ((t + 0.5) / 40);
        const open = !e && (m[0] > hall[0] - 0.5 && m[0] < hallEnd[0] - 1);
        if (h > 0.45 && !open) nav.wall(cut(t / 40), cut((t + 1) / 40), h - 1.5, h + 1.1);
      }
    }
  }
  // Street, less the cutting, the deck and the exits.
  const deckRing = [...north, ...[...south].reverse()];
  nav.floor({ id: "street", zone: "street", poly: part?.ring ?? GROUND, a: 0, b: 0, c: 0, holes: [...(part?.holes ?? []), CORRIDOR, deckRing, S.rect(-75, -42, 137, 143), ...(part ? [] : EXITS.map(e => S.rect(e.u0, e.u1, EXIT_W.hole[0], EXIT_W.hole[1])))] });
  nav.ring(WORKS, 0, 4);
  if (part) return;
  nav.ring(CORRIDOR, -1, 2.4); nav.ring(GROUND, 0, 3);
  for (const b of blocks) b.ring.forEach((p, i) => {
    const q = b.ring[(i + 1) % b.ring.length]!;
    if (!inCorridor((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)) nav.wall(p, q, 0, b.h);
  });
}
/** Walls of B1 that run along w: the sides of the concourse and its bay, then of the two lobbies. */
export const B1_SIDES = [[B1.u0, B1.w0, B1.w1], [B1.u1, BAY.w1, B1.w1], [BAY.u1, B1.w0, BAY.w1], [LOBBY.u0, PASS.w1, LOBBY.w1], [LOBBY.u1, PASS.w1, LOBBY.w1]] as const;
/** Column grid of the B1 halls, kept off the flights and gates. */
export const COLUMNS: P2[] = [
  ...[-38, -23, -7.3, 7.9, 23.4, 39].flatMap(u => [-37, -26, -14, 0, 14].map(w => [u, w] as P2)), [52.5, -35],
  ...Array.from({ length: 14 }, (_, i) => -92 + i * 15).flatMap(u => [[u, -68], [u, -58]] as P2[]).filter(([u]) => u < 106),
];

/** Named spots for the map, the guide and the tests: [x, z] just off the thing itself. */
export interface Place { id: string; ja: string; zh: string; at: { x: number; y: number; z: number }; face: number }
export function places(doors: readonly Door[], portrait = false): Place[] {
  const spot = (id: string, ja: string, zh: string, u: number, w: number, y: number, fu: number, fw: number): Place => {
    const [x, z] = S.to(u, w), [x2, z2] = S.to(u + fu, w + fw);
    return { id, ja, zh, at: { x, y, z }, face: Math.atan2(-(x2 - x), -(z2 - z)) };
  };
  return [
    // On narrow screens look diagonally across the east plaza. The corner
    // building hides the station name if we back straight down this street.
    portrait ? spot("east-plaza", "東口駅前広場", "東口廣場", 145.5, -53, 0, -21, 4.3)
      : spot("east-plaza", "東口駅前広場", "東口廣場", 134, -50, 0, -1, 0),
    portrait ? spot("west-plaza", "西口地上", "西口地上", -133.5, -48.7, 0, 1, 0)
      : spot("west-plaza", "西口地上", "西口地上", -120, -50, 0, 1, 0),
    spot("passage", "東西自由通路", "東西自由通路", 40, -63, Y.b1, -1, 0),
    // Leave room for the full nine-metre sign on a portrait screen.
    // Look past the column at (43, -58) towards the middle of the gate.
    spot("east-gate", "東改札", "東改札", 47.5, -64.5, Y.b1, 5.5, 16.5),
    spot("west-gate", "西改札", "西改札", -12, -64.5, Y.b1, 0, 1),
    spot("south-gate", "南改札", "南改札", 25, 134, Y.south, 0, -1),
    spot("south-b1", "南口方面（B1）", "往南口（B1）", -81, 139, Y.b1, 1, 0),
    spot("south-hall", "南口ホール西側", "南口大廳西側", 10, 146, Y.south, 15, -23),
    spot("south-meeting", "南改札前（改札外）", "南改札外", 25, 123, Y.south, 0, -1),
    ...TRACKS.map(t => {
      // Meet a real opening in the platform barrier, clear of the stairs.
      const near = t.island < 5 ? 26 : 140;
      const w = boardingDoors(t).reduce((a, b) => Math.abs(b - near) < Math.abs(a - near) ? b : a);
      return spot(`track-${t.no}`, `${t.no}番線`, `${t.no} 番線`, ISLANDS[t.island]!.u + t.side * 2.15, w, Y.platform, t.side, 0);
    }),
    ...doors.map(d => ({ id: `door-${d.id}${d.level === "B1" ? "-b1" : ""}`, ja: d.id, zh: d.id, at: { x: d.x - d.in[0] * 2.4, y: d.y, z: d.z - d.in[1] * 2.4 }, face: Math.atan2(-d.in[0], -d.in[1]) })),
  ];
}
export const zoneOf = (f: Floor | null) => f?.zone ?? "street";
