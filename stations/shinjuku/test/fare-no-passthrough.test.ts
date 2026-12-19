/** A walk between two points outside the paid area never taps in at one gate and out at another (#2255 A10). */
import { describe, expect, it } from "vitest";
import { createRouter, DEFAULT_PROFILE } from "@gteki/navigation";
import { loadShinjukuBundle } from "../data/bundle.ts";

const { bundle } = loadShinjukuBundle();
const router = createRouter(bundle);
const edges = new Map(bundle.edges.map((edge) => [edge.id, edge]));
const poi = (id: string) => bundle.pois.find((p) => p.id === id)!;
const route = (from: string, to: string) => router.route(poi(from).connectorNodeIds, poi(to).connectorNodeIds, DEFAULT_PROFILE);
const exits = [1, 2, 3, 4, 5, 6].map((n) => `poi:exit:${n}`);

describe("Shinjuku public fare regression", () => {
  it("routes exit 2 to gate 2 along the unpaid concourse, not through the paid area", () => {
    const r = route("poi:exit:2", "poi:gate:2");
    if (!r.ok) throw new Error(r.message);
    expect(r.crossesFareBoundary).toBe(false);
    expect(r.steps.filter((step) => step.mode === "gate" || edges.get(step.edgeId)!.paid)).toEqual([]);
    expect(r.profile.fare).toBe("ticketed");
  });

  it("still takes a ticketed traveller from every exit through one gate to the E27 Oedo platform", () => {
    for (const exit of exits) {
      const r = route(exit, "poi:platform:oedo");
      if (!r.ok) throw new Error(`${exit}: ${r.message}`);
      expect(r.crossesFareBoundary, exit).toBe(true);
      expect(r.steps.filter((step) => step.mode === "gate"), exit).toHaveLength(1);
    }
  });

  it("never sends an exit-to-exit walk through the paid area, and says a refusal is a gap in the map", () => {
    let routed = 0;
    for (const from of exits)
      for (const to of exits) {
        if (from === to) continue;
        const r = route(from, to);
        if (!r.ok) {
          expect(r.reason, `${from}→${to}`).toBe("no_path");
          expect(r.message, `${from}→${to}`).toMatch(/gap in the map/);
          continue;
        }
        routed++;
        expect(r.steps.filter((step) => step.mode === "gate" || edges.get(step.edgeId)!.paid), `${from}→${to}`).toEqual([]);
      }
    // Same-half pairs: exits 1/2/5 north and 3/4/6 south.
    expect(routed).toBe(12);
  });

  it("refuses exactly the 50 named cross-half pairs of the #2255 gate reset plus the 2 co-located ones, so a swap cannot hide behind the count (#2259)", () => {
    // Our map has no unpaid link between the two E27 halves (audit B3). When B3 is mapped from evidence,
    // these pairs must route again and this list shrinks; it never grows by relaxing the fare rule.
    const north = ["poi:exit:1", "poi:exit:2", "poi:exit:5", "poi:gate:1", "poi:gate:2"];
    const south = ["poi:exit:3", "poi:exit:4", "poi:exit:6", "poi:gate:3", "poi:elevator:1"];
    // Plus the 2 pre-existing refusals: exit 3 and lift 1 share a connector node (start_equals_goal).
    const coLocated = ["poi:exit:3→poi:elevator:1", "poi:elevator:1→poi:exit:3"];
    const expected = [...north.flatMap((a) => south.map((b) => `${a}→${b}`)), ...south.flatMap((a) => north.map((b) => `${a}→${b}`)), ...coLocated].sort();
    const all = [...north, ...south];
    const refused: string[] = [];
    for (const from of all)
      for (const to of all) {
        if (from === to) continue;
        const r = route(from, to);
        if (r.ok) expect(r.steps.filter((step) => step.mode === "gate" || edges.get(step.edgeId)!.paid), `${from}→${to}`).toEqual([]);
        else refused.push(`${from}→${to}`);
      }
    expect(refused.sort()).toEqual(expected);
  });
});
