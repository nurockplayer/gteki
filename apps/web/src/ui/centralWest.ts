// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";
import { centralJunctions, publicLink } from "./centralJunctions.ts";
import { centralHalls, centralStart, type CentralStop } from "./centralWalk.ts";

// The run from Central 2 to Orange Road's north end, the only part of the
// corridor that no listed B1 stop already checks. Both links cite both maps.
const startNodes = [centralStart.poiId, "c_mid"];
const startLinks = [["c_mid", centralStart.poiId], ["or_n", "c_mid"]] as const;
const maps = ["toshima-underground-guide-2022", "tokyometro-ikebukuro-yardmap-2026-03"];

function startOk(bundle: StationBundle) {
  return startNodes.every(id => {
    const node = bundle.nodes.find(n => n.id === id);
    return node?.kind === "junction" && node.floorId === "b1" && node.position.z !== null;
  }) && startLinks.every(([from, to]) => publicLink(bundle, from, to, "walk", maps));
}

/** Central 2 to the west side of the West Exit hall, or nothing if any part of the corridor is in doubt. */
export function westStops(base: StationBundle, live: StationBundle): CentralStop[] {
  const same = startNodes.every(id => {
    const a = base.nodes.find(n => n.id === id)?.position, b = live.nodes.find(n => n.id === id)?.position;
    return a && b && a.x === b.x && a.y === b.y && a.z === b.z;
  });
  if (!same || !startOk(base) || !startOk(live)) return [];
  // These four check every link from Orange Road to `w_w`, and `w_13j` also
  // checks the Exit 13 POI, its stair foot and the walk to it.
  const junctions = centralJunctions(base, live);
  const [side, south, fork, end] = ["c_w", "w_cj", "w_13j", "w_w"].map(id => junctions.find(s => s.poiId === "b1:" + id));
  const hall = centralHalls(base, live).find(s => s.poiId === "west-exit-b1");
  const ja = base.pois.find(p => p.id === "exit-13")?.names.find(n => n.lang === "ja")?.text;
  if (!side || !hall || !south || !fork || !ja || !end) return [];
  return [centralStart, side, { ...hall, hope: true }, south, fork,
    { poiId: "exit-13", label: { ja, en: "Exit 13" }, exit: "foot" }, end];
}
