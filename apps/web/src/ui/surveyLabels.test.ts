// @vitest-environment jsdom
// 2026-12-17 JST — real camera matrices, then the actual preview shell with the public Ikebukuro bundle.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { parseStationFiles } from "@gteki/schema";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import { mountSurveyLabels } from "./surveyLabels.ts";
import { App } from "./app.ts";
import { mountSurveySection } from "./surveySection.ts";

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

function topDown() {
  const host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  const canvas = document.createElement("canvas");
  host.append(canvas);
  const camera = new THREE.OrthographicCamera(-400, 400, 300, -300, 0.1, 500);
  camera.position.set(0, 100, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const draw = (scene: THREE.Scene) => {
    camera.updateMatrixWorld(true);
    Reflect.apply(scene.onAfterRender, scene, [null, scene, camera]);
    return [...host.querySelectorAll<HTMLElement>(".survey-tag")].filter(el => !el.hidden);
  };
  return { host, canvas, camera, draw };
}

describe("survey labels", () => {
  it("removes the viewport layer when the first cut throws before ownership transfers", () => {
    const { host, canvas } = topDown();
    const panel = document.createElement("aside");
    const parsed = parseStationFiles(manifest, graph, pois);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const model = { root: new THREE.Group(), bounds: new THREE.Box3(new THREE.Vector3(0, 20, 0), new THREE.Vector3(3, 34, 3)),
      bandBounds: () => null, slice() { throw new Error("initial cut"); }, dispose: vi.fn() };
    const viewer = { renderer: { domElement: canvas }, setSurveyScene: vi.fn(), surveyCity: async () => null };
    const add = vi.spyOn(canvas, "addEventListener");
    expect(() => mountSurveySection(panel, viewer as never, model, "ikebukuro", "ja", vi.fn(), parsed.bundle)).toThrow("initial cut");
    expect(host.querySelector(".survey-labels")).toBeNull();
    expect(panel.querySelector(".survey-tools")).toBeNull();
    expect(add).not.toHaveBeenCalled();
    expect(model.dispose).not.toHaveBeenCalled();
  });

  it("projects east right and north up, prioritizes a gate over a nearby exit, and rechecks the band and camera", () => {
    const t = topDown(), tools = document.createElement("div"), scene = new THREE.Scene();
    const previous = vi.fn();
    scene.onAfterRender = previous;
    const gate = { ja: "北", en: "North" }, exit = { ja: "25", en: "25" };
    const labels = mountSurveyLabels(tools, t.host, scene, [
      { id: "exit", kind: "exit", east: 41, north: 80, tp: 32, short: exit, label: exit },
      { id: "gate", kind: "gate", east: 40, north: 80, tp: 28, short: gate, label: gate },
    ], "ja", vi.fn());
    const tags = t.draw(scene);
    expect(previous).toHaveBeenCalledOnce();
    expect(tags.map(el => el.textContent)).toEqual(["北"]);
    expect(tags[0]!.style.transform).toMatch(/440px,\s*220px/);
    labels.sync(31, 33, false);
    expect(t.draw(scene).map(el => el.textContent)).toEqual(["25"]);
    t.camera.position.x = 50;
    expect(t.draw(scene)[0]!.style.transform).toMatch(/391px,\s*220px/);
    labels.dispose();
    expect(scene.onAfterRender).toBe(previous);
    expect(t.host.querySelector(".survey-labels")).toBeNull();
    expect(tools.querySelector("select")).toBeNull();
  });

  it("uses base connectors in the preview, focuses across cuts, relabels in place and hides labels while measuring", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    const parsed = parseStationFiles(manifest, graph, pois);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const baseBundle = parsed.bundle;
    // A different id in the active preview makes passing the wrong bundle observable.
    const bundle = { ...baseBundle, pois: baseBundle.pois.map(p => p.id === "exit-25" ? { ...p, id: "preview-only" } : p) };
    const t = topDown(), root = document.createElement("div");
    document.body.append(root);
    root.append(t.host);
    const bounds = new THREE.Box3(new THREE.Vector3(-400, 20, -300), new THREE.Vector3(400, 35, 300));
    const model = { root: new THREE.Group(), bounds, bandBounds: () => bounds, slice: vi.fn(), dispose: vi.fn() };
    const viewer = { previewNext: true, renderer: { domElement: t.canvas }, camera: t.camera, frameAll: vi.fn(),
      setPanel: vi.fn(), setSurveyScene: vi.fn(), setLevelSection: vi.fn(), surveyCity: vi.fn(async () => null) };
    const app = new App(root) as unknown as {
      s: { loaded: unknown; lang: "en" | "ja" };
      toggleLevels(survey: boolean): void; relabelLevels(): void; dispose(): void;
    };
    Object.assign(app, { explorer: viewer, stationReady: true, syncPanelMascot: vi.fn() });
    app.s.lang = "ja";
    app.s.loaded = { key: "ikebukuro", baseBundle, bundle, scene: { surveySection: async () => model } };
    app.toggleLevels(true);
    await vi.waitFor(() => expect(root.querySelector(".survey-places")).not.toBeNull());
    const scene = viewer.setSurveyScene.mock.calls[0]![0] as THREE.Scene;
    const select = root.querySelector<HTMLSelectElement>(".survey-places")!;
    const choose = (id: string) => { select.value = id; select.dispatchEvent(new Event("change")); };
    const shown = () => t.draw(scene).map(el => el.textContent);
    expect(select.querySelector('[value="preview-only"]')).toBeNull();
    expect(select.querySelector('[value="exit-25"]')?.textContent).toContain("最上段");
    expect(viewer.surveyCity).not.toHaveBeenCalled();
    choose("jr-central-gate-1");
    expect(shown()).toEqual(["JR 中央1"]);
    app.s.lang = "en";
    app.relabelLevels();
    expect(select.value).toBe("jr-central-gate-1");
    expect(shown()).toEqual(["JR Central 1"]);
    const band = [...root.querySelectorAll(".survey-tools button")].find(b => b.textContent === "28") as HTMLButtonElement;
    band.click();
    expect(select.value).toBe("");
    expect(shown()).not.toContain("25");
    choose("exit-25");
    expect(select.value).toBe("exit-25");
    expect(model.slice).toHaveBeenLastCalledWith(20, 35);
    expect(shown()).toEqual(["25"]);
    const box = viewer.frameAll.mock.lastCall![0] as THREE.Box3;
    expect(box.getCenter(new THREE.Vector3()).toArray()).toEqual([113.5, 32.323, -122.5]);
    const layer = t.host.querySelector<HTMLElement>(".survey-labels")!;
    const ruler = root.querySelector<HTMLButtonElement>(".survey-measure")!;
    ruler.click();
    expect(layer.hidden && select.disabled).toBe(true);
    ruler.click();
    expect(layer.hidden || select.disabled).toBe(false);
    expect(shown()).toEqual(["25"]);
    app.dispose();
    expect(t.host.querySelector(".survey-labels")).toBeNull();
    expect(root.querySelector(".survey-places")).toBeNull();
    expect(model.dispose).toHaveBeenCalledOnce();
    expect(viewer.setSurveyScene).toHaveBeenLastCalledWith(null);
  });
});
