// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";
import type { CentralStop } from "./centralWalk.ts";

const guide = "toshima-underground-guide-2022", guide25 = "toshima-guide-2025-ja";
const yardmap = "tokyometro-ikebukuro-yardmap-2026-03";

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

// Neutral places along the measured west run, from Orange Road's north end
// through the West Exit hall. Each needs every listed public walk edge, read
// from the paper it was checked against: c_w__or_n cites the 2022 guide and
// the Metro yard map, not the 2025 guide that places Orange Road. No exit
// stairs, gates or doors are assigned; Exit 13 is only the foot its own edge
// and POI already name.
type Link = readonly [from: string, to: string, sources: readonly string[]];
type West = { ja: string; en: string; links: readonly Link[]; foot?: { poi: string; node: string } };
const west = new Map<string, West>([
  // Toshima's underground map names Apple Road. The endpoint is the surveyed
  // junction with the North Passage, not an assumed store door or gate.
  ["n_west", { ja: "アップルロード・北通路側", en: "Apple Road · North Passage end",
    links: [["n_west", "c_w", [guide]], ["n_jr", "n_west", [guide]], ["n_west", "n_20", [guide]]] }],
  ["c_w", { ja: "中央通路・西側", en: "Central Passage · west side",
    links: [["c_w", "or_n", [guide, yardmap]], ["c_w", "w_c", [guide]]] }],
  ["w_cj", { ja: "西口（地下）・南側の分岐", en: "West Exit hall · south junction",
    links: [["w_c", "w_cj", [guide]], ["w_cj", "w_13j", [guide]], ["sw_h", "w_cj", [guide]]] }],
  ["w_13j", { ja: "西口（地下）・13番出口方面の分岐", en: "West Exit hall · junction for Exit 13",
    links: [["w_cj", "w_13j", [guide]], ["w_13j", "w_w", [guide]], ["w_13j", "x13f", [guide, yardmap]]],
    foot: { poi: "exit-13", node: "x13f" } }],
  ["w_w", { ja: "西口（地下）・西側", en: "West Exit hall · west side",
    links: [["w_13j", "w_w", [guide]], ["w_w", "w_nw", [guide]]] }],
]);

export function publicLink(bundle: StationBundle, from: string, to: string, mode: "walk" | "stairs", sources: readonly string[]) {
  const edge = bundle.edges.find(e => e.id === from + "__" + to);
  return edge?.from === from && edge.to === to && edge.mode === mode && edge.direction === "both" &&
    edge.verification === "verified" && !edge.closed && edge.paid === false && edge.crossesFareBoundary === false &&
    edge.geometryEvidence?.sourceIds.includes("plateau-ubld-13116") === true &&
    sources.every(s => edge.accessEvidence?.sourceIds.includes(s));
}

function b1(bundle: StationBundle, id: string, kind: "junction" | "stair_end" = "junction") {
  const node = bundle.nodes.find(n => n.id === id);
  return node?.kind === kind && node.floorId === "b1" && node.position.z !== null;
}

// Every node whose position must match between the base and live bundles.
function anchors(id: string) {
  const row = west.get(id);
  if (row) return [...new Set(row.links.flatMap(([from, to]) => [from, to]))];
  const codes = branches.get(id);
  return codes ? [id, ...codes.map(c => "x" + c)] : [id, "or_n", "or_s"];
}

function westOk(bundle: StationBundle, id: string, row: West) {
  for (const [from, to, sources] of row.links) {
    if (from !== id && to !== id) return false;
    for (const end of [from, to]) if (!b1(bundle, end, end === row.foot?.node ? "stair_end" : "junction")) return false;
    if (!publicLink(bundle, from, to, "walk", sources)) return false;
  }
  if (row.foot) {
    const poi = bundle.pois.find(p => p.id === row.foot!.poi);
    if (poi?.category !== "exit" || poi.paid !== false || poi.floorId !== "b1" ||
        poi.connectorNodeIds.length !== 1 || poi.connectorNodeIds[0] !== row.foot.node) return false;
  }
  return true;
}

function junction(bundle: StationBundle, id: string) {
  const codes = branches.get(id), row = west.get(id);
  if (!codes && !row && !orange.has(id)) return;
  const node = bundle.nodes.find(n => n.id === id);
  if (node?.kind !== "junction" || node.floorId !== "b1" || node.position.z === null) return;
  if (codes) {
    for (const code of codes) {
      const exit = "x" + code, top = bundle.nodes.find(n => n.id === exit);
      const poi = bundle.pois.find(p => p.id === "exit-" + code);
      if (top?.kind !== "exit" || top.floorId !== "street" || top.position.z === null ||
          poi?.category !== "exit" || poi.paid !== false || poi.floorId !== "street" ||
          poi.connectorNodeIds.length !== 1 || poi.connectorNodeIds[0] !== exit ||
          !publicLink(bundle, id, exit, "stairs", [guide])) return;
    }
  } else if (row) {
    if (!westOk(bundle, id, row)) return;
  } else {
    if (!b1(bundle, id === "or_s" ? "or_n" : "or_s") ||
        !publicLink(bundle, "or_s", "or_n", "walk", [guide, guide25])) return;
  }
  return node;
}

export function junctionNode(bundle: StationBundle, key: string) {
  return key.startsWith("b1:") ? junction(bundle, key.slice(3)) : undefined;
}

export function centralJunctions(base: StationBundle, live: StationBundle) {
  const same = (id: string) => {
    const a = base.nodes.find(n => n.id === id), b = live.nodes.find(n => n.id === id);
    return a && b && a.floorId === b.floorId &&
      a.position.x === b.position.x && a.position.y === b.position.y && a.position.z === b.position.z;
  };
  const stops: (CentralStop & { codes: string[] })[] = [];
  for (const id of [...orange.keys(), ...west.keys(), ...branches.keys()]) {
    if (!junction(base, id) || !junction(live, id) || !anchors(id).every(same)) continue;
    const codes = branches.get(id) ?? [];
    const row = west.get(id);
    const label = orange.get(id) ?? (row ? { ja: row.ja, en: row.en } : {
      ja: codes.join("・") + "番出口方面の分岐",
      en: "Junction for " + (codes.length === 1 ? "Exit " : "Exits ") + codes.join(" / "),
    });
    stops.push({ poiId: "b1:" + id, label, hall: true, codes });
  }
  return stops;
}
