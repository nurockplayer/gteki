// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { SCHEMA_VERSION as schema, parseStationFiles, type StationManifestFile, type GraphFile, type PoiFile } from "../../../packages/schema/src/index.ts";
import { contract, PLATEAU, text } from "../../../stations/shared/plateau-city/contract.ts";
import city from "./city.json" with { type: "json" };
import { route } from "../scene/route.ts";

const stationId = "shin-koenji", operatorId = "tokyo-metro", day = "2026-12-27";
const notes = "gteki-m03", buildings = "suginami-2025-bldg";
const k = contract({ axisDeg: 0, checked: day, notes, outline: notes, surveyed: { floors: [], source: notes } });
const drawn = k.ev([notes], "Illustrative station plan. No surveyed dimensions, real access evidence or guidance.");
const stops = [
  ["exit1", "exit", "出口 1", "Exit 1", false],
  ["gate1", "ticket_gate", "梅里方面改札", "Umezato Gate", null],
  ["platform1", "platform", "1番線 荻窪方面", "Platform 1 · Ogikubo", true],
  ["underpass", "other", "ホーム連絡通路", "Platform underpass", true],
  ["platform2", "platform", "2番線 新宿・池袋方面", "Platform 2 · Shinjuku / Ikebukuro", true],
  ["gate2", "ticket_gate", "高円寺南方面改札", "Koenji-minami Gate", null],
  ["exit2", "exit", "出口 2", "Exit 2", false],
] as const;
const levels = [
  ["street", "地上", "Street", 0], ["b1", "ホーム・改札", "Platforms and gates", -4],
  ["link", "連絡通路", "Underpass", -8], ["upper", "入口階段の踊り場", "Entrance landing", -2.08],
  ["lower", "連絡階段の踊り場", "Underpass landing", -6.08],
] as const;
for (const [i, p] of route.entries()) {
  const stop = stops.find(([id]) => id === p.id);
  const kind = stop ? stop[1] === "other" ? "junction" : stop[1] : /Head|Foot|Landing/.test(p.id) ? "stair_end" : "junction";
  k.put(p.id, levels.find(l => l[3] === p.y)![0], k.enu(p.x, p.z, p.y), kind, kind === "exit" ? "boundary" : "inside");
  const prev = route[i - 1];
  if (!prev) continue;
  const gate = prev.id === "gate1" || p.id === "gate2";
  k.link(prev.id, p.id, gate ? "gate" : p.y !== prev.y ? "stairs" : "walk");
  k.edges.at(-1)!.geometryEvidence = drawn;
}
export const graph: GraphFile = { schema, stationId, nodes: k.nodes, edges: k.edges };
export const places: PoiFile = { schema, stationId, pois: stops.map(([id, kind, ja, en, paid]) =>
  k.poi("poi-" + id, kind, ja, en, [], k.node(id).floorId, id, drawn, paid)) };
export const manifest: StationManifestFile = {
  schema,
  station: {
    id: stationId, names: text("新高円寺駅（模式図）", "Shin-koenji · illustrative"),
    identity: { names: [...text("新高円寺", "Shin-koenji"), { lang: "ja-Hrkt", text: "しんこうえんじ" }] },
    codes: [{ operatorId, code: "M03" }], operators: [{ id: operatorId, names: text("東京メトロ", "Tokyo Metro") }],
    origin: { lat: city.origin[0]!, lon: city.origin[1]!, hM: 0, datum: "JGD2011", crs: "EPSG:6697" },
    frame: "ENU", datasetVersion: stationId + "-" + day, generatedAt: day, synthetic: false,
  },
  sources: [k.notes, {
    ...k.notes, id: "m03-2000", title: "GTEki Marunouchi 2000 series", attribution: "GTEki contributors",
    license: { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" }, modified: true,
    datasetDate: "2027-01-02",
  }, {
    ...PLATEAU, id: buildings, title: "杉並区 2025 建築物モデル", retrievedAt: "2026-12-27T04:52:00+09:00",
    url: "https://www.geospatial.jp/ckan/dataset/plateau-13115-suginami-ku-2025",
    attribution: city.credit, sha256: Object.fromEntries(city.tiles.map(t => [t.file, t.sha256])),
  }, {
    // Read for the broad height difference between the two streets. No points or surfaces are shipped.
    id: "tokyo-2024-lidar", title: "東京都 2024 航空レーザ点群", publisher: "東京都", url: "https://www.geospatial.jp/ckan/dataset/tokyopc-23ku-2024",
    license: { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" }, rights: "REUSABLE_WITH_CONDITIONS",
    attribution: "東京都（航空レーザ点群、加工）", modified: true, retrievedAt: null, datasetDate: "2024",
  }],
  floors: levels.map(([id, ja, en, height]) => ({
    id, operatorId, ordinal: id === "street" ? 0 : id === "b1" ? -1 : null, intermediate: id === "upper" || id === "lower",
    elevationSource: "symbolic", elevationM: null, renderElevationM: height,
    sourceLabels: [{ operatorId, label: ja, sourceId: notes }], displayNames: text(ja, en),
  })),
  coverage: {
    summary: text("駅構内・出入口は未測量の模式図です。実際の経路案内には使えません。", "Illustrative entrances and interior. No real-world guidance."),
    areas: levels.map(([id, ja, en]) => ({ id, floorId: id, status: "visual_only", label: text(ja, en), sourceIds: [notes] })),
    gaps: [k.gap("access", null, ["駅全体", "Entire station"], ["寸法・通行条件・段差なし経路", "Dimensions, access and step-free routes"], ["現地調査と管理者確認", "Survey and operator verification"])],
    freshness: day,
  },
  spawnNodeIds: ["exit1", "exit2", "platform1", "platform2"],
  spawnHeadings: { exit1: 0, exit2: 180, platform1: 0, platform2: 180 },
  assets: [{ id: "m03-context", uri: "assets/city.glb", format: "glb", floorIds: ["street"], role: "visual", sourceIds: [buildings],
    derivation: "stations/shared/plateau-city/build.py, LOD1 shells with individual bases levelled. No interior or collision.",
    derivationSummary: text("杉並区の建物外形を加工", "Processed Suginami building shells") }, {
    id: "m03-train", uri: "assets/m2000-lead.glb", files: ["assets/m2000-mid.glb"], format: "glb",
    floorIds: ["b1"], role: "visual", sourceIds: ["m03-2000"],
    derivation: "GTEki 2000 series under-1 shell with reshaped skirt and cheeks. Middle car repeats the passenger end.",
    derivationSummary: text("丸ノ内線2000系を模式的に再現", "Illustrative Marunouchi 2000 series cars"),
  }],
};
if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const parsed = parseStationFiles(manifest, graph, places);
  if (!parsed.ok) throw Error(JSON.stringify(parsed.issues));
  for (const [name, data] of Object.entries({ station: manifest, graph, pois: places }))
    writeFileSync(new URL("../gteki/" + name + ".json", import.meta.url), JSON.stringify(data, null, 1) + "\n");
  console.log(stationId, graph.nodes.length, "nodes,", graph.edges.length, "illustrative edges,", places.pois.length, "places");
}
