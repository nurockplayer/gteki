// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { floorDisplayName, nodeDisplayZ } from "@gteki/navigation";
import type { Edge, EdgeMode, EvidenceRef, Floor, Node as StationNode, StationBundle } from "@gteki/schema";
import type { Lang } from "../i18n.ts";
import { R, edgePoints } from "./geometry.ts";

/**
 * Station floor exploration for the 3D overview: the station's own levels, highest first, and a world-space
 * floor-plan highlight for one of them. Everything is read from the loaded bundle; nothing is inferred.
 *
 * A level is one storey of one operator: floors that share an operator and a display name within a storey
 * height of each other (a raised slab reached by a ramp, say) are one level, and intermediate landings are
 * never levels of their own unless an exit or ticket gate is tied to them. A level is listed only when it has
 * verified traces or a tied exit/gate. Floors of different names join only where `STOREY_JOINS` names them and the
 * loaded bundle proves it (2026-12-17 JST: Shinjuku E27's 1階 and 地上); the label then names each member once.
 *
 * What counts, and what is drawn:
 *   traces    same-level edges that are verified, open, explicitly not fare-crossing, of known paid state, with
 *             real polyline geometry (never a node-to-node chord), no scene-gap / approximate-height flag and
 *             no hidden source (private `[tier P]` or other bracketed private/preview/approximate/hidden tag, or
 *             restricted), cited by the edge, its end nodes' source refs or their floors' source labels; lifts
 *             and gate edges are never traces. Drawn along their exact world (x, z, -y) geometry, unpaid in bright
 *             green, paid in lilac.
 *   vertical  distinct nodes on the level where a qualifying stair, escalator, lift or ramp leaves for another
 *             level (nodes within a metre merge), both ends of public provenance. Marked by a small square and a
 *             short vertical tick only: nothing is drawn towards the other level, and no direction is claimed.
 *   exits     exit / ticket-gate POIs (public evidence) whose connector node is eligible on the level: a trace
 *   gates     end, or a vertical node whose edge is not a scene gap or approximate-height run. An amber ring at
 *             an exit, a pale square ring at a gate, on that connector node.
 *
 * `stationLevelPois` gives the POI labels for one level from the same eligible nodes, so a label never sits on
 * another storey or on a node the overlay would not anchor.
 *
 * Three merged draws, transparent with depth test off so deep floors read through ceilings, ordered after
 * the station shell and before the route overlays (5, 20, 21) so a route stays on top. Not pickable, skipped by
 * override-material passes, scene alpha left untouched (the post-fx emitter mask reads it). No camera, light,
 * material or visibility change outside the overlay's own group.
 */

export interface StationLevel {
  /** Floor id, or member floor ids joined by "+" when one storey spans several floors. */
  id: string;
  label: string;
  /** Renderer coordinates (x, z, -y) of the level's traces, exit/gate anchors and vertical access points. */
  points: THREE.Vector3[];
  exits: number;
  gates: number;
  /** Distinct vertical access points (not edges). */
  vertical: number;
  /** The level has at least one paid-area trace (set on every level derived from a bundle). */
  hasPaid?: boolean;
  /** The level has at least one unpaid trace (set on every level derived from a bundle). */
  hasUnpaid?: boolean;
  /** Every member floor is an intermediate landing (set on every level derived from a bundle). */
  intermediate?: boolean;
  /**
   * Renderer height of the storey's main walking surface: its member floors' highest `renderElevationM`, as the
   * level order uses (set on every level derived from a bundle). Raised landings and stair turns can sit above it.
   */
  elevation?: number;
  /**
   * The highest renderer y the full-size overlay draws for the level: a vertical tick's top, or LIFT over its
   * highest trace or anchor (set on every level derived from a bundle).
   */
  markTop?: number;
  /**
   * POI id → that POI's own recorded note, in the level's language, for a place listed on this level whose note
   * `PLACE_NOTES` names (set only when there is one). Shown with the zoomed place, never rewritten.
   */
  placeNotes?: Readonly<Record<string, string>>;
}

/** Overlay draw order: after the station's transparent shell (0), before the route overlays (5, 20, 21). */
const RENDER_ORDER = 2;

const COLOR = {
  casing: 0x10201f, // darken band under every trace and marker
  rail: 0xcfe6e0, // thin pale walls either side of a trace
  core: 0x2fe6a0, // green, public unpaid passage
  corePaid: 0xc39bff, // lilac, paid area
  exit: 0xffc83d,
  gate: 0xf4f8f6,
  vertical: 0xdffcf0, // pale, unpaid vertical access
  verticalPaid: 0xdcc6ff, // pale lilac, paid vertical access
} as const;

/** Half-widths and radii in metres (about 4 px per metre at overview distance). */
const SIZE = {
  casing: 1.1,
  core: 0.48,
  corePaid: 0.58,
  exitIn: 1.5,
  exitOut: 2.2,
  exitBack: 2.7,
  gateIn: 1.3,
  gateOut: 1.95,
  gateBack: 2.45,
  vertical: 0.6,
  verticalBack: 1.15,
  tick: 1.2,
} as const;

/**
 * Close-up sizes while one place is zoomed to (a ~22 m view): the whole-floor sizes would cover the very walls and
 * machines around it, so passage widths and rail offsets shrink to about a quarter and the point marks (vertical
 * access, exits, gates) to about three eighths, on the same centrelines with the same proportions.
 */
const DETAIL_LINE = new Set<keyof typeof SIZE>(["casing", "core", "corePaid"]);
const DETAIL_SIZE = Object.fromEntries(Object.entries(SIZE).map(([key, m]) =>
  [key, m * (DETAIL_LINE.has(key as keyof typeof SIZE) ? 0.24 : 0.37)])) as Record<keyof typeof SIZE, number>;

/** Height of the overlay above the walking surface. */
const LIFT = 0.08;
/** Vertical access nodes closer than this (plan metres, and within VERTICAL_MERGE_DY in height) are one point. */
const VERTICAL_MERGE_M = 1;
const VERTICAL_MERGE_DY = 1.5;
/** Same-operator, same-name floors within this height of each other are one storey. */
const STOREY_MERGE_M = 3;
/** Padding and minimum extent of the returned frame. */
const FRAME_PAD_M = 3;
const FRAME_MIN_M = 30;
const FRAME_MIN_Y_M = 3;

/**
 * Storeys split only by their display names, joined per station on proof (2026-12-17 JST). Shinjuku E27: 1階
 * (toei-nwd-1, GSI map level 1, where facility F108 places an exit) and 地上 (toei-nwd-0) are both symbolic 0 m Toei
 * floors, linked by one verified unpaid walk. A join holds only while `joinProven` passes on the loaded bundle and
 * each floor is a storey on its own; otherwise both stay as they were. Ids keep the bundle's floor order.
 */
const STOREY_JOINS: readonly { station: string; floors: readonly [string, string]; edge: string }[] = [
  { station: "shinjuku", floors: ["toei-nwd-1", "toei-nwd-0"], edge: "e:e65b70241dc5462c893ee0aacc3b935f" },
];

/** Recorded POI notes the level picker shows with a zoomed place (2026-12-17 JST): E27's lift whose B3 stop the station map does not confirm. */
const PLACE_NOTES: readonly { station: string; poi: string }[] = [{ station: "shinjuku", poi: "poi:elevator:2" }];

const VERTICAL_MODES: ReadonlySet<EdgeMode> = new Set<EdgeMode>(["stairs", "escalator", "elevator", "ramp"]);

interface Trace { pts: THREE.Vector3[]; paid: boolean }
interface Anchor { at: THREE.Vector3; kind: "exit" | "gate"; poiId: string }
interface Mark { at: THREE.Vector3; paid: boolean }

interface Built {
  id: string;
  floors: Floor[];
  elevation: number;
  ordinal: number | null;
  traces: Trace[];
  anchors: Anchor[];
  verticals: Mark[];
  /** Node ids an exit, gate or POI label may sit on, with their renderer position. */
  eligible: ReadonlyMap<string, THREE.Vector3>;
}

const cache = new WeakMap<StationBundle, Built[]>();

/** A bracketed source-note tag that keeps a source out of public layers ("[tier P]", "[preview]", "[approx…]"…). */
const HIDDEN_TAG = /^\s*\[[^\]]*\b(?:tier\s*P|private|preview|approx\w*|hidden|restricted)\b[^\]]*\]/i;

/** Sources a public layer never shows: private-tier additions, restricted data and bracket-tagged hidden sources. */
function hiddenSources(bundle: StationBundle): Set<string> {
  return new Set(bundle.sources.filter((s) => s.rights === "RESTRICTED" || s.notes?.startsWith("[tier P]") || HIDDEN_TAG.test(s.notes ?? "")).map((s) => s.id));
}

/** Floors whose own source labels cite a hidden source: nothing on them is public. */
function hiddenFloors(bundle: StationBundle, hidden: ReadonlySet<string>): Set<string> {
  return new Set(bundle.floors.filter((f) => f.sourceLabels.some((l) => hidden.has(l.sourceId))).map((f) => f.id));
}

const cites = (evidence: EvidenceRef | null | undefined, hidden: ReadonlySet<string>): boolean =>
  !!evidence && evidence.sourceIds.some((id) => hidden.has(id));

/** A node of public provenance: no hidden source ref, and on a floor that is not itself hidden. */
const publicNode = (node: StationNode, hidden: ReadonlySet<string>, floorsHidden: ReadonlySet<string>): boolean =>
  !floorsHidden.has(node.floorId) && !node.sourceRefs.some((r) => hidden.has(r.sourceId));

/** A scene gap or approximate-height run: real, but no place to pin a label or ring to. */
const approximate = (edge: Edge): boolean => edge.attributes?.sceneGap === true || edge.attributes?.displayHeightApprox === true;

/** Verified, open, public, explicitly not fare-crossing, known paid state; never a gate edge. */
function publicOpen(edge: Edge, hidden: ReadonlySet<string>): boolean {
  return edge.verification === "verified" && !edge.closed && edge.mode !== "gate"
    && edge.crossesFareBoundary === false && typeof edge.paid === "boolean"
    && !cites(edge.geometryEvidence, hidden) && !cites(edge.accessEvidence, hidden);
}

/**
 * A `STOREY_JOINS` entry the bundle proves: this station; two non-intermediate, public, symbolic floors of one
 * operator at the same render height; the named edge a verified, open, public, unpaid, not fare-crossing walk with
 * geometry, no gap or approximate flag, between public nodes one on each floor, every end and vertex at one height.
 */
function joinProven(bundle: StationBundle, join: (typeof STOREY_JOINS)[number], hidden: ReadonlySet<string>, floorsHidden: ReadonlySet<string>): boolean {
  if (bundle.station.id !== join.station) return false;
  const [a, b] = join.floors.map((id) => bundle.floors.find((f) => f.id === id));
  const edge = bundle.edges.find((e) => e.id === join.edge);
  if (!a || !b || !edge || a.operatorId !== b.operatorId || a.intermediate || b.intermediate || a.renderElevationM !== b.renderElevationM) return false;
  if (a.elevationSource !== "symbolic" || b.elevationSource !== "symbolic" || floorsHidden.has(a.id) || floorsHidden.has(b.id)) return false;
  if (edge.mode !== "walk" || edge.paid !== false || !publicOpen(edge, hidden) || approximate(edge) || !edge.geometry || edge.geometry.length < 2) return false;
  const from = bundle.nodes.find((n) => n.id === edge.from), to = bundle.nodes.find((n) => n.id === edge.to);
  if (!from || !to || !publicNode(from, hidden, floorsHidden) || !publicNode(to, hidden, floorsHidden)) return false;
  if (!(from.floorId === a.id && to.floorId === b.id) && !(from.floorId === b.id && to.floorId === a.id)) return false;
  const zs = [from.position.z, to.position.z, ...edge.geometry.map((p) => p.z)];
  return zs.every((z) => z === zs[0]);
}

/** Floors grouped into storeys: same operator and display name, chained within STOREY_MERGE_M, then proven joins. */
function storeys(bundle: StationBundle, hidden: ReadonlySet<string>, floorsHidden: ReadonlySet<string>): Floor[][] {
  const byKey = new Map<string, Floor[]>();
  for (const floor of bundle.floors) {
    const key = `${floor.operatorId}\u0000${floorDisplayName(floor, "ja")}`;
    byKey.set(key, [...(byKey.get(key) ?? []), floor]);
  }
  const groups: Floor[][] = [];
  for (const floors of byKey.values()) {
    const sorted = [...floors].sort((a, b) => a.renderElevationM - b.renderElevationM);
    let run: Floor[] = [];
    for (const floor of sorted) {
      if (run.length && floor.renderElevationM - run[run.length - 1]!.renderElevationM > STOREY_MERGE_M) { groups.push(run); run = []; }
      run.push(floor);
    }
    if (run.length) groups.push(run);
  }
  for (const join of STOREY_JOINS) {
    if (!joinProven(bundle, join, hidden, floorsHidden)) continue;
    const [ga, gb] = join.floors.map((id) => groups.findIndex((g) => g.some((f) => f.id === id))) as [number, number];
    if (ga < 0 || gb < 0 || ga === gb || groups[ga]!.length !== 1 || groups[gb]!.length !== 1) continue;
    groups[ga]!.push(...groups.splice(gb, 1)[0]!);
  }
  // Members keep the bundle's own floor order, so ids are stable.
  const order = new Map(bundle.floors.map((f, i) => [f.id, i]));
  for (const g of groups) g.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return groups;
}

function withoutRepeats(pts: THREE.Vector3[]): THREE.Vector3[] {
  return pts.filter((p, i) => i === 0 || p.distanceToSquared(pts[i - 1]!) > 1e-8);
}

function derive(bundle: StationBundle): Built[] {
  const cached = cache.get(bundle);
  if (cached) return cached;
  const hidden = hiddenSources(bundle);
  const floorsHidden = hiddenFloors(bundle, hidden);
  const floors = new Map(bundle.floors.map((f) => [f.id, f]));
  const nodes = new Map(bundle.nodes.map((n) => [n.id, n]));
  const groups = storeys(bundle, hidden, floorsHidden);
  const groupOf = new Map<string, number>();
  groups.forEach((g, i) => { for (const f of g) groupOf.set(f.id, i); });

  const traces = groups.map((): Trace[] => []);
  /** Nodes an exit, gate or POI label may anchor on, per storey: trace ends and anchorable vertical access nodes. */
  const eligible = groups.map(() => new Map<string, THREE.Vector3>());
  const verticalNodes = groups.map(() => new Map<string, Mark>());

  for (const edge of bundle.edges) {
    if (!publicOpen(edge, hidden)) continue;
    const from = nodes.get(edge.from), to = nodes.get(edge.to);
    if (!from || !to) continue;
    // Both ends must be of public provenance, for traces and (in particular) for vertical edges.
    if (!publicNode(from, hidden, floorsHidden) || !publicNode(to, hidden, floorsHidden)) continue;
    const gf = groupOf.get(from.floorId), gt = groupOf.get(to.floorId);
    if (gf === undefined || gt === undefined) continue;
    if (gf === gt) {
      if (edge.mode === "elevator" || !edge.geometry || edge.geometry.length < 2) continue;
      if (approximate(edge)) continue;
      const pts = withoutRepeats(edgePoints(bundle, edge, nodes, floors));
      if (pts.length < 2) continue;
      traces[gf]!.push({ pts, paid: edge.paid === true });
      eligible[gf]!.set(from.id, pts[0]!);
      eligible[gf]!.set(to.id, pts[pts.length - 1]!);
    } else if (VERTICAL_MODES.has(edge.mode)) {
      // A scene-gap or approximate-height flight still marks vertical access, but anchors nothing.
      const anchorable = !approximate(edge);
      for (const [node, g] of [[from, gf], [to, gt]] as const) {
        const at = R(node.position.x, node.position.y, nodeDisplayZ(node, floors.get(node.floorId)).z);
        if (anchorable && !eligible[g]!.has(node.id)) eligible[g]!.set(node.id, at);
        const previous = verticalNodes[g]!.get(node.id);
        verticalNodes[g]!.set(node.id, { at: previous?.at ?? at, paid: (previous?.paid ?? true) && edge.paid === true });
      }
    }
  }

  const anchors = groups.map((): Anchor[] => []);
  for (const poi of bundle.pois) {
    const kind = poi.category === "exit" ? "exit" : poi.category === "ticket_gate" ? "gate" : null;
    if (!kind || cites(poi.evidence, hidden) || (poi.floorId !== null && floorsHidden.has(poi.floorId))) continue;
    const placed = new Set<number>();
    for (const id of poi.connectorNodeIds) {
      const node = nodes.get(id);
      const g = node ? groupOf.get(node.floorId) : undefined;
      if (g === undefined || placed.has(g)) continue;
      const at = eligible[g]!.get(id);
      if (!at) continue;
      placed.add(g);
      anchors[g]!.push({ at, kind, poiId: poi.id });
    }
  }

  const built: Built[] = [];
  groups.forEach((members, g) => {
    const intermediate = members.every((f) => f.intermediate);
    const include = intermediate ? anchors[g]!.length > 0 : traces[g]!.length > 0 || anchors[g]!.length > 0;
    if (!include) return;
    const verticals: Mark[] = [];
    for (const mark of verticalNodes[g]!.values()) {
      const near = verticals.find((v) => Math.hypot(v.at.x - mark.at.x, v.at.z - mark.at.z) <= VERTICAL_MERGE_M && Math.abs(v.at.y - mark.at.y) <= VERTICAL_MERGE_DY);
      if (near) near.paid = near.paid && mark.paid;
      else verticals.push({ ...mark });
    }
    const ordinals = members.map((f) => f.ordinal).filter((o): o is number => o !== null);
    built.push({
      id: members.map((f) => f.id).join("+"),
      floors: members,
      elevation: Math.max(...members.map((f) => f.renderElevationM)),
      ordinal: ordinals.length ? Math.max(...ordinals) : null,
      traces: traces[g]!,
      anchors: anchors[g]!,
      verticals,
      eligible: eligible[g]!,
    });
  });
  built.sort((a, b) => b.elevation - a.elevation || (b.ordinal ?? -Infinity) - (a.ordinal ?? -Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  cache.set(bundle, built);
  return built;
}

/** Detached plan coordinates of the public level overlay. Each trace keeps its own endpoints;
 * the caller cannot change a cached level, and vertical marks never become lines between storeys. */
export function stationLevelPlan(bundle: StationBundle, backdropSource: string) {
  if (hiddenSources(bundle).has(backdropSource)) return null;
  const levels = derive(bundle);
  return {
    walks: levels.flatMap(l => l.traces.map(({ paid, pts }) => ({ paid, xy: pts.flatMap(p => [p.x, -p.z]) }))),
    points: levels.flatMap(l => l.anchors.map(({ kind, poiId, at }) => ({ kind, id: poiId, x: at.x, y: -at.z }))),
  };
}

function levelPoints(level: Built): THREE.Vector3[] {
  const seen = new Set<string>();
  const out: THREE.Vector3[] = [];
  const add = (p: THREE.Vector3) => {
    const key = `${p.x},${p.y},${p.z}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(p.clone());
  };
  for (const t of level.traces) t.pts.forEach(add);
  for (const a of level.anchors) add(a.at);
  for (const v of level.verticals) add(v.at);
  return out;
}

/** The highest y `mountStationLevel` draws at full size: LIFT over traces, ends and anchors, a tick over vertical marks. */
function levelMarkTop(level: Built): number {
  let top = -Infinity;
  for (const t of level.traces) for (const p of t.pts) top = Math.max(top, p.y + LIFT);
  for (const a of level.anchors) top = Math.max(top, a.at.y + LIFT);
  for (const v of level.verticals) top = Math.max(top, v.at.y + Math.max(LIFT, SIZE.tick));
  return top;
}

function operatorName(bundle: StationBundle, operatorId: string, lang: Lang): string {
  const names = bundle.station.operators.find((o) => o.id === operatorId)?.names ?? [];
  const named = names.find((t) => t.lang === lang) ?? names.find((t) => t.lang === "ja") ?? names[0];
  return named?.text.trim() || operatorId;
}

/** The station's levels, highest to lowest, from the loaded bundle only. */
export function stationLevels(bundle: StationBundle, lang: Lang): StationLevel[] {
  const built = derive(bundle);
  const base = built.map((l) => [...new Set(l.floors.map((f) => floorDisplayName(f, lang)))].join(lang === "ja" ? "・" : " / "));
  const noted = PLACE_NOTES.filter((n) => n.station === bundle.station.id).flatMap((n) => {
    const poi = bundle.pois.find((p) => p.id === n.poi);
    const notes = (poi?.notes ?? []).filter((t) => !t.at && t.text.trim());
    const text = (notes.find((t) => t.lang === lang) ?? notes.find((t) => t.lang === "ja"))?.text.trim();
    return poi && text ? [{ id: poi.id, text }] : [];
  });
  const count = new Map<string, number>();
  for (const label of base) count.set(label, (count.get(label) ?? 0) + 1);
  return built.map((level, i) => {
    let label = base[i]!;
    if (count.get(label)! > 1) {
      const op = operatorName(bundle, level.floors[0]!.operatorId, lang);
      label = lang === "ja" ? `${label}（${op}）` : `${label} (${op})`;
    }
    const listed = noted.length ? new Set(levelPois(bundle, level).map((p) => p.id)) : null;
    const notes = noted.filter((n) => listed?.has(n.id));
    return {
      id: level.id,
      label,
      points: levelPoints(level),
      exits: level.anchors.filter((a) => a.kind === "exit").length,
      gates: level.anchors.filter((a) => a.kind === "gate").length,
      vertical: level.verticals.length,
      hasPaid: level.traces.some((t) => t.paid),
      hasUnpaid: level.traces.some((t) => !t.paid),
      intermediate: level.floors.every((f) => f.intermediate),
      elevation: level.elevation,
      markTop: levelMarkTop(level),
      ...(notes.length ? { placeNotes: Object.fromEntries(notes.map((n) => [n.id, n.text])) } : {}),
    };
  });
}

/**
 * The bundle's POIs whose labels belong on `level`: public evidence, not on a hidden floor, at least one connector
 * on a node the level anchors (a trace end, or a vertical node that is no scene gap or approximate run), and,
 * except for exits and ticket gates (tied by their connector, like the overlay's rings), filed on one of the
 * level's own floors or on none. A POI with other connectors comes back as a shallow copy (same id) holding only
 * the eligible ones, in their order, so its first connector is on this level; an unchanged POI is returned as is.
 * The bundle is never modified. Display-only POIs (no connectors) are never returned.
 */
export function stationLevelPois(bundle: StationBundle, level: StationLevel): StationBundle["pois"] {
  const built = derive(bundle).find((l) => l.id === level.id);
  return built ? levelPois(bundle, built) : [];
}

function levelPois(bundle: StationBundle, built: Built): StationBundle["pois"] {
  const hidden = hiddenSources(bundle);
  const floorsHidden = hiddenFloors(bundle, hidden);
  const members = new Set(built.floors.map((f) => f.id));
  const out: StationBundle["pois"] = [];
  for (const poi of bundle.pois) {
    if (cites(poi.evidence, hidden)) continue;
    if (poi.floorId !== null && floorsHidden.has(poi.floorId)) continue;
    const tied = poi.category === "exit" || poi.category === "ticket_gate";
    if (!tied && poi.floorId !== null && !members.has(poi.floorId)) continue;
    const kept = poi.connectorNodeIds.filter((id) => built.eligible.has(id));
    if (!kept.length) continue;
    out.push(kept.length === poi.connectorNodeIds.length ? poi : { ...poi, connectorNodeIds: kept });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Overlay geometry

type XYZ = readonly [number, number, number];
interface Sink { pos: number[]; col: number[] | null; color: THREE.Color }

const sink = (colored: boolean): Sink => ({ pos: [], col: colored ? [] : null, color: new THREE.Color() });

function tri(s: Sink, a: XYZ, b: XYZ, c: XYZ): void {
  s.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  if (s.col) for (let k = 0; k < 3; k++) s.col.push(s.color.r, s.color.g, s.color.b);
}

function quad(s: Sink, a: XYZ, b: XYZ, c: XYZ, d: XYZ): void {
  tri(s, a, b, c);
  tri(s, a, c, d);
}

/** Unit plan normals per vertex, mitred at joints and clamped so sharp corners don't spike. */
function miters(pts: readonly THREE.Vector3[]): [number, number][] {
  return pts.map((p, i) => {
    const prev = pts[Math.max(0, i - 1)]!, next = pts[Math.min(pts.length - 1, i + 1)]!;
    let tx = next.x - prev.x, tz = next.z - prev.z;
    const h = Math.hypot(tx, tz) || 1;
    tx /= h; tz /= h;
    let scale = 1;
    if (i > 0 && i < pts.length - 1) {
      const ax = p.x - prev.x, az = p.z - prev.z, bx = next.x - p.x, bz = next.z - p.z;
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      const cos = (ax * bx + az * bz) / (la * lb);
      scale = Math.min(2, 1 / Math.max(0.5, Math.sqrt((1 + cos) / 2)));
    }
    return [-tz * scale, tx * scale];
  });
}

function ribbon(s: Sink, pts: readonly THREE.Vector3[], half: number): void {
  const n = miters(pts);
  const side = (i: number, sign: number): XYZ => [pts[i]!.x + sign * n[i]![0] * half, pts[i]!.y + LIFT, pts[i]!.z + sign * n[i]![1] * half];
  for (let i = 1; i < pts.length; i++) quad(s, side(i - 1, 1), side(i - 1, -1), side(i, -1), side(i, 1));
}

function rails(out: number[], pts: readonly THREE.Vector3[], offset: number): void {
  const n = miters(pts);
  for (const sign of [1, -1]) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!;
      out.push(a.x + sign * n[i - 1]![0] * offset, a.y + LIFT, a.z + sign * n[i - 1]![1] * offset,
        b.x + sign * n[i]![0] * offset, b.y + LIFT, b.z + sign * n[i]![1] * offset);
    }
  }
}

function ringPoint(c: THREE.Vector3, r: number, k: number, segments: number): XYZ {
  const a = (k / segments) * Math.PI * 2;
  return [c.x + Math.cos(a) * r, c.y + LIFT, c.z + Math.sin(a) * r];
}

function disc(s: Sink, c: THREE.Vector3, r: number, segments = 16): void {
  const centre: XYZ = [c.x, c.y + LIFT, c.z];
  for (let k = 0; k < segments; k++) tri(s, centre, ringPoint(c, r, k, segments), ringPoint(c, r, k + 1, segments));
}

function annulus(s: Sink, c: THREE.Vector3, r0: number, r1: number, segments = 28): void {
  for (let k = 0; k < segments; k++) {
    quad(s, ringPoint(c, r0, k, segments), ringPoint(c, r1, k, segments), ringPoint(c, r1, k + 1, segments), ringPoint(c, r0, k + 1, segments));
  }
}

function squareCorners(c: THREE.Vector3, h: number): XYZ[] {
  const y = c.y + LIFT;
  return [[c.x - h, y, c.z - h], [c.x + h, y, c.z - h], [c.x + h, y, c.z + h], [c.x - h, y, c.z + h]];
}

function square(s: Sink, c: THREE.Vector3, h: number): void {
  const [a, b, d, e] = squareCorners(c, h) as [XYZ, XYZ, XYZ, XYZ];
  quad(s, a, b, d, e);
}

function squareRing(s: Sink, c: THREE.Vector3, h0: number, h1: number): void {
  const inner = squareCorners(c, h0), outer = squareCorners(c, h1);
  for (let k = 0; k < 4; k++) quad(s, outer[k]!, outer[(k + 1) % 4]!, inner[(k + 1) % 4]!, inner[k]!);
}

const noRaycast = (): void => {};

/** Normal colour blending (or `equation`), with the destination alpha kept as it was. */
function keepAlpha<M extends THREE.Material>(material: M, equation: THREE.BlendingEquation = THREE.AddEquation): M {
  material.blending = THREE.CustomBlending;
  material.blendEquation = equation;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.blendEquationAlpha = THREE.AddEquation;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  return material;
}

/** Override-material passes (GTAO normals, ID masks) would draw the overlay as solid; a zero draw count skips it. */
function skipOverridePasses(object: THREE.Object3D): void {
  object.onBeforeRender = (_renderer, scene, _camera, geometry) => {
    if (scene.overrideMaterial) geometry.drawRange.count = 0;
  };
  object.onAfterRender = (_renderer, _scene, _camera, geometry) => {
    geometry.drawRange.count = Infinity;
  };
}

function overlay<T extends THREE.Object3D>(object: T, name: string, order: number): T {
  object.name = name;
  object.renderOrder = RENDER_ORDER + order;
  object.raycast = noRaycast;
  object.matrixAutoUpdate = false;
  object.castShadow = false;
  object.receiveShadow = false;
  skipOverridePasses(object);
  return object;
}

function frame(points: readonly THREE.Vector3[]): THREE.Box3 {
  const box = new THREE.Box3().setFromPoints(points as THREE.Vector3[]);
  if (box.isEmpty()) return box;
  box.expandByScalar(FRAME_PAD_M);
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  size.set(Math.max(size.x, FRAME_MIN_M), Math.max(size.y, FRAME_MIN_Y_M), Math.max(size.z, FRAME_MIN_M));
  return box.setFromCenterAndSize(centre, size);
}

/**
 * Adds the selected level's floor-plan highlight to `scene` (one group, three draws) and returns its world frame.
 * `detail` draws it at the close-up scale for a zoomed place (same geometry, colours, order and frame, narrower marks).
 * Nothing else in the scene is touched; `dispose()` removes the group and frees its GPU resources.
 */
export function mountStationLevel(scene: THREE.Scene, bundle: StationBundle, level: StationLevel, detail = false): { bounds: THREE.Box3; dispose(): void } {
  const size: Record<keyof typeof SIZE, number> = detail ? DETAIL_SIZE : SIZE;
  const built = derive(bundle).find((l) => l.id === level.id);
  const group = new THREE.Group();
  group.name = `gteki:station-level:${level.id}`;
  group.userData = { gtekiOverlay: "station-level" };
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  if (built) {
    const casing = sink(false);
    const cores = sink(true);
    const lines: number[] = [];
    const ends = new Map<string, { at: THREE.Vector3; paid: boolean }>();
    for (const t of built.traces) {
      ribbon(casing, t.pts, size.casing);
      rails(lines, t.pts, size.casing);
      for (const p of [t.pts[0]!, t.pts[t.pts.length - 1]!]) {
        const key = `${p.x},${p.y},${p.z}`;
        const previous = ends.get(key);
        ends.set(key, { at: p, paid: (previous?.paid ?? true) && t.paid });
      }
    }
    for (const { at } of ends.values()) disc(casing, at, size.casing);
    // Paid first, so a public passage reads on top where the two meet.
    for (const paid of [true, false]) {
      cores.color.set(paid ? COLOR.corePaid : COLOR.core);
      const half = paid ? size.corePaid : size.core;
      for (const t of built.traces) if (t.paid === paid) ribbon(cores, t.pts, half);
      for (const end of ends.values()) if (end.paid === paid) disc(cores, end.at, half, 12);
    }
    for (const v of built.verticals) {
      disc(casing, v.at, size.verticalBack);
      cores.color.set(v.paid ? COLOR.verticalPaid : COLOR.vertical);
      square(cores, v.at, size.vertical);
      lines.push(v.at.x, v.at.y - size.tick, v.at.z, v.at.x, v.at.y + size.tick, v.at.z);
    }
    // Gates under exits, so an exit ring stays whole where both share a node.
    for (const kind of ["gate", "exit"] as const) {
      cores.color.set(kind === "exit" ? COLOR.exit : COLOR.gate);
      for (const a of built.anchors) {
        if (a.kind !== kind) continue;
        if (kind === "exit") { disc(casing, a.at, size.exitBack, 24); annulus(cores, a.at, size.exitIn, size.exitOut); }
        else { square(casing, a.at, size.gateBack); squareRing(cores, a.at, size.gateIn, size.gateOut); }
      }
    }

    if (casing.pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(casing.pos, 3));
      // Darken (min) blending: overlapping bands and backings never stack into darker blots.
      const m = keepAlpha(new THREE.MeshBasicMaterial({ color: COLOR.casing, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }), THREE.MinEquation);
      geometries.push(g); materials.push(m);
      group.add(overlay(new THREE.Mesh(g, m), "station-level-casing", 0));
    }
    if (lines.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
      const m = keepAlpha(new THREE.LineBasicMaterial({ color: COLOR.rail, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      geometries.push(g); materials.push(m);
      group.add(overlay(new THREE.LineSegments(g, m), "station-level-rails", 1));
    }
    if (cores.pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(cores.pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(cores.col!, 3));
      const m = keepAlpha(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }));
      geometries.push(g); materials.push(m);
      group.add(overlay(new THREE.Mesh(g, m), "station-level-cores", 2));
    }
  }

  group.matrixAutoUpdate = false;
  group.raycast = noRaycast;
  scene.add(group);
  const bounds = frame(built ? levelPoints(built) : level.points);
  let disposed = false;
  return {
    bounds,
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
