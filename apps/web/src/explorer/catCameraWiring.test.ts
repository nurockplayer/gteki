// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { describe, expect, it } from "vitest";
import { catCameraEnabled, stepStrayCamera } from "./catCameraWiring.ts";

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

  it("snaps to a low idle pose and eases the boom and lens out at running speed", () => {
    const start = stepStrayCamera(null, idle, 1 / 60)!;
    expect(start.position.y - idle.catPos.y).toBeCloseTo(0.52);
    expect(start.position.z).toBeCloseTo(1.55);
    expect(start.lookAt.z).toBeLessThan(idle.catPos.z);
    expect(start.fovDeg).toBe(50);

    const running = { ...idle, speed: 3 };
    const first = stepStrayCamera(start, running, 1 / 60)!;
    expect(first.position.z).toBeGreaterThan(1.55);
    expect(first.fovDeg).toBeLessThan(56);
    const settled = stepStrayCamera(first, running, 1)!;
    expect(settled.position.z).toBeCloseTo(1.85);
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
    expect(resumed.position).toEqual({ x: 20, y: 6.52, z: 11.55 });
  });

  it("snaps an active rig after a teleport", () => {
    const start = stepStrayCamera(null, idle, 1 / 60);
    const catPos = { x: 20, y: 6, z: 10 };
    const teleported = stepStrayCamera(start, { ...idle, catPos, snap: true }, 1 / 60)!;
    expect(teleported.position).toEqual({ x: 20, y: 6.52, z: 11.55 });
  });

  it("disables stride bob under reduced motion", () => {
    const start = stepStrayCamera(null, idle, 1 / 60);
    const running = { ...idle, speed: 3 };
    const bobbing = stepStrayCamera(start, running, 1 / 60)!;
    expect(bobbing.bobOffset).not.toBe(0);
    const reduced = stepStrayCamera(bobbing, { ...running, reducedMotion: true }, 1 / 60)!;
    expect(reduced.bobOffset).toBe(0);
  });
});
