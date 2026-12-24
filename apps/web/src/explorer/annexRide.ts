// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Local section through the three retail rooms. No station or street coordinates.
export const retail = ["B1", "1F", "2F"] as const;
export const aisles = [
  { start: 0, end: 20, stop: 15 },
  { start: 30, end: 48, stop: 36 },
  { start: 58, end: 76, stop: 64 },
] as const;

export const unit = (x: number) => Math.max(0, Math.min(1, x));
export function ease(t: number) {
  const f = unit(t);
  return f * f * (3 - 2 * f);
}

// The two approach walks end exactly on the combs. Only the constant-speed
// section is carried by the treads. The eye turns before entering the down lane.
export function flightPath(from: number, to: number, x: number, z: number, yaw: number, pitch: number) {
  if (!aisles[from] || !aisles[to] || Math.abs(from - to) !== 1) throw new Error("Invalid flight");
  const sign = to - from, foot = aisles[Math.min(from, to)]!.end;
  const start = sign > 0 ? foot : foot + 10, end = start + sign * 10;
  const target = aisles[to]!.stop, lane = sign * .82;
  const face = sign > 0 ? Math.PI : 0;
  const turn = Math.atan2(Math.sin(face - yaw), Math.cos(face - yaw));
  const align = Math.max(.8, Math.abs(turn) * .53);
  const approach = Math.abs(start - z) / 1.65, leave = Math.abs(target - end) / 1.65;
  const board = align + approach, duration = board + 10 + leave;
  return { duration, board, at(t: number) {
    const a = ease(t / align), ride = t - board;
    const distance = ride < 0 ? z + (start - z) * unit((t - align) / approach)
      : ride < 10 ? start + sign * ride : end + (target - end) * unit((ride - 10) / leave);
    const incline = ease((ride + 2) / 4) - ease((ride - 8) / 4);
    return { x: x + (lane - x) * a, z: distance,
      y: (Math.min(from, to) + unit((distance - foot - 1) / 8)) * 4.2 + 1.58,
      yaw: yaw + turn * a, pitch: pitch * (1 - a) - .065 * a + (sign > 0 ? .30 : -.42) * incline };
  }};
}
