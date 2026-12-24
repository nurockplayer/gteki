import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { PROBE_SCRIPT, imageStats, installBootFrameProbe, save, settleFrames, stationData, waitBootLift, watch, type Diagnostics, type StationKey } from "../lib/gteki";

// Software-rendered loads are slow; same budget as the store atlas spec.
test.describe.configure({ timeout: 480_000 });

const diag = new WeakMap<Page, Diagnostics>();

test.beforeEach(async ({ page }) => { diag.set(page, watch(page)); });
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const file = save(info, "diagnostics", diag.get(page));
  await info.attach("diagnostics", { path: file, contentType: "application/json" });
});

// Same cold-open boot flow as 35-store-atlas.spec.ts.
async function open(page: Page, url: string, info: TestInfo) {
  await page.setViewportSize(info.project.name === "phone-chromium" ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await installBootFrameProbe(page);
  await page.addInitScript(PROBE_SCRIPT);
  await page.goto(url);
  await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { timeout: 120_000, polling: 250 });
  await waitBootLift(page, info);
  await settleFrames(page, "store interior open");
}

const snapshot = (page: Page) => page.evaluate(() => {
  const g = (window as any).__gteki;
  return { avatar: g.avatar(), route: g.routeEndpoints() as { from: string | null; to: string | null } };
});

const noHorizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.body.scrollWidth <= window.innerWidth + 1);

async function pickStore(select: Locator, idPattern: RegExp): Promise<string> {
  const values = await select.locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  const id = values.find((v) => idPattern.test(v));
  expect(id, `store ids offered: ${values.join(",")}`).toBeTruthy();
  await select.selectOption(id!);
  return id!;
}

async function openAtlas(page: Page, store: RegExp) {
  await expect(page.locator(".cold-open")).toBeVisible();
  await page.locator(".cold-open .store-atlas-open").click({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.mode()), { timeout: 60_000 }).toBe("overview");
  await expect(page.locator(".atlas-close")).toBeVisible({ timeout: 60_000 });
  const select = page.locator("select.atlas-store, .atlas-store select").first();
  await expect(select).toBeVisible();
  await pickStore(select, store);
  return select;
}

const chipOf = (page: Page, level: string) => page.locator(`[data-level="${level}"]`).first();
const isActive = async (chip: Locator) =>
  (await chip.getAttribute("aria-pressed")) === "true" || (await chip.getAttribute("aria-selected")) === "true";

async function selectLevel(page: Page, level: string) {
  const chip = chipOf(page, level);
  await chip.click({ timeout: 60_000 });
  await expect.poll(() => isActive(chip)).toBe(true);
}

async function assertStationExitRoute(page: Page, key: StationKey, exit: string) {
  const routeAction = page.locator(".atlas-route").first();
  await expect(routeAction).toBeVisible({ timeout: 60_000 });
  await expect(routeAction).toBeEnabled();
  await routeAction.click({ timeout: 60_000 });
  await expect.poll(async () => (await snapshot(page)).route.to, { timeout: 60_000 }).toBe(exit);
  const poi = stationData(key).pois.find((p) => p.id === exit);
  expect(poi, `route target ${exit} must be a station POI`).toBeTruthy();
  expect(poi!.category).toBe("exit");
}

const cases: { name: string; url: string; key: StationKey; store: RegExp; level: string; exit: string }[] = [
  { name: "Ikebukuro Tobu B1", url: "/?station=ikebukuro&jump=central&lang=ja", key: "ikebukuro", store: /tobu/i, level: "B1", exit: "exit-18" },
  { name: "Shinjuku Takashimaya 14F", url: "/?station=shinjuku&lang=ja", key: "shinjuku", store: /takashimaya/i, level: "14F", exit: "poi:exit:4" },
];

for (const c of cases)
test(`store interior: ${c.name}, entrance, first frame, viewpoint, back, exit route @phone`, async ({ page }, info) => {
  await open(page, c.url, info);
  const before = await snapshot(page);
  await openAtlas(page, c.store);
  await selectLevel(page, c.level);

  // Entrance details: choose a door, follow the source link, return.
  const access = page.locator(".atlas-access").first();
  await expect(access).toBeVisible({ timeout: 60_000 });
  await access.click();
  const door = page.locator(".atlas-door").first();
  await expect(door).toBeVisible({ timeout: 60_000 });
  await door.click();
  const source = page.locator(".atlas-access-source").first();
  await expect(source).toBeVisible();
  const href = await source.getAttribute("href");
  expect(href, "entrance source link").toMatch(/^https?:\/\//);
  expect(await noHorizontalOverflow(page)).toBe(true);
  const accessClose = page.locator(".atlas-access-close").first();
  await expect(accessClose).toBeVisible();
  await accessClose.click();
  await expect(accessClose).not.toBeVisible();
  await expect(chipOf(page, c.level)).toBeVisible();

  // Access never moves the avatar or sets a route.
  const afterAccess = await snapshot(page);
  expect(afterAccess.route).toEqual(before.route);
  expect(Math.hypot(afterAccess.avatar.x - before.avatar.x, afterAccess.avatar.y - before.avatar.y, afterAccess.avatar.z - before.avatar.z)).toBeLessThan(0.01);

  // Interior: click in, first frame, real pixels.
  await page.locator(".atlas-inside").first().click({ timeout: 60_000 });
  const interior = page.locator(".atlas-interior");
  await expect(interior).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.atlas-interior[data-state="ready"] canvas, .atlas-interior[data-state="ready"] .atlas-interior-stage canvas').first()).toBeVisible({ timeout: 120_000 });
  const canvas = interior.locator(".atlas-interior-stage canvas").first();
  const box = await canvas.boundingBox();
  expect(box && box.width > 100 && box.height > 100, "interior canvas size").toBe(true);
  const vp = page.viewportSize()!;
  expect(box!.width).toBeLessThanOrEqual(vp.width + 1);
  const stats = await imageStats(page, await canvas.screenshot());
  expect(stats.std, "interior pixel variance").toBeGreaterThan(4);
  expect(stats.clippedWhite).toBeLessThan(0.9);
  expect(stats.nearBlack).toBeLessThan(0.9);
  expect(await noHorizontalOverflow(page)).toBe(true);

  // Switch viewpoint.
  const viewpoints = page.locator(".atlas-viewpoint");
  expect(await viewpoints.count()).toBeGreaterThanOrEqual(2);
  await expect(viewpoints.first()).toBeVisible();
  const second = viewpoints.nth(1);
  await expect(second).toBeVisible();
  const id = await second.getAttribute("data-viewpoint");
  expect(id).toMatch(/^(aisle|display|landing|entrance)$/);
  await second.click();
  await expect(interior).toHaveAttribute("data-state", "ready");
  await expect(canvas).toBeVisible();

  // Return: same selected floor, avatar and route untouched.
  const closeInterior = page.locator(".atlas-inside-close").first();
  await expect(closeInterior).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(interior).toBeHidden({ timeout: 30_000 });
  await expect.poll(() => isActive(chipOf(page, c.level))).toBe(true);
  const back = await snapshot(page);
  expect(back.route).toEqual(before.route);
  expect(Math.hypot(back.avatar.x - before.avatar.x, back.avatar.y - before.avatar.y, back.avatar.z - before.avatar.z)).toBeLessThan(0.01);
  expect(await page.evaluate(() => (window as any).__gteki.mode())).toBe("overview");

  // The normal route is still the station exit only.
  await assertStationExitRoute(page, c.key, c.exit);
  expect(await noHorizontalOverflow(page)).toBe(true);
  expect(diag.get(page)!.pageErrors).toEqual([]);
});

// Ikebukuro Seibu and LUMINE: operator access instructions via JR South Gate. The gate button lives inside
// the access details; .atlas-route stays the mapped station exit only and is hidden for these stores.
async function gateAccessFlow(page: Page, info: TestInfo, store: RegExp, dismiss: "escape" | "button", enterInterior: boolean) {
  await open(page, "/?station=ikebukuro&jump=central&lang=ja", info);
  const before = await snapshot(page);
  const select = await openAtlas(page, store);
  const chips = page.locator("[data-level]");
  await expect(chips.first()).toBeVisible({ timeout: 60_000 });
  const level = await chips.first().getAttribute("data-level");
  expect(level).toBeTruthy();
  await selectLevel(page, level!);
  const routeAction = page.locator(".atlas-route");
  const gateRoute = page.locator(".atlas-gate-route");
  const accessClose = page.locator(".atlas-access-close").first();
  const intact = async () => {
    await expect(page.locator(".atlas-close")).toBeVisible();
    await expect(select).toBeVisible();
    await expect.poll(() => isActive(chipOf(page, level!))).toBe(true);
    const now = await snapshot(page);
    expect(now.route).toEqual(before.route);
    expect(Math.hypot(now.avatar.x - before.avatar.x, now.avatar.y - before.avatar.y, now.avatar.z - before.avatar.z)).toBeLessThan(0.01);
    expect(await page.evaluate(() => (window as any).__gteki.mode())).toBe("overview");
  };

  // Entrance details are required and only inform; the mapped-exit action is absent throughout.
  const access = page.locator(".atlas-access").first();
  await expect(access).toBeVisible({ timeout: 60_000 });
  await expect(routeAction).toBeHidden();
  await access.click();
  await expect(accessClose).toBeVisible();
  await expect(gateRoute).toBeVisible();
  await expect(routeAction).toBeHidden();
  const source = page.locator(".atlas-access-source").first();
  if (await source.count()) expect(await source.getAttribute("href"), "entrance source link").toMatch(/^https:\/\//);
  expect(await noHorizontalOverflow(page)).toBe(true);
  if (dismiss === "escape") await page.keyboard.press("Escape");
  else await accessClose.click();
  await expect(accessClose).not.toBeVisible();
  await expect(routeAction).toBeHidden();
  await intact();

  if (enterInterior) {
    const inside = page.locator(".atlas-inside").first();
    await expect(inside).toBeVisible({ timeout: 60_000 });
    await inside.click();
    const interior = page.locator(".atlas-interior");
    await expect(interior).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press("Escape");
    await expect(interior).toBeHidden({ timeout: 30_000 });
    await expect(routeAction).toBeHidden();
    await intact();
  }

  // Reopen access and use the distinct gate button: the real South Gate, no invented exit.
  await access.click();
  await expect(gateRoute).toBeVisible();
  await gateRoute.click({ timeout: 60_000 });
  await expect.poll(async () => (await snapshot(page)).route.to, { timeout: 60_000 }).toBe("jr-south-gate");
  const routed = await snapshot(page);
  expect(routed.route.from).toBeNull();
  const poi = stationData("ikebukuro").pois.find((p) => p.id === "jr-south-gate");
  expect(poi, "jr-south-gate must be a station POI").toBeTruthy();
  expect(poi!.category).toBe("ticket_gate");
  expect(await noHorizontalOverflow(page)).toBe(true);
  // Planner stays usable to pick the missing origin.
  if (!(await page.locator(".panel").isVisible())) await page.locator(".panel-entry").click();
  await expect(page.locator(".panel")).toBeVisible();
  await expect(page.locator(".panel input, .panel select, .panel button").first()).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__gteki.phase())).toBe("ready");
  expect(diag.get(page)!.pageErrors).toEqual([]);
}

test("store interior: Seibu access via JR South Gate, no mapped-exit route, atlas returns intact @phone", async ({ page }, info) => {
  await gateAccessFlow(page, info, /seibu/i, "escape", true);
});

test("store interior: LUMINE Ikebukuro access via JR South Gate, no mapped-exit route @phone", async ({ page }, info) => {
  await gateAccessFlow(page, info, /lumine/i, "button", false);
});

test("Ikebukuro case selector follows the mounted floor and leaves the station in place @phone", async ({ page }, info) => {
  await open(page, "/?station=ikebukuro&jump=central&lang=en", info);
  const before = await snapshot(page);
  const store = await openAtlas(page, /tobu/i);
  for (const [level, count] of [["1F", 22], ["B1", 98]] as const) {
    if (level === "B1") await pickStore(store, /seibu/i);
    await selectLevel(page, level);
    await page.locator(".atlas-inside").click();
    const stage = page.locator('.atlas-interior[data-state="ready"] .atlas-interior-stage');
    await expect(stage.locator("canvas")).toHaveAttribute("data-level", level, { timeout: 120_000 });
    await page.locator('.atlas-viewpoint[data-viewpoint="display"]').click();
    const cases = stage.locator("select");
    await expect(cases).toBeVisible();
    await expect(cases.locator("option")).toHaveCount(count);
    const first = await cases.inputValue();
    await cases.selectOption({ index: count - 1 });
    await expect(cases).not.toHaveValue(first);
    await expect(stage.locator("canvas")).toHaveAttribute("data-viewpoint", "display");
    await expect.poll(() => noHorizontalOverflow(page)).toBe(true);
    await page.locator('.atlas-viewpoint[data-viewpoint="aisle"]').click();
    await expect(cases).toBeHidden();
    await page.locator(".atlas-inside-close").click();
    await expect(stage).not.toBeVisible();
  }
  const after = await snapshot(page);
  expect(after.route).toEqual(before.route);
  expect(after.avatar).toEqual(before.avatar);
});

test("Ikebukuro upper galleries redraw each restaurant and keep service listings on the right floor @phone", async ({ page }, info) => {
  await open(page, "/?station=ikebukuro&next=1&lang=en&qaSceneQuery=1", info);
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  const before = await snapshot(page);
  await page.locator(".central-open").click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Shopping", exact: true }).click();
  const tobu = page.locator('.central-picker [data-store="tobu-ikebukuro"]');
  await tobu.locator("summary").click();
  await tobu.locator(".cp-atlas").click();
  const store = page.locator("select.atlas-store");
  await expect(store).toBeVisible({ timeout: 60_000 });
  for (const [id, level, detail, count, last] of [
    ["ikebukuro-parco", "8F", "gallery-screen", 10, "和食・酒 えん"],
    ["lumine-ikebukuro", "10F", "gallery-reception", 11, "エステティックサロン ソシエ"],
  ] as const) {
    await store.selectOption(id);
    await page.locator(`.atlas-chip[data-level="${level}"]`).first().click();
    await page.locator(".atlas-inside").click();
    const stage = page.locator('.atlas-interior[data-state="ready"] .atlas-interior-stage');
    const canvas = stage.locator("canvas"), selector = stage.locator("select");
    await expect(canvas).toHaveAttribute("data-level", level, { timeout: 120_000 });
    await expect(canvas).toHaveAttribute("data-store", id);
    await expect(canvas).toHaveAttribute("data-detail", detail);
    await expect(canvas).toHaveAttribute("data-detail-bays", String(count));
    const frames = async () => Number(await canvas.getAttribute("data-frames"));
    const aisleFrame = await frames();
    await page.locator('.atlas-viewpoint[data-viewpoint="display"]').click();
    await expect.poll(frames).toBeGreaterThan(aisleFrame);
    await expect(selector.locator("option")).toHaveCount(count);
    for (let index = 1; index < count; index++) {
      const frame = await frames();
      await selector.selectOption({ index });
      await expect.poll(frames).toBeGreaterThan(frame);
    }
    await expect(selector).toHaveValue(last);
    await expect.poll(() => noHorizontalOverflow(page)).toBe(true);
    await page.locator('.atlas-viewpoint[data-viewpoint="aisle"]').click();
    await expect(selector).toBeHidden();
    await page.locator(".atlas-inside-close").click();
    await expect(stage).not.toBeVisible();
  }
  expect(await snapshot(page)).toEqual(before);
  expect(diag.get(page)!.pageErrors).toEqual([]);
});

test("Seibu Annex and the closed Book Wing stay separate from the station and each other @phone", async ({ page }, info) => {
  await open(page, "/?station=ikebukuro&next=1&lang=en&qaSceneQuery=1", info);
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  const before = await snapshot(page);
  await page.locator(".central-open").click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Shopping", exact: true }).click();
  const seibu = page.locator('.central-picker [data-store="seibu-ikebukuro"]');
  await seibu.locator("summary").click();
  await seibu.locator(".cp-atlas").click();
  await page.locator('.atlas-chip[data-level="1F"].is-directory').click({ timeout: 60_000 });
  await expect(page.locator(".atlas-access")).toBeHidden();
  await expect(page.locator(".atlas-inside")).toBeHidden();
  const ready = page.locator('.atlas-interior[data-state="ready"] canvas');
  const assertView = async (wing: string, level: string) => {
    await expect(ready).toHaveAttribute("data-level", level, { timeout: 60_000 });
    await expect(ready).toHaveAttribute("data-wing", wing);
    await expect(ready).toHaveAttribute("data-triangles", /^[1-9]\d+$/);
    await expect.poll(() => noHorizontalOverflow(page)).toBe(true);
  };
  await page.locator(".atlas-books").click();
  await assertView("books", "1F");
  await expect(page.locator(".atlas-ride")).toHaveCount(0);
  await expect(page.locator(".atlas-interior-note")).toContainText("closed 4 Oct 2026");
  await expect(page.locator(".atlas-interior-next")).toBeDisabled();
  await page.locator(".atlas-interior-prev").click();
  await assertView("books", "B1");
  await page.locator('.atlas-viewpoint[data-viewpoint="display"]').click();
  await expect(ready).toHaveAttribute("data-viewpoint", "display");
  await page.locator(".atlas-inside-close").click();
  await expect(page.locator(".atlas-books")).toBeFocused();
  await page.locator(".atlas-annex").click();
  await assertView("annex", "1F");
  await page.locator('.atlas-viewpoint[data-viewpoint="display"]').click();
  const ride = page.locator(".atlas-ride");
  await expect(ride).not.toHaveAttribute("aria-pressed", /.+/);
  await ride.click();
  await expect(page.locator('.annex-visit[data-level="1F"]')).toHaveAttribute("data-state", "ready", { timeout: 60_000 });
  await page.keyboard.press("Escape");
  await expect(ride).toBeFocused();
  await expect(ready).toHaveAttribute("data-viewpoint", "display");
  await page.locator(".atlas-interior-prev").click();
  await assertView("annex", "B1");
  await expect(page.locator(".atlas-interior-note")).toContainText("final day 31 Dec 2026");
  await page.locator(".atlas-inside-close").click();
  await expect(page.locator(".atlas-annex")).toBeFocused();
  expect(await snapshot(page)).toEqual(before);
});
