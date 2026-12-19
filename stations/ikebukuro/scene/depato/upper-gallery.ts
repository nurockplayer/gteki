// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Upper-floor exhibit halls (2026-12-17 JST): one standalone illustrated room per complete, single guide row of LUMINE
// 2F–10F and Esola 2F–8F, inside the conservative PLATEAU-derived interior shells below (renderer x east, z south, m).
// Elevation is the preview 1F plus 4.5 m per storey, illustrated rather than surveyed. There is no door, flight, lift,
// graph node or bundle change (never `depatoBundle`), so nothing here is routable. Bays are authored preview positions:
// one 4 m frontage per listing, in guide order, styled by its listed category; listings beyond the bays stay directory-only.
import floorData from "../../data/depato-floors.json";
import { depatoLayout, readDepatoFloors, type DepatoInput, type DepatoLayout, type PlanPoint } from "./layout.ts";
import { ikebukuroDepatoLayouts } from "./pilot.ts";

type Treatment = NonNullable<DepatoInput["floorTreatments"]>[string];
type Display = NonNullable<Treatment["features"][number]["display"]>;
// A line of bays sharing a back line, fronts facing ±x; z lists bay centres in fill priority.
type Run = { back: number; facing: 1 | -1; z: readonly number[] };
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
// The three Esola shells share their west part; one facing pair there fits all of them and every listing (≤ 6).
const esola = (shell: Hall["shell"]): Hall => ({ shell, aisleX: -156.15, from: -10.945, to: 0.85, runs: [
  { back: -160, facing: 1, z: [-5.3, -9.4, -1.2] }, { back: -152.3, facing: -1, z: [-5.3, -9.4, -1.2] },
] });
const floors = (halls: [string[], Hall][]) => new Map(halls.flatMap(([levels, hall]) => levels.map(level => [level, hall] as const)));
const HALLS: ReadonlyMap<string, ReadonlyMap<string, Hall>> = new Map([
  ["lumine-ikebukuro", floors([[["2F", "3F", "4F", "5F", "6F", "7F", "8F"], LOWER], [["9F", "10F"], UPPER]])],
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
// Boutique and accessory portals reach 1.57 m behind the bay point; showcases and counters 0.55 m.
const rear = (display: Display) => display === "fashion" || display === "accessories" ? 1.57 : 0.55;

let bases: DepatoLayout[] | undefined;

/** The standalone exhibit plan for one upper guide floor, or null unless it is a candidate backed by exactly one complete row. */
export function upperGalleryPlan(storeId: string, level: string): DepatoLayout | null {
  const hall = HALLS.get(storeId)?.get(level);
  if (!hall) return null;
  let stores: ReturnType<typeof readDepatoFloors>;
  try { stores = readDepatoFloors(floorData).filter(s => s.id === storeId); } catch { return null; }
  const rows = stores.length === 1 ? stores[0]!.floors.filter(f => f.level === level) : [];
  const base = (bases ??= ikebukuroDepatoLayouts()).filter(l => l.input.store.id === storeId);
  if (rows.length !== 1 || base.length !== 1 || rows[0]!.tenant_coverage !== "complete" || !rows[0]!.tenants.length) return null;
  const { floors: _, ...store } = structuredClone(stores[0]!), row = structuredClone(rows[0]!), { input } = base[0]!;
  const slots = hall.runs.flatMap((run, r) => run.z.map((z, k) => ({ run, z, k, r }))).sort((a, b) => a.k - b.k || a.r - b.r);
  const features = row.tenants.slice(0, slots.length).map((tenant, listing) => {
    const { run: { back, facing }, z } = slots[listing]!, display = displayOf(tenant.category ?? "", row.category);
    return { point: [back + facing * rear(display), z] as PlanPoint, listing, facing, display };
  });
  const palette = input.floorTreatments?.["1F"]?.palette ?? input.palette;
  return depatoLayout({
    store: { ...store, floors: [row] },
    footprint: hall.shell.map(([x, z]): PlanPoint => [x, z]),
    poiId: input.poiId, sourceId: input.sourceId,
    elevations: { "1F": base[0]!.height("1F") },
    circulation: { aisleX: hall.aisleX, from: hall.from, to: hall.to },
    floorTreatments: { [level]: {
      ...(palette ? { palette: { ...palette } } : {}),
      display: "categories", finish: "retail-tile", directory: "framed", replaceStock: true, features,
    } },
    entrances: [],
  });
}
