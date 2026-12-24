// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { Vector3 } from "three";
import type { buildPlatformStock } from "../explorer/ikebukuroStock.ts";
import { surveyFigures } from "./surveyFigures.ts";

// Local to the five independent studies. Stay within each open platform,
// clear of the tactile strips, the buffer stops and the ticket-only pens.
// No crossing between islands, boarding, waiting lines or departure cues.
export function platformPassengers(code: Parameters<typeof buildPlatformStock>[0], low: boolean) {
  const paths: { a: Vector3; b: Vector3 }[] = [];
  const lane = (x: number, z: number, end: number) =>
    paths.push({ a: new Vector3(x, 0, z), b: new Vector3(x, 0, end) });
  if (code === "TJ01" || code === "SI01") {
    const centers = code === "TJ01" ? [-8, 4] : [-12, 0, 12];
    for (const [i, x] of centers.entries()) {
      lane(x + 1.48, 1.2, -10 - i);
      lane(x - 1.5, -15 + i, .5);
      lane(x + 1.9, -16, -24);
      lane(x - 1.3, -18, -34);
      // Continue down the open islands. Stagger the two walking lanes,
      // leaving a clear gap between travellers who reverse in the same lane.
      for (let z = -38; z >= -182; z -= 24) {
        lane(x + 1.36, z, z - 14);
        lane(x - 1.65, z - 16, z - 1);
      }
    }
    const mid = code === "TJ01" ? -2 : -6;
    for (const side of [-1, 1]) paths.push({
      a: new Vector3(mid + side * 1.1, 0, 4.1),
      b: new Vector3(mid + side * 10.5, 0, 4.1),
    });
  } else {
    // The local island is eight metres wide. Leave the centre line free
    // for the piers. Alternate the passing side and the longer walks.
    const side = code === "Y09" ? -1 : 1;
    for (const z of [-1, 1]) {
      lane(-1.5 * side, z * 3, z * 13);
      lane(1.78 * side, z * 17, z * 4);
      lane(-2.08 * side, z * 16, z * 21);
      lane(1.25 * side, z * 20, z * 34);
      lane(-1.4 * side, z * 24, z * 37);
      const end = code === "M25" ? 60 : 105;
      for (let d = 40; d < end - 10; d += 23) {
        lane(1.6 * side, z * d, z * (d + 13));
        lane(-1.3 * side, z * (d + 16), z * (d + 2));
      }
    }
  }
  const figures = surveyFigures(paths, low, undefined, false);
  figures.group.name = "platform-passengers";
  return figures;
}
