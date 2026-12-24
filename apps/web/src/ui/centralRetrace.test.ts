// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { centralRetrace } from "./centralRetrace.ts";

const text = (el: HTMLElement, name: string) => el.querySelector(".central-retrace-" + name)!.textContent;
const left = (el: HTMLElement) => el.querySelector<HTMLElement>(".central-retrace-left")!;

it("starts hidden and stays a plain, silent row", () => {
  const { el, update } = centralRetrace();
  expect(el.className).toBe("central-retrace");
  expect(el.hidden).toBe(true);
  update(null, 12, "en");
  expect(el.hidden).toBe(true);
  update("off", 12, "en");
  expect(el.hidden).toBe(false);
  expect(el.querySelector("button, a, input, [tabindex], [role], [aria-live], h1, h2, h3, h4")).toBeNull();
  expect(el.matches("[tabindex], [role], [aria-live]")).toBe(false);
  const art = el.querySelector("svg")!;
  expect(art.getAttribute("aria-hidden")).toBe("true");
  // Footprints only: nothing in the drawing can read as a bearing or a label.
  expect(art.querySelectorAll(".central-retrace-step")).toHaveLength(4);
  expect(art.querySelector("marker, polyline, text, title")).toBeNull();
  update(null, 12, "en");
  expect(el.hidden).toBe(true);
});

it("counts whole metres along the footsteps while off the route, returning and paused", () => {
  const { el, update } = centralRetrace();
  update("off", 11.2, "en");
  expect(el.dataset.mode).toBe("off");
  expect(text(el, "caption")).toBe("Your footsteps lead back to the route.");
  expect(left(el).hidden).toBe(false);
  expect(left(el).textContent).toBe("12 mto retrace");
  update("return", 7, "en");
  expect(el.dataset.mode).toBe("return");
  expect(text(el, "caption")).toBe("The guide is retracing your footsteps.");
  expect(text(el, "left strong")).toBe("7 m");
  update("paused", 6.01, "ja");
  expect(el.dataset.mode).toBe("paused");
  expect(text(el, "caption")).toBe("足あとをたどる途中で一時停止中です。");
  expect(left(el).textContent).toBe("7 m戻る距離");
  update("off", 3, "ja");
  expect(text(el, "caption")).toBe("足あとをたどるとルートに戻れます。");
  update("return", 3, "ja");
  expect(text(el, "caption")).toBe("ガイドが足あとをたどっています。");
  // Nothing left to retrace is not shown as "0 m".
  for (const none of [0, -2, NaN, Infinity]) {
    update("return", none, "en");
    expect(left(el).hidden).toBe(true);
  }
  update("return", .4, "en");
  expect(left(el).hidden).toBe(false);
  expect(text(el, "left strong")).toBe("1 m");
});

it("shows no distance when walking away from the destination", () => {
  const { el, update } = centralRetrace();
  update("return", 9, "en");
  update("away", 9, "en");
  expect(el.hidden).toBe(false);
  expect(el.dataset.mode).toBe("away");
  expect(left(el).hidden).toBe(true);
  expect(text(el, "caption")).toBe("This way leads away from your destination.");
  expect(text(el, "caption")).not.toMatch(/\d/);
  update("away", 9, "ja");
  expect(text(el, "caption")).toBe("この方向は目的地から離れていきます。");
  expect(left(el).hidden).toBe(true);
});

it("writes nothing on a repeated update and only the changed text otherwise", () => {
  const { el, update } = centralRetrace();
  const nodes = [...el.querySelectorAll("*")];
  const writes = new MutationObserver(() => {});
  writes.observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
  update(null, 5, "en");
  expect(writes.takeRecords()).toHaveLength(0);
  update("return", 12, "en");
  expect(writes.takeRecords().length).toBeGreaterThan(0);
  update("return", 12, "en");
  update("return", 11.3, "en");
  expect(writes.takeRecords()).toHaveLength(0);
  // One metre fewer rewrites the number and nothing else.
  update("return", 10.9, "en");
  const records = writes.takeRecords();
  expect(records.length).toBeGreaterThan(0);
  expect(records.every(r => r.target === el.querySelector(".central-retrace-left strong"))).toBe(true);
  // Away ignores the distance altogether.
  update("away", 10, "en");
  writes.takeRecords();
  update("away", 3, "en");
  update("away", 40, "en");
  expect(writes.takeRecords()).toHaveLength(0);
  update(null, 0, "en");
  update("off", 4, "ja");
  const after = [...el.querySelectorAll("*")];
  expect(after).toHaveLength(nodes.length);
  expect(after.every((node, i) => node === nodes[i])).toBe(true);
  writes.disconnect();
});
