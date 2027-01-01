// SPDX-License-Identifier: Apache-2.0
import type { Blocks } from "./parts.ts";

export type BayColours = {
  slat: number; frame: number; lamp: number; strip: number; glow: number; panel: number; louver: number; vent: number; core: number; blade: number;
};
export const BAY_COLOURS: BayColours = {
  slat: 0x796e5b, frame: 0x776f63, lamp: 0x999b99, strip: 0xfffffa, glow: 0xe5dfd2,
  panel: 0xdad3be, louver: 0x514e48, vent: 0xebe7dc, core: 0x34363a, blade: 0xb1b0aa,
};

/** One 18 m suspended ceiling bay. Local X follows the track, Y is the soffit, Z spans the deck. */
export function platformBay(b: Blocks, width: number, length = 18, colours: Partial<BayColours> = {}) {
  const box = b.box.bind(b), c = { ...BAY_COLOURS, ...colours };
  for (let i = 0; i < length / 0.3; i++) {
    const x = -length / 2 + i * 0.3;
    box(x, -0.004, 0, 0.012, 0.008, width, c.slat);
  }
  for (const z of [-width / 4, width / 4]) {
    for (const e of [-1, 1]) box(0, -0.008, z + e * 0.205, length, 0.018, 0.035, c.frame, "metal");
    for (let i = -length / 2; i < length / 2; i += 3) {
      box(i + 1.5, -0.015, z, 2.98, 0.025, 0.38, c.lamp, "metal");
      box(i + 1.5, -0.031, z, 2.88, 0.012, 0.32, c.strip, "lit");
      box(i + 1.5, -0.039, z, 2.87, 0.005, 0.016, c.glow, "lit");
    }
  }
  for (const x of length === 18 ? [-6, 3] : [-1.5]) {
    box(x, -0.012, 0, 1.16, 0.025, 0.84, c.frame, "metal");
    box(x, -0.028, 0, 1.11, 0.016, 0.79, c.panel);
    for (const e of [-1, 1]) box(x + e * 0.42, -0.039, 0.31, 0.095, 0.01, 0.035, c.louver);
    const vent = x + 1.5;
    b.rod(vent, -0.019, -1, 0.24, 0.04, c.vent);
    b.rod(vent, -0.041, -1, 0.21, 0.01, c.core);
    for (let i = -3; i <= 3; i++)
      box(vent, -0.055, -1 + i * 0.05, 2 * Math.sqrt(0.042 - i * i * 0.0025), 0.024, 0.018, c.blade, "metal");
  }
}

/** Painted paired waiting positions with open rings and a clear centre for alighting. */
export function queueMark(b: Blocks) {
  const grey = 0x343539;
  b.box(0, 0.002, 0, 1.24, 0.004, 0.28, grey, "stone");
  for (const x of [-0.42, 0.42]) {
    b.rod(x, 0.005, 0, 0.099, 0.002, 0xfaf9ee, "stone");
    b.rod(x, 0.007, 0, 0.066, 0.002, grey, "stone");
  }
  for (const x of [-0.05, 0.05]) b.box(x, 0.005, 0, 0.025, 0.002, 0.15, 0xbcbdbb, "stone");
}

/** Reader caps and front displays for the catalog gate_array, in cabinet-local coordinates. */
export function gateReader(b: Blocks, ticket: boolean) {
  const box = b.box.bind(b), band = ticket ? 0x198d9b : 0xd23980;
  for (const yaw of [0, Math.PI]) b.at(0, 0, 0, yaw, () => {
    box(0, 0.916, 0.496, 0.322, 0.123, 0.328, band);
    box(0, 0.983, 0.49, 0.268, 0.024, 0.25, 0x22252e, "metal");
    b.rod(0, 1, 0.49, 0.096, 0.012, 0x6ceaff, "lit");
    b.rod(0, 1.008, 0.49, 0.077, 0.006, 0x165397, "lit");
    box(0, 1.013, 0.49, 0.089, 0.004, 0.052, 0xe6fcff, "lit", 0, 0.28);
    box(0, 0.676, 0.662, 0.211, 0.282, 0.018, 0x151923);
    box(0, 0.655, 0.674, 0.034, 0.144, 0.006, 0x4effc5, "lit");
    for (const e of [-1, 1]) box(e * 0.037, 0.71, 0.674, 0.035, 0.112, 0.006, 0x4effc5, "lit", 0, 0, e * 0.74);
    if (ticket) {
      box(0, 0.87, 0.668, 0.245, 0.092, 0.04, 0xffcb36);
      box(0, 0.875, 0.69, 0.19, 0.029, 0.008, 0x191d23);
    }
  });
}
