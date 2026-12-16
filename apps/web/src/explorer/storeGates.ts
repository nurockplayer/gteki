// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";
import type { AtlasText } from "./storeAtlas.ts";

type GateRule = { poiId: string; nodeId: string; ja: string; short: string; en: string; source: string; advice: AtlasText };
const SOUTH = (source: string, advice: AtlasText): GateRule => ({ poiId: "jr-south-gate", nodeId: "g_jr_s", ja: "JR 南改札", short: "南改札", en: "JR South Gate", source, advice });

const TOBU = "https://www.tobu-dept.jp/ikebukuro/access/";
// The Tobu page lists these gates as access with a west-side connection and gives no per-gate directions, so the advice says only that.
const TOBU_GATE = (poiId: string, nodeId: string, ja: string, short: string, en: string): GateRule => ({
  poiId, nodeId, ja, short, en, source: TOBU,
  advice: {
    ja: "東武百貨店は駅の西口側です。改札から先は現地の案内をご確認ください。",
    en: "Tobu is on the west side of the station. Follow the signs from the gate to the store.",
  },
});

/**
 * Store → official gate association, each checked against the store's own access page on 2026-12-15 JST (Lumine and
 * Esola re-checked 2026-12-16 JST; Tobu's four JR gates re-checked 2026-12-17 JST). Nothing else is associated, and the first
 * rule of a store is its default. `advice` paraphrases the operator's own written directions and stops at the gate or store entrance.
 */
const RULES: Readonly<Record<string, Readonly<Record<string, readonly GateRule[]>>>> = {
  ikebukuro: {
    "seibu-ikebukuro": [SOUTH("https://www.sogo-seibu.jp/ikebukuro/access/", {
      ja: "JR南改札を出て、東側にある西武池袋本店へ。", en: "Leave through the JR South Gate; the department store is on the east side.",
    })],
    "lumine-ikebukuro": [SOUTH("https://www.lumine.ne.jp/ikebukuro/access/", {
      ja: "JR南改札を出ると、すぐ正面右手にあります。", en: "Just after the JR South Gate, it is in front of you on the right.",
    })],
    "esola-ikebukuro": [SOUTH("https://www.metropro-sc.jp/esola-ikebukuro/shop/page.jsp?id=2", {
      ja: "JR南改札を出て右へ約70m。黄色い点字ブロックに沿って東武を過ぎ、エソラの看板とエスカレーターの方へ進むとB1入口です。",
      en: "From the JR South Gate, go right about 70 m. Follow the yellow tactile paving past Tobu toward the Esola sign and escalator to the B1 entrance.",
    })],
    "tobu-ikebukuro": [
      TOBU_GATE("jr-central-gate-2", "g_jr_c2", "JR 中央2改札", "中央2改札", "JR Central Gate 2"),
      TOBU_GATE("jr-central-gate-1", "g_jr_c1", "JR 中央1改札", "中央1改札", "JR Central Gate 1"),
      TOBU_GATE("jr-north-gate", "g_jr_n", "JR 北改札", "北改札", "JR North Gate"),
      TOBU_GATE("jr-south-gate", "g_jr_s", "JR 南改札", "南改札", "JR South Gate"),
    ],
  },
};

type Access = { poiId: string; name: AtlasText; source: string; advice: AtlasText };

function validate(bundle: StationBundle, rule: GateRule): Access | null {
  const pois = bundle.pois.filter(p => p.id === rule.poiId);
  const nodes = bundle.nodes.filter(n => n.id === rule.nodeId);
  const poi = pois[0];
  if (pois.length !== 1 || nodes.length !== 1 || !poi) return null;
  if (poi.category !== "ticket_gate" || poi.paid !== false || poi.connectorNodeIds.length !== 1 || poi.connectorNodeIds[0] !== rule.nodeId) return null;
  if (nodes[0]!.kind !== "ticket_gate") return null;
  if (poi.names.filter(n => n.lang === "ja").length !== 1 || poi.names.find(n => n.lang === "ja")!.text !== rule.ja) return null;
  if (!poi.aliases.some(a => a.lang === "ja" && a.text === rule.short)) return null;
  const edges = bundle.edges.filter(e => e.from === rule.nodeId || e.to === rule.nodeId);
  if (!edges.length || !edges.every(e => e.mode === "walk" && e.verification === "verified" && e.paid === false && e.crossesFareBoundary === false && !e.closed)) return null;
  return { poiId: poi.id, name: { ja: rule.ja, en: poi.names.find(n => n.lang === "en")?.text ?? rule.en }, source: rule.source, advice: { ...rule.advice } };
}

function rulesFor(stationKey: string, bundle: StationBundle, storeId: string): readonly GateRule[] {
  if (!Object.hasOwn(RULES, stationKey) || !Object.hasOwn(RULES[stationKey]!, storeId)) return [];
  return bundle.station.id === stationKey && bundle.station.synthetic === false ? RULES[stationKey]![storeId]! : [];
}

/**
 * The real ticket gate that a store's official access page names, or null. Fails closed: never on a synthetic bundle; the
 * gate POI and its single node must exist once, match the expected name, be an unpaid ticket gate, and every edge at the node must be a verified, open, unpaid walking edge.
 * Without `poiId` it is the store's default gate (Tobu: Central Gate 2); an explicit `poiId` must be one of the store's rules and valid, else null.
 */
export function storeGateAccess(stationKey: string, bundle: StationBundle, storeId: string, poiId?: string): Access | null {
  const rules = rulesFor(stationKey, bundle, storeId);
  const rule = poiId === undefined ? rules[0] : rules.find(r => r.poiId === poiId);
  return rule ? validate(bundle, rule) : null;
}

/** Every currently valid gate choice for a store, in rule order (Tobu: Central 2, Central 1, North, South). */
export function storeGateOptions(stationKey: string, bundle: StationBundle, storeId: string): Array<NonNullable<ReturnType<typeof storeGateAccess>>> {
  return rulesFor(stationKey, bundle, storeId).flatMap(r => validate(bundle, r) ?? []);
}
