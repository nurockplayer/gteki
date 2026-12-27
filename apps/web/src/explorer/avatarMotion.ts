import * as THREE from "three";
import type { CatStair } from "@gteki/scene-api";
import { angleDelta } from "./walker.ts";

/** A jump longer than this between frames is a teleport (spawn, station switch), not walking. */
const TELEPORT_M = 2;
/** How fast the body turns toward where it is going (1/s). */
const TURN_RATE = 10;

/**
 * Body heading and ground speed from the walker's motion: the character faces where it actually goes
 * (strafing turns the body, the camera keeps its own yaw), turns smoothly, and stands still facing the
 * camera after a teleport instead of sprinting for one frame.
 */
export function avatarMotion(prev: { x: number; z: number }, cur: { x: number; z: number }, dt: number, bodyYaw: number, cameraYaw: number, turnRate = TURN_RATE): { yaw: number; speed: number } {
  const dx = cur.x - prev.x, dz = cur.z - prev.z;
  const d = Math.hypot(dx, dz);
  if (d > TELEPORT_M) return { yaw: cameraYaw, speed: 0 };
  if (dt <= 0 || d < 1e-4) return { yaw: bodyYaw, speed: 0 };
  const heading = Math.atan2(-dx, -dz);
  return { yaw: bodyYaw + angleDelta(bodyYaw, heading) * Math.min(1, dt * turnRate), speed: d / dt };
}

/** The cat's body turns slower than the human's; its head leads the turn (see setTurnLead). */
export const CAT_TURN_RATE = 5;

/** Cat body pitch: nose up on a climb (radians, positive = up), eased, level when not travelling. */
export const CAT_BODY_PITCH = { max: 0.52, settle: 0.18, minSpeed: 0.2 } as const;
export function stepCatBodyPitch(prev: number, verticalSpeed: number, horizontalSpeed: number, dt: number): number {
  if (!(dt > 0)) return prev;
  const target = horizontalSpeed > CAT_BODY_PITCH.minSpeed
    ? Math.max(-CAT_BODY_PITCH.max, Math.min(CAT_BODY_PITCH.max, Math.atan2(verticalSpeed, horizontalSpeed)))
    : 0;
  return prev + (target - prev) * (1 - Math.exp(-dt / CAT_BODY_PITCH.settle));
}

const soleSamples = new WeakMap<THREE.SkinnedMesh, number[]>();
const point = new THREE.Vector3();

/** Fit the animated underside, not the centre of the collision capsule. The rig
 * faces -Z. Its support must still work sideways, at rest and across landings. */
export function fitCatToTreads(root: THREE.Object3D, stair: CatStair,
  position: THREE.Vector3, yaw: number) {
  const skin = root.getObjectByName("VIS_cat") as THREE.SkinnedMesh | undefined;
  if (!skin) return;
  let indices = soleSamples.get(skin);
  if (!indices) {
    indices = [];
    const pos = skin.geometry.getAttribute("position");
    const bottom = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute).min.y;
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) < bottom + 0.205) indices.push(i);
    soleSamples.set(skin, indices);
  }
  root.rotation.x = Math.atan(stair.grade(position.x, position.z, yaw));
  // Lean into the rising side during a turn, sharing the load across the paws.
  root.rotation.z = -0.72 * Math.atan(stair.grade(position.x, position.z, yaw - Math.PI / 2));
  root.parent?.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true);
  let lift = 0, approach = 0;
  for (const i of indices) {
    skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld);
    lift = Math.max(lift, stair.height(point.x, point.z) - point.y);
    approach = Math.max(approach, stair.height(point.x, point.z, true) - point.y);
  }
  // Start a stride before the lip arrives, bounded by the actual supporting paw.
  root.position.y = Math.min(approach, lift + 0.042);
}
