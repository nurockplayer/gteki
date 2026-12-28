// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { signProblems, routeProblems, exitStatus } from "./scene-quality.mjs";

const rect = { x0: 10, y0: 20, x1: 90, y1: 40 };
const sign = { inFrame: true, frontFacing: true, occluded: "none", coveredByChip: false, nameRect: rect };
const ids = ["jr-central-gate-2", "exit-20a"];
const route = { from: ids[0], to: ids[1], panel: "open", labels: ids.map(id => ({ id, hits: 5, inFrame: true })) };

describe("scene quality on the ordinary station page", () => {
  it("requires the actual sign and a visible front face", () => {
    expect(signProblems(null, [])).toEqual(["missing sign"]);
    expect(signProblems(sign, [])).toEqual([]);
    expect(signProblems({ ...sign, inFrame: false, nameRect: null }, [])).toContain("out of frame");
    expect(signProblems({ ...sign, frontFacing: false, occluded: "wall", coveredByChip: true }, [])).toEqual(
      ["back facing", "occluded: wall", "covered by label"]);
  });
  it("detects a control over just the arrow but allows edge contact", () => {
    const edge = { ...rect, x0: 90, x1: 100, name: "preview" };
    expect(signProblems(sign, [edge])).toEqual([]);
    expect(signProblems(sign, [{ ...edge, x0: 89 }])).toEqual(["covered by preview"]);
  });
  it("requires both requested endpoints, search state and five hits per marker", () => {
    expect(routeProblems(route, ids, "open")).toEqual([]);
    expect(routeProblems({ ...route, labels: [{ ...route.labels[1], hits: 4 }] }, ids, "folded"))
      .toEqual(["expected folded search", "jr-central-gate-2 missing", "exit-20a 4/5 hits"]);
    expect(routeProblems(route, [...ids].reverse(), "open")).toContain("wrong route");
    expect(routeProblems({ ...route, labels: route.labels.map(l => ({ ...l, inFrame: false })) }, ids, "open"))
      .toContain("exit-20a out of frame");
  });
  it("distinguishes product findings from incomplete evidence", () => {
    expect(exitStatus([{ status: "pass" }])).toBe(0);
    expect(exitStatus([{ status: "fail" }])).toBe(1);
    expect(exitStatus([{ status: "fail" }, { status: "error" }])).toBe(2);
    expect(exitStatus([])).toBe(2);
  });
});
