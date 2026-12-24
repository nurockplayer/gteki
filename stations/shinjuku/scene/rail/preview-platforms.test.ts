import { describe, expect, it } from "vitest";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import odakyu from "../../data/rail/odakyu.json";
import { platformLayout } from "./preview-platforms.ts";

describe("platformLayout (Odakyu preview)", () => {
  const levels = platformLayout(odakyu as unknown as RailLane);
  const at = (id: string) => levels.find((l) => l.level === id)!;

  it("pairs the island faces from the lane plan and leaves the alighting faces alone", () => {
    expect(at("1f").islands.map((i) => i.faces.map((f) => f.number).sort())).toEqual(expect.arrayContaining([[2, 3], [4, 5], [6]]));
    expect(at("b1f").islands.map((i) => i.faces.map((f) => f.number).sort())).toEqual(expect.arrayContaining([[7], [8, 9], [10]]));
  });

  it("puts every bed in open track space and turns each face's edge to its bed", () => {
    for (const level of levels) {
      for (const bed of level.beds) {
        for (const island of level.islands) expect(bed.s < island.s[0] - 1.2 || bed.s > island.s[1] + 1.2).toBe(true);
        for (const face of level.islands.flatMap((i) => i.faces).filter((f) => f.track === bed.track)) expect(Math.sign(bed.s - face.s)).toBe(face.side);
      }
    }
  });
});
