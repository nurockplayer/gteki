// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { placeCatalogPart } from "./catalog-placement.ts";

/** A bank shares one solid housing across skins. Only their printed surfaces differ.
 * Keep linear colours per vertex and sample metalness/roughness from a small palette. */
export function placeEquipmentBank(root: THREE.Group, variants: [THREE.Group, THREE.Matrix4[]][]) {
  const solids: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  const transforms: THREE.Matrix4[] = [];
  for (const [i, [part, matrices]] of variants.entries()) {
    part.updateMatrixWorld(true);
    transforms.push(...matrices);
    const printed = new THREE.Group();
    part.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material.name === "graphics") {
        const face = new THREE.Mesh(node.geometry, node.material);
        face.applyMatrix4(node.matrixWorld);
        printed.add(face);
      } else if (i === 0) solids.push(node);
    });
    placeCatalogPart(root, printed, matrices);
  }
  const palette = new Uint8Array(solids.length * 4);
  const pieces = solids.map(({ geometry, material, matrixWorld }, i) => {
    const piece = new THREE.BufferGeometry();
    piece.setIndex(geometry.index);
    for (const key of ["position", "normal"]) piece.setAttribute(key, geometry.getAttribute(key).clone());
    piece.applyMatrix4(matrixWorld);
    const count = piece.getAttribute("position").count;
    const colors = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    for (let j = 0; j < count; j++) {
      material.color.toArray(colors, j * 3);
      uv[j * 2] = (i + 0.5) / solids.length;
      uv[j * 2 + 1] = 0.5;
    }
    palette.set([0, Math.round(material.roughness * 255), Math.round(material.metalness * 255), 255], i * 4);
    piece.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    piece.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return piece;
  });
  const map = new THREE.DataTexture(palette, solids.length, 1);
  map.needsUpdate = true;
  const finish = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 1, roughness: 1, metalnessMap: map, roughnessMap: map,
  });
  const mesh = new THREE.InstancedMesh(mergeGeometries(pieces), finish, transforms.length);
  transforms.forEach((m, i) => mesh.setMatrixAt(i, m));
  root.add(mesh);
}
