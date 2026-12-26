// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// #2362: a visitor who walks freely through the JR Central 2 gates is told that a ticket is needed, and is not stopped.
import fs from "node:fs";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { hooks, PROBE_SCRIPT, settleFrames, shotPath } from "../lib/gteki.ts";

test.use({ trace: "off", video: "off" });

/** One drawn frame, read back so that a slow software renderer has finished it. */
async function shot(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => {
    const gl = [...document.querySelectorAll("canvas")].map((c) => c.getContext("webgl2")).find(Boolean);
    gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  });
  const cdp = await page.context().newCDPSession(page);
  const png = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  await cdp.detach();
  fs.writeFileSync(shotPath(info, name), Buffer.from(png.data, "base64"));
}

test("ikebukuro: walking freely through JR Central 2 says a ticket is needed @phone", async ({ page }, info) => {
  test.setTimeout(480_000); // Desktop takes 3.1-4.8 min on the CI runners (2026-12-25 JST).
  await page.setViewportSize(info.project.name.startsWith("phone") ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await page.addInitScript(PROBE_SCRIPT);
  await page.goto("/?station=ikebukuro&next=1&lang=en");
  await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { timeout: 120_000, polling: 250 });
  await expect(page.locator(".boot-card")).toBeHidden({ timeout: 90_000 });
  await settleFrames(page, "gate notice");
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  const start = await hooks.avatar(page);
  expect(start).toMatchObject({ x: -14, y: 70.2 });

  // The message stays 4.5 s, which a slow runner can use up between two calls: read everything at once.
  const readNotice = () => page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".toast.show");
    if (!el?.textContent!.includes("JR gates · Ticket required")) return null;
    const g = (window as any).__gteki, cat = g.projectEnu([g.avatar()])[0], r = el.getBoundingClientRect();
    return {
      onScreen: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      coversCat: cat.x > r.left && cat.x < r.right && cat.y > r.top && cat.y < r.bottom,
    };
  });
  // Hold W in short steps, as far as the foot of the platform stair.
  const steps: { y: number; said: boolean }[] = [];
  for (let i = 0; i < 60 && (steps.at(-1)?.y ?? 0) < 81; i++) {
    const at = await hooks.simulate(page, 0.2, ["KeyW"]), notice = await readNotice();
    if (notice && !steps.some((s) => s.said)) {
      expect(notice).toEqual({ onScreen: true, coversCat: false });
      await page.waitForTimeout(250); // It fades in.
      await shot(page, info, "gate-notice.png");
    }
    steps.push({ y: at.y, said: notice !== null });
  }
  const first = steps.findIndex((s) => s.said);
  expect(first, JSON.stringify(steps)).toBeGreaterThan(0);
  expect(steps[first]!.y).toBeGreaterThan(77.5);
  expect(steps[first]!.y).toBeLessThan(80);
  // The gate does not hold the visitor up: every step goes on at the same pace.
  expect(steps.at(-1)!.y).toBeGreaterThanOrEqual(81);
  const pace = steps.slice(1).map((s, i) => s.y - steps[i]!.y), cruise = pace[Math.max(0, first - 3)]!;
  expect(pace[first - 1]!).toBeGreaterThan(cruise * 0.9);
  expect(pace[first]!).toBeGreaterThan(cruise * 0.9);
});
