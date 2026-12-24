// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The B1 visitor diagram establishes sequence only. Model coordinates below
// follow the clipped food-hall plate, not a surveyed door or a street address.
import type { PlanPoint } from "./layout.ts";

const slope = (167.42 - 165.951) / (27.792 - 9.236);
export const linkYaw = -Math.atan(slope);
export const linkDoor: PlanPoint = [25.6, 165.951 + (25.6 - 9.236) * slope];
export const passageLength = 40;
export const hallDepth = 20;

export function alongLink(m: number): PlanPoint {
  return [linkDoor[0] + Math.sin(linkYaw) * m, linkDoor[1] + Math.cos(linkYaw) * m];
}
