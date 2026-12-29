// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// #2365: a route chosen through "Search & route" in the walk view could not be started. Its sheet was invisible.
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { chooseBySearch, heldShot, hooks, installBootFrameProbe, PROBE_SCRIPT, settleFrames, waitBootLift } from "../lib/gteki.ts";

test.use({ trace: "off", video: "off" });

async function openWalkSearch(page: Page, info: TestInfo, query: string) {
  test.setTimeout(300_000);
  await page.setViewportSize(info.project.name.startsWith("phone") ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await installBootFrameProbe(page);
  await page.addInitScript(PROBE_SCRIPT);
  await page.goto(query);
  await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { timeout: 120_000, polling: 250 });
  await waitBootLift(page, info);
  await settleFrames(page, "search route");
  await page.locator(".cold-open-search").click({ timeout: 60_000 });
  await expect(page.locator(".panel")).toBeVisible();
  expect(await hooks.mode(page)).toBe("walk");
  // On CI's software WebGL the desktop scene draws so slowly that clicks and screenshots time out. Draw on demand.
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
}

/** The visitor can read the route and press all of it: visible, inside the screen and nothing on top. */
async function expectRouteSheet(page: Page, guide: string, walk: string) {
  const sheet = page.locator(".sheet");
  await expect(sheet).toHaveCSS("opacity", "1");
  await expect(sheet.locator(".card.route")).toContainText(/\d+ ?m/);
  for (const name of [guide, walk]) {
    const button = sheet.getByRole("button", { name, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await button.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), `${name} is not covered`).toBe(true);
  }
}

async function expectSheetGone(page: Page) {
  await expect(page.locator(".sheet")).toHaveCSS("opacity", "0");
  await expect(page.locator(".sheet")).toHaveCSS("pointer-events", "none");
  await expect(page.locator(".panel")).toBeHidden();
}

const hudSizes = (page: Page) => page.locator(".hud-row > button:visible").evaluateAll((els) =>
  els.map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));

test("search route: guide to Yamanote platform 6 from the walk view @phone", async ({ page }, info) => {
  await openWalkSearch(page, info, "/?station=ikebukuro&next=1&lang=en");
  const phone = info.project.name.startsWith("phone");
  const before = await hudSizes(page);
  await chooseBySearch(page, "to", "Platform 6", "Yamanote Line platform 6");
  await page.locator(".chips .chip", { hasText: "Current avatar position (virtual)" }).click({ timeout: 60_000 });
  await expectRouteSheet(page, "Start guide", "Walk freely");
  await expect(page.locator(".sheet")).toContainText("Passes a ticket gate");
  if (!phone) {
    expect(before.length).toBeGreaterThan(0);
    expect(await hudSizes(page)).toEqual(before);
  }
  await heldShot(page, info, "search-route-en-sheet.png");
  // #2381: an expanded planner must leave both actions reachable, including just above 480px.
  const options = page.locator(".panel .more");
  await options.click({ timeout: 60_000 });
  await expect(options).toHaveAttribute("aria-expanded", "true");
  await expectRouteSheet(page, "Start guide", "Walk freely");
  if (!phone) {
    const original = page.viewportSize()!;
    const map = page.locator(".minimap");
    const controls = page.locator(".hud-row > button:visible");
    await expect(map).toBeVisible();
    // #2717: the map steps aside and the walk controls wrap beside the open sheet.
    for (const viewport of [{ width: 960, height: 500 }, { width: 721, height: 481 }]) {
      await page.setViewportSize(viewport);
      await expectRouteSheet(page, "Start guide", "Walk freely");
      await expect(map).toBeHidden();
      await expect(controls).toHaveCount(before.length);
      for (const button of await controls.all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
        await button.click({ trial: true });
      }
    }
    await page.setViewportSize(original);
    await expect(map).toBeVisible();
  }
  await page.locator(".sheet").getByRole("button", { name: "Start guide", exact: true }).click({ timeout: 60_000 });
  await expect.poll(() => hooks.mode(page)).toBe("guide");
  await expectSheetGone(page);
  const start = await hooks.avatar(page);
  const now = await hooks.simulate(page, 4);
  expect(Math.hypot(now.x - start.x, now.y - start.y)).toBeGreaterThan(1);
  await heldShot(page, info, "search-route-en-guide.png");
});

test("search route: JY13 and a free walk in Japanese @phone", async ({ page }, info) => {
  await openWalkSearch(page, info, "/?station=ikebukuro&next=1&lang=ja");
  await chooseBySearch(page, "to", "JY13", /山手線.*6番線/);
  await page.locator(".chips .chip", { hasText: "現在のアバター位置（仮想）" }).click({ timeout: 60_000 });
  await expectRouteSheet(page, "ガイド開始", "自由に歩く");
  await heldShot(page, info, "search-route-ja-sheet.png");
  const desktop = !info.project.name.startsWith("phone");
  const original = page.viewportSize()!;
  if (desktop) {
    await page.setViewportSize({ width: 960, height: 500 });
    await expectRouteSheet(page, "ガイド開始", "自由に歩く");
    await expect(page.locator(".minimap")).toBeHidden();
  }
  await page.locator(".sheet").getByRole("button", { name: "自由に歩く", exact: true }).click({ timeout: 60_000 });
  await expectSheetGone(page);
  expect(await hooks.mode(page)).toBe("walk");
  expect(await hooks.route(page)).not.toBeNull(); // The line stays drawn for the free walk.
  if (desktop) {
    await expect(page.locator(".minimap")).toBeVisible();
    await page.setViewportSize(original);
  }
  await heldShot(page, info, "search-route-ja-walk.png");
});

for (const [name, url, to] of [
  ["the default Ikebukuro view", "/?station=ikebukuro&lang=en", true],
  ["Shinjuku", "/?station=shinjuku&lang=en", false], // Opens with its first route already chosen.
] as const) test(`search route: guide in ${name}`, async ({ page }, info) => {
  await openWalkSearch(page, info, url);
  if (to) {
    await chooseBySearch(page, "to", "35", /^Exit 35$/);
    await page.locator(".chips .chip", { hasText: "Current avatar position (virtual)" }).click({ timeout: 60_000 });
  }
  await expectRouteSheet(page, "Start guide", "Walk freely");
  await heldShot(page, info, `search-route-${to ? "default" : "shinjuku"}.png`);
  await page.locator(".sheet").getByRole("button", { name: "Start guide", exact: true }).click({ timeout: 60_000 });
  await expect.poll(() => hooks.mode(page)).toBe("guide");
  await expectSheetGone(page);
});

for (const [name, url] of [
  ["Lumine Est", "/?station=shinjuku&from=poi:exit:1&to=shop-sjk-lumineest"],
  ["Sunshine City", "/?station=ikebukuro&from=exit-35&to=landmark-sunshine-city"],
] as const) test(`preview walk to ${name}: its button reads on one line`, async ({ page }, info) => {
  test.setTimeout(300_000);
  await page.setViewportSize(info.project.name.startsWith("phone") ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await page.goto(url);
  await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { timeout: 120_000, polling: 250 });
  const button = page.locator(".preview-walk button");
  await expect(button).toBeAttached({ timeout: 60_000 });
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  const box = await button.evaluate((el) => ({ width: el.offsetWidth, height: el.offsetHeight }));
  expect(box.width).toBeGreaterThan(150);
  expect(box.height).toBeLessThan(60);
});
