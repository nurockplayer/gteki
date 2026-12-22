// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Standalone illustrations of LUMINE 2F–10F, Esola 2F–8F, both PARCO buildings 2F–8F and Seibu main
// 2F–7F, inside conservative PLATEAU-derived interior shells (renderer x east, z south, m).
// Elevation is the preview 1F plus 4.25 m per storey at PARCO main and 4.5 m elsewhere, illustrated rather than surveyed. There is no door, flight, lift,
// graph node or bundle change (never `depatoBundle`), so nothing here is routable. Bays are authored preview positions:
// one 4 m frontage per listing, in guide order, styled by its listed category; listings beyond the bays stay directory-only.
import floorData from "../../data/depato-floors.json";
import { depatoLayout, readDepatoFloors, type DepatoInput, type DepatoLayout, type PlanPoint } from "./layout.ts";
import { ikebukuroDepatoLayouts } from "./pilot.ts";

type Treatment = NonNullable<DepatoInput["floorTreatments"]>[string];
type Display = NonNullable<Treatment["features"][number]["display"]>;
// A line of bays sharing a back line, fronts facing ±x; z lists bay centres in fill priority,
// starting at rank `fill` (default 0) so an added bay can follow the existing ones.
type Run = { back: number; facing: 1 | -1; z: readonly number[]; fill?: number };
type Hall = { shell: readonly (readonly [number, number])[]; runs: readonly Run[]; aisleX: number; from: number; to: number };

const SHELL = {
  lower: [[-203.75, 83.75], [-203.75, 95.28], [-209, 95.28], [-209, 99.3], [-205.36, 103.89], [-206.94, 108], [-180.5, 108], [-180.5, 83.75]],
  upper: [[-188.5, 95], [-188.5, 104.5], [-192.44, 104.5], [-194.76, 110.5], [-170.75, 110.5], [-170.75, 95]],
  eslow: [[-172.75, -8], [-166.45, -8.75], [-166.99, -14.05], [-146.96, -16.09], [-146.7, -13.82], [-142.55, -14.2], [-142.75, -16.48],
    [-135.05, -17.3], [-133.43, 0.95], [-134.58, 2.1], [-171.22, 6.48]],
  esmid: [[-172.75, -8], [-166.45, -8.75], [-166.99, -14.05], [-146.96, -16.09], [-146.32, -9.98], [-136.12, -11], [-135.32, -2.68],
    [-133.78, -2.8], [-133.55, -0.31], [-144.58, 0.68], [-146.93, 3.56], [-171.22, 6.48]],
  eshigh: [[-172.75, -8], [-166.45, -8.75], [-166.99, -14.05], [-146.96, -16.09], [-146.32, -9.98], [-136.12, -11], [-135.45, -3.9],
    [-146.78, -2.84], [-146.32, 2.62], [-146.93, 3.56], [-171.22, 6.48]],
} as const;

// Wall runs back 0.3 m off the shell; islands are back to back with 0.1 m between backs; aisles ≥ 3 m between fronts.
// aisleX/from/to only seat the builder's two framed directories (at aisleX − 3, from − 2 and to + 2) in the cross-aisles.
const island = [93.8, 97.9, 89.7, 102];
const LOWER: Hall = { shell: SHELL.lower, aisleX: -191.9, from: 87.855, to: 104.05, runs: [
  { back: -180.8, facing: -1, z: [95.9, 91.8, 100, 87.7, 104.1] },
  { back: -187.95, facing: 1, z: island }, { back: -188.05, facing: -1, z: island },
  { back: -195.7, facing: 1, z: island }, { back: -195.8, facing: -1, z: island },
  { back: -203.45, facing: 1, z: [87.7, 91.8] }, // west wall, north of the 95.28 step
  { back: -204.9, facing: 1, z: [98, 102.1] }, // west bay
] };
const UPPER: Hall = { shell: SHELL.upper, aisleX: -175.7, from: 98.955, to: 106.85, runs: [
  { back: -171.05, facing: -1, z: [102.75, 98.65, 106.85] },
  { back: -179.55, facing: 1, z: [100.7, 104.8] }, { back: -179.65, facing: -1, z: [100.7, 104.8] },
  { back: -188.2, facing: 1, z: [101.45, 97.35] },
  { back: -192, facing: 1, z: [107] }, // south-west bay
] };
// 10F lists 11. Its last bay stands free in the 6.35 m west aisle, facing the island across 3.55 m, open on all four sides.
const UPPER_10F: Hall = { ...UPPER, runs: [...UPPER.runs, { back: -185.4, facing: 1, z: [107], fill: 3 }] };
// The three Esola shells share their west part; one facing pair there fits all of them and every listing (≤ 6).
const esola = (shell: Hall["shell"]): Hall => ({ shell, aisleX: -156.15, from: -10.945, to: 0.85, runs: [
  { back: -160, facing: 1, z: [-5.3, -9.4, -1.2] }, { back: -152.3, facing: -1, z: [-5.3, -9.4, -1.2] },
] });
// PARCO main. Keep the estimated 7F ceiling below the sloping cap at TP 62.604 m.
// 8F occupies the higher north wing, ending before the recess at z = -137.74 m.
const rectangle = (west: number, east: number, north: number, south: number): Hall["shell"] =>
  [[west, north], [east, north], [east, south], [west, south]];
const pair = (west: number, east: number, z: number[]): Run[] =>
  [{ back: west, facing: 1, z }, { back: east, facing: -1, z }];
const fashionHall: Hall = {
  shell: rectangle(86.5, 98.5, -145, -112), aisleX: 92.5, from: -141.75, to: -117.5,
  runs: pair(87, 98, [-128.5, -132.6, -124.4, -136.7, -120.3, -140.8]),
};
const market = (z: number[]): Hall => ({
  shell: rectangle(86.5, 102.8, -144, -114.1), aisleX: 90.8, from: -139, to: -119.7,
  runs: [...pair(87, 94.45, z), ...pair(94.65, 102.25, z)],
});
const diningHall: Hall = {
  shell: [[94.16, -162], [101.59, -162], [91.47, -139], [84.04, -139]],
  aisleX: 92.8, from: -151.5, to: -149.5,
  runs: [-150.5, -154.8, -146.2, -159.1, -141.9].flatMap(z =>
    pair(24.16 - 0.44 * z, 29.03 - 0.44 * z, [z])),
};
// P’PARCO has its own shell. Above the sloping east roof use the south end only.
const popHall: Hall = {
  shell: rectangle(85, 94.4, -229.5, -204), aisleX: 89.7, from: -226, to: -209.5,
  runs: pair(85.5, 93.9, [-218.9, -214.8, -223, -210.7]),
};
const shop = (runs: Run[]): Hall => ({
  shell: rectangle(81.25, 91.75, -219.5, -207), aisleX: 86.5, from: -216.2, to: -212.5,
  runs,
});
const sportsHall: Hall = {
  shell: [[79, -215.8], [84.4, -215.8], [85.2, -214], [85.2, -205.5], [84.3, -203.6], [78, -203.6], [78, -213.8]],
  aisleX: 82, from: -212, to: -209.8,
  runs: [{ back: 84.7, facing: -1, z: [-210] }],
};

const floors = (halls: [string[], Hall][]) => new Map(halls.flatMap(([levels, hall]) => levels.map(level => [level, hall] as const)));
// In the south wing, the 61.822 m roof clears 6F but cuts through the illustrated 7F.
// Fit the two shorter fashion aisles west of it, south of the open edge at z 116.605.
// All six rooms leave cross-aisles for the framed directories and free-standing displays.
const seibuHalls = floors([
  [["2F"], {
    shell: rectangle(20.5, 32.5, 106, 132), aisleX: 26.5, from: 110, to: 128,
    runs: pair(21, 32, [117, 121.2, 112.8, 125.4]),
  }],
  [["3F"], {
    shell: rectangle(14.5, 35.5, 99, 145), aisleX: 25, from: 103, to: 141,
    runs: [15, 21.75, 28.5].flatMap(x => pair(x, x + 6.5, [117.6, 126.4, 113.4, 130.6, 109.2, 134.8, 105, 139])),
  }],
  [["4F"], {
    shell: rectangle(15, 35, 106, 136), aisleX: 20.2, from: 110, to: 132,
    runs: [15.5, 25.1].flatMap(x => pair(x, x + 9.4, [121, 116.8, 125.2, 129.4, 112.6])),
  }],
  [["5F"], {
    shell: rectangle(12, 39, 108, 134), aisleX: 25.5, from: 112, to: 130,
    runs: [12.5, 21.25, 30].flatMap(x => pair(x, x + 8.5, [119, 123.2, 114.8, 127.4])),
  }],
  [["6F"], {
    shell: rectangle(13, 37, 106, 137), aisleX: 30.8, from: 110, to: 133,
    runs: [13.5, 25.1].flatMap(x => pair(x, x + 11.4, [121.5, 125.7, 117.3, 129.9, 113.1])),
  }],
  [["7F"], {
    shell: rectangle(0.8, 19, 117.4, 135.1), aisleX: 5.5, from: 121, to: 131.5,
    runs: [...pair(1.3, 9.8, [126.1, 121.9, 130.3]), ...pair(10.05, 18.5, [124.2, 128.4, 120, 132.6])],
  }],
]);
const HALLS: ReadonlyMap<string, ReadonlyMap<string, Hall>> = new Map([
  ["seibu-ikebukuro", seibuHalls],
  ["ikebukuro-parco", floors([
    [["2F"], fashionHall],
    [["3F"], { ...fashionHall, shell: rectangle(86.5, 98.5, -140, -112), from: -136, runs: pair(87, 98, [-129.5, -133.6, -125.4, -121.3]) }],
    [["4F", "5F"], market([-130.55, -126.45, -134.65, -122.35])],
    [["6F"], market([-129.5, -133.6, -125.4, -137.7, -121.3])],
    [["7F"], market([-126.6, -130.8, -135, -122.4])],
    [["8F"], diningHall],
  ])],
  ["ikebukuro-pparco", floors([
    [["2F", "3F"], popHall],
    [["4F"], shop(pair(81.8, 91.2, [-213.5]))],
    [["5F"], shop([{ back: 91.2, facing: -1, z: [-213] }])],
    [["6F"], shop([{ back: 81.8, facing: 1, z: [-214] }])],
    [["7F"], shop([{ back: 91.2, facing: -1, z: [-214.5] }])],
    [["8F"], sportsHall],
  ])],
  ["lumine-ikebukuro", floors([[["2F", "3F", "4F", "5F", "6F", "7F", "8F"], LOWER], [["9F"], UPPER], [["10F"], UPPER_10F]])],
  ["esola-ikebukuro", floors([[["2F", "3F"], esola(SHELL.eslow)], [["4F"], esola(SHELL.esmid)], [["5F", "6F", "7F", "8F"], esola(SHELL.eshigh)]])],
]);

/** Display front for a listed category (services and anything unmatched stay neutral). */
function displayOf(category: string, floorCategory: string): Display {
  if (/相談|オフィス|買取|携帯|その他|サロン|クリニック|眼科|歯科|内科|整体|旅行|修理|教室|占い|リラクゼーション|理容|インテリア/u.test(category)) return "neutral";
  if (/コスメ|フレグランス|スキンケア|美容機器/u.test(category)) return "beauty";
  if (floorCategory === "restaurants" || /カフェ/u.test(category)) return "dining";
  if (/食品|コーヒー豆|お茶|タルト/u.test(category)) return "food";
  if (/雑貨|シューズ|ジュエリー|アクセサリー|バッグ|メガネ/u.test(category)) return "accessories";
  return /ファッション|古着|水着|ドレス|ランジェリー|インナー|ルームウェア|スーツ|呉服/u.test(category) ? "fashion" : "neutral";
}
// PARCO's guide uses English categories. In particular 7F includes clinics, services and a gallery.
function parcoDisplay(category: string, level: string, main: boolean): Display {
  if ((main && level === "8F") || /cafe|Western food|Grilled beef|Egg dishes|Korean hotpot/i.test(category)) return "dining";
  if (/shoes|^bag|^accessories|jewelry/i.test(category)) return "accessories";
  if (/men['’]s|kimono|socks|lingerie|suit|sportswear/i.test(category)) return "fashion";
  return "neutral";
}

// Seibu labels both its international boutiques and its jewellery/watch/crystal
// boutiques プレステージブティック. Only the latter floor calls for cases.
function seibuDisplay(category: string, floorCategory: string): Display {
  if (category === "プレステージブティック") return floorCategory === "accessories" ? "accessories" : "fashion";
  if (category === "ファッション") return "fashion";
  if (category === "コスメ＆ビューティー") return "beauty";
  if (category.startsWith("カフェ＆レストラン")) return "dining";
  return "neutral";
}

function seibuFixtures(level: string): Pick<Treatment, "palette" | "racks" | "tables" | "figures" | "seating"> {
  const palette = { accent: "#304b73", band: "#faf8f3", floor: "warm-grey" } as const;
  switch (level) {
    case "2F": return { palette, figures: [[26.5, 114], [26.5, 124]], tables: [[26.5, 119]] };
    case "3F": return { palette: { ...palette, accent: "#a07b72", floor: "taupe" }, seating: [[21.6, 122], [28.4, 122]] };
    case "4F": return { palette, racks: [[21.8, 109.1]], seating: [[28, 133.7], [30, 133.7]] };
    case "5F": return { palette: { ...palette, accent: "#967647", floor: "concrete" }, seating: [[21, 132], [30, 132]] };
    case "6F": return { palette, racks: [[19.2, 117], [19.2, 126]], figures: [[19.2, 121.5]], seating: [[31, 134]] };
    default: return { palette, tables: [[8.4, 119], [8.4, 133.5]] };
  }
}

function fixtures(main: boolean, level: string): Pick<Treatment, "racks" | "tables" | "figures" | "seating"> {
  if (main) {
    if (level === "2F") return { tables: [[92.5, -134], [92.5, -123]], figures: [[92.5, -136]] };
    if (level === "3F") return { racks: [[92.5, -131], [92.5, -124]], figures: [[92.5, -133], [92.5, -122]] };
    if (level === "4F") return { racks: [[101, -139], [96, -139]] };
    if (level === "5F") return { tables: [[93, -139], [96, -139], [99, -139]] };
    if (level === "6F") return { seating: [[99.5, -117], [101.2, -117]] };
    if (level === "7F") return { seating: [[88.6, -139.5], [90.6, -139.5], [96, -139.5], [98, -139.5]] };
  } else {
    if (level === "2F") return { racks: [[93, -223], [86.4, -210.7]], figures: [[92.8, -211]] };
    if (level === "4F") return { tables: [[86.5, -216.5], [86.5, -210.5]] };
    if (level === "5F") return { tables: [[83.5, -215], [83.5, -213], [85.5, -215], [85.5, -213]] };
    if (level === "6F") return { tables: [[89.5, -216], [89.5, -214], [89.5, -212]] };
    if (level === "8F") return { racks: [[78.9, -210.8]], figures: [[83.9, -206.5]] };
  }
  return {};
}
// Boutique and accessory portals reach 1.57 m behind the bay point; showcases and counters 0.55 m.
const rear = (display: Display) => display === "fashion" || display === "accessories" ? 1.57 : 0.55;

let bases: DepatoLayout[] | undefined;

/** The standalone exhibit plan for one upper guide floor, or null unless it is a candidate backed by exactly one complete row. */
export function upperGalleryPlan(storeId: string, level: string): DepatoLayout | null {
  const hall = HALLS.get(storeId)?.get(level);
  if (!hall) return null;
  let stores: ReturnType<typeof readDepatoFloors>;
  try { stores = readDepatoFloors(floorData).filter(s => s.id === storeId); } catch { return null; }
  const seibu = storeId === "seibu-ikebukuro";
  const guide = "https://www.sogo-seibu.jp/ikebukuro/floor-guide";
  const rows = stores.length === 1 ? stores[0]!.floors.filter(f => f.level === level &&
    !(seibu && f.source === guide + "/annex-bookstore" && /^別館/u.test(f.label.ja) && /^Annex\b/i.test(f.label.en))) : [];
  const base = (bases ??= ikebukuroDepatoLayouts()).filter(l => l.input.store.id === storeId);
  if (rows.length !== 1 || base.length !== 1 || rows[0]!.tenant_coverage !== "complete" || !rows[0]!.tenants.length) return null;
  const { floors: _, ...store } = structuredClone(stores[0]!), row = structuredClone(rows[0]!), { input } = base[0]!;
  const main = storeId === "ikebukuro-parco", parco = main || storeId === "ikebukuro-pparco";
  if (parco && row.source !== `https://ikebukuro.parco.jp/floor/detail/?f=${level.toLowerCase()}&ft=${main ? "type1" : "type2"}`) return null;
  const slots = hall.runs.flatMap((run, r) => run.z.map((z, k) => ({ run, z, k: k + (run.fill ?? 0), r }))).sort((a, b) => a.k - b.k || a.r - b.r);
  if (seibu && (row.source !== guide || !row.read || row.order + "F" !== level ||
    /^別館/u.test(row.label.ja) || /^Annex\b/i.test(row.label.en) || row.tenants.length > slots.length ||
    row.tenants.some(t => !t.ja.trim() || !t.category?.trim()))) return null;
  const features = row.tenants.slice(0, slots.length).map((tenant, listing) => {
    const { run: { back, facing }, z } = slots[listing]!, category = tenant.category ?? "";
    const display = seibu ? seibuDisplay(category, row.category) : parco ? parcoDisplay(category, level, main) : displayOf(category, row.category);
    // The kit's shoe shelves and jewellery cases require explicit stock tones.
    const goods = (parco && /^(Shoes|Jewelry)/u.test(category)) || (seibu && display === "accessories")
      ? (["#eee5d8", "#a85a42", "#343843"] as const) : undefined;
    return { point: [back + facing * rear(display), z] as PlanPoint, listing, facing, display, ...(goods ? { goods } : {}) };
  });
  const palette = input.floorTreatments?.["1F"]?.palette ?? input.palette;
  return depatoLayout({
    store: { ...store, floors: [row] },
    footprint: hall.shell.map(([x, z]): PlanPoint => [x, z]),
    poiId: input.poiId, sourceId: input.sourceId,
    elevations: { "1F": base[0]!.height("1F"),
      ...(main ? { [level]: base[0]!.height("1F") + (Number.parseInt(level) - 1) * 4.25 } : {}) },
    circulation: { aisleX: hall.aisleX, from: hall.from, to: hall.to },
    floorTreatments: { [level]: {
      ...(palette ? { palette: { ...palette } } : {}),
      ...(seibu ? seibuFixtures(level) : parco ? fixtures(main, level) : {}),
      display: "categories", finish: "retail-tile", directory: "framed", replaceStock: true, features,
    } },
    entrances: [],
  });
}
