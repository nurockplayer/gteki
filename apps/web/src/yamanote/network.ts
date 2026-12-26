// The game's Metro network: three services, each a run of platforms in line
// order, joined at two junctions. Names only; the game has no timetable.
// Source for the Oedo order: Toei guide 2026, p. 5
// (https://www.kotsu.metro.tokyo.jp/toei-guide/guide2026.pdf#page=5).
//
//   Y  Yurakucho  Y09 池袋 … Y13 飯田橋
//   N  Oedo north E28 都庁前 → E01 … E06 飯田橋
//   E  Oedo       E27 新宿 → E28 都庁前 → E29 → E30
//
// Y13 ⇄ E06 is a walk between two stations at Iidabashi; E28 ⇄ E28 is a
// change of platform at Tochomae. No train runs through either junction.

import type { HubPlace } from "../../../../stations/shared/yamanote/kit.ts";

// Names for the HUD (zh is Traditional Chinese) and the station signs, which
// follow Tokyo practice with kana and Simplified Chinese (sc).
export type MetroStop = { code: string; ja: string; kana: string; en: string; zh: string; sc: string };
export type LineId = "Y" | "E" | "N";
export type MetroLine = {
  id: LineId;
  letter: "Y" | "E";
  ja: string;
  en: string;
  zh: string;
  sc: string;
  color: number;
  band: string;
  hud: string;
  accent: string;
  upholstery: number;
  stops: readonly MetroStop[];
};

const stop = (code: string, ja: string, kana: string, en: string, zh: string, sc: string): MetroStop => ({
  code,
  ja,
  kana,
  en,
  zh,
  sc,
});
const E28 = stop("E28", "都庁前", "とちょうまえ", "Tochomae", "都廳前", "都厅前");
const yurakucho = { letter: "Y", ja: "有楽町線", en: "Yurakucho Line", zh: "有樂町線", sc: "有乐町线" } as const;
const oedo = { letter: "E", ja: "大江戸線", en: "Oedo Line", zh: "大江戶線", sc: "大江户线" } as const;
const yColors = { color: 0xcc9f54, band: "#c1a470", hud: "#edbf70", accent: "#b68a3f", upholstery: 0x177984 };
const eColors = { color: 0xd12266, band: "#b6007a", hud: "#ff86af", accent: "#c91359", upholstery: 0x933654 };

export const lines: Record<LineId, MetroLine> = {
  Y: {
    id: "Y",
    ...yurakucho,
    ...yColors,
    stops: [
      stop("Y09", "池袋", "いけぶくろ", "Ikebukuro", "池袋", "池袋"),
      stop("Y10", "東池袋", "ひがしいけぶくろ", "Higashi-ikebukuro", "東池袋", "东池袋"),
      stop("Y11", "護国寺", "ごこくじ", "Gokokuji", "護國寺", "护国寺"),
      stop("Y12", "江戸川橋", "えどがわばし", "Edogawabashi", "江戶川橋", "江户川桥"),
      stop("Y13", "飯田橋", "いいだばし", "Iidabashi", "飯田橋", "饭田桥"),
    ],
  },
  E: {
    id: "E",
    ...oedo,
    ...eColors,
    stops: [
      stop("E27", "新宿", "しんじゅく", "Shinjuku", "新宿", "新宿"),
      E28,
      stop("E29", "西新宿五丁目", "にししんじゅくごちょうめ", "Nishi-shinjuku-gochome", "西新宿五丁目", "西新宿五丁目"),
      stop("E30", "中野坂上", "なかのさかうえ", "Nakano-sakaue", "中野坂上", "中野坂上"),
    ],
  },
  N: {
    id: "N",
    ...oedo,
    ...eColors,
    stops: [
      E28,
      stop("E01", "新宿西口", "しんじゅくにしぐち", "Shinjuku-nishiguchi", "新宿西口", "新宿西口"),
      stop("E02", "東新宿", "ひがししんじゅく", "Higashi-shinjuku", "東新宿", "东新宿"),
      stop("E03", "若松河田", "わかまつかわだ", "Wakamatsu-kawada", "若松河田", "若松河田"),
      stop("E04", "牛込柳町", "うしごめやなぎちょう", "Ushigome-yanagicho", "牛込柳町", "牛込柳町"),
      stop("E05", "牛込神楽坂", "うしごめかぐらざか", "Ushigome-kagurazaka", "牛込神樂坂", "牛込神乐坂"),
      stop("E06", "飯田橋", "いいだばし", "Iidabashi", "飯田橋", "饭田桥"),
    ],
  },
};
export const lineIds = Object.keys(lines) as LineId[];

// A platform: one service at one of its stops.
export type Node = { line: LineId; index: number };
export type Junction = { kind: "walk" | "platform"; a: Node; b: Node };
export const junctions: readonly Junction[] = [
  { kind: "walk", a: { line: "Y", index: 4 }, b: { line: "N", index: 6 } },
  { kind: "platform", a: { line: "E", index: 1 }, b: { line: "N", index: 0 } },
];

// Each game's own line and JR hub (index 0 of that line).
export const homeLine: Record<HubPlace, LineId> = { ikebukuro: "Y", shinjuku: "E" };
export const hubs: Record<string, HubPlace> = { Y09: "ikebukuro", E27: "shinjuku" };

export const stopOf = (n: Node) => lines[n.line].stops[n.index]!;
export const codeOf = (n: Node) => stopOf(n).code;
export const same = (a: Node, b: Node) => a.line === b.line && a.index === b.index;
export const key = (n: Node) => n.line + n.index;
export const nodes: Node[] = lineIds.flatMap((line) => lines[line].stops.map((_, index) => ({ line, index })));
export const nodesOf = (code: string) => nodes.filter((n) => codeOf(n) === code);
/** Every station code once, in network order. */
export const codes = [...new Set(nodes.map(codeOf))];
export const stopByCode = (code: string) => stopOf(nodesOf(code)[0]!);
/** The junction leaving this platform, if any. */
export const junctionAt = (n: Node) => {
  for (const j of junctions) {
    if (same(j.a, n)) return { kind: j.kind, to: j.b };
    if (same(j.b, n)) return { kind: j.kind, to: j.a };
  }
  return undefined;
};

export type Leg =
  | { kind: "ride"; line: LineId; from: number; to: number }
  | { kind: "walk" | "platform"; from: Node; to: Node };

/** Stops a leg passes; 0 for a change on foot. */
export const legStops = (leg: Leg) => (leg.kind === "ride" ? Math.abs(leg.to - leg.from) : 0);
export const legEnd = (leg: Leg): Node => (leg.kind === "ride" ? { line: leg.line, index: leg.to } : leg.to);
export const legStart = (leg: Leg): Node => (leg.kind === "ride" ? { line: leg.line, index: leg.from } : leg.from);

// Fewest changes first, then fewest stops. `to` is a station code (either
// platform there will do) or one exact platform. Returns [] when already
// there and null when it can't be reached.
export function plan(from: Node, to: string | Node): Leg[] | null {
  const goal = (n: Node) => (typeof to === "string" ? codeOf(n) === to : same(n, to));
  if (!lines[from.line]?.stops[from.index]) return null;
  if (goal(from)) return [];
  const cost = new Map<string, [number, number]>([[key(from), [0, 0]]]);
  const parent = new Map<string, { node: Node; via: Leg }>();
  const open: Node[] = [from];
  const done = new Set<string>();
  const better = (a: [number, number], b?: [number, number]) => !b || a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  let found: Node | undefined;
  while (open.length) {
    open.sort((a, b) => {
      const [x, y] = [cost.get(key(a))!, cost.get(key(b))!];
      return x[0] - y[0] || x[1] - y[1];
    });
    const n = open.shift()!;
    if (done.has(key(n))) continue;
    done.add(key(n));
    if (goal(n)) {
      found = n;
      break;
    }
    const c = cost.get(key(n))!;
    const steps: { next: Node; via: Leg; add: [number, number] }[] = [];
    for (const d of [-1, 1]) {
      const index = n.index + d;
      if (lines[n.line].stops[index])
        steps.push({ next: { line: n.line, index }, via: { kind: "ride", line: n.line, from: n.index, to: index }, add: [0, 1] });
    }
    const j = junctionAt(n);
    if (j) steps.push({ next: j.to, via: { kind: j.kind, from: n, to: j.to }, add: [1, 0] });
    for (const { next, via, add } of steps) {
      const total: [number, number] = [c[0] + add[0], c[1] + add[1]];
      if (done.has(key(next)) || !better(total, cost.get(key(next)))) continue;
      cost.set(key(next), total);
      parent.set(key(next), { node: n, via });
      open.push(next);
    }
  }
  if (!found) return null;
  const edges: Leg[] = [];
  for (let n = found; !same(n, from); ) {
    const p = parent.get(key(n))!;
    edges.unshift(p.via);
    n = p.node;
  }
  // Consecutive hops on one service are a single ride.
  const legs: Leg[] = [];
  for (const e of edges) {
    const last = legs.at(-1);
    if (e.kind === "ride" && last?.kind === "ride" && last.line === e.line) last.to = e.to;
    else legs.push({ ...e });
  }
  return legs;
}

/** Changes on foot in a plan. */
export const changes = (legs: readonly Leg[]) => legs.filter((l) => l.kind !== "ride").length;
/** Stops ridden in a plan. */
export const stopsIn = (legs: readonly Leg[]) => legs.reduce((n, l) => n + legStops(l), 0);

// The hubs reachable from here, nearest first (fewest changes, then stops).
export function nearestHub(from: Node): { code: string; legs: Leg[] } | null {
  let best: { code: string; legs: Leg[] } | null = null;
  for (const code of Object.keys(hubs)) {
    const legs = plan(from, code);
    if (!legs) continue;
    if (
      !best ||
      changes(legs) < changes(best.legs) ||
      (changes(legs) === changes(best.legs) && stopsIn(legs) < stopsIn(best.legs))
    )
      best = { code, legs };
  }
  return best;
}

// The order the line map lists the network from a game's hub: its own line
// first, then onward across each junction. A junction platform already
// listed shows as a marker, not a second button.
export type Section = { line: LineId; stops: { code: string; index: number; button: boolean }[]; via?: Junction["kind"] };
export function sections(home: LineId): Section[] {
  const out: Section[] = [];
  const listed = new Set<string>();
  const add = (line: LineId, order: number[], via?: Junction["kind"]) => {
    out.push({
      line,
      via,
      stops: order.map((index) => {
        const code = lines[line].stops[index]!.code;
        const button = !listed.has(code);
        listed.add(code);
        return { code, index, button };
      }),
    });
  };
  const range = (line: LineId, reverse: boolean) => {
    const r = lines[line].stops.map((_, i) => i);
    return reverse ? r.reverse() : r;
  };
  if (home === "Y") {
    add("Y", range("Y", false));
    add("N", range("N", true), "walk");
    add("E", range("E", false), "platform");
  } else {
    add("E", range("E", false));
    add("N", range("N", false), "platform");
    add("Y", range("Y", true), "walk");
  }
  return out;
}
