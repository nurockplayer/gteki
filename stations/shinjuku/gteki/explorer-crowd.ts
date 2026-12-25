/**
 * Shinjuku's explorer commuters (#938): the station graph's verified walk, stairs, ramp and gate edges,
 * reshaped for Ikebukuro's `buildCrowd` (the instanced crowd, not the lane app's per-agent `createCrowd`).
 * Pure: no three.js import (crowd.ts is imported for types only) and no renderer frame here.
 */
import type { StationBundle } from "@gteki/schema";
import type { buildCrowd, Lane } from "../../ikebukuro/scene/crowd.ts";

/** The crowd builder's own edge shape, which crowd.ts keeps private. */
type CrowdEdge = Parameters<typeof buildCrowd>[1][number];

/** Walking modes only. `buildCrowd` walks every kept edge in both directions, so escalators and lifts are out. */
const WALK_MODES: readonly string[] = ["walk", "stairs", "ramp", "gate"];
/** Half-width of the constant lane per mode (m). The crowd keeps 0.2 m of it as shoulder room: 0.6 / 0.25. */
const HALF_WIDTH_M: Record<string, number> = { walk: 0.8, stairs: 0.45, ramp: 0.8, gate: 0.8 };

/** Id prefix of the `?next=1` street runs below. */
const STREET_ID = "street:";

export const EXIT_1_OPENING_WALK = {
  id: "e:b503c7d9461a4f239a60bbd4011022e9",
  forward: false,
  inCorridor: ({ x, z }: { x: number; z: number }) => z >= -212 && z <= -199 && Math.abs(x + 59.5) < 1,
  // The seeded start stays on the station's own paths (2026-12-16 JST). Street runs (`previewStreetCrowd`) start empty and fill by
  // out-of-view relocation, so they take no one from the station's start and the walker held at Exit 1 stays the same commuter.
  // Each arrival there takes the direction fewer of the run's walkers have, so the same fixed pool walks them both ways.
  seeds: (pathId: string) => !pathId.startsWith(STREET_ID),
};

/**
 * The walkable part of `bundle` as `buildCrowd` input: mode/verification/closure/presence filtered edges and
 * one constant lane each. Shinjuku's edge polylines carry no heights (`z: null`), which `buildCrowd` would
 * skip whole, so the two end points take their z from the node they join via `nodeZ`.
 */
export function crowdEdges(
  bundle: Pick<StationBundle, "nodes" | "edges">,
  nodeZ: (id: string) => number,
): { edges: CrowdEdge[]; lanes: Record<string, Lane> } {
  const present = new Set(bundle.nodes.map((n) => n.id));
  const edges: CrowdEdge[] = [];
  const lanes: Record<string, Lane> = {};
  for (const e of bundle.edges) {
    const g = e.geometry;
    if (!WALK_MODES.includes(e.mode) || e.verification !== "verified" || e.closed) continue;
    if (!g?.length || !present.has(e.from) || !present.has(e.to)) continue;
    const last = g.length - 1;
    edges.push({
      id: e.id, from: e.from, to: e.to, verification: e.verification,
      geometry: g.map((p, i) => ({ x: p.x, y: p.y, z: i === 0 ? nodeZ(e.from) : i === last ? nodeZ(e.to) : p.z })),
    });
    // No surveyed PLATEAU lane exists for Shinjuku; one constant interval covers every distance.
    const w = HALF_WIDTH_M[e.mode]!;
    lanes[e.id] = { stepM: 1000, left: [w], right: [w] };
  }
  return { edges, lanes };
}

const EXIT_1 = "n:a06f3d191885497bac197b666c4daef9";
const marui = (store: "main" | "annex", from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `depato-shinjuku-marui-${store}-approach-${from + i}`);
/**
 * `?next=1` street walkers (2026-12-16 JST). These are authored, PLATEAU-fitted preview approaches from
 * depato.ts, not observed walks. Each run reuses its legs' existing geometry. The Exit 1 trunk is the one
 * shared by Isetan main/mens and Marui main/annex. Their waypoints match exactly. Isetan's last legs lie
 * within 0.3 m of Marui's long leg, so this one copy carries them all. The two Marui doors close the far ends,
 * where walkers go inside. Lanes give the PLATEAU-clear width either side of the line (left/right of travel
 * from the first node), in 5 m steps capped at 1.2 m. Both arrays have the same length, since crowd.ts indexes both
 * by the left one. They are signed lanes: a walker's centre stays 0.2 m inside each measured side, crossing the line where
 * one side has less, and the bounds ease between steps instead of jumping. They are checked against the preview asphalt, buildings and approach
 * support in street-crowd.test.ts. The other approaches are left out because they run on asphalt: Keio,
 * Lumine 1/2, NEWoMan, Takashimaya and Odakyu, and Lumine Est from Exit 1. Lumine Est's south run also
 * crosses a road band between approach-13 and approach-14, and cutting there would end walkers mid-pavement.
 */
const STREET_RUNS: readonly { nodes: readonly string[]; left: readonly number[]; right: readonly number[] }[] = [
  {
    nodes: [EXIT_1, ...marui("main", 0, 11)],
    left: [0.8, 0.45, 0.45, 0.4, 0.15, 0.3, 0.7, 1.05, 1.2, 1.2, 1.2, 1.2, 1.2, 1.1, 0.1, 0.1, 0.15, 0.2, 0.25, 0.3, 0.3, 0.35, 0.4, 0.45,
      0.85, 0.95, 1, 1.05, ...Array<number>(28).fill(1.2), 0.6, 0.55, 0.5, 0.45, 0.45, 0.4, 0.4, ...Array<number>(11).fill(1.2)],
    right: [0.65, 0.75, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.15, 0.8, 0.45, 0.35, 1.1, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 0.45, 1.2, 0.7,
      1.2, 1.2, 1.2, 1.15, 0.45, 0.5, 0.6, 0.65, 0.75, 0.8, 0.9, 0.95, 1.05, 1.1, ...Array<number>(18).fill(1.2), 0.1, 1.2,
      1.2, 0.5, ...Array<number>(9).fill(1.2), 0.15, 1.15, 0.8, 0.45, 0.25],
  },
  { nodes: [...marui("main", 11, 18), "depato-shinjuku-marui-main-street"], left: [1.2, 1.2], right: [0.45, 1.2] },
  { nodes: [...marui("annex", 11, 18), "depato-shinjuku-marui-annex-street"], left: [1.2, 1.2], right: [0.45, 1.2] },
];

/**
 * The street runs present in a `?next=1` bundle, as `buildCrowd` input to append to `crowdEdges`. A run is
 * all or nothing. Every leg must be an open, drawn-only (`geometry_only`) walk edge that the preview added (absent from `base`), with
 * no `deferredScene` flag, and a finite height at every authored point. A station node on it needs a known height from
 * `nodeZ`: undefined means its scene metadata has none and omits the run, while a known 0 is street level and kept. The lane must leave shoulder room
 * (`shoulderRoom`). The run must also start where Exit 1 or a kept run reaches. Nodes at the same
 * coordinates are one crowd node, so the annex run leaves the main run's fork. A public bundle gives nothing.
 * Graph and evidence are only read.
 */
export function previewStreetCrowd(
  preview: Pick<StationBundle, "nodes" | "edges">,
  base: Pick<StationBundle, "nodes" | "edges">,
  nodeZ: (id: string) => number | undefined,
): { edges: CrowdEdge[]; lanes: Record<string, Lane> } {
  const added = new Set(base.edges.map((e) => e.id));
  const station = new Set(base.nodes.map((n) => n.id));
  const at = new Map<string, string>();
  const node = (id: string, p: { x: number; y: number }) => {
    const key = `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
    if (!at.has(key)) at.set(key, id);
    return at.get(key)!;
  };
  const reached = new Set([EXIT_1]);
  const edges: CrowdEdge[] = [];
  const lanes: Record<string, Lane> = {};
  for (const run of STREET_RUNS) {
    const legs = run.nodes.slice(1).map((to, i) => preview.edges.find((e) => e.from === run.nodes[i] && e.to === to &&
      !added.has(e.id) && e.mode === "walk" && e.verification === "geometry_only" && !e.closed && !e.attributes?.deferredScene &&
      e.geometry?.length === 2));
    if (legs.some((e) => !e)) continue;
    const points = [legs[0]!.geometry![0]!, ...legs.map((e) => e!.geometry![1]!)];
    // Every authored point needs its own height: a missing one omits the run, never puts walkers at street 0.
    // A station node takes the caller's height for that node, the one its station paths join at, and needs a known one too.
    if (legs.some((e) => e!.geometry!.some((p) => !Number.isFinite(p.z)))) continue;
    const heights = points.map((p, i) => station.has(run.nodes[i]!) ? nodeZ(run.nodes[i]!) : p.z!);
    if (heights.some((z) => !Number.isFinite(z))) continue;
    const lane: Lane = { stepM: 5, left: [...run.left], right: [...run.right], signed: true };
    if (!shoulderRoom(lane)) continue;
    const ids = run.nodes.map((id, i) => node(id, points[i]!));
    if (!reached.has(ids[0]!)) continue;
    ids.forEach((id) => reached.add(id));
    const id = `${STREET_ID}${run.nodes[0]}>${run.nodes.at(-1)}`;
    edges.push({ id, from: ids[0]!, to: ids.at(-1)!, verification: "verified",
      geometry: points.map((p, i) => ({ x: p.x, y: p.y, z: heights[i]! })) });
    lanes[id] = lane;
  }
  return { edges, lanes };
}

/**
 * Whether a signed lane leaves a walker's shoulders room everywhere (crowd.ts `Lane.signed`): equal lengths, and for every
 * pair of intervals g metres apart (0 when adjacent) left + right + 0.35 g >= 2 x 0.2 m. Otherwise its centre bounds could
 * cross, so the run is left out rather than squeezed.
 */
function shoulderRoom({ stepM, left, right }: Lane) {
  return left.length > 0 && left.length === right.length && left.every((l, j) =>
    right.every((r, i) => l + r + 0.35 * Math.max(0, Math.abs(i - j) - 1) * stepM >= 0.4));
}
