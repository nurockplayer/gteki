import type { SceneContext, StationScene } from "@gteki/scene-api";
import { discoverRailLanes, mountRailChunks, type RailBuilder, type RailLane } from "@gteki/scene-api/rail-registry";
import type { Edge, EvidenceRef, Node, Poi, StationBundle } from "@gteki/schema";
import { type AccessFences, buildAccessFences } from "../../ikebukuro/scene/fences.ts";
import { positions as gatePositions } from "../data/rail/positions.ts";
import { stableHypot } from "./stable-hypot.ts";
import { buildPreviewPlatforms } from "./rail/preview-platforms.ts";

type XYZ = [number, number, number];
type Names = { ja: string; en: string };

const B1 = "toei-nwd-m1";
// jr-yamanote.json is the ?play= game's platform. The Explorer reaches platform 14 through the South Gate.
const laneFiles = import.meta.glob<RailLane>(["../data/rail/*.json", "!../data/rail/jr-yamanote.json"], { eager: true, import: "default" });
const sceneFiles = import.meta.glob<RailBuilder>(["./rail/*.ts", "!./rail/*.test.ts"], { import: "default" });
const lanes = discoverRailLanes(laneFiles, sceneFiles);
for (const entry of lanes) {
  const gates = entry.lane.gates.map(gate => {
    if (!gate.positionId) return gate;
    const point = gatePositions.find(p => p.id === gate.positionId)!;
    const position: XYZ = [...point.enu!];
    return { ...gate, position };
  });
  entry.lane = { ...entry.lane, gates };
}

const names = (text: Names) => [{ lang: "ja", text: text.ja }, { lang: "en", text: text.en }];
/**
 * #2255: the Ikebukuro preview's grey hoarding, in front of the E27 B1 north dead end (n:c01041e0, wall
 * (-49.17, 225.17)–(-46.40, 225.60)) where the JR lane opening and both Odakyu West attach walks left the concourse.
 * The wall and its "この先 データ未収録" veil stay closed behind it. Ends in ENU x, y (m), 0.45 m inside the wall.
 */
const CLOSED_ACCESS: AccessFences = {
  label: { ja: "通行可否 未確認", en: "Access unverified" },
  fences: [{ a: [-49.1, 224.73], b: [-46.33, 225.16], z0: -7.8, z1: -5.2 }],
  marks: [{ a: [-49.1, 224.73], b: [-46.33, 225.16], z: -7.8 }],
};
const previewNote = names({ ja: "プレビュー用の参考経路です。実際の場所や通行を確認したものではありません。", en: "Representative preview. Placement and access have not been surveyed." });

/** Compose navigation before search/router creation, independent of the E27 plan and mesh bake. */
export function mergeRailBundle(bundle: StationBundle): StationBundle {
  const nodes = [...bundle.nodes], edges = [...bundle.edges], floors = [...bundle.floors];
  const pois = new Map(bundle.pois.map(poi => [poi.id, poi]));
  const publicNodes = new Set(bundle.edges.filter(edge => edge.mode === "walk" && edge.paid === false && edge.crossesFareBoundary === false)
    .flatMap(edge => [edge.from, edge.to]));
  const concourse = bundle.nodes.filter(node => node.floorId === B1 && publicNodes.has(node.id));
  for (const { prefix, lane, load } of lanes) {
    const id = (local: string) => `rail:${prefix}:${local}`;
    const deferred = load !== undefined;
    // #2255: a representative lane has no public source for its access, so its edges are unverified (not routable,
    // no greybox passage) and its gates and platforms stay search-only, as on the default page.
    const surveyed = lane.status !== "representative";
    const levelId = (level: string) => level === B1 ? B1 : id(level);
    const evidence = (sourceId: string): EvidenceRef => ({
      sourceIds: bundle.sources.some(source => source.id === sourceId) ? [sourceId] : [],
      method: `${lane.status} game preview: ${prefix} / ${sourceId}`,
      checkedDate: lane.sources.find(source => source.id === sourceId)!.read_date.slice(0, 10),
    });
    const positions = new Map<string, Node | null>();
    const paid = new Map<string, boolean>();
    const add = (local: string, kind: "ticket_gate" | "platform", floorId: string, point: XYZ | null, isPaid: boolean, source: string, label: Names, poiId: string | null = id(local)) => {
      positions.set(local, null);
      if (!point) return;
      const [x, y, z] = point;
      const node: Node = { id: id(local), floorId, position: { x, y, z: null }, renderZ: z, kind, inOut: "inside", sourceRefs: [] };
      nodes.push(node);
      positions.set(local, node);
      paid.set(node.id, isPaid);
      if (poiId === null || (kind === "ticket_gate" && isPaid && poiId === id(local))) return;
      const existing = pois.get(poiId);
      const localized = existing?.names ?? [];
      const poi: Poi = { id: poiId, category: kind, aliases: [], ...existing,
        names: [...localized, ...names(label).filter(name => !localized.some(item => item.lang === name.lang))],
        floorId, displayPosition: node.position, connectorNodeIds: [...(existing?.connectorNodeIds ?? []), ...(surveyed ? [node.id] : [])],
        paid: isPaid, evidence: evidence(source), ...(lane.status === "representative" ? { notes: previewNote } : {}) };
      delete poi.approximatePosition;
      pois.set(poiId, poi);
    };
    const connect = (a: Node, b: Node, mode: Edge["mode"], source: string, verified = surveyed, direction: Edge["direction"] = "both") => {
      const p = a.position, q = b.position;
      const isPaid = (paid.get(a.id) ?? false) && (paid.get(b.id) ?? false);
      const step = mode === "stairs" || mode === "escalator";
      edges.push({
        id: `${a.id}__${b.id}${mode === "escalator" || mode === "elevator" ? `__${mode}` : ""}`,
        from: a.id, to: b.id, direction, mode,
        lengthM: stableHypot(p.x - q.x, p.y - q.y, (a.renderZ ?? 0) - (b.renderZ ?? 0)),
        geometry: [p, q], geometryZ: "symbolic", paid: isPaid, crossesFareBoundary: mode === "gate",
        wheelchair: step ? false : null, steps: step, hours: null, closed: false,
        verification: verified ? "verified" : "unverified", geometryEvidence: evidence(source), accessEvidence: evidence(source),
        attributes: { deferredScene: deferred },
      });
    };
    for (const level of lane.levels) {
      if (level.id === B1) continue;
      floors.push({ id: levelId(level.id), operatorId: lane.operator, sourceLabels: [], ordinal: null,
        intermediate: false, elevationM: null, elevationSource: "symbolic", renderElevationM: level.z_m,
        displayNames: names({ ja: level.label, en: level.label }) });
    }
    // Illustrative crossings supply scene anchors only, without POIs or automatic E27 walks.
    const illustrativeGates = new Set(lane.connectors
      .filter(link => link.kind === "gate" && link.access === "illustrative")
      .flatMap(link => [link.from, link.to]));
    for (const gate of lane.gates) {
      const illustrative = illustrativeGates.has(gate.id);
      const floor = gate.positionId ? levelId(gate.level!) : gate.side === "public" ? B1 : levelId(lane.levels.find(level => level.z_m === gate.position?.[2])?.id ?? B1);
      add(gate.id, "ticket_gate", floor, gate.position, gate.side === "paid", gate.source,
        { ja: `${lane.line.ja} 改札`, en: `${lane.line.en} gate` }, illustrative ? null : gate.poiId ?? undefined);
      const node = positions.get(gate.id);
      if (illustrative || gate.side !== "public" || !node) continue;
      const distance = (candidate: Node) => stableHypot(candidate.position.x - node.position.x, candidate.position.y - node.position.y);
      const nearest = concourse.reduce((a, b) => distance(a) <= distance(b) ? a : b);
      // The walk to the nearest E27 node is invented, whatever the gate's own source (#2255 A6).
      connect(nearest, node, "walk", gate.source, false);
    }
    for (const platform of lane.platforms) {
      const point = platform.centerline?.[0];
      const level = lane.levels.find(level => level.id === platform.level)!;
      add(platform.id, "platform", levelId(platform.level), point ? [...point, level.z_m] : null, true, platform.source,
        { ja: `${lane.line.ja} ${platform.number}番線`, en: `${lane.line.en} platform ${platform.number}` }, platform.poiId);
    }
    for (const landing of lane.paidConcourseNodes ?? []) {
      const [x, y] = landing.position;
      const level = lane.levels.find(level => level.id === landing.level)!;
      const node: Node = { id: id(landing.id), floorId: levelId(level.id), position: { x, y, z: null },
        renderZ: level.z_m, kind: "junction", inOut: "inside", sourceRefs: [] };
      nodes.push(node);
      positions.set(landing.id, node);
      paid.set(node.id, true);
    }
    for (const link of lane.connectors) {
      const a = positions.get(link.from), b = positions.get(link.to);
      if (a === undefined || b === undefined) throw new Error(`Rail lane ${prefix}: unknown connector ${link.from} → ${link.to}`);
      if (a && b && link.access !== "illustrative") {
        connect(a, b, link.kind === "lift" ? "elevator" : link.kind, link.source,
          link.access === "sourced" || surveyed, link.direction === "from-to" ? "forward" : "both");
      }
    }
  }
  return { ...bundle, floors, nodes, edges, pois: [...pois.values()] };
}

/** Lane modules export a default builder under the same filename stem as their JSON. */
export function attachRailScene(ctx: SceneContext, scene: StationScene): StationScene {
  const V = ctx.THREE.Vector3;
  const point = ([x, y, z]: XYZ) => new V(...ctx.enuToRenderer({ x, y, z }));
  // #2255: a representative lane's access is unverified, so its opening is not cut through the station wall.
  const openings = lanes.flatMap(({ lane }) => lane.status === "representative" ? [] : (lane.openings ?? []).map(opening => {
    const [x, y] = opening.along;
    return { center: point(opening.position), along: new V(x, 0, -y), across: new V(y, 0, x),
      width: opening.width_m, depth: opening.depth_m, height: opening.height_m };
  }));
  const queued = lanes.flatMap(({ lane, load }) => {
    if (!load) return [];
    const anchors = lane.gates.flatMap(gate => gate.position ? [point(gate.position)] : []);
    return [{ lane, load, anchors }];
  });
  const mounted = mountRailChunks(ctx, withPreviewPlatforms(ctx, scene), queued, 24);
  const hoarding = buildAccessFences(ctx.THREE, CLOSED_ACCESS, (x, y, z) => point([x, y, z]), undefined, true);
  mounted.root.add(hoarding.visual, hoarding.collider);
  return {
    ...mounted,
    openings,
    colliders: [...(mounted.colliders ?? []), hoarding.collider],
    dispose() {
      hoarding.dispose();
      mounted.dispose();
    },
  };
}

/**
 * Astra parity (#2204): lanes without a scene module get walkable rally platforms with the station, so the greybox
 * keeps only the walks between them. `?skin=legacy` keeps the greybox-only preview.
 */
function withPreviewPlatforms(ctx: SceneContext, scene: StationScene): StationScene {
  if (typeof location !== "undefined" && new URLSearchParams(location.search).get("skin") === "legacy") return scene;
  const built = lanes.filter(({ lane, load }) => !load && lane.platforms.some(platform => platform.centerline && platform.width_m))
    .map(({ lane }) => buildPreviewPlatforms(ctx, lane));
  if (!built.length) return scene;
  for (const chunk of built) scene.root.add(chunk.root);
  return {
    ...scene,
    walkable: [...scene.walkable, ...built.flatMap(chunk => chunk.walkable)],
    dispose() {
      for (const chunk of built) chunk.dispose();
      scene.dispose();
    },
  };
}
