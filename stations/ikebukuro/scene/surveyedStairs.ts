import type * as Three from "three";
import { roleOf } from "@gteki/scene-api";

// One measured horizontal tread per flight, in ascending order on each edge. These are the
// middle nose and the XY of the next one at the middle nose's TP. Keep the full dressing_anchors.json
// in the source check only. Each quad is two EF_35 triangles of 53394576_ubld_6697_op.gml.
// stair068 is present in the survey even though the decorative kit has no matching strip.
type Tread = readonly [id: string, tp: number, ae: number, an: number, be: number, bn: number,
  ce: number, cn: number, de: number, dn: number];
export const surveyedTreads: Readonly<Record<string, readonly Tread[]>> = {
  w_n__x18: [
    ["stair069", 28.566, -98.676, 156.031, -96.33, 155.023, -98.558, 156.307, -96.212, 155.298],
    ["stair070", 29.884, -93.683, 157.965, -94.748, 155.487, -93.414, 157.849, -94.48, 155.371],
    ["stair071", 32.02, -97.291, 153.341, -96.208, 155.86, -97.563, 153.459, -96.481, 155.977],
  ],
  e_low__x35: [
    ["stair017", 28.065, 148.682, 23.782, 147.554, 22.322, 148.942, 23.581, 147.815, 22.121],
    ["stair051", 30.259, 152.754, 20.638, 151.627, 19.178, 153.015, 20.437, 151.887, 18.976],
  ],
  s39_f__x39: [
    ["stair003", 26.88, 174.431, -171.864, 172.884, -170.741, 174.236, -172.133, 172.689, -171.01],
    ["stair023", 28.372, 173.903, -175.516, 172.016, -175.822, 173.955, -175.84, 172.069, -176.147],
    ["stair055", 29.673, 174.096, -181.389, 172.89, -180.47, 173.939, -181.595, 172.733, -180.676],
    ["stair060", 30.717, 171.035, -181.629, 171.923, -180.456, 170.828, -181.472, 171.716, -180.299],
    ["stair068", 32.183, 171.616, -178.433, 172.179, -179.833, 171.82, -178.413, 172.382, -179.813],
  ],
  ne_k__x32: [
    ["stair005", 26.49, 158.052, 100.604, 160.89, 99.447, 158.128, 100.915, 160.966, 99.758],
    ["stair014", 28.171, 158.231, 105.252, 161.251, 105.703, 158.187, 105.547, 161.207, 105.999],
    ["stair056", 31.006, 157.165, 112.375, 160.186, 112.827, 157.121, 112.672, 160.142, 113.124],
  ],
  ne_j__x25: [
    ["stair011", 27.82, 109.153, 114.193, 112.124, 113.488, 109.222, 114.486, 112.193, 113.782],
    ["stair052", 30.946, 110.675, 120.611, 113.646, 119.906, 110.745, 120.902, 113.715, 120.197],
  ],
  e_hall_stair_top__e_hall_stair_foot: [
    ["stair016", 27.487, 116.547, 30.448, 115.984, 32.995, 116.223, 30.376, 115.66, 32.924],
  ],
  s41_stair_foot__s41_stair_top: [
    ["stair001", 26.358, 71.695, -68.756, 74.567, -68.992, 71.721, -68.432, 74.594, -68.668],
  ],
  s38_j__s41_j: [
    ["stair002", 27.539, 58.09, -74.124, 58.446, -69.792, 57.763, -74.097, 58.119, -69.765],
  ],
  sp_e__s38_w: [
    ["stair024", 28.462, 17.164, -60.379, 16.302, -70.867, 17.466, -60.404, 16.604, -70.891],
  ],
  n_top__n_low: [
    ["stair025", 28.301, 55.944, 131.783, 53.321, 125.683, 56.23, 131.62, 53.622, 125.553],
  ],
};

function attached(root: Three.Object3D, mesh: Three.Mesh): boolean {
  for (let o: Three.Object3D | null = mesh; o; o = o.parent) {
    if (!o.visible) return false;
    if (o === root) return true;
  }
  return false;
}

/** QA only. Inspect the current draw geometry of the original shell meshes. Never use
 * a procedural rail, a kit strip, an invisible walk support or another stair in the same batch. */
export function surveyedStairChecks(THREE: typeof Three, root: Three.Object3D, shell: readonly Three.Mesh[]) {
  const checks = new Map<string, (path: readonly Three.Vector3[], radius: number) => boolean>();
  const at = (e: number, n: number, tp: number) => new THREE.Vector3(e, tp, -n);
  const vertex = new THREE.Vector3();
  function hasTread(corners: Three.Vector3[]) {
    const faces = new Set<number>();
    for (const mesh of shell) {
      if (mesh.userData.gteki_source !== "plateau" || roleOf(mesh) !== "stairs_ramps" || !attached(root, mesh)
          || Array.isArray(mesh.material) || !mesh.material.visible) continue;
      mesh.updateWorldMatrix(true, false);
      const { index, drawRange, attributes: { position } } = mesh.geometry;
      if (!position) continue;
      const end = Math.min(drawRange.start + drawRange.count, index?.count ?? position.count);
      for (let i = drawRange.start; i + 2 < end; i += 3) {
        let mask = 0;
        for (let j = i; j < i + 3; j++) {
          vertex.fromBufferAttribute(position, index ? index.getX(j) : j).applyMatrix4(mesh.matrixWorld);
          // Survey coordinates are on a millimetre grid. Match the same grid point after Float32 export.
          const k = corners.findIndex(p => p.distanceToSquared(vertex) < 0.0005 ** 2);
          if (k < 0) break;
          mask |= 1 << k;
        }
        // AB and CD are the two nosings. Both ABC + BCD or ABD + ACD tile the whole tread.
        faces.add(mask);
        if ((faces.has(7) && faces.has(14)) || (faces.has(11) && faces.has(13))) return true;
      }
    }
    return false;
  }
  for (const [id, flights] of Object.entries(surveyedTreads)) {
    checks.set(id, (path, radius) => {
      const segment = new THREE.Line3(), nearest = new THREE.Vector3();
      let previous = 0;
      for (const [, tp, ae, an, be, bn, ce, cn, de, dn] of flights) {
        const corners = [at(ae, an, tp), at(be, bn, tp), at(ce, cn, tp), at(de, dn, tp)];
        const centre = corners.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(0.25);
        // Measure along the drawn step, including the approach at x35 and every turn at x39.
        let length = 0, best = Infinity, along = 0;
        for (let i = 1; i < path.length; i++) {
          segment.set(path[i - 1]!, path[i]!);
          const run = segment.distance();
          if (!Number.isFinite(run)) return false;
          if (run === 0) continue;
          const t = segment.closestPointToPointParameter(centre, true);
          const d2 = segment.at(t, nearest).distanceToSquared(centre);
          if (d2 < best) { best = d2; along = length + t * run; }
          length += run;
        }
        // The route may cross a very wide flight (stair024, 10.5 m) well off its centre.
        const reach = radius * Math.max(1, corners[0]!.distanceTo(corners[1]!) / 5);
        if (!(along > previous && along < length && best <= reach * reach) || !hasTread(corners)) return false;
        previous = along;
      }
      return flights.length > 0;
    });
  }
  return checks;
}
