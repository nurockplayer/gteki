import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { hooks, openStation, save, shotPath, watch } from "../lib/gteki.ts";
const flowOnly = !!process.env.GTEKI_GUIDE_FLOW_ONLY;
test.use({ trace: "off" });
if (flowOnly) test.use({ video: "off" });

/**
 * #240's JR Saikyo ride demo: Ikebukuro → Shinjuku → back, from the "Ride train" button, as a user plays it.
 * Per leg: the overlay opens on "boarding" with its not-surveyed note, the ride runs (screenshots along it and a
 * frame-rate sample), the destination station loads behind it, "arrived" offers Exit, and Exit drops the player
 * back into the explorer of the other station. Run once with normal motion and once with reduced motion.
 * After each exit, W then A are held for 1.2 s each and the avatar must move. Records timings and stages; judging the cabin's look is left to the frames.
 */

const ride = (page: Page) => page.locator(".rail-ride");
const action = (page: Page) => page.locator(".rail-ride-sheet > button");

async function fps(page: Page, ms = 2000, minFrames = 1): Promise<number> {
  return page.evaluate(([ms, minFrames]) => new Promise<number>((done) => {
    let n = 0; const t0 = performance.now();
    const step = () => { n++; if (n < minFrames || performance.now() - t0 < ms) requestAnimationFrame(step); else done((n * 1000) / (performance.now() - t0)); };
    requestAnimationFrame(step);
  }), [ms, minFrames] as const);
}

async function leg(page: Page, testInfo: TestInfo, tag: string, from: string, to: string, flowOnly = false) {
  // The CI circuit keeps a pair of animated frames from Tokyo. The full reel runs on a GPU.
  const shot = async (name: string) => {
    if (!flowOnly) await page.screenshot({ path: shotPath(testInfo, `${tag}-${name}.png`) });
  };
  // Pause only the background station during the ride. Resume before the real Exit click.
  if (flowOnly) await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  await page.locator(".rail-launch").click();
  await page.locator(`.ride-card[data-to="${to}"]`).click();
  await expect(ride(page)).toBeVisible();
  await expect(ride(page)).toHaveAttribute("data-stage", "boarding");
  const note = (await page.locator(".rail-ride-demo-note").textContent()) ?? "";
  await shot(`1-boarding`);
  const rideClick = flowOnly ? { timeout: 60_000 } : {};
  await action(page).click(rideClick);
  const t0 = Date.now();
  await expect(ride(page)).toHaveAttribute("data-stage", "moving");
  const departure = flowOnly && from === "tokyo";
  if (departure) await page.screenshot({ path: shotPath(testInfo, `${tag}-departure.png`), timeout: 60_000 });
  const rideFps = departure ? await fps(page, 2000, 8) : await fps(page);
  if (departure) {
    await page.screenshot({ path: shotPath(testInfo, `${tag}-moving.png`), timeout: 60_000 });
    // Finish on stage changes. SwiftShader cannot animate a whole multi-stop ride in 90 s.
    await page.emulateMedia({ reducedMotion: "reduce" });
  }
  await shot(`2-moving`);
  const stages: { stage: string; ms: number }[] = [];
  let last = "moving";
  while (Date.now() - t0 < 90_000) {
    const s = (await ride(page).getAttribute("data-stage")) ?? "?";
    if (s !== last) { stages.push({ stage: s, ms: Date.now() - t0 }); last = s; }
    if (s === "arrived" || s === "error") break;
    // The train waits with its doors open at a stop the player can get off at. Stay aboard, as this trip does.
    if (s === "stopped") {
      await expect(action(page)).toHaveText(/^Stay aboard for |まで乗る$/);
      await action(page).click(rideClick);
    }
    if (Date.now() - t0 > 4000 && Date.now() - t0 < 4600) await shot(`3-mid`);
    await page.waitForTimeout(100);
  }
  await shot(`4-${last}`);
  const arrivedUrl = page.url();
  if (last === "arrived") {
    if (flowOnly) await page.evaluate(() => (window as any).__gteki.holdFrames(false));
    await action(page).click(rideClick);
  }
  await expect(ride(page)).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  const after = { url: page.url(), phase: await page.evaluate(() => (window as any).__gteki.phase()), mode: await hooks.mode(page) };
  await shot(`5-after-exit`);
  // The player can walk on after the ride: real key presses (W, then A), as on a keyboard, from the spawn point.
  const p0 = await hooks.avatar(page);
  // Leave focus untouched after Exit so a button swallowing W/A fails on every leg.
  for (const key of ["w", "a"]) {
    await page.keyboard.down(key);
    if (flowOnly) await fps(page, 1200, 20); // Wait for real frames even on a slow software renderer.
    else await page.waitForTimeout(1200);
    await page.keyboard.up(key);
  }
  await page.waitForTimeout(300);
  const p1 = await hooks.avatar(page);
  const walkedM = p0 && p1 ? Math.round(Math.hypot(p1.x - p0.x, p1.y - p0.y) * 100) / 100 : null;
  await shot(`6-after-walk`);
  const r = { from, to, note, rideFps: Math.round(rideFps * 10) / 10, stages, final: last, arrivedUrl, after, walk: { p0, p1, walkedM, steppedWalk: false } };
  expect.soft(walkedM ?? 0, `${tag}: WASD moves the avatar after the ride (m)`).toBeGreaterThan(0.5);
  expect.soft(last, `${tag}: ride reaches arrival`).toBe("arrived");
  expect.soft(note, `${tag}: says the platform is not surveyed`).toMatch(/unsurveyed|未測量|not surveyed|仮/i);
  expect.soft(after.url, `${tag}: lands in ${to}`).toContain(`station=${to}`);
  expect.soft(after.phase, `${tag}: explorer ready after exit`).toBe("ready");
  return r;
}

for (const reduced of [false, true]) {
  test(`rail ride demo ikebukuro ⇄ shinjuku${reduced ? " (reduced motion)" : ""} @phone`, async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
    const diag = watch(page);
    await openStation(page, "ikebukuro");
    const rm = reduced ? "rm" : "mo";
    const out = await leg(page, testInfo, `${rm}-a-ikb-sjk`, "ikebukuro", "shinjuku");
    const back = await leg(page, testInfo, `${rm}-b-sjk-ikb`, "shinjuku", "ikebukuro");
    save(testInfo, `rail-ride-${rm}.json`, { project: testInfo.project.name, reduced, viewport: page.viewportSize(), legs: [out, back], diag });
    expect.soft(diag.pageErrors, "uncaught page errors").toEqual([]);
  });
}

for (const face of [1, 6]) test(`Central 2 walk to platform ${face}, cancel in place, board and explore Shinjuku @phone`, async ({ page }) => {
  test.setTimeout(350_000);
  const diag = watch(page);
  await page.goto("/?station=ikebukuro&next=1&lang=en&qaSceneQuery=1");
  await expect(page.locator(".central-open")).toBeVisible({ timeout: 150_000 });
  await expect(page.locator(".boot-card")).toBeHidden({ timeout: 90_000 });
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  await page.locator(".central-open").click();
  await page.locator(".cp-shinjuku").click();
  if (face === 6) await page.locator('[data-line="JY13"] summary').click();
  await page.locator(`[data-stop="jr-platform-${face}"]`).click();
  const board = page.locator(".exit35-onward");
  await expect(board).toBeHidden();
  for (let i = 0; i < 15 && !await board.isVisible(); i++) await hooks.simulate(page, 6);
  await expect(board).toContainText("Ride to Shinjuku");
  const platform = await hooks.avatar(page);
  expect(platform.z).toBeCloseTo(32.21, 1);
  await board.click();
  await expect(ride(page)).toHaveAttribute("data-stage", "boarding");
  await expect(ride(page)).toContainText(face === 6 ? "JR Yamanote Line" : "JR Saikyo Line");
  await page.keyboard.press("/");
  // On SwiftShader the first cabin draw and disposal can block a click
  // longer than the default action timeout. Still require a real click.
  await page.locator(".rail-ride-cancel").click({ timeout: 60_000 });
  await expect(board).toBeVisible();
  expect(await hooks.avatar(page)).toEqual(platform);
  await board.click();
  await action(page).click();
  await expect(ride(page)).toHaveAttribute("data-stage", "moving");
  if (face === 6) {
    const stage = page.locator(".rail-ride-stage");
    for (const stop of ["Mejiro", "Takadanobaba", "Shin-Okubo"]) {
      await expect(stage).toHaveText("Next stop: " + stop, { timeout: 30_000 });
      await expect(stage).toHaveText("At " + stop, { timeout: 90_000 });
      await expect(page).toHaveURL(/station=ikebukuro/);
    }
    await expect(stage).toHaveText("Next stop: Shinjuku", { timeout: 30_000 });
  }
  await expect(ride(page)).toHaveAttribute("data-stage", "arrived", { timeout: 150_000 });
  await expect(ride(page)).toContainText("Toei Oedo B1");
  // Automatic station frames are held. Draw Shinjuku behind the car now so
  // even the first exposed frame belongs to the destination. Like cancelling,
  // exiting releases the entire ride context on the software renderer.
  await hooks.simulate(page, 1 / 60);
  await action(page).click({ timeout: 60_000 });
  await expect(ride(page)).toHaveCount(0);
  await expect(page).toHaveURL(/station=shinjuku/);
  expect(await hooks.mode(page)).toBe("walk");
  const start = await hooks.avatar(page), moved = await hooks.simulate(page, 1.1, ["KeyW"]);
  expect(Math.hypot(moved.x - start.x, moved.y - start.y)).toBeGreaterThan(.5);
  await expect(page.locator(".exit35")).toHaveCount(0);
  await expect(page.locator(".rail-launch")).toBeVisible();
  expect(diag.pageErrors).toEqual([]);
});

for (const [round, stops] of [
  ["one way", ["tokyo", "ikebukuro", "shibuya", "shinjuku", "tokyo"]],
  ["the other way", ["tokyo", "shinjuku", "shibuya", "ikebukuro", "tokyo"]],
] as const) test(`rail ride demo around the four stations, ${round} @phone`, async ({ page }, testInfo) => {
  // Desktop SwiftShader takes ~6.8–7.1 min for all four legs; leave headroom above 420s.
  test.setTimeout(600_000);
  const diag = watch(page), tag = round === "one way" ? "four" : "four-back";
  if (flowOnly) await page.emulateMedia({ reducedMotion: "no-preference" });
  // A smaller SwiftShader drawing buffer leaves enough time for real walk frames at every stop.
  await openStation(page, "tokyo", flowOnly ? "&dpr=0.5" : "");
  const legs = [];
  for (const [i, from] of stops.slice(0, -1).entries()) legs.push(await leg(page, testInfo, `${tag}-${i}-${from}`, from, stops[i + 1]!, flowOnly));
  save(testInfo, `rail-ride-${tag}.json`, { project: testInfo.project.name, legs, diag });
  expect.soft(diag.pageErrors, "uncaught page errors").toEqual([]);
});
