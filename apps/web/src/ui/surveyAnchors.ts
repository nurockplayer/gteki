// Public exit and ticket-gate anchors for arrival and the detached survey view (2026-12-17 JST). Pure data: each anchor
// is the routable connector node of one exit / ticket_gate POI, at that node's own surveyed height in T.P. Names come
// from the station's POI data (the app's own label rules), never from the survey; no hours, access or route is implied.
import type { Node, Poi, StationBundle } from "@gteki/schema";
import { pick, strings } from "../i18n.ts";
import { poiLabel } from "./labels.ts";

export interface SurveyAnchor {
  id: string;
  kind: "exit" | "foot" | "gate";
  east: number;
  north: number;
  tp: number;
  label: { ja: string; en: string };
  short: { ja: string; en: string };
}

/** Only these two street endpoints have a surveyed last tread as the guide limit.
 * Keep the check independent of translations, aliases and the player's language. */
export function endsAtTopStep(poi: Poi): boolean {
  const [node] = poi.connectorNodeIds;
  return poi.category === "exit" && poi.floorId === "street" && poi.connectorNodeIds.length === 1 &&
    ((poi.id === "exit-25" && node === "x25") || (poi.id === "exit-20a" && node === "x20a")) &&
    !!poi.notes?.some(n => n.at === "modeled_end");
}

/** Same hidden-source rule as the station level overlay: private tier, restricted, or a bracketed preview/approx tag. */
const HIDDEN_TAG = /^\s*\[[^\]]*\b(?:tier\s*P|private|preview|approx\w*|hidden|restricted)\b[^\]]*\]/i;
const WANT: Record<string, { node: Node["kind"]; kind: SurveyAnchor["kind"] }[]> = {
  exit: [{ node: "exit", kind: "exit" }, { node: "stair_end", kind: "foot" }],
  ticket_gate: [{ node: "ticket_gate", kind: "gate" }],
};

/**
 * Every exit / ticket-gate POI that has exactly one connector, of the matching node kind (an exit's street node or
 * the B1 foot of its stairs; a gate's own gate node, never a passage junction), unshared with any other exit or
 * gate, on the POI's floor, with a known numeric height. The POI must be explicitly unpaid with evidence from known,
 * public sources, and the node must have an open, verified, unpaid, not fare-crossing edge. Height is T.P. only when
 * the station origin carries a JGD2011 height (EPSG:6697) and the floor is not symbolic; otherwise nothing.
 */
export function surveyAnchors(bundle: StationBundle): SurveyAnchor[] {
  const { crs, hM } = bundle.station.origin;
  if (bundle.station.synthetic || crs !== "EPSG:6697" || hM === null || !Number.isFinite(hM)) return [];
  const known = new Map(bundle.sources.map((s) => [s.id, s.rights === "RESTRICTED" || s.notes?.startsWith("[tier P]") || HIDDEN_TAG.test(s.notes ?? "")]));
  const open = (ids: readonly string[]) => ids.every((id) => known.get(id) === false);
  const floors = new Set(bundle.floors.filter((f) => f.elevationSource !== "symbolic" && open(f.sourceLabels.map((l) => l.sourceId))).map((f) => f.id));
  const nodes = new Map(bundle.nodes.map((n) => [n.id, n]));
  const claims = new Map<string, number>();
  const tied = bundle.pois.filter((p) => p.category in WANT);
  for (const p of tied) for (const id of p.connectorNodeIds) claims.set(id, (claims.get(id) ?? 0) + 1);
  const publicEdge = new Set<string>();
  for (const e of bundle.edges) {
    if (e.verification !== "verified" || e.closed || e.mode === "gate" || e.paid !== false || e.crossesFareBoundary !== false) continue;
    if (!open(e.geometryEvidence.sourceIds) || !open(e.accessEvidence?.sourceIds ?? [])) continue;
    publicEdge.add(e.from).add(e.to);
  }
  const words = { ja: strings("ja"), en: strings("en") };
  const out: SurveyAnchor[] = [];
  for (const poi of tied) {
    const [id, extra] = poi.connectorNodeIds, n = id === undefined ? undefined : nodes.get(id);
    if (!n || extra !== undefined || claims.get(n.id) !== 1 || poi.paid !== false || poi.floorId !== n.floorId) continue;
    const want = WANT[poi.category]!.find((w) => w.node === n.kind);
    const z = n.position.z;
    if (!want || z === null || !Number.isFinite(z) || !floors.has(n.floorId) || !publicEdge.has(n.id)) continue;
    if (!poi.evidence.sourceIds.length || !open(poi.evidence.sourceIds) || !open(n.sourceRefs.map((r) => r.sourceId)) || !n.sourceRefs.length) continue;
    const label = { ja: poiLabel(bundle, poi, "ja", words.ja), en: poiLabel(bundle, poi, "en", words.en) };
    // The station's own note says the directions stop on the top step: keep that limit on the label.
    if (want.kind === "exit" && endsAtTopStep(poi)) {
      label.ja += "（最上段）";
      label.en += " (top step)";
    }
    out.push({ id: poi.id, kind: want.kind, east: n.position.x, north: n.position.y, tp: hM + z, label, short: short(poi, want.kind, label) });
  }
  return out;
}

/** "22", "20c↓" (stair foot), "JR 北" / "JR South": the published number or gate name without its 出口 / 改札 word. */
function short(poi: Poi, kind: SurveyAnchor["kind"], label: SurveyAnchor["label"]): SurveyAnchor["short"] {
  if (kind === "gate") return { ja: label.ja.replace(/\s*改札$/u, ""), en: label.en.replace(/\s*(?:Gate|改札)(?=\s*\d*$)/u, "") };
  const num = /^(\S+?)番出口$/u.exec(pick(poi.names, "ja"))?.[1];
  const s = (num ?? label.ja) + (kind === "foot" ? "↓" : "");
  return { ja: s, en: num ? s : label.en };
}
