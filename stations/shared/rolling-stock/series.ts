// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Door and cab positions of the car bodies. No three.js here: walking maps read this too. */
/** A vehicle series with its own car body, see bodies.ts. Lines of one series differ only in livery. */
export type Series = "e233" | "e235";
/** Door centres along a car, from the midpoint between its bogies, and the depth of the cab from the car end.
 * `lead` is written with the cab toward −w. Grand's rolling.test.ts keeps these equal to what the car GLBs record. */
export const SERIES: Record<Series, { mid: readonly number[]; lead: readonly number[]; cab: number }> = {
  e233: { mid: [-7.41, -2.47, 2.47, 7.41], lead: [-6.07, -2.47, 2.47, 7.41], cab: 2.1 },
  // Same door layout as the E233; the cab depth has no published figure.
  e235: { mid: [-7.41, -2.47, 2.47, 7.41], lead: [-6.07, -2.47, 2.47, 7.41], cab: 2.2 },
};
