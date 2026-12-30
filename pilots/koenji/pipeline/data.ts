// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { SCHEMA_VERSION as schema, parseStationFiles, type StationManifestFile, type GraphFile, type PoiFile } from "../../../packages/schema/src/index.ts";
import { contract, PLATEAU, text } from "../../../stations/shared/plateau-city/contract.ts";
import city from "./city.json" with { type: "json" };
import { route, rapidRoute, passage, paths } from "../scene/route.ts";

const stationId = "koenji", operatorId = "jr-east", day = "2026-12-27";
const notes = "gteki-koenji", buildings = "suginami-2025-bldg";
const k = contract({ axisDeg: 0, checked: day, notes, outline: notes, surveyed: { floors: [], source: notes } });
const drawn = k.ev([notes], "Illustrative station plan. No surveyed dimensions, real access evidence or guidance.");
const stops = [
  ["south", "exit", "南口", "South Exit", false],
  ["north", "exit", "北口", "North Exit", false],
  ["gate", "ticket_gate", "改札", "Ticket gates", null],
  ["mezzanine", "other", "中2階 連絡通路", "M2F transfer", true],
  ["local", "platform", "1・2番線 中央・総武線各駅停車", "1–2 Chuo–Sobu Local", true],
  ["rapid", "platform", "3・4番線 中央線快速", "3–4 Chuo Rapid", true],
] as const;
const levels = [
  ["street", "1F 地上", "1F Ground", 0], ["ticket", "1F 改札", "1F Gates", 0], ["m2", "中2階", "M2F", 4],
  ["platforms", "2F ホーム", "2F Islands", 8], ["lower", "改札階段の踊り場", "Hall landing", 1.92],
  ["upper", "ホーム階段の踊り場", "Island landing", 5.92], ["record", "2F レコードショップ", "2F Record shop", 4],
  ["recordStairs", "レコード店階段の踊り場", "Record shop landing", 1.92],
] as const;
const ticketNodes = new Set(["gateSouth", "gateNorth", "wideTurn", "gate", "insideWide", "paid", "hallFoot", "ordinaryTurn", "ordinary", "insideOrdinary"]);
// The minimap draws a level walk only inside one floor, so the passage changes floor on a 1 cm edge, not on a 27 m one.
const [apronSouth, gateSouth, gateNorth, apronNorth] = paths.gateApron;
const withApron = (path: typeof passage) => path.flatMap((p, i) => {
  const step = path[i - 1]?.id + ">" + p.id;
  return step === "south>wideTurn" ? [apronSouth!, gateSouth!, p] : step === "ordinaryTurn>north" ? [gateNorth!, apronNorth!, p]
    : step === "north>ordinaryTurn" ? [apronNorth!, gateNorth!, p] : [p];
});
for (const path of [passage, route, rapidRoute].map(withApron)) for (const [i, p] of path.entries()) {
  const stop = stops.find(([id]) => id === p.id);
  const kind = stop ? stop[1] === "other" ? "junction" : stop[1] : /Head|Foot|Landing/.test(p.id) ? "stair_end" : "junction";
  if (!k.nodes.some(n => n.id === p.id))
    k.put(p.id, ticketNodes.has(p.id) ? "ticket" : levels.find(l => l[3] === p.y)![0], k.enu(p.x, p.z, p.y), kind, kind === "exit" ? "boundary" : "inside");
  const prev = path[i - 1];
  if (!prev || k.edges.some(e => e.from === prev.id && e.to === p.id || e.from === p.id && e.to === prev.id)) continue;
  const gate = prev.id === "gate" || prev.id === "ordinary";
  k.link(prev.id, p.id, gate ? "gate" : p.y !== prev.y ? "stairs" : "walk");
  k.edges.at(-1)!.geometryEvidence = drawn;
}
// South exit, PAL arcade and LOOK street (ground) plus the four enterable shops and the record shop stairs.
const recordFloor = (p: { y: number }) => p.y === 0 ? "street" : p.y === 4 ? "record" : "recordStairs";
const extraPaths: [{ id: string; x: number; y: number; z: number }[], (p: { y: number }) => string][] = [
  [paths.southPal, () => "street"], [paths.palVintage, () => "street"], [paths.palRecords, recordFloor],
  [paths.palLook, () => "street"], [paths.lookCafe, () => "street"], [paths.lookStreet, () => "street"], [paths.lookPub, () => "street"],
  [paths.rapidDeck, () => "platforms"],
];
for (const [path, floorOf] of extraPaths) for (const p of path) {
  if (p.id === "lookLaneBack" || k.nodes.some(n => n.id === p.id)) continue;
  const kind = /Head|Foot|Landing/.test(p.id) ? "stair_end" : "junction";
  k.put(p.id, floorOf(p), k.enu(p.x, p.z, p.y), kind, "inside");
}
function link(a: string, b: string, mode = "walk") {
  if (a === b || k.edges.some(e => e.from === a && e.to === b || e.from === b && e.to === a)) return;
  k.link(a, b, mode);
  k.edges.at(-1)!.geometryEvidence = drawn;
}
function linkPath(path: { id: string; y: number }[]) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    if (a.id === "lookLaneBack" || b.id === "lookLaneBack") continue;
    link(a.id, b.id, a.y !== b.y ? "stairs" : "walk");
  }
}
const mainStreet = [
  "south", "southTurn", "palGate", "palArch", "vintageOut", "palShops", "recordOut", "palRecords",
  "lookCrossing", "lookCafeFront", "lookSouth", "lookPubFront", "lookGuide", "lookLaneMouth",
  "lookBooks", "lookArch", "lookCorner", "lookEnd",
];
for (let i = 1; i < mainStreet.length; i++) link(mainStreet[i - 1]!, mainStreet[i]!);
link("lookLaneMouth", "lookLane");
for (const path of [paths.palVintage, paths.lookCafe, paths.lookPub, paths.palRecords, paths.rapidDeck]) linkPath(path);
// Platform deck cross links west/east and to the existing rapid platform node, clear of the stair well.
link("jc1x-119", "jc-1x-119"); link("jc1x0", "jc-1x0");
link("rapid", "jc1x0"); link("rapid", "jc-1x0");
export const graph: GraphFile = { schema, stationId, nodes: k.nodes, edges: k.edges };
export const places: PoiFile = { schema, stationId, pois: stops.map(([id, kind, ja, en, paid]) =>
  k.poi("poi-" + id, kind, ja, en, [], k.node(id).floorId, id, drawn, paid)) };
export const manifest: StationManifestFile = {
  schema,
  station: {
    id: stationId, names: text("高円寺駅（模式図）", "Koenji · illustrative"),
    identity: { names: [...text("高円寺", "Koenji"), { lang: "ja-Hrkt", text: "こうえんじ" }] },
    codes: [{ operatorId, code: "JB06" }, { operatorId, code: "JC07" }], operators: [{ id: operatorId, names: text("JR東日本", "JR East") }],
    origin: { lat: city.origin[0]!, lon: city.origin[1]!, hM: 0, datum: "JGD2011", crs: "EPSG:6697" },
    frame: "ENU", datasetVersion: stationId + "-" + day, generatedAt: day, synthetic: false,
  },
  sources: [k.notes, {
    ...PLATEAU, id: buildings, title: "杉並区 2025 建築物モデル", retrievedAt: null,
    url: "https://www.geospatial.jp/ckan/dataset/plateau-13115-suginami-ku-2025",
    attribution: city.credit, sha256: Object.fromEntries(city.tiles.map(t => [t.file, t.sha256])),
  }, {
    // Read for the broad height range above the squares. No points or surfaces are shipped.
    id: "tokyo-2024-lidar", title: "東京都 2024 航空レーザ点群", publisher: "東京都", url: "https://www.geospatial.jp/ckan/dataset/tokyopc-23ku-2024",
    license: { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" }, rights: "REUSABLE_WITH_CONDITIONS",
    attribution: "東京都（航空レーザ点群、加工）", modified: true, retrievedAt: null, datasetDate: "2024",
  }],
  floors: levels.map(([id, ja, en, height]) => ({
    id, operatorId, ordinal: id === "street" || id === "ticket" ? 1 : id === "platforms" || id === "record" ? 2 : null, intermediate: height > 0 && height < 8,
    elevationSource: "symbolic", elevationM: null, renderElevationM: height,
    sourceLabels: [{ operatorId, label: ja, sourceId: notes }], displayNames: text(ja, en),
  })),
  coverage: {
    summary: text("駅構内・出入口は未測量の模式図です。実際の経路案内には使えません。", "Illustrative entrances and interior. No real-world guidance."),
    areas: levels.map(([id, ja, en]) => ({ id, floorId: id, status: "visual_only", label: text(ja, en), sourceIds: [notes] })),
    gaps: [k.gap("access", null, ["駅全体", "Entire station"], ["寸法・通行条件・段差なし経路", "Dimensions, access and step-free routes"], ["現地調査と管理者確認", "Survey and operator verification"])],
    freshness: day,
  },
  spawnNodeIds: ["south", "north", "local", "rapid"],
  spawnHeadings: { south: 0, north: 180, local: 270, rapid: 90 },
  assets: [{ id: "koenji-context", uri: "assets/city.glb", format: "glb", floorIds: ["street"], role: "visual", sourceIds: [buildings],
    derivation: "stations/shared/plateau-city/build.py, LOD1 shells with individual bases levelled. No interior or collision.",
    derivationSummary: text("杉並区の建物外形を加工", "Processed Suginami building shells") }],
};
if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const parsed = parseStationFiles(manifest, graph, places);
  if (!parsed.ok) throw Error(JSON.stringify(parsed.issues));
  for (const [name, data] of Object.entries({ station: manifest, graph, pois: places }))
    writeFileSync(new URL("../gteki/" + name + ".json", import.meta.url), JSON.stringify(data, null, 1) + "\n");
  console.log(stationId, graph.nodes.length, "nodes,", graph.edges.length, "illustrative edges,", places.pois.length, "places");
}
