// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";
import { loadStoreAtlas } from "../explorer/storeAtlas.ts";
import { storeGateOptions } from "../explorer/storeGates.ts";
import { centralJunctions } from "./centralJunctions.ts";
import type { CentralStop } from "./centralWalk.ts";
import jr from "../../../../stations/ikebukuro/data/rail/jr.json";
import m25 from "../../../../stations/ikebukuro/data/rail/metro-m25.json";
import y09 from "../../../../stations/ikebukuro/data/rail/metro-y09.json";
import f09 from "../../../../stations/ikebukuro/data/rail/metro-f09.json";
import tobu from "../../../../stations/ikebukuro/data/rail/tobu.json";
import seibu from "../../../../stations/ikebukuro/data/rail/seibu.json";

const text = (ja: string, en: string) => ({ ja, en });
type Label = ReturnType<typeof text>;
type Face = { id: string; number: number | null; services: string[]; direction?: Label };
type Lane = { platforms: Face[]; gates: { side: string; name?: string | Label; label?: string }[] };
const metro = new Map([
  ["荻窪方面", "Toward Ogikubo"], ["新木場方面", "Toward Shin-kiba"],
  ["和光市方面", "Toward Wakoshi"], ["渋谷方面", "Toward Shibuya"],
]);

// Translations for matching the Japanese names in the rail inventories. A sign is
// deliberately just a pair of strings. It cannot supply a route endpoint or ticket.
const gateEnglish = new Map([
  ["中央通路西改札", "Central Passage · West Gate"], ["中央通路中央改札", "Central Passage · Central Gate"],
  ["中央通路東改札", "Central Passage · East Gate"], ["南通路西改札", "South Passage · West Gate"],
  ["南通路東改札", "South Passage · East Gate"], ["西通路西改札", "West Passage · West Gate"],
  ["西通路東改札", "West Passage · East Gate"], ["1F改札口", "1F Gate"], ["B1F改札口", "B1 Gate"],
  ["西武南口改札", "Seibu South Gate"],
]);

function gateSigns(lane: Lane): Label[] {
  return lane.gates.flatMap(g => {
    if (g.side !== "public") return [];
    const name = g.label ?? g.name;
    if (!name) return [];
    if (typeof name !== "string") return [text(name.ja, name.en)];
    return [text(name, gateEnglish.get(name) ?? "")];
  });
}

function faceLabel(lane: Lane, face: Face): Label {
  const n = face.number, service = face.services[0] ?? "";
  if (n === null) return text("特急ホーム", "Limited Express platform");
  let detail = face.direction;
  if (lane === seibu) {
    detail = service === "alighting-only" ? text("降車専用", "Alighting only")
      : text("所沢・飯能・西武秩父方面", "Toward Tokorozawa, Hanno and Seibu-Chichibu");
  } else if (lane === tobu) {
    if (n === 5) detail = text("降車・TJライナー指定席", "Alighting and reserved-seat TJ Liner boarding");
    else if (n === 1 || n === 2) detail = text("川越方面", "Toward Kawagoe");
  } else if (metro.has(service)) detail = text(service, metro.get(service)!);
  return text(n + "番線" + (detail ? " · " + detail.ja : ""), "Platform " + n + (detail ? " · " + detail.en : ""));
}

/** Only public connectors present at the same node in both versions are eligible for station-side guidance. */
export async function ikebukuroTrips(base: StationBundle, live: StationBundle) {
  const sameStop = (poiId: string, nodeId: string, kind: "ticket_gate" | "exit") => [base, live].every(bundle => {
    const poi = bundle.pois.find(p => p.id === poiId);
    return poi?.category === kind && poi.paid === false && poi.connectorNodeIds.length === 1 &&
      poi.connectorNodeIds[0] === nodeId && bundle.nodes.some(n => n.id === nodeId);
  });
  const exits = base.pois.filter(p => p.category === "exit").map(poi => {
    const ja = poi.names.find(n => n.lang === "ja")!.text;
    const code = ja.replace(/番出口$/u, "");
    const node = base.nodes.find(n => n.id === poi.connectorNodeIds[0]);
    const other = live.nodes.find(n => n.id === node?.id);
    const placed = node && other && sameStop(poi.id, node.id, "exit") && node.floorId === poi.floorId &&
      live.pois.find(p => p.id === poi.id)?.floorId === node.floorId && other.floorId === node.floorId &&
      other.kind === node.kind && node.position.z !== null && node.position.z === other.position.z &&
      node.position.x === other.position.x && node.position.y === other.position.y;
    const exit = placed && node.kind === "stair_end" && node.floorId === "b1" ? "foot"
      : placed && node.kind === "exit" && node.floorId === "street" ? "top" : undefined;
    const stop: CentralStop | null = exit ? { poiId: poi.id, label: text(ja, "Exit " + code), exit } : null;
    return { code, stop };
  }).sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  const jrNames = new Map([
    ["jr-central-gate-1", text("JR 中央1改札外", "JR Central 1")],
    ["jr-central-gate-2", text("JR 中央2改札外", "JR Central 2")],
    ["jr-south-gate", text("JR 南改札外", "JR South Gate")],
    ["jr-north-gate", text("JR 北改札外", "JR North Gate")],
  ]);
  const jrGates = jr.gates.flatMap(g => {
    const label = jrNames.get(g.poiId);
    return g.side === "public" && label && g.approachNodeId && sameStop(g.poiId, g.approachNodeId, "ticket_gate")
      ? [{ poiId: g.poiId, label }] : [];
  });
  // Both operators share a printed passage approach. Keep one walking
  // identity so changing train rows never starts a trip to the same feet.
  const west = centralJunctions(base, live).find(s => s.poiId === "b1:c_w");
  const tobuTie = tobu.gates.flatMap(g => west && g.side === "public" &&
    g.poiId === "tobu-central-gate-2" && g.publicApproach?.nodeId === "c_w" &&
    sameStop(g.poiId, "c_w", "ticket_gate") ? [{
      ...west, label: text("中央改札2方面・中央通路まで", "Central Passage only · toward Tobu Central 2"),
    }] : []);
  function line(lane: Lane, code: string, name: Label, approaches: CentralStop[] = [], service?: string) {
    const faces = lane.platforms.filter(p => !service || p.services.includes(service)).map(face => {
      const poi = live.pois.find(p => p.id === face.id);
      const placed = lane === jr && poi?.category === "platform" && poi.paid && poi.connectorNodeIds.length === 1 &&
        poi.connectorNodeIds[0] === face.id && live.nodes.some(n => n.id === face.id && n.kind === "platform");
      return { id: face.id, number: face.number, label: faceLabel(lane, face), poiId: placed ? face.id : null };
    });
    return { name, code, faces, approaches, signs: gateSigns(lane) };
  }
  const lines = [
    ...Object.entries(jr.serviceNames).map(([id, name]) => line(jr, name.stationCode, name, jrGates, id)),
    line(tobu, tobu.stationCode, tobu.line, tobuTie), line(seibu, seibu.stationCode, seibu.line),
    line(m25, m25.lineCode, m25.line), line(y09, y09.lineCode, y09.line), line(f09, f09.lineCode, f09.line),
  ];
  const stores = (await loadStoreAtlas("ikebukuro", base)).map(store => {
    const approaches: CentralStop[] = [];
    // Tokyo Metro's Ikebukuro exit register groups PARCO at 22, without distinguishing its wings.
    // Esola is at Exit 4, whose surveyed route ends at the B1 foot. Never inherit a preview sidewalk.
    // https://www.tokyometro.jp/station/ikebukuro/yardmap/index_print.html
    // https://www.tokyometro.jp/station/ikebukuro/accessibility/index.html (2026-12-21 JST)
    if (store.id === "esola-ikebukuro" && exits.some(e => e.stop?.poiId === "exit-4" && e.stop.exit === "foot") && sameStop("exit-4", "x4f", "exit")) {
      approaches.push({ poiId: "exit-4", exit: "foot", label: text("4番出口・B1階段下まで", "Exit 4 · B1 stair foot only") });
    }
    if (["ikebukuro-parco", "ikebukuro-pparco"].includes(store.id) && exits.some(e => e.stop?.poiId === "exit-22" && e.stop.exit === "top") && sameStop("exit-22", "x22", "exit")) {
      approaches.push({ poiId: "exit-22", exit: "top", label: text("パルコ方面・22番出口まで", "Exit 22 · PARCO area") });
    }
    for (const { poiId, name } of storeGateOptions("ikebukuro", base, store.id)) {
      const id = base.pois.find(p => p.id === poiId)!.connectorNodeIds[0]!;
      if (sameStop(poiId, id, "ticket_gate")) approaches.push({ poiId, label: name });
    }
    return { id: store.id, name: store.name, atlas: store, approaches, levels: [...new Set((store.directoryFloors ?? store.floors).map(f => f.level))] };
  });
  // ISP describes the Metro entrance from the bottom of stair 36, looking
  // down the flight. A station arrival has a different heading. Refer to the
  // overhead sign rather than copying that turn or inventing a shop doorway.
  // https://www.web-isp.co.jp/access/ (2026-12-21 JST)
  const isp: CentralStop | null = exits.some(e => e.stop?.poiId === "exit-36" && e.stop.exit === "foot") &&
    sameStop("exit-36", "x36f", "exit") && [base, live].every(bundle => {
      const p = bundle.pois.find(p => p.id === "shop-ikb-isp");
      return p?.category === "shop" && p.floorId === "b1" && p.paid === false &&
        p.connectorNodeIds.length === 1 && p.connectorNodeIds[0] === "x36f" &&
        p.evidence?.sourceIds.includes("isp-access-2026-10");
    }) ? { poiId: "exit-36", exit: "foot", isp: true, label: text("ISP方面 · 36番階段下", "ISP · Exit 36 stair foot") } : null;
  return { lines, stores, exits, isp };
}
