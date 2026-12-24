import { expect, test, type Page } from "@playwright/test";
// The desktop project also collects @phone specs. Exercise the short touch landscape rules there too.
test.use({ trace: "off", hasTouch: true });

/** Phone route sheet: Start / Walk here / Overview are fully visible and tappable on first load (no scrolling), at points
 *  on the way down and at scroll end; the sheet still scrolls to its last line, and nothing is covered at scroll end nor
 *  behind the credit line. Each failure message carries the geometry and the element actually hit (`diag`). */
const sizes = [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 667, height: 375 }, { width: 844, height: 390 }];
const q = (lang: string) => `/?station=shinjuku&qaSceneQuery=1&lang=${lang}&open=search&next=1&from=poi:exit:1&to=poi:platform:oedo`;
const BTN = ".card.route .actions > button";

/** Wait on observable state, not time: fonts loaded, running finite animations in the sheet done, then layout (sheet,
 *  actions, planner, HUD rects and the sheet's scroll metrics) unchanged across two animation frames. */
async function settle(page: Page, what: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate(() => Promise.all((document.querySelector(".sheet.open")?.getAnimations({ subtree: true }) ?? [])
    .filter((a) => a.playState === "running" && Number(a.effect?.getTiming().iterations) !== Infinity)
    .map((a) => a.finished.catch(() => null))).then(() => undefined));
  await expect.poll(() => page.evaluate(() => new Promise<boolean>((done) => {
    const sig = () => {
      const s = document.querySelector<HTMLElement>(".sheet.open");
      if (!s) return "";
      const rs = [s, s.querySelector(".card.route .actions"), document.querySelector(".panel"), document.querySelector(".hud")];
      return `${rs.map((e) => (e ? JSON.stringify(e.getBoundingClientRect()) : "-")).join()}|${s.scrollTop}|${s.scrollHeight}|${s.clientHeight}`;
    };
    const a = sig();
    requestAnimationFrame(() => requestAnimationFrame(() => done(a !== "" && a === sig())));
  })), { message: `layout settles (${what})`, timeout: 15_000 }).toBe(true);
}

const probe = (page: Page) => page.evaluate((btnSel) => {
  const s = document.querySelector(".sheet.open") as HTMLElement, sr = s.getBoundingClientRect();
  const cr = (document.querySelector("footer.credit-line") as HTMLElement | null)?.getBoundingClientRect();
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const box = (r?: DOMRect | null) => (r ? [r.left, r.top, r.right, r.bottom].map(r1) : null);
  const id = (e: Element | null) => (!e ? "none" : `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${[...e.classList].map((c) => `.${c}`).join("")}`);
  const at = (e: Element) => {
    const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { ok: !!t && e.contains(t), hit: `${id(t)} < ${id(t?.parentElement ?? null)}`, rect: box(r) };
  };
  const btns = [...s.querySelectorAll(btnSel)];
  const last = [...s.querySelectorAll(".card.route > *")].pop()!, lr = last.getBoundingClientRect();
  const actEl = s.querySelector(".card.route .actions") as HTMLElement, act = actEl.getBoundingClientRect();
  const app = document.querySelector(".app") as HTMLElement, cs = getComputedStyle(s), rail = document.querySelector(".hud .rail-launch");
  const shown = (sel: string) => { const e = document.querySelector(sel); return e && getComputedStyle(e).display !== "none" && !(e as HTMLElement).hidden ? box(e.getBoundingClientRect()) : null; };
  const bs = btns.map((b) => ({ text: (b.textContent ?? "").trim(), ...at(b) }));
  const diag = {
    vp: [innerWidth, innerHeight, devicePixelRatio], mode: app.dataset.mode, panel: app.dataset.panel,
    media: Object.fromEntries(["(max-width: 720px)", "(pointer: coarse)", "(pointer: coarse) and (max-height: 480px)"].map((m) => [m, matchMedia(m).matches])),
    sheet: { rect: box(sr), top: r1(s.scrollTop), client: s.clientHeight, height: s.scrollHeight, maxH: cs.maxHeight, z: cs.zIndex },
    actions: { rect: box(act), pos: getComputedStyle(actEl).position }, buttons: bs,
    last: { el: id(last), ...at(last) }, panelBottom: app.style.getPropertyValue("--panel-bottom"),
    planner: shown(".panel"), hud: shown(".hud"), rail: rail ? { display: getComputedStyle(rail).display, rect: box(rail.getBoundingClientRect()) } : null,
    legend: shown(".greybox-legend"), levels: shown(".station-levels-entry"), identity: shown(".station-identity-card"), credit: box(cr),
  };
  return {
    inside: btns.every((b) => { const r = b.getBoundingClientRect(); return r.left >= sr.left - .5 && r.right <= sr.right + .5 && r.top >= sr.top - .5 && r.bottom <= sr.bottom + .5 && r.width >= 40 && r.height >= 28; }),
    hit: btns.length === 3 && bs.every((b) => b.ok),
    aboveCredit: !cr || sr.bottom <= cr.top + .5,
    creditShown: !cr || cr.bottom <= innerHeight + .5,
    sheetTop: sr.top >= 0,
    lastBelowActions: lr.top >= act.bottom - .5, lastHit: diag.last.ok, lastInside: lr.bottom <= sr.bottom + .5,
    atEnd: Math.abs(s.scrollTop + s.clientHeight - s.scrollHeight) <= 1, scrolls: s.scrollHeight > s.clientHeight + 1,
    titleSeen: (() => { const r = (s.querySelector(".route-head") as HTMLElement).getBoundingClientRect(); return r.top >= sr.top - .5 && r.bottom <= sr.bottom; })(),
    diag: JSON.stringify(diag),
  };
}, BTN);

for (const lang of ["en", "ja"]) for (const size of sizes) {
  test(`@phone route footer ${lang} ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(q(lang));
    await page.waitForFunction(() => (window as any).__gteki?.phase?.() === "ready", null, { timeout: 120_000 });
    const sheet = page.locator(".sheet.open");
    await expect(sheet.locator(BTN)).toHaveCount(3, { timeout: 30_000 });
    const scrollTo = async (frac: number, what: string) => { await sheet.evaluate((s, f) => { s.scrollTop = f * (s.scrollHeight - s.clientHeight); }, frac); await settle(page, what); };
    // Playwright's own hit test (the "receives events" check of a trial click) on each button, Start included, with no
    // scrolling allowed to make it pass: a covered button times out naming the element that intercepts the pointer.
    const tapAll = async (what: string) => {
      const top = await sheet.evaluate((s) => s.scrollTop);
      for (const b of await sheet.locator(BTN).all()) await b.click({ trial: true, timeout: 5_000 });
      expect(await sheet.evaluate((s) => s.scrollTop), `${what}: trial taps needed no scroll`).toBe(top);
    };

    await settle(page, "load");
    const first = await probe(page);
    expect(first.inside, `buttons inside sheet on load ${first.diag}`).toBe(true);
    expect(first.hit, `buttons not covered on load ${first.diag}`).toBe(true);
    expect(first.aboveCredit && first.creditShown && first.sheetTop, `sheet clear of credit line and viewport ${first.diag}`).toBe(true);
    expect(first.titleSeen, `route title visible on load ${first.diag}`).toBe(true);
    await tapAll("load");

    // On the way down the row is pinned at the bottom, in flow, or pinned at the top: never out of the sheet or covered.
    if (first.scrolls) for (const f of [0.25, 0.5, 0.75]) {
      await scrollTo(f, `scroll ${f}`);
      const mid = await probe(page);
      expect(mid.inside && mid.hit, `buttons reachable at scroll ${f} ${mid.diag}`).toBe(true);
    }

    // Scroll to the end until the end holds (the content can still grow, e.g. a late note): an observable condition.
    await expect.poll(async () => { await scrollTo(1, "end"); return (await probe(page)).atEnd; }, { message: "sheet stays at scroll end", timeout: 15_000 }).toBe(true);
    const end = await probe(page);
    expect(end.atEnd || !end.scrolls, `sheet at scroll end ${end.diag}`).toBe(true);
    expect(end.inside && end.hit, `buttons still reachable at scroll end ${end.diag}`).toBe(true);
    expect(end.lastBelowActions && end.lastHit && end.lastInside, `last note not covered by footer ${end.diag}`).toBe(true);
    await tapAll("scroll end");
  });
}
