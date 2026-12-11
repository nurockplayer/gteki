// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import * as THREE from "three";
import {
  CAT_CAMERA_PRESETS, clampCameraAgainstObstacle, createCatCameraState, stepCatCameraRig,
  type CatCameraInput, type CatCameraState,
} from "../../../../stations/shared/cat-camera-rig.ts";
import type { ExplorerMode } from "./explorer.ts";
import { castCamera } from "./raycast.ts";

interface StrayCameraFrame extends CatCameraInput {
  mode: ExplorerMode;
  thirdPersonFollow: boolean;
  escalatorLocked: boolean;
  walkPitchOffset?: number;
  walkDistanceOffset?: number;
}

export function catCameraEnabled(params: URLSearchParams): boolean {
  return params.get("catCam") === "stray";
}

export function stepStrayCamera(previous: CatCameraState | null, frame: StrayCameraFrame, dt: number): CatCameraState | null {
  if (frame.mode === "overview" || !frame.thirdPersonFollow || frame.escalatorLocked) return null;
  const base = CAT_CAMERA_PRESETS.stray;
  const distance = frame.walkDistanceOffset ?? 0;
  const preset = {
    ...base,
    pitch: base.pitch + (frame.walkPitchOffset ?? 0),
    idleDistance: base.idleDistance + distance,
    runDistance: base.runDistance + distance,
  };
  return previous && !frame.snap && !frame.reducedMotion
    ? stepCatCameraRig(previous, frame, dt, preset)
    : createCatCameraState({ ...frame, snap: true }, preset);
}

export function placeStrayCamera(
  camera: THREE.PerspectiveCamera, state: CatCameraState, pivot: THREE.Vector3,
  ray: THREE.Raycaster, targets: readonly THREE.Object3D[], sides: ReadonlySet<THREE.Object3D>,
): THREE.Vector3 {
  const { position, lookAt, fovDeg } = state;
  let hitDistance: number | null = null;
  const clearance = 0.12;
  if (targets.length) {
    const offset = new THREE.Vector3(position.x, position.y, position.z).sub(pivot);
    ray.far = offset.length() + clearance;
    ray.near = 0;
    ray.set(pivot, offset.normalize());
    hitDistance = castCamera(ray, targets, sides)[0]?.distance ?? null;
  }
  // Clamp the rendered pose, leaving the spring state free to extend again when the wall clears.
  const clear = clampCameraAgainstObstacle(pivot, position, hitDistance, clearance);
  camera.position.set(clear.x, clear.y, clear.z);
  const target = new THREE.Vector3(lookAt.x, lookAt.y, lookAt.z);
  camera.lookAt(target);
  if (camera.fov !== fovDeg) {
    camera.fov = fovDeg;
    camera.updateProjectionMatrix();
  }
  if (targets.length) {
    // A wall alongside the boom can miss the centre ray and still intersect the near plane.
    const corner = new THREE.Vector3();
    for (const x of [-1, 1]) {
      for (const y of [-1, 1]) {
        corner.set(x, y, -1).applyMatrix4(camera.projectionMatrixInverse).applyQuaternion(camera.quaternion);
        ray.far = corner.length();
        ray.set(camera.position, corner.normalize());
        const hit = castCamera(ray, targets, sides)[0];
        if (hit) {
          const retreat = hit.distance - ray.far - 0.001;
          camera.position.addScaledVector(corner, retreat);
          target.addScaledVector(corner, retreat);
        }
      }
    }
  }
  return target;
}
