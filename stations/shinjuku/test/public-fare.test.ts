import { expect, it } from "vitest";
import { createRouter, DEFAULT_PROFILE, routeBetween } from "@gteki/navigation";
import { loadShinjukuBundle } from "../data/bundle.ts";

// #2255 A10, 2026-12-16 JST. The clip gate counts failures. Protect the identities
// as well, so a missing public walk cannot be exchanged for a fare shortcut.
it("keeps the two E27 unpaid approaches separate until a public link is mapped", () => {
  const { bundle } = loadShinjukuBundle();
  const router = createRouter(bundle);
  const first = ["exit:1", "exit:2", "exit:5", "gate:1", "gate:2"];
  const second = ["exit:3", "exit:4", "exit:6", "gate:3", "elevator:1"];
  const expected = first.flatMap(a => second.flatMap(b => [`${a}>${b}`, `${b}>${a}`])).sort();
  const places = bundle.pois.filter(p => p.connectorNodeIds.length > 0);
  for (const profile of [DEFAULT_PROFILE, { ...DEFAULT_PROFILE, at: { weekday: "mon" as const, minutes: 720 }, timeZone: "Asia/Tokyo" }]) {
    const refused: string[] = [], same: string[] = [];
    for (const from of places) for (const to of places) {
      if (from.id === to.id) continue;
      const route = routeBetween(router, { kind: "poi", poi: from }, to, profile);
      if (route.ok) continue;
      const pair = from.id.slice(4) + ">" + to.id.slice(4);
      if (route.reason === "start_equals_goal") same.push(pair);
      else {
        expect(route, pair).toMatchObject({ reason: "no_path", detail: "fare_pass_through" });
        refused.push(pair);
      }
    }
    expect(same.sort()).toEqual(["elevator:1>exit:3", "exit:3>elevator:1"]);
    expect(refused.sort()).toEqual(expected);
  }
});
