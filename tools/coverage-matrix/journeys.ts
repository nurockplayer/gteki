// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Poi, StationBundle } from "../../packages/schema/src/index.ts";
import { createRouter, DEFAULT_PROFILE, routeBetween, type RouteProfile, type Router } from "../../packages/navigation/src/index.ts";
import { loadPublicBundles } from "./report.ts";

type Flag = "route" | "unpaid" | "stepFree";
type Leg = Record<Flag, boolean> & { lengthM: number | null };
/** One non-gate POI (exit or platform) against one gate. toward = exit→gate / gate→platform; away = the reverse. */
interface Pair { poi: Poi; gate: Poi; toward: Leg; away: Leg }
interface Counts { exits: number; platforms: number; gates: number }
type Metric = Record<"toward" | "away" | "roundTrip", Counts>;

export interface StationJourneys {
  station: string;
  totals: Counts;
  /** Distinct POIs with at least one successful directed route (ticketed profile). */
  routes: Metric;
  /** Strict unpaid-only, exit/gate pairs only (platforms are always 0). */
  unpaid: Metric;
  /** Strict step-free: a subset of `routes`; not a wheelchair-safety or field claim. */
  stepFree: Metric;
  missingConnector: string[];
  noRoute: string[];
  oneWay: string[];
  example: { from: string; to: string; lengthM: number; roundTrip: boolean } | null;
}

const STEP_FREE: RouteProfile = { ...DEFAULT_PROFILE, stepFree: true };
const UNPAID: RouteProfile = { fare: "unpaid_only", stepFree: false };

function leg(router: Router, from: Poi, to: Poi): Leg {
  const ordinary = routeBetween(router, { kind: "poi", poi: from }, to, DEFAULT_PROFILE);
  const ok = ordinary.ok;
  return {
    route: ok,
    // Step-free is reported only inside ordinary routes, so it stays a strict subset.
    stepFree: ok && routeBetween(router, { kind: "poi", poi: from }, to, STEP_FREE).ok,
    unpaid: routeBetween(router, { kind: "poi", poi: from }, to, UNPAID).ok,
    lengthM: ordinary.ok ? ordinary.totalLengthM : null,
  };
}

function metric(pairs: Pair[], flag: Flag): Metric {
  const sets = () => ({ exits: new Set<string>(), platforms: new Set<string>(), gates: new Set<string>() });
  const toward = sets(), away = sets(), round = sets();
  const add = (target: ReturnType<typeof sets>, pair: Pair, ok: boolean) => {
    if (!ok) return;
    target[pair.poi.category === "exit" ? "exits" : "platforms"].add(pair.poi.id);
    target.gates.add(pair.gate.id);
  };
  for (const pair of pairs) {
    if (flag === "unpaid" && pair.poi.category !== "exit") continue;
    add(toward, pair, pair.toward[flag]);
    add(away, pair, pair.away[flag]);
    add(round, pair, pair.toward[flag] && pair.away[flag]);
  }
  const size = (s: ReturnType<typeof sets>): Counts => ({ exits: s.exits.size, platforms: s.platforms.size, gates: s.gates.size });
  return { toward: size(toward), away: size(away), roundTrip: size(round) };
}

/** Independent per-station diagnostic over the public router; a round trip counts only with the same peer. */
export function journeys(bundle: StationBundle): StationJourneys {
  const router = createRouter(bundle);
  const nodeIds = new Set(bundle.nodes.map((node) => node.id));
  const byCategory = (category: string) => bundle.pois.filter((poi) => poi.category === category);
  const exits = byCategory("exit"), gates = byCategory("ticket_gate"), platforms = byCategory("platform");
  const usable = (poi: Poi) => poi.connectorNodeIds.some((id) => nodeIds.has(id));
  const pairs: Pair[] = [];
  for (const poi of [...exits, ...platforms].filter(usable)) for (const gate of gates.filter(usable)) {
    const [from, to] = poi.category === "exit" ? [poi, gate] : [gate, poi];
    const forward = leg(router, from, to);
    const reverse = leg(router, to, from);
    pairs.push({ poi, gate, toward: forward, away: reverse });
  }
  const missingConnector: string[] = [], noRoute: string[] = [], oneWay: string[] = [];
  for (const poi of [...exits, ...gates, ...platforms]) {
    if (!usable(poi)) { missingConnector.push(poi.id); continue; }
    const mine = pairs.filter((pair) => pair.poi === poi || pair.gate === poi);
    const toward = mine.some((pair) => pair.toward.route), away = mine.some((pair) => pair.away.route);
    if (!toward && !away) noRoute.push(poi.id);
    else if (toward !== away) oneWay.push(`${poi.id} (${toward ? "toward" : "away"} only)`);
  }
  const ends = (pair: Pair, way: "toward" | "away"): [string, string] => {
    const exitSide = pair.poi.category === "exit";
    return (way === "toward") === exitSide ? [pair.poi.id, pair.gate.id] : [pair.gate.id, pair.poi.id];
  };
  const candidates = pairs.flatMap((pair) => (["toward", "away"] as const)
    .filter((way) => pair[way].route)
    .map((way) => ({ from: ends(pair, way)[0], to: ends(pair, way)[1], lengthM: pair[way].lengthM!,
      roundTrip: pair.toward.route && pair.away.route })))
    .sort((a, b) => Number(b.roundTrip) - Number(a.roundTrip) || a.lengthM - b.lengthM
      || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return {
    station: bundle.station.id,
    totals: { exits: exits.length, platforms: platforms.length, gates: gates.length },
    routes: metric(pairs, "route"), unpaid: metric(pairs, "unpaid"), stepFree: metric(pairs, "stepFree"),
    missingConnector, noRoute, oneWay,
    example: candidates[0] ? { ...candidates[0], lengthM: Math.round(candidates[0].lengthM * 10) / 10 } : null,
  };
}

export function formatJourneys(result: StationJourneys): string {
  const c = (counts: Counts) => `exits ${counts.exits}, platforms ${counts.platforms}, gates ${counts.gates}`;
  const block = (label: string, m: Metric) => [`  ${label}:`, `    toward (exit→gate, gate→platform): ${c(m.toward)}`,
    `    away (gate→exit, platform→gate): ${c(m.away)}`, `    round trip (same peer): ${c(m.roundTrip)}`];
  const list = (label: string, ids: string[]) => `  ${label} (${ids.length}): ${ids.join(", ") || "none"}`;
  return [`== ${result.station}: ${c(result.totals)}`,
    ...block("directed routes", result.routes),
    ...block("strict unpaid-only (exit/gate pairs only)", result.unpaid),
    ...block("strict step-free (subset of routes; not wheelchair-safe, not field verified)", result.stepFree),
    list("missing connectors", result.missingConnector),
    list("connected but no route in either direction", result.noRoute),
    list("one direction only", result.oneWay),
    `  example: ${result.example ? `${result.example.from} → ${result.example.to}, ${result.example.lengthM} m${result.example.roundTrip ? " (round trip)" : ""}` : "none"}`,
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log("Public software routes over the bundled station data; not real walk validation.");
  for (const bundle of loadPublicBundles()) console.log(formatJourneys(journeys(bundle)));
}
