import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { Explorer } from "./explorer.ts";

/** A laid-out full-width band (the credit line, the phone's bottom sheet) starting at `top`. */
const band = (top: number, width = 390) => ({
  getClientRects: () => [{}],
  getBoundingClientRect: () => ({ left: 0, top, width, height: 845 - top }),
});

/** A display:none element: no box at all. */
const none = () => ({ getClientRects: () => [], getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) });

const canvas = (w: number, h: number) => ({ getBoundingClientRect: () => ({ left: 0, top: 0, bottom: h, width: w, height: h }) });

/** Exercise the private occluder measurement on a CPU-only stand-in, never construct a renderer. */
function runtime(w = 390, h = 845) {
  // Private runtime fields/methods are intentionally accessed only by this stand-in.
  const e = Object.create(Explorer.prototype) as any;
  Object.assign(e, {
    viewSize: { w, h }, mode: "overview", panelEl: null, minimapEl: null, creditEl: null, sheetEl: null,
    host: canvas(w, h), fitOverview: vi.fn(),
  });
  return e;
}

it("keeps exits clear of the phone planner and ride buttons without moving the camera (#2473)", () => {
  const e = runtime(390, 844);
  const button = (left: number, right: number, top = 480) => ({
    getBoundingClientRect: () => ({ left, right, top, bottom: top + 40, width: right - left, height: 40 }),
  });
  const buttons = new Map([
    [".store-atlas-entry", button(12, 141)], [".station-levels-entry", button(288, 378)],
    [".rail-launch", button(97, 293, 740)],
  ]);
  e.host.parentElement = { dataset: { panel: "open" }, querySelector: (selector: string) => buttons.get(selector) };
  e.camera = new THREE.OrthographicCamera(0, 390, 844, 0, 0, 10);
  e.identityRegions = [];
  e.poiLabels = ([[90, 529], [330, 529], [190, 738]] as const).map(([x, y]) => ({
    poiId: String(x), klass: 2, identityOffsetY: 0, size: { w: 76, h: 28 },
    obj: { matrixWorld: new THREE.Matrix4().makeTranslation(x, 844 - y, -1), element: { style: {} } },
  }));
  e.updateDeclutter(0);
  const offsets = () => e.poiLabels.map((l: any) => parseFloat(l.obj.element.style.translate.split(" ")[1]));
  for (const label of e.poiLabels) expect(label.decluttered).toBe(false);
  expect(offsets()).toEqual([7, 7, -14]);
  e.host.parentElement.dataset.panel = "folded";
  e.updateDeclutter(0);
  expect(offsets()).toEqual([0, 0, 0]);
});

it.each([
  { site: "Shibuya East exit without Store floors", w: 375, h: 667, id: "exit-east", x: 183, y: 586, width: 160, expected: 547 },
  { site: "exit between the planner and Levels without Store floors", w: 375, h: 667, id: "exit-east", x: 337, y: 365, width: 60, expected: 423 },
  { site: "Shibuya East exit panned onto Store floors", w: 390, h: 844, id: "exit-east", x: 117, y: 456, width: 160, expected: 494 },
  { site: "Tokyo Central exit panned onto Store floors", w: 390, h: 844, id: "exit-marunouchi-central", x: 98, y: 456, width: 180, expected: 494 },
  { site: "Tokyo iiyo!! on a short screen", w: 375, h: 667, id: "shop-tyo-iiyo-marunouchi", x: 212, y: 339, width: 61, expected: 375 },
  { site: "Tokyo iiyo!! at the planner edge", w: 390, h: 844, id: "shop-tyo-iiyo-marunouchi", x: 226, y: 419, width: 61, expected: 446 },
])("keeps $site tappable in the open phone overview (#2473)", ({ w, h, id, x, y, width, expected }) => {
  const e = runtime(w, h);
  const box = (left: number, top: number, right: number, bottom: number) => ({
    getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }),
  });
  e.panelEl = box(16, 92, w - 16, h === 667 ? 359 : 430);
  const controls = new Map([
    [".store-atlas-entry", h === 667 ? box(0, 0, 0, 0) : box(12, 438, 142, 478)],
    [".station-levels-entry", h === 667 ? box(323, 367, 363, 407) : box(288, 438, 378, 478)],
    [".rail-launch", box(w / 4, h - 104, 3 * w / 4, h - 56)],
  ]);
  e.host.parentElement = { dataset: { panel: "open" }, querySelector: (selector: string) => controls.get(selector) };
  e.camera = new THREE.OrthographicCamera(0, w, h, 0, 0, 10);
  e.identityRegions = [];
  const style = { translate: "" };
  e.poiLabels = [{
    poiId: id, klass: id.startsWith("exit-") ? 2 : 4, identityOffsetY: 0, size: { w: width, h: 28 },
    obj: { matrixWorld: new THREE.Matrix4().makeTranslation(x, h - y, -1), element: { style } },
  }];
  e.updateDeclutter(0);
  expect(e.poiLabels[0].decluttered).toBe(false);
  expect(y + parseFloat(style.translate.split(" ")[1]!)).toBeCloseTo(expected);
});

it("removes a covered Terrace target until the planner folds (#2645)", () => {
  const e = runtime(375, 667);
  e.camera = new THREE.OrthographicCamera(0, 375, 667, 0, 0, 10);
  e.identityRegions = [];
  e.host.parentElement = { dataset: { panel: "open" }, querySelector: () => null };
  e.panelEl = { getBoundingClientRect: () => ({ left: 16, top: 92, right: 359, bottom: 358.8, width: 343 }) };
  const terrace = {
    poiId: "shop-tyo-marunouchi-terrace", klass: 4, identityOffsetY: 0, size: { w: 104, h: 28 },
    obj: { matrixWorld: new THREE.Matrix4().makeTranslation(157, 667 - 331, -1), element: { style: {} } },
  };
  e.poiLabels = [terrace];
  e.updateDeclutter(0);
  expect(e.poiLabels[0].decluttered).toBe(true);
  e.host.parentElement.dataset.panel = "folded";
  e.updateDeclutter(0);
  expect(e.poiLabels[0].decluttered).toBe(false);
});

it("keeps Oazo clear while Levels still has the initial CSS position (#2645)", () => {
  const e = runtime(390, 844);
  e.camera = new THREE.OrthographicCamera(0, 390, 844, 0, 0, 10);
  e.identityRegions = [];
  const levels = { getBoundingClientRect: () => ({ left: 288, top: 308, right: 378, bottom: 348, width: 90, height: 40 }) };
  e.host.parentElement = { dataset: { panel: "open" }, querySelector: (s: string) => s === ".station-levels-entry" ? levels : null };
  e.panelEl = { getBoundingClientRect: () => ({ left: 16, top: 92, right: 374, bottom: 429.6, width: 358 }) };
  const style = { translate: "" };
  e.poiLabels = [{
    poiId: "shop-tyo-marunouchi-oazo", klass: 4, identityOffsetY: 0, size: { w: 145, h: 28 },
    obj: { matrixWorld: new THREE.Matrix4().makeTranslation(241, 844 - 481, -1), element: { style } },
  }];
  e.updateDeclutter(0);
  expect(e.poiLabels[0].decluttered).toBe(false);
  expect(481 + parseFloat(style.translate.split(" ")[1]!) - 14).toBeGreaterThanOrEqual(478);
});

describe("labels beside Store floors and Levels on a wide overview (#2615)", () => {
  // Measured from the 960×600 capture.
  const atlas = [426, 51, 571, 92] as const, levels = [580, 51, 670, 86] as const;
  const box = ([left, top, right, bottom]: readonly number[]) => ({
    getBoundingClientRect: () => ({ left, top, right, bottom, width: right! - left!, height: bottom! - top! }),
  });
  const setup = (chips: { id: string; klass: number; x: number; y: number; w: number }[]) => {
    const e = runtime(960, 600);
    const controls = new Map([[".store-atlas-entry", box(atlas)], [".station-levels-entry", box(levels)]]);
    e.host.parentElement = { dataset: { panel: "open" }, querySelector: (s: string) => controls.get(s) };
    e.camera = new THREE.OrthographicCamera(0, 960, 600, 0, 0, 10);
    e.identityRegions = [];
    e.poiLabels = chips.map(({ id, klass, x, y, w }) => ({
      poiId: id, klass, selected: klass === 0, identityOffsetY: 0, size: { w, h: 28 },
      obj: { visible: true, matrixWorld: new THREE.Matrix4().makeTranslation(x, 600 - y, -1), element: { style: { translate: "" } } },
    }));
    const place = () => {
      e.updateDeclutter(0);
      return e.poiLabels.map((l: any, i: number) => {
        const [dx, dy] = l.obj.element.style.translate.split(" ").map(parseFloat);
        return { hidden: l.decluttered, x: chips[i]!.x + dx, y: chips[i]!.y + dy, w: chips[i]!.w };
      });
    };
    return { controls, place };
  };
  const overlaps = (c: { x: number; y: number; w: number }, [x0, y0, x1, y1]: readonly number[]) =>
    c.x - c.w / 2 < x1! && c.x + c.w / 2 > x0! && c.y - 14 < y1! && c.y + 14 > y0!;

  it("keeps a shop chip off both controls and lets the exit below keep its place", () => {
    const { place } = setup([{ id: "tobu-14f", klass: 4, x: 660, y: 79, w: 248 }, { id: "exit-10", klass: 2, x: 578, y: 111, w: 76 }]);
    const [shop, exit] = place();
    expect(exit).toMatchObject({ hidden: false, x: 578, y: 111 });
    expect(shop.hidden || ![atlas, levels].some(r => overlaps(shop, r))).toBe(true);
  });

  it("moves a selected destination clear instead of dropping it", () => {
    const [chip] = setup([{ id: "tobu-14f", klass: 0, x: 660, y: 79, w: 248 }]).place();
    expect(chip.hidden).toBe(false);
    expect([atlas, levels].some(r => overlaps(chip, r))).toBe(false);
  });

  it("follows the controls when they move under a still camera", () => {
    const { controls, place } = setup([{ id: "tobu-14f", klass: 4, x: 700, y: 300, w: 248 }]);
    expect(place()[0]).toMatchObject({ hidden: false, x: 700, y: 300 });
    const moved = [580, 280, 670, 315] as const;
    controls.set(".station-levels-entry", box(moved));
    const [chip] = place();
    expect(chip.hidden).toBe(false);
    expect(overlaps(chip, moved)).toBe(false);
    controls.set(".station-levels-entry", box([0, 0, 0, 0]));
    expect(place()[0]).toMatchObject({ hidden: false, x: 700, y: 300 });
  });
});

describe("the route sheet as an overview occluder (#385)", () => {
  it("ends the phone's free area above an open, full-width sheet", () => {
    const e = runtime();
    e.creditEl = band(807); // the 38 px credit strip along the canvas bottom
    const before = e.freeRect();
    expect(before.y + before.h).toBe(807);
    e.sheetEl = band(507); // a 300 px sheet standing on that strip
    const after = e.freeRect();
    expect(after.y).toBe(0);
    expect(after.y + after.h).toBe(507);
  });

  it("keeps the larger of the sheet and the credit line", () => {
    for (const [creditTop, sheetTop, end] of [[700, 740, 700], [807, 507, 507]] as const) {
      const e = runtime();
      e.creditEl = band(creditTop);
      e.sheetEl = band(sheetTop);
      const free = e.freeRect();
      expect(free.y + free.h).toBe(end);
    }
  });

  it("fits the network above the open sheet without the phone's minimum map size", () => {
    const e = runtime();
    e.panelEl = {
      // A realistic non-station panel: ordinary classes only, never the station one Explorer.belowTopbar looks for.
      classList: { contains: (name: string) => ["panel"].includes(name) },
      getClientRects: () => [{}],
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 350 }),
    };
    e.creditEl = band(807);
    e.sheetEl = band(480); // Only 130 px remain between the panel and the sheet.
    const points = [new THREE.Vector3(-100, 0, -100), new THREE.Vector3(100, 0, 100)];
    e.framed = new THREE.Box3().setFromPoints(points);
    e.framedPts = e.routablePts = points;
    e.camera = new THREE.PerspectiveCamera(48, 390 / 845, 0.1, 2000);
    e.orbit = { target: new THREE.Vector3(), update: () => e.camera.lookAt(e.orbit.target) };
    (Explorer.prototype as any).fitOverview.call(e);
    const frame = e.overviewFrame();
    const free = e.freeRect();
    expect(frame.extentShare).toBeLessThanOrEqual(1);
    expect(frame.bbox.x0).toBeGreaterThanOrEqual(free.x - 2);
    expect(frame.bbox.x1).toBeLessThanOrEqual(free.x + free.w + 2);
    expect(frame.bbox.y0).toBeGreaterThanOrEqual(free.y - 2);
    expect(frame.bbox.y1).toBeLessThanOrEqual(free.y + free.h + 2);
  });

  it("uses more of the short band while the phone sheet is open", () => {
    const e = runtime(412, 860);
    e.sheetEl = band(482, 412);
    e.freeRect = () => e.sheetEl ? { x: 0, y: 312, w: 412, h: 170 } : { x: 0, y: 418, w: 412, h: 383 };
    const points = [new THREE.Vector3(-55, 0, -75), new THREE.Vector3(55, 0, 75)];
    e.framed = new THREE.Box3().setFromPoints(points);
    e.framedPts = e.routablePts = points;
    e.camera = new THREE.PerspectiveCamera(48, 412 / 860, 0.1, 2000);
    e.orbit = { target: new THREE.Vector3(), update: () => e.camera.lookAt(e.orbit.target) };
    e.fitOverview = (Explorer.prototype as any).fitOverview;
    e.refitOverview();
    const open = e.overviewFrame();
    e.sheetEl = null;
    e.refitOverview();
    const closed = e.overviewFrame();
    expect(open.extentShare - closed.extentShare).toBeGreaterThan(0.001);
    expect(closed.viewportShare).toBeGreaterThan(open.viewportShare);
  });

  it("ignores a closed sheet and the transparent sheet in walk or guide", () => {
    const expected = runtime().freeRect();
    const closed = runtime();
    closed.sheetEl = none();
    expect(closed.freeRect()).toEqual(expected);
    for (const mode of ["walk", "guide"]) {
      const e = runtime();
      e.mode = mode;
      e.sheetEl = band(507);
      expect(e.freeRect()).toEqual(expected);
    }
  });

  it("leaves desktop framing unchanged: its sheet is a narrow left column", () => {
    const e = runtime(1280, 720);
    const before = e.freeRect();
    e.sheetEl = band(300, 400);
    expect(e.freeRect()).toEqual(before);
    // The same width, but spanning the canvas: a phone lay-out counts.
    e.sheetEl = band(300, 1280);
    expect(e.freeRect().y + e.freeRect().h).toBe(300);
  });

  it("refits an automatic overview when the sheet is named, never a user-moved camera", () => {
    const e = runtime();
    const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    e.framed = box.clone();
    e.setSheet(band(507));
    expect(e.fitOverview).toHaveBeenCalledTimes(1);
    // A reset (the route cleared) only changes the band size; the open/closed refit still follows it.
    e.setSheet(band(600));
    expect(e.fitOverview).toHaveBeenCalledTimes(2);
    // The user moved the camera: `framed` is cleared, so no automatic refit may run.
    e.framed = null;
    e.setSheet(band(500));
    expect(e.fitOverview).toHaveBeenCalledTimes(2);
    // Outside the overview the sheet is transparent and blocks nothing, so nothing refits.
    e.mode = "walk";
    e.framed = box.clone();
    e.setSheet(band(500));
    expect(e.fitOverview).toHaveBeenCalledTimes(2);
  });
});

it("keeps Ikebukuro 20a beside the compass and ahead of its neighbouring exit (#2548)", () => {
  const e = runtime(375, 667);
  e.camera = new THREE.OrthographicCamera(0, 375, 667, 0, 0, 10);
  e.identityRegions = [];
  e.compass = { blockedRect: () => ({ x0: 299, y0: 100, x1: 363, y1: 172 }) };
  e.poiLabels = [["20a", 269.6, 132.2], ["JR Central 2", 110, 285], ["20c", 269, 132]].map(
    ([poiId, x, y], i) => ({
      poiId, klass: i < 2 ? 0 : 2, selected: i < 2, identityOffsetY: 0, size: { w: 82, h: 28 },
      obj: { matrixWorld: new THREE.Matrix4().makeTranslation(Number(x), 667 - Number(y), -1), element: { style: {} } },
    }));
  e.updateDeclutter(0);
  expect(e.poiLabels.map((l: any) => l.decluttered)).toEqual([false, false, true]);
  const dx = parseFloat(e.poiLabels[0].obj.element.style.translate);
  expect(269.6 + dx + 41).toBeLessThanOrEqual(299);
  expect(Math.abs(dx)).toBeLessThan(20);
});

it("moves JR Central 2 below the visible levels control with the phone planner collapsed (#2548)", () => {
  const e = runtime(375, 667);
  e.camera = new THREE.OrthographicCamera(0, 375, 667, 0, 0, 10);
  e.identityRegions = [];
  e.host.parentElement = { dataset: { panel: "closed" }, querySelector: (s: string) => s === ".station-levels-entry"
    ? { getBoundingClientRect: () => ({ left: 124, right: 164, top: 100, bottom: 140, width: 40, height: 40 }) } : null };
  e.poiLabels = [{ poiId: "jr-central-gate-2", klass: 0, selected: true, identityOffsetY: 0, size: { w: 108, h: 28 },
    obj: { matrixWorld: new THREE.Matrix4().makeTranslation(138, 667 - 130, -1), element: { style: {} } } }];
  e.updateDeclutter(0);
  expect(e.poiLabels[0].decluttered).toBe(false);
  expect(130 + parseFloat(e.poiLabels[0].obj.element.style.translate.split(" ")[1]) - 14).toBeGreaterThanOrEqual(140);
});

it("keeps an endpoint beside Levels tappable when the phone planner is reopened (#2548)", () => {
  const e = runtime(375, 667);
  const box = (left: number, top: number, right: number, bottom: number) => ({
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }),
  });
  // The planner has 16 px side gutters; the 40 px Levels button hangs 8 px under it, 12 px from the right.
  const planner = box(16, 58, 359, 256), levels = box(323, 264, 363, 304);
  e.camera = new THREE.OrthographicCamera(0, 375, 667, 0, 0, 10);
  e.identityRegions = [];
  e.panelEl = planner;
  e.host.parentElement = { dataset: { panel: "open" }, querySelector: (s: string) => s === ".station-levels-entry" ? levels : null };
  e.poiLabels = [{ poiId: "endpoint", klass: 0, selected: true, identityOffsetY: 0, size: { w: 82, h: 28 },
    obj: { matrixWorld: new THREE.Matrix4().makeTranslation(321, 667 - 272, -1), element: { style: {} } } }];
  e.updateDeclutter(0);
  expect(e.poiLabels[0].decluttered).toBe(false);
  const [dx, dy] = e.poiLabels[0].obj.element.style.translate.split(" ").map(parseFloat);
  const x = 321 + dx, y = 272 + dy;
  const covering = [planner, levels].filter(c => {
    const r = c.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  });
  expect(covering, `chip centre (${x}, ${y})`).toEqual([]);
  expect(x - 41).toBeGreaterThanOrEqual(0);
  expect(x + 41).toBeLessThanOrEqual(375);
  expect(y - 14).toBeGreaterThanOrEqual(0);
  expect(y + 14).toBeLessThanOrEqual(667);
});

it("separates two endpoints beside Levels without moving one under the open planner (#2548)", () => {
  const e = runtime(375, 667);
  const box = (left: number, top: number, right: number, bottom: number) => ({
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }),
  });
  const planner = box(16, 58, 359, 256), levels = box(323, 264, 363, 304);
  e.camera = new THREE.OrthographicCamera(0, 375, 667, 0, 0, 10);
  e.identityRegions = [];
  e.panelEl = planner;
  e.host.parentElement = { dataset: { panel: "open" }, querySelector: (s: string) => s === ".station-levels-entry" ? levels : null };
  const anchors = [[289, 265], [250, 295]] as const;
  e.poiLabels = anchors.map(([x, y], i) => ({ poiId: `endpoint-${i}`, klass: 0, selected: true, identityOffsetY: 0, size: { w: 82, h: 28 },
    obj: { matrixWorld: new THREE.Matrix4().makeTranslation(x, 667 - y, -1), element: { style: {} } } }));
  e.updateDeclutter(0);
  expect(e.poiLabels.map((l: any) => l.decluttered)).toEqual([false, false]);
  const centres = anchors.map(([x, y], i) => {
    const [dx, dy] = e.poiLabels[i].obj.element.style.translate.split(" ").map(parseFloat);
    return { x: x + dx, y: y + dy };
  });
  for (const { x, y } of centres) {
    const covering = [planner, levels].filter(c => {
      const r = c.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    expect(covering.length, `chip centres ${JSON.stringify(centres)}`).toBe(0);
    expect(x - 41).toBeGreaterThanOrEqual(0);
    expect(x + 41).toBeLessThanOrEqual(375);
    expect(y - 14).toBeGreaterThanOrEqual(0);
    expect(y + 14).toBeLessThanOrEqual(667);
  }
  const [a, b] = centres as [{ x: number; y: number }, { x: number; y: number }];
  expect(Math.abs(a.x - b.x) >= 82 || Math.abs(a.y - b.y) >= 28).toBe(true);
});

it.each([[375, 667], [390, 844]])("keeps 20a clear when Search reopens before a pan at %i×%i (#2583)", (w, h) => {
  const e = runtime(w, h);
  e.camera = new THREE.OrthographicCamera(0, w, h, 0, 0, 10);
  e.identityRegions = [];
  e.framed = new THREE.Box3();
  const panel = { left: 16, top: 58, right: w - 16, bottom: 256, width: w - 32, height: 198 };
  e.panelEl = { getClientRects: () => [{}], getBoundingClientRect: () => panel };
  e.host.parentElement = { dataset: { panel: "folded" }, querySelector: () => null };
  const chip = (poiId: string, x: number, y: number) => ({
    poiId, klass: 0, selected: true, identityOffsetY: 0, size: { w: 82, h: 28 },
    obj: { matrixWorld: new THREE.Matrix4().makeTranslation(x, h - y, -1), element: { style: { translate: "" } } },
  });
  const exit = chip("exit-20a", 218, 182);
  e.poiLabels = [chip("jr-central-gate-2", 110, 430), exit];
  const centre = () => {
    e.updateDeclutter(0);
    const [dx, dy] = exit.obj.element.style.translate.split(" ").map(parseFloat);
    return [218 + dx!, 182 + dy!];
  };
  expect(centre()).toEqual([218, 182]);
  e.host.parentElement.dataset.panel = "open";
  const [x, y] = centre();
  expect(y! - 14).toBeGreaterThanOrEqual(panel.bottom);
  expect(x! - 41).toBeGreaterThanOrEqual(0);
  expect(x! + 41).toBeLessThanOrEqual(w);
  expect(e.poiLabels.every((l: { decluttered: boolean }) => !l.decluttered)).toBe(true);
  e.host.parentElement.dataset.panel = "folded";
  expect(centre()).toEqual([218, 182]);
  e.framed = null; // The user panned the map. Keep the chip anchored under the panel.
  e.host.parentElement.dataset.panel = "open";
  expect(centre()).toEqual([218, 182]);
});
