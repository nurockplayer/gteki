// @vitest-environment jsdom
// Station level panel (2026-12-16 JST): on its own, with fixture levels (the shell test uses real data).
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StationLevel } from "../explorer/stationLevels.ts";
import { LEVEL_TEXT, StationLevelPanel } from "./stationLevelPanel.ts";

const level = (id: string, label: string, exits: number, gates: number, vertical: number, hasUnpaid: boolean, hasPaid: boolean): StationLevel =>
  ({ id, label, points: [], exits, gates, vertical, hasUnpaid, hasPaid });
// Street: unpaid passages only; B1: both; B2: paid only.
const JA = [level("street", "地上", 4, 0, 3, true, false), level("b1", "地下1階", 2, 1, 5, true, true), level("b2", "地下2階", 0, 2, 1, false, true)];
const EN = [level("street", "Street", 4, 0, 3, true, false), level("b1", "B1", 2, 1, 5, true, true), level("b2", "B2", 0, 2, 1, false, true)];

function mount(levels: StationLevel[] = JA, extra: Partial<ConstructorParameters<typeof StationLevelPanel>[0]> = {}) {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  const panel = new StationLevelPanel({ lang: "ja", levels, onSelect, onClose, ...extra });
  document.body.append(panel.el);
  const q = <T extends Element = HTMLElement>(s: string) => panel.el.querySelector<T>(s as never) as T;
  const floors = () => [...panel.el.querySelectorAll<HTMLButtonElement>(".levels-btn")];
  const pressed = () => [panel.el.querySelector(".levels-all")!, ...floors()]
    .filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => (b as HTMLElement).dataset.level ?? "all");
  /** The key as [kind, label, count]: a line swatch has no count. */
  const keys = () => [...panel.el.querySelectorAll(".levels-key")].map((k) => [
    k.classList[1]!.replace("levels-key-", ""), k.querySelector(".levels-key-label")!.textContent, k.querySelector(".levels-key-count")?.textContent ?? null,
  ]);
  return { panel, onSelect, onClose, q, floors, pressed, keys };
}

const key = (target: Element, k: string) => {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
};

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

describe("station level panel", () => {
  it("lists All floors, then the levels highest first with their own labels, All floors shown", () => {
    const { panel, q, floors, pressed, keys } = mount();
    expect(q(".levels-title").textContent).toBe("階層");
    expect(panel.el.getAttribute("aria-labelledby")).toBe(q(".levels-title").id);
    expect(q(".levels-all").textContent).toBe("全フロア");
    expect(floors().map((b) => b.textContent)).toEqual(["地上", "地下1階", "地下2階"]);
    expect(floors().every((b) => b.type === "button")).toBe(true);
    expect(pressed()).toEqual(["all"]);
    expect(panel.selected).toBeNull();
    // No level is drawn yet, so no key; the scope is always stated, without any survey or live claim.
    expect(keys()).toEqual([]);
    expect(q(".levels-legend").hidden).toBe(true);
    expect(q(".levels-scope").textContent).toBe(LEVEL_TEXT.ja.scope);
    expect(q(".levels-scope").textContent).toContain("駅全体ではありません");
    expect(q(".levels-scope").textContent).not.toMatch(/検証|リアルタイム|調査/);
    expect(q(".levels-close").getAttribute("aria-label")).toBe("階層を閉じる");
  });

  it("selects a level once and keys it: a line per passage kind drawn, then exit, gate and vertical counts", () => {
    const { panel, onSelect, q, floors, pressed, keys } = mount();
    floors()[1]!.click();
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("b1");
    expect(panel.selected).toBe("b1");
    expect(pressed()).toEqual(["b1"]);
    expect(panel.el.classList.contains("has-level")).toBe(true);
    expect(q(".levels-legend").getAttribute("aria-label")).toBe("凡例");
    expect(keys()).toEqual([["unpaid", "改札外", null], ["paid", "改札内", null], ["exits", "出口", "2"], ["gates", "改札", "1"], ["vertical", "他の階へ", "5"]]);
    expect(q(".levels-key-vertical").title).toBe(LEVEL_TEXT.ja.verticalHint);
    // Swatches are drawing only; the label and count carry the meaning.
    expect([...panel.el.querySelectorAll(".levels-swatch")].every((s) => s.getAttribute("aria-hidden") === "true")).toBe(true);
    // No label is cut short any more: the old "上下移動" stat is gone.
    expect(panel.el.textContent).not.toContain("上下移動");
    // The same level again is not a new request.
    floors()[1]!.click();
    expect(onSelect).toHaveBeenCalledTimes(1);
    floors()[2]!.click();
    expect(onSelect).toHaveBeenLastCalledWith("b2");
    expect(keys()).toEqual([["paid", "改札内", null], ["exits", "出口", "0"], ["gates", "改札", "2"], ["vertical", "他の階へ", "1"]]);
    floors()[0]!.click();
    expect(keys().map((k) => k[0])).toEqual(["unpaid", "exits", "gates", "vertical"]);
    q<HTMLButtonElement>(".levels-all").click();
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(pressed()).toEqual(["all"]);
    expect(keys()).toEqual([]);
    expect(panel.el.classList.contains("has-level")).toBe(false);
  });

  it("a level without the passage flags shows no line key", () => {
    const { floors, keys } = mount([{ id: "x", label: "地下1階", points: [], exits: 1, gates: 0, vertical: 0 }]);
    floors()[0]!.click();
    expect(keys().map((k) => k[0])).toEqual(["exits", "gates", "vertical"]);
  });

  it("setSelected reflects the shell's state without calling back, and ignores unknown levels", () => {
    const { panel, onSelect, pressed } = mount();
    panel.setSelected("b2");
    expect(pressed()).toEqual(["b2"]);
    panel.setSelected("nowhere");
    expect(pressed()).toEqual(["all"]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("route hint: null is invisible; not-shown is one short line; shown has the swatch, 'Your route' and landings", () => {
    const { panel, q } = mount(EN, { lang: "en" });
    const route = () => q(".levels-route");
    panel.setRouteHint({ visible: true, landings: [{ mode: "stairs", direction: "down", travel: "leave" }] });
    // Before setSelected the data is kept but nothing shows (All floors).
    expect(route().hidden).toBe(true);
    panel.setSelected("b1");
    expect(route().hidden).toBe(false);
    expect(route().querySelector(".levels-route-swatch")!.getAttribute("aria-hidden")).toBe("true");
    expect(route().querySelector(".levels-route-head")!.textContent).toBe("Your route");
    const li = route().querySelector(".levels-route-landing")!;
    expect(li.textContent).toBe("↓StairsLeave");
    expect(li.getAttribute("aria-label")).toBe("Leave, stairs, down");
    panel.setRouteHint({ visible: false, landings: [{ mode: "lift", direction: "up", travel: "enter" }] });
    expect(route().textContent).toBe("No route shown on this floor");
    expect(route().querySelector(".levels-route-landing")).toBeNull();
    panel.setRouteHint(null);
    expect(route().hidden).toBe(true);
    expect(route().childElementCount).toBe(0);
  });

  it("route hint follows the language, lists several landings concisely and clears on All floors", () => {
    const { panel, q } = mount(EN, { lang: "en" });
    panel.setSelected("b1");
    panel.setRouteHint({ visible: true, landings: [
      { mode: "elevator", direction: "up", travel: "enter" },
      { mode: "elevator", direction: "up", travel: "enter" },
      { mode: "escalator", direction: "down", travel: "leave" },
      { mode: "mystery", direction: "down", travel: "leave" },
    ] });
    const items = () => [...q(".levels-route").querySelectorAll(".levels-route-landing")].map((e) => e.getAttribute("aria-label"));
    expect(items()).toEqual(["Arrive, lift, up", "Leave, escalator, down", "Leave, level change, down"]);
    expect(panel.setLevels(JA, "ja")).toBe(true);
    expect(q(".levels-route-head").textContent).toBe("あなたの経路");
    expect(items()).toEqual(["到着・エレベーター・上り", "出発・エスカレーター・下り", "出発・階移動・下り"]);
    panel.setRouteHint({ visible: false, landings: [] });
    expect(q(".levels-route").textContent).toBe("この階には経路が表示されていません");
    panel.setRouteHint({ visible: true, landings: [] });
    panel.setSelected("b2");
    expect(q(".levels-route").hidden).toBe(false);
    q<HTMLButtonElement>(".levels-all").click();
    expect(q(".levels-route").hidden).toBe(true);
    panel.setSelected("b1");
    expect(q(".levels-route").hidden).toBe(true);
  });

  it("walks the buttons with the arrow keys both ways (rail and phone pill bar), Home and End, without selecting", () => {
    const { panel, onSelect, q, floors } = mount();
    panel.focus();
    expect(document.activeElement).toBe(q(".levels-all"));
    expect(key(document.activeElement!, "ArrowDown").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(floors()[0]);
    expect(key(document.activeElement!, "ArrowRight").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(floors()[1]);
    key(document.activeElement!, "ArrowLeft");
    expect(document.activeElement).toBe(floors()[0]);
    key(document.activeElement!, "End");
    expect(document.activeElement).toBe(floors()[2]);
    key(document.activeElement!, "ArrowDown");
    expect(document.activeElement).toBe(floors()[2]);
    key(document.activeElement!, "ArrowRight");
    expect(document.activeElement).toBe(floors()[2]);
    key(document.activeElement!, "ArrowUp");
    expect(document.activeElement).toBe(floors()[1]);
    key(document.activeElement!, "Home");
    expect(document.activeElement).toBe(q(".levels-all"));
    key(document.activeElement!, "ArrowLeft");
    expect(document.activeElement).toBe(q(".levels-all"));
    expect(onSelect).not.toHaveBeenCalled();
    // Focus returns to the shown level when the shell refocuses the panel.
    floors()[1]!.click();
    q<HTMLButtonElement>(".levels-close").focus();
    panel.focus();
    expect(document.activeElement).toBe(floors()[1]);
  });

  it("scrolls the chosen pill into the overflowing bar, and never the page", () => {
    const { panel, q, floors } = mount();
    const nav = q<HTMLElement>(".levels-nav");
    // A 200 px bar holding 600 px of pills, scrolled to the start; the last pill sits at 480–600 px.
    Object.defineProperty(nav, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(nav, "scrollWidth", { configurable: true, value: 600 });
    let scrollLeft = 0;
    Object.defineProperty(nav, "scrollLeft", { configurable: true, get: () => scrollLeft, set: (v: number) => { scrollLeft = v; } });
    const rect = (left: number, width: number) => ({ left, right: left + width, top: 0, bottom: 40, width, height: 40, x: left, y: 0, toJSON() {} }) as DOMRect;
    vi.spyOn(nav, "getBoundingClientRect").mockReturnValue(rect(0, 200));
    vi.spyOn(floors()[2]!, "getBoundingClientRect").mockReturnValue(rect(480, 120));
    const pageScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    panel.setSelected("b2");
    expect(nav.scrollLeft).toBe(600 - 200 + 12);
    expect(pageScroll).not.toHaveBeenCalled();
  });

  it("short-landscape rail: scrolls the panel itself to the chosen level, clear of its pinned head, only when the panel scrolls", () => {
    const { panel, q, floors } = mount();
    const el = panel.el;
    let overflowY = "auto";
    vi.spyOn(globalThis, "getComputedStyle").mockImplementation(((e: Element) => ({ overflowY: e === el ? overflowY : "visible" })) as never);
    // A 200 px rail holding 500 px; its head (title + close) is pinned over the top 56 px.
    Object.defineProperty(el, "clientHeight", { configurable: true, value: 200 });
    Object.defineProperty(el, "scrollHeight", { configurable: true, value: 500 });
    let scrollTop = 0;
    Object.defineProperty(el, "scrollTop", { configurable: true, get: () => scrollTop, set: (v: number) => { scrollTop = v; } });
    const rect = (top: number, height: number) => ({ left: 0, right: 200, top, bottom: top + height, width: 200, height, x: 0, y: top, toJSON() {} }) as DOMRect;
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(rect(0, 200));
    vi.spyOn(q(".levels-head"), "getBoundingClientRect").mockReturnValue(rect(0, 56));
    const pageScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    // Below the fold: scrolled down until its bottom meets the rail's bottom padding (8 px).
    vi.spyOn(floors()[2]!, "getBoundingClientRect").mockReturnValue(rect(300, 44));
    panel.setSelected("b2");
    expect(el.scrollTop).toBe(344 - (200 - 8));
    // Under the pinned head: scrolled up until its top clears the head.
    vi.spyOn(floors()[0]!, "getBoundingClientRect").mockReturnValue(rect(20, 44));
    panel.setSelected("street");
    expect(el.scrollTop).toBe(152 - (56 - 20));
    // The desktop rail and the phone bar clip instead of scrolling: their panel is never scrolled.
    vi.spyOn(q(".levels-all"), "getBoundingClientRect").mockReturnValue(rect(400, 44));
    overflowY = "hidden";
    panel.setSelected(null);
    expect(el.scrollTop).toBe(116);
    expect(pageScroll).not.toHaveBeenCalled();
  });

  it("short-landscape rail: Tab or assistive focus reveals the control under the pinned head; a press's own focus does not move the rail", () => {
    const { panel, q } = mount(JA, { onEndpoint: vi.fn() });
    panel.setPlaces([{ id: "poi:exit:1", label: "1番出口", kind: "exit", endpoint: true }], "poi:exit:1");
    const el = panel.el;
    vi.spyOn(globalThis, "getComputedStyle").mockImplementation(((e: Element) => ({ overflowY: e === el ? "auto" : "visible" })) as never);
    Object.defineProperty(el, "clientHeight", { configurable: true, value: 200 });
    Object.defineProperty(el, "scrollHeight", { configurable: true, value: 500 });
    let scrollTop = 0;
    Object.defineProperty(el, "scrollTop", { configurable: true, get: () => scrollTop, set: (v: number) => { scrollTop = v; } });
    const rect = (top: number, height: number) => ({ left: 0, right: 200, top, bottom: top + height, width: 200, height, x: 0, y: top, toJSON() {} }) as DOMRect;
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(rect(0, 200));
    vi.spyOn(q(".levels-head"), "getBoundingClientRect").mockReturnValue(rect(0, 56));
    const to = q<HTMLButtonElement>(".levels-to"), from = q<HTMLButtonElement>(".levels-from");
    expect(q(".levels-endpoints").hidden).toBe(false);
    vi.spyOn(to, "getBoundingClientRect").mockReturnValue(rect(400, 44));
    vi.spyOn(from, "getBoundingClientRect").mockReturnValue(rect(250, 44));
    // A press: its focus (Chromium focuses on mousedown) leaves the rail where the finger is; the click then lands.
    from.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    from.focus();
    expect(document.activeElement).toBe(from);
    expect(el.scrollTop).toBe(0);
    from.dispatchEvent(new Event("click", { bubbles: true }));
    // Keyboard or assistive focus afterwards: the control comes fully into view above the bottom padding.
    to.focus();
    expect(document.activeElement).toBe(to);
    expect(el.scrollTop).toBe(444 - (200 - 8));
    // A focus in the pinned head never scrolls the rail.
    q<HTMLButtonElement>(".levels-close").focus();
    expect(el.scrollTop).toBe(252);
  });

  it("Escape closes from inside the panel and does not reach the page's own Escape handling", () => {
    const { onClose, floors, q } = mount();
    const outside = vi.fn();
    window.addEventListener("keydown", outside);
    try {
      floors()[0]!.focus();
      expect(key(floors()[0]!, "Escape").defaultPrevented).toBe(true);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(outside).not.toHaveBeenCalled();
      q<HTMLButtonElement>(".levels-close").click();
      expect(onClose).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener("keydown", outside);
    }
  });

  it("relabels in a new language and keeps the shown level; a level no longer listed falls back to All floors", () => {
    const { panel, floors, pressed, keys, q } = mount();
    floors()[1]!.click();
    expect(panel.setLevels(EN, "en")).toBe(true);
    expect(panel.el.lang).toBe("en");
    expect(q(".levels-title").textContent).toBe("Levels");
    expect(q(".levels-all").textContent).toBe("All floors");
    expect(floors().map((b) => b.textContent)).toEqual(["Street", "B1", "B2"]);
    expect(pressed()).toEqual(["b1"]);
    expect(keys()).toEqual([["unpaid", "Outside gates", null], ["paid", "Inside gates", null], ["exits", "Exits", "2"], ["gates", "Gates", "1"], ["vertical", "To other levels", "5"]]);
    expect(q(".levels-legend").getAttribute("aria-label")).toBe("Key");
    expect(panel.el.textContent).not.toContain("Up/down");
    expect(q(".levels-scope").textContent).toBe(LEVEL_TEXT.en.scope);
    expect(q(".levels-scope").textContent).toContain("not the whole station");
    expect(q(".levels-scope").textContent).not.toMatch(/verified|live|survey/i);
    expect(panel.setLevels([EN[0]!], "en")).toBe(false);
    expect(panel.selected).toBeNull();
    expect(pressed()).toEqual(["all"]);
  });

  it("lists the shown level's places in one native select, gates then platforms then exits, each once", () => {
    const onPlace = vi.fn();
    const { panel, onSelect, onClose, q, floors } = mount(JA, { onPlace });
    const select = q<HTMLSelectElement>(".levels-place");
    // Nothing to list before a level is shown.
    expect(select.tagName).toBe("SELECT");
    expect(select.hidden).toBe(true);
    floors()[1]!.click();
    expect(select.hidden).toBe(true);
    panel.setPlaces([
      { id: "x1", label: "1番出口", kind: "exit" },
      { id: "g1", label: "中央改札", kind: "gate" },
      { id: "p1", label: "ホーム", kind: "platform" },
      { id: "g1", label: "中央改札", kind: "gate" },
      { id: "g2", label: "南改札", kind: "gate" },
    ]);
    expect(select.hidden).toBe(false);
    expect(select.getAttribute("aria-label")).toBe(LEVEL_TEXT.ja.placeList);
    expect(select.options[0]!.value).toBe("");
    expect(select.options[0]!.textContent).toBe("改札・ホーム・出口を拡大");
    expect([...select.querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["改札", "ホーム", "出口"]);
    expect([...select.options].slice(1).map((o) => [o.value, o.textContent])).toEqual([["g1", "中央改札"], ["g2", "南改札"], ["p1", "ホーム"], ["x1", "1番出口"]]);
    expect(select.value).toBe("");
    expect(panel.place).toBeNull();

    select.value = "g2";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onPlace).toHaveBeenCalledExactlyOnceWith("g2");
    expect(panel.place).toBe("g2");
    // The browser keeps Escape on the select (an open list closes natively); the panel stays.
    expect(key(select, "Escape").defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    select.value = "";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onPlace).toHaveBeenLastCalledWith(null);

    // A relabel keeps the chosen place when the shell lists it again; another level drops the list.
    select.value = "p1";
    panel.setLevels(EN, "en");
    panel.setPlaces([{ id: "p1", label: "Platform", kind: "platform" }, { id: "x1", label: "Exit 1", kind: "exit" }], panel.place);
    expect(select.value).toBe("p1");
    expect(select.options[0]!.textContent).toBe("Zoom to a platform or exit");
    floors()[2]!.click();
    expect(onSelect).toHaveBeenLastCalledWith("b2");
    expect(select.hidden).toBe(true);
    expect(panel.place).toBeNull();
    panel.setPlaces([{ id: "x9", label: "Exit 9", kind: "exit" }]);
    expect(select.options[0]!.textContent).toBe("Zoom to an exit");
    panel.setSelected(null);
    expect(select.hidden).toBe(true);
    expect(onPlace).toHaveBeenCalledTimes(2);
  });

  it("lists lifts and toilets after the gates, platforms and exits under truthful headings, with a compact prompt", () => {
    const onPlace = vi.fn();
    const { panel, q, floors } = mount(JA, { onPlace });
    const select = q<HTMLSelectElement>(".levels-place");
    floors()[1]!.click();
    panel.setPlaces([
      { id: "t1", label: "トイレ", kind: "toilet" },
      { id: "e1", label: "エレベーター", kind: "elevator" },
      { id: "x1", label: "1番出口", kind: "exit" },
      { id: "e1", label: "エレベーター", kind: "elevator" },
      { id: "p1", label: "ホーム", kind: "platform" },
      { id: "g1", label: "中央改札", kind: "gate" },
    ]);
    expect(select.getAttribute("aria-label")).toBe("この階の場所");
    // Five kinds: one short line naming the first two, never the whole list.
    expect(select.options[0]!.textContent).toBe("改札・ホームなどを拡大");
    expect([...select.querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["改札", "ホーム", "出口", "エレベーター", "トイレ（位置の目安）"]);
    expect([...select.options].slice(1).map((o) => o.value)).toEqual(["g1", "p1", "x1", "e1", "t1"]);
    // A toilet is a reference location only: no door, entry, guidance or step-free claim in either language.
    expect(LEVEL_TEXT.ja.toilets).not.toMatch(/入口|出入口|ドア|段差|バリアフリー|案内/);
    expect(LEVEL_TEXT.en.toilets).not.toMatch(/door|entr|step|accessib|route|guid/i);
    expect(LEVEL_TEXT.ja.referenceArea("トイレ")).toBe("トイレ付近（位置の目安）");
    expect(LEVEL_TEXT.en.referenceArea("Toilets")).toBe("the area around Toilets (reference only)");
    // No badge counts or other categories ride along.
    expect(select.textContent).not.toMatch(/\d+件|\(\d+\)/);

    select.value = "e1";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onPlace).toHaveBeenCalledExactlyOnceWith("e1");
    panel.setLevels(EN, "en");
    panel.setPlaces([
      { id: "e1", label: "Elevator", kind: "elevator" },
      { id: "t1", label: "Toilets", kind: "toilet" },
      { id: "x1", label: "Exit 1", kind: "exit" },
      { id: "p1", label: "Platform", kind: "platform" },
    ], panel.place);
    expect(select.value).toBe("e1");
    expect(select.getAttribute("aria-label")).toBe("Places on this level");
    expect(select.options[0]!.textContent).toBe("Zoom to a platform, exit or other place");
    expect([...select.querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["Platforms", "Exits", "Lifts", "Toilets (reference area only)"]);
    panel.setPlaces([{ id: "e1", label: "Elevator", kind: "elevator" }, { id: "t1", label: "Toilets", kind: "toilet" }]);
    expect(select.options[0]!.textContent).toBe("Zoom to a lift or toilet");
    panel.setPlaces([{ id: "x1", label: "Exit 1", kind: "exit" }, { id: "e1", label: "Elevator", kind: "elevator" }, { id: "t1", label: "Toilets", kind: "toilet" }]);
    expect(select.options[0]!.textContent).toBe("Zoom to an exit, lift or toilet");
    panel.setLevels(JA, "ja");
    expect(select.options[0]!.textContent).toBe("出口・エレベーター・トイレを拡大");
    expect(onPlace).toHaveBeenCalledTimes(1);
  });

  it("offers ここから / ここまで only under a zoomed place the shell marked as an endpoint, and only a press calls back", () => {
    const onPlace = vi.fn();
    const onEndpoint = vi.fn();
    const { panel, q, floors, onSelect } = mount(JA, { onPlace, onEndpoint });
    const pair = q<HTMLElement>(".levels-endpoints");
    const from = q<HTMLButtonElement>(".levels-from");
    const to = q<HTMLButtonElement>(".levels-to");
    const choose = (value: string) => {
      const select = q<HTMLSelectElement>(".levels-place");
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    };
    expect(pair.hidden).toBe(true);
    floors()[1]!.click();
    panel.setPlaces([
      { id: "g1", label: "中央改札", kind: "gate", endpoint: true },
      { id: "g2", label: "南改札", kind: "gate" },
      { id: "p1", label: "ホーム", kind: "platform", endpoint: true },
      { id: "x1", label: "1番出口", kind: "exit", endpoint: true },
      // A lift or a toilet never offers the pair, whatever the flag says.
      { id: "e1", label: "エレベーター", kind: "elevator", endpoint: true },
      { id: "t1", label: "トイレ", kind: "toilet", endpoint: true },
    ]);
    // The whole level: no pair.
    expect(pair.hidden).toBe(true);
    choose("g1");
    expect(onPlace).toHaveBeenLastCalledWith("g1");
    expect(pair.hidden).toBe(false);
    expect(pair.getAttribute("role")).toBe("group");
    expect(pair.getAttribute("aria-label")).toBe("中央改札を経路に使う");
    expect([from.textContent, to.textContent]).toEqual(["ここから", "ここまで"]);
    expect([from.type, to.type]).toEqual(["button", "button"]);
    // Zooming is a view only: nothing is handed over until a press.
    expect(onEndpoint).not.toHaveBeenCalled();
    for (const [id, shown] of [["g2", false], ["e1", false], ["t1", false], ["p1", true], ["x1", true], ["", false]] as const) {
      choose(id);
      expect(pair.hidden).toBe(!shown);
    }
    expect(onEndpoint).not.toHaveBeenCalled();
    choose("x1");
    to.click();
    expect(onEndpoint).toHaveBeenCalledExactlyOnceWith("x1", "to");
    from.click();
    expect(onEndpoint).toHaveBeenLastCalledWith("x1", "from");
    // Arrow keys still walk only the floor buttons; the pair keeps native Tab focus.
    to.focus();
    expect(key(to, "ArrowDown").defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(to);

    // English: the pair and its group name relabel with the place kept.
    panel.setLevels(EN, "en");
    panel.setPlaces([{ id: "x1", label: "Exit 1", kind: "exit", endpoint: true }], panel.place);
    expect([from.textContent, to.textContent]).toEqual(["From here", "To here"]);
    expect(pair.getAttribute("aria-label")).toBe("Use Exit 1 for a route");
    expect(LEVEL_TEXT.en.chooseOrigin("Exit 1")).toBe("Choose where to start for Exit 1");
    expect(LEVEL_TEXT.ja.chooseDestination("1番出口")).toBe("1番出口からの目的地を選んでください");

    // A stale button does nothing: the place relisted without the mark, then another level.
    const calls = onEndpoint.mock.calls.length;
    panel.setPlaces([{ id: "x1", label: "Exit 1", kind: "exit" }], "x1");
    expect(pair.hidden).toBe(true);
    to.click();
    floors()[2]!.click();
    expect(onSelect).toHaveBeenLastCalledWith("b2");
    from.click();
    expect(onEndpoint).toHaveBeenCalledTimes(calls);
  });

  it("never shows the pair without an endpoint handler", () => {
    const { panel, q, floors } = mount(JA, { onPlace: vi.fn() });
    floors()[1]!.click();
    panel.setPlaces([{ id: "g1", label: "中央改札", kind: "gate", endpoint: true }], "g1");
    expect(q<HTMLSelectElement>(".levels-place").value).toBe("g1");
    expect(q<HTMLElement>(".levels-endpoints").hidden).toBe(true);
  });

  it("says so when the station has no levels to show, and states a private build's scope as its own", () => {
    const { q, floors } = mount([], { privateBuild: true, lang: "en" });
    expect(floors()).toEqual([]);
    expect(q(".levels-all").hidden).toBe(true);
    expect(q(".levels-empty").hidden).toBe(false);
    expect(q(".levels-empty").textContent).toBe(LEVEL_TEXT.en.empty);
    expect(q(".levels-scope").textContent).toBe(LEVEL_TEXT.en.scopePrivate);
    expect(q(".levels-scope").textContent).not.toContain("public");
  });
});

// The zoomed place's recorded note (2026-12-17 JST): E27's lift whose B3 stop the station map does not confirm.
describe("station level panel place note", () => {
  const NOTE_JA = "停止階：B1・B3（B3の停止は構内地図で確認できません）。";
  const NOTE_EN = "Stops: B1, B3 (the B3 stop is not confirmed by the station map).";
  const noted = (levels: StationLevel[], text: string) => levels.map((l) => (l.id === "b1" ? { ...l, placeNotes: { e2: text } } : l));
  const zoom = (select: HTMLSelectElement, id: string) => { select.value = id; select.dispatchEvent(new Event("change", { bubbles: true })); };

  it("shows the lift's own note only while that lift is zoomed, tied to the select, and follows the language", () => {
    const onPlace = vi.fn();
    const { panel, q, floors } = mount(noted(JA, NOTE_JA), { onPlace, onEndpoint: vi.fn() });
    const select = q<HTMLSelectElement>(".levels-place");
    const note = q<HTMLParagraphElement>(".levels-place-note");
    expect(note.hidden).toBe(true);
    floors()[1]!.click();
    panel.setPlaces([{ id: "x1", label: "1番出口", kind: "exit", endpoint: true }, { id: "e2", label: "エレベーター（B1・B3）", kind: "elevator" }]);
    // The note sits right under the select, before the endpoint pair, and is hidden for the whole level.
    expect(select.nextElementSibling).toBe(note);
    expect(note.hidden).toBe(true);
    expect(select.hasAttribute("aria-describedby")).toBe(false);
    zoom(select, "e2");
    expect(onPlace).toHaveBeenLastCalledWith("e2");
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe(NOTE_JA);
    expect(select.getAttribute("aria-describedby")).toBe(note.id);
    // A lift never offers the endpoint pair, note or not.
    expect(q(".levels-endpoints").hidden).toBe(true);
    panel.setLevels(noted(EN, NOTE_EN), "en");
    panel.setPlaces([{ id: "x1", label: "Exit 1", kind: "exit", endpoint: true }, { id: "e2", label: "Elevator (B1・B3)", kind: "elevator" }], panel.place);
    expect(note.textContent).toBe(NOTE_EN);
    // Another place, the whole level, another level and All floors all drop it.
    zoom(select, "x1");
    expect(note.hidden).toBe(true);
    expect(select.hasAttribute("aria-describedby")).toBe(false);
    expect(q(".levels-endpoints").hidden).toBe(false);
    zoom(select, "e2");
    expect(note.hidden).toBe(false);
    floors()[0]!.click();
    expect(note.hidden).toBe(true);
    panel.setPlaces([{ id: "e2", label: "Elevator (B1・B3)", kind: "elevator" }], "e2");
    expect(note.hidden).toBe(true);
    floors()[1]!.click();
    panel.setPlaces([{ id: "e2", label: "Elevator (B1・B3)", kind: "elevator" }], "e2");
    expect(note.hidden).toBe(false);
    q<HTMLButtonElement>(".levels-all").click();
    expect(note.hidden).toBe(true);
    expect(note.textContent).toBe("");
  });

  it("adds no note of its own: none without level data, and the phone bar wraps it rather than clipping it", () => {
    const { panel, q, floors } = mount();
    floors()[1]!.click();
    panel.setPlaces([{ id: "e2", label: "エレベーター（B1・B3）", kind: "elevator" }], "e2");
    expect(q(".levels-place-note").hidden).toBe(true);
    expect(panel.el.textContent).not.toMatch(/確認できません|not confirmed/);
    const css = readFileSync(new NodeURL("./stationLevelPanel.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.levels-place-note \{[^}]*overflow-wrap: anywhere;[^}]*white-space: normal;/);
    const phone = css.slice(css.indexOf("@media (max-width: 720px) {\n  .station-levels {"));
    expect(phone.slice(0, phone.indexOf("\n}\n"))).toMatch(/\.levels-place-note \{ font-size: 12px;/);
  });
});
