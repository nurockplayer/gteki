// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRouter, describeRoute, instructionPoints, routeBetween, routePolyline } from "@gteki/navigation";
import type { PolylinePoint, RouteResult, Router } from "@gteki/navigation";
import { parseStationFiles } from "@gteki/schema";
import type { StationBundle } from "@gteki/schema";
import { appendLevelChanges, levelChanges } from "./levelChanges.ts";

let bundle: StationBundle;
let router: Router;

beforeAll(() => {
  const read = (f: string): unknown => JSON.parse(readFileSync(`stations/shinjuku/gteki/${f}`, "utf8"));
  const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"));
  if (!parsed.ok || !parsed.bundle) throw new Error("Shinjuku bundle failed to parse");
  bundle = parsed.bundle;
  router = createRouter(bundle);
});

function route(fromId: string, toId: string, stepFree = false, b = bundle, r = router) {
  const from = b.pois.find((p) => p.id === fromId)!;
  const to = b.pois.find((p) => p.id === toId)!;
  const result = routeBetween(r, { kind: "poi", poi: from }, to, { fare: "ticketed", stepFree });
  if (!result.ok) throw new Error(result.reason);
  return { route: result, polyline: routePolyline(b, result), instructions: describeRoute(b, result, "en", to, from) };
}

const summary = (r: { route: RouteResult; polyline: PolylinePoint[]; instructions: ReturnType<typeof describeRoute> }, b = bundle) =>
  levelChanges(b, r.route, r.polyline, r.instructions).map((c) => ({
    mode: c.mode, steps: c.stepIndexes, from: c.fromFloorId, to: c.toFloorId, via: c.viaFloorIds, vertical: c.vertical,
  }));

describe("levelChanges on the real Shinjuku bundle", () => {
  it("lists Exit 1 → Oedo's stairs (through the GL–B1 landing) and both escalators, in walking order", () => {
    const r = route("poi:exit:1", "poi:platform:oedo");
    expect(summary(r)).toEqual([
      { mode: "stairs", steps: [0, 1, 2, 3, 4], from: "toei-nwd-0", to: "toei-nwd-m1", via: ["toei-nwd-m0_5"], vertical: "down" },
      { mode: "escalator", steps: [15], from: "toei-nwd-m1", to: "toei-nwd-m3", via: [], vertical: "down" },
      { mode: "escalator", steps: [21], from: "toei-nwd-m3", to: "toei-nwd-m6", via: [], vertical: "down" },
    ]);
    // The stored stair edges are walked reversed: the focused points still run from the street to B1.
    expect(r.route.steps[0]!.reversed).toBe(true);
    const [stairs, escalator] = levelChanges(bundle, r.route, r.polyline, r.instructions);
    expect(stairs!.points).toEqual(instructionPoints(r.polyline, { stepIndexes: [0, 1, 2, 3, 4] }));
    expect(stairs!.points[0]).toBe(r.polyline[0]);
    const b1 = bundle.nodes.find((n) => n.id === r.route.steps[4]!.toNodeId)!;
    expect(stairs!.points.at(-1)).toMatchObject({ x: b1.position.x, y: b1.position.y, floorId: "toei-nwd-m1" });
    // Each escalator is framed from the junction it is entered at, which the previous walk ends on.
    expect(escalator!.points.map((p) => p.stepIndex)).toEqual([14, 15]);
  });

  it("lists the reversed trip Oedo → Exit 1 going up, escalators first", () => {
    expect(summary(route("poi:platform:oedo", "poi:exit:1"))).toEqual([
      { mode: "escalator", steps: [1], from: "toei-nwd-m6", to: "toei-nwd-m3", via: [], vertical: "up" },
      { mode: "escalator", steps: [7], from: "toei-nwd-m3", to: "toei-nwd-m1", via: [], vertical: "up" },
      { mode: "stairs", steps: [18, 19, 20, 21, 22], from: "toei-nwd-m1", to: "toei-nwd-0", via: ["toei-nwd-m0_5"], vertical: "up" },
    ]);
  });

  it("names the lifts on a step-free trip and leaves out ramps that stay on one floor", () => {
    const r = route("poi:platform:oedo", "poi:exit:3", true);
    expect(r.route.steps.some((s) => s.mode === "ramp")).toBe(true);
    expect(summary(r)).toEqual([
      { mode: "elevator", steps: [1, 2, 3, 4], from: "toei-nwd-m6", to: "toei-nwd-m2", via: ["toei-nwd-m3"], vertical: "up" },
      { mode: "elevator", steps: [21, 22, 23, 24], from: "toei-nwd-m2", to: "toei-nwd-1", via: ["toei-nwd-m1"], vertical: "up" },
    ]);
  });

  it("ends a change on a mezzanine landing when the route does", () => {
    const r = route("poi:exit:1", "poi:platform:oedo");
    const cut: RouteResult = { ...r.route, steps: r.route.steps.slice(0, 2), nodeIds: r.route.nodeIds.slice(0, 3) };
    expect(summary({ route: cut, polyline: routePolyline(bundle, cut), instructions: describeRoute(bundle, cut, "en") })).toEqual([
      { mode: "stairs", steps: [0], from: "toei-nwd-0", to: "toei-nwd-m0_5", via: [], vertical: "down" },
    ]);
  });

  it("leaves out a change over an unverified or geometry-only edge, and every change of a synthetic route", () => {
    const r = route("poi:exit:1", "poi:platform:oedo");
    const escalatorEdge = r.route.steps[15]!.edgeId;
    for (const verification of ["unverified", "geometry_only"] as const) {
      const edited: StationBundle = { ...bundle, edges: bundle.edges.map((e) => e.id === escalatorEdge ? { ...e, verification } : e) };
      expect(summary(r, edited).map((c) => c.steps)).toEqual([[0, 1, 2, 3, 4], [21]]);
    }
    expect(levelChanges(bundle, { ...r.route, synthetic: true }, r.polyline, r.instructions)).toEqual([]);
  });

  it("leaves out a step the route line does not draw and never frames an appended preview leg", () => {
    const r = route("poi:exit:1", "poi:platform:oedo");
    expect(summary({ ...r, polyline: r.polyline.filter((p) => p.stepIndex !== 15) }).map((c) => c.steps)).toEqual([[0, 1, 2, 3, 4], [21]]);
    const extra = r.route.steps.length;
    const last = r.polyline.at(-1)!;
    const appended = [...r.polyline, { ...last, x: last.x + 5, stepIndex: extra }, { ...last, x: last.x + 9, stepIndex: extra }];
    const changes = levelChanges(bundle, r.route, appended, r.instructions);
    expect(changes).toHaveLength(3);
    for (const c of changes) {
      expect(c.stepIndexes).not.toContain(extra);
      expect(c.points.every((p) => p.stepIndex !== extra)).toBe(true);
    }
  });

  it("keeps a change but shows no direction when no instruction evidences one", () => {
    const r = route("poi:exit:1", "poi:platform:oedo");
    expect(summary({ ...r, instructions: [] }).map((c) => c.vertical)).toEqual([null, null, null]);
  });

  it("has nothing to show for a route without steps", () => {
    const r = route("poi:exit:1", "poi:platform:oedo");
    const still: RouteResult = { ...r.route, steps: [], nodeIds: r.route.nodeIds.slice(0, 1), floorChanges: 0 };
    expect(levelChanges(bundle, still, r.polyline.slice(0, 1), [])).toEqual([]);
    const card = document.createElement("div");
    appendLevelChanges(card, bundle, still, r.polyline.slice(0, 1), [], "ja", vi.fn());
    expect(card.children).toHaveLength(0);
  });
});

describe("appendLevelChanges", () => {
  it("adds one labelled strip of chips in Japanese and frames only the tapped connector", () => {
    const r = route("poi:exit:1", "poi:platform:oedo");
    const card = document.createElement("div");
    const focus = vi.fn();
    appendLevelChanges(card, bundle, r.route, r.polyline, describeRoute(bundle, r.route, "ja"), "ja", focus);
    const strip = card.querySelector(".level-changes")!;
    expect(strip.getAttribute("role")).toBe("group");
    expect(strip.getAttribute("aria-label")).toContain("階の移動");
    const chips = [...strip.querySelectorAll<HTMLButtonElement>("button.level-change")];
    expect(chips.map((c) => c.querySelector(".level-change-floors")!.textContent)).toEqual(["地上 → 地下1階", "地下1階 → 地下4階", "地下4階 → 地下7階"]);
    expect(chips.map((c) => c.dataset.mode)).toEqual(["stairs", "escalator", "escalator"]);
    expect(chips[0]!.getAttribute("aria-label")).toBe("階段：地上から地下1階へ（下り）、GL–B1 中間経由。3Dで場所を表示");
    expect(chips[1]!.getAttribute("aria-label")).toBe("エスカレーター：地下1階から地下4階へ（下り）。3Dで場所を表示");
    expect(chips.every((c) => c.type === "button" && c.querySelector("svg[aria-hidden=true]"))).toBe(true);

    chips[1]!.click();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith(instructionPoints(r.polyline, { stepIndexes: [15] }));
    expect(chips[1]!.classList.contains("is-focused")).toBe(true);
    chips[0]!.click();
    expect(focus).toHaveBeenLastCalledWith(instructionPoints(r.polyline, { stepIndexes: [0, 1, 2, 3, 4] }));
    expect(strip.querySelectorAll(".is-focused")).toHaveLength(1);
  });

  it("labels lifts in English and drops the direction glyph when not evidenced", () => {
    const r = route("poi:platform:oedo", "poi:exit:3", true);
    const card = document.createElement("div");
    appendLevelChanges(card, bundle, r.route, r.polyline, r.instructions, "en", vi.fn());
    const chips = [...card.querySelectorAll<HTMLButtonElement>(".level-change")];
    expect(chips.map((c) => c.querySelector(".level-change-floors")!.textContent)).toEqual(["B7 → B2", "B2 → 1F"]);
    expect(chips[0]!.getAttribute("aria-label")).toBe("Lift from B7 to B2, up, via B4. Show in 3D");
    expect(chips[0]!.querySelector(".level-change-sense")!.textContent).toBe("↑");

    const bare = document.createElement("div");
    appendLevelChanges(bare, bundle, r.route, r.polyline, [], "en", vi.fn());
    expect(bare.querySelector(".level-change-sense")).toBeNull();
    expect(bare.querySelector(".level-change")!.getAttribute("aria-label")).toBe("Lift from B7 to B2, via B4. Show in 3D");
  });
});
