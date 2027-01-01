// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Turn the view by a pointer drag in pixels: right turns right, down looks down (the Explorer's applyWalkLook). */
export function dragLook(look: { yaw: number; pitch: number }, dx: number, dy: number, touch: boolean): void {
  const k = touch ? 0.0052 : 0.0034;
  look.yaw -= dx * k;
  look.pitch = Math.max(-1.25, Math.min(1.3, look.pitch - dy * k));
}
