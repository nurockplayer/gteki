// The next preview builds department-store basements inside the PLATEAU B1 shell. Where a store floor claims
// space that no station walk crosses, the station ceiling and its tube lights give way to the store's own ceiling.
import type * as THREE_NS from "three";
import { cutRegions, type CutRegion, type PortalCutResources } from "../../../apps/web/src/explorer/portalCut.ts";
import type { DepatoLayout, PlanPoint } from "./depato/layout.ts";

type ThreeNS = typeof THREE_NS;
interface StationGraph { edges: { geometry?: { x: number; y: number; z: number }[] }[] }

const CEILING_ROLES = new Set(["ceiling", "light_fixtures"]);

/**
 * Remove the station's ceiling and ceiling-light triangles inside every built basement floor plate, from the floor
 * up to the next store floor. A plate that a station walk edge crosses shares a public passage with the station;
 * the store's own rollout cut handles it, so it is left alone here (#1980).
 */
export function cutDepatoCeilings(THREE: ThreeNS, root: THREE_NS.Object3D, layouts: readonly DepatoLayout[], graph: StationGraph): PortalCutResources {
  const resources: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  // Station walk geometry in renderer x, height, z, sampled at least once a metre.
  const walk = graph.edges.flatMap(({ geometry = [] }) => geometry.slice(1).flatMap((b, i) => {
    const a = geometry[i]!, steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    return Array.from({ length: steps + 1 }, (_, s) => {
      const t = s / steps;
      return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, -(a.y + (b.y - a.y) * t)] as const;
    });
  }));
  const regions: CutRegion[] = [];
  for (const plan of layouts) plan.floors.forEach((floor, i) => {
    if (!floor.level.startsWith("B")) return;
    const plate = plan.plate(floor.level), low = plan.height(floor.level);
    const above = plan.floors[i + 1], high = above ? plan.height(above.level) : low + 4.5;
    if (walk.some(([x, y, z]) => y > low - 0.5 && y < high && plate.contains([x, z]))) return;
    regions.push(...prisms(THREE, plate.footprint, low, high));
  });
  if (regions.length) cutRegions(root, regions, resources, new Set(), false);
  return resources;
}

/** One vertical prism per triangle of the plate outline, between two heights. */
function prisms(THREE: ThreeNS, footprint: readonly PlanPoint[], low: number, high: number): CutRegion[] {
  const points = footprint.map(([x, z]) => new THREE.Vector2(x, z));
  const cross = (a: THREE_NS.Vector2, b: THREE_NS.Vector2, x: number, z: number) => (b.x - a.x) * (z - a.y) - (b.y - a.y) * (x - a.x);
  return THREE.ShapeUtils.triangulateShape(points, []).map(indices => {
    const triangle = indices.map(i => points[i]!);
    const sign = Math.sign(cross(triangle[0]!, triangle[1]!, triangle[2]!.x, triangle[2]!.y));
    const xs = triangle.map(p => p.x), zs = triangle.map(p => p.y);
    return {
      key: {}, clip: null,
      bounds: new THREE.Box3(new THREE.Vector3(Math.min(...xs) - 0.01, low, Math.min(...zs) - 0.01),
        new THREE.Vector3(Math.max(...xs) + 0.01, high, Math.max(...zs) + 0.01)),
      planes: [p => p.y - low, p => high - p.y,
        ...triangle.map((a, i) => (p: THREE_NS.Vector3) => sign * cross(a, triangle[(i + 1) % 3]!, p.x, p.z))],
      accepts: () => true,
      rejectsMesh: mesh => !CEILING_ROLES.has(mesh.userData.gteki_role ?? mesh.name),
    };
  });
}
