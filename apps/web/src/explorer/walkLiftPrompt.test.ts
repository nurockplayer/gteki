// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Lift car controls (2026-12-16 JST): floor buttons, ride readout, page language and teardown. Invented floor names.
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiftPrompt } from "./walkLiftPrompt.ts";

const names = (ja: string, en: string) => [{ lang: "ja", text: ja }, { lang: "en", text: en }];
const B1 = names("地下1階", "B1"), STREET = names("地上", "Street"), B2 = names("地下2階", "B2");

function mount() {
  document.documentElement.lang = "ja";
  const host = document.createElement("div");
  document.body.append(host);
  const onChoose = vi.fn();
  return { host, onChoose, prompt: new LiftPrompt(host, onChoose) };
}
const buttons = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>("button[data-walk-lift-trip]")];

afterEach(() => { document.body.replaceChildren(); });

describe("LiftPrompt", () => {
  it("stays hidden until offered, then shows the current floor and one button per real destination", () => {
    const { host, prompt } = mount();
    const el = host.querySelector<HTMLElement>(".walk-lift")!;
    expect(el.hidden).toBe(true);
    prompt.show({ kind: "choose", here: B1, floors: [{ names: STREET, up: true }, { names: B2, up: false }] });
    expect(el.hidden).toBe(false);
    expect(el.dataset.state).toBe("choose");
    expect(el.getAttribute("role")).toBe("group");
    expect(el.querySelector(".walk-lift-here")!.textContent).toBe("地下1階");
    expect(buttons(host).map((b) => [b.textContent, b.dataset.dir, b.getAttribute("aria-label")])).toEqual([["地上", "up", "地上へ"], ["地下2階", "down", "地下2階へ"]]);
    expect(buttons(host).some((b) => b.hasAttribute("aria-keyshortcuts"))).toBe(false);
    prompt.show(null);
    expect(el.hidden).toBe(true);
    expect(buttons(host)).toEqual([]);
  });

  it("reports the chosen button's index; repeated identical states keep the same buttons", () => {
    const { host, onChoose, prompt } = mount();
    const state = { kind: "choose" as const, here: B1, floors: [{ names: STREET, up: true }] };
    prompt.show(state);
    const [button] = buttons(host);
    expect(button!.getAttribute("aria-keyshortcuts")).toBe("E");
    prompt.show({ ...state, floors: [{ names: STREET, up: true }] });
    expect(buttons(host)[0]).toBe(button);
    button!.querySelector("span")!.click();
    expect(onChoose).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("follows the page language", async () => {
    const { host, prompt } = mount();
    prompt.show({ kind: "choose", here: B1, floors: [{ names: STREET, up: true }] });
    document.documentElement.lang = "en";
    await Promise.resolve();
    expect(host.querySelector(".walk-lift-here")!.textContent).toBe("B1");
    expect(buttons(host)[0]!.getAttribute("aria-label")).toBe("To Street");
  });

  it("swaps the buttons for a floor readout and progress while riding", () => {
    const { host, prompt } = mount();
    const el = host.querySelector<HTMLElement>(".walk-lift")!;
    prompt.show({ kind: "ride", at: B1, to: STREET, up: true, progress: 0.25 });
    expect(el.dataset.state).toBe("ride");
    expect(el.dataset.dir).toBe("up");
    expect(buttons(host)).toEqual([]);
    expect(el.querySelector(".walk-lift-at")!.textContent).toBe("地下1階");
    expect(el.querySelector(".walk-lift-dest")!.textContent).toBe("地上へ移動中");
    const at = el.querySelector(".walk-lift-at");
    prompt.show({ kind: "ride", at: STREET, to: STREET, up: true, progress: 1 });
    expect(el.querySelector(".walk-lift-at")).toBe(at);
    expect(at!.textContent).toBe("地上");
    expect(el.querySelector<HTMLElement>(".walk-lift-progress")!.style.transform).toBe("scaleX(1)");
  });

  it("removes itself and stops following the language on dispose", async () => {
    const { host, prompt } = mount();
    prompt.show({ kind: "choose", here: B1, floors: [{ names: STREET, up: true }] });
    prompt.dispose();
    document.documentElement.lang = "en";
    await Promise.resolve();
    expect(host.querySelector(".walk-lift")).toBeNull();
  });
});
