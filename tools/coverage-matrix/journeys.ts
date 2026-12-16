// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Poi, StationBundle } from "../../packages/schema/src/index.ts";
import { createRouter, DEFAULT_PROFILE, routeBetween, routePolyline, snapJoinKey, type NavmeshEdgePaths, type RouteProfile,
  type RouteResult, type RouteStep, type Router } from "../../packages/navigation/src/index.ts";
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
  /** Continuous baked guide coverage; null when no guide paths were given. */
  guide: GuideCoverage | null;
}

/** Shipped public guide paths (`stations/<id>/navmesh-paths.json`), typed to what routePolyline reads. */
export interface GuidePaths { edges: NavmeshEdgePaths; joins?: Readonly<Record<string, readonly (readonly number[])[]>>;
  /** Edge ids in `navmesh-fallback.json`: never counted as baked, in either direction, whatever paths remain. */
  fallback?: readonly string[] }
type Way = "toward" | "away";
/** no_gate: no route to any gate; no_return: no route back to the chosen gate; guide: not one continuous baked path. */
export interface GuideGap { poi: string; gate: string | null; direction: Way | null; reason: "no_gate" | "no_return" | "guide";
  /** Directed steps without a baked path, suspect (flagged graph) edges and directed joins without a matching baked junction. */
  missing: string[]; suspect: string[]; joins: string[] }
export interface GuideCoverage { reachable: { exits: number; platforms: number }; bothWays: { exits: number; platforms: number }; gaps: GuideGap[] }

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

export function loadGuidePaths(stationId: string): GuidePaths {
  const data = JSON.parse(readFileSync(new URL(`../../stations/${stationId}/navmesh-paths.json`, import.meta.url), "utf8")) as
    GuidePaths & { station?: unknown; frame?: unknown };
  if (data.station !== stationId || data.frame !== "ENU") throw new Error(`navmesh-paths.json is not ${stationId}'s ENU guide`);
  const fallback = JSON.parse(readFileSync(new URL(`../../stations/${stationId}/navmesh-fallback.json`, import.meta.url), "utf8")) as
    { edgeId: string }[];
  return { edges: data.edges, joins: data.joins, fallback: fallback.map((entry) => entry.edgeId) };
}

const same = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!) < 1e-6;

/** One route through the app's routePolyline: ok only when every step keeps its baked path (no graph fallback). */
function guideLeg(bundle: StationBundle, shipped: GuidePaths, route: RouteResult) {
  // Fallback edges lose their baked paths in both directions, so they surface as missing steps.
  const fallback = new Set(shipped.fallback ?? []);
  const nav: GuidePaths = fallback.size === 0 ? shipped
    : { ...shipped, edges: Object.fromEntries(Object.entries(shipped.edges).filter(([id]) => !fallback.has(id))) };
  const dir = (step: RouteStep): "forward" | "reverse" => step.reversed ? "reverse" : "forward";
  const suspect = (step: RouteStep) => nav.edges[step.edgeId]?.suspectPolyline === true;
  const baked = (step: RouteStep) => { const path = suspect(step) ? undefined : nav.edges[step.edgeId]?.[dir(step)]; return path && path.length >= 2 ? path : null; };
  const joins: string[] = [];
  route.steps.forEach((step, i) => {
    const a = i > 0 ? baked(route.steps[i - 1]!) : null, b = baked(step);
    if (!a || !b || same(a.at(-1)!, b[0]!)) return;
    const key = snapJoinKey(route.steps[i - 1]!, step), line = nav.joins?.[key];
    if (!line?.length || !same(line[0]!, a.at(-1)!) || !same(line.at(-1)!, b[0]!)) joins.push(key);
  });
  // No runtime connector geometry here: it only reshapes fallback steps, which never count as baked.
  const points = routePolyline(bundle, route, undefined, nav.edges, nav.joins);
  return {
    ok: route.steps.length > 0 && points.length > 1
      && route.steps.every((_, i) => points.some((p) => p.stepIndex === i && !p.sceneGap && !p.suspectPolyline)),
    missing: route.steps.filter((step) => !suspect(step) && !baked(step)).map((step) => `${step.edgeId}:${dir(step)}`),
    suspect: [...new Set(route.steps.filter(suspect).map((step) => step.edgeId))], joins,
  };
}

/** Exits: shortest strictly unpaid exit→gate route; platforms: shortest ticketed gate→platform; each back to the same gate. */
export function guideCoverage(bundle: StationBundle, nav: GuidePaths, router: Router = createRouter(bundle)): GuideCoverage {
  const nodeIds = new Set(bundle.nodes.map((node) => node.id));
  const usable = (poi: Poi) => poi.connectorNodeIds.some((id) => nodeIds.has(id));
  const gates = bundle.pois.filter((poi) => poi.category === "ticket_gate" && usable(poi));
  const reachable = { exits: 0, platforms: 0 }, bothWays = { exits: 0, platforms: 0 }, gaps: GuideGap[] = [];
  const walk = (from: Poi, to: Poi, profile: RouteProfile) => {
    const result = routeBetween(router, { kind: "poi", poi: from }, to, profile);
    return result.ok && result.steps.length > 0 ? result : null;
  };
  for (const poi of bundle.pois.filter((p) => (p.category === "exit" || p.category === "platform") && usable(p))) {
    const exit = poi.category === "exit", kind = exit ? "exits" : "platforms", profile = exit ? UNPAID : DEFAULT_PROFILE;
    const ends = (gate: Poi, way: Way): [Poi, Poi] => (way === "toward") === exit ? [poi, gate] : [gate, poi];
    const gap = (g: Partial<GuideGap> & Pick<GuideGap, "reason">) =>
      gaps.push({ poi: poi.id, gate: null, direction: null, missing: [], suspect: [], joins: [], ...g });
    const best = gates.flatMap((gate) => { const route = walk(...ends(gate, "toward"), profile); return route ? [{ gate, route }] : []; })
      .sort((a, b) => a.route.totalLengthM - b.route.totalLengthM || a.gate.id.localeCompare(b.gate.id))[0];
    if (!best) { gap({ reason: "no_gate" }); continue; }
    reachable[kind]++;
    const back = walk(...ends(best.gate, "away"), profile);
    if (!back) gap({ gate: best.gate.id, direction: "away", reason: "no_return" });
    const legs: [Way, RouteResult][] = back ? [["toward", best.route], ["away", back]] : [["toward", best.route]];
    let ok = Boolean(back);
    for (const [direction, route] of legs) {
      const { ok: continuous, ...ids } = guideLeg(bundle, nav, route);
      if (!continuous) { ok = false; gap({ gate: best.gate.id, direction, reason: "guide", ...ids }); }
    }
    if (ok) bothWays[kind]++;
  }
  return { reachable, bothWays, gaps };
}

/** Independent per-station diagnostic over the public router; a round trip counts only with the same peer. */
export function journeys(bundle: StationBundle, nav?: GuidePaths): StationJourneys {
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
    guide: nav ? guideCoverage(bundle, nav, router) : null,
  };
}

export function formatJourneys(result: StationJourneys): string {
  const c = (counts: Counts) => `exits ${counts.exits}, platforms ${counts.platforms}, gates ${counts.gates}`;
  const block = (label: string, m: Metric) => [`  ${label}:`, `    toward (exit→gate, gate→platform): ${c(m.toward)}`,
    `    away (gate→exit, platform→gate): ${c(m.away)}`, `    round trip (same peer): ${c(m.roundTrip)}`];
  const list = (label: string, ids: string[]) => `  ${label} (${ids.length}): ${ids.join(", ") || "none"}`;
  const ids = (label: string, all: string[]) => all.length ? ` ${label} ${all.length} (${all.slice(0, 3).join(", ")}${all.length > 3 ? ", …" : ""})` : "";
  const g = result.guide;
  const guide = g ? ["  continuous baked guide (shipped navmesh-paths.json via routePolyline; no runtime connector geometry; not physical reachability):",
    `    both ways: exits ${g.bothWays.exits}/${g.reachable.exits} (strict unpaid, shortest exit→gate), platforms ${g.bothWays.platforms}/${g.reachable.platforms} (ticketed, shortest gate→platform); same gate back`,
    `    gaps (${g.gaps.length}):${g.gaps.length ? "" : " none"}`,
    ...g.gaps.map((gap) => `      ${gap.poi}${gap.direction ? ` ${gap.direction}` : ""}${gap.gate ? ` via ${gap.gate}` : ""}: ${gap.reason}${ids("missing", gap.missing)}${ids("suspect", gap.suspect)}${ids("joins", gap.joins)}`)] : [];
  return [`== ${result.station}: ${c(result.totals)}`,
    ...block("directed routes", result.routes),
    ...block("strict unpaid-only (exit/gate pairs only)", result.unpaid),
    ...block("strict step-free (subset of routes; not wheelchair-safe, not field verified)", result.stepFree),
    list("missing connectors", result.missingConnector),
    list("connected but no route in either direction", result.noRoute),
    list("one direction only", result.oneWay),
    `  example: ${result.example ? `${result.example.from} → ${result.example.to}, ${result.example.lengthM} m${result.example.roundTrip ? " (round trip)" : ""}` : "none"}`,
    ...guide,
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log("Public software routes over the bundled station data; not real walk validation.");
  for (const bundle of loadPublicBundles()) console.log(formatJourneys(journeys(bundle, loadGuidePaths(bundle.station.id))));
}
