// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { surveyEyeControls } from "./surveyEyeControls.ts";

const idle = { forward: 0, right: 0, yaw: 0, pitch: 0 };
let controls: ReturnType<typeof surveyEyeControls>;
afterEach(() => {
  controls?.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function open(lang: "en" | "ja" = "en", canvas?: HTMLCanvasElement) {
  document.body.innerHTML = '<main class="app"><div class="viewport"><canvas></canvas></div>' +
    '<div class="survey-tools"><button>View</button><a href="/source">PLATEAU</a></div></main>';
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const host = document.querySelector<HTMLElement>(".viewport")!, opener = document.querySelector("button")!;
  opener.focus();
  const leave = vi.fn();
  controls = surveyEyeControls(host, lang, leave, canvas);
  const root = host.querySelector<HTMLElement>(".survey-eye")!, pad = root.querySelector<HTMLElement>(".survey-eye-stick")!;
  const capture = new Set<number>();
  root.setPointerCapture = id => { capture.add(id); };
  root.hasPointerCapture = id => capture.has(id);
  root.releasePointerCapture = id => { capture.delete(id); };
  vi.spyOn(pad, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 100));
  return { host, opener, leave, root, pad, capture, hidden };
}
function key(code: string, type = "keydown", options?: KeyboardEventInit) {
  const event = new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true, ...options });
  document.activeElement!.dispatchEvent(event);
  return event.defaultPrevented;
}
function point(el: Element, type: string, id: number, x = 0, y = 0) {
  const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true });
  Object.defineProperty(event, "pointerId", { value: id });
  el.dispatchEvent(event);
}

it("normalizes WASD, returns frame-relative signed angles and isolates shell shortcuts only while focused", () => {
  const { root, opener } = open();
  expect(document.activeElement).toBe(root);
  const shell = vi.fn();
  window.addEventListener("keydown", shell);
  try {
    key("Slash");
    key("KeyJ");
    expect(key("KeyW")).toBe(true);
    key("KeyD"); key("ArrowRight"); key("ArrowUp");
    const a = controls.step(.1);
    expect(a.forward).toBeCloseTo(Math.SQRT1_2);
    expect(a.right).toBeCloseTo(Math.SQRT1_2);
    expect(a.yaw).toBeGreaterThan(0);
    expect(a.pitch).toBeGreaterThan(0);
    expect(controls.step(.2).yaw).toBeCloseTo(a.yaw * 2);
    for (const k of ["KeyW", "KeyD", "ArrowRight", "ArrowUp"]) key(k, "keyup");
    key("ArrowDown"); key("ArrowLeft");
    expect(controls.step(.1)).toMatchObject({ yaw: -a.yaw, pitch: -a.pitch });
    expect(shell).not.toHaveBeenCalled();
    opener.focus();
    expect(controls.step(.1)).toEqual(idle);
    expect(key("KeyW")).toBe(false);
    expect(shell).toHaveBeenCalledOnce();
    expect(controls.step(.1)).toEqual(idle);
    root.focus();
    expect(key("KeyD", "keydown", { ctrlKey: true })).toBe(false);
    key("KeyS", "keydown", { isComposing: true });
    expect(controls.step(.1)).toEqual(idle);
  } finally { window.removeEventListener("keydown", shell); }
});

it("tracks independent thumb and look pointers, consumes drag once and releases each capture independently", () => {
  const { root, pad, capture, host } = open();
  const orbit = vi.fn();
  host.addEventListener("pointerdown", orbit);
  point(pad, "pointerdown", 1, 50, 50);
  point(root, "pointerdown", 2, 200, 110);
  point(root, "pointermove", 1, 85, 15);
  point(root, "pointermove", 2, 240, 90);
  expect(capture).toEqual(new Set([1, 2]));
  expect(orbit).not.toHaveBeenCalled();
  const delta = controls.step(1 / 60);
  expect(delta.forward).toBeCloseTo(Math.SQRT1_2);
  expect(delta.right).toBeCloseTo(Math.SQRT1_2);
  expect(delta.yaw).toBeGreaterThan(0);
  expect(delta.pitch).toBeGreaterThan(0);
  expect(controls.step(1 / 30)).toEqual({ ...delta, yaw: 0, pitch: 0 });
  point(root, "pointercancel", 1);
  expect(capture).toEqual(new Set([2]));
  point(root, "pointermove", 2, 200, 110);
  point(root, "pointerup", 2);
  expect(capture.size).toBe(0);
  expect(controls.step(.04)).toEqual({ ...idle, yaw: -delta.yaw, pitch: -delta.pitch });
  expect(controls.step(.04)).toEqual(idle);
});

it("clears pending deltas, held keys and captures on a hidden tab, lost capture, blur or disposal", () => {
  const { root, pad, capture, hidden, opener } = open();
  const hold = () => {
    key("KeyA");
    point(pad, "pointerdown", 4, 50, 10);
    point(root, "pointerdown", 5, 200, 50);
    point(root, "pointermove", 5, 211, 46);
    expect(capture.size).toBe(2);
  };
  hold();
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  hidden.mockReturnValue(false);
  expect(capture.size).toBe(0);
  key("KeyA", "keydown", { repeat: true });
  expect(controls.step(.01)).toEqual(idle);
  hold();
  window.dispatchEvent(new Event("blur"));
  expect(controls.step(.01)).toEqual(idle);
  expect(capture.size).toBe(0);
  point(pad, "pointerdown", 6, 50, 10);
  capture.delete(6);
  point(root, "lostpointercapture", 6);
  expect(controls.step(.01)).toEqual(idle);
  hold();
  controls.dispose(); controls.dispose();
  expect(capture.size).toBe(0);
  expect(document.activeElement).toBe(opener);
  expect(root.isConnected).toBe(false);
  expect(key("KeyW")).toBe(false);
  expect(controls.step(.01)).toEqual(idle);
});

it.each(["ja", "en"] as const)("presents a dated model, north and TP, and only announces a real boundary (%s)", lang => {
  const { root, leave, opener } = open(lang);
  expect(root.textContent).toContain(lang === "ja" ? "経路案内ではありません" : "Not for navigation");
  expect(root.textContent).toContain("2023");
  expect(root.querySelector(".survey-eye-plot")).toBeNull();
  expect(root.querySelector("a")!.getAttribute("href")).toBe("/source");
  const compass = root.querySelector<HTMLElement>('[role="img"]')!, status = root.querySelector('[role="status"]')!;
  controls.status(450, 27.54, false);
  expect(compass.style.getPropertyValue("--north")).toBe("-90deg");
  expect(compass.getAttribute("aria-label")).toContain("90°");
  expect(root.textContent).toContain("TP 27.5 m");
  expect(status.textContent).toBe("");
  controls.status(-90, 28, true);
  expect(compass.style.getPropertyValue("--north")).toBe("-270deg");
  expect(status.textContent).toContain(lang === "ja" ? "視点" : "view");
  controls.status(0, 28, false);
  expect(status.textContent).toBe("");
  key("KeyW");
  if (lang === "ja") root.querySelector("button")!.click();
  else expect(key("Escape")).toBe(true);
  expect(leave).toHaveBeenCalledOnce();
  expect(controls.step(.1)).toEqual(idle);
  controls.dispose();
  expect(document.activeElement).toBe(opener);
  expect(document.querySelectorAll('a[href="/source"]')).toHaveLength(1);
});

it("relabels an active view without moving focus from the language switch or replacing the controls", () => {
  const { root, host, leave } = open("ja");
  const language = document.createElement("button");
  document.body.append(language);
  const source = document.querySelector(".survey-tools > a")!, credit = root.querySelector("a")!;
  const compass = root.querySelector<HTMLElement>('[role="img"]')!, boundary = root.querySelector('[role="status"]')!;
  const back = root.querySelector("button")!, tip = root.querySelector(".survey-eye-tip")!;
  controls.status(120, 27.91, true);
  language.focus();
  source.textContent = "Adapted from PLATEAU";
  controls.relabel("en");
  expect(document.activeElement).toBe(language);
  expect(host.querySelector(".survey-eye")).toBe(root);
  expect(root.lang).toBe("en");
  expect(root.getAttribute("aria-label")).toContain("Not for navigation");
  expect(root.textContent).toContain("2023 survey model");
  expect(back.getAttribute("aria-label")).toBe("Back to section");
  expect(back.textContent).toContain("Section");
  expect(tip.textContent).toContain("WASD to move");
  expect(tip.textContent).toContain("Pad to move");
  expect(compass.getAttribute("aria-label")).toBe("Bearing 120°");
  expect(compass.style.getPropertyValue("--north")).toBe("-120deg");
  expect(root.textContent).toContain("TP 27.9 m");
  expect(boundary.textContent).toContain("cannot move");
  expect(credit.textContent).toBe(source.textContent);
  expect(credit.getAttribute("href")).toBe("/source");
  expect(key("KeyW")).toBe(false);
  expect(controls.step(.1)).toEqual(idle);

  // A tap on the inspection area gives the keyboard back to the lens.
  point(root, "pointerdown", 1, 80, 80);
  point(root, "pointerup", 1);
  expect(document.activeElement).toBe(root);
  expect(key("KeyW")).toBe(true);
  controls.status(120, 27.91, false);
  point(root, "pointerdown", 2, 90, 70);
  point(root, "pointermove", 2, 132, 49);
  source.textContent = "PLATEAU 加工";
  controls.relabel("ja");
  expect(document.activeElement).toBe(root);
  expect(root.lang).toBe("ja");
  expect(root.getAttribute("aria-label")).toContain("経路案内ではありません");
  expect(back.getAttribute("aria-label")).toBe("断面へ戻る");
  expect(compass.getAttribute("aria-label")).toBe("方位 120°");
  expect(boundary.textContent).toBe("");
  expect(credit.textContent).toBe("PLATEAU 加工");
  const pending = controls.step(.1);
  expect(pending.forward).toBe(1);
  expect(pending.yaw).toBeGreaterThan(0);
  expect(pending.pitch).toBeGreaterThan(0);
  controls.status(130, 27.91, true);
  expect(boundary.textContent).toContain("視点");
  expect(compass.getAttribute("aria-label")).toBe("方位 130°");
  expect(leave).not.toHaveBeenCalled();
});

it("keeps a north-up plan toggle independent of look gestures, motion, language and back", () => {
  const canvas = document.createElement("canvas");
  const { root, pad, capture, leave } = open("ja", canvas);
  const toggle = root.querySelector<HTMLButtonElement>(".survey-eye-plot button")!;
  expect(toggle.textContent).toContain("平面図");
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  expect(canvas.hidden).toBe(false);
  expect(canvas.getAttribute("aria-label")).toContain("北");
  point(pad, "pointerdown", 12, 50, 10);
  point(toggle, "pointerdown", 13);
  point(toggle, "pointerup", 13);
  toggle.focus();
  toggle.click();
  expect(capture).toEqual(new Set([12]));
  expect(controls.step(.04).forward).toBe(1);
  controls.status(120, 27.91, true);
  controls.relabel("en");
  expect(document.activeElement).toBe(toggle);
  expect(toggle.textContent).toContain("Floor plan");
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  expect(canvas.hidden).toBe(true);
  expect(canvas.getAttribute("aria-label")).toContain("north up");
  expect(root.querySelector('[role="status"]')!.textContent).toContain("cannot move");
  expect(key("Space")).toBe(false);
  toggle.click();
  expect(canvas.hidden).toBe(false);
  expect(leave).not.toHaveBeenCalled();
  expect(key("Escape")).toBe(true);
  expect(leave).toHaveBeenCalledOnce();
});

it("folds on short landscape screens until the user chooses a visibility", () => {
  const compact = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal("matchMedia", () => compact);
  const canvas = document.createElement("canvas");
  const { root } = open("en", canvas);
  const toggle = root.querySelector<HTMLButtonElement>(".survey-eye-plot button")!;
  expect(canvas.hidden).toBe(true);
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  compact.matches = false;
  compact.dispatchEvent(new Event("change"));
  expect(canvas.hidden).toBe(false);
  toggle.click();
  compact.dispatchEvent(new Event("change"));
  expect(canvas.hidden).toBe(true);
  controls.dispose();
  expect(canvas.isConnected).toBe(false);
});
