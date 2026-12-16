// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { Matrix4, Mesh, Vector3, type BufferGeometry, type Object3D } from "three";
import type { StationBundle, Vec3N } from "@gteki/schema";
import { stationLevelPlan } from "../explorer/stationLevels.ts";

/** Two independent projections in local E, N metres. Overlap is neither a height match nor a connection. */
export type SurveyFootprint = {
  station: "ikebukuro" | "shinjuku";
  triangles: Float64Array;
  /** One T.P. value per surveyed vertex. The separate station traces have no survey height. */
  heights?: Float64Array;
  walks: Array<{ paid: boolean; xy: number[] }>;
  points: Array<{ kind: "exit" | "gate"; id: string; x: number; y: number }>;
};

// The first render may still be pending. Compute the transform without updating the live scene or its dirty flags.
function worldMatrix(mesh: Object3D): Matrix4 {
  const result = new Matrix4(), local = new Matrix4();
  for (let obj: Object3D | null = mesh; obj; obj = obj.parent) {
    if (!obj.matrixWorldAutoUpdate) return result.premultiply(obj.matrixWorld);
    result.premultiply(obj.matrixAutoUpdate ? local.compose(obj.position, obj.quaternion, obj.scale) : obj.matrix);
  }
  return result;
}

/** buildUndergroundSection stores indexed, recentred positions. Slot 0 is the original FloorSurface set,
 * including slopes. Ignore the shader's elevation cut, edges, closure faces and optional city context. */
function floors(root: Object3D, station: string) {
  const mesh = root.children.find(o => o.name === station + "-section-surfaces");
  if (!(mesh instanceof Mesh)) return null;
  const geometry: BufferGeometry = mesh.geometry;
  const index = geometry.index, pos = geometry.getAttribute("position");
  const [group, extra] = geometry.groups.filter(g => g.materialIndex === 0);
  if (!index || pos?.itemSize !== 3 || !group || extra) return null;
  const { start, count } = group;
  if (start < 0 || start % 3 !== 0 || count <= 0 || count % 3 !== 0 || start + count > index.count) return null;
  const matrix = worldMatrix(mesh), p = new Vector3(), xy = new Float64Array(count * 2);
  const heights = new Float64Array(count);
  for (let i = 0; i < count; ++i) {
    const v = index.getX(start + i);
    if (!Number.isInteger(v) || v < 0 || v >= pos.count) return null;
    p.fromBufferAttribute(pos, v).applyMatrix4(matrix);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return null;
    xy[2 * i] = p.x;
    xy[2 * i + 1] = -p.z;
    heights[i] = p.y;
  }
  return { triangles: xy, heights };
}

const bad = (p: Vec3N) => !Number.isFinite(p.x) || !Number.isFinite(p.y) || (p.z !== null && !Number.isFinite(p.z));

/** Pass only the session's public base, never its expanded preview bundle. Shinjuku E27 is JGD2011 2D:
 * its symbolic storeys have no relationship to PLATEAU T.P. and are deliberately discarded in plan. */
export function surveyFootprint(root: Object3D, origin: readonly number[], station: string, base: StationBundle): SurveyFootprint | null {
  if (station !== "ikebukuro" && station !== "shinjuku") return null;
  const s = base.station, frame = s.origin;
  if (s.synthetic !== false || s.id !== station || s.frame !== "ENU" || frame.datum !== "JGD2011" ||
      !Array.isArray(origin) || origin.length !== 3 || !origin.every(Number.isFinite) || origin[0] !== frame.lat || origin[1] !== frame.lon || origin[2] !== 0) return null;
  if (station === "ikebukuro" ? frame.crs !== "EPSG:6697" || frame.hM !== 0 : frame.crs !== "EPSG:6668" || frame.hM !== null) return null;
  const file = base.dataFiles?.find(f => f.id === "plateau-section");
  const source = base.sources.find(item => item.id === file?.sourceIds[0]);
  if (root.name !== station + "-underground-section" || root.userData.preview !== "section" ||
      source?.rights !== "REUSABLE_WITH_CONDITIONS" || !Object.values(source.sha256 ?? {}).includes(root.userData.sourceSha256)) return null;

  // An expansion can include verified-looking preview geometry. Both public base networks have exactly
  // one source of horizontal geometry. Reject a mixed network, or a bad vertex before duplicate removal.
  const network = station === "ikebukuro" ? "plateau-ubld-13116" : "mlit-hokonavi-e27-nwd";
  if (base.nodes.some(n => bad(n.position) || !n.sourceRefs.some(r => r.sourceId === network)) ||
      base.edges.some(e => !e.geometryEvidence.sourceIds.includes(network) || e.geometry?.some(bad))) return null;
  const plan = stationLevelPlan(base, source.id);
  if (!plan?.walks.length) return null;
  const { walks, points } = plan;
  const survey = floors(root, station);
  if (!survey) return null;

  // A published route can end at a nearby junction (Tobu Central 2). Do not plot it as the gate.
  const nodes = new Map(base.nodes.map(n => [n.id, n]));
  const pois = new Map(base.pois.map(p => [p.id, p]));
  const exact = points.filter(({ id, kind, x, y }) => {
    const poi = pois.get(id);
    return poi && !poi.approximatePosition && poi.connectorNodeIds.some(key => {
      const n = nodes.get(key);
      return n && n.position.x === x && n.position.y === y &&
        (kind === "gate" ? n.kind === "ticket_gate" : n.kind === "exit" || n.kind === "stair_end");
    });
  });
  return { station, ...survey, walks, points: exact };
}
