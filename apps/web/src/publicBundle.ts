import type { StationBundle } from "@gteki/schema";

/**
 * The preview as the planner and search may use it (#2255). A link the preview added counts only when its access
 * evidence names a public source; an authored walk lists none and is drawn, not routed. A place the preview tied to
 * its own geometry goes back to its public record, or is search-only when it has none. The guided walks the app
 * offers use the full preview instead (`LoadedStation.guideBundle`).
 */
export function publicBundle(preview: StationBundle, base: StationBundle): StationBundle {
  const edges = new Set(base.edges.map((e) => e.id)), nodes = new Set(base.nodes.map((n) => n.id));
  const pois = new Map(base.pois.map((p) => [p.id, p]));
  return {
    ...preview,
    edges: preview.edges.map((e) => edges.has(e.id) || e.verification !== "verified" || e.accessEvidence?.sourceIds.length
      ? e : { ...e, verification: "geometry_only" }),
    pois: preview.pois.map((p) => p.connectorNodeIds.every((id) => nodes.has(id)) ? p
      : pois.get(p.id) ?? { ...p, connectorNodeIds: [] }),
  };
}
