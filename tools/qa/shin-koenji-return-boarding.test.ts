// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { canBoardReturnTrain, platformOpenings, type ReturnBoardingQuery } from "../../pilots/shin-koenji/scene/return-boarding.ts";
import { DOORS, HEADWAY, trainAt } from "../../pilots/shin-koenji/scene/train.ts";

/** Platform 2 runs half a cycle later than platform 1 (train.ts): `t` s into its own cycle is this elapsed time. */
const at = (t: number) => t + HEADWAY / 2;
/** Platform 2's 18 openings in world x: the half-turn kit frame mirrors DOORS (world x = side * door = -door). */
const openings2 = DOORS.map(d => -d);

/** A query at platform 2 opening world x `opening` and `elapsed`, with the train loaded and its gate fully open. */
function ready(elapsed: number, opening: number, changes: Partial<ReturnBoardingQuery> = {}): ReturnBoardingQuery {
  return { elapsed, platform: 2, opening, trainLoaded: true, gate: { opening, open: 1 }, ...changes };
}

it("mirrors the 18 openings onto platform 2 and boards at each one while the train stands open", () => {
  expect(platformOpenings(1)).toEqual(DOORS);
  expect(platformOpenings(2)).toEqual(DOORS.map(d => -d));
  // The standing platform 2 train aligns its car doors with those mirrored openings, not with platform 1's.
  const train = trainAt(at(18), -1)!;
  expect(train).toMatchObject({ phase: "open", along: 0, open: 1, boarding: true });
  expect(DOORS.map(d => -1 * (d - train.along))).toEqual(openings2);
  expect(DOORS).not.toContain(0);
  for (const d of DOORS) {
    const opening = -d;
    expect(canBoardReturnTrain(ready(at(18), opening)), `door ${d} at opening`).toBe(true);
    expect(canBoardReturnTrain(ready(at(34.999), opening)), `door ${d} late`).toBe(true);
    expect(platformOpenings(2)).toContain(opening);
  }
});

it("rejects the far platform, openings that are not on platform 2, and a gate at another opening", () => {
  for (const d of DOORS) {
    // Platform 1's own openings, read on the far platform, never board the Ikebukuro-bound train.
    expect(canBoardReturnTrain(ready(at(18), d, { platform: 1, gate: { opening: d, open: 1 } })), `far platform ${d}`).toBe(false);
    // Platform 1's train standing open does not help a player on platform 1 board the return train.
    expect(canBoardReturnTrain(ready(18, d, { platform: 1, gate: { opening: d, open: 1 } })), `far platform open ${d}`).toBe(false);
    // The unmirrored coordinate is not this opening: a gate confirmed there belongs to another opening.
    expect(canBoardReturnTrain(ready(at(18), -d, { gate: { opening: d, open: 1 } })), `unmirrored gate ${d}`).toBe(false);
    const other = DOORS.find(o => o !== d)!;
    expect(canBoardReturnTrain(ready(at(18), -d, { gate: { opening: -other, open: 1 } })), `other gate ${d}`).toBe(false);
    expect(canBoardReturnTrain(ready(at(18), -d, { gate: null })), `no gate ${d}`).toBe(false);
  }
  expect(trainAt(18, 1)!.boarding).toBe(true);
  expect(trainAt(18, -1)).toBeNull();
  for (const x of [0, 2, 4, 6, 12.5, 54, -54, Number.NaN])
    expect(canBoardReturnTrain(ready(at(18), x)), `not an opening ${x}`).toBe(false);
});

it("requires a loaded train and a confirmed fully open gate", () => {
  const opening = -DOORS[0]!;
  expect(canBoardReturnTrain(ready(at(18), opening))).toBe(true);
  expect(canBoardReturnTrain(ready(at(18), opening, { trainLoaded: false }))).toBe(false);
  for (const open of [0, 0.001, 0.5, 0.999, 0.999999])
    expect(canBoardReturnTrain(ready(at(18), opening, { gate: { opening, open } })), `gate open ${open}`).toBe(false);
  expect(canBoardReturnTrain(ready(at(18), opening, { gate: { opening, open: 1 } }))).toBe(true);
});

it("follows the real platform 2 train through its phase boundaries and rejects partial opening and closing", () => {
  const opening = -DOORS[9]!;
  const samples = [0, 8, 13.9, 13.999, 14, 15.999, 16, 16.5, 17.999, 18, 18.001, 26, 34.999,
    35, 35.001, 36, 36.999, 37, 38, 39.999, 40, 40.001, 54, 54.001, 60, 100, 119.999];
  for (const t of samples) {
    const elapsed = at(t);
    expect(canBoardReturnTrain(ready(elapsed, opening)), `t ${t} s`).toBe(Boolean(trainAt(elapsed, -1)?.boarding));
  }
  expect(trainAt(at(13.999), -1)!.phase).toBe("approach");
  expect(trainAt(at(15.999), -1)).toMatchObject({ phase: "stopped", open: 0, boarding: false });
  expect(trainAt(at(16.5), -1)).toMatchObject({ phase: "opening", boarding: false });
  expect(trainAt(at(17.999), -1)!.open).toBeGreaterThan(0.9);
  expect(trainAt(at(18), -1)).toMatchObject({ phase: "open", along: 0, open: 1, boarding: true });
  expect(trainAt(at(34.999), -1)).toMatchObject({ phase: "open", along: 0, open: 1, boarding: true });
  // Closing starts with open still reading 1, so a closing gate must not pass on the opening fraction alone.
  expect(trainAt(at(35), -1)).toMatchObject({ phase: "closing", open: 1, boarding: false });
  expect(canBoardReturnTrain(ready(at(35), opening))).toBe(false);
  expect(trainAt(at(36.5), -1)!.phase).toBe("closing");
  expect(trainAt(at(37), -1)!.phase).toBe("closed");
  expect(trainAt(at(40), -1)!.phase).toBe("leaving");
  expect(trainAt(at(54), -1)).toBeNull();
  const wrong: string[] = [];
  for (let i = 0; i < HEADWAY * 20; i++) {
    const t = i / 20, elapsed = at(t);
    if (canBoardReturnTrain(ready(elapsed, opening)) !== Boolean(trainAt(elapsed, -1)?.boarding)) wrong.push(t.toFixed(2));
  }
  expect(wrong).toEqual([]);
});

it("returns the same decision one and two headways later and rejects the other platform's turn", () => {
  const opening = -DOORS[5]!;
  const open = at(18), closing = at(35);
  for (const shift of [0, HEADWAY, 2 * HEADWAY]) {
    expect(canBoardReturnTrain(ready(open + shift, opening)), `shift ${shift}`).toBe(true);
    expect(trainAt(open + shift, -1)!.boarding, `shift ${shift} train`).toBe(true);
    expect(canBoardReturnTrain(ready(closing + shift, opening)), `closing shift ${shift}`).toBe(false);
    expect(trainAt(closing + shift, -1)!.phase, `closing shift ${shift}`).toBe("closing");
  }
  expect(canBoardReturnTrain(ready(open + HEADWAY - 1, opening))).toBe(false);
  expect(trainAt(open + HEADWAY - 1, -1)).toMatchObject({ phase: "opening", boarding: false });
  expect(canBoardReturnTrain(ready(closing + HEADWAY + 0.01, opening))).toBe(false);
  // Half a cycle later platform 2 is away while platform 1's train stands open: nobody boards the return train.
  const other = open + HEADWAY / 2;
  expect(trainAt(other, 1)!.boarding).toBe(true);
  expect(trainAt(other, -1)).toBeNull();
  expect(canBoardReturnTrain(ready(other, opening))).toBe(false);
  expect(canBoardReturnTrain(ready(other, DOORS[5]!, { platform: 1, gate: { opening: DOORS[5]!, open: 1 } }))).toBe(false);
  // No platform 2 train exists before the first headway starts, and the decision has no memory of earlier calls.
  expect(canBoardReturnTrain(ready(open - HEADWAY, opening))).toBe(false);
  expect(open - HEADWAY).toBeLessThan(0);
  expect(canBoardReturnTrain(ready(open + HEADWAY, opening, { trainLoaded: false }))).toBe(false);
  expect(canBoardReturnTrain(ready(open + HEADWAY, opening, { gate: { opening, open: 0.5 } }))).toBe(false);
  expect(canBoardReturnTrain(ready(open + HEADWAY, opening))).toBe(true);
});