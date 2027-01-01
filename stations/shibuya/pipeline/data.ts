// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Writes Shibuya Station's contract files:  pnpm exec tsx stations/shibuya/pipeline/data.ts . Every passage is geometry_only: nothing here routes. */
import { readFileSync, writeFileSync } from "node:fs";
import { SCHEMA_VERSION, type GraphFile, type Poi, type PoiFile, type StationManifestFile } from "@gteki/schema";
import { contract, PLATEAU, text } from "../../shared/plateau-city/contract.ts";
import { gateLayout } from "../../shared/plateau-city/plan.ts";
import { AXIS_DEG, CROSSING, DECK, FLOOR, GATES, HACHIKO, ISLAND, ORIGIN, STAIR_RUN } from "../scene/layout.ts";

const at = (p: string) => new URL(`../${p}`, import.meta.url), TODAY = "2026-12-25";
const city = JSON.parse(readFileSync(at("data/city.json"), "utf8")) as { doors: Record<string, number[]>; walk: { nodes: Record<string, [number, number, number]>; links: [string, string][] } };
const config = JSON.parse(readFileSync(at("pipeline/city.json"), "utf8")) as { tiles: { file: string; sha256: string }[]; underground: { sha256: string } };
const DECISION = { url: "https://github.com/nurockplayer/gteki/pull/377#issuecomment-6382878896", date: "2026-10-24" };
const BLDG = "plateau-shibuya-bldg-2025", UBLD = "plateau-shibuya-ubld-2025", JR = "news-shibuya-island-2023";
const k = contract({ axisDeg: AXIS_DEG, origin: ORIGIN, checked: TODAY, notes: "gteki-shibuya-notes", outline: BLDG, surveyed: { floors: ["b1", "b2"], source: UBLD } });
const { nodes, edges, ev, enu, put, link, poi, gap, authored: AUTHORED, survey: SURVEY } = k;
const street = (x: number, y: number) => ({ x, y, z: FLOOR });

put("hachiko", "street", street(HACHIKO.x + 5.5, HACHIKO.y - 5), "facility", "outside"); put("square-gate", "street", street(-46.5, 55), "junction", "outside");
for (const [id, [x, y]] of Object.entries(CROSSING)) put(`crossing-${id}`, "street", street(x, y), "junction", "outside");
put("hachiko-exit", "street", enu(-26, -51, FLOOR), "exit", "boundary"); put("east-exit", "street", enu(26, 42, FLOOR), "exit", "boundary");
for (const g of GATES) {
  const out = g.x < 0 ? -2.6 : 2.6, z = g.z + Math.sign(out) * gateLayout(2 * g.half).laneOffset;
  put(`${g.id}-out`, "street", enu(g.x + out, z, FLOOR), "ticket_gate");
  put(`${g.id}-in`, "street", enu(g.x - out, z, FLOOR), "ticket_gate");
  link(`${g.id}-out`, `${g.id}-in`, "gate");
}
put("hall-n", "street", enu(0, -51, FLOOR)); put("hall-w-n", "street", enu(-9.5, -48, FLOOR)); put("hall-w-s", "street", enu(-9.5, 42, FLOOR)); put("hall-e-n", "street", enu(8, -48, FLOOR)); put("hall-e-s", "street", enu(9.5, 42, FLOOR));
const head = ISLAND.stairZ + STAIR_RUN;
put("stair-foot", "street", enu(0, ISLAND.stairZ - 0.5, FLOOR), "stair_end"); put("stair-head", "platform", enu(0, head + 0.8, DECK), "stair_end");
put("platform-outer", "platform", enu(-(ISLAND.width / 2 - 2), head + 28, DECK), "platform"); put("platform-inner", "platform", enu(ISLAND.width / 2 - 2, head + 28, DECK), "platform");
link("hachiko", "square-gate"); link("square-gate", "hachiko-exit"); link("hachiko-exit", "hachiko-out"); link("hachiko-in", "hall-w-n"); link("hall-w-n", "hall-n"); link("hall-n", "hall-e-n"); link("hall-w-n", "hall-w-s"); link("hall-e-n", "hall-e-s"); link("hall-w-s", "hall-e-s"); link("hall-e-s", "east-in"); link("east-out", "east-exit");
link("hall-n", "stair-foot"); link("stair-foot", "stair-head", "stairs"); link("stair-head", "platform-outer"); link("stair-head", "platform-inner");
link("hachiko", "crossing-se"); link("crossing-se", "crossing-sw"); link("crossing-sw", "crossing-nw"); link("crossing-nw", "crossing-ne"); link("crossing-ne", "crossing-se"); link("crossing-se", "crossing-nw"); link("crossing-sw", "crossing-ne");
for (const [id, [x, y, z]] of Object.entries(city.walk.nodes)) put(id, z > 8 ? "b1" : "b2", { x, y, z });
// Keep the surveyed floor endpoints and pass around the underground fitments.
const turns: Record<string, { x: number; y: number; z: number }> = {
  "b1-n-m__b1-n-e": { x: 40, y: 108.4, z: 4.7 },
  "b1-mark__b1-hachi": { x: -45, y: 87, z: 10.53 },
};
for (const [a, b] of city.walk.links) link(a, b, "walk", turns[`${a}__${b}`]);
const STORES = [["shibuya-scramble-square", "渋谷スクランブルスクエア", "Shibuya Scramble Square", "すくらんぶるすくえあ"], ["shibuya-hikarie", "渋谷ヒカリエ", "Shibuya Hikarie", "ひかりえ"], ["shibuya-stream", "渋谷ストリーム", "Shibuya Stream", "すとりーむ"]] as const;
for (const [id] of STORES) { const d = city.doors[id]!, a = d[3]! * Math.PI / 180, r = (v: number) => Math.round(v * 100) / 100; put(`door-${id}`, "street", { x: r(d[0]! + Math.sin(a) * 3), y: r(d[1]! - Math.cos(a) * 3), z: d[2]! }, "facility", "outside"); }

const hachikoExit = poi("exit-hachiko", "exit", "ハチ公改札前", "Hachiko exit", ["はちこうぐち"], "street", "hachiko-exit", AUTHORED);
hachikoExit.aliases.push({ lang: "ja", text: "ハチ公口" });
const hachikoStatue = poi("hachiko-statue", "other", "ハチ公像", "Hachiko statue", ["はちこう"], "street", "hachiko", AUTHORED);
hachikoStatue.aliases.push(
  { lang: "ja", text: "ハチ公" },
  { lang: "ja", text: "忠犬ハチ公像" },
  { lang: "zh-Hant", text: "八公像" },
  { lang: "zh-Hant", text: "忠犬八公像" },
);

const pois: Poi[] = [
  poi("place-hall", "other", "ハチ公改札内コンコース", "Concourse inside Hachiko Gate", ["こんこーす"], "street", "hall-n", AUTHORED, true),
  hachikoExit,
  poi("exit-east", "exit", "東側の出口（イメージ）", "East exit (illustrative)", ["ひがしぐち"], "street", "east-exit", AUTHORED),
  ...GATES.map(g => poi(`gate-${g.id}`, "ticket_gate", g.ja, g.en, ["かいさつ"], "street", `${g.id}-out`, AUTHORED, null)),
  hachikoStatue,
  poi("scramble-crossing", "other", "渋谷スクランブル交差点", "Shibuya Scramble Crossing", ["すくらんぶるこうさてん"], "street", "crossing-se", AUTHORED),
  poi("platform-yamanote-outer", "platform", "山手線 外回り（新宿・池袋方面）", "Yamanote Line, outer loop (Shinjuku, Ikebukuro)", ["やまのてせん"], "platform", "platform-outer", ev([JR, "gteki-shibuya-notes"], "one island for both directions as published; position illustrative"), true),
  poi("platform-yamanote-inner", "platform", "山手線 内回り（品川・東京方面）", "Yamanote Line, inner loop (Shinagawa, Tokyo)", ["やまのてせん"], "platform", "platform-inner", ev([JR, "gteki-shibuya-notes"], "one island for both directions as published; position illustrative"), true),
  poi("underground-b1", "other", "地下通路（上層）", "Underground passage, upper level", ["ちかつうろ"], "b1", "b1-hachi", SURVEY), poi("underground-b2", "other", "地下通路（下層）", "Underground passage, lower level", ["ちかつうろ"], "b2", "b1-n-m", SURVEY),
  ...STORES.map(([id, ja, en, kana]) => ({ ...poi(`shop-sby-${id}`, "shop", ja, en, [kana], "street", `door-${id}`, ev([BLDG], "building name and outline in PLATEAU; the point is a street edge, not a surveyed door")), connectorNodeIds: [] })),
];

const manifest: StationManifestFile = {
  schema: SCHEMA_VERSION,
  station: {
    id: "shibuya", names: text("渋谷駅", "Shibuya Station"), identity: { names: [{ lang: "ja", text: "渋谷" }, { lang: "ja-Hrkt", text: "しぶや" }, { lang: "en", text: "Shibuya" }] }, codes: [{ operatorId: "jr-east", code: "JY20" }],
    operators: [{ id: "jr-east", names: text("JR東日本", "JR East") }, { id: "public", names: text("公共通路", "Public passages") }],
    origin: { lat: 35.6585, lon: 139.7013, hM: 0, datum: "JGD2011", crs: "EPSG:6697" }, frame: "ENU", datasetVersion: "shibuya-2026-12-25", generatedAt: TODAY, synthetic: false,
  },
  sources: [
    { id: BLDG, title: `PLATEAU 2025 建築物モデル (bldg) ${config.tiles.map(t => t.file.split("/").pop()!.split("-")[0]).sort().join("・")} — 渋谷駅周辺`, ...PLATEAU, retrievedAt: "2026-12-26T08:40:12+09:00", sha256: Object.fromEntries(config.tiles.map(t => [t.file.split("/").pop()!, t.sha256])), notes: "Eastern tiles collected on 2026-12-24 JST, western tiles on 2026-12-26 JST. Building shells and base heights, reprojected, triangulated and re-encoded. The station building's own shell is left out: the halls and the island are drawn by GTEki." },
    { id: UBLD, title: "PLATEAU 渋谷区 2025 地下街モデル (ubld) — 渋谷駅周辺", ...PLATEAU, sha256: { "station.glb (GTEki conversion of the ubld file)": config.underground.sha256 }, notes: "Underground passages. Shopfronts drawn on its walls are illustrative." },
    k.source(JR, "渋谷駅 山手線ホームの同一ホーム化（報道）", "乗りものニュース", "https://trafficnews.jp/post/123688", "2026-12-25T05:00:00+09:00", DECISION, "One island for both loops since January 2023, read as a search listing of press coverage on 2026-12-25 JST. Track numbers and platform width were not confirmed and are not shown."),
    ...["02", "16", "16", "17"].map((second, i) => {
      const floor = `${i + 1}f`;
      return k.source(`src-sby-stream-${floor}`, `渋谷ストリーム ショップ一覧 ${floor.toUpperCase()}`, "東急株式会社",
        `https://shibuyastream.jp/shop/?floor=${floor}`, `2026-12-30T17:04:${second}+09:00`,
        { url: "https://github.com/nurockplayer/gteki/pull/377#issuecomment-6382700098", date: "2026-10-24" },
        "Shop names and printed floors only. Search only, no surveyed entrances or indoor routes.");
    }),
    k.source("src-sby-square", "渋谷スクランブルスクエア ショップ＆レストラン一覧", "渋谷スクランブルスクエア株式会社", "https://www.shibuya-scramble-square.com/shops_restaurants/", "2027-01-01T10:02:41+09:00",
      { url: "https://github.com/nurockplayer/gteki/pull/377#issuecomment-6382700098", date: "2026-10-24" },
      "Shop names and printed floors only. Search only, no surveyed entrances or indoor routes."),
    ...([
      ["src-sby-shinqs-a", "渋谷ヒカリエ ShinQs ショップ一覧 ア行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%82%A2", "2027-01-01T10:02:43+09:00"],
      ["src-sby-shinqs-ka", "渋谷ヒカリエ ShinQs ショップ一覧 カ行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%82%AB", "2027-01-01T10:02:44+09:00"],
      ["src-sby-shinqs-sa", "渋谷ヒカリエ ShinQs ショップ一覧 サ行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%82%B5", "2027-01-01T10:02:45+09:00"],
      ["src-sby-shinqs-ta", "渋谷ヒカリエ ShinQs ショップ一覧 タ行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%82%BF", "2027-01-01T10:02:46+09:00"],
      ["src-sby-shinqs-na", "渋谷ヒカリエ ShinQs ショップ一覧 ナ行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%83%8A", "2027-01-01T10:02:47+09:00"],
      ["src-sby-shinqs-ha", "渋谷ヒカリエ ShinQs ショップ一覧 ハ行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%83%8F", "2027-01-01T10:02:48+09:00"],
      ["src-sby-shinqs-ma", "渋谷ヒカリエ ShinQs ショップ一覧 マ行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%83%9E", "2027-01-01T10:02:49+09:00"],
      ["src-sby-shinqs-ya", "渋谷ヒカリエ ShinQs ショップ一覧 ヤ行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%83%A4", "2027-01-01T10:02:49+09:00"],
      ["src-sby-shinqs-ra", "渋谷ヒカリエ ShinQs ショップ一覧 ラ行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%83%A9", "2027-01-01T10:02:49+09:00"],
      ["src-sby-shinqs-wa", "渋谷ヒカリエ ShinQs ショップ一覧 ワ行", "東急百貨店", "https://www.tokyu-dept.co.jp/shinqs/floor/aiueoorder/index.html?kana=%E3%83%AF", "2027-01-01T10:02:50+09:00"],
    ] as const).map(([id, title, publisher, url, retrievedAt]) => k.source(id, title, publisher, url, retrievedAt, DECISION, "Shop names and printed floors only. Search only, no surveyed entrances or indoor routes.")),
    k.notes,
  ],
  floors: [
    { id: "b2", operatorId: "public", sourceLabels: [{ operatorId: "public", label: "地下通路（下層）", sourceId: UBLD }], ordinal: -2, intermediate: false, elevationM: 4.8, elevationSource: "source-derived", renderElevationM: 4.8, displayNames: text("地下（下層）", "Lower underground") },
    { id: "b1", operatorId: "public", sourceLabels: [{ operatorId: "public", label: "地下通路（上層）", sourceId: UBLD }], ordinal: -1, intermediate: false, elevationM: 10.5, elevationSource: "source-derived", renderElevationM: 10.5, displayNames: text("地下（上層）", "Upper underground") },
    { id: "street", operatorId: "public", sourceLabels: [{ operatorId: "public", label: "1F", sourceId: "gteki-shibuya-notes" }], ordinal: 0, intermediate: false, elevationM: null, elevationSource: "unknown", renderElevationM: FLOOR, displayNames: text("地上", "Street") },
    { id: "platform", operatorId: "jr-east", sourceLabels: [{ operatorId: "jr-east", label: "2F", sourceId: "gteki-shibuya-notes" }], ordinal: 1, intermediate: false, elevationM: null, elevationSource: "symbolic", renderElevationM: DECK, displayNames: text("山手線ホーム", "Yamanote platform") },
  ],
  coverage: {
    summary: text("建物の外形と地下通路はPLATEAUを加工。渋谷スクランブルスクエア、渋谷ヒカリエのShinQs、渋谷ストリームの店名と階は公式一覧の事実のみを検索用に載せており、店舗への経路は未確認です。改札・通路・階段・ホーム・ハチ公前広場・交差点の配置は未測量のイメージで、経路案内には使いません。", "Building shells and underground passages come from PLATEAU. Shibuya Scramble Square, ShinQs inside Shibuya Hikarie and Shibuya Stream shop names and printed floors are facts-only search listings; routes to shops are unverified. Gates, halls, stairs, the platform, the Hachiko square and the crossing are illustrative and unsurveyed, and are never used for routes."),
    areas: [
      { id: "underground-lower", floorId: "b2", status: "visual_only", label: text("地下通路（下層）", "Lower underground passages"), sourceIds: [UBLD] }, { id: "underground-upper", floorId: "b1", status: "visual_only", label: text("地下通路（上層）", "Upper underground passages"), sourceIds: [UBLD] },
      { id: "ground", floorId: "street", status: "unverified", label: text("ハチ公改札・広場・交差点", "Hachiko gate, square and crossing"), sourceIds: [BLDG] }, { id: "yamanote", floorId: "platform", status: "unverified", label: text("山手線ホーム", "Yamanote platform"), sourceIds: [JR] },
    ],
    gaps: [
      gap("routes", "street", ["駅全体", "The whole station"], ["歩行経路は未検証です。案内は出ません。", "No walking route is verified, so no guidance is given."], ["現地調査または公開の歩行空間データ", "A field walk, or an open pedestrian network"]),
      gap("track-numbers", "platform", ["山手線ホーム", "Yamanote platform"], ["番線番号を公式ページで確認できていません。", "Track numbers are not confirmed from an official page."], ["JR東日本の公式案内の確認", "Read JR East's own guide"]),
      gap("shops", null, ["渋谷の各商業施設", "Shibuya's shopping buildings"], ["渋谷スクランブルスクエア、渋谷ヒカリエのShinQs、渋谷ストリームの店名と階のみ検索できます。店舗への経路は未確認です。", "Only shop names and floors for Shibuya Scramble Square, ShinQs inside Shibuya Hikarie and Shibuya Stream are searchable. Routes to shops are unverified."], ["店舗入口と歩行経路の現地確認", "Survey shop entrances and walking routes"]),
      gap("saikyo", null, ["埼京線・私鉄・地下鉄のホーム", "Saikyo, private railway and subway platforms"], ["ホームは再現していません。", "These platforms are not modelled."], ["公開資料の調査", "Research from open sources"]),
    ],
    freshness: TODAY,
  },
  spawnNodeIds: ["hachiko", "hall-n", "platform-outer", "platform-inner", "crossing-se", "b1-hachi"],
  spawnHeadings: { hachiko: 320, "hall-n": 258, "platform-outer": 348, "platform-inner": 168, "crossing-se": 300, "b1-hachi": 260 },
  assets: [
    { id: "shibuya-city", uri: "assets/city.glb", format: "glb", floorIds: ["street"], role: "visual+collision", sourceIds: [BLDG], derivation: "stations/shared/plateau-city/build.py: CityGML LOD2 shells within 480 m, triangulated, with per-building seeds in vertex colour", derivationSummary: text("建物の外形を軽くまとめたもの", "Building shells, simplified") },
    { id: "shibuya-under", uri: "assets/under.glb", format: "glb", floorIds: ["b2", "b1", "street"], role: "visual+collision", sourceIds: [UBLD, BLDG], files: ["assets/ground.png"], derivation: "stations/shared/plateau-city/build.py: underground rooms reprojected, plus terrain interpolated from building bases and a distance-to-building picture", derivationSummary: text("地下通路と、建物の足元の高さから推定した地面", "The underground passages, and ground estimated from building bases") },
  ],
  dataFiles: [{ id: "city", path: "data/city.json", sourceIds: [BLDG, UBLD], modified: true, derivation: "stations/shared/plateau-city/build.py: store outlines, street doors, tree spots, straight wall runs" }],
};
const graph: GraphFile = { schema: SCHEMA_VERSION, stationId: "shibuya", nodes, edges }, places: PoiFile = { schema: SCHEMA_VERSION, stationId: "shibuya", pois };
for (const [p, v] of [["station", manifest], ["graph", graph], ["pois", places]] as const) writeFileSync(at(`gteki/${p}.json`), JSON.stringify(v, null, 1) + "\n");
console.log(`${nodes.length} nodes, ${edges.length} edges, ${pois.length} places`);
