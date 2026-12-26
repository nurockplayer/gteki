// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, test, type Locator, type Page } from "@playwright/test";
import { hooks, watch } from "../lib/gteki.ts";

test.use({ trace: "off", video: "off" });

async function startAtCentral2(page: Page, tier?: "high" | "low", entry: "picker" | "guide" | "search" = "picker") {
  // Both extended street journeys have reached their last leg at the four-minute
  // limit on desktop SwiftShader. Their walking budgets and 60 Hz cadence stay fixed.
  if (process.env.CI && tier === "high" && entry === "guide") test.setTimeout(300_000);
  const diagnostics = watch(page);
  // The CI desktop screen is 960 × 600, which otherwise picks the phone
  // renderer. Keep that small drawing buffer but exercise the desktop assets.
  if (tier === "high") await page.addInitScript(() => {
    Object.defineProperty(screen, "width", { get: () => 1280 });
    Object.defineProperty(screen, "height", { get: () => 720 });
  });
  await page.goto("/?station=ikebukuro&next=1&lang=en&qaSceneQuery=1");
  const open = page.locator(".central-open"), choose = page.locator(".central-picker");
  await expect(open).toBeVisible({ timeout: 150_000 });
  await expect(page.locator(".boot-card")).toBeHidden({ timeout: 90_000 });
  if (tier) expect(await hooks.quality(page)).toBe(tier);
  const origin = await hooks.avatar(page);
  expect(origin).toMatchObject({ x: -14, y: 70.2 });
  // The same fixed 60 Hz simulation used by QA. No seeks or avatar placement.
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  // On software WebGL the first station draw can outlast the default 15 s
  // action limit after the boot card closes. Still require a real, stable click.
  if (entry === "guide") await page.getByRole("button", { name: "Guide to Exit 35" }).click({ timeout: 60_000 });
  else if (entry === "search") {
    await page.locator(".cold-open-search").click();
    await page.locator("#gteki-to").fill("Marunouchi");
    await expect(page.locator('.result[data-poi="metro-m-central-west-gate"]')).toHaveClass(/disabled/);
    await page.locator('.result[data-poi="metro-m-central-west-gate"]').click();
    await expect(choose.locator(".ct-ask")).toContainText("丸ノ内線の中央通路西改札");
    await expect(choose.locator(".ct-ends")).toContainText("does not reach the gate");
    await expect(choose.locator(".cp-train-find input")).toHaveValue("M25");
    expect(await hooks.avatar(page)).toEqual(origin);
  } else {
    // On desktop SwiftShader the first paint can take longer than the action timeout.
    // Let it finish before Playwright waits for two stable frames for the picker click.
    if (process.env.CI && tier === "high") {
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    }
    await open.click();
  }
  return { diagnostics, choose, origin, action: page.locator(".exit35-action") };
}

test("ikebukuro: Central 2 to the Yamanote platform and back, then a store @phone", async ({ page }, info) => {
  const { diagnostics, choose, origin, action } = await startAtCentral2(page);
  await expect(choose.locator("[data-line]")).toHaveCount(8);
  await choose.getByRole("button", { name: "Facilities" }).click();
  await expect(choose.locator('.cs [data-type="toilet"] .cs-number')).toHaveText("24");
  await choose.locator(".cs-input").fill("lost property");
  await expect(choose.locator(".cs-item")).toHaveCount(1);
  await expect(choose.locator("[data-stop]")).toHaveCount(0);
  expect(await hooks.avatar(page)).toEqual(origin);
  await choose.getByRole("button", { name: "B1 halls" }).click();
  const westIds = ["b1:n_west", "b1:c_w", "b1:w_cj", "b1:w_13j", "b1:w_w"];
  for (const id of westIds) await expect(choose.locator(`.cp-hall[data-stop="${id}"]`)).toHaveCount(1);
  await expect(choose.locator(".cp-hall[data-stop]" + westIds.map(id => `:not([data-stop="${id}"])`).join(""))).toHaveCount(24);
  await expect(choose.locator(".cp-hall[data-stop]")).toHaveCount(29);
  const passage = choose.locator(".cp-passage-find");
  await passage.fill("あっぷる");
  await expect(choose.locator(".cp-hall")).toHaveCount(1);
  await expect(choose.locator('[data-stop="b1:n_west"]')).toContainText("North Passage end");
  await passage.fill("おれんじ");
  await expect(choose.locator(".cp-hall")).toHaveCount(2);
  await expect(choose.locator('[data-stop="b1:or_s"]')).toContainText("South Passage end");
  await passage.fill("35番出口");
  await expect(choose.locator(".cp-hall")).toHaveCount(1);
  await expect(choose.locator('[data-stop="b1:e_low"]')).toContainText("34 / 35");
  await passage.press("Escape");
  await expect(choose.locator('[data-stop="west-exit-south-b1"]')).toContainText("西口（南）（地下）");
  await expect(choose.locator(".cp-count")).toContainText("Outside the ticket gates");
  expect(await choose.locator(".cp-tabs").evaluate(tabs => tabs.scrollWidth <= tabs.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("central-halls.png"), timeout: 60_000 });
  await choose.locator('[data-stop="central-passage"]').click();
  await hooks.simulate(page, 6);
  await expect(page.locator(".exit35-cue")).toHaveText("Arrived on B1 · 中央通路");
  expect(await hooks.avatar(page)).toMatchObject({ x: -25, y: 70 });
  await page.locator(".exit35-action").click();
  await hooks.simulate(page, 6);
  await expect(page.locator(".exit35-action")).toHaveText("Go again");
  expect(await hooks.avatar(page)).toMatchObject({ x: -14, y: 70.2 });
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Exits" }).click();
  await expect(choose.locator(".cp-exit")).toHaveCount(57);
  await expect(choose.locator(".cp-exit[data-stop]")).toHaveCount(26);
  // A route on the graph alone cannot certify the PARCO wall and six final
  // flights. Check ground, walls and body clearance on the loaded scene.
  for (const code of [25, 26, 27, 28, 32, 33]) {
    const id = "exit-" + code;
    await expect(choose.locator(`[data-stop="${id}"]`)).toHaveCount(1);
    const clear = await page.evaluate(id => {
      const probe = (window as any).__gteki.scanProbe();
      return [false, true].map(back => {
        const path = probe.centralExitPath(id, back);
        if (!path?.length) return false;
        const end = probe.explorer.previewWalkLeg(path[0], path.slice(1))?.at(-1);
        return !!end && Math.abs(end.z - path.at(-1).z) < .18;
      });
    }, id);
    expect(clear, id).toEqual([true, true]);
  }
  const exitNumber = choose.locator(".cp-exit-find");
  await exitNumber.fill("Ｃ４");
  await expect(choose.locator(".cp-unavailable")).toContainText("Location unverified");
  await expect(choose.locator("[data-stop]")).toHaveCount(0);
  await exitNumber.fill("出口２６");
  await expect(choose.locator('[data-stop="exit-26"]')).toContainText("Top of stairs");
  await exitNumber.fill("３５番");
  await expect(choose.locator('[data-stop="exit-35"]')).toContainText("Top of stairs");
  await expect(choose.locator('[data-stop="b1:e_low"]')).toContainText("Junction for Exits 34 / 35");
  await exitNumber.fill("27番出口");
  await expect(choose.locator('[data-stop="exit-27"]')).toContainText("Top of stairs");
  await exitNumber.fill("13號出口");
  await expect(choose.locator('[data-stop="exit-13"]')).toContainText("B1 stair foot only");
  await exitNumber.press("Escape");
  await expect(choose.locator(".cp-exit")).toHaveCount(57);
  await page.screenshot({ path: info.outputPath("central-exits.png"), timeout: 60_000 });
  await choose.locator('[data-stop="exit-13"]').click();
  const follow = async (target: string, exit: 4 | 13 | 26) => {
    // Keep the original Exit 4 limit. The new 26 journey also descends
    // and climbs the north-east stair before the final flight.
    const [calls, seconds] = exit === 26 ? [10, 10] : [12, 6];
    for (let i = 0; i < calls && await action.textContent() !== target; i++) await hooks.simulate(page, seconds);
    await expect(action).toHaveText(target);
  };
  await follow("Return to Central 2", 13);
  await expect(page.locator(".exit35-cue")).toContainText("B1 · At the foot of the stairs");
  expect(await hooks.avatar(page)).toMatchObject({ x: -139.5, y: 129.5 });
  await action.click();
  await follow("Go again", 13);
  const fromExit = await hooks.avatar(page);
  expect(Math.hypot(fromExit.x-origin.x, fromExit.y-origin.y, fromExit.z-origin.z)).toBeLessThan(.1);
  await page.locator(".exit35-more").click();
  await choose.locator('[data-line="M25"] summary').click();
  await expect(choose.locator('[data-line="M25"] .cp-go:not([data-stop="b1:c_w"])')).toHaveCount(0);
  await expect(choose.locator('[data-line="M25"] .cp-go')).toHaveAttribute("data-stop", "b1:c_w");
  const signs = choose.locator('[data-line="M25"] .cp-signs');
  await expect(signs.locator("li")).toHaveCount(3);
  await expect(signs).toContainText("中央通路西改札");
  await expect(signs).toContainText("Central Passage · West Gate");
  await expect(choose.locator(".cp-signs :is(a,button,[data-stop])")).toHaveCount(0);
  await choose.locator('[data-line="M25"] .cp-atlas').click();
  await expect(page.locator('.platform-view canvas[data-rendered="M25"]')).toBeVisible();
  const motion = page.locator(".platform-motion");
  const previous = await motion.getAttribute("aria-label");
  await motion.click();
  await expect(motion).not.toHaveAttribute("aria-label", previous!);
  await motion.click();
  await expect(motion).toHaveAttribute("aria-label", previous!);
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
  await search.fill("s");
  await expect(choose.locator('[data-stop="exit-36"]')).toHaveCount(1);
  await choose.locator(".cp-more").click();
  await expect(choose.locator(".cp-hit").nth(20)).toBeFocused();
  await search.fill("Timberland");
  await expect(choose.locator(".cp-hit").filter({ hasText: "Dir. no. 001" })).toHaveCount(1);
  await search.dispatchEvent("keydown", { key: "Escape", isComposing: true });
  await expect(search).toHaveValue("Timberland");
  await search.press("Escape");
  await expect(choose.locator("[data-store]")).toHaveCount(6);
  await search.fill("ＳｔａｒＢｕｃｋｓ");
  await expect(choose.locator(".cp-hit")).toHaveCount(3);
  await expect(choose.locator(".cp-tenant")).toHaveCount(4);
  await expect(choose.locator(".cp-tenant [data-stop]")).toHaveCount(0);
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
  // #2361: Esola is at Exit 5, which has no walk. The JR South Gate is the only place offered.
  await expect(esola).toContainText("Use Exit 5.");
  await expect(esola.locator("[data-stop]")).toHaveCount(1);
  await expect(esola.locator('[data-stop="jr-south-gate"]')).toContainText("JR South Gate");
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
  await choose.locator('[data-stop="jr-south-gate"]').click();
  await expect(page.locator(".exit35-label")).toContainText("JR South Gate");
  await expect(page.locator(".exit35-note")).not.toContainText("Ticket required");
  await follow("Return to Central 2", 4);
  const southGate = await hooks.avatar(page);
  expect(southGate).toMatchObject({ x: -69.5, y: -30.5 });
  await page.locator(".exit35-more").click();
  await expect(page.locator(".atlas-store")).toHaveValue("esola-ikebukuro");
  await expect(marked).toContainText("Timberland");
  await page.locator(".atlas-close").click();
  await expect(action).toHaveText("Return to Central 2");
  expect(await hooks.avatar(page)).toEqual(southGate);
  await action.click();
  await follow("Go again", 4);
  const finish = await hooks.avatar(page);
  expect(Math.hypot(finish.x-origin.x, finish.y-origin.y, finish.z-origin.z)).toBeLessThan(.1);
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Exits" }).click();
  await choose.locator('[data-stop="exit-26"]').click();
  await follow("Return to Central 2", 26);
  await expect(page.locator(".exit35-cue")).toContainText("Top of the stairs");
  expect((await hooks.avatar(page)).z).toBeCloseTo(32.246, 2);
  await page.screenshot({ path: info.outputPath("exit-26.png"), timeout: 60_000 });
  await action.click();
  await follow("Go again", 26);
  const back = await hooks.avatar(page);
  expect(Math.hypot(back.x-origin.x, back.y-origin.y, back.z-origin.z)).toBeLessThan(.1);
  expect(diagnostics.pageErrors).toEqual([]);
});

// Run on one loaded, paused scene per viewport. A planner-only test cannot
// see a store wall or rail platform obstructing a previously baked walk.
async function sweepOnwardWalks(page: Page, choose: Locator) {
  const ids = new Set(["c_g2"]);
  for (const tab of ["Shopping", "B1 halls", "Exits", "Trains"]) {
    await choose.getByRole("button", { name: tab, exact: true }).click();
    const offered = await choose.locator("button[data-stop]:enabled").evaluateAll(
      buttons => buttons.map(b => b.getAttribute("data-stop")!));
    for (const id of offered) ids.add(id);
  }
  expect(ids.size).toBe(68);
  const result = await page.evaluate(stops => {
    const api = (window as any).__gteki, probe = api.scanProbe();
    // The incoming grounded height, direction and target all matter. Cache
    // only identical segments within this scene, never across loads or tiers.
    const heights = new Map<string, number>();
    let pairs = 0, peak = 0, along = 0;
    for (const from of stops) for (const to of stops) {
      if (from === to) continue;
      const leg = probe.centralWalkPlan(from, to);
      if (!leg || leg.points.length < 2) throw Error(`No walk from ${from} to ${to}`);
      let a = leg.points[0];
      for (let i = 1; i < leg.points.length; i++) {
        const b = leg.points[i], plannedZ = leg.points[i - 1].z;
        const key = [a.x, a.y, a.z, plannedZ, b.x, b.y, b.z].join();
        let z = heights.get(key);
        if (z === undefined) {
          const samples = probe.explorer.previewWalkLeg(a, [b]);
          if (!samples) {
            const edge = leg.route.steps[b.stepIndex]?.edgeId;
            throw Error(`${from} → ${to} blocked at ${edge}, segment ${i} [${key}]`);
          }
          // A wrong floor can disappear at the next landing. Compare each
          // quarter-metre sample with the authored segment, including stairs.
          for (let j = 0; j < samples.length; j++) {
            const expected = plannedZ + (b.z - plannedZ) * (j + 1) / samples.length;
            const drift = Math.abs(samples[j].z - expected);
            if (!(drift < .18)) throw Error(`${from} → ${to} off level by ${drift} m at segment ${i}, sample ${j} [${key}]`);
            along = Math.max(along, drift);
          }
          const grounded: number = samples.at(-1)?.z ?? a.z;
          heights.set(key, grounded);
          z = grounded;
        }
        a = { x: b.x, y: b.y, z };
      }
      const drift = Math.abs(a.z - leg.points.at(-1).z);
      if (!(drift < .18)) throw Error(`${from} → ${to} landed ${drift} m off level`);
      peak = Math.max(peak, drift);
      pairs++;
    }
    return { tier: api.quality(), pairs, segments: heights.size, maxPathDriftM: along, maxArrivalDriftM: peak };
  }, [...ids]);
  console.log("[ikebukuro-walks]", JSON.stringify(result));
  expect(result.pairs).toBe(ids.size * (ids.size - 1));
}

// Keep the 140 s walk budget for each leg. Only draw at batch boundaries
// when there is no intermediate assertion on the SwiftShader frame.
function waitForArrival(page: Page, action: Locator) {
  return async (text: string) => {
    for (let t = 0; t < 140 && await action.textContent() !== text; t += 35) await hooks.simulate(page, 35);
    await expect(action).toHaveText(text);
  };
}

test("ikebukuro: Central Passage West Gate approach to Hope Center and back to JR @phone", async ({ page }, info) => {
  const { diagnostics, choose, action, origin } = await startAtCentral2(page, info.project.use.isMobile ? "low" : "high", "search");
  const train = choose.locator(".cp-train-find input");
  const onward = waitForArrival(page, action);
  await train.fill("中央通路西改札");
  await expect(choose.locator('[data-line="M25"]')).toBeVisible();
  await expect(choose.locator("[data-stop]")).toHaveAttribute("data-stop", "b1:c_w");
  await choose.locator('[data-stop="b1:c_w"]').click();

  // Leave the public passage line, round a corner, then interrupt the return.
  // All movement goes through the actual controls and collision integrator.
  const manual = page.locator(".exit35-manual"), recovery = page.locator(".central-retrace");
  await hooks.simulate(page, 7);
  await manual.click();
  await hooks.simulate(page, 1.4, ["KeyA"]);
  const lost = await hooks.simulate(page, .9, ["KeyW"]);
  await expect(recovery).toBeVisible();
  await expect(recovery).toHaveAttribute("data-mode", "off");
  await expect(recovery.locator("strong")).toHaveText("4 m");
  await expect(action).toHaveText("Guide me back");
  await action.click();
  expect(await hooks.avatar(page)).toEqual(lost);
  await expect(recovery).toHaveAttribute("data-mode", "return");
  const pauseAt = await hooks.simulate(page, .25);
  await action.click();
  await expect(recovery).toHaveAttribute("data-mode", "paused");
  await expect(recovery.locator("strong")).toHaveText("3 m");
  expect(await hooks.simulate(page, .25)).toEqual(pauseAt);
  await action.click();
  await hooks.simulate(page, .15);
  await manual.click();
  const takeover = await hooks.avatar(page);
  await expect(action).toHaveText("Guide me back");
  await action.click();
  expect(await hooks.avatar(page)).toEqual(takeover);
  await expect(recovery.locator("strong")).toHaveText("2 m");
  await onward("Return to Central 2");
  await expect(recovery).toBeHidden();
  await expect(page.locator(".exit35-cue")).toContainText("丸ノ内線 中央通路西改札");
  const west = await hooks.avatar(page);
  expect(west.x).toBeCloseTo(-60, 1);
  expect(west.z).toBeCloseTo(27.91, 1);
  const sheet = page.locator(".west-sheet");
  const westMenu = page.locator(".exit35-onward");
  const here = sheet.locator('[aria-current="location"]');
  await westMenu.click();
  await expect(here).toHaveAttribute("data-stop", "b1:c_w");
  await expect(sheet.locator(".ws-ask")).toContainText("丸ノ内線の中央通路西改札");
  await expect(sheet.locator(".ws-limit")).toContainText("outside the gates");
  await expect(sheet.locator('button[data-stop]')).toHaveCount(6);
  await expect(sheet.locator('[data-stop="west-exit-b1"]')).toContainText("Toward Hope Center");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(westMenu).toBeFocused();
  expect(await hooks.avatar(page)).toEqual(west);
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Trains", exact: true }).click();
  await train.fill("TJ01");
  await expect(choose.locator('[data-line="TJ01"] [data-stop="b1:c_w"]:enabled')).toHaveCount(0);
  await choose.getByRole("button", { name: "Shopping" }).click();
  await choose.locator(".cp-find").fill("Hope Center");
  const hope = choose.locator('[data-approach="hope"]');
  await hope.locator("summary").click();
  await hope.locator('[data-stop="west-exit-b1"]').click();
  expect(await hooks.avatar(page)).toEqual(west);
  await onward("Back to previous stop");
  await expect(page.locator(".exit35-cue")).toContainText("東武ホープセンター");
  await action.click();
  await onward("Go again");
  await expect(page.locator(".exit35-cue")).toContainText("丸ノ内線 中央通路西改札");
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "B1 halls" }).click();
  await choose.locator('[data-stop="c_g2"]').click();
  await onward("Back to previous stop");
  const home = await hooks.avatar(page);
  expect(Math.hypot(home.x-origin.x, home.y-origin.y, home.z-origin.z)).toBeLessThan(.1);

  // Take the west passage from the starting directory, follow the short spur
  // only to the foot, then visit the far side of the hall and walk back to JR.
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "B1 halls" }).click();
  await choose.getByRole("button", { name: /Explore B1 west/ }).click();
  await expect(here).toHaveAttribute("data-stop", "c_g2");
  for (const [id, x, y, label] of [
    ["west-exit-b1", -107, 122, "Return to Central 2"],
    ["exit-13", -139.5, 129.5, "Back to previous stop"],
    ["b1:w_w", -152, 126, "Back to previous stop"],
    ["c_g2", -14, 70.2, "Back to previous stop"],
  ] as const) {
    const at = await hooks.avatar(page);
    const target = sheet.locator(`button[data-stop="${id}"]`);
    await expect(target.locator(".ws-meters")).toHaveText(/^\d+ m/);
    await target.click();
    await expect(sheet).toHaveCount(0);
    await expect(choose).toHaveCount(0);
    expect(await hooks.avatar(page)).toEqual(at);
    await onward(label);
    const end = await hooks.avatar(page);
    expect(Math.hypot(end.x - x, end.y - y, end.z - 27.91), id).toBeLessThan(.1);
    if (id === "exit-13") await expect(page.locator(".exit35-cue")).toContainText("foot of the stairs");
    if (id === "c_g2") break;
    await westMenu.click();
    await expect(here).toHaveAttribute("data-stop", id);
    await expect(sheet.locator(".ws-sign")).toHaveCount(0);
    expect(await sheet.locator(".ws-body").evaluate(b => b.scrollWidth <= b.clientWidth)).toBe(true);
  }
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Trains", exact: true }).click();
  await train.fill("中央通路東改札");
  await expect(choose.locator("[data-stop]")).toHaveCount(0);
  expect(diagnostics.pageErrors).toEqual([]);
});

// The 4,556 directed walks and the multi-stop trip each need their own
// four-minute budget on software WebGL. Keep both tiers and every assertion.
test("ikebukuro: sweep onward walks and return to Trains without moving @phone", async ({ page }, info) => {
  const { diagnostics, choose, origin } = await startAtCentral2(page, info.project.use.isMobile ? "low" : "high");
  await sweepOnwardWalks(page, choose);
  expect(await hooks.avatar(page)).toEqual(origin);
  await expect(choose.locator(".cp-train-find input")).toBeVisible();
  expect(diagnostics.pageErrors).toEqual([]);
});

test("ikebukuro: platform 6 to Exit 35 and back, then ISP and the East Exit hall @phone", async ({ page }, info) => {
  const { diagnostics, choose, action } = await startAtCentral2(page, info.project.use.isMobile ? "low" : "high");
  const onward = waitForArrival(page, action);
  const train = choose.locator(".cp-train-find input");
  await choose.locator(".cp-shinjuku").click();
  await expect(train).toHaveValue("Shinjuku");
  await expect(choose.locator(".cp-ride")).toHaveCount(4);
  await expect(choose.locator('[data-stop="jr-platform-1"]')).toBeVisible();
  await train.fill("Platform 13");
  await expect(choose.locator("[data-line]")).toHaveCount(0);
  await train.press("Enter");
  await expect(choose.locator(".cp-try").first()).toBeFocused();
  await expect(train).toHaveValue("Platform 13");
  await train.fill("中央通路西改札");
  await expect(choose.locator('[data-line="M25"]')).toBeVisible();
  await expect(choose.locator("[data-stop]")).toHaveAttribute("data-stop", "b1:c_w");
  await train.fill("Central Gate 1");
  await expect(choose.locator('[data-line="TJ01"] .cp-match')).toContainText("中央1改札口");
  await expect(choose.locator('[data-stop="b1:c_w"]')).toHaveCount(0);
  await expect(choose.locator('[data-stop="tobu-central-gate-2"]')).toHaveCount(0);
  await train.fill("Tobu Central 1");
  await expect(choose.locator(".cp-match")).toContainText("中央1改札口");
  await expect(choose.locator("[data-stop]")).toHaveCount(0);
  await train.fill("JR Yamanote Ueno");
  await expect(choose.locator("[data-ticket]")).toHaveCount(2);
  await expect(choose.locator('[data-stop="jr-platform-7"]')).toBeVisible();
  await train.fill("山手線内回り");
  await expect(choose.locator("[data-ticket]")).toHaveCount(2);
  await expect(choose.locator('[data-stop="jr-platform-5"]')).toBeVisible();
  await train.press("Escape");
  await expect(choose.locator("[data-line]")).toHaveCount(8);
  await train.fill("ＪＹ１３");
  await expect(train).toBeFocused();
  await expect(choose.locator("[data-line]")).toHaveCount(1);
  await expect(choose.locator('[data-line="JY13"]')).toContainText("Ticket required");
  await train.press("Enter");
  await expect(choose.locator('[data-line="JY13"] summary')).toBeFocused();
  await expect(choose.locator('[data-line="JY13"][open]')).toBeVisible();
  await choose.locator('[data-stop="jr-platform-6"]').click();
  await onward("Return to Central 2");
  await expect(page.locator(".exit35-onward")).toContainText("Ride to Shinjuku");
  const platform = await hooks.avatar(page);
  expect(platform.z).toBeCloseTo(32.21, 1);
  // Continue from a platform to an exit without a stop, reset or planner
  // handoff at Central 2. Reversing this leg must lead to the same platform.
  await page.locator(".exit35-more").click();
  await expect(choose.locator(".cp-sub")).toContainText("From Platform 6");
  await choose.locator('[data-stop="exit-35"]').click();
  expect(await hooks.avatar(page)).toEqual(platform);
  // At this bend Exit 11 used to float over the opposite track.
  await hooks.simulate(page, 34 / 12);
  expect((await hooks.avatar(page)).z).toBeCloseTo(platform.z, 1);
  await expect(page.locator('.poi-label[data-poi^="exit-"]:visible')).toHaveCount(0);
  // Northbound on the JR deck the route turns east toward the stairs.
  // The turn must yield to the stair instruction before the descent.
  await hooks.simulate(page, 7);
  await expect(page.locator(".exit35-cue")).toContainText("Turn right");
  await hooks.simulate(page, 9);
  await expect(page.locator(".exit35-cue")).toContainText("stairs down");
  await onward("Back to previous stop");
  await expect(page.locator(".exit35-cue")).toContainText("Top of the stairs");
  await expect(page.locator(".exit35-note")).toContainText("re-enter JR");
  const top = await hooks.avatar(page);
  expect(top.x).toBeCloseTo(153.85, 1);
  expect(top.z).toBeCloseTo(31.27, 1);
  await expect(page.locator('.poi-label[data-poi^="jr-platform-"]:visible')).toHaveCount(0);
  const streetLabels = await page.evaluate(() => {
    const explorer = (window as any).__gteki.scanProbe().explorer;
    return [...explorer.stationScene.labelFloorsAt(explorer.pos)];
  });
  expect(streetLabels).toContain("street");
  expect(streetLabels).not.toContain("jr-1f");
  await action.click();
  await onward("Go again");
  await expect(page.locator(".exit35-cue")).toContainText("Platform · Illustrative");
  const returned = await hooks.avatar(page);
  expect(Math.hypot(returned.x-platform.x, returned.y-platform.y, returned.z-platform.z)).toBeLessThan(.1);
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "Shopping" }).click();
  await choose.locator(".cp-find").fill("ＩＳＰ");
  await choose.locator(".cp-row summary").click();
  await choose.locator('[data-stop="exit-36"]').click();
  await onward("Back to previous stop");
  await expect(page.locator(".exit35-cue")).toContainText("池袋ショッピングパーク");
  // A public-to-public continuation must not inherit the previous ticket.
  await page.locator(".exit35-more").click();
  await choose.getByRole("button", { name: "B1 halls" }).click();
  await choose.locator('[data-stop="east-exit-b1"]').click();
  await onward("Back to previous stop");
  await expect(page.locator(".exit35-note")).not.toContainText("Ticket required");
  expect(await hooks.avatar(page)).toMatchObject({ x: 60, y: 34 });
  // With automatic frames held, offer the station a camera at a drawn commuter,
  // then the original eye. No render callback or player movement between them.
  // If the scene drops the camera, the commuter stays visible for both updates.
  const visibility = await page.evaluate(() => {
    const explorer = (window as any).__gteki.scanProbe().explorer;
    const scene = explorer.stationScene;
    const crowd = scene.root.getObjectByName("ikebukuro_crowd");
    const body = crowd.getObjectByName("crowd_low") ?? crowd.getObjectByName("crowd_torso");
    const eye = explorer.camera.clone(), matrix = eye.matrix.clone();
    const drawn = (i: number) => {
      body.getMatrixAt(i, matrix);
      return matrix.determinant() !== 0;
    };
    const t = explorer.timer.getElapsed();
    scene.update(0, t, explorer.camera);
    for (let i = 0; i < body.count; i++) {
      if (!drawn(i)) continue;
      eye.position.setFromMatrixPosition(matrix);
      // Stay outside the near fade and clear of the 50 m relocation threshold.
      const distance = eye.position.distanceTo(explorer.camera.position);
      if (distance < 8 || distance > 40) continue;
      eye.updateMatrixWorld(true);
      scene.update(0, t, eye);
      const close = drawn(i);
      scene.update(0, t, explorer.camera);
      return [close, drawn(i)];
    }
    throw Error("No visible commuter to test camera clearance");
  });
  expect(visibility).toEqual([false, true]);
  expect(diagnostics.pageErrors).toEqual([]);
});

// A fresh load exercises the opening shortcut and gives the free walk its own
// timeout, independent of the exhaustive pair sweep on software-rendered CI.
async function walkToFountainPlaza(page: Page, mobile?: boolean) {
  const { diagnostics, action } = await startAtCentral2(page, mobile ? "low" : "high", "guide");
  const next = page.locator(".exit35-onward");
  const onward = async (label: string) => {
    await expect(next).toContainText(label);
    const before = await hooks.avatar(page);
    await next.click();
    expect(await hooks.avatar(page)).toEqual(before);
    await expect(action).toHaveText("Pause");
  };
  // Advance normal guide steps. Keep the original test for the direct
  // return from the desk and the full sequence of earlier detours.
  for (const label of ["Continue to Sunshine 60 St","Continue to the overpass","Preview Sunshine City passage","Continue to Fountain Plaza"]) {
    for (const seconds of [50, 50, 25]) {
      if (await next.isVisible()) break;
      await hooks.simulate(page, seconds);
    }
    await onward(label);
  }
  const west = await hooks.avatar(page);
  expect(west.x).toBeCloseTo(584,1);
  await expect(page.locator(".exit35-cue")).toContainText("left before the information desk");
  await hooks.simulate(page,2);
  expect((await hooks.avatar(page)).y).toBeGreaterThan(west.y+2);
  await page.locator(".exit35-manual").click();
  const onFoot = await hooks.avatar(page);
  await action.click();
  expect(await hooks.avatar(page)).toEqual(onFoot);
  const cross = async (label: string) => {
    const trace = await page.evaluate(() => {
      const g = (window as any).__gteki, scene = g.scanProbe().explorer.stationScene;
      const approach = scene.approach;
      let last = g.avatar(), stride = 0, heightError = 0, count = 0;
      const record = () => {
        const p = g.avatar();
        stride = Math.max(stride, Math.hypot(p.x-last.x,p.y-last.y,p.z-last.z));
        heightError = Math.max(heightError, Math.abs(p.z-27.1));
        last = p;
      };
      try {
        scene.approach = (p: unknown) => { approach.call(scene,p); record(); count++; };
        g.simulate(60);
        record();
      } finally { scene.approach = approach; }
      return { stride, heightError, count };
    });
    expect(trace.count).toBe(3600);
    expect(trace.stride).toBeLessThan(3.5/60);
    expect(trace.heightError).toBeLessThan(.025);
    await expect(action).toHaveText(label);
  };
  await cross("Back to West Entrance");
  const plaza = await hooks.avatar(page);
  expect(plaza.x).toBeCloseTo(678.655,1);
  expect(plaza.y).toBeCloseTo(-54.84,1);
  await expect(page.locator(".exit35-cue")).toContainText("Facing the stage");
  await page.screenshot({ path: test.info().outputPath("fountain-b1.png"), timeout: 60_000 });
  // Retain the original one-button return from the audience floor.
  await action.click();
  expect(await hooks.avatar(page)).toEqual(plaza);
  await cross("Visit Fountain Plaza again");
  expect(await hooks.avatar(page)).toEqual(west);
  await action.click();
  expect(await hooks.avatar(page)).toEqual(west);
  await cross("Back to West Entrance");
  expect(await hooks.avatar(page)).toEqual(plaza);
  return { diagnostics, action, next, onward, cross, west, plaza };
}

test.describe(() => {
  test.describe.configure({ mode: "serial" });
  // Continue on the same page so the return starts where the visitor walked.
  let page: Page;
  let arrival: Awaited<ReturnType<typeof walkToFountainPlaza>>;
  test.beforeAll(async ({ browser }) => { page = await browser.newPage(); });
  test.afterAll(async () => { await page.close(); });

  test("ikebukuro: walk through the B1 west entrance to Fountain Plaza and revisit the stage @phone", async ({}, info) => {
    arrival = await walkToFountainPlaza(page, info.project.use.isMobile);
  });

  test("ikebukuro: ride to Sunshine Aquarium and return via Fountain Plaza to the overpass @phone", async ({}, info) => {
    const { diagnostics, action, next, onward, cross, west, plaza } = arrival;
    if (process.env.CI && !info.project.use.isMobile) test.setTimeout(300_000);
    const reach = async (label: string, batch = 20) => {
      for (let t = 0; t < 120 && await action.textContent() !== label; t += batch) await hooks.simulate(page, batch);
      await expect(action).toHaveText(label);
    };
    await onward("Continue to Sunshine Aquarium");
    await reach("Ride to RF · 10F", 40);
    const lobby = await hooks.avatar(page);
    expect(lobby.x).toBeCloseTo(795, 1);
    expect(lobby.z).toBeCloseTo(31.6, 1);
    await action.click();
    const cabin = page.locator(".walk-lift.express-cabin");
    await hooks.simulate(page, 4);
    await expect(cabin).toBeVisible();
    const mid = await hooks.avatar(page);
    expect(mid.x).toBeCloseTo(lobby.x, 1);
    expect(mid.y).toBeCloseTo(lobby.y, 1);
    expect(mid.z).toBeGreaterThan(lobby.z);
    expect(mid.z).toBeLessThan(79.6);
    await reach("Back to Fountain Plaza");
    await expect(cabin).toBeHidden();
    const entrance = await hooks.avatar(page);
    expect(entrance.x).toBeCloseTo(795, 1);
    expect(entrance.y).toBeCloseTo(-40, 1);
    expect(entrance.z).toBeCloseTo(79.6, 1);
    await page.screenshot({ path: info.outputPath("aquarium-entrance.png"), timeout: 60_000 });
    await action.click();
    expect(await hooks.avatar(page)).toEqual(entrance);
    await reach("Ride down to 1F");
    // Take over on the landing. The car must not restart the guide on 1F.
    await hooks.simulate(page, .05, ["KeyA"]);
    await expect(action).toHaveText("Ride down to 1F");
    await action.click();
    await hooks.simulate(page, 14);
    await expect(action).toHaveText("Guide me");
    const free = await hooks.avatar(page);
    expect(free.x).toBeCloseTo(lobby.x, 1);
    expect(free.y).toBeCloseTo(lobby.y, 1);
    expect(free.z).toBeCloseTo(lobby.z, 1);
    await action.click();
    expect(await hooks.avatar(page)).toEqual(free);
    await reach("Visit the Aquarium again", 40);
    expect(await hooks.avatar(page)).toEqual(plaza);
    // Three reports failed shaders without raising a page error.
    expect(await page.evaluate(() => (window as any).__gteki.scanProbe().explorer.renderer.info.programs
      .filter((program: any) => program.diagnostics?.runnable === false).length)).toBe(0);
    await onward("Back to West Entrance");
    expect(await hooks.avatar(page)).toEqual(plaza);
    await cross("Visit Fountain Plaza again");
    expect(await hooks.avatar(page)).toEqual(west);
    await onward("Back to the overpass");
    await hooks.simulate(page,65);
    await expect(next).toHaveText("Back to Sunshine 60 St entrance");
    expect((await hooks.avatar(page)).x).toBeCloseTo(480.53,1);
    expect(diagnostics.pageErrors).toEqual([]);
  });
});

test("ikebukuro: Green-dori, East five-way and Sunshine 60 St to the overpass and back @phone", async ({ page }, info) => {
  const { diagnostics, action } = await startAtCentral2(page, info.project.use.isMobile ? "low" : "high", "guide");
  const arrived = "Return to Central 2";
  // simulate steps at 60 Hz but draws only at the end of a batch. Keep the
  // same travel budgets without rendering unobserved frames on SwiftShader.
  for (let t = 0; t < 140 && await action.textContent() !== arrived; t += 70) await hooks.simulate(page, 70);
  await expect(action).toHaveText(arrived);
  await expect(page.locator(".exit35-cue")).toContainText("Top of the stairs");
  expect((await hooks.avatar(page)).z).toBeCloseTo(31.27, 1);
  await test.step("Continue from the current feet, take over on Green-dori and return from beyond the crossing", async () => {
    const onward = page.getByRole("button", { name: /Continue to Sunshine 60 St/ });
    const from = await hooks.avatar(page);
    await onward.click();
    expect(await hooks.avatar(page)).toEqual(from);
    await expect(page.locator(".exit35-note")).toContainText("Check signals on site");
    await hooks.simulate(page, 6);
    await page.locator(".exit35-manual").click();
    const onFoot = await hooks.avatar(page);
    expect(onFoot.x).toBeGreaterThan(from.x);
    await action.click();
    expect(await hooks.avatar(page)).toEqual(onFoot);
    const reach = async (label: string, seconds = 10) => {
      let sawCrossing = false;
      // Sample both approaches to the crossing at their original cadence.
      const batch = label === "Back to Exit 35" ? seconds : 4 * seconds;
      for (let t = 0; t < 12 * seconds && await action.textContent() !== label; t += batch) {
        await hooks.simulate(page, batch);
        if (label !== "Back to Exit 35" || sawCrossing) continue;
        const { x } = await hooks.avatar(page);
        if (x > 220 && x < 254) {
          await expect(page.locator(".exit35-cue")).toContainText("Straight ahead");
          sawCrossing = true;
        }
      }
      if (label === "Back to Exit 35") expect(sawCrossing).toBe(true);
      await expect(action).toHaveText(label);
    };
    await reach("Back to Exit 35");
    await expect(page.locator(".exit35-cue")).toContainText("Milky Way");
    const end = await hooks.avatar(page);
    expect(end.x).toBeCloseTo(255, 1);
    expect(end.y).toBeCloseTo(-17, 1);
    expect(end.z).toBeCloseTo(31.6, 1);
    // The original shortcut is independent of returning via the overpass.
    await action.click();
    expect(await hooks.avatar(page)).toEqual(end);
    await reach("Go again");
    await expect(page.locator(".exit35-onward")).toHaveText("Return to Central 2");
    const again = await hooks.avatar(page);
    expect(again.x).toBeCloseTo(154, 1);
    await action.click();
    expect(await hooks.avatar(page)).toEqual(again);
    await reach("Back to Exit 35", 7);
    const reentered = await hooks.avatar(page);
    expect(reentered.x).toBeCloseTo(end.x, 1);
    const next = page.locator(".exit35-onward");
    await expect(next).toContainText("Continue to the overpass");
    await next.click();
    expect(await hooks.avatar(page)).toEqual(reentered);
    await reach("Back to Sunshine 60 St entrance", 25);
    const bridge = await hooks.avatar(page);
    expect(bridge.x).toBeCloseTo(480.53, 1);
    expect(bridge.y).toBeCloseTo(56.51, 1);
    expect(bridge.z).toBeCloseTo(31.6, 1);
    await expect(page.locator(".exit35-cue")).toContainText("Station side");
    // The original direct return still works without entering the passage.
    await action.click();
    expect(await hooks.avatar(page)).toEqual(bridge);
    await reach("Go again", 25);
    expect(await hooks.avatar(page)).toEqual(reentered);
    await action.click();
    await reach("Back to Sunshine 60 St entrance", 25);
    expect(await hooks.avatar(page)).toEqual(bridge);
    await expect(next).toContainText("Preview Sunshine City passage");
    await next.click();
    expect(await hooks.avatar(page)).toEqual(bridge);
    await expect(page.locator(".exit35-note")).toContainText("Simulation");
    const trace = await page.evaluate(() => {
      const g = (window as any).__gteki;
      // The scene gets the feet before every 60 Hz step. Observe that
      // callback so SwiftShader only has to draw once per ten seconds.
      const scene = g.scanProbe().explorer.stationScene;
      const approach = scene.approach;
      let prev = g.avatar(), maxStep = 0, descending = false, samples = 0, seconds = 0;
      const sample = () => {
        const p = g.avatar();
        maxStep = Math.max(maxStep, Math.hypot(p.x-prev.x, p.y-prev.y, p.z-prev.z));
        descending ||= p.z < 31 && p.z > 28;
        prev = p;
      };
      try {
        scene.approach = (position: unknown) => {
          approach.call(scene, position);
          sample();
          samples++;
        };
        while (seconds < 80 && g.avatar().x < 515) {
          g.simulate(10);
          seconds += 10;
        }
        sample(); // final step has no subsequent approach callback
      } finally {
        scene.approach = approach;
      }
      return { maxStep, descending, samples, seconds, end: prev };
    });
    expect(trace.samples).toBe(trace.seconds * 60);
    expect(trace.maxStep).toBeLessThan(3.5 / 60);
    expect(trace.descending).toBe(true);
    expect(trace.end.x).toBeGreaterThanOrEqual(515);
    expect(trace.end.z).toBeCloseTo(27.1, 1);
    expect(await page.evaluate(() => {
      const root = (window as any).__gteki.scanProbe().explorer.stationScene.root;
      return [root.getObjectByName("sunshine-passage").visible, root.getObjectByName("sunshine-fountain-plaza").visible];
    })).toEqual([true, false]);
    await page.locator(".exit35-manual").click();
    const inPassage = await hooks.avatar(page);
    await action.click();
    expect(await hooks.avatar(page)).toEqual(inPassage);
    await reach("Back to the overpass");
    await expect(page.locator(".exit35-cue")).toContainText("West Entrance information");
    const west = await hooks.avatar(page);
    expect(west.x).toBeCloseTo(584, 1);
    expect(west.z).toBeCloseTo(27.1, 1);
    await action.click();
    expect(await hooks.avatar(page)).toEqual(west);
    await reach("Go again");
    expect(await hooks.avatar(page)).toEqual(bridge);
    await expect(next).toHaveText("Back to Sunshine 60 St entrance");
    await next.click();
    expect(await hooks.avatar(page)).toEqual(bridge);
    await hooks.simulate(page, 20);
    expect((await hooks.avatar(page)).x).toBeGreaterThan(325);
    expect(await page.evaluate(() => {
      const scene = (window as any).__gteki.scanProbe().explorer.stationScene;
      const entrance = scene.root.getObjectByName("sunshine-60-entrance-paving");
      return entrance.visible && entrance.parent.visible;
    })).toBe(true);
    await reach("Return to the overpass", 25);
    await expect(page.locator(".exit35-cue")).toContainText("on the left");
    await expect(next).toHaveText("Back to Exit 35");
    const back = await hooks.avatar(page);
    expect(back.x).toBeCloseTo(end.x, 1);
    await next.click();
    expect(await hooks.avatar(page)).toEqual(back);
    await reach("Back to Sunshine 60 St entrance");
    await expect(page.locator(".exit35-onward")).toHaveText("Return to Central 2");
    expect((await hooks.avatar(page)).x).toBeCloseTo(154, 1);
  });
  await test.step("Leave 35 on foot and recognise the entrance on the way back", async () => {
    await page.locator(".exit35-close").click();
    const street = await page.evaluate(async () => {
      const g = (window as any).__gteki, scene = g.scanProbe().explorer.stationScene;
      await scene.settled();
      // Walk continuously. Check each turn at 60 Hz without making SwiftShader
      // draw eight intermediate frames that nobody observes. Each leg retains
      // the original 60 s limit and 5 cm tolerance, including the return.
      const points = [[161,-13], [195,12], [218,27], [231,24], [255,17], [231,24],
        [218,27], [195,12], [161,-13]].map(([x, z]) => ({ x: x!, z: z! }));
      const legs: number[] = [];
      let last = 0;
      const walk = g.walkPath(points, { maxSeconds: 60 * points.length, onStep(i: number) {
        const target = points[legs.length]!, at = g.avatar();
        if (Math.hypot(at.x - target.x, -at.y - target.z) <= .05) {
          legs.push(i + 1 - last);
          last = i + 1;
        }
      } });
      g.setCamera({ yaw: .91, pitch: -.02, distance: 2.7 });
      g.simulate(.35);
      const green = scene.root.getObjectByName("exit35-green-dori");
      return {
        walk, legs, at: g.avatar(), street: green.parent.parent.visible,
        crossing: scene.labelRangeAt({ x: 218, y: 31.6, z: 27 }),
        pastTurn: scene.labelRangeAt({ x: 280, y: 31.6, z: 10 }),
        beyond: scene.labelRangeAt({ x: 510, y: 31.6, z: -66 }),
        corners: scene.root.getObjectByName("fiveway-storefronts").parent.visible,
        daylight: scene.root.getObjectByName("ikebukuro-x35-daylight").visible,
      };
    });
    expect(street.walk).toMatchObject({ done: true, stuck: false, timedOut: false });
    expect(street.legs).toHaveLength(9);
    expect(Math.max(...street.legs)).toBeLessThanOrEqual(60 * 60);
    expect(street.at.x).toBeCloseTo(161, 1);
    expect(street).toMatchObject({ street: true, daylight: false, crossing: 68, pastTurn: 68, beyond: null, corners: true });
    await expect(page.locator('.poi-label[data-poi="exit-35"]')).toBeVisible();
    await expect(page.locator('.poi-label[data-poi^="jr-platform-"]:visible, .poi-label[data-poi^="exit-"]:not([data-poi="exit-35"]):visible')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("exit35-return.png"), timeout: 60_000 });
    const back = await page.evaluate(() => (window as any).__gteki.walkPath([{ x: 154, z: -18.5 }]));
    expect(back).toMatchObject({ done: true, stuck: false, timedOut: false });
    expect((await hooks.avatar(page)).z).toBeCloseTo(31.27, 1);
  });
  expect(diagnostics.pageErrors).toEqual([]);
});

async function walkToSeibuAnnex(page: Page, mobile?: boolean) {
  const { diagnostics, choose, origin, action } = await startAtCentral2(page, mobile ? "low" : "high");
  await choose.getByRole("button", { name: "Shopping" }).click();
  await choose.locator('[data-store="seibu-ikebukuro"] summary').click();
  await choose.locator('[data-store="seibu-ikebukuro"] [data-stop="south-passage"]').click();
  const onward = page.locator(".exit35-onward");
  await hooks.simulate(page, 95);
  await expect(onward).toHaveText("Preview Seibu Main → Annex");
  const south = await hooks.avatar(page);
  expect(south).toMatchObject({ x: 10, y: -63 });
  const sameSpot = async (at: typeof south) => {
    const here = await hooks.avatar(page);
    expect(Math.hypot(here.x-at.x,here.y-at.y,here.z-at.z)).toBeLessThan(.001);
  };
  await onward.click();
  await expect(page.locator(".exit35-note")).toContainText("Dec 2026 model");
  await sameSpot(south);
  const cross = async (back: boolean) => {
    const positions = await page.evaluate(() => {
      const g = (window as any).__gteki;
      const points = [g.avatar()];
      for (let i=0; i<24; i++) {
        points.push(g.simulate(5));
        if (document.querySelector(".exit35-action")?.textContent?.startsWith("Back to South") ||
            document.querySelector(".exit35-action")?.textContent === "Go again") break;
      }
      return points as Array<{ x:number; y:number; z:number }>;
    });
    expect(positions.some(p => p.y < -170 && p.y > -205)).toBe(true);
    for (const [i,p] of positions.entries()) {
      expect(Math.abs(p.z-27.7)).toBeLessThan(.18);
      if (!i) continue;
      const q = positions[i-1]!;
      expect(Math.hypot(p.x-q.x,p.y-q.y)).toBeLessThan(20);
      expect((p.y-q.y)*(back ? 1 : -1)).toBeGreaterThanOrEqual(-.01);
    }
  };
  await cross(false);
  await expect(action).toHaveText("Back to South Passage");
  const annex = await hooks.avatar(page);
  expect(annex.y).toBeLessThan(-220);
  return { diagnostics, action, onward, sameSpot, cross, origin, south, annex };
}

test.describe(() => {
  test.describe.configure({ mode: "serial" });
  // Continue on the same page so the return starts where the visitor walked.
  let page: Page;
  let arrival: Awaited<ReturnType<typeof walkToSeibuAnnex>>;
  test.beforeAll(async ({ browser }) => { page = await browser.newPage(); });
  test.afterAll(async () => { await page.close(); });

  test("ikebukuro: walk to Seibu Annex via the food hall @phone", async ({}, info) => {
    arrival = await walkToSeibuAnnex(page, info.project.use.isMobile);
  });

  test("ikebukuro: visit the Seibu Annex rooftop and walk back to Central 2 @phone", async () => {
    const { diagnostics, action, onward, sameSpot, cross, origin, south, annex } = arrival;
    await onward.click();
    const visit = page.locator(".annex-visit");
    const atFloor = async (level: string) => {
      await expect(visit).toHaveAttribute("data-state", "ready", { timeout: 60_000 });
      await expect(visit).toHaveAttribute("data-level", level);
      await sameSpot(annex);
      expect(await visit.evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
    };
    await atFloor("B1");
    await visit.locator('[data-flight="1F"]').click();
    await visit.getByText("Pause", { exact: true }).click();
    await visit.getByText("Speed 1×").click();
    await visit.getByText("Speed 2×").click();
    await visit.getByText("Resume").click();
    await atFloor("1F");
    await visit.locator('[data-flight="B1"]').click();
    await atFloor("B1");
    await visit.locator(".annex-lift").click();
    await expect(visit.locator("[data-floor]")).toHaveCount(10);
    await expect(visit.locator('[data-floor="7F"], [data-floor="RF"]')).toHaveCount(0);
    await visit.locator('[data-floor="9F"]').click();
    await atFloor("9F");
    await visit.getByText("View RF").click();
    await atFloor("RF");
    await expect(visit.locator(".annex-lift")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(visit).toHaveCount(0);
    await expect(onward).toBeFocused();
    await sameSpot(annex);
    await action.click();
    await sameSpot(annex);
    await cross(true);
    await sameSpot(south);
    await expect(onward).toHaveText("Return to Central 2");
    await onward.click();
    await hooks.simulate(page, 95);
    await sameSpot(origin);
    expect(diagnostics.pageErrors).toEqual([]);
  });
});
