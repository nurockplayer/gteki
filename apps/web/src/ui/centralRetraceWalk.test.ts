// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createRouter, type PolylinePoint } from "@gteki/navigation";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { navmeshPaths, previewBundle } from "../../../../stations/ikebukuro/gteki/scene.ts";
import type { Explorer } from "../explorer/explorer.ts";
import { centralJunctions } from "./centralJunctions.ts";
import { centralStart, planCentralWalk, type CentralStop } from "./centralWalk.ts";
import { Exit35Walk } from "./exit35Walk.ts";

const parsed = parseStationFiles(manifest, graph, pois, tenants);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const bundle = await previewBundle(parsed.bundle), router = createRouter(bundle), nav = await navmeshPaths();
const plan = (id: string, back = false) => planCentralWalk(bundle, router, { fare: "ticketed", stepFree: false }, id, back, {
  navmeshRoutePaths: () => nav, connectorRoutePaths: () => new Map(), previewWalkLeg: (_start, path) => path.slice(),
})!;
/** The public B1 hall stop (hall: true) and a ticketed JR platform stop. */
const hall = centralJunctions(parsed.bundle, bundle).find(s => s.poiId === "b1:c_w")!;
const platform: CentralStop = { poiId: "jr-platform-1", label: { ja: "1番線", en: "Platform 1" } };

type P = { x: number; y: number; z: number };
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const near = (a: P, b: P) => expect(dist(a, b)).toBeLessThan(.01);
const same = (actual: P[], expected: P[]) => {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((p, i) => near(p, expected[i]!));
};
function metersLeft(points: P[]) {
  const meters = points.map(() => 0);
  for (let i = points.length - 2; i >= 0; i--) meters[i] = meters[i + 1]! + dist(points[i]!, points[i + 1]!);
  return meters;
}
/** Distance from a spot to the drawn line. */
function gapTo(points: P[], p: P) {
  let gap = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, dx = points[i]!.x - a.x, dy = points[i]!.y - a.y, dz = points[i]!.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / (dx * dx + dy * dy + dz * dz || 1)));
    gap = Math.min(gap, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t, p.z - a.z - dz * t));
  }
  return gap;
}
/** The spot `walked` metres along the line, with the unit left normal of its segment. */
function along(points: PolylinePoint[], walked: number) {
  const left = metersLeft(points), want = Math.max(0, left[0]! - walked);
  const i = Math.max(1, left.findIndex(m => m <= want)), a = points[i - 1]!, b = points[i]!;
  const f = (want - left[i]!) / (left[i - 1]! - left[i]! || 1), len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: b.x + (a.x - b.x) * f, y: b.y + (a.y - b.y) * f, z: b.z + (a.z - b.z) * f, nx: (a.y - b.y) / len, ny: (b.x - a.x) / len };
}
/** A dogleg off the line: straight out to 2.5 m, then 2 m alongside it. Only where the ground around is clear. */
function detour(points: PolylinePoint[]) {
  const total = metersLeft(points)[0]!;
  for (const frac of [.5, .35, .65, .2, .8]) for (const sign of [1, -1]) {
    const s = along(points, total * frac), nx = sign * s.nx, ny = sign * s.ny;
    const out = [.5, 1, 2, 2.5].map((d): P => ({ x: s.x + nx * d, y: s.y + ny * d, z: s.z }));
    const side = [.5, 1, 1.5, 2].map((d): P => ({ x: out[3]!.x + s.ny * d, y: out[3]!.y - s.nx * d, z: s.z }));
    const clear = out.every((p, i) => gapTo(points, p) > [.5, 1, 2, 2.5][i]! - .02) && side.every(p => gapTo(points, p) > 1.9);
    if (clear) return { s: { x: s.x, y: s.y, z: s.z } as P, steps: [...out, ...side] };
  }
  throw new Error("no clear ground beside the line");
}

const q = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const button = (selector: string) => q(selector) as HTMLButtonElement;
const row = () => document.querySelector<HTMLElement>(".central-retrace");
const shown = () => { const r = row(); return !!r && !r.hidden; };

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function mount(id: string, stop: CentralStop, ride?: () => void) {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const legs = { out: plan(id), back: plan(id, true) };
  const routed = vi.spyOn(router, "route");
  const explorer = { currentMode: "walk", guidePaused: false, expressRiding: false, avatarEnu: { ...legs.out.points[0]! } as P,
    startGuide: vi.fn(), stopGuide: vi.fn(), setGuidePaused: vi.fn(), clearRoute: vi.fn(), walkFrom: vi.fn(),
    previewWalkLeg: vi.fn((_start: P, path: P[]): P[] | null => path) };
  explorer.startGuide.mockImplementation(() => { explorer.currentMode = "guide"; explorer.guidePaused = false; });
  explorer.stopGuide.mockImplementation(() => { explorer.currentMode = "walk"; explorer.guidePaused = false; });
  explorer.setGuidePaused.mockImplementation((paused: boolean) => { explorer.guidePaused = paused; });
  const plans = vi.fn((back: boolean) => back ? legs.back : legs.out);
  const walk = new Exit35Walk(document.body, explorer as unknown as Explorer, legs.out, () => "en", plans,
    vi.fn(), vi.fn(), stop, vi.fn(), vi.fn(), centralStart, undefined, undefined, false, undefined, ride);
  walk.open(false);
  const stand = (p: P, done = false) => { explorer.avatarEnu = { x: p.x, y: p.y, z: p.z }; walk.update(done); };
  return { explorer, legs, plans, routed, walk, stand, action: button(".exit35-action") };
}
/** Free walking on a hall leg, out along a dogleg beyond 1.5 m. */
function strayed() {
  const m = mount("b1:c_w", hall), { s, steps } = detour(m.legs.out.points);
  m.stand(s);
  steps.forEach(p => m.stand(p));
  return { ...m, s, steps };
}

describe("the way back from a detour on a public B1 hall leg", () => {
  it("is the hall leg: public, not ticketed, with a hidden row until it is needed", () => {
    const { legs } = mount("b1:c_w", hall);
    expect(hall.hall).toBe(true);
    expect(legs.out.route.profile.fare).not.toBe("ticketed");
    expect(row()?.hidden).toBe(true);
  });

  it("shows beyond 1.5 m off the line, hides again on it, and keeps Guide me back", () => {
    const { legs, stand, action } = mount("b1:c_w", hall), { s, steps } = detour(legs.out.points);
    stand(s);
    expect(shown()).toBe(false);
    expect(action.textContent).toBe("Guide me");
    expect(steps.map(p => (stand(p), shown()))).toEqual([false, false, true, true, true, true, true, true]);
    expect(q(".exit35-cue").textContent).toBe("Off route · retrace your steps");
    expect(action.textContent).toBe("Guide me back");
    stand(s);
    expect(shown()).toBe(false);
    expect(action.textContent).toBe("Guide me");
    expect(gapTo(legs.out.points, s)).toBeLessThan(.01);
  });

  it("shows for 1.5 m of manual walking backwards along the line, and hides on making headway", () => {
    const { legs, stand } = mount("b1:c_w", hall);
    expect(metersLeft(legs.out.points)[0]).toBeGreaterThan(10);
    const at = (walked: number) => (stand(along(legs.out.points, walked)), shown());
    expect([2, 3, 4, 5, 6, 5, 4, 7].map(at)).toEqual([false, false, false, false, false, false, true, false]);
  });

  it("refuses an unpreviewable return, then guides from the actual feet back over the walked dogleg", () => {
    const { explorer, legs, plans, routed, stand, action, s, steps } = strayed();
    const { points } = legs.out;
    explorer.previewWalkLeg.mockReturnValueOnce(null);
    action.click();
    expect(explorer.startGuide).not.toHaveBeenCalled();
    expect(q(".exit35-cue").textContent).toContain("Path unclear");
    expect(action.textContent).toBe("Guide me back");
    expect(shown()).toBe(true);
    action.click();
    expect(explorer.startGuide).toHaveBeenCalledOnce();
    expect(explorer.previewWalkLeg).toHaveBeenCalledTimes(2);

    // Previewed from the feet, over the points just walked, newest first, ending on the line.
    const [first, lead] = explorer.previewWalkLeg.mock.calls[1]!;
    near(first, steps.at(-1)!);
    same(lead.slice(0, -1), [...steps].reverse().slice(1));
    expect(gapTo(points, lead.at(-1)!)).toBeLessThan(.01);
    expect(dist(lead.at(-1)!, s)).toBeLessThan(.6);

    const [path, , , , nodes] = explorer.startGuide.mock.calls[0]!;
    same(path.slice(0, lead.length + 1), [first, ...lead]);
    for (let i = 1; i <= lead.length; i++) expect(dist(path[i - 1], path[i])).toBeLessThan(1.1);
    const rest = path.slice(lead.length + 1);
    same(rest, points.slice(points.length - rest.length));
    near(path.at(-1), points.at(-1)!);
    expect(nodes).toEqual(legs.out.route.nodeIds);

    // The row stays up all the way back to within .35 m of the line, and goes once on it.
    const back: P[] = path.slice(0, lead.length + 2);
    const seen = back.map(p => (stand(p), shown()));
    expect(seen).toEqual(back.map(p => gapTo(points, p) > .35));
    expect([seen[0], seen.at(-1)]).toEqual([true, false]);
    expect(action.textContent).toBe("Pause");
    expect(explorer.startGuide).toHaveBeenCalledOnce();
    expect(explorer.walkFrom).not.toHaveBeenCalled();
    expect(plans).not.toHaveBeenCalled();
    expect(routed).not.toHaveBeenCalled();
  });

  it("keeps the last metre visible when the visitor takes over just before the line", () => {
    const { action, stand, steps, s } = strayed();
    action.click();
    for (const point of steps.slice(1).reverse()) stand(point);
    button(".exit35-manual").click();
    expect(shown()).toBe(true);
    expect(action.textContent).toBe("Guide me back");
    stand(steps[0]!);
    expect(shown()).toBe(true);
    stand(s);
    expect(shown()).toBe(false);
    expect(action.textContent).toBe("Guide me");
  });

  it("keeps the row through pause and resume, and after taking over, guides again from where they stand", () => {
    const { explorer, plans, routed, stand, action, walk, steps } = strayed();
    action.click();
    const [path] = explorer.startGuide.mock.calls[0]!;
    stand(path[1]);
    expect(shown()).toBe(true);
    action.click();
    expect(explorer.setGuidePaused).toHaveBeenLastCalledWith(true);
    expect(action.textContent).toBe("Resume");
    expect(shown()).toBe(true);
    action.click();
    expect(explorer.setGuidePaused).toHaveBeenLastCalledWith(false);
    expect(action.textContent).toBe("Pause");
    expect(shown()).toBe(true);
    expect(explorer.startGuide).toHaveBeenCalledOnce();
    expect(explorer.previewWalkLeg).toHaveBeenCalledOnce();

    // Walk freely part-way back, then ask again: a fresh preview from here, along what is left of the dogleg.
    path.slice(2, 4).forEach((p: P) => stand(p));
    button(".exit35-manual").click();
    expect(explorer.stopGuide).toHaveBeenCalledOnce();
    expect(action.textContent).toBe("Guide me back");
    expect(shown()).toBe(true);
    action.click();
    expect(explorer.startGuide).toHaveBeenCalledTimes(2);
    const [again] = explorer.startGuide.mock.calls[1]!;
    near(again[0], path[3]);
    near(again[1], steps[3]!);
    near(explorer.previewWalkLeg.mock.calls[1]![0], explorer.avatarEnu);
    expect(dist(again[0], again[1])).toBeLessThan(1.1);
    expect(plans).not.toHaveBeenCalled();
    expect(routed).not.toHaveBeenCalled();
    expect(explorer.walkFrom).not.toHaveBeenCalled();

    expect(shown()).toBe(true);
    walk.dispose();
    expect(document.querySelector(".exit35")).toBeNull();
    expect(row()).toBeNull();
    expect(explorer.clearRoute).toHaveBeenCalledOnce();
  });

  it("names the endpoint, offers the way back, and plans the reverse leg once", () => {
    const { explorer, legs, plans, routed, stand, action } = mount("b1:c_w", hall);
    const end = legs.out.points.at(-1)!;
    stand(end);
    expect(q(".exit35-label").textContent).toBe(hall.label.en);
    expect(q(".exit35-cue").textContent).toBe("Arrived on B1 · " + hall.label.ja);
    expect(action.textContent).toBe("Return to Central 2");
    expect(shown()).toBe(false);
    action.click();
    expect(plans).toHaveBeenCalledExactlyOnceWith(true);
    const [path, , , , nodes] = explorer.startGuide.mock.calls[0]!;
    near(path[0], end);
    near(path.at(-1), legs.back.points.at(-1)!);
    expect(nodes).toEqual(legs.back.route.nodeIds);
    expect(q(".exit35-label").textContent).toContain(centralStart.label.en);

    stand(legs.back.points.at(-1)!, true);
    expect(q(".exit35-label").textContent).toBe(centralStart.label.en);
    expect(action.textContent).toBe("Go again");
    expect(shown()).toBe(false);
    expect(plans).toHaveBeenCalledOnce();
    expect(routed).not.toHaveBeenCalled();
    expect(explorer.walkFrom).not.toHaveBeenCalled();
  });
});

describe("a ticketed leg", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])("only boards after arrival on a Shinjuku-bound face (platform %i)", n => {
    const ride = vi.fn(), poiId = "jr-platform-" + n;
    const { legs, stand, action } = mount(poiId, { ...platform, poiId }, ride);
    const board = button(".exit35-onward");
    expect(board.hidden).toBe(true);
    stand(legs.out.points.at(-1)!, true);
    const southbound = [1, 2, 5, 6].includes(n);
    expect(board.hidden).toBe(!southbound);
    if (southbound) {
      expect(board.textContent).toContain("Shinjuku");
      board.click();
      expect(ride).toHaveBeenCalledOnce();
      action.click();
      expect(board.hidden).toBe(true);
    }
    expect(ride).toHaveBeenCalledTimes(southbound ? 1 : 0);
  });

  it("never shows the retrace row: off the line, on a guided return, or walking backwards", () => {
    const { explorer, legs, stand, action } = mount("jr-platform-1", platform);
    expect(legs.out.route.profile.fare).toBe("ticketed");
    expect(shown()).toBe(false);
    const { s, steps } = detour(legs.out.points);
    stand(s);
    expect(steps.map(p => (stand(p), shown()))).not.toContain(true);
    expect(action.textContent).toBe("Guide me back");
    action.click();
    expect(explorer.startGuide).toHaveBeenCalledOnce();
    const [path] = explorer.startGuide.mock.calls[0]!;
    expect(gapTo(legs.out.points, steps.at(-1)!)).toBeGreaterThan(1.5);
    expect(path.map((p: P) => (stand(p), shown()))).not.toContain(true);
    explorer.stopGuide();
    const at = (walked: number) => (stand(along(legs.out.points, walked)), shown());
    expect([2, 3, 4, 5, 6, 5, 4, 3, 7].map(at)).not.toContain(true);
  });
});
