import { describe, expect, it } from "vitest";
import {
  changes,
  codeOf,
  codes,
  junctionAt,
  legEnd,
  legStart,
  lines,
  nearestHub,
  nodes,
  nodesOf,
  plan,
  same,
  sections,
  stopsIn,
  type Leg,
  type Node,
} from "./network.ts";

const at = (line: Node["line"], index: number): Node => ({ line, index });
const ride = (line: Node["line"], from: number, to: number): Leg => ({ kind: "ride", line, from, to });

// Every station the plan stands at, in order: each stop a ride passes and
// both ends of every change on foot.
function visits(from: Node, legs: Leg[]) {
  const out = [codeOf(from)];
  for (const leg of legs) {
    if (leg.kind !== "ride") {
      out.push(codeOf(leg.to));
      continue;
    }
    const s = Math.sign(leg.to - leg.from);
    for (let i = leg.from + s; i !== leg.to + s; i += s) out.push(lines[leg.line].stops[i]!.code);
  }
  return out;
}

// Neighbouring stops on each service, and the two junctions, both ways.
const adjacent = new Set<string>(["Y13E06", "E06Y13", "E28E28"]);
for (const line of Object.values(lines))
  for (let i = 1; i < line.stops.length; i++) {
    const [a, b] = [line.stops[i - 1]!.code, line.stops[i]!.code];
    adjacent.add(a + b).add(b + a);
  }

describe("Metro network", () => {
  it("has 15 codes at 14 stations on three services and two junctions", () => {
    expect(lines.Y.stops.map((s) => s.code)).toEqual(["Y09", "Y10", "Y11", "Y12", "Y13"]);
    expect(lines.N.stops.map((s) => s.code)).toEqual(["E28", "E01", "E02", "E03", "E04", "E05", "E06"]);
    expect(lines.E.stops.map((s) => s.code)).toEqual(["E27", "E28", "E29", "E30"]);
    expect(codes).toHaveLength(15);
    // Y13 and E06 are one place, Iidabashi.
    expect(new Set(codes.map((c) => nodesOf(c).map((n) => lines[n.line].stops[n.index]!.ja)[0])).size).toBe(14);
    expect(nodesOf("E28")).toEqual([at("E", 1), at("N", 0)]);
    expect(junctionAt(at("Y", 4))).toEqual({ kind: "walk", to: at("N", 6) });
    expect(junctionAt(at("N", 6))).toEqual({ kind: "walk", to: at("Y", 4) });
    expect(junctionAt(at("E", 1))).toEqual({ kind: "platform", to: at("N", 0) });
    expect(junctionAt(at("N", 0))).toEqual({ kind: "platform", to: at("E", 1) });
    expect(junctionAt(at("Y", 3))).toBeUndefined();
  });

  it("plans every pair both ways, with no skipped stops and changes only at junctions", () => {
    for (const from of nodes)
      for (const to of codes) {
        const legs = plan(from, to);
        expect(legs, codeOf(from) + " → " + to).not.toBeNull();
        if (codeOf(from) === to) {
          expect(legs).toEqual([]);
          continue;
        }
        let here = from;
        for (const [i, leg] of legs!.entries()) {
          expect(same(legStart(leg), here)).toBe(true);
          if (leg.kind === "ride") {
            expect(leg.from).not.toBe(leg.to);
            expect(lines[leg.line].stops[leg.to]).toBeDefined();
            // Rides and changes alternate: never two rides on one service.
            if (i > 0) expect(legs![i - 1]!.kind).not.toBe("ride");
          } else expect(junctionAt(leg.from)).toEqual({ kind: leg.kind, to: leg.to });
          here = legEnd(leg);
        }
        expect(codeOf(here)).toBe(to);
        // Each step moves to a neighbouring stop or across a junction.
        const seen = visits(from, legs!);
        expect(seen.length).toBe(stopsIn(legs!) + changes(legs!) + 1);
        for (let i = 1; i < seen.length; i++) expect(adjacent.has(seen[i - 1] + seen[i]!), seen.join(" ")).toBe(true);
        // And the reverse trip back to the same platform has the same changes
        // and stops. (Back to the code alone may end on the other Tochomae
        // platform with one change fewer.)
        const back = plan(here, from)!;
        expect([changes(back), stopsIn(back)]).toEqual([changes(legs!), stopsIn(legs!)]);
      }
  });

  it("goes hub to hub through Iidabashi and Tochomae, and back", () => {
    expect(plan(at("Y", 0), "E27")).toEqual([
      ride("Y", 0, 4),
      { kind: "walk", from: at("Y", 4), to: at("N", 6) },
      ride("N", 6, 0),
      { kind: "platform", from: at("N", 0), to: at("E", 1) },
      ride("E", 1, 0),
    ]);
    expect(plan(at("E", 0), "Y09")).toEqual([
      ride("E", 0, 1),
      { kind: "platform", from: at("E", 1), to: at("N", 0) },
      ride("N", 0, 6),
      { kind: "walk", from: at("N", 6), to: at("Y", 4) },
      ride("Y", 4, 0),
    ]);
    expect(visits(at("Y", 0), plan(at("Y", 0), "E27")!)).toEqual([
      "Y09", "Y10", "Y11", "Y12", "Y13", "E06", "E05", "E04", "E03", "E02", "E01", "E28", "E28", "E27",
    ]);
  });

  it("reaches E29 and E30 from the Yurakucho side and back", () => {
    expect(plan(at("Y", 2), "E30")!.at(-1)).toEqual(ride("E", 1, 3));
    expect(visits(at("Y", 2), plan(at("Y", 2), "E30")!).slice(-5)).toEqual(["E01", "E28", "E28", "E29", "E30"]);
    expect(plan(at("E", 3), "Y10")).toEqual([
      ride("E", 3, 1),
      { kind: "platform", from: at("E", 1), to: at("N", 0) },
      ride("N", 0, 6),
      { kind: "walk", from: at("N", 6), to: at("Y", 4) },
      ride("Y", 4, 1),
    ]);
  });

  it("changes platform at Tochomae only when the trip needs the other run", () => {
    // Either Tochomae platform is already Tochomae.
    expect(plan(at("N", 0), "E28")).toEqual([]);
    expect(plan(at("E", 1), "E28")).toEqual([]);
    // Choosing the connecting platform itself, without a ride.
    expect(plan(at("E", 1), at("N", 0))).toEqual([{ kind: "platform", from: at("E", 1), to: at("N", 0) }]);
    expect(plan(at("N", 0), at("E", 1))).toEqual([{ kind: "platform", from: at("N", 0), to: at("E", 1) }]);
    expect(plan(at("E", 1), "E01")).toEqual([{ kind: "platform", from: at("E", 1), to: at("N", 0) }, ride("N", 0, 1)]);
    expect(plan(at("N", 0), "E29")).toEqual([{ kind: "platform", from: at("N", 0), to: at("E", 1) }, ride("E", 1, 2)]);
    // Iidabashi: the walk alone is a trip to the other station.
    expect(plan(at("Y", 4), "E06")).toEqual([{ kind: "walk", from: at("Y", 4), to: at("N", 6) }]);
    expect(plan(at("N", 6), "Y13")).toEqual([{ kind: "walk", from: at("N", 6), to: at("Y", 4) }]);
  });

  it("prefers fewer changes, then fewer stops", () => {
    // From E01, Tochomae and the Oedo hub are one change away; Iidabashi is not.
    expect(plan(at("N", 1), "E27")).toEqual([ride("N", 1, 0), { kind: "platform", from: at("N", 0), to: at("E", 1) }, ride("E", 1, 0)]);
    expect(plan(at("N", 1), "E06")).toEqual([ride("N", 1, 6)]);
    expect(plan({ line: "Y", index: 9 }, "Y09")).toBeNull();
  });

  it("finds the nearest JR hub for G", () => {
    expect(nearestHub(at("Y", 4))!.code).toBe("Y09");
    expect(nearestHub(at("N", 6))!.code).toBe("Y09");
    expect(nearestHub(at("N", 1))!.code).toBe("E27");
    expect(nearestHub(at("N", 0))!.code).toBe("E27");
    expect(nearestHub(at("E", 3))!.code).toBe("E27");
    expect(nearestHub(at("Y", 0))!.legs).toEqual([]);
  });

  it("lists every station once from either hub, own line first", () => {
    for (const home of ["Y", "E"] as const) {
      const list = sections(home);
      const buttons = list.flatMap((s) => s.stops.filter((x) => x.button).map((x) => x.code));
      expect(buttons).toHaveLength(15);
      expect(new Set(buttons).size).toBe(15);
      expect(buttons.slice(0, 4)).toEqual(home === "Y" ? ["Y09", "Y10", "Y11", "Y12"] : ["E27", "E28", "E29", "E30"]);
      expect(list.map((s) => s.via ?? "")).toEqual(home === "Y" ? ["", "walk", "platform"] : ["", "platform", "walk"]);
      // Tochomae shows once as a button and once as a marker on the other run.
      expect(list.flatMap((s) => s.stops.filter((x) => x.code === "E28").map((x) => x.button)).sort()).toEqual([false, true]);
    }
  });
});
