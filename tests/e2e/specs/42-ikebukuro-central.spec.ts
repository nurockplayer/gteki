// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, test } from "@playwright/test";
import { hooks, watch } from "../lib/gteki.ts";

test.use({ trace: "off", video: "off" });

test("ikebukuro: Central 2 to the Yamanote platform and back, then a store @phone", async ({ page }, info) => {
  const diagnostics = watch(page);
  await page.goto("/?station=ikebukuro&next=1&lang=en");
  const open = page.locator(".central-open"), choose = page.locator(".central-picker");
  await expect(open).toBeVisible({ timeout: 150_000 });
  await expect(page.locator(".boot-card")).toBeHidden({ timeout: 90_000 });
  const origin = await hooks.avatar(page);
  expect(origin).toMatchObject({ x: -14, y: 70.2 });
  // The same fixed 60 Hz simulation used by QA. No seeks or avatar placement.
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  await open.click();
  await expect(choose.locator("[data-line]")).toHaveCount(8);
  await choose.getByRole("button", { name: "Exits" }).click();
  await expect(choose.locator(".cp-exit")).toHaveCount(57);
  await expect(choose.locator(".cp-exit[data-stop]")).toHaveCount(26);
  const exitNumber = choose.locator(".cp-exit-find");
  await exitNumber.fill("Ｃ４");
  await expect(choose.locator(".cp-unavailable")).toContainText("Location unverified");
  await expect(choose.locator("[data-stop]")).toHaveCount(0);
  await exitNumber.fill("出口２６");
  await expect(choose.locator('[data-stop="exit-26"]')).toContainText("Top of stairs");
  await exitNumber.fill("３５番");
  await expect(choose.locator('[data-stop="exit-35"]')).toContainText("Top of stairs");
  await exitNumber.fill("27番出口");
  await expect(choose.locator('[data-stop="exit-27"]')).toContainText("Top of stairs");
  await exitNumber.fill("13號出口");
  await expect(choose.locator('[data-stop="exit-13"]')).toContainText("B1 stair foot only");
  await exitNumber.press("Escape");
  await expect(choose.locator(".cp-exit")).toHaveCount(57);
  await page.screenshot({ path: info.outputPath("central-exits.png"), timeout: 60_000 });
  await choose.locator('[data-stop="exit-13"]').click();
  const action = page.locator(".exit35-action");
  const follow = async (target: string) => {
    for (let i = 0; i < 10 && await action.textContent() !== target; i++) await hooks.simulate(page, 10);
    await expect(action).toHaveText(target);
  };
  await follow("Return to Central 2");
  await expect(page.locator(".exit35-cue")).toContainText("B1 · At the foot of the stairs");
  expect(await hooks.avatar(page)).toMatchObject({ x: -139.5, y: 129.5 });
  await action.click();
  await follow("Go again");
  const fromExit = await hooks.avatar(page);
  expect(Math.hypot(fromExit.x-origin.x, fromExit.y-origin.y, fromExit.z-origin.z)).toBeLessThan(.1);
  await page.locator(".exit35-more").click();
  await choose.locator('[data-line="M25"] summary').click();
  await expect(choose.locator('[data-line="M25"] .cp-go')).toHaveCount(0);
  const signs = choose.locator('[data-line="M25"] .cp-signs');
  await expect(signs.locator("li")).toHaveCount(3);
  await expect(signs).toContainText("中央通路西改札");
  await expect(signs).toContainText("Central Passage · West Gate");
  await expect(choose.locator(".cp-signs :is(a,button,[data-stop])")).toHaveCount(0);
  await choose.locator('[data-line="M25"] .cp-atlas').click();
  await expect(page.locator('.platform-view canvas[data-rendered="M25"]')).toBeVisible();
  // renderer.render submits work. Capture the composited frame before closing
  // its WebGL context, especially on the software renderer used in CI.
  await page.screenshot({ path: info.outputPath("M25-platform.png"), timeout: 60_000 });
  // Observe after the room's own handler, before a deferred native close can
  // mask a missing synchronous dismissal. The Back click bubbles to the room.
  const dismissal = await page.locator(".platform-room").evaluateHandle((room, event) => {
    const result = { detached: false };
    room.addEventListener(event, () => { result.detached = !room.isConnected; }, { once: true });
    return result;
  }, info.project.use.isMobile ? "click" : "cancel");
  if (info.project.use.isMobile) await page.locator(".platform-room header button").click();
  else await page.keyboard.press("Escape");
  await expect(page.locator(".platform-room")).toHaveCount(0);
  expect(await dismissal.jsonValue()).toEqual({ detached: true });
  await dismissal.dispose();
  expect(await hooks.avatar(page)).toEqual(fromExit);
  await choose.locator('[data-line="JY13"] summary').click();
  await choose.locator('[data-stop="jr-platform-6"]').click();
  await expect(page.locator(".exit35-note")).toContainText("Ticket required");
  const advance = async (target: string) => {
    const cues: string[] = [];
    for (let i = 0; i < 10 && await action.textContent() !== target; i++) {
      await hooks.simulate(page, 6);
      cues.push(await page.locator(".exit35-cue").innerText());
    }
    const returning = target === "Go again";
    expect(cues).toContain(returning ? "Take the stairs down ↓" : "Take the stairs up ↑");
    expect(cues).not.toContain(returning ? "Take the stairs up ↑" : "Take the stairs down ↓");
    await expect(action).toHaveText(target);
  };
  await advance("Return to Central 2");
  const platform = await hooks.avatar(page);
  expect(platform.z).toBeCloseTo(32.21, 1);
  await action.click();
  await advance("Go again");
  const returned = await hooks.avatar(page);
  expect(Math.hypot(returned.x-origin.x, returned.y-origin.y, returned.z-origin.z)).toBeLessThan(.1);
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Shopping" }).click();
  await expect(choose.locator("[data-store]")).toHaveCount(6);
  const search = choose.locator(".cp-find");
  await search.fill("Timberland");
  await expect(choose.locator(".cp-hit").filter({ hasText: "Dir. no. 001" })).toHaveCount(1);
  await search.dispatchEvent("keydown", { key: "Escape", isComposing: true });
  await expect(search).toHaveValue("Timberland");
  await search.press("Escape");
  await expect(choose.locator("[data-store]")).toHaveCount(6);
  await search.fill("ＳｔａｒＢｕｃｋｓ");
  await expect(choose.locator(".cp-hit")).toHaveCount(3);
  await search.fill("無印良品");
  await expect(choose.locator(".cp-listing").filter({ hasText: "Annex 1F" }).locator(".cp-directions")).toHaveCount(0);
  await choose.locator(".cp-hit").filter({ hasText: "Annex 1F" }).click();
  await expect(page.locator(".atlas-store")).toHaveValue("seibu-ikebukuro");
  await expect(page.locator(".atlas-chip.active")).toContainText("Annex 1F");
  await expect(page.locator(".atlas-tenant.is-hit")).toContainText("MUJI");
  await expect(page.locator(".atlas-inside")).toBeDisabled();
  await page.locator(".atlas-close").click();
  expect(await hooks.avatar(page)).toEqual(returned);
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Shopping" }).click();
  const viewport = page.viewportSize()!;
  await page.setViewportSize(viewport.width < 720 ? { width: 667, height: 375 } : { width: 844, height: 390 });
  await search.fill("DIOR BEAUTY");
  await expect(choose.locator(".cp-directions")).toHaveCount(0);
  await choose.locator(".cp-hit").click();
  const marked = page.locator(".atlas-tenant.is-hit");
  await expect(marked).toContainText("DIOR BEAUTY");
  await expect(page.locator(".atlas-chip.active")).toContainText("3F");
  await expect(page.locator(".atlas-inside")).toBeEnabled();
  await expect.poll(() => marked.evaluate(el => {
    const row = el.getBoundingClientRect();
    const head = document.querySelector(".atlas-floor-head")!.getBoundingClientRect();
    const list = document.querySelector(".atlas-body")!.getBoundingClientRect();
    const pane = document.querySelector(".atlas-details")!.getBoundingClientRect();
    const exposed = (node: Element) => {
      const r = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    };
    return row.top >= Math.max(head.bottom, pane.top, 0) && row.bottom <= Math.min(list.bottom, pane.bottom, innerHeight)
      && exposed(el) && exposed(document.querySelector(".atlas-close")!) && exposed(document.querySelector(".atlas-chip.active")!);
  })).toBe(true);
  await page.locator(".atlas-close").click();
  // The Entrances card is available on a mapped floor, unlike the exhibit
  // above. Back must keep the hit and put focus on a reachable control.
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Shopping" }).click();
  await search.fill("Timberland");
  await choose.locator(".cp-hit").click();
  await expect(marked).toContainText("Timberland");
  const access = page.locator(".atlas-access");
  await access.click();
  await expect(page.locator(".atlas-access-close")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(access).toBeFocused();
  await expect(access).toBeInViewport({ ratio: .95 });
  await expect(marked).toContainText("Timberland");
  await page.locator(".atlas-close").click();
  await page.setViewportSize(viewport);
  expect(await hooks.avatar(page)).toEqual(returned);
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Shopping" }).click();
  const esola = choose.locator('[data-store="esola-ikebukuro"]');
  await esola.locator("summary").click();
  await expect(esola.locator('[data-stop="exit-4"]')).toContainText("B1 stair foot");
  await expect(esola.locator('[data-stop="exit-15"]')).toHaveCount(0);
  await esola.locator(".cp-atlas").click();
  await expect(page.locator(".atlas-store")).toHaveValue("esola-ikebukuro");
  await page.locator(".atlas-close").click();
  await expect(page.locator(".exit35-more")).toBeVisible();
  expect(await hooks.avatar(page)).toEqual(returned);
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Shopping" }).click();
  await search.fill("Timberland");
  await choose.locator(".cp-directions summary").click();
  await expect(choose.locator(".cp-directions")).toContainText("Guidance ends at the exit or gate");
  await page.screenshot({ path: info.outputPath("central-shopping.png"), timeout: 60_000 });
  await choose.locator('[data-stop="exit-4"]').click();
  await expect(page.locator(".exit35-label")).toContainText("B1 stair foot");
  await expect(page.locator(".exit35-note")).not.toContainText("Ticket required");
  await follow("Return to Central 2");
  const stairFoot = await hooks.avatar(page);
  expect(stairFoot).toMatchObject({ x: -121, y: -42.5 });
  await page.locator(".exit35-more").click();
  await expect(page.locator(".atlas-store")).toHaveValue("esola-ikebukuro");
  await expect(marked).toContainText("Timberland");
  await page.locator(".atlas-close").click();
  await expect(action).toHaveText("Return to Central 2");
  expect(await hooks.avatar(page)).toEqual(stairFoot);
  await action.click();
  await follow("Go again");
  const finish = await hooks.avatar(page);
  expect(Math.hypot(finish.x-origin.x, finish.y-origin.y, finish.z-origin.z)).toBeLessThan(.1);
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Exits" }).click();
  await choose.locator('[data-stop="exit-26"]').click();
  // Check free-walk ground and body clearance separately from guided motion.
  // This passes the PARCO partition, both stair joints and the last tread.
  const sweep = () => page.evaluate(() => {
    const scene = (window as any).__gteki.scanProbe().explorer;
    const points = scene.guide.pts.map((p: { x: number; y: number; z: number }) => ({ x: p.x, y: -p.z, z: p.y }));
    return scene.previewWalkLeg(points[0], points.slice(1))?.at(-1)?.z ?? null;
  });
  expect(await sweep()).toBeCloseTo(32.246, 2);
  await follow("Return to Central 2");
  await expect(page.locator(".exit35-cue")).toContainText("Top of the stairs");
  expect((await hooks.avatar(page)).z).toBeCloseTo(32.246, 2);
  await page.screenshot({ path: info.outputPath("exit-26.png"), timeout: 60_000 });
  await action.click();
  expect(await sweep()).toBeCloseTo(origin.z, 2);
  await follow("Go again");
  const back = await hooks.avatar(page);
  expect(Math.hypot(back.x-origin.x, back.y-origin.y, back.z-origin.z)).toBeLessThan(.1);
  expect(diagnostics.pageErrors).toEqual([]);
});
