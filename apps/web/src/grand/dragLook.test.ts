// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { dragLook } from "./dragLook.ts";

// Forward is (-sin yaw, -cos yaw) and a positive pitch looks up, so right and down are both negative.
it.each([["mouse", false], ["touch", true]] as const)("%s: dragging right turns right, dragging down looks down", (_, touch) => {
  const look = { yaw: 0, pitch: 0 };
  dragLook(look, 40, 30, touch);
  expect(look.yaw).toBeLessThan(0);
  expect(look.pitch).toBeLessThan(0);
});
