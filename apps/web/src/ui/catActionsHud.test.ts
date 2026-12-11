// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { mountCatActionsHud } from "./catActionsHud.ts";

const key = (code: string, type = "keydown") => window.dispatchEvent(new KeyboardEvent(type, { code }));
function mount(search = "?next=1") {
  const host = document.createElement("div");
  document.body.append(host);
  const onMeow = vi.fn(), onSit = vi.fn();
  const hud = mountCatActionsHud(host, search, { onMeow, onSit });
  hud?.setActive(true, true);
  return { host, onMeow, onSit, hud };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("mounts no controls or keyboard listeners without next=1", () => {
  const listen = vi.spyOn(window, "addEventListener");
  const { host, hud } = mount("?next=0");
  expect(hud).toBeNull();
  expect(host.childNodes).toHaveLength(0);
  expect(listen.mock.calls.filter(([type]) => type.startsWith("key"))).toHaveLength(0);
});

it("meows by key and tap, then removes the bubble after 1.6 seconds", () => {
  vi.useFakeTimers();
  const { host, onMeow, hud } = mount();
  const buttons = [...host.querySelectorAll("button")];
  expect(buttons.map(button => button.getAttribute("aria-keyshortcuts"))).toEqual(["M", "C", "Shift"]);
  key("KeyM");
  expect(onMeow).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("にゃー♪");
  vi.advanceTimersByTime(1600);
  expect(host.textContent).not.toContain("にゃー♪");
  buttons[0]!.click();
  expect(onMeow).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("にゃー♪");
  hud!.dispose();
});

it("toggles loaf, releases it on movement, and supports hold and tap zoomies", () => {
  const { host, onSit, hud } = mount();
  const [, sit, zoom] = host.querySelectorAll("button");
  key("KeyC");
  expect(sit!.getAttribute("aria-pressed")).toBe("true");
  key("KeyC");
  expect(onSit.mock.calls).toEqual([[true], [false]]);
  sit!.focus();
  sit!.dispatchEvent(new MouseEvent("click", { detail: 1 }));
  expect(document.activeElement).toBe(document.body);
  hud!.walk();
  expect(onSit.mock.calls.slice(-2)).toEqual([[true], [false]]);
  key("ShiftLeft");
  expect(hud!.zooming).toBe(true);
  key("ShiftLeft", "keyup");
  expect(hud!.zooming).toBe(false);
  zoom!.click();
  expect(hud!.zooming).toBe(true);
  hud!.dispose();
});

it("disposes keyboard handlers, buttons and the active bubble", () => {
  const { host, onMeow, onSit, hud } = mount();
  key("KeyM");
  const meow = host.querySelector("button")!;
  hud!.dispose();
  expect(host.childNodes).toHaveLength(0);
  key("KeyM");
  key("KeyC");
  meow.click();
  expect(onMeow).toHaveBeenCalledTimes(1);
  expect(onSit).not.toHaveBeenCalled();
});
