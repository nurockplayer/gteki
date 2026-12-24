// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { catCameraEnabled, placeStrayCamera, stepStrayCamera } from "./catCameraWiring.ts";

const idle = {
  mode: "walk",
  thirdPersonFollow: true,
  escalatorLocked: false,
  catPos: { x: 0, y: 2, z: 0 },
  yaw: 0,
  speed: 0,
} as const;

describe("Stray camera wiring", () => {
  it("opts in only for catCam=stray", () => {
    expect(catCameraEnabled(new URLSearchParams("?next=1&catCam=stray"))).toBe(true);
    for (const query of ["", "?catCam=", "?catCam=legacy"]) {
      expect(catCameraEnabled(new URLSearchParams(query))).toBe(false);
    }
  });

  it("snaps to a waist-level idle pose and eases the boom and lens out at running speed", () => {
    const start = stepStrayCamera(null, idle, 1 / 60)!;
    expect(start.position.y - idle.catPos.y).toBeCloseTo(0.95);
    expect(start.position.z).toBeCloseTo(1.9);
    expect(start.lookAt.z).toBeLessThan(idle.catPos.z);
    expect(start.fovDeg).toBe(50);

    const running = { ...idle, speed: 3 };
    const first = stepStrayCamera(start, running, 1 / 60)!;
    expect(first.position.z).toBeGreaterThan(1.9);
    expect(first.fovDeg).toBeLessThan(56);
    const settled = stepStrayCamera(first, running, 1)!;
    expect(settled.position.z).toBeCloseTo(2.15);
    expect(settled.fovDeg).toBeCloseTo(56);
  });

  it.each([
    { mode: "overview" },
    { mode: "guide", escalatorLocked: true },
    { thirdPersonFollow: false },
  ] as const)("bypasses %j and snaps when follow resumes", (override) => {
    const start = stepStrayCamera(null, idle, 1 / 60);
    const bypassed = stepStrayCamera(start, { ...idle, ...override }, 1 / 60);
    expect(bypassed).toBeNull();
    const catPos = { x: 20, y: 6, z: 10 };
    const resumed = stepStrayCamera(bypassed, { ...idle, catPos }, 1 / 60)!;
    expect(resumed.position).toEqual({ x: 20, y: 6.95, z: 11.9 });
  });

  it("snaps an active rig after a teleport", () => {
    const start = stepStrayCamera(null, idle, 1 / 60);
    const catPos = { x: 20, y: 6, z: 10 };
    const teleported = stepStrayCamera(start, { ...idle, catPos, snap: true }, 1 / 60)!;
    expect(teleported.position).toEqual({ x: 20, y: 6.95, z: 11.9 });
  });

  it("keeps all four near-plane corners clear of a wall beside the camera ray", () => {
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2, 4), new THREE.MeshBasicMaterial());
    wall.position.set(0.11, 2.95, 1);
    wall.updateMatrixWorld();
    const bounds = new THREE.Box3().setFromObject(wall);
    const state = stepStrayCamera(null, idle, 1 / 60)!;

    placeStrayCamera(camera, state, new THREE.Vector3(0, 2.95, 0), new THREE.Raycaster(), [wall], new Set());
    camera.updateMatrixWorld();
    const corners = [-1, 1].flatMap(x => [-1, 1].map(y => new THREE.Vector3(x, y, -1).unproject(camera)));
    expect(corners.map(corner => bounds.containsPoint(corner))).toEqual([false, false, false, false]);
  });

  it("responds to pitch and wheel distance independently in third-person free walk", () => {
    const start = stepStrayCamera(null, idle, 1 / 60)!;
    const pitchedFrame = { ...idle, walkPitchOffset: 0.2 };
    const zoomedFrame = { ...idle, walkDistanceOffset: 0.5 };
    const pitched = stepStrayCamera(start, pitchedFrame, 1 / 60)!;
    const zoomed = stepStrayCamera(start, zoomedFrame, 1 / 60)!;

    expect([pitched.lookAt.y > start.lookAt.y, zoomed.position.z > start.position.z]).toEqual([true, true]);
  });

  it("cuts directly to the target pose and disables stride bob under reduced motion", () => {
    const start = stepStrayCamera(null, idle, 1 / 60);
    const running = { ...idle, speed: 3 };
    const bobbing = stepStrayCamera(start, running, 1 / 60)!;
    expect(bobbing.bobOffset).not.toBe(0);
    const frame = { ...running, catPos: { x: 2, y: 3, z: 4 }, yaw: 0.5, reducedMotion: true };
    const reduced = stepStrayCamera(bobbing, frame, 1 / 60);
    expect(reduced).toEqual(stepStrayCamera(null, frame, 1 / 60));
  });
});
