// @vitest-environment jsdom
// 2026-12-17 JST — exercise the detached survey view, including real raycasts through a nearer roof.
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { mountSurveySection } from "./surveySection.ts";

type Load = () => Promise<THREE.BufferGeometry | null>;
function roof() {
  return new THREE.PlaneGeometry(90, 90).rotateX(-Math.PI / 2).translate(0, 31, 0);
}

function mounted(surveyCity?: Load, host?: HTMLElement, station = "shinjuku") {
  // TP 30 and 31 both lie inside the 30 m slice. Only the roof covers E 35.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2).translate(0, 30, 0), new THREE.MeshBasicMaterial());
  const root = new THREE.Group().add(floor);
  const bounds = new THREE.Box3(new THREE.Vector3(-20, 20, -20), new THREE.Vector3(20, 35, 20));
  const cut = new THREE.Box3().setFromObject(root);
  const model = { root, bounds, slice: vi.fn(), bandBounds: () => cut, dispose() { floor.geometry.dispose(); floor.material.dispose(); } };
  const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 0.1, 500);
  camera.position.set(0, 100, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
  host?.append(canvas);
  const panel = document.createElement("div");
  const viewer = { renderer: { domElement: canvas }, camera, surveyCity, frameAll: vi.fn(), setSurveyScene: vi.fn() };
  const view = mountSurveySection(panel, viewer as never, model, station, "ja", vi.fn());
  const scene = viewer.setSurveyScene.mock.calls[0]![0] as THREE.Scene;
  const city = () => panel.querySelector<HTMLButtonElement>(".survey-buildings");
  const note = () => panel.querySelector<HTMLElement>(".survey-city-note")!;
  const point = () => panel.querySelectorAll("output")[1]!.value;
  const tap = (east: number) => {
    const coords = { clientX: 50 + east, clientY: 50 };
    const down = new MouseEvent("pointerdown", coords);
    Object.defineProperty(down, "isPrimary", { value: true });
    canvas.dispatchEvent(down);
    canvas.dispatchEvent(new MouseEvent("click", coords));
  };
  return { city, note, point, tap, panel, view, scene, viewer, cut };
}

function surfaces(scene: THREE.Scene, geometry: THREE.BufferGeometry, visibleOnly = false) {
  const found: THREE.Mesh[] = [];
  function collect(o: THREE.Object3D) {
    if (o instanceof THREE.Mesh && o.geometry === geometry) found.push(o);
  }
  if (visibleOnly) scene.traverseVisible(collect);
  else scene.traverse(collect);
  return found;
}

describe("optional buildings in the survey view", () => {
  it("offers no buildings control without a station provider", () => {
    const t = mounted();
    expect(t.city()).toBeNull();
    t.view.relabel("en");
    expect(t.city()).toBeNull();
    t.view.dispose();
  });

  it("loads on demand once, relabels pending and visible states, and reuses the same surfaces", async () => {
    const geo = roof(), release = vi.spyOn(geo, "dispose");
    const ready = Promise.resolve(geo), load = vi.fn(() => ready);
    const t = mounted(load), button = t.city()!;
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(t.note().hidden).toBe(true);
    expect(load).not.toHaveBeenCalled();
    button.click();
    expect(button.getAttribute("aria-busy")).toBe("true");
    t.view.relabel("en");
    expect(button.textContent).toMatch(/Loading/i);
    button.dispatchEvent(new MouseEvent("click"));
    await ready;
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(t.note().hidden).toBe(false);
    expect(t.note().textContent).toMatch(/Partial.*excluded from measurements/i);
    const meshes = surfaces(t.scene, geo, true);
    expect(meshes.length).toBeGreaterThan(0);
    const materials = new Set(meshes.flatMap(m => m.material));
    const releases = [...materials].map(m => vi.spyOn(m, "dispose"));
    button.click();
    expect(surfaces(t.scene, geo, true)).toHaveLength(0);
    expect(t.note().hidden).toBe(true);
    expect(release).not.toHaveBeenCalled();
    button.click();
    t.view.relabel("ja");
    expect(t.note().textContent).toMatch(/一部.*計測対象外/);
    expect(surfaces(t.scene, geo).map(m => m.uuid)).toEqual(meshes.map(m => m.uuid));
    expect(load).toHaveBeenCalledOnce();
    t.view.dispose();
    expect(surfaces(t.scene, geo)).toHaveLength(0);
    expect(release).toHaveBeenCalledOnce();
    for (const dispose of releases) expect(dispose).toHaveBeenCalledOnce();
  });

  it("allows retry after a failed import or unavailable geometry, in the current language", async () => {
    const geo = roof();
    const load = vi.fn<Load>().mockRejectedValueOnce(new Error("chunk unavailable")).mockResolvedValueOnce(null).mockResolvedValueOnce(geo);
    const t = mounted(load), button = t.city()!;
    for (const lang of ["ja", "en"] as const) {
      t.view.relabel(lang);
      button.click();
      await vi.waitFor(() => expect(button.disabled).toBe(false));
      expect(button.getAttribute("aria-pressed")).toBe("false");
      expect(button.textContent).toMatch(lang === "ja" ? /再読込/ : /retry/i);
      expect(t.note().hidden).toBe(true);
    }
    button.click();
    await vi.waitFor(() => expect(button.getAttribute("aria-pressed")).toBe("true"));
    expect(surfaces(t.scene, geo, true).length).toBeGreaterThan(0);
    expect(load).toHaveBeenCalledTimes(3);
    t.view.dispose();
  });

  it("releases a late result exactly once without attaching it to the closed scene", async () => {
    const geo = roof(), release = vi.spyOn(geo, "dispose");
    let resolve!: (value: THREE.BufferGeometry) => void;
    const late = new Promise<THREE.BufferGeometry>(done => { resolve = done; });
    const t = mounted(() => late);
    t.city()!.click();
    t.view.dispose();
    const add = vi.spyOn(t.scene, "add");
    resolve(geo);
    await late;
    expect(add).not.toHaveBeenCalled();
    expect(t.city()).toBeNull();
    expect(release).toHaveBeenCalledOnce();
  });

  it("fits the underground slice and picks only its triangles under a visible roof", async () => {
    const geo = roof(), ready = Promise.resolve(geo);
    const t = mounted(() => ready);
    t.city()!.click();
    await ready;
    t.view.relabel("en");
    t.tap(10);
    expect(t.point()).toContain("TP 30.0 m");
    const band = [...t.panel.querySelectorAll("button")].find(b => b.textContent === "30")!;
    band.click();
    expect(t.viewer.frameAll.mock.lastCall![0]).toEqual(t.cut);
    expect(surfaces(t.scene, geo, true).length).toBeGreaterThan(0);
    t.panel.querySelector<HTMLButtonElement>(".survey-measure")!.click();
    const start = t.point();
    t.tap(35);
    expect(t.point()).toBe(start);
    t.tap(-10);
    t.tap(10);
    expect(t.point()).toContain("Plan 20.00 m");
    expect(t.point()).toContain("A TP 30.00 → B TP 30.00 m");
    t.view.dispose();
  });
});

describe("roof reference labels", () => {
  const good = { id: "a", e: 10, n: -5, tp: 31, ja: "ビルA", en: "Tower A" };
  const withMarks = (marks: unknown) => { const g = roof(); g.userData.surveyLandmarks = marks; return g; };
  async function open(marks: unknown, station = "shinjuku") {
    const host = document.createElement("div"), geo = withMarks(marks), ready = Promise.resolve(geo);
    const t = mounted(() => ready, host, station);
    t.city()!.click();
    await ready; await Promise.resolve();
    return { ...t, host, geo };
  }
  const draw = (t: { scene: THREE.Scene; viewer: { camera: THREE.Camera } }) => t.scene.onAfterRender(null as never, t.scene, t.viewer.camera, null as never, null as never, null as never);

  it("shows only valid named roofs, capped at five, with the entrance caveat", async () => {
    const bad = [null, 3, { ...good, id: "" }, { ...good, id: "b", e: NaN }, { ...good, id: "c", ja: " " }, good, { ...good }];
    const many = Array.from({ length: 8 }, (_, i) => ({ ...good, id: "m" + i }));
    const t = await open([...bad, ...many]);
    expect(t.host.querySelectorAll(".survey-roof")).toHaveLength(5);
    expect(t.host.querySelector(".survey-roofs")!.getAttribute("aria-hidden")).toBe("true");
    expect(t.note().textContent).toContain("建物名は出入口ではありません");
    t.view.relabel("en");
    expect(t.note().textContent).toContain("Building names are not entrances");
    expect(t.host.querySelector(".survey-roof")!.textContent).toBe("Tower A");
    t.view.dispose();
  });

  it("draws only visible, on-screen, non-overlapping labels and follows the layer toggle", async () => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 100 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 100 });
    const t = await open([{ ...good, e: 0, n: 0 }, { ...good, id: "dup", e: 0, n: 0 }, { ...good, id: "far", e: 900 }]);
    const tags = [...t.host.querySelectorAll<HTMLElement>(".survey-roof")], layer = t.host.querySelector<HTMLElement>(".survey-roofs")!;
    draw(t);
    expect(tags.map(x => x.hidden)).toEqual([false, true, true]);
    t.city()!.click();
    expect(layer.hidden).toBe(true);
    t.view.dispose();
    expect(t.host.querySelector(".survey-roofs")).toBeNull();
  });

  it("adds nothing without landmarks, for Ikebukuro, or after a late dispose", async () => {
    for (const [marks, st] of [[undefined, "shinjuku"], [[], "shinjuku"], [[good], "ikebukuro"]] as const) {
      const t = await open(marks, st);
      expect(t.host.querySelector(".survey-roofs")).toBeNull();
      expect(t.note().textContent).not.toContain("出入口");
      t.view.dispose();
    }
  });

  it("restores the previous render hook on dispose", async () => {
    const t = await open([good]);
    const during = t.scene.onAfterRender;
    t.view.dispose();
    expect(t.scene.onAfterRender).not.toBe(during);
  });
});
