// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { placeCatalogPart } from "./catalog-placement.ts";

/** Merge stationary cabinets in this hall into one finish palette. The printed
 * surfaces stay instanced per skin. Collision remains with the station. */
export function placeEquipmentBank(root: THREE.Group, variants: [THREE.Group, THREE.Matrix4[]][]) {
  const solids: { node: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>, matrices: THREE.Matrix4[] }[] = [];
  for (const [part, matrices] of variants) {
    part.updateMatrixWorld(true);
    const printed = new THREE.Group();
    part.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material.name === "graphics") {
        const face = new THREE.Mesh(node.geometry, node.material);
        face.applyMatrix4(node.matrixWorld);
        printed.add(face);
      } else solids.push({ node, matrices });
    });
    placeCatalogPart(root, printed, matrices);
  }
  const palette = new Uint8Array(solids.length * 4);
  const pieces = solids.flatMap(({ node: { geometry, material, matrixWorld }, matrices }, i) => {
    const piece = new THREE.BufferGeometry();
    piece.setIndex(geometry.index);
    for (const key of ["position", "normal"]) piece.setAttribute(key, geometry.getAttribute(key).clone());
    piece.applyMatrix4(matrixWorld);
    const count = piece.getAttribute("position").count;
    const colors = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    // Bake the falloff below the ceiling strips into the shared finish.
    // Keep the printed atlas and illuminated controls at their authored values.
    const steel = material.name === "brushed";
    const shell = steel || material.name === "enamel" || material.name === "lacquer" || material.name === "graphite";
    const position = piece.getAttribute("position");
    for (let j = 0; j < count; j++) {
      material.color.toArray(colors, j * 3);
      if (shell) {
        const h = Math.min(1, Math.max(0, position.getY(j) / 1.1));
        const light = 0.46 + 0.64 * h;
        for (let k = 0; k < 3; k++) colors[j * 3 + k] = colors[j * 3 + k]! * light;
      }
      uv[j * 2] = (i + 0.5) / solids.length;
      uv[j * 2 + 1] = 0.5;
    }
    palette.set([0, Math.round((steel ? 0.29 : material.roughness) * 255), Math.round((steel ? 0.8 : material.metalness) * 255), 255], i * 4);
    piece.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    piece.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return matrices.map((matrix, j) => (j === matrices.length - 1 ? piece : piece.clone()).applyMatrix4(matrix));
  });
  const map = new THREE.DataTexture(palette, solids.length, 1);
  map.needsUpdate = true;
  const finish = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 1, roughness: 1, metalnessMap: map, roughnessMap: map,
  });
  root.add(new THREE.Mesh(mergeGeometries(pieces), finish));
}
