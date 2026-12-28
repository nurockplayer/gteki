import type { Poi, StationBundle } from "@gteki/schema";
import { floorDisplayName } from "@gteki/navigation";
import { createSearchIndex, type SearchIndex } from "@gteki/search";
import { pick, STAIR_FOOT, strings, type Lang, type Strings } from "../i18n.ts";

/**
 * An exit reached at the foot of its stairs (its connector is a `stair_end`): the label says so, because the
 * street level is above the connector. Only the connector kind the data records is used.
 */
function isStairFoot(bundle: StationBundle, poi: Poi): boolean {
  return poi.category === "exit" && poi.connectorNodeIds.some((id) => bundle.nodes.find((n) => n.id === id)?.kind === "stair_end");
}

const poiPartsEn: Record<string, string> = {
  出口: "Exit",
  改札: "Ticket gate",
  エレベーター: "Elevator",
  トイレ: "Restroom",
  地上: "street level",
  北側: "north",
  北西側: "northwest",
  南側: "south",
  南東側: "southeast",
  階段に隣接: "next to stairs",
  "通路/コンコースに隣接": "next to passage/concourse",
  エレベーターに隣接: "next to elevator",
  階段とエスカレーターに隣接: "next to stairs and escalator",
  屋根あり: "covered",
  女性: "women",
  男性: "men",
  男女共用: "unisex",
  中央通路: "Central passage",
  北通路: "North passage",
  南通路: "South passage",
  "東口（地下）": "East exit (underground)",
  "西口（地下）": "West exit (underground)",
  "西口（南）（地下）": "West exit (south, underground)",
  "JR 中央1改札": "JR Central Gate 1",
  "JR 中央2改札": "JR Central Gate 2",
  "JR 南改札": "JR South Gate",
  "東武東上線 中央改札2": "Tobu Tojo Line Central Gate 2",
  "東武東上線 中央2改札": "Tobu Tojo Line Central Gate 2", // former POI name (now an alias), kept as a fallback
  "東武百貨店　池袋店": "Tobu Department Store, Ikebukuro",
  ルミネ池袋: "Lumine Ikebukuro",
  池袋ショッピングパーク: "Ikebukuro Shopping Park",
  エソラ池袋: "Esola Ikebukuro",
  池袋パルコ: "Ikebukuro Parco",
  西武池袋本店: "Seibu Ikebukuro Main Store",
};

/**
 * Generated MLIT toilet and lift POIs carry the source's own floor tokens in their Japanese name ("地下3階", "B3"),
 * which are source ordinals (-3), not the passenger numbering the station's `displayNames` give that floor.
 * Each token is replaced by the display name of the one floor of the ORIGINAL POI (its floor and connector
 * floors) with that ordinal. Anything else (custom POIs, explicit English names, other forms, no or several
 * matching floors) returns null and the label is left as before. `bundle` must be the full original bundle: a
 * selected-layer copy keeps only some connectors, so its original is looked up by id.
 */
function passengerFloorName(bundle: StationBundle, poi: Poi, lang: Lang): string | null {
  if ((poi.category !== "toilet" && poi.category !== "elevator") || !poi.id.startsWith(`poi:${poi.category}:`)) return null;
  const original = bundle.pois.find((p) => p.id === poi.id) ?? poi;
  if (original.names.some((n) => n.lang === "en")) return null;
  const composed = /^(エレベーター|トイレ)((?:（[^（）]+）)+)$/u.exec(pick(original.names, "ja"));
  if (!composed) return null;
  const floorIds = new Set<string>();
  if (original.floorId !== null) floorIds.add(original.floorId);
  for (const id of original.connectorNodeIds) {
    const floorId = bundle.nodes.find((n) => n.id === id)?.floorId;
    if (floorId) floorIds.add(floorId);
  }
  const candidates = (bundle.floors ?? []).filter((f) => floorIds.has(f.id));
  const tokens = [...composed[2]!.matchAll(/（([^（）]+)）/gu)].flatMap((m) => m[1]!.split("・"));
  let floorTokens = 0;
  const parts: string[] = [];
  for (const token of tokens) {
    const source = /^(?:B(\d+)|地下(\d+)階)$/u.exec(token);
    if (source) {
      floorTokens++;
      const matches = candidates.filter((f) => f.ordinal === -Number(source[1] ?? source[2]) && (f.displayNames?.length ?? 0) > 0);
      if (matches.length !== 1) return null;
      parts.push(floorDisplayName(matches[0], lang));
    } else {
      const part = lang === "en" ? poiPartsEn[token] : token;
      if (!part) return null;
      parts.push(part);
    }
  }
  if (floorTokens === 0) return null;
  if (lang !== "en") return `${composed[1]}（${parts.join("・")}）`;
  const head = poiPartsEn[composed[1]!];
  return head ? `${head} (${parts.join(", ")})` : null;
}

function englishPoiName(bundle: StationBundle, poi: Poi): string {
  const en = poi.names.find((name) => name.lang === "en");
  if (en) return en.text;
  const passenger = passengerFloorName(bundle, poi, "en");
  if (passenger) return passenger;
  const name = pick(poi.names, "ja");
  const stationJa = bundle.station.names.find((entry) => entry.lang === "ja")?.text;
  const stationEn = bundle.station.names.find((entry) => entry.lang === "en")?.text;
  if (poi.category === "platform" && stationEn && name === `${stationJa}ホーム`) {
    return `${stationEn} platform`;
  }
  const numberedExit = /^([0-9A-Z-]+|\d+[a-z])番?出口$/u.exec(name);
  if (numberedExit) return `Exit ${numberedExit[1]}`;
  const composed = /^(出口|改札|エレベーター|トイレ)（(.+)）$/u.exec(name);
  if (!composed) return poiPartsEn[name] ?? name;
  const parts = composed[2]!.split(/・|）（/u).map((part) => {
    const basement = /^地下(\d+)階$/u.exec(part);
    if (basement) return `B${basement[1]}`;
    return /^[B\d]\d*F?$/u.test(part) ? part : poiPartsEn[part];
  });
  return parts.every(Boolean) ? `${poiPartsEn[composed[1]!]} (${parts.join(", ")})` : name;
}

/** A POI's label, with the stair-foot fact for such an exit (#203 B11). */
export function poiLabel(bundle: StationBundle, poi: Poi, lang: Lang, t: Strings): string {
  const name = (lang === "en" ? englishPoiName(bundle, poi) : passengerFloorName(bundle, poi, lang) ?? pick(poi.names, lang)) || t.unnamedPoint;
  return isStairFoot(bundle, poi) ? t.stairFootLabel(name) : name;
}

export const exit35GuideLabel = { ja: "35番出口", en: "Exit 35 · 35番出口" };

/** Also index the labels shown by the app, including composed guide text. */
export function createLabelSearch(bundle: StationBundle): SearchIndex {
  return createSearchIndex(bundle, (poi) => [
    poiLabel(bundle, poi, "ja", strings("ja")),
    poiLabel(bundle, poi, "en", strings("en")),
    ...(isStairFoot(bundle, poi) ? [STAIR_FOOT.zh(pick(poi.names, "ja"))] : []),
    // A regular alias would let “3 Exit” and “5 Exit” match parts of this bilingual label.
    ...(poi.id === "exit-35" && bundle.station.id === "ikebukuro" ? [exit35GuideLabel.en] : []),
  ]);
}

/**
 * A node's label: the POI reached from it, else a generic localized one. A raw graph id (`c_e1`) is never a
 * label — it names nothing a traveller could recognise (#203 B11).
 */
export function nodeLabel(bundle: StationBundle, nodeId: string, lang: Lang, t: Strings): string {
  const poi = bundle.pois.find((p) => p.connectorNodeIds.includes(nodeId));
  return poi ? poiLabel(bundle, poi, lang, t) : t.unnamedPoint;
}
