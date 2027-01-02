// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The shared street car model: one merged, vertex-coloured body used by Grand's traffic fleet and the west street queue. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** A car body of 1.8 m across and 4.61 m long, front along +z, lights included; its lowest vertices are the wheels. */
export function traffic(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], add = (g: THREE.BufferGeometry, c: number, x: number, y: number, z: number) => { const q = (g.index ? g.toNonIndexed() : g).translate(x, y, z), n = q.getAttribute("position").count, a = new Float32Array(n * 3), k = new THREE.Color(c); q.deleteAttribute("uv"); for (let i = 0; i < n; i++) k.toArray(a, i * 3); q.setAttribute("color", new THREE.BufferAttribute(a, 3)); parts.push(q); };
  const profile = new THREE.Shape([[-2.2, 0.35], [2.2, 0.35], [2.25, 0.75], [1.35, 0.92], [0.75, 1.42], [-1, 1.46], [-1.75, 0.98], [-2.25, 0.9]].map(([x, y]) => new THREE.Vector2(x!, y!)));
  add(new THREE.ExtrudeGeometry(profile, { depth: 1.62, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 }).translate(0, 0, -0.81).rotateY(-Math.PI / 2), 0xffffff, 0, 0, 0);
  add(new THREE.BoxGeometry(1.74, 0.36, 1.5), 0x11161a, 0, 1.18, -0.12);
  for (const x of [-0.8, 0.8]) for (const z of [-1.4, 1.4]) add(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 14).rotateZ(Math.PI / 2), 0x15171a, x, 0.32, z);
  for (const x of [-0.6, 0.6]) { add(new THREE.BoxGeometry(0.34, 0.12, 0.05), 0xfff6dc, x, 0.7, 2.28); add(new THREE.BoxGeometry(0.34, 0.1, 0.05), 0x991414, x, 0.8, -2.28); }
  return mergeGeometries(parts)!;
}