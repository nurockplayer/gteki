// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CentralStop } from "./centralWalk.ts";
import { transferSigns } from "./centralTransfer.ts";
import { openWestSheet } from "./westSheet.ts";

const stop = (poiId: string, ja: string, en: string, more: Partial<CentralStop> = {}): CentralStop =>
  ({ poiId, label: { ja, en }, ...more });
const jr = stop("c_g2", "JR 中央2改札外", "Outside JR Central 2");
const cw = stop("b1:c_w", "中央通路・西側", "Central Passage · west side", { hall: true });
const hall = stop("west-exit-b1", "西口（地下）", "West Exit hall", { hall: true });
const cj = stop("b1:w_cj", "西口（地下）・南側の分岐", "West Exit hall · south junction", { hall: true });
const j13 = stop("b1:w_13j", "西口（地下）・13番出口方面の分岐", "West Exit hall · junction for Exit 13", { hall: true });
const x13 = stop("exit-13", "13番出口", "Exit 13", { exit: "foot" });
const ww = stop("b1:w_w", "西口（地下）・西側", "West Exit hall · west side", { hall: true });
const order = [jr, cw, hall, cj, j13, x13, ww];
// Synthetic distances exercise rounding and missing routes.
const from = (here: CentralStop, none: CentralStop[] = []) => order.map((s, i) =>
  ({ stop: s, meters: s === here || none.includes(s) ? null : 20.4 + i * 11 }));

const { showModal, close } = HTMLDialogElement.prototype;
let trigger: HTMLButtonElement;
const sheet = () => document.querySelector<HTMLDialogElement>("dialog.west-sheet");
const row = (id: string) => sheet()!.querySelector<HTMLElement>(`[data-stop="${id}"]`)!;
const text = (q: string) => sheet()!.querySelector(q)?.textContent ?? null;
const open = (lang: "ja" | "en", here: CentralStop, go: (s: CentralStop) => boolean = () => true, none: CentralStop[] = []) =>
  openWestSheet(document.body, lang, here, from(here, none), go, trigger);

beforeEach(() => {
  document.body.replaceChildren();
  trigger = document.body.appendChild(document.createElement("button"));
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => { Object.assign(HTMLDialogElement.prototype, { showModal, close }); });

it("lists the stops in the given order with both languages, the unpaid area and whole metres from here", () => {
  open("en", cw, () => true, [ww]);
  const modal = sheet()!;
  expect(modal.open).toBe(true);
  expect(modal.parentElement).toBe(document.body);
  expect(document.getElementById(modal.getAttribute("aria-labelledby")!)!.textContent).toBe("Explore B1 west");
  const list = modal.querySelector("ol")!;
  expect(document.getElementById(list.getAttribute("aria-labelledby")!)!.textContent).toBe("B1 · outside the ticket gates");
  expect(text(".ws-cols span")).toBe("from here");
  expect([...list.querySelectorAll<HTMLElement>("[data-stop]")].map(r => r.dataset.stop)).toEqual(order.map(s => s.poiId));
  expect([...list.querySelectorAll(".ws-code")].map(c => c.textContent)).toEqual(["JR", "B1", "B1", "B1", "B1", "13", "B1"]);

  // The JR return: a button with its own badge, the other language, and the supplied distance rounded.
  const back = row("c_g2");
  expect(back.tagName).toBe("BUTTON");
  expect(back.dataset.kind).toBe("jr");
  expect(back.querySelector("strong")!.textContent).toBe("Outside JR Central 2");
  expect(back.querySelector<HTMLElement>("small[lang]")!.lang).toBe("ja");
  expect(back.querySelector("small[lang]")!.textContent).toBe("JR 中央2改札外");
  expect(back.querySelector(".ws-note")!.textContent).toBe("Back to JR");
  expect(back.querySelector(".ws-meters")!.textContent).toBe("20 m\u00a0→");
  expect(row("b1:w_cj").querySelector(".ws-meters")!.textContent).toBe("53 m\u00a0→");

  // Where the visitor stands is marked and cannot be chosen.
  const here = row("b1:c_w");
  expect(here.tagName).toBe("DIV");
  expect(here.getAttribute("aria-current")).toBe("location");
  expect(here.querySelector(".ws-meters")!.textContent).toBe("You are here");
  expect(modal.querySelectorAll("[aria-current]")).toHaveLength(1);

  // Hope Center is a direction and Exit 13 a stair foot on a side branch: neither is a door.
  expect(row("west-exit-b1").querySelector(".ws-note")!.textContent).toBe("Toward Hope Center · hall only");
  expect(row("exit-13").querySelector(".ws-note")!.textContent).toBe("Side branch · B1 stair foot only");
  expect(row("exit-13").dataset.kind).toBe("exit");
  expect([...list.querySelectorAll(".ws-branch")].map(li => li.querySelector<HTMLElement>("[data-stop]")!.dataset.stop)).toEqual(["exit-13"]);

  // A stop without a supplied distance shows none and is not a button.
  expect(row("b1:w_w").tagName).toBe("DIV");
  expect(row("b1:w_w").querySelector(".ws-meters")!.textContent).toBe("No route");
  expect(modal.querySelectorAll("button.ws-stop")).toHaveLength(5);

  expect(text(".ws-foot")).toBe("Stops are listed from JR Central 2. Distances follow the walking route.");
  expect(modal.querySelector(".ws-sign, a, svg, canvas, img, input")).toBeNull();
  expect(modal.textContent).not.toMatch(/lift|elevator|step-free|wheelchair|min\b/i);
});

it("reads in Japanese, and standing at JR offers no return to JR", () => {
  open("ja", jr);
  expect(text("h2")).toBe("B1 西側を歩く");
  expect(text("h3")).toBe("B1・改札外");
  expect(sheet()!.querySelector(".ws-close")!.getAttribute("aria-label")).toBe("閉じる");
  const here = row("c_g2");
  expect(here.tagName).toBe("DIV");
  expect(here.querySelector(".ws-note")).toBeNull();
  expect(here.querySelector(".ws-meters")!.textContent).toBe("現在地");
  expect(row("b1:c_w").querySelector("strong")!.textContent).toBe("中央通路・西側");
  expect(row("b1:c_w").querySelector<HTMLElement>("small[lang]")!.lang).toBe("en");
  expect(row("b1:c_w").querySelector(".ws-note")!.textContent).toBe("改札外の分岐");
  expect(row("exit-13").querySelector(".ws-note")!.textContent).toBe("分岐の先・B1階段下まで");
  expect(sheet()!.querySelectorAll("button.ws-stop")).toHaveLength(6);
});

it("starts the chosen walk, closes, and hands focus back to the trigger", () => {
  const go = vi.fn(() => true);
  open("en", cw, go);
  row("west-exit-b1").click();
  expect(go).toHaveBeenCalledTimes(1);
  expect(go).toHaveBeenCalledWith(hall);
  expect(sheet()).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it("stays open when a walk fails to start, so another stop can be chosen", () => {
  const go = vi.fn((s: CentralStop) => s !== x13);
  open("en", cw, go);
  row("exit-13").click();
  const status = sheet()!.querySelector(".ws-status")!;
  expect(sheet()!.open).toBe(true);
  expect(status.getAttribute("role")).toBe("status");
  expect(status.textContent).toBe("Couldn't start the walk to Exit 13. Choose another stop.");
  expect((row("exit-13") as HTMLButtonElement).disabled).toBe(false);
  row("c_g2").click();
  expect(go.mock.calls.map(c => c[0])).toEqual([x13, jr]);
  expect(sheet()).toBeNull();

  open("ja", cw, () => false);
  row("b1:w_w").click();
  expect(text(".ws-status")).toBe("「西口（地下）・西側」への案内を開始できませんでした。別の地点を選んでください。");
});

it("closes from its button or Escape without starting a walk, and keeps keys from the station", () => {
  const go = vi.fn(() => true), heard = vi.fn();
  document.body.addEventListener("keydown", heard);
  open("en", cw, go);
  const modal = sheet()!;
  // The close button comes first, so a native modal puts focus there, not on a walk.
  expect(modal.querySelector("button")).toBe(modal.querySelector(".ws-close"));
  row("c_g2").dispatchEvent(new KeyboardEvent("keydown", { key: "w", bubbles: true }));
  expect(heard).not.toHaveBeenCalled();
  // Escape arrives as the dialog's own `cancel`. The sheet must not block it.
  const cancel = new Event("cancel", { cancelable: true });
  modal.dispatchEvent(cancel);
  expect(cancel.defaultPrevented).toBe(false);
  modal.close();
  expect(sheet()).toBeNull();
  expect(document.activeElement).toBe(trigger);

  trigger.blur();
  open("en", cw, go);
  sheet()!.querySelector<HTMLElement>(".ws-close")!.click();
  expect(sheet()).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(go).not.toHaveBeenCalled();
  document.body.removeEventListener("keydown", heard);

  // A trigger that left the page with its card is not focused.
  open("en", cw, go);
  trigger.remove();
  sheet()!.close();
  expect(document.activeElement).toBe(document.body);
});

it.each(["M25", "TJ01"] as const)("puts the %s sign and the sentence for staff first, with no gate position and no extra action", code => {
  const sign = transferSigns[code];
  open("en", { ...cw, transfer: code });
  const body = sheet()!.querySelector(".ws-body")!;
  const box = body.firstElementChild as HTMLElement;
  expect(box.className).toBe("ws-sign");
  expect(box.dataset.transfer).toBe(code);
  const gate = box.querySelector<HTMLElement>(".ws-gate")!, ask = box.querySelector<HTMLElement>(".ws-ask")!;
  expect([gate.textContent, gate.lang]).toEqual([sign.gate.ja, "ja"]);
  expect([ask.textContent, ask.lang]).toEqual([sign.ask.ja, "ja"]);
  expect([...box.querySelectorAll(".ws-en")].map(e => e.textContent)).toEqual([sign.gate.en, sign.ask.en]);
  expect(box.querySelector(".ws-near")!.textContent).toBe(sign.near.en + " Check the line name on the sign.");
  expect(box.querySelector(".ws-limit")!.textContent)
    .toBe("The gate's position is not verified. Guidance ends on the passage, outside the gates.");
  expect(box.querySelector("a, button, [href], [tabindex]")).toBeNull();
  // The stop itself is still where the visitor stands, and no row leads to a gate.
  expect(row("b1:c_w").getAttribute("aria-current")).toBe("location");
  expect(sheet()!.querySelectorAll("button")).toHaveLength(7);
  sheet()!.close();

  open("ja", { ...cw, transfer: code });
  const ja = sheet()!.querySelector<HTMLElement>(".ws-sign")!;
  expect(ja.querySelector(".ws-gate")!.textContent).toBe(sign.gate.ja);
  expect(ja.querySelector(".ws-ask")!.textContent).toBe(sign.ask.ja);
  expect(ja.querySelector(".ws-en")).toBeNull();
  expect(ja.querySelector(".ws-near")!.textContent).toBe(sign.near.ja + "路線名を確かめてください。");
  expect(ja.querySelector(".ws-limit")!.textContent).toBe("改札口の位置は未確認です。案内は改札外の通路までです。");
});
