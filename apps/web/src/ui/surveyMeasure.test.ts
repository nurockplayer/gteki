// @vitest-environment jsdom
// Survey ruler (2026-12-17 JST): plan/rise math, JGD2011 projection from the model's own origin, the A → B → clear
// selection and its cancellation, on real raycasts against real triangles in the mounted survey view.
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { StationFrame } from "@gteki/geo";
import { createMarker, frameOf, latLon, measure, pick, ruler, stale, where } from "./surveyMeasure.ts";
import { mountSurveySection } from "./surveySection.ts";

const SHINJUKU = [35.687, 139.6994, 0] as const; // the section's geometry origin (stations/shared/undergroundSection.ts)
const v = (e: number, tp: number, n: number) => new THREE.Vector3(e, tp, -n);

describe("ruler math", () => {
  it("plan is horizontal only and rise is signed B − A in TP", () => {
    expect(measure(v(0, 20, 0), v(3, 27.5, 4))).toEqual({ plan: 5, rise: 7.5 });
    expect(measure(v(3, 27.5, 4), v(0, 20, 0))).toEqual({ plan: 5, rise: -7.5 });
    expect(measure(v(1, 22, 1), v(1, 25, 1))).toEqual({ plan: 0, rise: 3 });
  });

  it("JGD2011 lat/lon comes from the origin with the renderer's -z as north", () => {
    const f = frameOf(SHINJUKU)!;
    const [lat0, lon0] = latLon(f, v(0, 31.2, 0));
    expect(lat0).toBeCloseTo(35.687, 10);
    expect(lon0).toBeCloseTo(139.6994, 10);
    const [lat, lon] = latLon(f, v(0, 20, 100));
    expect(Math.abs(lat - 35.687 - 0.0009013)).toBeLessThan(2e-7); // 100 m north
    expect(Math.abs(lon - 139.6994)).toBeLessThan(1e-9);
    const [lat2, lon2] = latLon(f, v(100, 20, 0));
    expect(Math.abs(lon2 - 139.6994 - 0.0011047)).toBeLessThan(2e-7); // 100 m east
    expect(Math.abs(lat2 - 35.687)).toBeLessThan(1e-6);
    // Round trip through the shared frame.
    const g = { lat: 35.68812, lon: 139.70031, h: 0 }, l = new StationFrame({ lat: 35.687, lon: 139.6994, h: 0 }).toLocal(g);
    const [la, lo] = latLon(f, v(l.x, 18, l.y));
    expect(la).toBeCloseTo(g.lat, 9);
    expect(lo).toBeCloseTo(g.lon, 9);
  });

  it("no origin, or a broken one, projects nothing", () => {
    expect(frameOf(undefined)).toBeNull();
    expect(frameOf([Number.NaN, 139.7, 0])).toBeNull();
    expect(where(v(-3.04, 25.06, 12.34), null)).toBe("E -3.0  N 12.3  TP 25.1 m");
    expect(where(v(0, 25, 0), frameOf(SHINJUKU))).toBe("E 0.0  N 0.0  TP 25.0 m\nJGD2011 35.687000, 139.699400");
  });

  it("readout: prompts, then A, then plan and signed rise with a clear hint; never a walking distance", () => {
    expect(ruler([], "ja")).toBe("2点をタップ: A → B");
    expect(ruler([v(1, 20, 2)], "en")).toBe("A  E 1.0  N 2.0  TP 20.0 m\nTap B");
    expect(ruler([v(0, 20, 0), v(3, 18.75, 4)], "ja")).toBe("水平 5.00 m · 高低差 −1.25 m\nA TP 20.00 → B TP 18.75 m · タップで解除");
    expect(ruler([v(0, 20, 0), v(0, 22, 0.004)], "en")).toBe("Plan 0.00 m · Rise +2.00 m\nA TP 20.00 → B TP 22.00 m · tap to clear");
    expect(ruler([v(0, 20, 0), v(6, 20.004, 8)], "en")).toMatch(/^Plan 10\.00 m · Rise ±0\.00 m/);
    expect(ruler([v(0, 20, 0), v(6, 20, 8)], "en")).not.toMatch(/walk|route|経路|徒歩/i);
  });

  it("selection: A, then B, then the third tap clears; a pin outside the band is stale", () => {
    const a = v(0, 20, 0), b = v(5, 23.5, 0), c = v(9, 21, 0);
    expect(pick([], a)).toEqual([a]);
    expect(pick([a], b)).toEqual([a, b]);
    expect(pick([a, b], c)).toEqual([]);
    expect(stale([a, b], 19.2, 23.5)).toBe(false);
    expect(stale([a, b], 19.2, 21.6)).toBe(true);
    expect(stale([], 0, 0)).toBe(false);
  });
});

describe("marker", () => {
  it("one pin by default; A/B with leaders and the A–B line when measuring; disposes everything", () => {
    const m = createMarker(), [line, leaders, dots] = m.parts as [THREE.LineSegments, THREE.LineSegments, THREE.Points];
    const vis = () => m.parts.map((o) => o.visible);
    expect(vis()).toEqual([false, false, false]);
    m.show([v(1, 2, 3)], false);
    expect(vis()).toEqual([false, false, true]);
    expect(dots.geometry.drawRange.count).toBe(1);
    expect(dots.geometry.getAttribute("position").array.slice(0, 3)).toEqual(new Float32Array([1, 2, -3]));
    m.show([v(1, 2, 3)], true);
    expect(vis()).toEqual([false, true, true]);
    expect([dots.geometry.drawRange.count, leaders.geometry.drawRange.count]).toEqual([2, 2]);
    m.show([v(1, 2, 3), v(4, 5, 6)], true);
    expect(vis()).toEqual([true, true, true]);
    expect([dots.geometry.drawRange.count, leaders.geometry.drawRange.count]).toEqual([4, 4]);
    expect([...line.geometry.index!.array]).toEqual([0, 2]);
    expect(dots.geometry.getAttribute("position").array.slice(6, 9)).toEqual(new Float32Array([4, 5, -6]));
    m.show([], true);
    expect(vis()).toEqual([false, false, false]);
    const g = new THREE.Group();
    g.add(...m.parts);
    const spies = [...m.parts.map((o) => vi.spyOn((o as THREE.Points).geometry, "dispose")), vi.spyOn(dots.material as THREE.Material, "dispose"), vi.spyOn(line.material as THREE.Material, "dispose")];
    m.dispose();
    expect(g.children).toEqual([]);
    for (const s of spies) expect(s).toHaveBeenCalled();
  });
});

// A 100 m × 100 m top-down view: west half a floor at TP 20, east half a floor at TP 23.5; 1 px = 1 m.
function mounted(origin?: readonly [number, number, number], loadEnvelope?: () => Promise<THREE.BufferGeometry>) {
  const root = new THREE.Group();
  for (const [x, y] of [[-25, 20], [25, 23.5]] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(50, 100).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
    m.position.set(x, y, 0);
    root.add(m);
  }
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3(new THREE.Vector3(-50, 10, -50), new THREE.Vector3(50, 35, 50));
  const model = { root, bounds, loadEnvelope, bandBounds: vi.fn(() => bounds), slice: vi.fn(), dispose: vi.fn(), ...(origin ? { origin } : {}) };
  const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 0.1, 500);
  camera.position.set(0, 100, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
  if (loadEnvelope) document.createElement("div").append(canvas);
  const viewer = { renderer: { domElement: canvas }, camera, frameAll: vi.fn(), setSurveyScene: vi.fn() };
  const panel = document.createElement("div");
  const view = mountSurveySection(panel, viewer as never, model as never, "shinjuku", "ja", vi.fn());
  const scene = viewer.setSurveyScene.mock.calls[0]![0] as THREE.Scene;
  const q = (s: string) => panel.querySelector<HTMLElement>(s)!;
  const buttons = () => [...panel.querySelectorAll<HTMLButtonElement>(".survey-tools button")];
  const readout = () => panel.querySelectorAll("output")[1]!.value;
  const shown = () => ["line", "leaders", "pins"].map((n) => scene.getObjectByName(`survey-ruler-${n}`)?.visible);
  const tap = (e: number, n: number) => { // screen x = 50 + E, y = 50 - N
    const down = new MouseEvent("pointerdown", { clientX: 50 + e, clientY: 50 - n });
    Object.defineProperty(down, "isPrimary", { value: true });
    canvas.dispatchEvent(down);
    canvas.dispatchEvent(new MouseEvent("click", { clientX: 50 + e, clientY: 50 - n }));
  };
  return { view, viewer, model, scene, q, buttons, readout, shown, tap, panel };
}

describe("mounted survey ruler", () => {
  it("loads ceilings only on inspection and discards a late response after returning to the station", async () => {
    let resolve!: (g: THREE.BufferGeometry) => void;
    const load = vi.fn(() => new Promise<THREE.BufferGeometry>(r => { resolve = r; }));
    const { view, viewer, q, buttons } = mounted(SHINJUKU, load);
    expect(load).not.toHaveBeenCalled();
    expect(buttons().at(-1)?.textContent).toBe("構内図に戻る");
    q(".survey-inspect").click();
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    const g = new THREE.BufferGeometry(), release = vi.spyOn(g, "dispose");
    view.dispose();
    resolve(g);
    await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());
    expect(viewer.setSurveyScene).toHaveBeenLastCalledWith(null);
  });
  it("fits a measured slice on its own outline, keeps the metre grid behind it and releases the grid", () => {
    const t = mounted();
    const grid = t.scene.getObjectByName("survey-grid") as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    const dropGeo = vi.spyOn(grid.geometry, "dispose"), dropMat = vi.spyOn(grid.material, "dispose");
    expect(grid.material.depthWrite).toBe(false);
    expect(t.model.root.getObjectByName(grid.name)).toBeUndefined();
    const outline = [new THREE.Vector3(-12, 29.25, 10), new THREE.Vector3(5, 31, 0)];
    const bandOutline = vi.fn(() => outline);
    Object.assign(t.model, { bandOutline });
    t.buttons()[3]!.click();
    expect(bandOutline).toHaveBeenCalledWith(29.2, 31.6);
    expect(t.viewer.frameAll.mock.lastCall![1]).toEqual({ levelPoints: outline });
    expect(grid.position.y).toBeLessThan(29.2);
    t.view.dispose();
    expect(dropGeo).toHaveBeenCalledOnce();
    expect(dropMat).toHaveBeenCalledOnce();
  });
  it("distinguishes measured door and window panels without suggesting that they lead anywhere", () => {
    const t = mounted(SHINJUKU);
    for (const [idx, child] of t.model.root.children.entries()) {
      const mesh = child as THREE.Mesh;
      mesh.geometry.clearGroups();
      mesh.geometry.addGroup(0, 6, 3 + idx);
      mesh.material = Array(5).fill(mesh.material);
    }
    const notice = () => t.q(".survey-tools small").textContent;
    t.tap(-20, 0);
    expect(notice()).toContain("扉面");
    t.view.relabel("en");
    expect(notice()).toContain("Door panel");
    expect(notice()).toContain("No routing");
    t.tap(20, 0);
    expect(notice()).toContain("Window");
    t.buttons()[6]!.click();
    expect(notice()).toBe("2023 survey · No routing");
    t.view.dispose();
  });

  it("keeps the five tabs first and the way back last; the ruler sits in the row before fit", () => {
    const t = mounted();
    const b = t.buttons();
    expect(b.slice(0, 5).map((x) => x.textContent)).toEqual(["全体", "16", "25", "30", "33"]);
    expect(b.slice(5).map((x) => x.textContent)).toEqual(["計測", "全域を表示", "構内図に戻る"]);
    expect(b[5]!.getAttribute("aria-pressed")).toBe("false");
    expect(b[5]!.title).toBe("2点間の水平距離と高低差を計測");
    expect(b[5]!.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    t.view.relabel("en");
    expect(b[5]!.textContent).toBe("Measure");
    t.view.dispose();
  });

  it("default tap still zooms and reads local E/N/TP plus JGD2011 from model.origin", () => {
    const t = mounted(SHINJUKU);
    t.viewer.frameAll.mockClear();
    t.tap(-20, 10);
    const [lat, lon] = latLon(frameOf(SHINJUKU)!, v(-20, 20, 10));
    expect(t.readout()).toBe(`E -20.0  N 10.0  TP 20.0 m\nJGD2011 ${lat.toFixed(6)}, ${lon.toFixed(6)}`);
    expect(t.shown()).toEqual([false, false, true]);
    const box = t.viewer.frameAll.mock.lastCall![0] as THREE.Box3;
    expect(box.getCenter(new THREE.Vector3()).toArray().map((x) => +x.toFixed(6))).toEqual([-20, 20, -10]);
    // Fit drops the pin and returns to the guide.
    t.buttons()[6]!.click();
    expect(t.readout()).toBe("図をタップして拡大・計測");
    expect(t.shown()).toEqual([false, false, false]);
    t.view.dispose();
  });

  it("without model.origin the tap reads local coordinates only", () => {
    const t = mounted();
    t.tap(30, -5);
    expect(t.readout()).toBe("E 30.0  N -5.0  TP 23.5 m");
    t.view.dispose();
  });

  it("measuring mode: A then B on the actual triangles, no zoom, third tap clears; closing the mode cancels", () => {
    const t = mounted(SHINJUKU);
    const rule = t.buttons()[5]!;
    t.tap(-20, 10); // a default pin before the mode is dropped by it
    rule.click();
    expect(rule.getAttribute("aria-pressed")).toBe("true");
    expect(t.readout()).toBe("2点をタップ: A → B");
    expect(t.shown()).toEqual([false, false, false]);
    t.viewer.frameAll.mockClear();
    t.tap(-30, 10);
    expect(t.readout()).toBe("A  E -30.0  N 10.0  TP 20.0 m\nBをタップ");
    expect(t.shown()).toEqual([false, true, true]);
    t.tap(10, 40);
    expect(t.readout()).toBe("水平 50.00 m · 高低差 +3.50 m\nA TP 20.00 → B TP 23.50 m · タップで解除");
    expect(t.shown()).toEqual([true, true, true]);
    t.tap(-60, 0); // off the model: nothing changes
    expect(t.readout()).toMatch(/^水平 50\.00 m/);
    expect(t.viewer.frameAll).not.toHaveBeenCalled();
    t.view.relabel("en");
    expect(t.readout()).toBe("Plan 50.00 m · Rise +3.50 m\nA TP 20.00 → B TP 23.50 m · tap to clear");
    t.tap(5, 5);
    expect(t.readout()).toBe("Tap two points: A then B");
    expect(t.shown()).toEqual([false, false, false]);
    t.tap(-30, 10);
    t.tap(10, 40);
    rule.click();
    expect(rule.getAttribute("aria-pressed")).toBe("false");
    expect(t.readout()).toBe("Tap the model to zoom and measure");
    expect(t.shown()).toEqual([false, false, false]);
    // Back to default: the tap zooms again.
    t.tap(-30, 10);
    expect(t.viewer.frameAll).toHaveBeenCalledTimes(1);
    t.view.dispose();
  });

  it("a band that hides a pin cancels the pair; a band holding both keeps it", () => {
    const t = mounted();
    const [all, , b25] = t.buttons();
    t.buttons()[5]!.click();
    t.tap(-30, 0);
    t.tap(10, 0);
    all!.click();
    expect(t.readout()).toMatch(/^水平 40\.00 m · 高低差 \+3\.50 m/);
    b25!.click(); // TP 24.2–26.6: both pins hidden
    expect(t.readout()).toBe("2点をタップ: A → B");
    expect(t.shown()).toEqual([false, false, false]);
    all!.click();
    t.tap(-30, 0);
    t.tap(10, 0);
    const slider = t.q("input[type=range]") as HTMLInputElement;
    slider.value = "20"; // TP 19.2–21.6 keeps A, hides B
    slider.dispatchEvent(new Event("input"));
    expect(t.readout()).toBe("2点をタップ: A → B");
    t.tap(10, 0); // the east floor is out of the band: no pick
    expect(t.readout()).toBe("2点をタップ: A → B");
    t.view.dispose();
  });

  it("exit removes and disposes the marker with the model", () => {
    const t = mounted();
    t.buttons()[5]!.click();
    t.tap(-30, 0);
    const pins = t.scene.getObjectByName("survey-ruler-pins") as THREE.Points;
    const spy = vi.spyOn(pins.geometry, "dispose");
    t.view.dispose();
    expect(spy).toHaveBeenCalled();
    expect(t.scene.children).toEqual([]);
    expect(t.model.dispose).toHaveBeenCalledTimes(1);
    expect(t.panel.querySelector(".survey-tools")).toBeNull();
  });
});
