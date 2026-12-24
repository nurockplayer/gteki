// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as THREE from "three";
import { nodeDisplayZ, type PolylinePoint, type RouteStep } from "@gteki/navigation";
import type { EvidenceRef, Floor, Node as StationNode, StationBundle } from "@gteki/schema";
import { R } from "./geometry.ts";
import { stationLevels, type StationLevel } from "./stationLevels.ts";

/**
 * One station level's share of a computed route, from the route's own polyline (renderer x, z, -y) and nothing else.
 * `runs` are horizontal on-storey legs, each a true sample run; a run ends wherever the route leaves the storey, rides
 * a lift or flight, or takes a step this level cannot vouch for. `landings` are the exact polyline points where a
 * stair, escalator, lift or ramp is entered or left on this level, with the travel direction from the steps' own node
 * display heights; nothing is drawn towards the other storey. Heights are for display only, never surveyed elevations:
 * a symbolic `geometryZ`, a null node z with `renderZ` or the floor's `renderElevationM` are all fine as a direction
 * anchor, as in the level view, but a node with no explicit finite anchor is never given a zero. Anything doubtful
 * (identity, mode, direction, closed, unverified, private, scene gap, suspect, approximate heights, nonfinite, unknown
 * level, a cross-level step that is not a real change of floor) returns both lists empty. A lift that stays on one
 * floor is skipped on every level, ends the run and claims nothing; the rest of the route is kept.
 */
export interface LevelRoute {
  runs: THREE.Vector3[][];
  landings: { at: THREE.Vector3; mode: RouteStep["mode"]; direction: "up" | "down"; travel: "enter" | "leave" }[];
}

const VERTICAL = new Set<RouteStep["mode"]>(["stairs", "escalator", "elevator", "ramp"]);
/** Same as the level view's own vertical sense: a rise under this is no change of storey. */
const LEVEL_DZ = 0.3;
/** A step's last polyline point must lie this close (plan metres) to its node: room for the navmesh bake's snap offsets. */
const END_M = 3;
const HIDDEN_TAG = /^\s*\[[^\]]*\b(?:tier\s*P|private|preview|approx\w*|hidden|restricted)\b[^\]]*\]/i;

/** The bundle's listed level ids, derived once per bundle (stationLevels itself caches its derivation per bundle). */
const listed = new WeakMap<StationBundle, ReadonlySet<string>>();
function levelIds(bundle: StationBundle): ReadonlySet<string> {
  let ids = listed.get(bundle);
  if (!ids) listed.set(bundle, ids = new Set(stationLevels(bundle, "ja").map((l) => l.id)));
  return ids;
}

/** A node's explicit finite display height (z, renderZ or its floor's display elevation), else null; never an invented zero. */
function heightAnchor(n: StationNode, floor: Floor): number | null {
  const explicit = n.position.z !== null || n.renderZ !== undefined || Number.isFinite(floor.renderElevationM);
  const { z } = nodeDisplayZ(n, floor);
  return explicit && Number.isFinite(z) ? z : null;
}

function build(bundle: StationBundle, level: Pick<StationLevel, "id">, steps: readonly RouteStep[], line: readonly PolylinePoint[]): LevelRoute | null {
  if (!steps.length || line.length < 2 || !levelIds(bundle).has(level.id)) return null;
  const floors = new Map(bundle.floors.map((f) => [f.id, f]));
  const members = new Set(level.id.split("+"));
  if (![...members].every((id) => floors.has(id))) return null;
  const hidden = new Set(bundle.sources.filter((s) => s.rights === "RESTRICTED" || HIDDEN_TAG.test(s.notes ?? "")).map((s) => s.id));
  const cites = (ev: EvidenceRef | null | undefined) => !!ev && ev.sourceIds.some((id) => hidden.has(id));
  const publicNode = (n: StationNode) => !floors.get(n.floorId)!.sourceLabels.some((l) => hidden.has(l.sourceId)) && !n.sourceRefs.some((r) => hidden.has(r.sourceId));
  const nodes = new Map(bundle.nodes.map((n) => [n.id, n]));
  const edges = new Map(bundle.edges.map((e) => [e.id, e]));

  // The segment ending at point k belongs to step line[k].stepIndex; step -1 is the lone start point.
  const first: number[] = [], last: number[] = [];
  for (const [k, p] of line.entries()) {
    const before = k ? line[k - 1]!.stepIndex : -2;
    if (![p.x, p.y, p.z].every(Number.isFinite) || p.sceneGap || p.suspectPolyline) return null;
    if (p.stepIndex !== (k ? before : -1) && p.stepIndex !== before + 1) return null;
    if (p.stepIndex >= steps.length || (p.stepIndex < 0 && k)) return null;
    if (p.stepIndex >= 0) { first[p.stepIndex] ??= k; last[p.stepIndex] = k; }
  }
  if (!steps.every((_, i) => first[i] !== undefined)) return null;
  const near = (p: PolylinePoint, n: StationNode, floorId: string) => Math.hypot(p.x - n.position.x, p.y - n.position.y) <= END_M && p.floorId === floorId;
  const start = nodes.get(steps[0]!.fromNodeId);
  if (!start || !near(line[0]!, start, steps[0]!.fromFloorId)) return null;

  const out: LevelRoute = { runs: [], landings: [] };
  let run: THREE.Vector3[] | null = null;
  const flush = () => {
    const pts = (run ?? []).filter((p, j, all) => j === 0 || !p.equals(all[j - 1]!));
    if (pts.length > 1) out.runs.push(pts);
    run = null;
  };
  for (const [i, s] of steps.entries()) {
    const e = edges.get(s.edgeId), a = nodes.get(s.fromNodeId), b = nodes.get(s.toNodeId);
    if (!e || !a || !b || !floors.has(a.floorId) || !floors.has(b.floorId)) return null;
    const ends = s.reversed ? [e.to, e.from] : [e.from, e.to];
    if (ends[0] !== a.id || ends[1] !== b.id || e.mode !== s.mode || (s.reversed && e.direction !== "both")) return null;
    if (a.floorId !== s.fromFloorId || b.floorId !== s.toFloorId || (i > 0 && steps[i - 1]!.toNodeId !== a.id)) return null;
    if (e.verification !== "verified" || e.closed || cites(e.geometryEvidence) || cites(e.accessEvidence)) return null;
    if (e.attributes?.sceneGap === true || e.attributes?.displayHeightApprox === true || !publicNode(a) || !publicNode(b)) return null;
    if (!near(line[last[i]!]!, b, s.toFloorId)) return null;
    // Any vertical mode ends the horizontal run. A lift that stays on one floor (a real door-to-door stub beside the
    // ride) is no storey change on any level: no stroke, no landing, never joined to what lies beyond it.
    if (VERTICAL.has(s.mode)) flush();
    if (s.mode === "elevator" && a.floorId === b.floorId) continue;
    const inA = members.has(s.fromFloorId), inB = members.has(s.toFloorId);
    if (inA && inB) {
      if (VERTICAL.has(s.mode)) continue;
      run ??= [R(line[first[i]! - 1]!.x, line[first[i]! - 1]!.y, line[first[i]! - 1]!.z)];
      for (let k = first[i]!; k <= last[i]!; k++) {
        if (!members.has(line[k]!.floorId)) return null;
        run.push(R(line[k]!.x, line[k]!.y, line[k]!.z));
      }
      continue;
    }
    flush();
    if (inA === inB) continue;
    // A real change of storey touching this level: only the end on this level is drawn, never the flight between.
    const za = heightAnchor(a, floors.get(a.floorId)!), zb = heightAnchor(b, floors.get(b.floorId)!);
    if (!VERTICAL.has(s.mode) || a.floorId === b.floorId || za === null || zb === null || Math.abs(zb - za) <= LEVEL_DZ) return null;
    const p = inA ? line[first[i]! - 1]! : line[last[i]!]!;
    out.landings.push({ at: R(p.x, p.y, p.z), mode: s.mode, direction: zb > za ? "up" : "down", travel: inA ? "leave" : "enter" });
  }
  flush();
  return out;
}

export function levelRoute(bundle: StationBundle, level: Pick<StationLevel, "id">, steps: readonly RouteStep[], polyline: readonly PolylinePoint[]): LevelRoute {
  return build(bundle, level, steps, polyline) ?? { runs: [], landings: [] };
}
