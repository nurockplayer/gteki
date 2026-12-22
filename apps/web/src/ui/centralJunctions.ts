// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";
import type { CentralStop } from "./centralWalk.ts";

// A B1 junction can serve several stairways. These are the passage ends of
// the public edges, not additional exits, shops or inferred first treads.
const branches = new Map<string, string[]>([
  ["w_nw", ["10", "11"]], ["w_n", ["15", "17", "18"]], ["n_20a", ["20a"]],
  ["n_c", ["22"]], ["ne_j", ["25", "26"]], ["e_27j", ["27"]], ["ne_m", ["28"]],
  ["ne_k", ["32"]], ["ne_e", ["33"]], ["e_low", ["34", "35"]], ["c_s", ["37"]],
  ["s38_j", ["38"]], ["s39_f", ["39"]], ["s40_j", ["40"]], ["s41_f", ["41"]], ["se_j", ["42", "43"]],
]);

const orange = new Map([
  ["or_n", { ja: "オレンジロード・中央通路側", en: "Orange Road · Central Passage end" }],
  ["or_s", { ja: "オレンジロード・南通路側", en: "Orange Road · South Passage end" }],
]);

function publicLink(bundle: StationBundle, from: string, to: string, mode: "walk" | "stairs") {
  const edge = bundle.edges.find(e => e.id === from + "__" + to);
  return edge?.from === from && edge.to === to && edge.mode === mode && edge.direction === "both" &&
    edge.verification === "verified" && !edge.closed && edge.paid === false && edge.crossesFareBoundary === false &&
    edge.geometryEvidence?.sourceIds.includes("plateau-ubld-13116") &&
    edge.accessEvidence?.sourceIds.includes("toshima-underground-guide-2022") &&
    (mode === "stairs" || edge.accessEvidence.sourceIds.includes("toshima-guide-2025-ja"));
}

function junction(bundle: StationBundle, id: string) {
  const codes = branches.get(id);
  if (!codes && !orange.has(id)) return;
  const node = bundle.nodes.find(n => n.id === id);
  if (node?.kind !== "junction" || node.floorId !== "b1" || node.position.z === null) return;
  if (codes) {
    for (const code of codes) {
      const exit = "x" + code, top = bundle.nodes.find(n => n.id === exit);
      const poi = bundle.pois.find(p => p.id === "exit-" + code);
      if (top?.kind !== "exit" || top.floorId !== "street" || top.position.z === null ||
          poi?.category !== "exit" || poi.paid !== false || poi.floorId !== "street" ||
          poi.connectorNodeIds.length !== 1 || poi.connectorNodeIds[0] !== exit ||
          !publicLink(bundle, id, exit, "stairs")) return;
    }
  } else {
    const other = bundle.nodes.find(n => n.id === (id === "or_s" ? "or_n" : "or_s"));
    if (other?.kind !== "junction" || other.floorId !== "b1" || other.position.z === null ||
        !publicLink(bundle, "or_s", "or_n", "walk")) return;
  }
  return node;
}

export function junctionNode(bundle: StationBundle, key: string) {
  return key.startsWith("b1:") ? junction(bundle, key.slice(3)) : undefined;
}

export function centralJunctions(base: StationBundle, live: StationBundle) {
  const same = (id: string) => {
    const a = base.nodes.find(n => n.id === id)?.position, b = live.nodes.find(n => n.id === id)?.position;
    return a && b && a.x === b.x && a.y === b.y && a.z === b.z;
  };
  const stops: (CentralStop & { codes: string[] })[] = [];
  for (const id of [...orange.keys(), ...branches.keys()]) {
    if (!junction(base, id) || !junction(live, id) || !same(id)) continue;
    const codes = branches.get(id) ?? [];
    if (codes.length ? codes.some(c => !same("x" + c)) : !same("or_n") || !same("or_s")) continue;
    const label = orange.get(id) ?? {
      ja: codes.join("・") + "番出口方面の分岐",
      en: "Junction for " + (codes.length === 1 ? "Exit " : "Exits ") + codes.join(" / "),
    };
    stops.push({ poiId: "b1:" + id, label, hall: true, codes });
  }
  return stops;
}
