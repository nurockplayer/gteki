// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { createWalk } from "../apps/web/tools/station-walk.js";
import { diagnostics } from "../apps/web/tools/station-diagnostics.js";
import { stationWalk } from "./gis/src/station-walk.ts";

const { BufferGeometry, Float32BufferAttribute, Mesh } = createRequire(resolve("apps/web/package.json"))("three");

it("inspects a broken passage separately and walks a generated stair up and down without jumps", () => {
  // Two floors, six steps and a third floor separated by an unsupported gap.
  const sheets = (kind, rectangles) => ({
    kind,
    positions: new Float32Array(rectangles.flatMap(([a, b, y]) => [a, y, -1, a, y, 1, b, y, 1, b, y, -1])),
    indices: new Uint32Array(rectangles.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map(n => n + 4 * i))),
  });
  const parts = [
    sheets("floor", [[-9, -4.3, 0], [-4, 0, 0], [1.8, 6, 1.05]]),
    sheets("fitment", Array.from({ length: 6 }, (_, i) => [.3 * i, .3 * (i + 1), .15 * (i + 1)])),
  ];
  const byKind = Object.fromEntries(parts.map(({ kind, positions, indices }) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setIndex(Array.from(indices));
    return [kind, [new Mesh(geometry)]];
  }));
  const { entry, analysis } = stationWalk(parts);
  expect(analysis.links).toHaveLength(1);
  expect(analysis.reach.breaks.length).toBeGreaterThan(0);
  const root = document.createElement("main");
  root.innerHTML = '<header><details class="sv-facts"></details></header>';
  document.body.append(root);
  const head = root.querySelector("header");
  const walk = createWalk({ root, byKind, station: { walk: entry, analysis }, paint() {}, onExit() {} });
  const focus = vi.fn();
  diagnostics({ analysis, head, ui: root, focus, reset() {}, tryFlight: link => {
    expect(walk.enter(link)).toBe(true);
    walk.resize(800, 600);
  } });
  const select = head.querySelector("select"), preview = head.querySelector("section>button");
  const choose = i => { select.selectedIndex = i; select.dispatchEvent(new Event("change")); };
  choose(2);
  expect(preview.hidden).toBe(true);
  const gap = analysis.reach.breaks[0];
  expect(focus).toHaveBeenCalledWith(gap.a, gap.b);
  expect(head.querySelector("section small").textContent).toContain(`未接続区画 #1（${gap.targetSamples} 点）`);
  choose(0);
  expect(preview.hidden).toBe(false);
  let pending, time = 0;
  vi.stubGlobal("requestAnimationFrame", frame => { pending = frame; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { pending = null; });
  try {
    preview.click();
    const foot = () => JSON.parse(document.body.dataset.foot);
    const stairs = root.querySelector(".sv-stairs");
    const { low, high } = analysis.links[0];
    expect(foot()).toEqual(low);
    for (const to of [high, low]) {
      expect(stairs.hidden).toBe(false);
      stairs.click();
      for (let n = 0; n < 240; n++) {
        const last = foot();
        const frame = pending;
        pending = null;
        if (!frame) break;
        frame(time += 16);
        expect(Math.hypot(...foot().map((v, i) => v - last[i]))).toBeLessThan(.04);
      }
      expect(foot()).toEqual(to);
    }
  } finally {
    root.querySelector(".sv-exit").click();
    vi.unstubAllGlobals();
    root.remove();
  }
  expect(document.body.dataset.foot).toBeUndefined();
});
