// Exit 32 street opening (2026-12-17 JST): surveyed closure with a visual cut allowance. context.ts cuts the street context to it; the visual
// lining and rails round it belong to scene.ts. Nothing here is walkable, a collider, a camera blocker or a route.
export type EnuXY = readonly [number, number];

/**
 * PLATEAU ubld 53394576 (`53394576_ubld_6697_op.gml`, sha256 38f17964…ac09; building ubld_6115731d-c05d-42eb-89c2-4fcc1b7a332e,
 * 13116-ubld-1, LOD 4.1, created 2024-03-15), `ClosureSurface_1`, reprojected to station ENU (x east, y north, m; z = TP).
 * Read 2026-12-17 JST. The closure is flat at TP 32.426.
 * - inner: the open stair top, polygons 17 and 18 (poly-23553e4f…, poly-d04d14e2…), 3.055 m × 7.737 m.
 * - surveyOuter: the nominal 0.10 m ring round it, polygons 227–234 (poly-6fc29866… to poly-c76e7dc0…), 3.255 m × 7.936 m.
 * Corner order is the extract's. The graph's `ne_k__x32` flight (sampled on PLATEAU, 2026-10-22) runs 0.79–1.02 m west of
 * this opening's axis. The graph stays as it is. Its exit node x32 (157, 115.5) lies 0.19 m inside the inner opening.
 */
const surveyOuter: readonly EnuXY[] = [[156.563, 115.726], [157.737, 107.877], [160.956, 108.358], [159.781, 116.208]];

// Millimetre-rounded corners leave just 99.345 mm perpendicular to the south edge.
// Give the street cut and its flush stone return one source grid unit of seam allowance.
// For this CCW ring, intersect the two outward parallel offsets at each corner:
// dot(displacement, normal) = 1 mm on BOTH sides. Never move the surveyed stair edge.
function visualRim(): readonly EnuXY[] {
  const normals = surveyOuter.map(([x, y], i) => {
    const [u, v] = surveyOuter[(i + 1) % surveyOuter.length]!;
    const length = Math.hypot(u - x, v - y);
    return [(v - y) / length, (x - u) / length] as const;
  });
  return surveyOuter.map(([x, y], i): EnuXY => {
    const [ax, ay] = normals[(i + normals.length - 1) % normals.length]!, [bx, by] = normals[i]!;
    const miter = 0.001 / (1 + ax * bx + ay * by);
    return [x + miter * (ax + bx), y + miter * (ay + by)];
  });
}

export const X32_MOUTH = {
  edgeId: "ne_k__x32",
  /** Closure, ring and stair top, TP. */
  top: 32.426,
  /** Street slab underside next to the opening (RoofSurface and wall tops at the south ring), TP. */
  lowerCeiling: 31.755,
  inner: [[157.821, 107.99], [160.842, 108.442], [159.697, 116.094], [156.677, 115.642]] as readonly EnuXY[],
  surveyOuter,
  /** Rendering only. Shared by context trimming and the lining to avoid a gap. */
  outer: visualRim(),
  /** The street cut reaches this far over the closure. This removes the road lid that sits 32.08–32.24 m high in both GLB tiers. */
  lid: 0.05,
  /** Clear headroom over the stair top: the lead's limit for clipping context walls (brief 2026-12-17 JST). */
  headroom: 34.9,
  /** Roof of the context block ctx_bldg_t01_01 over the exit, TP (isp32 probe, low tier). Kept. */
  roof: 35.1,
} as const;

/** Signed distance (m, + inside) to each side of a convex ENU ring, whatever its winding. */
export function ringSides(ring: readonly EnuXY[]): ((x: number, y: number) => number)[] {
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = (a[1] - b[1]) / len, ny = (b[0] - a[0]) / len;
    if ((cx - a[0]) * nx + (cy - a[1]) * ny < 0) { nx = -nx; ny = -ny; }
    return (x: number, y: number) => (x - a[0]) * nx + (y - a[1]) * ny;
  });
}

/** Signed distance (m, + inside) from an ENU point to a convex ring: the smallest of its sides. */
export const ringDistance = (ring: readonly EnuXY[]) => {
  const sides = ringSides(ring);
  return (x: number, y: number) => Math.min(...sides.map(f => f(x, y)));
};
