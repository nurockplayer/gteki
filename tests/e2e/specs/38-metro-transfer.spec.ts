import { expect, test, type Page } from "@playwright/test";
import { watch } from "../lib/gteki.ts";

// Across the Metro network from one JR hub to the other (2026-12-14 JST):
// Yurakucho Y09–Y13, a walk at Iidabashi (Y13 ⇄ E06), the Oedo north run
// E06–E01–E28, a change of platform at Tochomae (E28 ⇄ E28) and the Oedo
// run E28–E27. Every ride halts at each stop on the way; no train runs
// through either junction, and both changes stay in the same document. The
// only page load is the single transition at the far hub (?entry=b2).
// Source for the Oedo order: Toei guide 2026, p. 5.

test.use({ trace: "off", video: "off" });

type Row = {
  code: string;
  line: string;
  metro: string;
  changing: string;
  level: string;
  trip: string;
  target: string;
  rail: string;
  guiding: string;
};
const TRAIL = "qa.metro-trail";

// A passive record of #world's Metro attributes, one row per change, kept in
// sessionStorage so the rows before the hub transition survive it. It only
// reads the page; the game never looks at it.
async function record(page: Page) {
  await page.evaluate((key) => {
    sessionStorage.removeItem(key);
    const world = document.getElementById("world")!;
    const rows: Record<string, string>[] = [];
    let last = "";
    const note = () => {
      const d = world.dataset;
      const row = {
        code: d.metroCode ?? "",
        line: d.metroLine ?? "",
        metro: d.metro ?? "",
        changing: d.changing ?? "",
        level: d.level ?? "",
        trip: d.tripTo ?? "",
        target: d.target ?? "",
        rail: d.rail ?? "",
        guiding: d.guiding ?? "",
      };
      const text = JSON.stringify(row);
      if (text === last) return;
      last = text;
      rows.push(row);
      sessionStorage.setItem(key, JSON.stringify(rows));
    };
    note();
    new MutationObserver(note).observe(world, { attributes: true });
  }, TRAIL);
}

let cached: Row[] = [];
async function rows(page: Page) {
  try {
    cached = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) ?? "[]"), TRAIL);
  } catch {
    // The page is between documents; keep the last rows read.
  }
  return cached;
}

// Wait for a row matching `match` at or after row `after`; returns its index,
// so successive calls check the order as well as the states.
async function reach(page: Page, match: Partial<Row>, after: number, timeout = 150_000) {
  let found = -1;
  await expect
    .poll(
      async () => {
        const all = await rows(page);
        found = all.findIndex(
          (row, i) => i >= after && Object.entries(match).every(([k, v]) => row[k as keyof Row] === v),
        );
        return found;
      },
      { timeout, message: "the trail reaches " + JSON.stringify(match) },
    )
    .toBeGreaterThanOrEqual(after);
  return found;
}

// Platforms in the order the cat stood or rode past them (code and service).
const platforms = (all: Row[]) =>
  all.map((r) => r.code + " " + r.line).filter((s, i, list) => i === 0 || s !== list[i - 1]);
// Stops where a running train halted, in order.
const halts = (all: Row[]) =>
  all
    .filter((r) => r.metro === "stopped")
    .map((r) => r.code)
    .filter((s, i, list) => i === 0 || s !== list[i - 1]);

test("ride across both junctions from one JR hub to the other @phone", async ({ page, isMobile }) => {
  test.setTimeout(1_500_000);
  const diagnostics = watch(page);
  let loads = 0;
  page.on("load", () => loads++);
  const navigations: string[] = [];
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) navigations.push(r.url());
  });

  // Desktop rides Y09 → E27 in English; the phone rides back E27 → Y09 in Japanese.
  const city = isMobile ? "shinjuku" : "ikebukuro",
    other = isMobile ? "ikebukuro" : "shinjuku";
  const lang = isMobile ? "ja" : "en",
    stamp = isMobile ? "13" : "17";
  const [home, far] = isMobile ? ["E27", "Y09"] : ["Y09", "E27"];
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1160, height: 680 });
  await page.goto("/?play=" + city + "&lang=" + lang + "#stamps=" + stamp);
  const scene = page.locator("#world"),
    sheet = page.locator("#metro-sheet");
  const is = (key: string, value: string) => expect(scene).toHaveAttribute("data-" + key, value, { timeout: 150_000 });
  const use = async (selector: string) => {
    if (isMobile) await page.locator(selector).tap({ timeout: 45000 });
    else await page.locator(selector).click({ timeout: 45000 });
  };
  const errors = () => [...diagnostics.pageErrors, ...diagnostics.console.filter((m) => m.startsWith("[error]"))];

  await is("zone", "platform");
  const canvas = await scene.locator("canvas").elementHandle();
  const origin = await page.evaluate(() => performance.timeOrigin);
  // Both changes keep the canvas, the document and the URL.
  const sameDocument = async () => {
    const kept = await canvas!.evaluate((node) => node.isConnected && node === document.querySelector("#world canvas"));
    expect(kept).toBe(true);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
    expect(loads).toBe(1);
    expect(navigations).toHaveLength(1);
    expect(errors()).toEqual([]);
  };

  // Down to the home Metro platform.
  await use("#passage");
  await is("guiding", "true");
  await is("guiding", "false");
  await use("#connections");
  await use("#wayfinding button:nth-child(2)");
  await is("guiding", "true");
  await is("guiding", "false");
  await is("station", home);
  await is("metro-line", isMobile ? "E" : "Y");
  await record(page);
  let at = await reach(page, { code: home, metro: "platform", trip: "" }, 0);

  // The far hub is eleven stops and two changes away; one pick plans it all.
  await use("#metro-map");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".trip")).toBeHidden();
  await expect(sheet.locator(`[data-to="${far}"]`)).toHaveAttribute("data-hub", "true");
  const note = isMobile ? "11 駅 · 乗換 2 回" : "11 stops · 2 changes";
  await expect(sheet.locator(`[data-to="${far}"] small`)).toHaveText(note);
  await use(`#metro-sheet [data-to="${far}"]`);
  await expect(sheet).toBeHidden();
  await is("trip-to", far);

  if (!isMobile) {
    // Yurakucho Y09 → Y13, halting at every stop on the way.
    at = await reach(page, { trip: "E27", target: "Y13" }, at);
    for (const code of ["Y10", "Y11", "Y12"]) at = await reach(page, { code, line: "Y", metro: "stopped" }, at);
    // Iidabashi: up to the B1 hall, across to the Oedo, down to its platform.
    at = await reach(page, { code: "Y13", line: "Y", changing: "true", level: "B1" }, at);
    at = await reach(page, { code: "E06", line: "N", changing: "true", level: "B1", metro: "" }, at);
    at = await reach(page, { code: "E06", line: "N", changing: "false", level: "B2", target: "E28", trip: "E27" }, at);
    await sameDocument();
    // The north run back to Tochomae, every stop in turn.
    for (const code of ["E05", "E04", "E03", "E02", "E01"])
      at = await reach(page, { code, line: "N", metro: "stopped" }, at);
    at = await reach(page, { code: "E28", line: "N", changing: "true" }, at);

    // Cancel the trip during the change of platform: it stops there and does
    // not carry on by itself.
    await use("#metro-map");
    await expect(sheet.locator(".trip")).toBeVisible();
    await expect(sheet.locator(".trip .steps li")).toHaveCount(5);
    await expect(sheet.locator(".trip .steps li.done")).toHaveCount(3);
    await expect(sheet.locator('.trip .steps li[aria-current="step"]')).toHaveAttribute("data-kind", "platform");
    await use("#metro-sheet [data-cancel]");
    await expect(sheet).toBeHidden();
    await is("trip-to", "");
    await is("changing", "false");
    await is("guiding", "false");
    await is("target", "");
    await is("rail", "away");
    await is("metro-code", "E28");
    await use("#metro-map");
    await expect(sheet.locator(".trip")).toBeHidden();
    await expect(sheet.locator('[data-to="E28"]')).toHaveAttribute("aria-current", "location");
    await expect(sheet.locator('[data-to="E27"]')).toHaveAttribute("aria-pressed", "false");
    await expect(sheet.locator('[data-change="platform"]')).toBeVisible();
    await expect(sheet.locator('[data-change="platform"]')).toContainText("E28");
    await expect(sheet.locator('[data-change="walk"]')).toBeHidden();
    await is("guiding", "false");
    await is("trip-to", "");
    // Picking the hub again plans from wherever the cat stopped.
    await use('#metro-sheet [data-to="E27"]');
    await expect(sheet).toBeHidden();
    await is("trip-to", "E27");
    at = await reach(page, { code: "E28", line: "E", changing: "false", target: "E27", trip: "E27" }, at);
    await sameDocument();
    at = await reach(page, { code: "E27", line: "E" }, at);
  } else {
    // Oedo E27 → E28, then Tochomae's change of platform to the north run.
    at = await reach(page, { trip: "Y09", target: "E28" }, at);
    at = await reach(page, { code: "E28", line: "E", changing: "true", level: "B1" }, at);
    // Y09 was picked at the bottom of the scrolled sheet. Reopened during the
    // change, it starts at the top: the header, the trip and Cancel are in view
    // before anything scrolls them there. Closing it keeps the trip.
    await use("#metro-map");
    await expect(sheet).toBeVisible();
    await expect.poll(() => sheet.evaluate((node) => node.scrollTop), { timeout: 2000 }).toBe(0);
    await expect(sheet.locator("header")).toBeInViewport();
    await expect(sheet.locator(".trip .trip-head")).toBeInViewport();
    await expect(sheet.locator(".trip [data-cancel]")).toBeInViewport();
    await use("#metro-sheet .dismiss");
    await expect(sheet).toBeHidden();
    await is("trip-to", "Y09");
    at = await reach(page, { code: "E28", line: "N", changing: "true", level: "B1", metro: "" }, at);
    at = await reach(page, { code: "E28", line: "N", changing: "false", level: "B2", target: "E06", trip: "Y09" }, at);
    await sameDocument();
    for (const code of ["E01", "E02"]) at = await reach(page, { code, line: "N", metro: "stopped" }, at);

    // Get off at E03 on the way: the trip ends there and the train does not
    // carry the cat on to Iidabashi.
    at = await reach(page, { code: "E03", line: "N", metro: "stopped" }, at);
    await expect(page.locator("#action")).toHaveText("降りる", { timeout: 20_000 });
    await use("#action");
    await is("trip-to", "");
    at = await reach(page, { code: "E03", line: "N", metro: "platform", trip: "", target: "", rail: "away" }, at);
    await is("station", "E03");

    // Out through the gates to the E03 street, still with no trip.
    await expect(page.locator("#exit")).toBeVisible();
    await use("#exit");
    await is("guiding", "true");
    await is("level", "B1");
    await is("level", "1F");
    await is("guiding", "false");
    await is("away-stop", "0");
    await is("station", "E03");
    await is("metro-line", "N");
    await is("trip-to", "");
    await is("target", "");

    // Walk back down and reboard from the street.
    await use("#metro-map");
    await expect(sheet.locator(".trip")).toBeHidden();
    await expect(sheet.locator('[data-to="E03"]')).toHaveAttribute("aria-current", "location");
    await expect(sheet.locator('[data-to="E03"]')).toBeDisabled();
    await expect(sheet.locator('[data-to="Y09"]')).toHaveAttribute("aria-pressed", "false");
    await expect(sheet.locator('[data-to="Y09"] small')).toHaveText("7 駅 · 乗換 1 回");
    await use('#metro-sheet [data-to="Y09"]');
    await expect(sheet).toBeHidden();
    await is("trip-to", "Y09");
    await is("guiding", "true");
    at = await reach(page, { code: "E03", trip: "Y09", target: "E06", level: "B2" }, at);
    for (const code of ["E04", "E05"]) at = await reach(page, { code, line: "N", metro: "stopped" }, at);

    // Iidabashi: up to the B1 hall, across to the Yurakucho, down to its platform.
    at = await reach(page, { code: "E06", line: "N", changing: "true", level: "B1" }, at);
    at = await reach(page, { code: "Y13", line: "Y", changing: "true", level: "B1", metro: "" }, at);
    at = await reach(page, { code: "Y13", line: "Y", changing: "false", level: "B2", target: "Y09", trip: "Y09" }, at);
    await sameDocument();
    for (const code of ["Y12", "Y11", "Y10"]) at = await reach(page, { code, line: "Y", metro: "stopped" }, at);
    at = await reach(page, { code: "Y09", line: "Y" }, at);
  }

  // At the far hub: one transition to that game's own B2, then a clean URL
  // that keeps the language and the stamps.
  await expect.poll(() => loads, { timeout: 60_000 }).toBe(2);
  expect(navigations).toHaveLength(2);
  expect(Object.fromEntries(new URL(navigations[1]!).searchParams)).toEqual({ play: other, lang, entry: "b2" });
  await is("station", far);
  await is("level", "B2");
  await is("rail", "home");
  await is("metro", "platform");
  await is("metro-line", isMobile ? "Y" : "E");
  await is("trip-to", "");
  const clean = new RegExp("/\\?play=" + other + "&lang=" + lang + "#stamps=" + stamp + "$");
  await expect(page).toHaveURL(clean);
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await expect(page.locator("#count")).toHaveText("1 / 2");
  await expect(page.locator("#s" + stamp)).toHaveClass(/collected/);

  // The whole ride, from the rows recorded before the transition: every
  // platform in order, a halt at every stop on the way, and a change of
  // service only on foot in the B1 hall, never aboard a train.
  const all = await rows(page);
  const westbound = ["Y09 Y", "Y10 Y", "Y11 Y", "Y12 Y", "Y13 Y", "E06 N", "E05 N", "E04 N", "E03 N", "E02 N"];
  westbound.push("E01 N", "E28 N", "E28 E", "E27 E");
  const eastbound = ["E27 E", "E28 E", "E28 N", "E01 N", "E02 N", "E03 N", "E04 N", "E05 N", "E06 N", "Y13 Y"];
  eastbound.push("Y12 Y", "Y11 Y", "Y10 Y", "Y09 Y");
  expect(platforms(all)).toEqual(isMobile ? eastbound : westbound);
  expect(halts(all)).toEqual(
    isMobile
      ? ["E01", "E02", "E03", "E04", "E05", "Y12", "Y11", "Y10"]
      : ["Y10", "Y11", "Y12", "E05", "E04", "E03", "E02", "E01"],
  );
  const switches = all.filter((row, i) => i > 0 && row.line !== all[i - 1]!.line);
  expect(switches.map((r) => r.code + " " + r.line)).toEqual(isMobile ? ["E28 N", "Y13 Y"] : ["E06 N", "E28 E"]);
  for (const row of switches) expect(row).toMatchObject({ changing: "true", level: "B1", metro: "" });

  // On to the JR platform the usual way.
  const arrived = await scene.locator("canvas").elementHandle();
  await use("#passage");
  await is("guiding", "true");
  await is("zone", "gates");
  await is("zone", "platform");
  await is("guiding", "false");
  await is("station", "JY" + stamp);
  await expect(page).toHaveURL(clean);
  expect(await arrived!.evaluate((node) => node === document.querySelector("#world canvas"))).toBe(true);
  expect(loads).toBe(2);
  await expect(page.locator("#curtain")).not.toHaveAttribute("role", "alert");
  expect(errors()).toEqual([]);
});
