// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
type Feet = { x: number; y: number; z: number };
type View = { yaw: number; pitch: number };

/** One accepted walking step, after wall sliding and ground checks. The station loader owns the transition. */
export function lookCrossing(key: string, from: Feet, to: Feet, view: View, radius: number) {
  if (key !== "koenji" && key !== "shin-koenji") return null;
  if (Math.abs(from.y) > 0.05 || Math.abs(to.y) > 0.05) return null;
  const south = key === "koenji";
  // The line lies 35 cm inside each floor, so even a runner can cross it before the last step of ground.
  const line = south ? 111.65 : -46.55;
  if (south ? from.z >= line || to.z < line : from.z <= line || to.z > line) return null;

  // A diagonal step must fit both at the line and after the step. The narrower mouth is 2.70 m.
  const x = south ? -26 : 9, clearance = 1.35 - radius;
  const fits = (u: number) => u >= x - clearance && u <= x + clearance;
  const atLine = from.x + (to.x - from.x) * ((line - from.z) / (to.z - from.z));
  if (!fits(atLine) || !fits(to.x)) return null;
  return {
    key: south ? "shin-koenji" as const : "koenji" as const,
    position: { x: to.x + (south ? 35 : -35), y: 0, z: south ? -46.2 : 111 },
    yaw: view.yaw,
    pitch: view.pitch,
  };
}
