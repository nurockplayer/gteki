// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** A neutral room for metal to reflect, for scenes that build it after they are shown. The caller disposes the target. */
import type * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export function roomEnvironment(T: typeof THREE, renderer: THREE.WebGLRenderer) {
  const pmrem = new T.PMREMGenerator(renderer), room = new RoomEnvironment();
  const target = pmrem.fromScene(room, 0.04);
  pmrem.dispose(); room.dispose();
  return target;
}
