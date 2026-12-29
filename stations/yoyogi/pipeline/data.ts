// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { writeFileSync } from "node:fs";
import { SCHEMA_VERSION as schema, parseStationFiles, type StationManifestFile, type GraphFile, type PoiFile } from "../../../packages/schema/src/index.ts";
import { contract, text } from "../../shared/plateau-city/contract.ts";

const stationId = "yoyogi", operatorId = "jr-east", day = "2026-12-29", notes = "gteki-yoyogi";
const k = contract({ axisDeg: -45, checked: day, notes, outline: notes, surveyed: { floors: [], source: notes } });
const drawn = k.ev([notes], "Illustrative west exit walk. Dimensions and access have not been surveyed.");
const levels = [["street", "1F 西口", "1F West Exit", 0], ["landing", "踊り場", "Landing", 1.92], ["platforms", "2F ホーム", "2F Platforms", 4]] as const;
const places = [
  ["platform-2", "platform", "2 山手線 内回り", "2 Yamanote · Shibuya", true],
  ["platform-1", "platform", "1 山手線 外回り", "1 Yamanote · Shinjuku", true],
  ["west-gate", "ticket_gate", "西口改札", "West gates", null],
  ["west", "exit", "西口", "West Exit", false],
] as const;
for (const [id, x, z] of [["west-gate", -12.8, 8.5], ["unpaid", -15.2, 8.5], ["west", -20, 8.5], ["crossing", -27, 8.5]] as const)
  k.put(id, "street", k.enu(x, z, 0), id === "west-gate" ? "ticket_gate" : id === "west" ? "exit" : "junction",
    id === "west" ? "boundary" : id === "crossing" ? "outside" : "inside");
k.link("west-gate", "unpaid", "gate");
k.link("unpaid", "west");
k.link("west", "crossing");
for (const [n, s] of [[1, -1], [2, 1]] as const) {
  const x = 8 * s;
  let prev = k.put("platform-" + n, "platforms", k.enu(5.1 * s, -10, 4), "platform");
  for (const [key, z, y] of [["approach", -10, 4], ["head", -4.8, 4], ["upper", -0.9, 1.92], ["lower", 0.6, 1.92], ["foot", 4.2, 0], ["hall", 8.5, 0]] as const) {
    const id = k.put(key + "-" + n, levels.find(l => l[3] === y)![0], k.enu(x, z, y), key === "approach" || key === "hall" ? "junction" : "stair_end");
    k.link(prev, id, key === "upper" || key === "foot" ? "stairs" : "walk");
    prev = id;
  }
  k.link(prev, n === 1 ? "west-gate" : "hall-1");
}
for (const edge of k.edges) edge.geometryEvidence = drawn;
const graph: GraphFile = { schema, stationId, nodes: k.nodes, edges: k.edges };
const pois: PoiFile = { schema, stationId, pois: places.map(([id, kind, ja, en, paid]) =>
  k.poi("poi-" + id, kind, ja, en, [], k.node(id).floorId, id, drawn, paid)) };
const station: StationManifestFile = {
  schema, station: {
    id: stationId, names: text("代々木駅（模式図）", "Yoyogi · illustrative"),
    identity: { names: [...text("代々木", "Yoyogi"), { lang: "ja-Hrkt", text: "よよぎ" }] },
    codes: [{ operatorId, code: "JY18" }, { operatorId, code: "JB11" }],
    operators: [{ id: operatorId, names: text("JR東日本", "JR East") }],
    origin: { lat: 35.683, lon: 139.702, hM: 0, datum: "JGD2011", crs: "EPSG:6697" },
    frame: "ENU", datasetVersion: stationId + "-" + day, generatedAt: day, synthetic: false,
  },
  floors: levels.map(([id, ja, en, height]) => ({
    id, operatorId, ordinal: id === "street" ? 1 : id === "platforms" ? 2 : null, intermediate: id === "landing",
    elevationSource: "symbolic", elevationM: null, renderElevationM: height,
    sourceLabels: [{ operatorId, label: ja, sourceId: notes }], displayNames: text(ja, en),
  })),
  sources: [k.notes], assets: [],
  coverage: {
    summary: text("西口と山手線ホームの模式図です。実際の経路案内には使えません。", "Illustrative west exit and Yamanote platforms. No real-world guidance."),
    areas: levels.map(([id, ja, en]) => ({ id, floorId: id, status: "visual_only", label: text(ja, en), sourceIds: [notes] })),
    gaps: [k.gap("access", null, ["駅全体", "Entire station"], ["寸法・通行条件・他の出口", "Dimensions, access and other exits"], ["現地調査と管理者確認", "Survey and operator verification"])],
    freshness: day,
  },
  spawnNodeIds: ["platform-2", "platform-1", "west"],
  spawnHeadings: { "platform-2": 190, "platform-1": 45, west: 45 },
};
const parsed = parseStationFiles(station, graph, pois);
if (!parsed.ok) throw Error(JSON.stringify(parsed.issues));
for (const [name, data] of Object.entries({ station, graph, pois }))
  writeFileSync(new URL("../gteki/" + name + ".json", import.meta.url), JSON.stringify(data, null, 1) + "\n");
