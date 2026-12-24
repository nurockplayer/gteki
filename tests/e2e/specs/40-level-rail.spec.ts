import { expect, test, type Page } from "@playwright/test";
test.use({ trace: "off" });

/** Station level panel in short landscape (2026-12-16 JST, draft for tests/e2e/specs/): a right rail that leaves the map
 *  its left side. Checks the rail's box against the top bar, credit line, greybox badge, compass, demo ride button and
 *  sheet; the Explorer's free area (overviewFrame().visibleRect) beside the rail; one level label inside that area;
 *  44 px touch targets on coarse pointers; every control reachable by scrolling the rail and the endpoint pair by Tab.
 *  Portrait and desktop keep their bar and 224 px rail. Safe-area insets cannot be emulated here: check on a device. */
const base = (lang: string, route: boolean) =>
  `/?station=shinjuku&qaSceneQuery=1&lang=${lang}&open=search&next=1${route ? "&from=poi:exit:1&to=poi:platform:oedo" : ""}`;
type Box = { x: number; y: number; w: number; h: number };

async function openLevel(page: Page, lang: string, route: boolean, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto(base(lang, route));
  await page.waitForFunction(() => (window as any).__gteki?.phase?.() === "ready", null, { timeout: 120_000 });
  if (route) await expect(page.locator(".sheet.open .card.route")).toHaveCount(1, { timeout: 30_000 });
  await page.locator(".station-levels-entry").click();
  const floors = page.locator(".station-levels .levels-btn");
  await expect(floors.first()).toBeVisible({ timeout: 30_000 });
  // B1 by its label in either language; otherwise the first level listed (the probe reports which one).
  const b1 = floors.filter({ hasText: /^(B1|地下1階)/ });
  await ((await b1.count()) ? b1.first() : floors.first()).click();
  // Zoom to the first gate, exit or platform listed so the endpoint pair can show (only when the shell marks one).
  const select = page.locator(".station-levels .levels-place");
  if (await select.isVisible()) {
    const value = await select.evaluate((s: HTMLSelectElement) => s.querySelector("optgroup option")?.getAttribute("value") ?? "");
    if (value) await select.selectOption(value);
  }
  // The fit settles when two reads 400 ms apart agree.
  await page.waitForFunction(() => {
    const w = window as any, now = JSON.stringify(w.__gteki.overviewFrame()?.visibleRect ?? null) + w.scrollY;
    const same = w.__levelRailLast === now;
    w.__levelRailLast = now;
    return same;
  }, null, { polling: 400, timeout: 20_000 });
}

const probe = (page: Page) => page.evaluate(() => {
  const vis = (e: Element | null): e is HTMLElement => !!e && (e as HTMLElement).getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden" && getComputedStyle(e).opacity !== "0";
  const box = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const meet = (a: Box, b: Box) => a.x < b.x + b.w - .5 && a.x + a.w > b.x + .5 && a.y < b.y + b.h - .5 && a.y + a.h > b.y + .5;
  const panel = document.querySelector(".station-levels") as HTMLElement, rail = box(panel);
  const others: Record<string, Box | null> = {};
  for (const [k, s] of Object.entries({ topbar: ".topbar", credit: "footer.credit-line", legend: ".greybox-legend", compass: ".overview-compass", ride: ".hud .rail-launch", sheet: ".sheet.open", entries: ".station-levels-entry" })) {
    const e = document.querySelector(s); others[k] = vis(e) ? box(e) : null;
  }
  const frame = (window as any).__gteki.overviewFrame();
  const free: Box | null = frame?.visibleRect ?? null;
  const head = (panel.querySelector(".levels-head") as HTMLElement).getBoundingClientRect();
  // One drawn level label wholly inside the free area and under nothing of the UI.
  const labels = [...document.querySelectorAll(".gteki-labels .poi-label")].filter(vis).map((e) => ({ text: e.textContent?.trim() ?? "", b: box(e) }));
  const inFree = free ? labels.filter(({ b }) => b.x >= free.x - .5 && b.y >= free.y - .5 && b.x + b.w <= free.x + free.w + .5 && b.y + b.h <= free.y + free.h + .5
    && !meet(b, rail) && !Object.values(others).some((o) => o && meet(b, o))) : [];
  // Every control: scrolled into the rail's own view, then hit at its centre.
  const coarse = matchMedia("(pointer: coarse)").matches;
  const controls = [...panel.querySelectorAll<HTMLElement>("button, select")].filter(vis);
  const small: string[] = [], missed: string[] = [];
  for (const c of controls) {
    const r = c.getBoundingClientRect();
    if (r.height < (coarse ? 44 : 32) - .5 || r.width < (coarse ? 44 : 32) - .5) small.push(`${c.className} ${Math.round(r.width)}x${Math.round(r.height)}`);
    // From the rect, not offsetTop: a level button's offsetParent is its positioned <li>, so its offsetTop is ~0.
    if (!c.closest(".levels-head") && panel.scrollHeight > panel.clientHeight + 1) panel.scrollTop += r.top - (head.bottom + 8);
    const q = c.getBoundingClientRect(), t = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2);
    if (!t || !c.contains(t)) missed.push(c.className);
  }
  panel.scrollTop = 0;
  return {
    vw: innerWidth, vh: innerHeight, rail, others, free, frame: frame && { extentShare: frame.extentShare, fitShare: frame.fitShare },
    level: panel.querySelector('.levels-btn[aria-pressed="true"]')?.textContent ?? null,
    overlaps: Object.entries(others).filter(([k, o]) => o && k !== "entries" && meet(rail, o)).map(([k]) => k),
    freeClear: !!free && !meet(free, rail), labels: labels.length, labelsInFree: inFree.map((l) => l.text).slice(0, 5),
    small, missed, scrolls: panel.scrollHeight > panel.clientHeight + 1, endpoints: vis(panel.querySelector(".levels-endpoints")),
  };
});

/** The rail's visible controls in tab (DOM) order; Playwright's `:visible` matches the probe's own filter for these. */
const CONTROLS = ".station-levels :is(button, select):visible";
type FocusState = { n: number; want: string; focused: string; has: boolean; inside: boolean; hit: boolean };
/** Whether the rail's i-th visible control itself has focus, lies in the rail's view under its pinned head (the head's
 *  own close button counts) and is hit at its centre. With `wait`, false until all three hold (for waitForFunction). */
const focusState = ({ i, wait }: { i: number; wait: boolean }): FocusState | false => {
  const p = document.querySelector(".station-levels") as HTMLElement, a = document.activeElement as HTMLElement | null;
  const all = [...p.querySelectorAll<HTMLElement>("button, select")].filter((e) => {
    const q = e.getBoundingClientRect();
    return q.width > 0 && q.height > 0 && getComputedStyle(e).visibility !== "hidden";
  });
  const want = all[i] ?? null, b = p.getBoundingClientRect(), h = p.querySelector(".levels-head")!;
  const r = a?.getBoundingClientRect(), t = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  const s = {
    n: all.length, want: want?.className ?? "", focused: a ? `${a.tagName.toLowerCase()}.${a.className}` : "",
    has: !!want && a === want, inside: !!r && p.contains(a) && (h.contains(a) || r.top >= h.getBoundingClientRect().bottom - .5) && r.bottom <= b.bottom + .5,
    hit: !!t && !!a?.contains(t),
  };
  return wait && !(s.has && s.inside && s.hit) ? false : s;
};
/** Waits (by polling, no fixed sleep) for the i-th control to hold focus in view; on timeout returns its last state. */
async function focusedInView(page: Page, i: number): Promise<FocusState> {
  const h = await page.waitForFunction(focusState, { i, wait: true }, { timeout: 3_000 }).catch(() => null);
  return (h ? await h.jsonValue() : await page.evaluate(focusState, { i, wait: false })) as FocusState;
}
/** The real key that moves focus from the close button to the next control (All floors) in this browser: Tab, else
 *  Option+Tab (WebKit's "highlight each item" key when the platform's Tab skips buttons), else null. */
async function buttonTabKey(page: Page): Promise<string | null> {
  for (const key of ["Tab", "Alt+Tab"]) {
    await page.locator(".station-levels .levels-close").focus();
    await page.keyboard.press(key);
    if ((await page.evaluate(focusState, { i: 1, wait: false }) as FocusState).has) return key;
  }
  return null;
}
/** Every control from the close button to the last (ここまで when shown) receives focus in turn, in the rail's view. */
async function walkFocus(page: Page, step: (i: number) => Promise<void>) {
  const out: string[] = [], n = await page.locator(CONTROLS).count();
  for (let i = 0; i < n; i++) {
    await step(i);
    const s = await focusedInView(page, i);
    if (!(s.has && s.inside && s.hit)) out.push(`#${i} want ${s.want} got ${s.focused} inside=${s.inside} hit=${s.hit}`);
  }
  return { n, out };
}

const rails = [{ width: 667, height: 375 }, { width: 844, height: 390 }, { width: 640, height: 360 }];
for (const lang of ["ja", "en"]) for (const route of [true, false]) for (const size of rails) {
  test(`@phone level rail ${lang} ${route ? "route" : "no-route"} ${size.width}x${size.height}`, async ({ page, browserName }, info) => {
    // desktop-chromium runs @phone specs too: a fine pointer above 720 px keeps the desktop rail (covered below).
    test.skip(size.width > 720 && !info.project.use.hasTouch, "fine pointer above 720 px");
    await openLevel(page, lang, route, size);
    const p = await probe(page);
    info.annotations.push({ type: "level-rail", description: JSON.stringify(p) });
    expect(p.rail.x, "rail on the right").toBeGreaterThan(p.vw * 0.6);
    expect(p.rail.w, "compact rail").toBeLessThanOrEqual(240);
    expect(p.rail.x + p.rail.w, "inside the right edge").toBeLessThanOrEqual(p.vw - 8 + .5);
    expect(p.overlaps, "rail clear of top bar, credit, badge, compass, ride button and sheet").toEqual([]);
    expect(p.freeClear, "Explorer free area left of the rail").toBe(true);
    expect(p.free!.w, "map keeps the width left of the rail").toBeGreaterThanOrEqual(p.vw - p.rail.w - 48);
    expect(p.labelsInFree.length, "a level label inside the free area").toBeGreaterThan(0);
    expect.soft(p.frame?.fitShare ?? 0, "level geometry is not a speck").toBeGreaterThan(0.3);
    expect(p.small, "touch targets").toEqual([]);
    expect(p.missed, "every control reachable in the rail").toEqual([]);
    // Keyboard: real key presses walk every control, close button to ここまで, each focused itself and in view.
    // Chromium projects (desktop keyboard, or one paired with a phone) must Tab to buttons; WebKit may skip them on Tab.
    const key = await buttonTabKey(page);
    info.annotations.push({ type: "level-rail-keyboard", description: key ?? "platform Tab skips buttons" });
    if (browserName !== "webkit") expect(key, "Tab moves from the close button to All floors").toBe("Tab");
    if (key) {
      const walk = await walkFocus(page, async (i) => { if (i === 0) await page.locator(".station-levels .levels-close").focus(); else await page.keyboard.press(key); });
      expect(walk.out, `${key} through all ${walk.n} controls, each in view`).toEqual([]);
    }
    if (key !== "Tab") {
      // A phone without a keyboard, or WebKit's Tab skipping buttons: assistive (direct) focus on each control in
      // turn must bring that control itself into view, and a trial tap (actionability only, nothing dispatched)
      // must find each one visible, stable and the topmost element at its tap point.
      await page.evaluate(() => { (document.querySelector(".station-levels") as HTMLElement).scrollTop = 0; });
      const direct = await walkFocus(page, (i) => page.locator(CONTROLS).nth(i).focus());
      expect(direct.out, `direct focus on all ${direct.n} controls, each in view`).toEqual([]);
      const untapped: string[] = [];
      for (const c of await page.locator(CONTROLS).all()) {
        await (info.project.use.hasTouch ? c.tap({ trial: true, timeout: 5_000 }) : c.click({ trial: true, timeout: 5_000 }))
          .catch(async () => untapped.push(await c.evaluate((e) => e.className)));
      }
      expect(untapped, "every control takes a tap").toEqual([]);
    }
  });
}

test(`@phone level bar portrait 390x844 keeps the bottom bar`, async ({ page }) => {
  await openLevel(page, "ja", true, { width: 390, height: 844 });
  const p = await probe(page);
  expect(p.rail.x).toBeLessThanOrEqual(16);
  expect(p.rail.x + p.rail.w).toBeGreaterThanOrEqual(p.vw - 16);
  expect(p.scrolls, "the bar itself does not scroll").toBe(false);
});

for (const size of [{ width: 1280, height: 800 }, { width: 700, height: 420 }]) {
  test(`level panel desktop ${size.width}x${size.height}`, async ({ page }) => {
    await openLevel(page, "en", true, size);
    const p = await probe(page);
    // 1280: the existing 224 px desktop rail; 700x420 (568–720 landscape, fine pointer): the new compact rail.
    if (size.width > 720) expect(p.rail.w).toBe(224);
    else { expect(p.rail.x).toBeGreaterThan(p.vw * 0.6); expect(p.freeClear).toBe(true); }
    expect(p.missed).toEqual([]);
  });
}

// ---- Ikebukuro route card around the levels panel at 844x390 (2026-12-16 JST) ----
// Short touch landscape wider than 720 px behaves like a phone for the levels entry (planner folds, sheet is dismissed,
// the route and both endpoints stay); a fine pointer keeps the desktop planner and sheet. Whatever sheet is on screen
// has every route action whole inside it and topmost at its centre (never cut off by the sheet's own bound).
const ikebukuro = "/?station=ikebukuro&qaSceneQuery=1&lang=en&open=search&from=exit-22&to=jr-central-gate-2";
const shortLandscape = { width: 844, height: 390 };

async function routeReady(page: Page) {
  await page.setViewportSize(shortLandscape);
  await page.goto(ikebukuro);
  await page.waitForFunction(() => (window as any).__gteki?.phase?.() === "ready", null, { timeout: 120_000 });
  await expect(page.locator(".sheet.open .card.route")).toHaveCount(1, { timeout: 30_000 });
}
/** Route actions of the open sheet that are cut off by the sheet's box or covered at their centre. */
const cutActions = (page: Page) => page.evaluate(() => {
  const sheet = document.querySelector(".sheet.open") as HTMLElement | null;
  if (!sheet) return null;
  const s = sheet.getBoundingClientRect(), out: string[] = [];
  const buttons = [...sheet.querySelectorAll<HTMLElement>(".card.route .actions > button")].filter((b) => b.getClientRects().length > 0);
  for (const b of buttons) {
    const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (r.top < s.top - .5 || r.bottom > s.bottom + .5 || !t || !b.contains(t)) out.push(`${b.className || b.textContent} ${Math.round(r.top)}-${Math.round(r.bottom)} in ${Math.round(s.top)}-${Math.round(s.bottom)}`);
  }
  return { n: buttons.length, out };
});
const endpoints = (page: Page) => page.evaluate(() => ({
  from: (document.querySelector("#gteki-from") as HTMLInputElement | null)?.value ?? "",
  routed: !!(window as any).__gteki?.route?.() || !!document.querySelector(".card.route"),
}));

/** Shown Search / Store floors / Levels entries that are off screen, overlap the open sheet, or are covered at their centre. */
const entryClash = (page: Page) => page.evaluate(() => {
  const s = document.querySelector(".sheet.open")?.getBoundingClientRect(), out: string[] = [];
  const entries = [...document.querySelectorAll<HTMLElement>(".panel-entry, .store-atlas-entry, .station-levels-entry")].filter((e) => e.getClientRects().length > 0);
  for (const e of entries) {
    const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const over = !!s && r.left < s.right - .5 && r.right > s.left + .5 && r.top < s.bottom - .5 && r.bottom > s.top + .5;
    if (over || r.left < 0 || r.right > innerWidth || !t || !e.contains(t)) out.push(`${e.className} ${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)}`);
  }
  return { n: entries.length, out };
});
const coarseShort = (page: Page) => page.evaluate(() => matchMedia("(pointer: coarse) and (max-height: 480px)").matches);

test(`@phone ikebukuro 844x390 open planner: route actions whole in the sheet (WebKit and Chromium)`, async ({ page }) => {
  await routeReady(page);
  // A drawn URL route folds the planner on a coarse short landscape (foldForLevelRoute); a fine pointer keeps it open.
  // The open planner is then reopened by its Search entry, and the suggestion list its focus opens is closed.
  const coarse = await coarseShort(page);
  await expect(page.locator(".app")).toHaveAttribute("data-panel", coarse ? "folded" : "open");
  if (coarse) {
    await page.locator(".panel-entry").click();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(page.locator(".panel .results[role='listbox']")).toHaveCount(0);
  }
  expect(await page.locator(".app").getAttribute("data-panel")).toBe("open");
  expect((await entryClash(page)).out, "Store floors / Levels clear of the sheet with the planner open").toEqual([]);
  const c = await cutActions(page);
  expect(c?.n, "route actions shown").toBeGreaterThan(0);
  expect(c?.out, "no action cut off or covered with the planner open").toEqual([]);
  // The open planner keeps the sheet below it: they do not overlap.
  const gap = await page.evaluate(() => {
    const p = document.querySelector(".panel")!.getBoundingClientRect(), s = document.querySelector(".sheet.open")!.getBoundingClientRect();
    return s.top - p.bottom;
  });
  expect(gap, "sheet starts under the planner").toBeGreaterThanOrEqual(-.5);
});

// Reproduction (2026-12-16 JST): the URL route folds the planner on load; the folded sheet rose under the top bar, so
// Search / Store floors printed over the route header and the sheet covered (intercepted taps on) the Levels entry.
test(`@phone ikebukuro 844x390 touch: route folds the planner on load, entry row clear of the sheet, Levels taps open`, async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "real touch landscape only");
  await routeReady(page);
  test.skip(!(await coarseShort(page)), "needs (pointer: coarse) at 844x390");
  await expect(page.locator(".card.route .actions button.primary")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".app")).toHaveAttribute("data-panel", "folded");
  await expect(page.locator(".sheet.open .card.route")).toHaveCount(1);
  const e = await entryClash(page);
  expect(e.n, "Search, Store floors and Levels shown").toBe(3);
  expect(e.out, "entry row whole, clear of the route sheet and topmost").toEqual([]);
  const head = await page.evaluate(() => {
    const h = document.querySelector(".sheet.open .card.route .route-head")!.getBoundingClientRect();
    return !!document.elementFromPoint(h.x + h.width / 2, h.y + Math.min(h.height / 2, 12))?.closest(".sheet");
  });
  expect(head, "route header not printed over").toBe(true);
  expect((await cutActions(page))?.out, "route actions whole in the folded sheet").toEqual([]);
  await page.locator(".station-levels-entry").tap({ timeout: 5_000 });
  await expect(page.locator(".station-levels-entry")).toHaveAttribute("aria-expanded", "true");
});

test(`@phone ikebukuro 844x390 coarse pointer: levels entry folds the planner and dismisses the sheet, route kept`, async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "coarse pointer only");
  await routeReady(page);
  const before = await endpoints(page);
  await page.locator(".station-levels-entry").click();
  const floors = page.locator(".station-levels .levels-btn");
  await expect(floors.first()).toBeVisible({ timeout: 30_000 });
  const b1 = floors.filter({ hasText: /^(B1|地下1階)/ });
  await ((await b1.count()) ? b1.first() : floors.first()).click();
  await expect(page.locator(".app")).toHaveAttribute("data-panel", "folded");
  // No half-cut sheet is left over the levels panel; whatever is shown has whole actions.
  await expect(page.locator(".sheet.open")).toHaveCount(0);
  expect(await cutActions(page)).toBeNull();
  // The route and endpoints are untouched: the planner reopens with both ends and the route card.
  await page.locator(".station-levels .levels-close").click();
  await page.locator(".panel-entry").click();
  await expect(page.locator(".app")).toHaveAttribute("data-panel", "open");
  expect((await endpoints(page)).from).toBe(before.from);
  expect((await endpoints(page)).routed).toBe(true);
});

test(`@phone ikebukuro 844x390 coarse pointer: folded planner (rotated from portrait) leaves whole route actions`, async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "coarse pointer only");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ikebukuro);
  await page.waitForFunction(() => (window as any).__gteki?.phase?.() === "ready", null, { timeout: 120_000 });
  await expect(page.locator(".sheet.open .card.route")).toHaveCount(1, { timeout: 30_000 });
  // Fold the planner (as the levels entry or the Search toggle does), then rotate to the short landscape.
  await page.locator("#gteki-to").focus();
  for (let i = 0; i < 2 && (await page.locator(".app").getAttribute("data-panel")) === "open"; i++) await page.keyboard.press("Escape");
  await expect(page.locator(".app")).toHaveAttribute("data-panel", "folded");
  await page.setViewportSize(shortLandscape);
  if (await page.locator(".sheet.open").count()) {
    const c = await cutActions(page);
    expect(c?.out, "folded sheet has room for whole actions").toEqual([]);
  }
});

test(`@desktop ikebukuro 844x390 fine pointer keeps the desktop planner and sheet through the levels entry`, async ({ page }, info) => {
  test.skip(!!info.project.use.hasTouch, "fine pointer only");
  await routeReady(page);
  await page.locator(".station-levels-entry").click();
  await expect(page.locator(".station-levels .levels-btn").first()).toBeVisible({ timeout: 30_000 });
  // The desktop layout is untouched: the sheet stays open and is not dismissed by the levels entry.
  await expect(page.locator(".sheet.open .card.route")).toHaveCount(1);
});
