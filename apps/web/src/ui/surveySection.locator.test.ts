// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { Box3, Group, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Vector3 } from "three";
import { parseStationFiles } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import { mountSurveySection } from "./surveySection.ts";

const parsed = parseStationFiles(manifest, graph, pois);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const base = parsed.bundle;
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

function open(valid = true) {
  const owner = document.createElement("main"), panel = document.createElement("aside"), canvas = document.createElement("canvas");
  owner.className = "app";
  document.body.append(owner);
  owner.append(panel, canvas);
  const root = new Group(), plane = new PlaneGeometry(30, 30).rotateX(-Math.PI / 2);
  plane.addGroup(0, 6, 0);
  const mesh = new Mesh(plane, new MeshBasicMaterial());
  mesh.position.y = 27.91;
  root.name = "ikebukuro-underground-section";
  mesh.name = "ikebukuro-section-surfaces";
  root.userData.preview = "section";
  root.userData.sourceSha256 = valid ? Object.values(base.sources.find(s => s.id === "plateau-ubld-13116")!.sha256!)[0] : "wrong";
  root.add(mesh);
  root.updateMatrixWorld();
  const bounds = new Box3(new Vector3(-15, 25, -15), new Vector3(15, 34, 15));
  const model = { root, origin: [35.7297, 139.7114, 0] as const, bounds, bandBounds: () => bounds,
    dispose: vi.fn(), slice: vi.fn(), loadEnvelope: vi.fn() };
  const camera = new OrthographicCamera(-15, 15, 15, -15, 0.1, 100);
  camera.position.y = 50;
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 30, 30);
  const viewer = { renderer: { domElement: canvas }, previewNext: true, camera, setSurveyScene: vi.fn(), frameAll: vi.fn() };
  const view = mountSurveySection(panel, viewer as never, model, "ikebukuro", "ja", vi.fn(), base);
  const locate = panel.querySelector<HTMLButtonElement>(".survey-locate");
  const inspect = panel.querySelector<HTMLButtonElement>(".survey-inspect")!;
  const dialog = () => owner.querySelector<HTMLDialogElement>(":scope > .survey-locator");
  return { panel, canvas, locate, inspect, model, view, viewer, dialog };
}

const esc = (el: Element) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

it("opens one plan over the pinned elevation, synchronizes language and returns focus without refitting", async () => {
  const { panel, canvas, locate, inspect, model, viewer, view, dialog } = open();
  const slider = panel.querySelector("input")!;
  slider.value = "28";
  slider.dispatchEvent(new Event("input"));
  const tap = { clientX: 12, clientY: 14 };
  canvas.dispatchEvent(Object.assign(new MouseEvent("pointerdown", tap), { isPrimary: true }));
  canvas.dispatchEvent(new MouseEvent("click", tap));
  const readings = () => [...panel.querySelectorAll("output")].map(o => o.value);
  const pinned = readings();
  expect(pinned[1]).toContain("TP 27.9 m");
  const frames = viewer.frameAll.mock.calls.length, cuts = model.slice.mock.calls.length;
  expect(locate!.textContent).toBe("位置関係");
  locate!.click();
  locate!.click();
  expect(locate!.getAttribute("aria-busy")).toBe("true");
  expect(inspect.disabled).toBe(true);
  inspect.click();
  view.relabel("en");
  await vi.dynamicImportSettled();
  expect(locate!.textContent).toBe("Area map");
  expect(document.querySelectorAll(".survey-locator")).toHaveLength(1);
  expect(dialog()!.lang).toBe("en");
  expect(document.activeElement).toBe(dialog()!.querySelector(".sl-close"));
  view.relabel("ja");
  expect(dialog()!.lang).toBe("ja");
  expect(esc(document.activeElement!)).toBe(false);
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(locate);
  expect(inspect.disabled).toBe(false);
  expect(readings()).toEqual(pinned);
  expect(viewer.frameAll).toHaveBeenCalledTimes(frames);
  expect(model.slice).toHaveBeenCalledTimes(cuts);
  expect(model.loadEnvelope).not.toHaveBeenCalled();
  expect(viewer.setSurveyScene).toHaveBeenCalledOnce();
  locate!.click();
  await vi.dynamicImportSettled();
  expect(dialog()).not.toBeNull();
  view.dispose();
  expect(dialog()).toBeNull();
  expect(model.dispose).toHaveBeenCalledOnce();
});

it("rejects a mismatched source and cancels a late import on Escape or a station change", async () => {
  const bad = open(false);
  expect(bad.locate).toBeNull();
  expect(bad.inspect.disabled).toBe(false);
  bad.view.dispose();
  const { locate, view, panel, dialog } = open();
  const levels = vi.fn();
  panel.addEventListener("keydown", levels);
  locate!.focus();
  locate!.click();
  expect(esc(locate!)).toBe(false);
  await vi.dynamicImportSettled();
  expect(levels).not.toHaveBeenCalled();
  expect(dialog()).toBeNull();
  expect(locate!.hasAttribute("aria-busy")).toBe(false);
  locate!.click();
  view.dispose();
  await vi.dynamicImportSettled();
  expect(dialog()).toBeNull();
  expect(panel.childElementCount).toBe(0);
});

it("focuses only a measured surface from the active plan and preserves the ruler's read-only map", async () => {
  const api = await import("./surveyLocator.ts");
  const calls = vi.spyOn(api, "openSurveyLocator");
  const { locate, panel, viewer, view, dialog, model, inspect } = open();
  const showMap = async () => {
    locate!.click();
    await vi.dynamicImportSettled();
    return calls.mock.calls.at(-1)![4]!;
  };
  const sel = await showMap();
  const frames = viewer.frameAll.mock.calls.length;
  const [tp] = sel.sectionAt!(-3, 1);
  expect(tp).toBeCloseTo(27.91, 5);
  sel.onSection!(20, 20, tp!);
  sel.onSection!(-3, 1, tp! + 1);
  expect(viewer.frameAll.mock.calls).toHaveLength(frames);
  expect(dialog()).not.toBeNull();
  sel.onSection!(-3, 1, tp!);
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(locate);
  expect(viewer.frameAll.mock.calls).toHaveLength(frames + 1);
  const box = viewer.frameAll.mock.lastCall![0] as Box3;
  expect(box.getCenter(new Vector3()).toArray()).toEqual([-3, tp, -1]);
  expect(model.slice.mock.lastCall![0]).toBeCloseTo(27.1);
  expect(model.slice.mock.lastCall![1]).toBeCloseTo(29.5);
  expect(panel.querySelectorAll("output")[1]!.value).toContain("E -3.0  N 1.0  TP 27.9 m");
  expect(inspect.textContent).toBe("選択した床から見る");
  panel.querySelector<HTMLButtonElement>(".survey-measure")!.click();
  const tape = await showMap();
  expect(tape.onSection).toBeUndefined();
  expect(tape.sectionAt).toBeUndefined();
  sel.onSection!(-1, 0, tp!);
  expect(dialog()).not.toBeNull();
  expect(viewer.frameAll.mock.calls).toHaveLength(frames + 1);
  view.dispose();
});

it("reports a failed open, keeping both tools available for retry", async () => {
  const api = await import("./surveyLocator.ts");
  vi.spyOn(api, "openSurveyLocator").mockImplementationOnce(() => { throw new Error("map unavailable"); });
  const { locate, inspect, panel, view, dialog } = open();
  locate!.click();
  await vi.dynamicImportSettled();
  expect(panel.querySelector<HTMLElement>('[role="status"]')!.hidden).toBe(false);
  expect(inspect.disabled).toBe(false);
  expect(locate!.hasAttribute("aria-busy")).toBe(false);
  locate!.click();
  await vi.dynamicImportSettled();
  expect(dialog()).not.toBeNull();
  view.dispose();
});

it("hands the plan a copy of the pin or tape A/B and leaves camera, cut, mode and readout exactly as they were", async () => {
  const { panel, canvas, locate, model, viewer, view, dialog } = open();
  const tapAt = (clientX: number, clientY: number) => {
    canvas.dispatchEvent(Object.assign(new MouseEvent("pointerdown", { clientX, clientY }), { isPrimary: true }));
    canvas.dispatchEvent(new MouseEvent("click", { clientX, clientY }));
  };
  const readings = () => [...panel.querySelectorAll("output")].map(o => o.value);
  const openMap = async () => { locate!.click(); await vi.dynamicImportSettled(); return dialog()!; };
  const camera = () => [...viewer.camera.position.toArray(), ...viewer.camera.quaternion.toArray()];
  expect((await openMap()).querySelector(".sl-pick")).toBeNull(); // nothing selected: plan unchanged
  dialog()!.querySelector<HTMLButtonElement>(".sl-close")!.click();

  tapAt(12, 14);
  const pinned = readings(), frames = viewer.frameAll.mock.calls.length, cuts = model.slice.mock.calls.length, cam = camera();
  const pinMap = await openMap();
  const sel = pinMap.querySelector(".sl-side > .sl-pick.pin")!;
  expect(sel.querySelector(".xy")!.textContent).toBe(pinned[1]!.split("\n")[0]); // same E, N, TP as the 3D readout
  expect(pinned[1]).toMatch(/^E -3\.0 {2}N 1\.0 {2}TP 27\.9 m\n/);
  sel.querySelector<HTMLButtonElement>(".sl-pick-fit")!.click();
  pinMap.querySelector<HTMLButtonElement>(".sl-close")!.click();
  expect(dialog()).toBeNull();
  expect([readings(), viewer.frameAll.mock.calls.length, model.slice.mock.calls.length, camera()]).toEqual([pinned, frames, cuts, cam]);
  expect(viewer.setSurveyScene).toHaveBeenCalledOnce();

  const tape = panel.querySelector<HTMLButtonElement>(".survey-measure")!;
  tape.click();
  tapAt(12, 14);
  tapAt(24, 2);
  const measured = readings(), frames2 = viewer.frameAll.mock.calls.length;
  expect(measured[1]).toMatch(/^水平 16\.97 m · 高低差 ±0\.00 m/);
  const tapeMap = await openMap();
  const ruler = tapeMap.querySelector(".sl-pick.tape .ruler")!.textContent!;
  expect(ruler).toBe("直線距離（平面） 16.97 m · TP 差 ±0.00 m");
  expect(tapeMap.querySelector(".sl-pick .route")!.textContent).toContain("経路ではありません");
  expect([...tapeMap.querySelectorAll(".sl-pick .xy")].map(s => s.textContent)).toEqual(["A  E -3.0  N 1.0  TP 27.9 m", "B  E 9.0  N 13.0  TP 27.9 m"]);
  tapeMap.querySelector<HTMLButtonElement>(".sl-pick-fit")!.click();
  expect(esc(tapeMap.querySelector(".sl-map")!)).toBe(false);
  expect(dialog()).toBeNull();
  expect(tape.getAttribute("aria-pressed")).toBe("true");
  expect([readings(), viewer.frameAll.mock.calls.length, model.slice.mock.calls.length, camera()]).toEqual([measured, frames2, cuts, cam]);
  expect(model.loadEnvelope).not.toHaveBeenCalled();
  view.dispose();
});
