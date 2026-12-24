// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Inside-the-car framing for generated lift rides (2026-12-16 JST). Pure math, no scene access: the Explorer passes
 * the car it rides (shaft centre, deck height), the car's own measured size (its deck geometry) and the follow rig's
 * clearance, and gets back a camera pose that cannot leave the car, plus the box that masks the route inside the shaft.
 */

export interface CarPoint { x: number; y: number; z: number }

/** Where the camera may stand inside an open car: a plan square round the shaft centre and a height band over the deck. */
export interface CarCameraBox { x: number; z: number; half: number; floorY: number; topY: number }

/**
 * The car interior less `clearance` on every side: `deckHalf` is the car's plan half (its deck), `carTop` the height
 * of its roof over the deck. Null when the car is too small to hold a camera.
 */
export function carCameraBox(centre: { x: number; z: number }, deckY: number, deckHalf: number, carTop: number, clearance: number): CarCameraBox | null {
  const half = deckHalf - clearance, floorY = deckY + clearance, topY = deckY + carTop - clearance;
  return half > 0 && topY > floorY ? { x: centre.x, z: centre.z, half, floorY, topY } : null;
}

export interface CarCameraPose {
  position: CarPoint;
  /** Boom length from the pivot (car centre at head height). */
  length: number;
  /** Boom elevation (radians, + = camera above the pivot). */
  elevation: number;
}

/**
 * Follow boom kept inside `box`. It leaves a pivot at the car's plan centre and the avatar's head height (clamped into
 * the box): a ride settles the walker on that centre before the car moves, and a centred pivot always has the car's
 * half width behind it whatever the walker's stance. The boom runs straight behind the user's yaw (plan back = (sin
 * yaw, cos yaw)) at the follow rig's elevation, `wanted` long. Where the car walls cut it shorter than `minLength` (the
 * avatar-fade start), it rises toward the car's upper back edge, never past `maxElevation` by its own doing, until it is
 * `minLength` long or reaches that edge; then it stops at the box. Continuous in every input: no jump as the yaw, the
 * pitch or the zoom change.
 */
export function carCameraPose(box: CarCameraBox, headY: number, yaw: number, elevation: number, wanted: number, minLength: number, maxElevation: number): CarCameraPose {
  const y = Math.min(box.topY, Math.max(box.floorY, headY));
  const bx = Math.sin(yaw), bz = Math.cos(yaw);
  const across = box.half / Math.max(Math.abs(bx), Math.abs(bz));
  const up = box.topY - y, down = y - box.floorY;
  const fit = (e: number) => {
    const c = Math.cos(e), s = Math.sin(e);
    return Math.min(c > 1e-9 ? across / c : Infinity, s > 1e-9 ? up / s : s < -1e-9 ? down / -s : Infinity);
  };
  const reach = Math.max(0, wanted);
  const goal = Math.min(reach, Math.max(minLength, fit(elevation)));
  const corner = Math.atan2(up, across);
  const need = goal > across ? Math.acos(across / goal) : -Infinity;
  const e = Math.max(elevation, Math.min(corner, need, maxElevation));
  const length = Math.min(reach, fit(e));
  const flat = length * Math.cos(e);
  return { position: { x: box.x + bx * flat, y: y + length * Math.sin(e), z: box.z + bz * flat }, length, elevation: e };
}

/**
 * Weight of the in-car framing: it eases toward 1 for a ride and 0 otherwise over `settleS` (exponential, like the
 * follow lens), and is held to at least the car's own travel over `travelM`, so the camera is wholly inside the car
 * before the car has moved that far. Snaps (cuts, reduced motion) jump to the target.
 */
export function stepCarFraming(weight: number, riding: boolean, travel: number, dt: number, settleS: number, travelM: number, snap: boolean): number {
  const target = riding ? 1 : 0;
  let next = snap || !(settleS > 0) ? target : target + (weight - target) * Math.exp(-Math.max(0, dt) / settleS);
  if (riding) {
    const t = Math.min(1, Math.max(0, Math.abs(travel) / travelM));
    next = Math.max(next, t * t * (3 - 2 * t));
  }
  return next < 1e-3 ? 0 : next > 1 - 1e-3 ? 1 : next;
}

/** A shaft column: the car footprint over the shaft's whole travel. */
export interface CarColumn { x: number; z: number; half: number; lowY: number; highY: number }
/** A three.js Plane as [nx, ny, nz, constant]: signed distance n·p + constant. */
export type ClipPlane = [number, number, number, number];

/**
 * Route clipping planes for `material.clipIntersection = true`: three clips a point only when its distance to every
 * plane is negative, i.e. inside the column. With no column every plane is positive everywhere, so nothing is clipped
 * and the shader keeps its plane count (no recompile between rides).
 */
export function carRouteClip(column: CarColumn | null): ClipPlane[] {
  if (!column) return [[0, 1, 0, 1e9], [0, -1, 0, 1e9], [1, 0, 0, 1e9], [-1, 0, 0, 1e9], [0, 0, 1, 1e9], [0, 0, -1, 1e9]];
  const { x, z, half, lowY, highY } = column;
  return [[0, 1, 0, -highY], [0, -1, 0, lowY], [1, 0, 0, -(x + half)], [-1, 0, 0, x - half], [0, 0, 1, -(z + half)], [0, 0, -1, z - half]];
}
