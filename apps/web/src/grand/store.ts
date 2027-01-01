// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Department-store floors, generated from the public floor guides (depato-floors.json) inside each building's
 * mapped outline. Which tenant is on which floor is data; where it stands on the floor and how it looks is not.
 */
import * as THREE from "three";
import floorsFile from "../../../../stations/shinjuku/data/depato-floors.json";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import { modeledStores } from "./frontages.ts";
import { type City, figure } from "./city.ts";
import { flat, outward } from "./street.ts";
import { Kit, glass, hash, lamp, material, seeded, text, type Draw } from "./kit.ts";
import { Frame, Nav, inside, type P2, type Spot } from "./nav.ts";
import { POSE, People, route, type Person } from "./people.ts";
import { bench, flight, hang, movingSteps, poster, vending } from "./station.ts";
import { THEMES } from "./themes.ts";

interface Tenant { ja: string; en?: string; category?: string; zone_text?: string }
export interface FloorRow { level: string; order: number; category: string; label: { ja: string; en: string }; tenants: Tenant[] }
const RAW = floorsFile.stores as unknown as { id: string; floors: FloorRow[] }[];
const sites = [...rollout.stores, ...modeledStores];
const directory = new Map(RAW.map(({ id, floors }) => {
  const rows = [...floors];
  // The guide lists a single tenant for the full span of 1F–5F.
  // https://www.takashimaya.co.jp/shinjuku/timessquare/
  if (id === "takashimaya-shinjuku-south") {
    for (let order = 2; order <= 5; order++) {
      const level = `${order}F`;
      rows.push({ ...floors[0]!, order, level, label: { ja: `南館 ${level}`, en: `South Building ${level}` } });
    }
  }
  return [id, rows.sort((a, b) => a.order - b.order)] as const;
}));
export const floorsOf = (id: string): FloorRow[] => directory.get(id)!;
export const storeIds = [...directory.keys()];

export function matchesTenant(t: Tenant, s: string) {
  if (`${t.ja} ${t.en ?? ""}`.toLowerCase().includes(s)) return true;
  if (t.ja === "Books Kinokuniya Tokyo") {
    return s === "紀伊國屋" || s === "紀伊国屋" || s === "紀伊國屋書店" || s === "紀伊国屋書店";
  }
  if (t.ja === "紀伊國屋サザンシアターTAKASHIMAYA") return s === "紀伊国屋";
  return t.ja === "紀ノ国屋" && s === "紀ノ國屋";
}

type ShopHit = { id: string; index: number; tenant: Tenant; detail?: { text: string; action: string } };

type BuildingHit = { id: string };

const indexedBuildings = storeIds.map(id => ({
  id,
  name: THEMES[id]!.ja.toLowerCase().replaceAll("髙", "高"),
}));

const indexedTenants = storeIds.flatMap(id => floorsOf(id).flatMap((floor, index) => floor.tenants.map(tenant => ({
  id,
  index,
  tenant,
  ja: tenant.ja.toLowerCase(),
  en: tenant.en?.toLowerCase(),
  haystack: `${tenant.ja} ${tenant.en ?? ""}`.toLowerCase(),
}))));

export function searchStores(s: string): (ShopHit | BuildingHit)[] {
  const buildingQuery = s.replaceAll("髙", "高");
  const buildings: BuildingHit[] = [], containing: BuildingHit[] = [];
  for (const b of indexedBuildings) {
    if (b.name === buildingQuery) buildings.push({ id: b.id });
    else if (b.name.includes(buildingQuery)) containing.push({ id: b.id });
  }
  const exact: ShopHit[] = [], english: ShopHit[] = [], partial: ShopHit[] = [];
  for (const row of indexedTenants) {
    const { id, index, tenant } = row;
    let matched = row.haystack.includes(s);
    if (!matched) {
      if (tenant.ja === "Books Kinokuniya Tokyo") {
        matched = s === "紀伊國屋" || s === "紀伊国屋" || s === "紀伊國屋書店" || s === "紀伊国屋書店";
      } else if (tenant.ja === "紀伊國屋サザンシアターTAKASHIMAYA") {
        matched = s === "紀伊国屋";
      } else if (tenant.ja === "紀ノ国屋") {
        matched = s === "紀ノ國屋";
      }
    }
    if (!matched) continue;
    const tier = row.ja === s ? exact : row.en === s ? english : partial;
    tier.push({ id, index, tenant });
  }
  const hits: (ShopHit | BuildingHit)[] = [...buildings, ...exact, ...english, ...containing, ...partial].slice(0, 40);
  for (const hit of hits) {
    if (!("tenant" in hit)) continue;
    const { id, index, tenant } = hit;
    const floor = floorsOf(id)[index]!;
    const peers = floor.tenants.filter(t => t !== tenant && t.ja === tenant.ja);
    if (!peers.length) continue;
    const text = peers.some(t => t.category === tenant.category)
      ? `${tenant.category}・${tenant.zone_text}` : tenant.category!;
    hit.detail = { text, action: `前往 ${tenant.ja} ${THEMES[id]!.ja} ${floor.level} · ${text}` };
  }
  return hits;
}

/** The guide's label, kept short; a generic label falls back to the floor's leading trade. */
const TRADE: Record<string, string> = { cosmetics: "化粧品・雑貨", "food-hall": "食品", womens: "婦人服", mens: "紳士服", living: "リビング", kids: "ベビー・こども", restaurants: "レストラン", accessories: "服飾雑貨", sweets: "菓子", rooftop: "屋上", other: "ファッション・雑貨" };
export const label = (f: FloorRow) => { const s = f.label.ja.split(" / ")[0]!; return /^(キッズ|ショップ・サービス|\d+F)$/.test(s) || s.length > 26 ? (s.length > 26 ? s.slice(0, 25) + "…" : TRADE[f.category] ?? "ショップ") : s; };

const H = 4.6, C = 3.4, RUN = 4.2;
export type Kind = "cosmetics" | "food" | "sweets" | "grocery" | "womens" | "mens" | "shoes" | "jewelry" | "living" | "kids" | "dining" | "cafe" | "books" | "gadget" | "character" | "service" | "salon" | "kimono" | "sports" | "flowers" | "theatre";
const RULES: [RegExp, Kind][] = [
  [/サザンシアター/, "theatre"], [/ハーレーダビッドソン/, "mens"],
  [/ビックカメラ|ノジマ|家電|電話|スマホ|スマート|ガチャ|ゲーム/, "gadget"], [/書籍|書店|洋書|文具|ステーショナリー|紀伊國屋|ブック/, "books"], [/アニメ|キャラクター|ホビー|玩具|タイガース|鉄道|音楽|イラスト/, "character"],
  [/フラワー|園芸/, "flowers"], [/カフェ|喫茶|コーヒー|珈琲|ティー|茶(?!器)/, "cafe"], [/呉服|和装|きもの|袴/, "kimono"], [/ネイル|サロン|ヘアー|エステ|美容|リラク|整体|まつげ|アイブロウ|スパ/, "salon"],
  [/化粧品|コスメ|フレグランス|ビューティ|スキンケア|メイク|香水/, "cosmetics"], [/ベビー|こども|子供|キッズ|ランドセル/, "kids"], [/宝飾|時計|ジュエリー|メガネ|アイウェア|アクセサリー|喫煙具/, "jewelry"],
  [/ゴルフ|スポーツ|アウトドア|スイム|水着|ヨガ|キャンプ/, "sports"], [/靴(?!下)|シューズ|バッグ|かばん|革小物|財布|傘|帽子|スーツケース|トラベル/, "shoes"], [/紳士|メンズ|テーラー|シャツ|スーツ/, "mens"], [/菓子|スイーツ|スウィーツ|ケーキ|チョコ|アイス|ドーナツ|ベーカリー|パン/, "sweets"],
  [/レストラン|料理|寿司|すし|そば|うどん|ラーメン|焼|食堂|中華|イタリアン|とんかつ|天ぷら|うなぎ|洋食|和食|ダイナ|ダイニング|居酒屋|バー/, "dining"], [/食料品|グロサリー|スーパー|青果|精肉|鮮魚|酒/, "grocery"], [/食品|フード|惣菜|弁当|デリカ|漬|佃煮|イートイン/, "food"],
  [/クリニック|歯科|眼科|保険|サービス|カード|旅行|相談|リフォーム|買取|薬局|スクール|教室|劇場|外貨|免税/, "service"], [/リビング|インテリア|家庭|寝具|キッチン|食器|家具|生活雑貨|タオル|美術|ギフト/, "living"], [/婦人|レディス|ランジェリ|ファッション|肌着|フォーマル|ラグジュアリー/, "womens"],
];
const DEFAULT: Record<string, Kind> = { cosmetics: "cosmetics", "food-hall": "food", womens: "womens", mens: "mens", living: "living", kids: "kids", restaurants: "dining", accessories: "shoes", sweets: "sweets" };
export function kindOf(t: Tenant | undefined, f: FloorRow, seed = 0): Kind {
  for (const s of [t?.category, t?.ja]) if (s) for (const [re, k] of RULES) if (re.test(s)) return k;
  if (DEFAULT[f.category]) return DEFAULT[f.category]!;
  for (const [re, k] of RULES) if (re.test(f.label.ja)) return k;
  return (["womens", "shoes", "living", "jewelry"] as const)[seed % 4]!;
}
const DEPTH: Record<string, number> = { cosmetics: 5.2, "food-hall": 4.6, sweets: 4.6, restaurants: 7.4 }, WIDE: Record<string, [number, number]> = { cosmetics: [5, 8], "food-hall": [4.4, 7], sweets: [4.4, 7], restaurants: [7, 11] };

export interface Booth { names: Tenant[]; x: number; z: number; w: number; d: number; a: number; kind: Kind; wall?: boolean; stand: { x: number; z: number; face: number } }
export interface FloorPlan { id: string; index: number; row: FloorRow; ring: P2[]; core: P2; booths: Booth[]; nav: Nav; roof: boolean; exit: { x: number; z: number; face: number } | null; up: boolean; down: boolean; above?: number; below?: number; rows: number[]; box: [number, number, number, number] }

/** The store's outline on its own axes, centred, with +w toward the street door where there is one. */
export function outline(id: string): { ring: P2[]; to: (p: P2) => P2; angle: number } {
  const raw = sites.find(s => s.id === id)!.footprint as unknown as P2[];
  let best = 0, ang = 0;
  raw.forEach((p, i) => { const q = raw[(i + 1) % raw.length]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; ang = Math.atan2(q[1] - p[1], q[0] - p[0]); } });
  const c = Math.cos(-ang), s = Math.sin(-ang), spin = (p: P2): P2 => [p[0] * c - p[1] * s, p[0] * s + p[1] * c], r = raw.map(spin);
  const x0 = Math.min(...r.map(p => p[0])), x1 = Math.max(...r.map(p => p[0])), z0 = Math.min(...r.map(p => p[1])), z1 = Math.max(...r.map(p => p[1])), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  const to = (p: P2): P2 => { const q = spin(p); return [q[0] - mx, q[1] - mz]; };
  return { ring: outward(raw.map(to)), to, angle: ang };
}
const O = new Frame(0, 0, 0);
export function planFloor(id: string, index: number): FloorPlan {
  const all = floorsOf(id), row = all[index]!, { ring, to } = outline(id), nav = new Nav(), roof = row.category === "rooftop", rnd = seeded(hash(id) + index);
  const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]), box: [number, number, number, number] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const holds = (x0: number, x1: number, z0: number, z1: number, m: number) => { for (let i = 0; i <= 4; i++) for (const [x, z] of [[x0 - m + ((x1 - x0 + 2 * m) * i) / 4, z0 - m], [x0 - m + ((x1 - x0 + 2 * m) * i) / 4, z1 + m], [x0 - m, z0 - m + ((z1 - z0 + 2 * m) * i) / 4], [x1 + m, z0 - m + ((z1 - z0 + 2 * m) * i) / 4]] as const) if (!inside(ring, x, z)) return false; return true; };
  // The core sits as near the middle as the outline allows.
  let core: P2 = [0, 0], near = Infinity;
  for (let x = box[0]; x < box[1]; x++) for (let z = box[2]; z < box[3]; z++) { const d = x * x + z * z; if (d < near && holds(x - 5.4, x + 3, z - RUN, z + RUN, 3)) { near = d; core = [x, z]; } }
  // NEWoMan has four directory areas at 2F. All share the same adjacent
  // levels. The directory can still take a visitor to any area on that floor.
  const stops = all.map((_, i) => i).filter(i => all[i - 1]?.level !== all[i]!.level);
  const current = stops.findIndex(i => all[i]!.level === row.level);
  const above = stops[current + 1], below = stops[current - 1], up = above !== undefined, down = below !== undefined;
  const [cx, cz] = core, well = O.rect(cx + 0.7, cx + 2.3, cz - RUN, cz + RUN), rise = O.rect(cx - 2.4, cx - 0.6, cz - RUN, cz + RUN);
  // No floor under the rising belt: a walker keeps to the nearest surface and would never leave it.
  nav.floor({ id: "floor", zone: "floor", poly: ring, a: 0, b: 0, c: 0, holes: [...(down ? [well] : []), ...(up ? [rise] : [])] }); nav.ring(ring, 0, 3);
  // Escalators: up on the west side climbing toward +z, down on the east side falling toward -z.
  if (up) nav.ramp("up", "up", O, cx - 2.4, cx - 0.6, cz - RUN, cz + RUN, 0, H, false, 0.55);
  if (down) nav.ramp("down", "down", O, cx + 1, cx + 2, cz - RUN, cz + RUN, -H, 0, false, -0.55);
  nav.block(O, cx - 5.4, cx - 2.4, cz - RUN, cz + RUN, 0, 3); nav.line(O, cx - 0.6, cz - RUN, cx - 0.6, cz + RUN, -H, H); nav.line(O, cx + 0.7, cz - RUN, cx + 0.7, cz + RUN, -H, 1.1); nav.line(O, cx + 2.3, cz - RUN, cx + 2.3, cz + RUN, -H, 1.1); nav.line(O, cx - 2.4, cz + RUN, cx + 2.3, cz + RUN, 0, down ? 0 : 1.1); nav.line(O, cx - 2.4, cz + RUN, cx - 0.6, cz + RUN, 0, 1.6);
  if (!down) nav.block(O, cx + 0.7, cx + 2.3, cz - RUN, cz + RUN, 0, 1.1); else nav.line(O, cx + 0.7, cz - RUN, cx + 2.3, cz - RUN, 0, 1.1);
  if (!up) nav.line(O, cx - 2.4, cz - RUN, cx - 0.6, cz - RUN, 0, 1.6);
  const door = sites.find(s => s.id === id)!.entrance;
  let exit: FloorPlan["exit"] = null;
  if (row.level === door.level || (row.level === "B1" && /lumine-est|keio/.test(id))) { const p = to(door.point as unknown as P2), q = to([door.point[0]! + door.inward[0]!, door.point[1]! + door.inward[1]!]), n: P2 = [q[0] - p[0], q[1] - p[1]]; for (let d = 1.4; d < 9 && !exit; d += 0.4) { const x = p[0] + n[0] * d, z = p[1] + n[1] * d; if (inside(ring, x, z) && nav.clear(x, z, 0, 0.6)) exit = { x, z, face: Math.atan2(-n[0], -n[1]) }; } }
  let booths: Booth[] = [], rows: number[] = [];
  const lay = (D: number, m: number, A: number) => {
    booths = []; rows = []; const [w0, w1] = WIDE[row.category] ?? [6, 9.5], pitch = 2 * D + A, wMin = m < 2.7 ? Math.min(w0, 4.6) : w0, wMax = m < 2.7 ? Math.min(w1, 7) : w1;
    const area = (box[1] - box[0]) * (box[3] - box[2]), want = Math.max(1, row.tenants.length), w = Math.max(wMin, Math.min(wMax, (area * 0.62) / (want * D)));
    // Rows run along u, with the aisle through the core's landings so both ends of the escalators open onto one.
    const z0 = cz + RUN + 0.2;
    for (let k = -12; k <= 12; k++) for (const side of [1, -1]) {
      const spine = z0 + A + D + k * pitch, a = side > 0 ? 0 : Math.PI, zc = spine + side * D; // front line
      const lo = Math.min(spine, zc), hi = Math.max(spine, zc); if (hi < box[2] || lo > box[3]) continue;
      if (side > 0) rows.push(spine + D + A / 2);
      for (let x = cx - 0.2 - Math.ceil((cx - box[0]) / w) * w; x < box[1]; x += w) {
        const i = Math.round((x - cx) / w); const gap = i !== 0 && i % 5 === 0 ? 2.4 : 0; // cross aisles
        const x0 = x + gap, x1 = x + w - 0.06; if (x1 - x0 < 3.4 || !holds(x0, x1, lo, hi, m)) continue;
        if (x1 > cx - 5.4 - 2.6 && x0 < cx + 2.3 + 2.6 && hi > cz - RUN - 2.6 && lo < cz + RUN + 2.6) continue;
        if (exit && x1 > exit.x - 2.4 && x0 < exit.x + 2.4 && hi > exit.z - 2.4 && lo < exit.z + 2.4) continue;
        const mid = (x0 + x1) / 2; booths.push({ names: [], x: mid, z: zc, w: x1 - x0, d: D, a, kind: "womens", stand: { x: mid, z: zc + side * 1.3, face: side > 0 ? 0 : Math.PI } });
      }
    }
  };
  /** Shops against the outer wall, clear of the rows already laid and the aisle in front of them. */
  const along = (laid: readonly Booth[] = [], clearance = 0.05) => {
    const list: Booth[] = [], D = 3.9, cells: P2[][] = laid.map(b => { const s = Math.sin(b.a), c = Math.cos(b.a), at = (x: number, z: number): P2 => [b.x + x * c + z * s, b.z - x * s + z * c]; return [at(-b.w / 2 - 1.6, 2.6), at(b.w / 2 + 1.6, 2.6), at(b.w / 2 + 1.6, -b.d), at(-b.w / 2 - 1.6, -b.d)]; }), hits = (pts: P2[]) => pts.some(([x, z]) => !inside(ring, x, z) || (x > cx - 5.4 - 1.9 && x < cx + 2.3 + 1.9 && z > cz - RUN - 2.4 && z < cz + RUN + 2.4) || (exit && Math.hypot(x - exit.x, z - exit.z) < 3) || cells.some(c => inside(c, x, z)));
    // Reserve the counter's real width. A sample on the shared edge of two
    // full cells can flip sides with rounding and displace all later tenants.
    const inset = 0.04;
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]!, len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 4.4) return; const tx = (q[0] - p[0]) / len, tz = (q[1] - p[1]) / len, nx = tz, nz = -tx, a = Math.atan2(nx, nz);
      for (let s = 0.25; s + 4.2 <= len;) { let done = false; for (const [w, d] of [[6.4, D], [5.2, D], [4.2, D], [5.2, 2.9], [4.2, 2.9]] as const) { if (s + w > len) continue; const at = (u: number, v: number): P2 => [p[0] + tx * (s + u) + nx * v, p[1] + tz * (s + u) + nz * v], pts: P2[] = []; for (let u = 0; u <= 6; u++) for (let v = 0; v <= 6; v++) pts.push(at((w * u) / 6, 0.12 + ((d + 1.5) * v) / 6)); if (hits(pts)) continue; const f = at(w / 2, d + 0.08); list.push({ names: [], x: f[0], z: f[1], w: w - 2 * inset, d, a, kind: "womens", wall: true, stand: { x: f[0] + nx * 0.8, z: f[1] + nz * 0.8, face: a } }); cells.push([at(inset, 0), at(w - inset, 0), at(w - inset, d + clearance), at(inset, d + clearance)]); s += w; done = true; break; } if (!done) s += 0.5; } });
    return list;
  };
  if (roof) {
    // The roof directory also offers a walk to each named facility. Keep a clear
    // approach at the perimeter before laying out the planters and practice greens.
    const sites = along([], 2.4);
    booths = row.tenants.map((tenant, i) => ({
      ...sites[i]!, names: [tenant],
      kind: /ゴルフ/.test(row.label.ja) ? "sports" : /BBQ/.test(tenant.ja) ? "dining" : "flowers",
    }));
  } else {
    if (modeledStores.some(s => s.id === id)) {
      // On these narrow floors keep a continuous aisle around the core and
      // reserve each booth's approach before turning the next corner.
      booths = along([], 2.4);
    } else {
      // Small floors take shallower shops and a narrower walk along the wall.
      const D = DEPTH[row.category] ?? 6.2; let best: [Booth[], number[]] = [[], []];
      for (const [d, m, a] of [[D, 2.7, 3], [4.6, 2.2, 2.8], [3.8, 1.7, 2.6]] as const) { lay(Math.min(D, d), m, a); if (booths.length > best[0].length) best = [booths, rows]; if (booths.length >= 8) break; }
      [booths, rows] = best;
      // Too small for rows: line the walls instead, facing the escalators.
      if (booths.length < 8) { const edge = along(); if (edge.length > booths.length) { booths = edge; rows = []; } } else booths = [...booths, ...along(booths)];
    }
    // Ground each tenant: many share a booth when the guide lists more names than booths, big ones take several.
    booths.sort((p, q) => Math.round((p.z - q.z) / 2) || p.x - q.x);
    const n = row.tenants.length, b = booths.length;
    const sorted = [...row.tenants].map(t => ({ t, k: kindOf(t, row, hash(t.ja)) })).sort((p, q) => p.k.localeCompare(q.k));
    booths.forEach((s, i) => { const from = n >= b ? Math.floor((i * n) / b) : Math.floor((i * n) / Math.max(1, b)), to2 = n >= b ? Math.floor(((i + 1) * n) / b) : from + 1; const mine = sorted.slice(from, to2); s.names = mine.map(q => q.t); s.kind = mine[0]?.k ?? kindOf(undefined, row, Math.floor(rnd() * 4)); });
  }
  return { id, index, row, ring, core, booths, nav, roof, exit, up, down, above, below, rows, box };
}

const M = { steel: material("metal", { metal: 0.85, rough: 0.3 }), paint: material("plain", { rough: 0.45 }), rough: material("plain", { rough: 0.95 }), wood: material("wood", { rough: 0.45 }), marble: material("marble", { rough: 0.16 }), gloss: material("plain", { rough: 0.12 }), leaf: material("grass", { rough: 0.95 }), ceil: material("ceiling", { rough: 0.9 }), tile: material("tile", { rough: 0.25 }) };
const L = lamp(2.5), warm = lamp(1.9), soft = lamp(1.15);
const SEASON = [0x6d2f38, 0x2c3e55, 0xb99f78, 0x39503f, 0xe6dfd1, 0x24262b, 0x9b5a35, 0x7f8c97, 0xd9b9b5, 0x5a4a6b, 0xc7b06a, 0x8a8f86], MENS = [0x23272e, 0x39424e, 0x5c5247, 0x2b3a52, 0x8b8d8c, 0xe9e8e4, 0x4a3a30, 0x3d4a40], POP = [0xf26d6d, 0xf7c548, 0x5ec2c9, 0x7bb661, 0xf4a3c0, 0x6c8fe0, 0xffffff, 0xf08a3c], PACK = [0xc33b32, 0xe2b63f, 0x3e7a4b, 0xefe6d0, 0x2d5c8a, 0x7b3f6b, 0xd98a4a, 0x7d4a2a];

const board = (names: Tenant[], fallback: string, bg: string, ink: string, sub: string): Draw => (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h); const t = names[0], main = t?.ja ?? fallback, en = t?.en && t.en !== main ? t.en : sub;
  text(g, main, w / 2, h * (en ? 0.42 : 0.5), Math.min(h * 0.5, 1100 / Math.max(4, main.length)), ink, { align: "center", weight: 700, max: w * 0.9 }); if (en) text(g, en, w / 2, h * 0.8, h * 0.19, ink, { align: "center", max: w * 0.8 });
};
const listing = (names: Tenant[], head: string, bg: string, ink: string): Draw => (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h); text(g, head, 60, 80, 60, ink, { weight: 700, max: w - 120 }); g.fillStyle = ink; g.fillRect(60, 130, w - 120, 5);
  const n = names.length, cols = n > 14 ? 2 : 1, per = Math.ceil(n / cols), step = Math.min(92, (h - 190) / per); names.forEach((t, i) => text(g, t.ja, 60 + Math.floor(i / per) * (w / 2), 190 + (i % per) * step, step * 0.6, ink, { max: w / cols - 90 }));
};

/** Which of twelve posters hangs here, so neighbours rarely match. */
const art = (x: number, z: number) => hash(`${Math.round(x * 2)}/${Math.round(z)}`) % 12;

// Keio's guide names B1 食品街 (https://www.keionet.com/info/shinjuku/floor/).
// The marker and the produce are original scenery, independent of any shop's branding.
function foodHallEnd(k: Kit, d: number) {
  const brass = 0xb49a6b;
  k.box(M.wood, 0x84634b, d / 2, 0.43, 0.006, d, 0.86, 0.018);
  k.box(M.steel, 0x5a5147, d / 2, 0.05, 0.017, d, 0.1, 0.012);
  k.box(M.steel, brass, d / 2, 0.865, 0.016, d, 0.012, 0.014);
  // The narrow end by the door is all a visitor holding a phone can see.
  k.box(M.steel, brass, 0.32, 2, 0.013, 0.56, 0.8, 0.035);
  k.sign(0.32, 2, 0.032, 0.542, 0.782, 0, "keio-food-hall", (g, w, h) => {
    g.fillStyle = "#183c37"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#c2a572"; g.fillRect(86, h * 0.46, w - 172, 10);
    const centered = { align: "center", weight: 700, max: w - 138 } as const;
    text(g, "B1", w / 2, h * 0.245, 462, "#f3dbab", centered);
    text(g, "食品街", w / 2, h * 0.642, 275, "#fff8e9", centered);
    text(g, "FOOD HALL", w / 2, h * 0.862, 152, "#fff8e9", centered);
  }, { density: 420 });
  k.box(M.steel, brass, 1.29, 2, 0.013, 1.33, 0.8, 0.035);
  k.sign(1.29, 2, 0.032, 1.31, 0.78, 0, "keio-market", (g, w, h) => {
    const oval = (x: number, y: number, a: number, b: number, angle: number, fill: string) => {
      g.beginPath(); g.ellipse(x, y, a, b, angle, 0, Math.PI * 2); g.fillStyle = fill; g.fill();
    };
    g.fillStyle = "#ebdfc1"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#aab8a2"; g.fillRect(0, 390, w, h - 390);
    oval(501, 451, 408, 54, 0, "#728774");
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      oval(510 + s * (143 + 44 * i), 159 + i * i * 15, 127, 37, s * (-1.12 + i * 0.36), i % 2 ? "#45654d" : "#71905e");
    }
    for (const [x, y, radius] of [[341, 294, 111], [535, 232, 115], [705, 306, 106], [477, 381, 126]] as const) {
      oval(x, y, radius, radius * 0.88, 0, "#b85632");
      oval(x - 12, y - 13, radius * 0.86, radius * 0.75, 0, "#db803e");
      oval(x - 55, y - 42, 21, 10, -0.78, "#edbb71");
      oval(x + 11, y - radius * 0.75, 23, 9, 0.14, "#4c6846");
      oval(x + 44, y - radius * 0.94, 48, 16, -0.47, "#315a47");
    }
    g.fillStyle = "#784b35"; g.beginPath(); g.moveTo(185, 364); g.lineTo(815, 364);
    g.quadraticCurveTo(745, 539, 500, 536); g.quadraticCurveTo(255, 539, 185, 364); g.fill();
    g.fillStyle = "#d1a668"; g.fillRect(177, 362, 646, 17);
    for (let r = 0; r < 5; r++) for (let x = 234 + r * 27; x < 752 - r * 27; x += 42)
      g.fillRect(x + r % 2 * 9, 392 + r * 22, 35, 12);
  }, { density: 224, lit: 0.72 });
}

/** How far a shop's side walls come forward from its back. */
const finOf = (b: Booth) => b.kind === "dining" || b.kind === "salon" || b.kind === "service" ? b.d : b.kind === "cosmetics" || b.kind === "food" || b.kind === "sweets" ? 0 : b.d * 0.62;
/** One tenant's space; the origin is the middle of its front line, the shop runs toward -z. */
function fit(k: Kit, nav: Nav, b: Booth, i: number, theme: (typeof THEMES)[string], people: Person[], fallback: string) {
  const f = new Frame(b.x, b.z, b.a), r = seeded(i * 977 + hash(b.names[0]?.ja ?? "x")), { w, d, kind } = b, pick = (a: readonly number[]) => a[Math.floor(r() * a.length)]!;
  const hit = (x0: number, x1: number, z0: number, z1: number, h = 1.2) => nav.block(f, x0, x1, z0, z1, 0, h);
  const staff = (x: number, z: number, pose: number, face = 0) => { const [wx, wz] = f.to(x, z); people.push({ x: wx, y: 0, z: wz, ry: b.a + face + Math.PI, pose, speed: 1 }); };
  const tone = theme.wall, name = b.names[0]?.ja ?? fallback, key = `${name}-${kind}`;
  const shelf = (x: number, z: number, len: number, h: number, ry: number, colors: readonly number[], size = 0.2, levels = 4, wood = theme.wood) => k.in(x, 0, z, ry, () => {
    k.box(M.wood, wood, 0, h / 2, -0.17, len, h, 0.03); for (const s of [-1, 1]) k.box(M.wood, wood, s * len / 2, h / 2, 0, 0.04, h, 0.36);
    for (let q = 0; q < levels; q++) { const y = 0.14 + (q * (h - 0.2)) / levels; k.box(M.wood, wood, 0, y, 0, len, 0.035, 0.36); const n = Math.floor((len - 0.1) / (size * 1.25)); for (let c = 0; c < n; c++) { const hh = size * (0.7 + r() * 0.7); if (r() > 0.08) k.box(M.paint, pick(colors), -len / 2 + 0.08 + size * 0.6 + c * size * 1.25, y + 0.02 + hh / 2, 0.02, size, hh, 0.2); } }
    k.box(warm, 0xffe9c6, 0, h - 0.05, 0.13, len - 0.1, 0.02, 0.03);
  });
  const rack = (x: number, z: number, len: number, ry: number, colors: readonly number[], y = 1.42, small = 1) => { k.in(x, 0, z, ry, () => {
    for (const s of [-1, 1]) { k.rod(M.steel, theme.metal, s * len / 2, y / 2, 0, 0.018, y); k.box(M.steel, theme.metal, s * len / 2, 0.015, 0, 0.05, 0.03, 0.5); } k.rod(M.steel, theme.metal, 0, y, 0, 0.016, len, 0, Math.PI / 2);
    let c = pick(colors); for (let q = 0; q < (len - 0.15) / 0.115; q++) { if (r() < 0.22) c = pick(colors); if (r() > 0.05) k.put("garment", M.rough, c, -len / 2 + 0.12 + q * 0.115, y - 0.5 * small, 0, 0.05, (0.8 + r() * 0.22) * small, 0.46 * small, (r() - 0.5) * 0.16); }
  }); const c = Math.abs(Math.cos(ry)) > 0.5; hit(x - (c ? len / 2 : 0.25), x + (c ? len / 2 : 0.25), z - (c ? 0.25 : len / 2), z + (c ? 0.25 : len / 2)); };
  const table = (x: number, z: number, tw: number, td: number, h: number, colors: readonly number[], what: "fold" | "ware" | "box" | "ball") => { k.box(M.wood, theme.wood, x, h - 0.025, z, tw, 0.05, td); for (const a of [-1, 1]) for (const c of [-1, 1]) k.box(M.steel, theme.metal, x + a * (tw / 2 - 0.05), h / 2, z + c * (td / 2 - 0.05), 0.04, h, 0.04); hit(x - tw / 2, x + tw / 2, z - td / 2, z + td / 2);
    const s = what === "fold" ? 0.34 : 0.22; for (let a = 0; a < Math.floor(tw / s); a++) for (let c = 0; c < Math.floor(td / s); c++) { const px = x - tw / 2 + s * (a + 0.55), pz = z - td / 2 + s * (c + 0.55), n = what === "fold" ? 1 + Math.floor(r() * 4) : 1; for (let q = 0; q < n; q++) if (what === "fold") k.box(M.rough, pick(colors), px, h + 0.022 + q * 0.04, pz, 0.27, 0.036, 0.28); else if (what === "ware") k.put(r() > 0.5 ? "cone" : "cyl", M.gloss, pick(colors), px, h + 0.06, pz, 0.14, 0.05 + r() * 0.13, 0.14, 0, Math.PI); else k.put(what, M.paint, pick(colors), px, h + 0.06, pz, 0.15, 0.12, 0.15); } };
  /** Glass showcase with a lit deck. */
  const showcase = (x: number, z: number, len: number, ry: number, base: number, colors: readonly number[], h = 1.02, food = false) => { k.in(x, 0, z, ry, () => {
    k.box(M.marble, base, 0, (h - 0.4) / 2, 0, len, h - 0.4, 0.62); k.box(M.gloss, 0xf6f3ea, 0, h - 0.38, 0, len - 0.04, 0.03, 0.58); k.box(glass(), 0xdcebec, 0, h - 0.18, 0, len, 0.36, 0.62); k.box(M.steel, theme.metal, 0, h + 0.01, 0, len + 0.02, 0.025, 0.66); k.box(warm, 0xfff0d0, 0, h - 0.02, 0.27, len - 0.08, 0.02, 0.03); k.box(M.steel, theme.metal, 0, 0.05, 0.02, len + 0.01, 0.1, 0.64);
    const s = food ? 0.24 : 0.17; for (let a = 0; a < Math.floor((len - 0.1) / s); a++) for (let c = 0; c < 2; c++) if (r() > 0.08) { const px = -len / 2 + 0.12 + a * s, pz = -0.14 + c * 0.26; if (food) { k.box(M.gloss, 0x2a2523, px, h - 0.345, pz, 0.21, 0.02, 0.22); k.put(r() > 0.5 ? "ball" : "box", M.paint, pick(colors), px, h - 0.29, pz, 0.16, 0.09, 0.16); } else k.put(r() > 0.6 ? "box" : "cyl", M.gloss, pick(colors), px, h - 0.32, pz, 0.06, 0.08 + r() * 0.08, 0.06); }
  }); const c = Math.abs(Math.cos(ry)) > 0.5; hit(x - (c ? len / 2 : 0.33), x + (c ? len / 2 : 0.33), z - (c ? 0.33 : len / 2), z + (c ? 0.33 : len / 2)); };
  const till = (x: number, z: number) => { k.box(M.marble, theme.stone, x, 0.5, z, 1.5, 1, 0.6); k.box(M.wood, theme.wood, x, 1.02, z, 1.6, 0.04, 0.68); k.box(M.gloss, 0x1a1d20, x + 0.3, 1.24, z, 0.36, 0.26, 0.03, 0, -0.2); k.box(M.paint, 0xf3efe6, x - 0.4, 1.12, z, 0.24, 0.18, 0.16); hit(x - 0.8, x + 0.8, z - 0.34, z + 0.34); staff(x, z - 0.75, POSE.serve); };
  const chairs = (x: number, z: number, seat: number) => { k.put("cyl", M.wood, theme.wood, x, 0.72, z, 0.86, 0.04, 0.86); k.rod(M.steel, theme.metal, x, 0.36, z, 0.03, 0.72); k.put("cyl", M.steel, theme.metal, x, 0.015, z, 0.46, 0.03, 0.46); k.put("cyl", M.gloss, 0xf4f1ea, x - 0.12, 0.76, z + 0.1, 0.16, 0.04, 0.16); k.put("cone", M.gloss, 0xf4f1ea, x + 0.16, 0.79, z - 0.08, 0.09, 0.09, 0.09, 0, Math.PI); hit(x - 0.42, x + 0.42, z - 0.42, z + 0.42);
    for (const s of [-1, 1]) { const cz = z + s * 0.72; k.box(M.rough, seat, x, 0.45, cz, 0.42, 0.06, 0.42); k.box(M.wood, theme.wood, x, 0.74, cz + s * 0.19, 0.42, 0.42, 0.035); for (const a of [-0.17, 0.17]) for (const c of [-0.17, 0.17]) k.box(M.wood, theme.wood, x + a, 0.22, cz + c, 0.035, 0.44, 0.035); if (r() < 0.62) staff(x, cz + s * 0.02, POSE.sit, s > 0 ? Math.PI : 0); } };

  // Shell: floor, back wall, fins, soffit and fascia.
  const enclosed = kind === "dining" || kind === "salon" || kind === "service", counter = kind === "food" || kind === "sweets", open = kind === "cosmetics" || counter;
  const floorOf = kind === "theatre" ? material("carpet", { rough: 0.98 }) : kind === "dining" || kind === "cafe" || kind === "books" || kind === "living" ? material("wood", { rough: 0.45 }) : kind === "kids" || kind === "service" || (i % 3 === 0 && !open) ? material("carpet", { rough: 0.98 }) : open ? null : i % 3 === 1 ? material("wood", { rough: 0.4 }) : material("tile", { rough: 0.24 });
  if (floorOf) k.box(floorOf, floorOf === material("carpet", { rough: 0.98 }) ? (kind === "kids" ? 0x9cc3b4 : theme.carpet) : floorOf === material("tile", { rough: 0.24 }) ? 0xd9d3c8 : theme.wood, 0, 0.006, -d / 2, w - 0.1, 0.012, d);
  const paint = kind === "kids" ? pick([0xf6e2b8, 0xcfe6e4, 0xf3d3d3]) : kind === "mens" ? new THREE.Color(theme.wall).multiplyScalar(0.55).getHex() : kind === "gadget" ? 0xe9edf0 : i % 4 === 2 ? theme.wood : tone, wallMat = i % 4 === 2 && kind !== "kids" ? M.wood : M.paint;
  k.box(wallMat, paint, 0, C / 2, -d + 0.07, w, C, 0.12); hit(-w / 2, w / 2, -d, -d + 0.14, 3);
  const fin = finOf(b);
  if (fin) for (const s of [-1, 1]) { k.box(wallMat, paint, s * (w / 2 - 0.05), C / 2, -d + fin / 2, 0.1, C, fin); hit(s > 0 ? w / 2 - 0.1 : -w / 2, s > 0 ? w / 2 : -w / 2 + 0.1, -d, -d + fin, 3); }
  const dark = i % 3 === 0, bg = dark ? theme.brand === "#ffffff" ? "#24262a" : theme.brand : theme.paper, ink = dark ? (theme.brand === "#ffffff" ? "#fff" : theme.paper) : theme.brand === theme.paper || (theme.brand === "#ffffff" && bg === "#ffffff") ? "#222" : theme.brand, sw = Math.min(w - 0.8, 4.6), dw = kind === "kids" ? 0.62 : 0.56;
  if (!counter) { k.box(M.paint, dark ? theme.ink : 0xfbf8f1, 0, 3.02, -0.06, w - 0.02, 0.76, 0.16); k.sign(0, 3.03, 0.026, sw, dw, 0, `${key}-${dark}`, board(b.names, fallback, bg, ink, ""), { density: 190, lit: 1.1 }); k.box(warm, 0xffe9c4, 0, 2.62, -0.1, w - 0.3, 0.025, 0.05); }
  for (let q = 0; q < Math.floor(w / 1.7); q++) for (const z of open ? [-d * 0.5] : [-d * 0.28, -d * 0.72]) { const x = -w / 2 + (w * (q + 0.5)) / Math.floor(w / 1.7); k.put("cyl", warm, 0xfff1da, x, C - 0.02, z, 0.16, 0.03, 0.16); k.put("cyl", M.steel, 0x2a2c2e, x, C - 0.01, z, 0.22, 0.03, 0.22); }
  if (b.names.length > 1 && !counter) k.sign(-w / 2 + 0.95, 1.75, -d + 0.14, 1.1, 1.3, 0, `${key}-list`, listing(b.names, "取扱ブランド", theme.paper, "#23262a"), { density: 320, lit: 0.95 });
  const back = -d + 0.36, picture = () => k.sign(0.3, 1.86, -d + 0.14, Math.min(2.2, w * 0.35), 1.15, 0, `mood-${kind}-${i % 6}`, poster(i + kind.length), { density: 150, lit: 1.05 });

  switch (kind) {
    case "cosmetics": {
      const col = [0xe8c5bd, 0xc9364a, 0x9c2a44, 0xf2dfc9, 0xd9a441, 0xe9e4e0, 0x7a4a63, 0x2a2a2e];
      picture(); for (const s of [-1, 1]) shelf(s * (w / 2 - 0.9), back, 1.5, 2.2, 0, col, 0.09, 6, 0xf4efe6);
      const l = Math.min(w - 2.4, 3.8); showcase(0, -0.75, l, 0, i % 2 ? theme.stone : 0xf3eee6, col); showcase(0, -2.7, l * 0.8, 0, i % 2 ? theme.stone : 0xf3eee6, col);
      for (const s of [-1, 1]) { const x = s * l * 0.3; k.rod(M.steel, theme.metal, x, 1.14, -0.75, 0.012, 0.24); k.put("cyl", M.gloss, 0xcfe0e6, x, 1.38, -0.75, 0.3, 0.02, 0.3, 0, Math.PI / 2); k.put("cyl", M.steel, theme.metal, x, 1.38, -0.757, 0.33, 0.02, 0.33, 0, Math.PI / 2); k.rod(M.steel, theme.metal, x, 0.3, 0.05, 0.02, 0.6); k.put("cyl", M.rough, theme.accent, x, 0.62, 0.05, 0.36, 0.07, 0.36); }
      staff(-l * 0.22, -1.6, POSE.serve); if (r() > 0.4) staff(l * 0.25, -1.65, POSE.stand); break;
    }
    case "food": case "sweets": case "grocery": {
      if (kind === "grocery") { for (let x = -w / 2 + 1.1; x < w / 2 - 0.8; x += 2) { shelf(x, -d * 0.55 + 0.2, d * 0.62, 1.7, Math.PI / 2, PACK, 0.17, 5, 0xe9e7e0); shelf(x - 0.36, -d * 0.55 + 0.2, d * 0.62, 1.7, -Math.PI / 2, PACK, 0.17, 5, 0xe9e7e0); hit(x - 0.56, x + 0.2, -d * 0.86 + 0.2, -d * 0.24 + 0.2, 1.7); } shelf(0, back, w - 1, 2.1, 0, PACK, 0.2, 5, 0xe9e7e0); break; }
      const col = kind === "sweets" ? [0xf3e0c0, 0x8a4a2a, 0xe7a7ae, 0xd9b56a, 0x5d8a4b, 0xc7473a, 0xfaf4e8, 0x4a2a20] : [0xc4793a, 0x9c3b22, 0xe0c069, 0x5b8a43, 0xf0ead8, 0x6b3d22, 0xe07b54, 0x2f2a26];
      k.box(M.wood, dark ? theme.ink : theme.wood, 0, 2.76, -0.3, w - 0.1, 0.74, 0.34); k.sign(0, 2.76, -0.122, Math.min(w - 0.5, 4.8), 0.6, 0, `${key}-food`, board(b.names, fallback, dark ? "#2b2320" : "#f7efdd", dark ? "#f5dfae" : "#5a2a1c", ""), { density: 200, lit: 1.15 }); k.box(warm, 0xffe0ae, 0, 2.36, -0.3, w - 0.3, 0.03, 0.2);
      for (const s of [-1, 1]) k.box(M.wood, dark ? theme.ink : theme.wood, s * (w / 2 - 0.1), 1.2, -0.3, 0.14, 2.4, 0.3);
      showcase(0, -0.42, w - 0.5, 0, i % 3 ? theme.stone : 0x3b2f2a, col, 1.25, true); shelf(0, back, w - 0.8, 2.1, 0, kind === "sweets" ? PACK : [...PACK, 0xefe6d0], 0.22, 4); k.box(M.steel, 0xc3c8ca, 0, 0.45, -d * 0.55, w * 0.6, 0.9, 0.7); hit(-w * 0.3, w * 0.3, -d * 0.55 - 0.35, -d * 0.55 + 0.35);
      for (let q = 0; q < Math.max(1, Math.floor(w / 2.6)); q++) { const x = -w / 2 + 0.8 + q * 2.2; k.box(M.paint, pick(PACK), x, 1.34, -0.42, 0.3, 0.14, 0.24); k.sign(x + 0.6, 1.42, -0.2, 0.34, 0.24, 0, `card-${q % 4}`, (g, W, h) => { g.fillStyle = "#fffdf6"; g.fillRect(0, 0, W, h); text(g, ["本日のおすすめ", "季節限定", "ご試食できます", "人気No.1"][q % 4]!, W / 2, h / 2, 118, "#b3262b", { align: "center", weight: 700, max: 900 }); }, { lit: 0.9 }); }
      staff(-w * 0.2, -1.15, POSE.serve); if (w > 4.6) staff(w * 0.24, -1.2, POSE.serve);
      if (kind === "food" && i % 4 === 0) { for (let q = 0; q < 4; q++) k.put("cone", soft, 0xffb45c, -w / 2 + 0.9 + q * 0.7, 2.1, -0.35, 0.22, 0.22, 0.22); } break;
    }
    case "womens": case "mens": case "sports": case "kids": {
      const col = kind === "mens" ? MENS : kind === "womens" ? SEASON : POP, s = kind === "kids" ? 0.62 : 1, y = kind === "kids" ? 0.95 : 1.42;
      rack(-w / 2 + 0.55, -d * 0.62, d * 0.55, Math.PI / 2, col, y, s); rack(w / 2 - 0.55, -d * 0.62, d * 0.55, Math.PI / 2, col, y, s); k.in(0, 0, back + 0.05, 0, () => { }); shelf(-w * 0.22, back, w * 0.34, 2.2, 0, col, 0.26, 5); picture();
      table(0, -1.5, Math.min(1.8, w * 0.28), 0.95, kind === "kids" ? 0.55 : 0.78, col, "fold"); if (w > 6.4) rack(w * 0.24, -d * 0.5, 1.5, 0, col, y, s);
      for (const e of [-1, 1]) { const x = e * (w / 2 - 0.75); k.box(M.marble, theme.stone, x, 0.07, -0.6, 1.05, 0.14, 0.8); if (kind === "kids") { k.put("ball", M.rough, pick(POP), x, 0.5, -0.6, 0.55, 0.6, 0.45); k.put("ball", M.rough, pick(POP), x, 0.95, -0.6, 0.42, 0.4, 0.38); for (const a of [-1, 1]) k.put("ball", M.rough, 0x8a6246, x + a * 0.15, 1.13, -0.6, 0.13, 0.15, 0.09); } else figure(k, x, 0.14, -0.6, pick(col), e * -0.35); hit(x - 0.5, x + 0.5, -1, -0.2); }
      till(w * 0.27, -d + 1.5);
      if (kind === "sports") for (let q = 0; q < 5; q++) k.rod(M.steel, 0xc9ced1, w * 0.02 + q * 0.09, 1.2, back + 0.12, 0.012, 1.1, 0.12); break;
    }
    case "shoes": {
      const col = [0x2a211d, 0x6b3f28, 0xa3713f, 0xc9b79a, 0x7a2a30, 0x25364a, 0xe8e2d6]; shelf(-w * 0.24, back, w * 0.46, 2.3, 0, col, 0.26, 6); shelf(w * 0.27, back, w * 0.36, 2.3, 0, col, 0.3, 5);
      for (const e of [-1, 1]) { const x = e * w * 0.26; k.box(M.marble, theme.stone, x, 0.35, -1.4, 1.3, 0.7, 0.8); hit(x - 0.65, x + 0.65, -1.8, -1); for (let q = 0; q < 4; q++) { const bx = x - 0.45 + q * 0.3, c = pick(col); k.box(M.paint, c, bx, 0.83, -1.4, 0.24, 0.2, 0.13); k.put("cyl", M.steel, c, bx, 0.96, -1.4, 0.16, 0.015, 0.16, 0, Math.PI / 2); } k.box(warm, 0xffedcb, x, 0.705, -1.4, 1.34, 0.012, 0.84); }
      k.box(M.rough, theme.accent, 0, 0.24, -d * 0.55, 1.6, 0.44, 0.6); hit(-0.8, 0.8, -d * 0.55 - 0.3, -d * 0.55 + 0.3); till(w * 0.27, -d + 1.4); break;
    }
    case "jewelry": {
      const col = [0xe9d9a0, 0xf6f6f4, 0xbfd6e6, 0xd8a7a0, 0xc7cdd0]; const l = Math.min(w - 1.8, 5); showcase(0, -0.7, l, 0, theme.ink, col); showcase(-l / 2 - 0.35, -2, 1.9, Math.PI / 2, theme.ink, col); showcase(l / 2 + 0.35, -2, 1.9, -Math.PI / 2, theme.ink, col);
      picture(); for (const e of [-1, 1]) shelf(e * w * 0.33, back, w * 0.26, 2.1, 0, col, 0.1, 6, theme.wood); staff(-0.6, -1.5, POSE.serve); staff(1, -1.6, POSE.stand); break;
    }
    case "living": case "flowers": {
      const col = kind === "flowers" ? [0xd9455f, 0xf2c14e, 0xf6f1ea, 0xa15bb0, 0xe8833a] : [0xf2efe8, 0x2f4f6b, 0x8b6b4a, 0x4a6b5a, 0xc46a4a, 0xd9c6a5];
      if (kind === "living" && i % 4 === 0) { for (const e of [-1, 1]) { const x = e * w * 0.24; k.box(M.wood, theme.wood, x, 0.2, -d * 0.52, 1.6, 0.4, 2.1); k.box(M.rough, 0xf3efe7, x, 0.5, -d * 0.52, 1.55, 0.24, 2.05); k.box(M.rough, pick(col), x, 0.64, -d * 0.45, 1.6, 0.07, 1.35); for (const a of [-0.4, 0.4]) k.box(M.rough, 0xffffff, x + a, 0.7, -d * 0.52 - 0.8, 0.6, 0.16, 0.38, 0, 0.2); k.box(M.wood, theme.wood, x, 0.65, -d * 0.52 - 1.08, 1.7, 1.3, 0.07); hit(x - 0.8, x + 0.8, -d * 0.52 - 1.1, -d * 0.52 + 1.06); } }
      else { table(-w * 0.24, -1.5, 1.9, 1, 0.76, col, kind === "flowers" ? "ball" : "ware"); table(w * 0.22, -1.5, 1.6, 1, 0.76, col, "ware"); table(0, -d * 0.6, 2, 1, 0.76, col, i % 2 ? "ware" : "fold"); }
      if (kind === "flowers") for (let q = 0; q < 16; q++) { const x = -w / 2 + 0.6 + (q % 8) * ((w - 1.2) / 7), z = q < 8 ? -0.5 : back + 0.3; k.put("cone", M.steel, 0xaab2b4, x, 0.2, z, 0.3, 0.4, 0.3, 0, Math.PI); k.put("leaf", M.leaf, 0x4f7a44, x, 0.55, z, 0.42, 0.44, 0.42); for (let c = 0; c < 6; c++) k.put("ball", M.rough, col[q % 5]!, x + Math.cos(c) * 0.13, 0.72 + (c % 3) * 0.05, z + Math.sin(c) * 0.13, 0.1, 0.1, 0.1); }
      else for (let q = 0; q < 3; q++) { const x = -w / 4 + (q * w) / 4; k.rod(M.steel, 0x3a3a3a, x, C - 0.35, -1.5, 0.006, 0.7); k.put("cone", soft, 0xffd9a0, x, C - 0.78, -1.5, 0.36, 0.24, 0.36); }
      shelf(-w * 0.2, back, w * 0.5, 2.2, 0, col, 0.22, 5); till(w * 0.29, -d + 1.4); break;
    }
    case "theatre": {
      // One auditorium seen through an open proscenium, with a ticket desk, poster cases
      // and paired lobby doors along the remaining sides of the floor.
      const gold = 0xc8a162, velvet = 0x761829, rear = -d + 0.18;
      k.box(M.wood, 0x39221c, 0, 1.4, rear, w - 0.16, 2.8, 0.06);
      if (i === 0) {
        k.box(M.wood, theme.wood, 0, 0.17, rear + 0.56, w - 0.24, 0.34, 1.08);
        k.box(warm, 0xffd492, 0, 0.27, rear + 1.11, w - 0.33, 0.035, 0.02);
        for (let j = 0; j < 32; j++) {
          const x = (j / 31 - 0.5) * (w - 0.44);
          k.rod(M.rough, j % 2 ? velvet : 0x9e2b3b, x, 1.51, rear + 0.18, w / 48, 2.36);
        }
        for (const side of [-1, 1]) {
          k.box(M.steel, gold, side * (w / 2 - 0.16), 1.5, rear + 0.52, 0.09, 2.9, 0.72);
          for (let j = 0; j < 3; j++) {
            const x = side * (0.65 + j * 0.56), z = rear + 1.88;
            if (x * side > w / 2 - 0.4) break;
            k.box(M.rough, velvet, x, 0.46, z, 0.49, 0.14, 0.5);
            k.box(M.rough, velvet, x, 0.7, z + 0.22, 0.5, 0.78, 0.13, 0, 0.13);
            k.rod(M.steel, 0x1c1c20, x, 0.2, z, 0.06, 0.4);
            hit(x - 0.25, x + 0.25, z - 0.25, z + 0.34);
          }
        }
        hit(-w / 2, w / 2, -d, rear + 1.1);
      } else if (i % 3 === 1) {
        for (const s of [-1, 0, 1]) {
          const x = s * w * 0.27;
          k.box(M.steel, gold, x, 1.6, rear + 0.06, 0.98, 1.42, 0.04);
          const j = (i + s) % 12;
          k.sign(x, 1.6, rear + 0.09, 0.91, 1.35, 0, `programme-${j}`, poster(j), { density: 170 });
        }
        if (i === 1) { till(0, -1.1); staff(0, -1.8, POSE.serve); }
        else { bench(k, 0, 0, -1.4, 0, 3); hit(-0.86, 0.86, -1.7, -1.1); }
      } else {
        for (const side of [-1, 1]) {
          k.box(M.rough, velvet, side * 0.55, 1.15, rear + 0.06, 1.08, 2.3, 0.05);
          k.rod(M.steel, gold, side * 0.14, 1.06, rear + 0.15, 0.022, 0.88);
          k.box(warm, 0xffdb93, side * 1.36, 1.67, rear + 0.08, 0.09, 0.62, 0.12);
        }
        hit(-1.1, 1.1, -d, rear + 0.12, 2.3);
      }
      break;
    }
    case "books": case "gadget": case "character": {
      const col = kind === "gadget" ? [0x1d2126, 0x3b434a, 0xe8ecee, 0x2d62b8, 0xc92a2a] : kind === "books" ? [0x8b2f2f, 0x2f4f7a, 0xe9dfc8, 0x3f6b4b, 0xd8a13a, 0x2a2a30, 0xf3f1ea, 0x7a5a86] : POP;
      for (let x = -w / 2 + 1.5; x < w / 2 - 1; x += 2.3) { for (const e of [-1, 1]) shelf(x + e * 0.18, -d * 0.48, d * 0.5, 1.55, e * Math.PI / 2, col, kind === "books" ? 0.06 : 0.2, 4, kind === "gadget" ? 0xdfe4e6 : theme.wood); hit(x - 0.37, x + 0.37, -d * 0.73, -d * 0.23, 1.6); }
      shelf(0, back, w - 1, 2.3, 0, col, kind === "books" ? 0.07 : 0.24, 6, kind === "gadget" ? 0xdfe4e6 : theme.wood);
      if (kind === "gadget") for (let q = 0; q < Math.floor(w / 1.8); q++) k.sign(-w / 2 + 1.1 + q * 1.7, 2.62, -d + 0.2, 1.4, 0.78, 0, `tv-${q % 6}`, poster(q + 3), { density: 180, lit: 1.5 });
      if (kind === "character") { k.put("ball", M.rough, 0xf6c04a, 0, 0.62, -0.75, 0.8, 0.95, 0.7); k.put("ball", M.rough, 0xf6c04a, 0, 1.3, -0.75, 0.72, 0.62, 0.62); for (const a of [-1, 1]) { k.put("cone", M.rough, 0xf6c04a, a * 0.22, 1.64, -0.75, 0.22, 0.26, 0.12); k.put("ball", M.gloss, 0x1b1b1b, a * 0.14, 1.36, -0.45, 0.07, 0.09, 0.05); } hit(-0.42, 0.42, -1.15, -0.35, 1.7); } break;
    }
    case "dining": case "cafe": {
      if (kind === "dining") { const g = Math.min(1.6, w * 0.22); k.box(M.wood, dark ? theme.ink : theme.wood, -w / 4 - g / 4, 0.42, -0.1, w / 2 - g / 2, 0.84, 0.16); k.box(glass(), 0xdfeaea, -w / 4 - g / 4, 1.7, -0.1, w / 2 - g / 2, 1.7, 0.03); hit(-w / 2, -g / 2, -0.2, 0, 2.5); k.box(M.wood, dark ? theme.ink : theme.wood, w / 4 + g / 4, 0.42, -0.4, w / 2 - g / 2, 0.84, 0.7); k.box(glass(), 0xdfeaea, w / 4 + g / 4, 1.2, -0.4, w / 2 - g / 2, 0.74, 0.7); k.box(warm, 0xffe6bd, w / 4 + g / 4, 1.6, -0.4, w / 2 - g / 2 - 0.1, 0.04, 0.5); hit(g / 2, w / 2, -0.75, 0, 2.5);
        for (let q = 0; q < Math.floor((w / 2 - g / 2) / 0.42); q++) { const x = g / 2 + 0.24 + q * 0.42; k.put("cyl", M.gloss, pick([0x2a211e, 0xf2eee5, 0x7a2a22]), x, 0.88, -0.38, 0.32, 0.05, 0.32); k.put("ball", M.paint, pick([0xc4793a, 0xe0c069, 0x9c3b22, 0x6f9a4b, 0xf0ead8]), x, 0.93, -0.38, 0.24, 0.12, 0.24); }
        const cloth = pick([0x27405e, 0x8c2f2a, 0x2f2a28, 0x4c5b3a]); for (let q = 0; q < 4; q++) k.box(M.rough, cloth, -g / 2 + (g * (q + 0.5)) / 4, 2.22, -0.08, g / 4 - 0.03, 0.62, 0.015); k.put("ball", soft, 0xffa35a, g / 2 + 0.2, 2.3, 0.22, 0.34, 0.46, 0.34); }
      else { showcase(-w * 0.2, -0.95, w * 0.45, 0, theme.stone, [0xf3e0c0, 0x8a4a2a, 0xe7a7ae, 0xd9b56a], 1.15, true); k.box(M.steel, 0xb9bec0, -w * 0.2, 1.2, -d + 0.7, 0.9, 0.5, 0.5); k.box(M.wood, theme.wood, -w * 0.2, 0.48, -d + 0.65, w * 0.45, 0.95, 0.6); hit(-w * 0.43, w * 0.03, -d + 0.35, -d + 0.95); staff(-w * 0.2, -1.7, POSE.serve); }
      const x0 = kind === "cafe" ? w * 0.18 : -w / 2 + 1.1, z0 = kind === "cafe" ? -1.3 : -2.3, seat = pick([0x7a3a34, 0x35506b, 0x4f5b3f, 0x3a3533]); for (let x = x0; x < w / 2 - 0.7; x += 1.75) for (let z = z0; z > -d + 1.4; z -= 2.3) if (kind === "cafe" || Math.abs(x) > 0.75 || z < -d + 2.4) chairs(x, z, seat); picture();
      for (let q = 0; q < 3; q++) { const x = -w / 3 + (q * w) / 3; k.rod(M.steel, 0x333333, x, C - 0.4, -d * 0.55, 0.006, 0.8); k.put("ball", soft, 0xffc98a, x, C - 0.9, -d * 0.55, 0.3, 0.26, 0.3); } break;
    }
    case "kimono": {
      const col = [0x7a2f4a, 0x2f4a6b, 0xc9a24a, 0x3f6b5a, 0xe8dcc4, 0x8a3a2a, 0x4a3a5e]; k.box(M.wood, 0xb08a5a, 0, 0.17, -d * 0.6, w * 0.8, 0.34, d * 0.5); k.box(M.rough, 0xa9a868, 0, 0.35, -d * 0.6, w * 0.78, 0.03, d * 0.48); hit(-w * 0.4, w * 0.4, -d * 0.85, -d * 0.35);
      for (let q = 0; q < 3; q++) { const x = (q - 1) * w * 0.26, c = pick(col); k.box(M.wood, 0x3a2a20, x, 1.95, -d * 0.7, 1.6, 0.05, 0.05); k.box(M.rough, c, x, 1.3, -d * 0.7, 0.72, 1.3, 0.05); for (const a of [-1, 1]) k.box(M.rough, c, x + a * 0.56, 1.6, -d * 0.7, 0.42, 0.66, 0.045); k.box(M.rough, pick(col), x, 1.4, -d * 0.7 + 0.03, 0.74, 0.3, 0.02); }
      for (let q = 0; q < 14; q++) k.put("cyl", M.rough, pick(col), -w * 0.35 + q * w * 0.054, 0.42, -d * 0.4, 0.09, 0.38, 0.09, 0, Math.PI / 2); staff(w * 0.42, -1.2, POSE.stand); break;
    }
    case "salon": case "service": {
      const g = 1.4; for (const e of [-1, 1]) { k.box(glass(), 0xdfeaea, e * (w / 4 + g / 4), 1.3, -0.1, w / 2 - g / 2, 2.5, 0.03); hit(e > 0 ? g / 2 : -w / 2, e > 0 ? w / 2 : -g / 2, -0.15, 0, 2.5); k.box(M.steel, theme.metal, e * g / 2, 1.3, -0.1, 0.05, 2.6, 0.06); }
      till(0, -1.9); if (kind === "salon") for (let q = 0; q < Math.floor(w / 1.9); q++) { const x = -w / 2 + 1.1 + q * 1.8, z = -d + 1.25; k.box(M.gloss, 0xcfe0e6, x, 1.5, -d + 0.16, 0.7, 1.2, 0.02); k.box(warm, 0xfff1da, x, 2.14, -d + 0.17, 0.74, 0.04, 0.04); k.box(M.rough, theme.ink, x, 0.55, z, 0.6, 0.14, 0.6); k.box(M.rough, theme.ink, x, 0.9, z + 0.28, 0.58, 0.6, 0.1); k.rod(M.steel, 0xc3c8ca, x, 0.25, z, 0.05, 0.5); hit(x - 0.3, x + 0.3, z - 0.3, z + 0.3); }
      else { bench(k, w * 0.28, 0, -d + 0.9, 0, 3); hit(w * 0.28 - 0.8, w * 0.28 + 0.8, -d + 0.6, -d + 1.2); shelf(-w * 0.28, back, w * 0.3, 1.9, 0, [0xf3f1ea, 0x3d6fa5, 0xd9a441], 0.16, 4); } break;
    }
  }
}

/** Freestanding displays in the two wide entrance halls. Positions are in each
 * building's own frame, clear of the loop around the escalators and the wall shops. */
function displays(k: Kit, p: FloorPlan, theme: (typeof THEMES)[string]) {
  const mens = p.id === "shinjuku-marui-men" && p.row.level === "1F";
  const home = p.id === "takashimaya-shinjuku-south" && p.row.tenants[0]?.ja === "ニトリ";
  if (!mens && !home) return;
  const sites: P2[] = mens ? [[7, 7], [7, 0], [7, -7], [-12, -6]] : [[12, 0], [18, 0], [-12, 0], [-18, 0]];
  sites.forEach(([u, v], i) => {
    const x = p.core[0] + u, z = p.core[1] + v, a = mens ? 0 : Math.PI;
    const frame = new Frame(x, z, a);
    p.nav.block(frame, -1.75, 1.75, -1.05, 1.05, 0, 1.6);
    k.in(x, 0, z, a, () => {
      k.box(M.wood, theme.wood, 0, 0.06, 0, 3.5, 0.12, 2.1);
      k.box(warm, 0xffdfb2, 0, 0.07, 0, 3.51, 0.02, 2.11);
      if (mens) {
        // Wardrobe rail, dressed mannequin and neatly folded layers.
        const coat = MENS[i]!;
        figure(k, -1.12, 0.12, 0.12, coat, -0.28);
        for (const side of [-1, 1]) k.rod(M.steel, theme.metal, 0.38 + side, 1, -0.55, 0.025, 1.76);
        k.box(M.steel, theme.metal, 0.38, 1.87, -0.55, 2.05, 0.04, 0.04);
        for (let j = 0; j < 15; j++) k.put("garment", M.rough, MENS[(i + Math.floor(j / 5)) % MENS.length]!,
          -0.48 + j * 0.123, 1.39, -0.55, 0.065, 0.94, 0.49, -0.12);
        k.box(M.wood, theme.wood, 0.38, 0.48, 0.42, 2, 0.72, 0.8);
        for (let j = 0; j < 4; j++) for (let h = 0; h <= 4 - j % 2; h++)
          k.box(M.rough, MENS[(j + i + 2) % MENS.length]!, -0.32 + j * 0.46, 0.87 + h * 0.06, 0.42, 0.39, 0.058, 0.47);
        return;
      }

      // Furnish a room on each plinth, with a different mix facing the aisle on each floor.
      const fabric = SEASON[(i + 2 * p.index) % SEASON.length]!, wood = i % 2 ? 0x73513b : 0xc99463;
      const table = (x: number, z: number, width: number, depth: number, height: number) => {
        k.box(M.wood, wood, x, height - 0.035, z, width, 0.07, depth);
        for (const s of [-1, 1]) for (const t of [-1, 1])
          k.box(M.wood, wood, x + s * (width / 2 - 0.08), (height + 0.05) / 2, z + t * (depth / 2 - 0.08), 0.065, height - 0.19, 0.065);
      };
      const lounge = (i + p.index) % 2 === 0;
      if (lounge) {
        k.box(M.rough, fabric, -0.35, 0.34, -0.46, 2.36, 0.42, 0.93);
        k.box(M.rough, fabric, -0.35, 0.74, -0.83, 2.36, 0.65, 0.2, 0, -0.12);
        for (const s of [-1, 1]) {
          k.box(M.rough, fabric, -0.35 + s * 1.08, 0.58, -0.46, 0.2, 0.35, 0.93);
          k.box(M.rough, 0xf8ead5, -0.35 + s * 0.7, 0.77, -0.6, 0.45, 0.43, 0.15, 0, -0.24, s * 0.18);
        }
        table(-0.35, 0.55, 1.28, 0.62, 0.56);
        for (let j = 0; j < 3; j++) k.box(M.paint, SEASON[j]!, -0.52, 0.58 + j * 0.04, 0.57, 0.31, 0.038, 0.21, j * 0.1);
      } else {
        table(-0.25, 0, 1.94, 0.9, 0.87);
        for (const s of [-1, 1]) for (const t of [-1, 1]) {
          const seat = -0.25 + s * 0.54;
          table(seat, t * 0.69, 0.48, 0.5, 0.57);
          k.box(M.rough, fabric, seat, 0.8, t * 0.92, 0.48, 0.55, 0.075);
          k.rod(M.gloss, 0xfff9e9, seat, 0.89, t * 0.24, 0.155, 0.035);
          k.rod(M.gloss, fabric, seat + 0.23, 0.935, t * 0.19, 0.045, 0.13);
        }
      }
      k.rod(M.wood, wood, 1.3, 0.15, -0.52, 0.27, 0.06);
      k.rod(M.steel, 0x4a433e, 1.3, 0.96, -0.52, 0.025, 1.58);
      k.rod(soft, 0xffe0ad, 1.3, 1.71, -0.52, 0.32, 0.44);
      k.put("cone", M.marble, 0xe7e0d2, 1.22, 0.37, 0.53, 0.51, 0.5, 0.51, 0, Math.PI);
      for (let j = -2; j <= 2; j++) k.put("leaf", M.leaf, j % 2 ? 0x607d47 : 0x425b3c, 1.22 + j * 0.09, 0.78, 0.53, 0.22, 0.68, 0.29, j, 0, -j * 0.32);
    });
  });
}

/** Fittings can leave a perimeter counter's planned stop behind a neighbouring partition.
 * Check the last straight segment the guide actually uses, then look along the same shopfront. */
function fittedStand(b: Booth, nav: Nav, lift: Booth["stand"]): Booth["stand"] {
  const from = { x: lift.x, y: 0, z: lift.z };
  const reachable = (p: Spot) => {
    if (!nav.clear(p.x, p.z, 0)) return false;
    const end = nav.route(O, from, p)?.at(-1);
    return end && nav.straight(end, p);
  };
  if (reachable({ ...b.stand, y: 0 })) return b.stand;
  const front = new Frame(b.x, b.z, b.a);
  const point = (u: number, depth: number) => {
    const [x, z] = front.to(u, depth);
    return { x, y: 0, z };
  };
  // Sample at eye height (clear starts 0.35 m above the supplied height). Low cases are fine.
  const sees = (p: Spot, q: Spot) => {
    const steps = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.15);
    for (let i = 0; i <= steps; i++)
      if (!nav.clear(p.x + (q.x - p.x) * i / steps, p.z + (q.z - p.z) * i / steps, 1.2, 0.12)) return false;
    return true;
  };
  // Look into the shop, aiming a little to one side if the centre is hidden.
  const centre = point(0, -0.75);
  for (let offset = 0; offset < b.w / 2 - 0.14; offset += 0.25) {
    for (const u of offset ? [-offset, offset] : [0]) {
      const side = point(u / 2, -0.75);
      for (const depth of [2.2, 1.8, 1.4, 1, 0.7, 0.45, 0.2, 0, -0.2, 2.6]) {
        const p = point(u, depth), aim = sees(p, centre) ? centre : side;
        if ((aim === side && !sees(p, side)) || !reachable(p)) continue;
        return { x: p.x, z: p.z, face: Math.atan2(p.x - aim.x, p.z - aim.z) };
      }
    }
  }
  // When the dining entrance is hidden, face its glass food display to the right instead.
  if (b.kind === "dining") for (const u of [0.35, 0.4, 0.3]) {
    const window = point(u * b.w, 0.2);
    for (const depth of [2.4, 2, 1.6, 1.2]) {
      const p = point(u * b.w, depth);
      if (sees(p, window) && reachable(p)) return { x: p.x, z: p.z, face: b.a };
    }
  }
  return b.stand;
}

export interface Interior { group: THREE.Group; plan: FloorPlan; people: People; spawn: Record<"lift" | "up" | "down" | "door", { x: number; z: number; face: number }>; lift: P2; update(dt: number): void }
export function buildFloor(id: string, index: number, low: boolean): Interior {
  const p = planFloor(id, index), theme = THEMES[id]!, all = floorsOf(id), root = new THREE.Group(), k = new Kit("floor", undefined, 24), [cx, cz] = p.core, crowd: Person[] = [], r = seeded(hash(id) * 3 + index);
  root.name = `${id}-${index}`;
  const spawn = { lift: { x: cx - 6.5, z: cz, face: Math.PI / 2 }, up: { x: cx - 1.5, z: cz + RUN + 1.4, face: Math.PI }, down: { x: cx + 1.5, z: cz - RUN - 1.4, face: 0 }, door: p.exit ? { x: p.exit.x, z: p.exit.z, face: p.exit.face } : { x: cx - 6.5, z: cz, face: Math.PI / 2 } };
  // Look down the longest view near the natural heading, not at the nearest wall.
  const settle = () => { for (const s of Object.values(spawn)) { let best = -1, face = s.face; for (const o of [0, -0.4, 0.4, -0.8, 0.8, -1.2, 1.2]) { const a = s.face + o; let d = 0; while (d < 22 && inside(p.ring, s.x - Math.sin(a) * d, s.z - Math.cos(a) * d) && p.nav.clear(s.x - Math.sin(a) * d, s.z - Math.cos(a) * d, 0, 0.3)) d += 0.5; if (d - Math.abs(o) * 2 > best) { best = d - Math.abs(o) * 2; face = a; } } s.face = face; } };
  const well = O.rect(cx + 0.7, cx + 2.3, cz - RUN, cz + RUN), shaft = O.rect(cx - 2.3, cx - 0.7, cz - RUN, cz + RUN), floorMesh = (ring: P2[], holes: P2[][], y: number, mat: THREE.Material, color: number, turn = false) => {
    const g = flat(ring, holes, y); if (turn) { const a = g.getAttribute("position"); for (let i = 0; i < a.count; i += 3) { const x = a.getX(i), z = a.getZ(i), yy = a.getY(i); a.setXYZ(i, a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1)); a.setXYZ(i + 1, x, yy, z); } }
    g.computeVertexNormals(); const inst = new THREE.InstancedMesh(g, mat, 1); inst.setMatrixAt(0, new THREE.Matrix4()); inst.setColorAt(0, new THREE.Color(color)); inst.receiveShadow = true; inst.frustumCulled = false; root.add(inst); };
  if (p.roof) return garden(p, theme, k, root, crowd, spawn, low, floorMesh);
  floorMesh(p.ring, p.down ? [well] : [], 0, material(theme.floor[0], { rough: theme.floor[2] }), theme.floor[1]); floorMesh(p.ring, p.up ? [shaft] : [], C, M.ceil, 0xffffff, true);
  // Perimeter: panelled wall, skirting, cornice light, posters.
  p.ring.forEach((a, i) => { const b = p.ring[(i + 1) % p.ring.length]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 4.5)), ry = Math.atan2(b[1] - a[1], -(b[0] - a[0])); if (l < 0.3) return;
    for (let q = 0; q < n; q++) { const f = (q + 0.5) / n, x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f; if (p.exit && Math.hypot(x - p.exit.x, z - p.exit.z) < 4.4) continue; k.in(x, 0, z, ry, () => { k.box(M.paint, theme.wall, 0, C / 2, 0.02, l / n + 0.02, C, 0.12); k.box(M.marble, theme.stone, 0, 0.09, 0.09, l / n, 0.18, 0.05); k.box(warm, 0xffe9c8, 0, C - 0.14, 0.13, l / n, 0.05, 0.05); k.box(M.wood, theme.wood, -l / n / 2 + 0.2, C / 2, 0.1, 0.4, C, 0.08); if (l / n > 3 && q % 2 === i % 2) { k.box(M.steel, theme.metal, 0.2, 1.7, 0.09, 1.36, 1.86, 0.05); k.sign(0.2, 1.7, 0.122, 1.26, 1.76, 0, `poster-${art(x, z)}`, poster(art(x, z))); } }); } });
  // The wall normals above assume the outline runs clockwise from above; `outward` guarantees it.
  for (const z of p.rows) for (let x = p.box[0] + 1.6; x < p.box[1]; x += 3.2) { if (!inside(p.ring, x + 1.2, z + 0.3) || !inside(p.ring, x - 1.2, z - 0.3) || (x > cx - 3.6 && x < cx + 0.6 && Math.abs(z - cz) < RUN)) continue; k.box(L, 0xfff4e2, x, C - 0.015, z, 1.7, 0.03, 0.34); k.box(M.steel, 0xd9d6cc, x, C - 0.005, z, 1.82, 0.02, 0.46); }
  if (!p.rows.length) for (let x = p.box[0] + 1.6; x < p.box[1]; x += 3.4) for (let z = p.box[2] + 1.8; z < p.box[3]; z += 3.6) if ([[-1, -0.3], [1, 0.3], [1, -0.3], [-1, 0.3]].every(([a, b]) => inside(p.ring, x + a!, z + b!)) && !(x > cx - 7 && x < cx + 3.4 && Math.abs(z - cz) < RUN + 0.4) && !p.booths.some(b => Math.hypot(b.x - Math.sin(b.a) * b.d * 0.5 - x, b.z - Math.cos(b.a) * b.d * 0.5 - z) < 2.6)) { k.box(L, 0xfff4e2, x, C - 0.015, z, 1.7, 0.03, 0.34); k.box(M.steel, 0xd9d6cc, x, C - 0.005, z, 1.82, 0.02, 0.46); }
  p.booths.forEach((b, i) => k.in(b.x, 0, b.z, b.a, () => fit(k, p.nav, b, i, theme, crowd, label(p.row))));
  // Right-hand end of the perimeter stall immediately beside this entrance, in the stall's own frame.
  const hallEnd = id === "keio-shinjuku" && p.row.level === "B1" && p.booths.find(b => {
    if (!b.wall) return false;
    const [x, z] = new Frame(b.x, b.z, b.a).from(p.exit!.x, p.exit!.z);
    return x > b.w / 2 && x < b.w / 2 + 4 && z < 0 && z > -b.d;
  });
  if (hallEnd) k.in(hallEnd.x, 0, hallEnd.z, hallEnd.a, () =>
    k.in(hallEnd.w / 2, 0, 0, Math.PI / 2, () => foodHallEnd(k, hallEnd.d)));
  // A back with no neighbour faces an aisle: panel it.
  p.booths.forEach((b, i) => { const spine = (q: Booth) => q.z - Math.cos(q.a) * q.d; if (b.wall || p.booths.some(q => q.a !== b.a && Math.abs(spine(q) - spine(b)) < 0.4 && Math.min(q.x + q.w / 2, b.x + b.w / 2) - Math.max(q.x - q.w / 2, b.x - b.w / 2) > b.w * 0.5)) return;
    k.in(b.x, 0, spine(b), b.a + Math.PI, () => { k.box(M.wood, theme.wood, 0, C / 2, 0.02, b.w, C, 0.08); k.box(M.marble, theme.stone, 0, 0.12, 0.08, b.w, 0.24, 0.06); k.box(warm, 0xffe9c8, 0, C - 0.2, 0.12, b.w - 0.4, 0.04, 0.06); const n = Math.max(1, Math.floor(b.w / 2.4)); for (let q = 0; q < n; q++) { const x = -b.w / 2 + (b.w * (q + 0.5)) / n; k.box(M.steel, theme.metal, x, 1.72, 0.08, 1.52, 2.12, 0.06); k.sign(x, 1.72, 0.115, 1.4, 2, 0, `back-${art(b.x + q * 3, b.z)}`, poster(art(b.x + q * 3, b.z))); } }); });
  // The outer face of the last shop in a run.
  p.booths.forEach((b, i) => { const len = finOf(b); if (!len || b.wall) return; const dir = Math.cos(b.a);
    for (const e of [-1, 1]) { const x = b.x + (e * b.w) / 2; if (p.booths.some(q => q !== b && q.a === b.a && Math.abs(q.z - b.z) < 0.3 && Math.abs(q.x - (e * q.w) / 2 - x) < 0.5)) continue;
      k.in(x, 0, b.z - dir * (b.d - len / 2), (e * Math.PI) / 2, () => { k.box(M.wood, theme.wood, 0, C / 2, 0.03, len, C, 0.07); k.box(M.marble, theme.stone, 0, 0.12, 0.08, len, 0.24, 0.05); k.box(warm, 0xffe9c8, 0, C - 0.2, 0.1, len - 0.3, 0.04, 0.05); if (len < 2) return; k.box(M.steel, theme.metal, 0, 1.72, 0.075, 1.52, 2.12, 0.05); k.sign(0, 1.72, 0.108, 1.4, 2, 0, `back-${art(x, b.z)}`, poster(art(x, b.z))); }); } });
  // Clad columns stand on the spines, where two shops meet.
  for (const b of p.booths) if (b.a === 0) { k.box(M.marble, theme.stone, b.x - b.w / 2, C / 2, b.z - b.d, 0.72, C, 0.72); }
  core(k, p, theme, all);
  displays(k, p, theme);
  if (p.exit) k.in(p.exit.x, 0, p.exit.z, p.exit.face + Math.PI, () => { k.in(0, 0, -1.3, 0, () => {
    k.box(M.marble, theme.stone, 0, C / 2, -0.12, 7.6, C, 0.14); k.box(soft, 0xbfd0e0, 0, 1.4, -0.03, 6, 2.8, 0.02); for (let q = 0; q < 4; q++) { k.box(glass(), 0xd9ecee, -2.25 + q * 1.5, 1.4, 0.1, 1.44, 2.8, 0.03); k.box(M.steel, theme.metal, -3 + q * 1.5, 1.4, 0.1, 0.08, 2.8, 0.1); k.rod(M.steel, theme.metal, -2.25 + q * 1.5 + (q % 2 ? -0.5 : 0.5), 1.1, 0.18, 0.016, 0.9); } k.box(M.steel, theme.metal, 3, 1.4, 0.1, 0.08, 2.8, 0.1);
    k.sign(0, 3.05, 0.02, 5, 0.42, 0, "exit", (g, w, h) => { g.fillStyle = "#ffd400"; g.fillRect(0, 0, w, h); text(g, "出口　Exit", w / 2, h / 2, h * 0.62, "#14181b", { align: "center", weight: 800 }); }); k.box(M.rough, 0x3a3532, 0, 0.01, 1.2, 5.4, 0.02, 1.8); }); });
  // Shoppers on the aisles.
  const n = low ? 14 : 44, aisles = p.rows.filter(z => z > p.box[2] + 2 && z < p.box[3] - 2);
  for (let i = 0; i < n && aisles.length; i++) { const z = aisles[i % aisles.length]!; let a = 0, b = 0; for (let x = p.box[0]; x < p.box[1]; x += 0.5) if (p.nav.clear(x, z, 0) && inside(p.ring, x, z)) { let e = x; while (inside(p.ring, e, z) && p.nav.clear(e, z, 0)) e += 0.5; if (e - x > b - a) { a = x; b = e; } x = e; } a += 1; b -= 1; if (b - a < 8) continue; const side = 0.55 + (i % 3) * 0.3; crowd.push({ x: a, y: 0, z, ry: 0, pose: POSE.walk, speed: 0.55 + r() * 0.5, path: route([{ x: a, y: 0, z }, { x: b, y: 0, z }, { x: b, y: 0, z: z + 0.01 }, { x: a, y: 0, z: z + 0.01 }]), s: r() * 2 * (b - a), side }); }
  if (!aisles.length) { const m = 1.5, loop = [[cx - 5.4 - m, cz - RUN - m], [cx + 2.3 + m, cz - RUN - m], [cx + 2.3 + m, cz + RUN + m], [cx - 5.4 - m, cz + RUN + m]].map(([x, z]) => ({ x: x!, y: 0, z: z! })).filter(q => inside(p.ring, q.x, q.z) && p.nav.clear(q.x, q.z, 0, 0.5)); if (loop.length === 4) for (let i = 0; i < (low ? 3 : 7); i++) { const way = route([...loop, loop[0]!]); crowd.push({ ...loop[0]!, ry: 0, pose: POSE.walk, speed: 0.6 + r() * 0.3, path: way, s: r() * way.total, side: (i % 3) * 0.35 }); } }
  settle();
  // Step just inside the exit prompt's radius to look along the first aisle.
  const door = spawn.door;
  if (p.row.level === "1F") {
    if (id === "isetan-shinjuku-main") {
      door.x -= 2.25;
      door.face = 0.1;
    } else if (id === "keio-shinjuku" || id === "odakyu-shinjuku") {
      door.z += 2.2;
      door.face = Math.PI / 2;
    } else if (id === "lumine-1-shinjuku") door.face = Math.PI / 2;
  } else if (id === "keio-shinjuku" && p.row.level === "B1") {
    // The deeper food stalls leave a diagonal approach around the end wall.
    door.x += 0.5;
    door.z += 2.3;
    door.face = 1.82;
  }
  // Resolve only the selected counter, once, after all the furniture is in place.
  // As in the directory, a tenant spanning multiple booths uses the first one.
  const assigned = new Set<Tenant>();
  p.booths = p.booths.map(b => {
    const first = b.names.some(t => !assigned.has(t));
    for (const t of b.names) assigned.add(t);
    if (!b.wall || !first) return b;
    let stand: Booth["stand"] | undefined;
    return { ...b, get stand() { return stand ??= fittedStand(b, p.nav, spawn.lift); } };
  });
  root.add(k.build()); root.add(movingSteps(0.55));
  const people = new People(crowd, low, index + 3); root.add(people.group);
  return { group: root, plan: p, people, spawn, lift: [cx - 5.4, cz], update: dt => people.update(dt) };
}

function core(k: Kit, p: FloorPlan, theme: (typeof THEMES)[string], all: FloorRow[]) {
  const [cx, cz] = p.core, world = (u: number, y: number, w: number) => new THREE.Vector3(u, y, w), none = [0, 0] as const, top = C + 2.6;
  if (p.up) { flight(k, cx - 1.5, cz - RUN, cz + RUN, 0, H, 1, world, 0, none, [{ at: [-0.5, 0.5], dir: 1 }]); for (const [x, w] of [[cx - 2.34, 0.08], [cx - 0.66, 0.08]] as const) k.box(M.paint, theme.wall, x, C + 1.3, cz, w, 2.6, RUN * 2); for (const s of [-1, 1]) k.box(M.paint, theme.wall, cx - 1.5, C + (s > 0 ? 1.9 : 1.3), cz + s * RUN, 1.7, s > 0 ? 1.4 : 2.6, 0.08); k.box(L, 0xfff1da, cx - 1.5, top, cz, 1.6, 0.05, RUN * 2); }
  if (p.down) { flight(k, cx + 1.5, cz - RUN, cz + RUN, -H, 0, -1, world, 0, none, [{ at: [-0.5, 0.5], dir: -1 }]); for (const x of [cx + 0.68, cx + 2.32]) { k.box(M.paint, theme.wall, x, -2.4, cz, 0.06, 4.6, RUN * 2); k.box(glass(), 0xcfe0e2, x, 0.52, cz, 0.03, 1, RUN * 2); k.box(M.steel, theme.metal, x, 1.06, cz, 0.07, 0.06, RUN * 2); } k.box(glass(), 0xcfe0e2, cx + 1.5, 0.52, cz - RUN, 1.6, 1, 0.03); k.box(M.steel, theme.metal, cx + 1.5, 1.06, cz - RUN, 1.7, 0.06, 0.07); k.box(M.marble, theme.stone, cx + 1.5, -H - 0.05, cz, 1.7, 0.1, RUN * 2 + 2); k.box(warm, 0xffe9c8, cx + 0.73, -0.5, cz, 0.03, 0.06, RUN * 2); }
  else { k.box(M.marble, theme.stone, cx + 1.5, 0.3, cz, 1.6, 0.6, RUN * 2); for (let i = 0; i < 9; i++) k.put("leaf", M.leaf, 0x4d6b40, cx + 1.5, 0.9, cz - RUN + 0.6 + i * 0.95, 1, 1, 1, i); }
  // Lift bank with three cars, facing west.
  k.box(M.marble, theme.stone, cx - 3.9, C / 2, cz, 3, C, RUN * 2);
  for (const o of [-2.6, 0, 2.6]) k.in(cx - 5.42, 0, cz + o, -Math.PI / 2, () => { k.box(M.steel, theme.metal, 0, 1.15, 0.02, 1.7, 2.3, 0.06); for (const s of [-1, 1]) k.box(M.steel, 0xd8d5cc, s * 0.35, 1.1, 0.06, 0.68, 2.16, 0.03); k.box(M.gloss, 0x15181a, 0, 2.48, 0.03, 0.7, 0.2, 0.04); k.sign(0, 2.48, 0.055, 0.6, 0.16, 0, `lv-${p.row.level}`, (g, w, h) => { g.fillStyle = "#0b0d0e"; g.fillRect(0, 0, w, h); text(g, `▲ ${p.row.level}`, w / 2, h / 2, h * 0.7, "#ffb347", { align: "center" }); }, { density: 400, lit: 1.3 }); k.box(warm, 0xfff0d0, 1.15, 1.2, 0.02, 0.1, 0.16, 0.04); });
  // Floor guide on both ends.
  const guide: Draw = (g, w, h) => { g.fillStyle = theme.paper; g.fillRect(0, 0, w, h); const ink = theme.brand === "#ffffff" || theme.brand === theme.paper ? "#222" : theme.brand; g.fillStyle = ink; g.fillRect(0, 0, w, 150); text(g, `${theme.ja}　フロアガイド`, 50, 78, 62, theme.paper, { weight: 700, max: w - 100 }); const st = (h - 180) / all.length; [...all].reverse().forEach((f, i) => { const y = 165 + st * (i + 0.5), here = f === p.row; if (here) { g.fillStyle = ink; g.fillRect(20, y - st / 2 + 3, w - 40, st - 6); } const c = here ? theme.paper : "#24282c"; text(g, f.level, 55, y, st * 0.56, c, { weight: 800, max: 130 }); text(g, label(f), 210, y, st * 0.42, c, { max: w - 260 }); }); };
  k.in(cx - 3.9, 0, cz + RUN + 0.02, 0, () => { k.box(M.steel, theme.metal, 0, 1.55, 0, 2.2, 2.5, 0.06); k.sign(0, 1.55, 0.04, 2.1, 2.4, 0, "guide", guide, { density: 400 }); }); k.in(cx - 3.9, 0, cz - RUN - 0.02, Math.PI, () => { k.box(M.steel, theme.metal, 0, 1.55, 0, 2.2, 2.5, 0.06); k.sign(0, 1.55, 0.04, 2.1, 2.4, 0, "guide", guide, { density: 400 }); });
  const above = p.above === undefined ? undefined : all[p.above], below = p.below === undefined ? undefined : all[p.below];
  const way = (s: string, f: FloorRow): Draw => (g, w, h) => { g.fillStyle = "#20262b"; g.fillRect(0, 0, w, h); text(g, `${s} ${f.level}`, 40, h * 0.5, h * 0.6, "#ffd400", { weight: 800 }); text(g, label(f), 420, h * 0.5, h * 0.4, "#fff", { max: 550 }); };
  if (above) hang(k, cx - 1.5, 2.85, cz - RUN - 0.5, 1.9, 0.36, Math.PI, "to-up", way("▲", above), C); if (below) hang(k, cx + 1.5, 2.85, cz + RUN + 0.5, 1.9, 0.36, 0, "to-down", way("▼", below), C);
}

/** Match the angle and origin used to place this store's floors. The city owns the shared meshes. */
export function roofView(id: string, city: City) {
  const { angle, to } = outline(id), [x, z] = to([0, 0]);
  const view = city.fromRoof(rollout.stores.find(s => s.id === id)!.buildingId);
  view.rotation.y = angle;
  view.position.x = x;
  view.position.z = z;
  return view;
}

function garden(p: FloorPlan, theme: (typeof THEMES)[string], k: Kit, root: THREE.Group, crowd: Person[], spawn: Interior["spawn"], low: boolean, floorMesh: (ring: P2[], holes: P2[][], y: number, mat: THREE.Material, color: number, turn?: boolean) => void): Interior {
  const [cx, cz] = p.core, r = seeded(hash(p.id)), all = floorsOf(p.id), golf = /ゴルフ/.test(p.row.label.ja), [x0, x1, z0, z1] = p.box;
  floorMesh(p.ring, [O.rect(cx + 0.7, cx + 2.3, cz - RUN, cz + RUN)], 0, material("wood", { rough: 0.6 }), 0xa58462);
  core(k, p, theme, all); k.box(M.paint, theme.wall, cx - 1.5, C + 0.1, cz, 9, 0.2, RUN * 2 + 1.4);
  p.ring.forEach((a, i) => { const b = p.ring[(i + 1) % p.ring.length]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]), ry = Math.atan2(b[0] - a[0], b[1] - a[1]), x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2; if (l < 0.3) return; k.box(material("granite", { rough: 0.6 }), 0xb9b5ab, x, 0.35, z, 0.5, 0.7, l, ry); k.box(glass(), 0xcfe0e4, x, 1.4, z, 0.04, 1.4, l, ry); k.box(M.steel, 0x9aa2a6, x, 2.12, z, 0.08, 0.06, l, ry); for (let q = 0; q < l / 2; q++) k.box(M.steel, 0x9aa2a6, a[0] + ((b[0] - a[0]) * q * 2) / l, 1.4, a[1] + ((b[1] - a[1]) * q * 2) / l, 0.06, 1.5, 0.06, ry); });
  // Put the garden kiosks on the rim with their names facing the path from the lifts.
  for (const b of p.booths) k.in(b.x, 0, b.z, b.a, () => {
    const w = b.w - 0.4, face = new Frame(b.x, b.z, b.a);
    const color = b.kind === "sports" ? 0x214e40 : b.kind === "dining" ? 0x873726 : 0x406044;
    for (const side of [-1, 1]) {
      const x = side * (w / 2 - 0.08);
      k.rod(M.steel, 0x453e34, x, 1.24, -0.18, 0.055, 2.48);
      p.nav.block(face, x - 0.06, x + 0.06, -0.24, -0.12, 0, 2.5);
    }
    for (let j = 0; j < 11; j++) {
      k.box(M.rough, j % 2 ? 0xe6d9b9 : color, (j - 5) * w / 11, 2.65, -1.2, w / 11, 0.045, 2.5, 0, 0.16);
    }
    k.box(M.wood, theme.wood, 0, 2.3, -0.12, w, 0.46, 0.12);
    k.sign(0, 2.3, -0.04, w - 0.12, 0.39, 0, `garden-${b.names[0]!.ja}`, board(b.names, "", "#f7f1dd", "#183931", ""), { density: 165 });
    if (b.kind === "sports") {
      k.box(M.leaf, 0x40704c, 0, 0.02, -1.42, w - 0.4, 0.04, 2.37);
      for (let j = 0; j < 6; j++) {
        const x = -0.52 + j * 0.2;
        k.rod(M.steel, 0xd6d8d9, x, 0.63, -1.98, 0.015, 1.12, -0.18);
        k.box(M.steel, 0x363a3b, x + 0.05, 0.12, -1.88, 0.15, 0.08, 0.055);
        k.put("ball", M.paint, 0xffffff, x, 0.07, -0.85, 0.05, 0.05, 0.05);
      }
      k.box(M.wood, theme.wood, 0, 0.82, -2.06, 1.58, 0.08, 0.14);
      p.nav.block(face, -0.8, 0.8, -2.2, -1.85, 0, 1.2);
    } else if (b.kind === "dining") {
      k.box(M.steel, 0x393a3c, 0, 0.46, -1.36, 1.5, 0.92, 0.65);
      k.box(M.rough, 0x923421, 0, 0.93, -1.36, 1.35, 0.04, 0.52);
      for (let j = -8; j <= 8; j++) k.box(M.steel, 0x17191a, j * 0.08, 0.96, -1.36, 0.02, 0.025, 0.62);
      p.nav.block(face, -0.75, 0.75, -1.7, -1.02, 0, 1);
      crowd.push({ x: face.to(0, -2.2)[0], y: 0, z: face.to(0, -2.2)[1], ry: b.a + Math.PI, pose: POSE.serve, speed: 1 });
    } else {
      k.box(M.wood, theme.wood, 0, 0.33, -1.35, w - 0.6, 0.66, 0.8);
      for (let j = -3; j <= 3; j++) {
        const x = j * (w - 1.2) / 7;
        k.put("cone", M.rough, 0xae6240, x, 0.82, -1.35, 0.3, 0.31, 0.3, 0, Math.PI);
        k.put("leaf", M.leaf, 0x4c7235, x, 1.08, -1.35, 0.38, 0.41, 0.38);
        for (const side of [-1, 1]) k.put("ball", M.rough, j % 2 ? 0xf8c965 : 0xc84063, x + side * 0.09, 1.22, -1.25, 0.15, 0.14, 0.15);
      }
      p.nav.block(face, -w / 2 + 0.3, w / 2 - 0.3, -1.75, -0.95, 0, 1.3);
    }
  });
  const free = (x: number, z: number, m: number) => !p.booths.some(b => Math.hypot(x - b.x, z - b.z) < 5 + m)
    && [[-m, -m], [m, -m], [m, m], [-m, m]].every(([a, b]) => inside(p.ring, x + a! * 1.5, z + b! * 1.5)) && !(x > cx - 8 - m && x < cx + 5 + m && Math.abs(z - cz) < RUN + 3 + m);
  for (let x = x0 + 4; x < x1; x += 8) for (let z = z0 + 4; z < z1; z += 8) {
    const px = x + r() * 1.2, pz = z + r() * 1.2; if (!free(px, pz, 2.2)) continue;
    if (golf) { k.box(M.leaf, 0x5f9a4a, px, 0.05, pz, 7.4, 0.1, 7.4); if ((x + z) % 3 < 1) { k.rod(M.steel, 0xf0f0ee, px, 1, pz, 0.015, 2); k.box(M.rough, 0xc92a2a, px + 0.2, 1.85, pz, 0.4, 0.26, 0.01); } continue; }
    k.box(M.marble, 0xa39d90, px, 0.22, pz, 4.4, 0.44, 4.4); k.box(M.leaf, 0x6b8f4a, px, 0.46, pz, 4.1, 0.06, 4.1); p.nav.block(O, px - 2.2, px + 2.2, pz - 2.2, pz + 2.2, 0, 1);
    for (let q = 0; q < 3; q++) { const tx = px + (r() - 0.5) * 2.6, tz = pz + (r() - 0.5) * 2.6, s = 0.8 + r() * 0.6; k.rod(M.wood, 0x5b4636, tx, 0.5 + s, tz, 0.06, 2 * s); for (let c = 0; c < 4; c++) k.put("leaf", M.leaf, [0x5d7a3e, 0x86913e, 0xb08a34][q]!, tx + Math.cos(c * 2) * 0.35, 0.5 + 2.1 * s + (c % 2) * 0.4, tz + Math.sin(c * 2) * 0.35, 1.5 * s, 1.2 * s, 1.5 * s, c); }
    for (let q = 0; q < 14; q++) k.put("ball", M.rough, [0xd9455f, 0xf2c14e, 0xf6f1ea, 0xa15bb0][q % 4]!, px + (r() - 0.5) * 3.8, 0.58, pz + (r() - 0.5) * 3.8, 0.16, 0.16, 0.16);
    bench(k, px, 0, pz + 2.8, 0, 4); if (r() > 0.4) crowd.push({ x: px + 0.5, y: 0, z: pz + 2.82, ry: Math.PI, pose: POSE.sit, speed: 1 });
    if (r() > 0.5) { k.rod(M.steel, 0x3b4246, px + 3.2, 1.6, pz, 0.04, 3.2); k.put("ball", warm, 0xffe3b0, px + 3.2, 3.3, pz, 0.34, 0.34, 0.34); }
  }
  for (let i = 0; i < 3; i++) if (free(cx - 9 + i * 1.1, cz + RUN + 3.4, 0.4)) { vending(k, cx - 9 + i * 1.1, 0, cz + RUN + 3.4, Math.PI, i); p.nav.block(O, cx - 9.5 + i * 1.1, cx - 8.5 + i * 1.1, cz + RUN + 3, cz + RUN + 3.8, 0, 2); }
  root.add(k.build()); root.add(movingSteps(0.55)); const people = new People(crowd, low, 5); root.add(people.group);
  return { group: root, plan: p, people, spawn, lift: [cx - 5.4, cz], update: dt => people.update(dt) };
}
