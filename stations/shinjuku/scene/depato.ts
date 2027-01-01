// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Edge, Node, Poi, Source, StationBundle } from "@gteki/schema";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { Object3D, Vector3 } from "three";
import { cutRegions, disposePortalCuts, type CutRegion, type PortalCutResources } from "../../../apps/web/src/explorer/portalCut.ts";
import { EXPLORER_SOUTH, HALL, LOBBY, S, SOUTH, Y } from "../../../apps/web/src/grand/plan.ts";
import { depatoBundle, depatoLayout, readDepatoFloors, type DepatoInput, type DepatoLayout, type PlanPoint } from "../../ikebukuro/scene/depato/layout.ts";
import { buildDepatoInterior } from "../../ikebukuro/scene/depato/interior.ts";
import floorData from "../data/depato-floors.json";
import rollout from "../data/depato-rollout.json";
import { buildKeioArrival } from "./keio-arrival.ts";
import { stableHypot } from "./stable-hypot.ts";

// PLATEAU roof parapets in renderer metres. The preview decks clear the parapet caps.
const isetanRoofs = new Map([["isetan-shinjuku-main", 32.22], ["isetan-shinjuku-mens", 39.32]]);
const fullStores = new Set(["takashimaya-shinjuku", "shinjuku-marui-main", "shinjuku-marui-annex"]);
const lumineStores = new Set(["lumine-1-shinjuku", "lumine-2-shinjuku", "lumine-est-shinjuku", "newoman-shinjuku"]);
/** The JR south hall passes through Lumine 2 at the height of these floors: they end 0.7 m clear of the hall and its paid concourse. */
const southHallFloors = new Set(["2F", "3F"]);
const besideSouthHall = (footprint: PlanPoint[]) => {
  // The live hall and its paid concourse stand over the west and north of Lumine 2's footprint: keep only the east
  // side beyond the hall's east edge and the street side beyond the paid concourse's wall.
  const uMin = EXPLORER_SOUTH.du + HALL.u1 + 0.7, wMin = SOUTH.w1 + EXPLORER_SOUTH.dw + 0.7;
  const clip = (points: PlanPoint[], value: (p: PlanPoint) => number) => points.flatMap((a, i) => {
    const b = points[(i + 1) % points.length]!, from = value(a), to = value(b), t = from / (from - to);
    const kept: PlanPoint[] = from >= 0 ? [a] : [];
    return from * to < 0 ? [...kept, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as PlanPoint] : kept;
  });
  return clip(clip(footprint, p => S.from(p[0], p[1])[0] - uMin), p => S.from(p[0], p[1])[1] - wMin);
};
/** Lumine Est's B1 ends in a wall south of the JR B1 lobby, which runs through the building at that height. */
const besideJrB1 = (footprint: PlanPoint[]) => {
  const over = ([x, z]: PlanPoint) => LOBBY.w1 + 0.7 - S.from(x, z)[1];
  return footprint.flatMap((a, i) => {
    const b = footprint[(i + 1) % footprint.length]!, from = over(a), to = over(b), t = from / (from - to);
    const kept: PlanPoint[] = from <= 0 ? [a] : [];
    return from * to < 0 ? [...kept, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as PlanPoint] : kept;
  });
};
const estTreatment: DepatoInput["floorTreatments"] = {
  "1F": {
    palette: { accent: "#8a4e48", band: "#dfc6bc", floor: "warm-grey" },
    display: "categories", finish: "retail-tile", directory: "framed", replaceStock: true,
    // The east door meets the cross-aisle between the café and the north fashion run.
    // The facing rows leave a 4.1 m clear aisle. Listing indices follow the sourced 1F directory.
    features: [
      { point: [158.4, -489.5], listing: 0, facing: 1, goods: ["#b9895c", "#e4cc9b", "#8d5942"] },
      { point: [158.4, -485], listing: 1, facing: 1, goods: ["#b76f73", "#c4ad70", "#a5a387"] },
      { point: [158.4, -480.5], listing: 2, facing: 1, goods: ["#694438", "#99765a", "#bf9b71"] },
      { point: [158.4, -494], listing: 3, facing: 1, goods: ["#777e91", "#c2a081", "#696451"] },
      { point: [158.4, -476], listing: 4, facing: 1, goods: ["#6f6b63", "#cebea6", "#9c7868"] },
      { point: [163.6, -467.6], listing: 5, facing: -1, goods: ["#a57f59", "#d1b38b", "#7a6455"] },
      { point: [163.6, -480.5], listing: 6, facing: -1, goods: ["#536580", "#9299a1", "#d6b699"] },
      { point: [163.6, -485], listing: 7, facing: -1, display: "accessories", goods: ["#aa8567", "#c1ad83", "#77665b"] },
      { point: [163.6, -489.5], listing: 8, facing: -1, goods: ["#9c7059", "#647569", "#ba9b6f"] },
      { point: [163.6, -476], listing: 9, facing: -1, goods: ["#af7f96", "#dbc5bc", "#776180"] },
      { point: [158.4, -467.6], listing: 10, facing: 1, goods: ["#655c5a", "#6f7d90", "#987d65"] },
      { point: [158.4, -463.2], listing: 11, facing: 1, goods: ["#a56a48", "#cead75", "#5d6657"] },
    ],
    figures: [[162.65, -475]],
    seating: [[165, -468.4], [165, -466.3]],
  },
};
// HALC's slot sheet lists every 1F directory row, including both zones of each shared name.
// Match the directory's 4℃ spelling, leaving the sourced order and its original names intact.
const odakyu1F = floorData.slotOrders["odakyu-shinjuku-1F"]
  .map(row => row.name === "４℃" ? { ...row, name: "4℃" } : row);
// Keio 1F combines the 100 directory names in depato-tenants/keio-shinjuku.tsv
// with 13 older labels. Reconcile just these nine pairs, and only when
// the directory row is present. https://www.keionet.com/info/shinjuku/floor/01.html
// (checked 2026-12-17 JST) prints SABON（サボン） and エスト, and spells
// the name in shoe block 6 ボンステップ. The four other labels remain in the
// 104-entry preview: レインシューズ, モード・エ・ジャコモ, ベティクラブ
// (no proof of identity with ベティ), and the unmatched legacy ストロバー.
// This is a name reconciliation only. The guide's runs start at a different door.
const keio1FAliases = new Map([
  ["SABON", "サボン"],
  ["ジョー マローン ロンドン", "ジョーマローン ロンドン"],
  ["コスメデコルテ", "コスメデコルテ（コーセー）"],
  ["エスト", "エスト（花王ソフィーナ）"],
  ["ツモリチサト ウォーク", "ツモリチサトウォーク"],
  ["リズ ラフィーネ", "リズラフィーネ"],
  ["H.P.S.", "H.P.S"],
  ["ポンステップ", "ボンステップ"],
  ["フィール ア フィール", "フィールアフィール"],
]);
// Bay indices follow each floor treatment's authored features, in travel order from the run's entry.
const arrivalSlotOrders: Record<string, NonNullable<DepatoInput["slotOrders"]>> = {
  "lumine-est-shinjuku": {
    "1F": {
      rows: floorData.slotOrders["lumine-est-shinjuku-1F"],
      runs: {
        "south-landing-northbound-left": { side: "left", bays: [11, 10, 4, 2, 1, 0, 3] },
        "south-landing-northbound-right": { side: "right", bays: [5, 9, 6, 7, 8] },
      },
    },
  },
  "lumine-1-shinjuku": {
    "1F": {
      rows: floorData.slotOrders["lumine-1-shinjuku-1F"],
      runs: {
        "keio-new-line-lobby-right": { side: "right", bays: [0] },
        "keio-new-line-aisle-right": { side: "right", bays: [4, 1] },
        "keio-new-line-aisle-left": { side: "left", bays: [5] },
        "main-entry-left": { side: "left", bays: [2] },
        "keio-line-passage-right": { side: "right", bays: [6] },
      },
    },
  },
  // Both west-store guides start at 正面入口 (depato-tenants/SOURCES.md). Only HALC's
  // preview models that approach. Keio's door is the south entrance by the lift.
  "odakyu-shinjuku": {
    "1F": {
      // The seven rear-right names have a relative order but no complete row here (max five).
      // Withhold the whole run in this preview alongside the guide's unordered listings.
      withholdGaps: true,
      rows: odakyu1F.map(row => row.run === "rear-boutiques-right"
        ? { ...row, run: "GAP", side: "", ordinal: 0 } : row),
      // Existing preview bays only. From the angled south door travel is towards -Z,
      // so the left-hand counters face +X. Test side against the actual inward vector.
      runs: {
        "front-boutiques-left": { side: "left", at: [[-62.3, -599.6], [-62.3, -606.6]] },
        "front-boutiques-right": { side: "right", at: [[-37.7, -599.6], [-37.7, -606.6], [-37.7, -613.6]] },
        "main-entry-accessories-right": { side: "right", at: [
          [-33.7, -592.6], [-33.7, -599.6], [-33.7, -606.6], [-33.7, -613.6], [-33.7, -620.6],
        ] },
        "inner-watch-left": { side: "left", at: [[-74.3, -606.6], [-74.3, -613.6]] },
        "rear-boutiques-left": { side: "left", at: [[-62.3, -620.6], [-62.3, -627.6]] },
      },
    },
  },
};
const entrancePublishers = new Map([
  ["www.keionet.com", "株式会社京王百貨店"],
  ["www.lumine.ne.jp", "株式会社ルミネ"],
  ["www.newoman.jp", "株式会社ルミネ"],
  ["www.takashimaya.co.jp", "株式会社高島屋"],
  ["www.odakyu-dept.co.jp", "株式会社小田急百貨店"],
  ["www.mistore.jp", "株式会社三越伊勢丹ホールディングス"],
  ["www.0101.co.jp", "株式会社丸井"],
]);
const floorStores = readDepatoFloors(floorData);
const newomanTreatments: DepatoInput["floorTreatments"] = {
  "1F": {
    palette: {
      accent: "#526a65",
      band: "#c7d6d0",
      floor: "newoman-tile",
    },
    display: "categories", finish: "retail-tile", directory: "framed", replaceStock: true,
    // The east door opens between the coffee counter and the stair approach.
    // The two gallery runs leave the south turn and the west stair bypass clear.
    features: [
      { point: [260.7, -194], facing: -1, listing: 0, display: "dining", goods: ["#ad7c53", "#d6ae7a", "#d7c0a3"] }, // PUPA
      { point: [253.2, -208], facing: 1, listing: 1, display: "food", goods: ["#a06f47", "#cc985d", "#d6b484"] }, // LE PAIN
      { point: [260.7, -188.8], facing: -1, listing: 2, display: "dining", goods: ["#a68b75", "#c0a79a", "#d9c9b8"] }, // LE CAFÉ
      { point: [253.2, -184.4], facing: 1, listing: 3, display: "food", goods: ["#768463", "#a0ac7b", "#b6a385"] }, // THE MATCHA TOKYO
      { point: [253.2, -203.4], facing: 1, listing: 4, display: "dining", goods: ["#b4c2c6", "#d7d0c4", "#9e806a"] }, // Blue Bottle Coffee
      { point: [237.3, -200], facing: 1, listing: 5, display: "food", goods: ["#a57554", "#b6a16f", "#b2a597"] }, // AKOMEYA TOKYO
      { point: [253.2, -189.2], facing: 1, listing: 6, display: "beauty" }, // LE LABO
      { point: [237.3, -190], facing: 1, listing: 7, goods: ["#6e8c83", "#a17f66", "#d8c5a8"] }, // CABaN
      { point: [253.2, -194.1], facing: 1, listing: 8, display: "beauty" }, // OFFICINE UNIVERSELLE BULY
      { point: [237.3, -195], facing: 1, listing: 9, display: "beauty" }, // Aēsop
      { point: [260.7, -180.2], facing: -1, listing: 10, goods: ["#a78f9c", "#ddd0c1", "#737d8b"] }, // BACCA
      { point: [237.3, -184.8], facing: 1, listing: 11, goods: ["#967760", "#a78d76", "#6c7a80"] }, // SUPER a MARKET
    ],
    seating: [[257.4, -202.4], [257.8, -195.4], [257.8, -191.3], [257.8, -187.1], [255.3, -178.1]],
  },
};
const lumine1Treatments: DepatoInput["floorTreatments"] = {
  "1F": {
    palette: { accent: "#526879", band: "#d3dce0", floor: "warm-grey" },
    display: "categories", finish: "retail-tile", directory: "framed", replaceStock: true,
    // Shop 4 flanks the sourced west door. Leave the cross-aisle straight to the stair bypass.
    features: [
      { point: [-26.5, -263], listing: 0, facing: -1, goods: ["#916447", "#c29c72", "#754f3d"] }, // 猿田彦珈琲
      { point: [-16, -264.8], listing: 1, facing: -1, display: "accessories", goods: ["#a69978", "#747a81", "#a88267"] }, // HIROB
      { point: [-28, -248.5], listing: 2, facing: 1, goods: ["#566352", "#7f765b", "#55575a"] }, // Barbour
      { point: [-27, -255.1], listing: 3, facing: -1, display: "beauty" }, // The PERFUME OIL FACTORY
      { point: [-8.8, -249.3], listing: 4, facing: -1, display: "fashion", goods: ["#6c7b91", "#586779", "#81746b"] }, // TOMORROWLAND
      { point: [-28, -242.6], listing: 5, facing: 1, display: "fashion", goods: ["#8b685a", "#626975", "#aa9a7c"] }, // UNITED ARROWS
      { point: [-13, -258.5], listing: 6, facing: -1, display: "food", goods: ["#b48151", "#d6ad77", "#8c5d3e"] }, // TruffleBAKERY
    ],
    tables: [[-9.15, -249.3]],
    seating: [[-26.5, -266.5]],
  },
};
// https://www.keionet.com/info/shinjuku/floor/01.html (2026-12-17 JST): entering 南側入口,
// the cosmetics block is on the left and 婦人靴 ⑥ on the right. Only block membership
// is known. GAP stays unordered, and 正面入口 ordinals do not apply to this door.
const keioSouthBeauty = new Set(["クリニーク", "ラ・メール", "ハーバー", "コスメデコルテ（コーセー）",
  "エスト（花王ソフィーナ）", "ポーラ", "エステダム", "カネボウ", "ラ・プレリー", "ボビイ ブラウン"]);
const keioShoes6 = new Set(["アカイシ", "アトリエ", "H.P.S", "MBT", "コンフォートクリニック",
  "ペダラ", "アシックス", "ボンステップ", "楽歩堂", "フィールアフィール"]);
function keioTreatments(floors: DepatoInput["store"]["floors"], [x, z]: PlanPoint,
  [east, south]: PlanPoint, bypassX: number): DepatoInput["floorTreatments"] {
  const tenants = floors.find(f => f.level === "1F")!.tenants;
  const grouped = new Set(floorData.slotOrders["keio-shinjuku-1階"].filter(r => r.run === "GAP").map(r => r.name));
  return {
    "1F": {
      palette: { accent: "#755163", band: "#efe3d8", floor: "warm-grey" },
      display: "islands", finish: "retail-tile", features: [],
      islandOrder(bays, listings) {
        // The first two banks, both faces, up to the stair bypass. The 9 m display
        // window either side is illustrative, as is each shop's position in its block.
        const near = bays.map((bay, i) => ({
          i, x: bay.x, facing: bay.facing,
          depth: (bay.x - x) * east + (bay.z - z) * south,
          across: (bay.z - z) * east - (bay.x - x) * south,
        })).filter(b => b.depth > 0 && b.x < bypassX && Math.abs(b.across) < 9)
          .sort((a, b) => a.facing - b.facing || Math.abs(a.across) - Math.abs(b.across));
        const result = [...listings];
        for (const side of [-1, 1]) {
          const block = side < 0 ? keioSouthBeauty : keioShoes6;
          const category = side < 0 ? /^化粧品|^香水/u : /^婦人靴/u;
          const stock = listings.filter(i => grouped.has(tenants[i]!.ja) && category.test(tenants[i]!.category ?? ""))
            .sort((a, b) => Number(block.has(tenants[b]!.ja)) - Number(block.has(tenants[a]!.ja)));
          // Swap the listing, so its pick target, sign and goods always travel together.
          near.filter(b => b.across * side > 0).forEach(({ i }, k) => {
            const listing = stock[k];
            if (listing === undefined) return;
            const old = result.indexOf(listing);
            result[old] = result[i]!;
            result[i] = listing;
          });
        }
        return result;
      },
    },
  };
}
export const layouts = rollout.stores.map(row => {
  const store = floorStores.find(s => s.id === row.id)!;
  const roof = isetanRoofs.get(row.id);
  const fullStore = fullStores.has(row.id);
  const odakyuOrKeio = row.id === "odakyu-shinjuku" || row.id === "keio-shinjuku";
  const [doorX, doorZ] = row.entrance.point as PlanPoint;
  const [inwardX, inwardZ] = row.entrance.inward as PlanPoint;
  const street = row.entrance.elevation;
  const elevations: Record<string, number> = { "1F": street, ...(roof === undefined ? {} : { RF: roof }) };
  let floors = fullStore || odakyuOrKeio || roof !== undefined ? store.floors : store.floors.filter(f => f.level === "1F" || f.level === "B1");
  const paidListings: Record<string, number> = {};
  if (lumineStores.has(row.id)) {
    floors = store.floors.filter((f, i, rows) => rows.findIndex(other => other.level === f.level) === i);
    if (row.id === "newoman-shinjuku") {
      // The three station areas are directory entries on 2F, including the paid-side listing.
      floors = floors.map(f => {
        if (f.level !== "2F") return f;
        const sections = store.floors.filter(other => other.level === f.level);
        const paid = sections.find(section => section.label.en === "Inside ticket gates")!;
        paidListings[f.level] = paid.tenants.length;
        return { ...f,
          label: { ja: sections.map(s => s.label.ja).join(" / "), en: sections.map(s => s.label.en).join(" / ") },
          tenants: [...sections.filter(s => s !== paid), paid].flatMap(s =>
            s.tenants.map(tenant => ({ ...tenant, zone_text: tenant.zone_text ?? s.label.en }))),
        };
      });
      // Both mezzanine flights need headroom above their lower runs.
      elevations.M2 = elevations["1F"]! + 3.2;
      for (let n = 2; n <= 7; n++) elevations[`${n}F`] = elevations.M2 + 3.2 + (n - 2) * 4.5;
    }
    if (row.id === "lumine-1-shinjuku" || row.id === "lumine-est-shinjuku") elevations.R = elevations["1F"]! + 36;
  }
  // Allow headroom beneath stacked escalators at the authored mezzanines.
  const mezzanineRise = 3.2;
  if (row.id === "odakyu-shinjuku") {
    // The legacy import also contains a second spelling of フランク ミュラー and the two
    // halves of ゴールディ アッシュ・ペー・フランス. Keep only the directory's distinct entries.
    floors = floors.map(f => f.level !== "1F" ? f : {
      ...f, tenants: f.tenants.filter(t => odakyu1F.some(row => row.name === t.ja)),
    });
    elevations.MB3 = street - 9 - mezzanineRise;
    elevations.B3 = elevations.MB3 - mezzanineRise;
    elevations.M2F = street + mezzanineRise;
    for (let n = 2; n <= 8; n++) elevations[`${n}F`] = street + 2 * mezzanineRise + (n - 2) * 4.5;
    elevations.RF = elevations["8F"]! + 4.5;
  } else if (row.id === "keio-shinjuku") {
    floors = floors.map(f => {
      if (f.level !== "1F") return f;
      const names = new Set(f.tenants.map(t => t.ja));
      const tenants = f.tenants.filter(t => {
        const canonical = keio1FAliases.get(t.ja);
        return !canonical || !names.has(canonical);
      }).map(t => {
        // The importer already matched SK-Ⅱ by NFKC. Keep the directory spelling.
        if (t.ja === "SK-II" && t.en === "SK-Ⅱ") return { ...t, ja: t.en };
        if (t.ja === "サボン" && t.en === t.ja && names.has("SABON")) return { ...t, en: "SABON" };
        return t;
      });
      return { ...f, tenants };
    });
    elevations.MB = street - mezzanineRise;
    elevations.B1 = elevations.MB - mezzanineRise;
    // Keep the 8F ceiling below the lowest PLATEAU roof surface at 32.96 m.
    for (let n = 2; n <= 8; n++) elevations[`${n}F`] = street + (n - 1) * 4.1;
    elevations.RF = street + 36;
  } else if (row.id === "shinjuku-marui-main") {
    // Fit the public floors below the PLATEAU roof deck.
    Object.assign(elevations, Object.fromEntries(store.floors
      .filter(f => f.order >= 2 && f.level !== "RF")
      .map(f => [f.level, row.entrance.elevation + (f.order - 1) * 4.25])), { RF: 34.4 });
  }
  const layout: DepatoLayout = depatoLayout({
    store: { ...store, floors },
    footprint: row.footprint as PlanPoint[],
    poiId: row.poiId,
    sourceId: row.sourceTile,
    elevations,
    circulation: row.circulation,
    paidListings,
    slotOrders: arrivalSlotOrders[row.id],
    ...(row.id === "newoman-shinjuku" ? { floorTreatments: newomanTreatments } : {}),
    ...(row.id === "lumine-1-shinjuku" ? { floorTreatments: lumine1Treatments } : {}),
    ...(row.id === "lumine-2-shinjuku" ? {
      floorFootprint: (level: string) =>
        southHallFloors.has(level) ? besideSouthHall(row.footprint as PlanPoint[]) : row.footprint as PlanPoint[],
      // The hall takes the old escalator bank: the flights stand in the east wing left to 2F and 3F.
      upperBank: { transfer: "1F", x: 101, from: -284, to: -273 },
    } : {}),
    ...(row.id === "lumine-est-shinjuku" ? { floorTreatments: estTreatment } : {}),
    ...(row.id === "lumine-est-shinjuku" ? {
      floorFootprint: (level: string) => level === "B1" ? besideJrB1(row.footprint as PlanPoint[]) : row.footprint as PlanPoint[],
      // B2 to 1F go up in what is left of B1. On 1F they come out in line with the main aisle and join the way in from the door.
      lowerBank: { transfer: "1F", x: 165, from: -459.7, to: -451.9, land: 1.1, crossZ: doorZ + 2 * inwardZ },
    } : {}),
    ...(row.id === "keio-shinjuku" ? { floorTreatments: keioTreatments(floors,
      [doorX, doorZ], [inwardX, inwardZ], row.circulation.aisleX - 4) } : {}),
    ...(fullStore ? { lift: [row.circulation.aisleX - 8, (row.circulation.from + row.circulation.to) / 2] as PlanPoint } : {}),
    entrances: [{ ...row.entrance, point: row.entrance.point as PlanPoint, inward: row.entrance.inward as PlanPoint }],
  });
  // Clear the entry and the cross-aisle joining it to the stair bypass.
  const insideX = doorX + 4 * inwardX;
  const crossAisleZ = doorZ + 4 * inwardZ;
  const bypassX = layout.aisleX - 4;
  const crossAisleLeft = Math.min(insideX, bypassX) - 0.9;
  const crossAisleRight = Math.max(insideX, bypassX) + 0.9;
  layout.counters = layout.counters.filter(([x, z]) => {
    if (layout.input.lift) {
      const [liftX, liftZ] = layout.input.lift;
      const atDirectory = Math.abs(x - (bypassX - 2)) < 1 &&
        [layout.stair.from - 2, layout.stair.to + 2].some(stop => Math.abs(z - stop) < 4);
      if (Math.abs(x - bypassX) < 1.25 ||
        atDirectory || (x > liftX - 1.8 && x < bypassX && Math.abs(z - liftZ) < 4)) return false;
    }
    const depth = (x - doorX) * inwardX + (z - doorZ) * inwardZ;
    const across = (z - doorZ) * inwardX - (x - doorX) * inwardZ;
    const entryWidth = row.id === "shinjuku-marui-main" ? 4 : 2;
    const onEntry = depth > 0 && depth < 8 && Math.abs(across) < entryWidth;
    const onCrossAisle = x > crossAisleLeft && x < crossAisleRight && Math.abs(z - crossAisleZ) < 2.4;
    return !onEntry && !onCrossAisle;
  });
  return layout;
});

function approachIds(row: typeof rollout.stores[number]) {
  const { waypoints, detachedDoorApproach } = row.streetApproach;
  return waypoints.map((_, i) => i < waypoints.length - 1 ? `depato-${row.id}-approach-${i}`
    : detachedDoorApproach ? `depato-${row.id}-modeled-end` : row.entrance.outsideNode);
}

const SOUTH_HALL_FLOOR = {
  id: "shinjuku-south-hall", operatorId: "public", sourceLabels: [], ordinal: null, intermediate: false,
  elevationM: null, elevationSource: "unknown" as const, renderElevationM: Y.south,
  displayNames: [{ lang: "ja", text: "南口ホール" }, { lang: "en", text: "South Gate Hall" }],
};

/** The Explorer's hall and the deck outside it stand at Y.south. Give them nodes at that height so the shared floor rule names the hall or the street, not the Lumine 2 3F bank east of them. */
function withSouthFloor(bundle: StationBundle): StationBundle {
  const F = EXPLORER_SOUTH.frame;
  const place = (id: string, floorId: string, side: Node["inOut"], u: number, w: number): Node => {
    const [x, z] = F.to(u, w);
    return { id, floorId, position: { x, y: -z, z: Y.south }, kind: "junction", inOut: side, sourceRefs: [] };
  };
  const street = [5, 20, 35, 50, 65].flatMap(u => [166, 178, 190].map(w => place(`street-preview-${u}-${w}`, "toei-nwd-0", "outside", u, w)));
  const inside = [10, 25, 40].flatMap(u => [122, 136, 148].map(w => place(`south-hall-preview-${u}-${w}`, SOUTH_HALL_FLOOR.id, "inside", u, w)));
  return { ...bundle, floors: [...bundle.floors, SOUTH_HALL_FLOOR], nodes: [...bundle.nodes, ...inside, ...street] };
}

export function depatoPreviewBundle(bundle: StationBundle): StationBundle {
  const preview = rollout.stores.reduce((current, row, index) => {
    const exit = current.nodes.find(n => n.id === row.streetApproach.exitNode)!;
    const ids = approachIds(row);
    const streetNode = (id: string, [x, y, z]: number[]): Node => ({
      id, floorId: exit.floorId, position: { x: x!, y: -z!, z: y! },
      kind: "junction", inOut: "outside", sourceRefs: [],
    });
    const { waypoints, detachedDoorApproach } = row.streetApproach;
    const approach = waypoints.map((point, i) => streetNode(ids[i]!, point));
    const detached = detachedDoorApproach ? [streetNode(row.entrance.outsideNode, detachedDoorApproach)] : [];
    const route = [{ ...exit, position: { ...exit.position, z: exit.renderZ ?? exit.position.z } }, ...approach];
    const evidence = { sourceIds: [row.sourceTile], checkedDate: row.entrance.checkedAt.slice(0, 10),
      method: "Authored preview walk at modeled street grade, fitted to PLATEAU context" };
    const edges = approach.map((to, i): Edge => {
      const from = route[i]!;
      const a = from.position, b = to.position;
      return { id: `${from.id}__${to.id}`, from: from.id, to: to.id, direction: "both", mode: "walk",
        lengthM: stableHypot(b.x - a.x, b.y - a.y, b.z! - a.z!), geometry: [a, b],
        paid: false, crossesFareBoundary: false, wheelchair: null, steps: false, hours: null,
        closed: false, verification: "verified", geometryEvidence: evidence, accessEvidence: { ...evidence, sourceIds: [] } };
    });
    const withInterior = depatoBundle({
      ...current, nodes: [...current.nodes, ...approach, ...detached], edges: [...current.edges, ...edges],
    }, layouts[index]!);
    const door = withInterior.nodes.find(n => n.id === `depato-${row.id}-1F-door0`)!;
    const streetEdgeCount = current.edges.length + edges.length;
    const url = row.entrance.source;
    const registered = current.sources.find(source => source.url === url || source.downloadUrls?.includes(url));
    const publisher = url ? entrancePublishers.get(new URL(url).hostname) : undefined;
    const title = `${layouts[index]!.input.store.name.ja} 1F 入口`;
    const entranceSource: Source | undefined = registered ?? (publisher ? {
      id: `depato-${row.id}-1f-entrance`, title, publisher, url,
      license: null, rights: "REFERENCE_ONLY", usage: "facts-only",
      decision: { url: "https://github.com/nurockplayer/gteki/issues/1596#issuecomment-7378799742", date: "2026-12-03" },
      attribution: `${publisher} — ${title} (public entrance fact only)`,
      modified: false, retrievedAt: null, datasetDate: evidence.checkedDate,
      notes: "Date of the public entrance observation recorded in the rollout.",
    } : undefined);
    const sources = entranceSource && !registered ? [...current.sources, entranceSource] : current.sources;
    const doorAccess = entranceSource?.datasetDate
      ? { sourceIds: [entranceSource.id], checkedDate: evidence.checkedDate, method: url } : null;
    const goal = detachedDoorApproach ? approach.at(-1)! : door;
    const dx = door.position.x - goal.position.x, dy = door.position.y - goal.position.y;
    const octant = (Math.round(Math.atan2(dx, dy) / (Math.PI / 4)) + 8) % 8;
    const distance = Math.round(stableHypot(dx, dy));
    const ja = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"][octant];
    const en = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][octant];
    return { ...withInterior, sources, edges: withInterior.edges.map((edge, i): Edge => {
      if (i < streetEdgeCount) return edge;
      const accessEvidence = edge.from === row.entrance.outsideNode && edge.to === door.id ? doorAccess : null;
      return { ...edge, verification: accessEvidence ? "verified" : "geometry_only", accessEvidence,
        attributes: { ...edge.attributes, deferredScene: true } };
    }), pois: withInterior.pois.map((p): Poi => p.id === row.poiId
      ? { ...p, floorId: goal.floorId, displayPosition: { ...door.position, z: row.entrance.elevation + 1.3 },
        connectorNodeIds: [goal.id], ...(detachedDoorApproach ? { notes: [...p.notes ?? [],
          { at: "modeled_end", lang: "ja", text: `入口は${ja} 約${distance}m（未整備区間）` },
          { at: "modeled_end", lang: "en", text: `Entrance about ${distance} m ${en} (unmodeled section)` },
        ] } : {}) } : p) };
  }, bundle);
  return withSouthFloor(preview);
}

/** Live preview and standalone inspection use the same 1F group. The shared interior drops its
 * visual groups on departure and recreates them on return; release the matching signage with them. */
export function buildShinjukuInterior(...args: Parameters<typeof buildDepatoInterior>) {
  const interior = buildDepatoInterior(...args);
  const [ctx, layout] = args;
  if (layout.input.store.id !== "keio-shinjuku") return interior;
  const ceiling = interior.root.userData.astraDepato.levels.find((l: { level: string }) => l.level === "1F").clear;
  let firstFloor: Object3D | undefined, arrival: ReturnType<typeof buildKeioArrival> | undefined;
  function release() {
    arrival?.dispose();
    arrival = undefined;
    firstFloor = undefined;
  }
  return {
    ...interior,
    update(...step: Parameters<typeof interior.update>) {
      interior.update(...step);
      if (!interior.root.children.length) { release(); return; }
      // The retail apron belongs to the active floor, unlike the shell which also shows adjacent floors.
      firstFloor ??= interior.root.getObjectByName("retail-apron-1F")?.parent ?? undefined;
      if (firstFloor?.visible && !arrival) {
        arrival = buildKeioArrival(ctx, layout, ceiling);
        firstFloor.add(arrival.root);
      }
    },
    dispose() { release(); interior.dispose(); },
  };
}

export function attachDepatoPreview(ctx: SceneContext, scene: StationScene): StationScene {
  const { THREE } = ctx;
  const resources: PortalCutResources = {
    geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [],
  };
  const pavementMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, visible: false });
  const facadeCuts = new Map<Object3D, CutRegion[]>();
  const facades = rollout.stores.map(row => scene.root.getObjectByName(`department-store:${row.buildingId}`)!);
  const pavement = rollout.stores.map((row, index) => {
    const exit = ctx.bundle.nodes.find(n => n.id === row.streetApproach.exitNode)!;
    const start = new THREE.Vector3(exit.position.x, exit.renderZ ?? exit.position.z!, -exit.position.y);
    const points = [start, ...row.streetApproach.waypoints.map(([x, y, z]) => new THREE.Vector3(x, y, z))];
    start.addScaledVector(start.clone().sub(points[1]!).setY(0).normalize(), 0.35);
    const end = points.at(-1)!;
    end.addScaledVector(end.clone().sub(points.at(-2)!).setY(0).normalize(), 0.35);
    const strip = points.map((point, i) => {
      // Bisect the turn so a long leg cannot flip the strip across a short one.
      const incoming = point.clone().sub(points[Math.max(i - 1, 0)]!).setY(0).normalize();
      const outgoing = points[Math.min(i + 1, points.length - 1)]!.clone().sub(point).setY(0).normalize();
      const direction = incoming.add(outgoing);
      const side = new THREE.Vector3(direction.z, 0, -direction.x).normalize().multiplyScalar(1.8);
      return [point.clone().add(side), point.clone().sub(side)] as const;
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(strip.slice(1).flatMap(([c, d], i) => {
      const [a, b] = strip[i]!;
      return [a, b, c, b, d, c].flatMap(p => p.toArray());
    }), 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, pavementMaterial);
    mesh.name = `depato-${row.id}-street-support`;
    mesh.userData.gteki_role = "walkable";
    const building = facades[index]!;
    const [x, z] = row.entrance.point, [nx, nz] = row.entrance.inward;
    const y = row.entrance.elevation;
    const across = (p: Vector3) => (p.x - x!) * -nz! + (p.z - z!) * nx!;
    const depth = (p: Vector3) => (p.x - x!) * nx! + (p.z - z!) * nz!;
    const region: CutRegion = {
      key: row, clip: null, accepts: normal => Math.abs(normal.y) < 0.1,
      bounds: new THREE.Box3(new THREE.Vector3(x! - 2.6, y - 0.08, z! - 2.6),
        new THREE.Vector3(x! + 2.6, y + 2.8, z! + 2.6)),
      planes: [
        p => 2 - across(p), p => 2 + across(p),
        p => 0.6 - depth(p), p => 0.6 + depth(p),
        p => p.y - y + 0.08,
        p => y + 2.8 - p.y,
      ],
    };
    const regions = facadeCuts.get(building) ?? [];
    regions.push(region);
    if (isetanRoofs.has(row.id) || row.id === "odakyu-shinjuku" || row.id === "keio-shinjuku") {
      const layout = layouts[index]!;
      const roofIndex = layout.floors.findIndex(floor => floor.category === "rooftop");
      const roof = layout.floors[roofIndex]!;
      const lower = layout.floors[roofIndex - 1]!;
      const { x: aisle, from, to, width } = layout.stair;
      // The desktop and phone follow cameras trail either flight beyond the well ends.
      const min = new THREE.Vector3(aisle - width / 2, layout.height(lower.level) - 1, from - 3.8);
      const max = new THREE.Vector3(aisle + width / 2, layout.height(roof.level) + 3, to + 3.8);
      regions.push({
        key: roof, clip: null, accepts: normal => Math.abs(normal.y) > 0.5,
        bounds: new THREE.Box3(min, max),
        planes: [
          p => p.x - min.x, p => max.x - p.x,
          p => p.y - min.y, p => max.y - p.y,
          p => p.z - min.z, p => max.z - p.z,
        ],
      });
    }
    if (row.id === "shinjuku-marui-main") {
      regions.push({
        key: {}, clip: null, accepts: () => true,
        bounds: new THREE.Box3(new THREE.Vector3(x! - 20, y, z! - 20), new THREE.Vector3(x! + 20, y + 5, z! + 20)),
        planes: [p => 14 - across(p), p => 14 + across(p), p => depth(p) - 0.2,
          p => 16 - depth(p), p => p.y - y, p => y + 5 - p.y],
      });
    }
    facadeCuts.set(building, regions);
    return mesh;
  });
  for (const [building, regions] of facadeCuts) cutRegions(building, regions, resources);
  scene.root.add(...pavement);
  // The NEWoMan well already has guards. A generated cross-rail closes the stacked mezzanine flights.
  const railEdges = ctx.bundle.edges.filter(e => e.mode === "escalator" && e.id.startsWith("depato-newoman-shinjuku-"));
  scene.root.userData.modelledStairwellRailEdges = [
    ...(scene.root.userData.modelledStairwellRailEdges ?? []),
    ...railEdges.map(e => e.id),
  ];

  const interiors = new Map<number, ReturnType<typeof buildDepatoInterior>>();
  const pending = new Set(layouts.keys());
  // Open the view through the door at the kit's own approach range.
  const previewRange = 40;
  let avatar: { x: number; y: number; z: number } | null = null;
  let disposed = false;
  async function mount(i: number) {
    const layout = layouts[i]!;
    await document.fonts.load('600 32px "GTEki Sign JP"', [
      layout.input.store.name.ja, layout.input.store.name.en,
      ...layout.floors.flatMap(f => [f.label.ja, f.label.en, ...f.tenants.flatMap(t => [t.ja, t.en])]),
    ].join(""));
    if (disposed) return;
    const interior = buildShinjukuInterior(ctx, layout, scene.generatedMeshEnvMap);
    interior.setAvatar(avatar);
    interiors.set(i, interior);
    // The interiors stream their visuals, but these detached, station-space proxies
    // never move. Keep each store's floors, counters and blockers together for rays.
    for (const mesh of [...interior.walkable, ...interior.colliders, ...interior.cameraBlockers]) {
      if (!mesh.parent) mesh.userData.gtekiStaticStore = interior.root.id;
    }
    scene.root.add(interior.root, interior.connectorRoot);
    interior.root.updateWorldMatrix(true, true);
    interior.connectorRoot.updateWorldMatrix(true, true);
    ctx.mountChunk?.(interior);
  }
  return {
    ...scene,
    walkable: [...scene.walkable, ...pavement],
    insideIllustrativeInterior(position) {
      for (const interior of interiors.values()) if (interior.occupies(position)) return true;
      return false;
    },
    approach(position) {
      scene.approach?.(position);
      for (const i of pending) {
        const { point: [x, z], elevation } = rollout.stores[i]!.entrance;
        if (stableHypot(position.x - x!, position.y - elevation, position.z - z!) >= previewRange) continue;
        pending.delete(i);
        void mount(i);
      }
    },
    setCameraFocus(...args) {
      scene.setCameraFocus?.(...args);
      avatar = args[3] ?? null;
      interiors.forEach(i => i.setAvatar(avatar));
    },
    update(dt, elapsed, camera) {
      scene.update?.(dt, elapsed, camera);
      if (!camera || !interiors.size) return;
      const p = avatar ?? camera.position;
      const distances = layouts.map((l, n) => {
        if (!interiors.has(n)) return Infinity;
        const facade = fullStores.has(l.input.store.id) || lumineStores.has(l.input.store.id) ? facades[n] : null;
        const top = facade || isetanRoofs.has(l.input.store.id) || l.input.store.id === "odakyu-shinjuku" || l.input.store.id === "keio-shinjuku" ? l.floors.at(-1)!.level : "1F";
        const inside = l.plateAt(p.y).contains([p.x, p.z]) && p.y >= Math.min(l.height("B1"), l.height(l.floors[0]!.level)) - 1 && p.y <= l.height(top) + 4;
        // Some LOD2 roof/setback faces cross the illustrative upper-floor plates.
        if (facade && !lumineStores.has(l.input.store.id)) facade.visible = !inside || p.y < l.height("1F") + 2;
        return inside ? 0 : stableHypot(p.x - l.input.entrances[0]!.point[0], p.y - l.height("1F"), p.z - l.input.entrances[0]!.point[1]);
      });
      const active = distances.indexOf(Math.min(...distances));
      layouts.forEach((l, n) => {
        if (lumineStores.has(l.input.store.id)) {
          facades[n]!.visible = n !== active || distances[n] !== 0 || p.y <= l.height("1F") + 0.5;
        }
      });
      // Keep the detail loaded for the approach and release it after leaving the storefront.
      interiors.forEach((i, n) => { if (n !== active || distances[n]! >= previewRange) i.update(camera, dt, elapsed, false); });
      if (distances[active]! < previewRange) interiors.get(active)!.update(camera, dt, elapsed);
    },
    dispose() {
      disposed = true;
      disposePortalCuts(resources);
      interiors.forEach(i => i.dispose());
      pavement.forEach(mesh => mesh.geometry.dispose());
      pavementMaterial.dispose();
      scene.dispose();
    },
  };
}
