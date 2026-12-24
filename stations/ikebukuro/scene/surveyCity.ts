// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import * as THREE from "three";

// Source: MLIT PLATEAU Toshima bldg 53394576 / 53394577 (station.json street-context).
// JGD2011 origin 35.7297, 139.7114, hM 0. Both GLBs already encode metres as (E, TP, -N).
// 出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成
const TILES = /^ctx_bldg_t0[01]_0[01]$/;
const LANDMARKS = new Set(["seibu", "parco", "pparco", "tobu", "lumine", "esola"]);

function building(mesh: THREE.Mesh): boolean {
  const data = mesh.userData;
  if (data.gteki_role !== "context" || data.visual_only !== true || data.navigation_use !== "NOT_FOR_ROUTING") return false;
  if (TILES.test(mesh.name)) {
    return data.kind === "building" && data.station_id === "ikebukuro" && data.frame_id === "ikebukuro-station-enu-v0"
      && Array.isArray(data.source_ids) && data.source_ids.length > 0
      && data.source_ids.every((id: string) => /^plateau-13116-bldg-5339457[67]$/.test(id));
  }
  // The pilot removes four original features before installing the six LOD2 partitions from
  // build_landmarks.mjs. Only these shells, never their signs, the backing plane or Sunshine's
  // mixed authored/PLATEAU mass. The partition names are not surveyed shop boundaries.
  return mesh.parent?.name === "landmarks-next" && data.lod === "LOD2" && LANDMARKS.has(data.name)
    && mesh.name === "ctx_bldg_landmark_" + data.name;
}

// Bake pending transforms without calling updateMatrixWorld on a detached or live street layer.
function worldOf(mesh: THREE.Mesh): THREE.Matrix4 {
  const world = new THREE.Matrix4(), local = new THREE.Matrix4();
  for (let node: THREE.Object3D | null = mesh; node; node = node.parent) {
    if (!node.matrixWorldAutoUpdate) return world.premultiply(node.matrixWorld);
    world.premultiply(node.matrixAutoUpdate ? local.compose(node.position, node.quaternion, node.scale) : node.matrix);
  }
  return world;
}

/**
 * Extract the display-only exterior shells from one loaded street-context root. Its visibility is
 * camera-gated, while hidden descendants are superseded meshes. Read the current geometry and
 * index, including any preview door cuts. No new walk surfaces, landmarks or navigation evidence.
 * The caller owns the resulting geometry and must dispose it when the layer is removed.
 */
export function surveyCity(context: THREE.Object3D): THREE.BufferGeometry | null {
  const parts = new Map<string, { mesh: THREE.Mesh; start: number; count: number }>();
  let vertices = 0;
  function visit(node: THREE.Object3D) {
    if (node !== context && !node.visible) return;
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && !parts.has(mesh.name) && building(mesh)
      && !(mesh as THREE.InstancedMesh).isInstancedMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      const geometry = mesh.geometry, position = geometry.getAttribute("position");
      if (position) {
        const { start, count } = geometry.drawRange;
        const available = (geometry.index?.count ?? position.count) - start;
        const n = 3 * Math.floor(Math.min(available, count) / 3);
        if (n > 0) {
          parts.set(mesh.name, { mesh, start, count: n });
          vertices += n;
        }
      }
    }
    for (const child of node.children) visit(child);
  }
  visit(context);
  if (!vertices) return null;

  // One owned allocation, no interleaved normals, de-indexed clones or arrays of JS numbers.
  const xyz = new Float32Array(vertices * 3), point = new THREE.Vector3();
  let offset = 0;
  for (const { mesh, start, count } of parts.values()) {
    const matrix = worldOf(mesh), order = matrix.determinant() < 0 ? [0, 2, 1] : [0, 1, 2];
    const position = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
    for (let i = start; i < start + count; i += 3) {
      for (let k = 0; k < 3; k++) {
        const j = i + order[k]!;
        point.fromBufferAttribute(position, index ? index.getX(j) : j).applyMatrix4(matrix).toArray(xyz, offset);
        offset += 3;
      }
    }
  }
  const city = new THREE.BufferGeometry();
  city.setAttribute("position", new THREE.BufferAttribute(xyz, 3));
  city.computeBoundingBox();
  return city;
}
