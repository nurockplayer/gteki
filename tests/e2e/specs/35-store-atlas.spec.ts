import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { PROBE_SCRIPT, installBootFrameProbe, save, settleFrames, stationData, waitBootLift, watch, type Diagnostics, type StationKey } from "../lib/gteki";

// Software-rendered loads are slow; same budget as the cold-open spec.
test.describe.configure({ timeout: 480_000 });

const diag = new WeakMap<Page, Diagnostics>();

test.beforeEach(async ({ page }) => { diag.set(page, watch(page)); });
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const file = save(info, "diagnostics", diag.get(page));
  await info.attach("diagnostics", { path: file, contentType: "application/json" });
});

async function open(page: Page, url: string, info: TestInfo) {
  await page.setViewportSize(info.project.name === "phone-chromium" ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await installBootFrameProbe(page);
  await page.addInitScript(PROBE_SCRIPT);
  await page.goto(url);
  await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { timeout: 120_000, polling: 250 });
  await waitBootLift(page, info);
  await settleFrames(page, "store atlas open");
}

const snapshot = (page: Page) => page.evaluate(() => {
  const g = (window as any).__gteki;
  return { avatar: g.avatar(), route: g.routeEndpoints() as { from: string | null; to: string | null } };
});

const noHorizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.body.scrollWidth <= window.innerWidth + 1);

/** The store select uses store ids as option values; find the real option by id pattern, never by label. */
async function pickStore(select: Locator, idPattern: RegExp): Promise<string> {
  const values = await select.locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  const id = values.find((v) => idPattern.test(v));
  expect(id, `store ids offered: ${values.join(",")}`).toBeTruthy();
  await select.selectOption(id!);
  return id!;
}

const cases: { name: string; url: string; key: StationKey; store: RegExp; level: string; exit: string }[] = [
  { name: "Ikebukuro Tobu 15F", url: "/?station=ikebukuro&jump=central&lang=en", key: "ikebukuro", store: /tobu/i, level: "15F", exit: "exit-18" },
  { name: "Shinjuku Takashimaya 14F", url: "/?station=shinjuku&lang=ja", key: "shinjuku", store: /takashimaya/i, level: "14F", exit: "poi:exit:4" },
  { name: "Shinjuku Keio 8F", url: "/?station=shinjuku&lang=ja", key: "shinjuku", store: /keio/i, level: "8F", exit: "poi:exit:1" },
];

for (const c of cases)
test(`store atlas: ${c.name}, back to 1F, route goes to an exit @phone`, async ({ page }, info) => {
  await open(page, c.url, info);
  await expect(page.locator(".cold-open")).toBeVisible();
  const before = await snapshot(page);
  const panelWasHidden = !(await page.locator(".panel").isVisible());

  const opener = page.locator(".cold-open .store-atlas-open");
  await expect(opener).toBeVisible();
  await opener.click({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.mode()), { timeout: 60_000 }).toBe("overview");
  await expect(page.locator(".atlas-close")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".cold-open")).toBeHidden();
  // The atlas owns the canvas area: planner folded, nothing else floating over it.
  await expect(page.locator(".panel")).toBeHidden();
  expect(await noHorizontalOverflow(page)).toBe(true);

  const select = page.locator("select.atlas-store, .atlas-store select").first();
  await expect(select).toBeVisible();
  const storeId = await pickStore(select, c.store);
  expect(await select.inputValue()).toBe(storeId);

  const chip = (level: string) => page.locator(`[data-level="${level}"]`).first();
  const active = async (level: string) => {
    const el = chip(level);
    return (await el.getAttribute("aria-pressed")) === "true" || (await el.getAttribute("aria-selected")) === "true";
  };
  await chip(c.level).click({ timeout: 60_000 });
  await expect.poll(() => active(c.level)).toBe(true);
  await chip("1F").click({ timeout: 60_000 });
  await expect.poll(() => active("1F")).toBe(true);
  expect(await active(c.level)).toBe(false);
  await chip(c.level).click();
  await expect.poll(() => active(c.level)).toBe(true);

  // Selecting only highlights: the avatar stays put and no tenant/floor route appears.
  const selected = await snapshot(page);
  expect(selected.route).toEqual(before.route);
  expect(Math.hypot(selected.avatar.x - before.avatar.x, selected.avatar.y - before.avatar.y, selected.avatar.z - before.avatar.z)).toBeLessThan(0.01);
  expect(await page.evaluate(() => (window as any).__gteki.mode())).toBe("overview");
  expect(await noHorizontalOverflow(page)).toBe(true);

  // Normal close and the route action are independent: close first, check the walk and its first panel are back (#2366),
  // reopen, reselect.
  const closeControl = page.locator(".atlas-close");
  await closeControl.click({ timeout: 60_000 });
  await expect(closeControl).not.toBeVisible();
  await expect(chip(c.level)).not.toBeVisible();
  await expect(select).not.toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
  await expect(page.locator(".panel")).toBeVisible({ visible: !panelWasHidden });
  expect(await page.evaluate(() => (window as any).__gteki.phase())).toBe("ready");
  expect(await page.evaluate(() => (window as any).__gteki.mode())).toBe("walk");
  await expect(opener).toBeVisible({ timeout: 60_000 });
  await opener.click({ timeout: 60_000 });
  await expect(closeControl).toBeVisible({ timeout: 60_000 });
  await pickStore(select, c.store);
  await chip(c.level).click({ timeout: 60_000 });
  await expect.poll(() => active(c.level)).toBe(true);

  // The route action is mandatory for these stores, targets the exact exit, and dismisses the atlas.
  const routeAction = page.locator(".atlas-route").first();
  await expect(routeAction).toBeVisible({ timeout: 60_000 });
  await expect(routeAction).toBeEnabled();
  await routeAction.click({ timeout: 60_000 });
  await expect.poll(async () => (await snapshot(page)).route.to, { timeout: 60_000 }).toBe(c.exit);
  const routed = await snapshot(page);
  const poi = stationData(c.key).pois.find((p) => p.id === c.exit);
  expect(poi, `route target ${c.exit} must be a station POI`).toBeTruthy();
  expect(poi!.category).toBe("exit");
  console.log(`[store-atlas] ${info.project.name} ${c.name}: route target ${routed.route.to}, cold-open origin ${before.route.from}`);
  // The cold-open sample origin is not where the visitor is: after the handoff the planner asks for a start.
  expect(routed.route.from).toBeNull();
  await expect(closeControl).not.toBeVisible();
  await expect(chip(c.level)).not.toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
  // Planner is usable to choose an origin when none is set.
  if (!(await page.locator(".panel").isVisible())) await page.locator(".panel-entry").click();
  await expect(page.locator(".panel")).toBeVisible();
  if (routed.route.from === null) await expect(page.locator(".panel input, .panel select, .panel button").first()).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__gteki.phase())).toBe("ready");
  expect(diag.get(page)!.pageErrors).toEqual([]);
});

test("store atlas: closing over the overview the visitor chose restores the folded map and search works @phone", async ({ page }, info) => {
  await open(page, "/?lang=ja", info);
  // From the first panel, closing returns to the walk instead (#2366; 11-overview.spec.ts).
  await page.locator(".cold-open-overview").click({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.mode())).toBe("overview");
  await page.locator(".store-atlas-entry").click({ timeout: 60_000 });
  await expect(page.locator(".atlas-close")).toBeVisible({ timeout: 60_000 });
  await page.locator(".atlas-close").click({ timeout: 60_000 });
  await expect(page.locator(".atlas-close")).not.toBeVisible();
  expect(await page.evaluate(() => (window as any).__gteki.mode())).toBe("overview");
  await expect(page.locator(".panel")).not.toBeVisible();
  await expect(page.locator(".panel-entry")).toBeVisible();
  await page.locator(".panel-entry").click();
  await expect(page.locator(".panel")).toBeVisible();
  const search = page.locator(".panel input[type=search], .panel input[type=text], .panel input:not([type])").first();
  await expect(search).toBeEnabled();
  await search.fill("a");
  await expect(search).toHaveValue("a");
  expect(diag.get(page)!.pageErrors).toEqual([]);
});
