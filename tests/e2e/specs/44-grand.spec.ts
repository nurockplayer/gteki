import { expect, test, type Page } from "@playwright/test";

// The grand Shinjuku page (apps/web/grand.html). World time is stepped by hand, so software rendering does not set the
// pace: only the opening frame is drawn. Checks the flow, never the look or the frame rate.
type State = { world: string; busy: boolean; zone?: string; options: string[] };
test.use({ viewport: { width: 640, height: 360 } });

async function open(page: Page, query: string) {
  await page.goto(`/grand.html?q=low&${query}`, { waitUntil: "commit" });
  await page.waitForFunction(() => { const g = (window as any).grand; return g && g.state().world && !g.state().busy; }, null, { timeout: 120_000, polling: 200 });
  await page.evaluate(() => (window as any).grand.stage.renderer.setAnimationLoop(null));
}
const state = (page: Page): Promise<State> => page.evaluate(() => (window as any).grand.state());
/** Steps the world until `test` (source of a function of the state) holds, for at most `seconds` of world time. */
const until = (page: Page, test: string, seconds: number): Promise<boolean> => page.evaluate(async ([test, seconds]) => {
  const g = (window as any).grand, holds = (0, eval)(`(${test})`), nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const settle = async () => { do await nap(20); while (g.state().busy); g.step(0); };
  await settle();
  for (let t = 0; t < seconds; t += 0.05) { if (holds(g.state())) return true; g.step(0.05); if (g.state().busy) await settle(); }
  await settle();
  return holds(g.state());
}, [test, seconds] as const);

test("walks into a Chūō train, rides to Tokyo, and shops in Isetan", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await open(page, "at=track-8");
  expect((await state(page)).zone).toBe("platform");

  // Stand level with the open doors, then in by the W key alone.
  await page.evaluate(() => { const g = (window as any).grand; g.traffic().stand(g.track(8)); });
  let boarded = false;
  for (let i = 0; i < 24 && !boarded; i++) {
    await page.evaluate((i) => {
      const w = window as any, g = w.grand, t = g.track(8); w.start ??= g.S.from(g.me.x, g.me.z); g.traffic().stand(t);
      const along = w.start[1] + i * 0.4, [x, z] = g.S.to(w.start[0], along), [tx, tz] = g.S.to(t.u, along); g.put(x, g.me.y, z, Math.atan2(x - tx, z - tz));
    }, i);
    await page.keyboard.down("w"); boarded = await until(page, "s => s.zone?.startsWith('train-')", 1.6); await page.keyboard.up("w");
  }
  expect(boarded).toBe(true);
  expect(await until(page, "s => s.world === 'ride:chuo-tokyo' && s.options.length > 0", 90)).toBe(true);
  await page.keyboard.press("e");
  expect(await until(page, "s => s.world === 'tokyo'", 60)).toBe(true);

  await page.evaluate(() => (window as any).grand.at("door-isetan-shinjuku-main"));
  await page.keyboard.down("w"); expect(await until(page, "s => s.options[0]?.startsWith('進入')", 5)).toBe(true); await page.keyboard.up("w");
  await page.keyboard.press("e");
  expect(await until(page, "s => s.world.startsWith('store:isetan-shinjuku-main:')", 5)).toBe(true);
  const ground = (await state(page)).world;
  await page.evaluate(() => { const g = (window as any).grand, [x, z] = g.plan().core; g.guide({ x: x - 1.5, y: 3, z: z + 1.3 }, true); });
  expect(await until(page, `s => s.world !== '${ground}'`, 120)).toBe(true);

  // A real click: the canvas once covered every control.
  await page.locator(".open").click();
  await expect(page.locator(".tabs button[aria-selected=true]")).toHaveText("樓層");
  await page.evaluate(() => (window as any).grand.at("south-gate"));
  await expect(page.locator(".panel.on")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("hands over to the Ikebukuro page and rides back", async ({ page }) => {
  await open(page, "ride=yamanote-ikebukuro");
  await until(page, "s => s.options.length > 0", 3);
  await page.route("**/index.html?*", (route) => route.fulfill({ contentType: "text/html", body: "<title>handed over</title>" }));
  await page.keyboard.press("e");
  const arrived = page.waitForURL(/index\.html\?station=ikebukuro&via=grand$/, { timeout: 60_000 });
  await page.evaluate(() => { const g = (window as any).grand; setInterval(() => { for (let i = 0; i < 20; i++) g.step(0.05); }, 10); });
  await arrived;
  await page.unroute("**/index.html?*");
  // Only the link matters here; other specs load the station itself.
  await page.route("**/assets/**", (route) => route.abort());
  await page.reload({ waitUntil: "commit" });
  const back = page.locator('a[href*="grand.html?ride=ikebukuro"]');
  await expect(back).toBeVisible();
  const search = new URL((await back.getAttribute("href"))!, page.url()).search.slice(1);
  await page.unroute("**/assets/**");
  await open(page, search);
  await until(page, "s => s.options.length > 0", 3);
  await page.keyboard.press("e");
  expect(await until(page, "s => s.world === 'shinjuku' && s.zone === 'platform'", 60)).toBe(true);
});
