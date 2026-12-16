// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";
import type { AtlasText } from "./storeAtlas.ts";

type GateRule = { poiId: string; nodeId: string; source: string; advice: AtlasText };
const SOUTH = (source: string, advice: AtlasText): GateRule => ({ poiId: "jr-south-gate", nodeId: "g_jr_s", source, advice });

/**
 * Store → official gate association, each checked against the store's own access page on 2026-12-15 JST (Lumine and
 * Esola re-checked 2026-12-16 JST). Nothing else is associated. `advice` paraphrases the operator's own written
 * directions from the gate and stops at the store entrance; its distances are the operator's, not modeled geometry.
 */
const RULES: Readonly<Record<string, Readonly<Record<string, GateRule>>>> = {
  ikebukuro: {
    "seibu-ikebukuro": SOUTH("https://www.sogo-seibu.jp/ikebukuro/access/", {
      ja: "JR南改札を出て、東側にある西武池袋本店へ。", en: "Leave through the JR South Gate; the department store is on the east side.",
    }),
    "lumine-ikebukuro": SOUTH("https://www.lumine.ne.jp/ikebukuro/access/", {
      ja: "JR南改札を出ると、すぐ正面右手にあります。", en: "Just after the JR South Gate, it is in front of you on the right.",
    }),
    "esola-ikebukuro": SOUTH("https://www.metropro-sc.jp/esola-ikebukuro/shop/page.jsp?id=2", {
      ja: "JR南改札を出て右へ約70m。黄色い点字ブロックに沿って東武を過ぎ、エソラの看板とエスカレーターの方へ進むとB1入口です。",
      en: "From the JR South Gate, go right about 70 m. Follow the yellow tactile paving past Tobu toward the Esola sign and escalator to the B1 entrance.",
    }),
    "tobu-ikebukuro": {
      poiId: "jr-central-gate-2", nodeId: "g_jr_c2", source: "https://www.tobu-dept.jp/sp/ikebukuro/access/",
      advice: { ja: "西口側から駅直結。JR中央2改札が利用できます。", en: "Directly connected on the west side; the JR Central Gate 2 is one option." },
    },
  },
};

/**
 * The real ticket gate that a store's official access page names, or null. Fails closed: never on a synthetic bundle; the
 * gate POI and its single node must exist once, be an unpaid ticket gate, and be joined to the graph by a verified, open, unpaid walking edge.
 */
export function storeGateAccess(stationKey: string, bundle: StationBundle, storeId: string): { poiId: string; name: AtlasText; source: string; advice: AtlasText } | null {
  const rule = Object.hasOwn(RULES, stationKey) && Object.hasOwn(RULES[stationKey]!, storeId) ? RULES[stationKey]![storeId]! : undefined;
  if (!rule || bundle.station.id !== stationKey || bundle.station.synthetic !== false) return null;
  const pois = bundle.pois.filter(p => p.id === rule.poiId);
  const nodes = bundle.nodes.filter(n => n.id === rule.nodeId);
  const poi = pois[0];
  if (pois.length !== 1 || nodes.length !== 1 || !poi) return null;
  if (poi.category !== "ticket_gate" || poi.paid !== false || poi.connectorNodeIds.length !== 1 || poi.connectorNodeIds[0] !== rule.nodeId) return null;
  if (nodes[0]!.kind !== "ticket_gate") return null;
  const walked = bundle.edges.some(e => (e.from === rule.nodeId || e.to === rule.nodeId) && e.mode === "walk" && e.verification === "verified"
    && e.paid === false && e.crossesFareBoundary === false && !e.closed);
  if (!walked) return null;
  const ja = poi.names.find(n => n.lang === "ja")?.text;
  if (!ja) return null;
  const en = poi.names.find(n => n.lang === "en")?.text ?? (poi.id === "jr-south-gate" ? "JR South Gate" : "JR Central Gate 2");
  return { poiId: poi.id, name: { ja, en }, source: rule.source, advice: { ...rule.advice } };
}
