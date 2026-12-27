// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Small writers for the contract files of a station whose passages are drawn, not surveyed: every edge is geometry_only. */
import type { CoverageGap, Edge, EvidenceRef, Node, Poi, Source } from "../../../packages/schema/src/index.ts";

type P3 = { x: number; y: number; z: number };
export const text = (ja: string, en: string) => [{ lang: "ja", text: ja }, { lang: "en", text: en }];
export const PLATEAU = {
  publisher: "国土交通省 Project PLATEAU", url: "https://www.mlit.go.jp/plateau/", license: { name: "PLATEAU Site Policy 「３．著作権について」に拠る", url: "https://www.mlit.go.jp/plateau/site-policy/" },
  rights: "REUSABLE_WITH_CONDITIONS" as const, attribution: "出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成", modified: true, retrievedAt: "2026-12-24T00:00:00+09:00", datasetDate: "2025",
};

export function contract(options: { axisDeg: number; origin?: { x: number; y: number }; checked: string; notes: string; surveyed: { floors: readonly string[]; source: string }; outline: string }) {
  const { checked } = options, o = options.origin ?? { x: 0, y: 0 }, c = Math.cos(options.axisDeg * Math.PI / 180), s = Math.sin(options.axisDeg * Math.PI / 180), r2 = (v: number) => Math.round(v * 100) / 100;
  const nodes: Node[] = [], edges: Edge[] = [];
  const ev = (sourceIds: string[], method: string): EvidenceRef => ({ sourceIds, method, checkedDate: checked });
  const authored = ev([options.outline], "authored plan inside the PLATEAU outline; illustrative, not surveyed");
  const survey = ev([options.surveyed.source], "spatial: straight line inside the surveyed PLATEAU ubld floor");
  const under = (floor: string) => options.surveyed.floors.includes(floor);
  const node = (id: string) => { const n = nodes.find(q => q.id === id); if (!n) throw new Error(`no node ${id}`); return n; };
  return {
    nodes, edges, ev, authored, survey, node,
    /** Station axis → ENU. */
    enu: (x: number, z: number, y: number): P3 => ({ x: r2(o.x + x * c - z * s), y: r2(o.y - x * s - z * c), z: r2(y) }),
    put(id: string, floorId: string, position: P3, kind: Node["kind"] = "junction", inOut: Node["inOut"] = "inside"): string {
      nodes.push({ id, floorId, position, kind, inOut, sourceRefs: [under(floorId) ? { sourceId: options.surveyed.source, featureId: `floor:${id}` } : { sourceId: options.notes, featureId: `authored:${id}` }] });
      return id;
    },
    link(from: string, to: string, mode: Edge["mode"] = "walk", via?: P3): void {
      const a = node(from), b = node(to), p = a.position, q = b.position;
      const geometry = via ? [p, via, q] : [p, q];
      const length = geometry.slice(1).reduce((sum, t, i) => {
        const u = geometry[i]!;
        return sum + Math.hypot(t.x - u.x, t.y - u.y, t.z! - u.z!);
      }, 0);
      const floorEvidence = via ? ev([options.surveyed.source], "spatial: polyline drawn around fitments on the surveyed PLATEAU ubld floor") : survey;
      edges.push({
        id: `${from}__${to}`, from, to, direction: "both", mode, lengthM: r2(length), geometry, paid: null, crossesFareBoundary: mode === "gate" ? true : null, wheelchair: null, steps: mode === "stairs" ? true : null,
        hours: null, closed: false, verification: "geometry_only", geometryEvidence: under(a.floorId) && under(b.floorId) ? floorEvidence : authored, accessEvidence: null,
      });
    },
    poi: (id: string, category: Poi["category"], ja: string, en: string, kana: string[], floorId: string | null, at: string | null, evidence: EvidenceRef, paid: boolean | null = false): Poi => ({
      id, category, names: text(ja, en), aliases: kana.map(t => ({ lang: /^[\w &!-]+$/.test(t) ? "ja-Latn" : "ja-Hrkt", text: t })), floorId, displayPosition: at ? node(at).position : null, connectorNodeIds: at ? [at] : [], paid, evidence,
    }),
    gap: (id: string, floorId: string | null, zone: [string, string], fact: [string, string], work: [string, string]): CoverageGap => ({ id, floorId, zone: text(...zone), missingFact: text(...fact), fieldWorkNeeded: text(...work), sourceDate: checked }),
    source: (id: string, title: string, publisher: string, url: string, retrievedAt: string, decision: { url: string; date: string }, notes: string): Source => ({
      id, title, publisher, url, license: null, rights: "REFERENCE_ONLY", decision, attribution: `${title} (facts only, UNVERIFIED; not reproduced)`, modified: false, retrievedAt, datasetDate: null, usage: "facts-only", notes,
    }),
    notes: { id: options.notes, title: "GTEki drawing notes", publisher: "GTEki", url: "https://github.com/nurockplayer/gteki", license: { name: "GTEki-authored notes", url: "https://github.com/nurockplayer/gteki" }, rights: "REUSABLE_WITH_CONDITIONS", attribution: "GTEki", modified: false, retrievedAt: null, datasetDate: checked } as Source,
  };
}
