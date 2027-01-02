import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { ARTIFACTS, installBootFrameProbe, overlayGrid, PROBE_SCRIPT, save, settleFrames, waitBootLift, watch, type Diagnostics } from "../lib/gteki";

type PhaseTimeline = { timeline: { t: number; phase: string }[]; maxRafGapMs: number };
const records = new WeakMap<Page, { diagnostics: Diagnostics; pages: PhaseTimeline[] }>();
// Software-rendered CI loads plus 60 s frame-settle waits run 4+ min per test; the 240 s default tore the browser down (#1376).
test.describe.configure({ timeout: 480_000 });

async function collectTimeline(page: Page): Promise<PhaseTimeline | null> {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      page.evaluate(() => (window as any).__coldOpenPhase ?? null),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 2_000); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer!);
  }
}

test.beforeEach(async ({ page }, info) => {
  // Startup errors are expected with WebGL disabled; keep them out of diagnostics.
  const diagnostics = info.title === "no WebGL (J14) @phone"
    ? { console: [], pageErrors: [], failedRequests: [] }
    : watch(page);
  records.set(page, { diagnostics, pages: [] });
  await installBootFrameProbe(page);
  await page.addInitScript(() => {
    const w = window as any;
    const record = w.__coldOpenPhase = { timeline: [], maxRafGapMs: 0 };
    let lastPhase: string | undefined;
    setInterval(() => {
      const phase = w.__gteki?.phase();
      if (phase !== undefined && phase !== lastPhase) {
        record.timeline.push({ t: Math.round(performance.now()), phase });
        lastPhase = phase;
      }
    }, 250);
    let lastFrame: number | undefined;
    const frame = (t: number) => {
      if (lastFrame !== undefined) record.maxRafGapMs = Math.max(record.maxRafGapMs, Math.round(t - lastFrame));
      lastFrame = t;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
});

test.afterEach(async ({ page }, info) => {
  const record = records.get(page)!;
  const current = await collectTimeline(page);
  if (current) record.pages.push(current);
  const timeline = record.pages.flatMap((entry) => entry.timeline);
  const maxRafGapMs = Math.max(0, ...record.pages.map((entry) => entry.maxRafGapMs));
  console.log(`[cold-open-phase] ${info.project.name} ${info.title}: ${timeline.map(({ t, phase }) => `${t}:${phase}`).join(",")} maxRafGapMs=${maxRafGapMs}`);
  if (info.status !== info.expectedStatus) {
    const file = save(info, "diagnostics", { timeline, maxRafGapMs, ...record.diagnostics });
    await info.attach("diagnostics", { path: file, contentType: "application/json" });
  }
});

async function ready(page: Page, url: string, info: TestInfo) {
  const previous = await collectTimeline(page);
  if (previous) records.get(page)!.pages.push(previous);
  await page.addInitScript(PROBE_SCRIPT);
  await page.goto(url);
  await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { timeout: 120_000, polling: 250 });
  await waitBootLift(page, info);
}

function recordJ14(info: TestInfo, record: Record<string, unknown>) {
  const out = path.join(ARTIFACTS, "journey", info.project.name);
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, "j14.json");
  const previous = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { j14: {} };
  const j14 = { ...previous.j14, ...record };
  fs.writeFileSync(file, JSON.stringify({ j14 }, null, 2));
  console.log(`J14 (report): ${info.project.name} ${JSON.stringify(j14)}`);
}

test("home starts the Yamanote rally and offers both stations @phone", async ({ page }) => {
  // The rally lives on explicit ?play=ikebukuro; bare / is the real Explorer.
  await page.goto("/?play=ikebukuro");
  await expect(page.locator("#curtain")).toHaveClass(/ready/, { timeout: 120_000 });
  await expect(page.locator("#world canvas")).toBeVisible();
  await expect(page.locator("#ja")).toHaveText("池袋");
  await expect(page.locator("#explore")).toHaveAttribute("href", /station=ikebukuro.*jump=central/);
  await page.locator("#menu").click({ timeout: 60_000 });
  await expect(page.locator("#shinjuku")).toHaveAttribute("href", /play=shinjuku/);
  await expect(page.locator("#connect")).toHaveAttribute("href", /open=search/);
  await page.locator("#stroll").click({ timeout: 60_000 });
  await expect(page.locator("#takeover")).toBeVisible();
  await page.keyboard.press("w");
  await expect(page.locator("#takeover")).toBeHidden();
  await page.locator("#menu").click({ timeout: 60_000 });
  await page.locator("#credits summary").click({ timeout: 60_000 });
  await expect(page.locator("#attribution")).toContainText("Fripouille");
  for (const label of ["3d modelling my cat: Fripouille", "guillaume bolis", "CC BY 4.0"]) {
    await expect(page.getByRole("link", { name: label })).toHaveAttribute("href", /^https:\/\//);
  }
  const current = await page.locator("html").getAttribute("lang");
  const next = current === "ja" ? "en" : "ja";
  await page.locator(`.languages a[lang="${next}"]`).click({ timeout: 60_000 });
  await expect(page.locator("html")).toHaveAttribute("lang", next);
  await expect(page.locator("#explore")).toHaveText(next === "ja" ? "駅構内へ" : "Explore");
  await expect(page.locator("#curtain")).toHaveClass(/ready/, { timeout: 120_000 });
  await page.locator("#menu").click({ timeout: 60_000 });
  await page.locator("#route").click({ timeout: 60_000 });
  await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { timeout: 120_000, polling: 250 });
  const route = await page.evaluate(() => {
    const g = (window as any).__gteki;
    return { ok: g.route()?.ok, ...g.routeEndpoints() };
  });
  expect(route).toMatchObject({ ok: true, from: "jr-central-gate-1", to: "jr-platform-6" });
  await page.locator(".sheet .card.route button.primary").click({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.mode())).toBe("guide");
});

test("guide, stamp, board, stamp again and restart the rally @phone", async ({ page, isMobile }) => {
  // Exercise both durable progress and browsers where storage writes are refused.
  if (isMobile) await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "gteki.jy.stamps") throw new DOMException("Storage blocked", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  await page.setViewportSize({ width: 360, height: 540 });
  await page.goto("/?play=ikebukuro&lang=en");
  const action = page.locator("#action");
  const use = async (label: string) => {
    await expect(action).toHaveText(label, { timeout: 120_000 });
    await action.click({ timeout: 60_000 });
  };
  await use("Guide");
  await use("Stamp");
  await expect(page.locator("#count")).toHaveText("1 / 2");
  if (isMobile) await expect(page.locator("#temporary")).toBeVisible();
  else expect(await page.evaluate(() => localStorage.getItem("gteki.jy.stamps"))).toBe("13");
  await use("Guide");
  await use("Shinjuku");
  await expect(page.locator("#ja")).toHaveText("新宿", { timeout: 120_000 });
  await expect(page.locator("#count")).toHaveText("1 / 2", { timeout: 120_000 });
  await use("Guide");
  await use("Stamp");
  await expect(page.locator("#count")).toHaveText("2 / 2");
  await page.locator("#menu").click({ timeout: 60_000 });
  await page.locator("#again").click({ timeout: 60_000 });
  await expect(page.locator("#count")).toHaveText("0 / 2");
  await expect(page.locator(".collected")).toHaveCount(0);
});

test("release hygiene (J14) @phone", async ({ page }, info) => {
  await ready(page, "/?station=shinjuku", info);
  const primary = page.locator(".cold-open .primary");
  await expect(primary).toBeVisible();
  await page.locator(".credit-btn").click({ timeout: 60_000 });
  const coverage = page.locator("dialog.coverage");
  await expect(coverage).toBeVisible();
  const links = await coverage.locator("a[href]:visible").evaluateAll((anchors) => anchors.map((anchor) => ({
    text: anchor.textContent?.trim(),
    host: new URL((anchor as HTMLAnchorElement).href).host,
  })));
  await coverage.locator(".close").click({ timeout: 60_000 });
  await expect(coverage).toBeHidden();
  const before = { lang: await page.locator("html").getAttribute("lang"), primary: await primary.innerText() };
  await page.locator("button.lang").click({ timeout: 60_000 });
  const after = { lang: await page.locator("html").getAttribute("lang"), primary: await primary.innerText() };
  await page.locator("button.lang").click({ timeout: 60_000 });
  recordJ14(info, { credits: { visibleLinks: links.length, links }, language: { before, after } });
  expect.soft(links.length).toBeGreaterThanOrEqual(1);
  expect([before.lang, after.lang].sort()).toEqual(["en", "ja"]);
  expect(after.primary).not.toBe(before.primary);
  await expect(page.locator("html")).toHaveAttribute("lang", before.lang!);
  await expect(primary).toHaveText(before.primary);
});

test("localizes the 3D POI labels and greybox badge (J13/J14)", async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "/?station=shinjuku&lang=en&from=poi%3Aexit%3A5&to=poi%3Aplatform%3Aoedo", info);
  const labels = page.locator(".gteki-labels .poi-label:visible");
  await expect(labels.first()).toBeVisible();
  expect.soft((await labels.allTextContents()).join("\n")).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);

  await page.locator("button.lang").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  const badge = page.locator(".greybox-legend");
  await expect(badge).toHaveText(/非実測/u);
});

test("directory searches without loading 3D @phone", async ({ page }) => {
  const assets: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/\/(main|scene|three)[.-]|\.(glb|gltf|ktx2|webp|png|jpe?g)$/i.test(path)) assets.push(path);
  });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...args: unknown[]) {
      if (kind.includes("webgl")) {
        document.documentElement.dataset.triedWebgl = "1";
        return null;
      }
      return Reflect.apply(original, this, [kind, ...args]);
    };
  });
  await page.goto("/?directory=1&station=ikebukuro&lang=en");
  const query = page.getByRole("searchbox");
  const results = page.getByRole("list");
  for (const [term, label] of [["AND THE FRIET", "Tobu Department Store"], ["中央2改札", "JR Central Gate 2"], ["35番出口", "Exit 35"]] as const) {
    await query.fill(term);
    await expect(results).toContainText(label);
  }
  await page.getByRole("combobox").selectOption("shinjuku");
  await query.fill("Kinokuniya");
  await expect(results).toContainText(/Kinokuniya/i);
  await expect(page.getByRole("link", { name: "Open the 3D station" })).toHaveAttribute("href", /station=shinjuku/);
  expect(await page.locator("html").getAttribute("data-tried-webgl")).toBeNull();
  // Vite names both the tiny HTML entry and the separate Explorer chunk main-*.js.
  const entry = await page.locator('script[type="module"][src]').evaluate((script) => new URL((script as HTMLScriptElement).src).pathname);
  expect(assets.filter((path) => path !== entry)).toEqual([]);
});

test("no WebGL (J14) @phone", async ({ page }, info) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...args: unknown[]) {
      if (["webgl", "webgl2", "experimental-webgl"].includes(kind)) return null;
      return Reflect.apply(getContext, this, [kind, ...args]);
    };
  });
  const messages = [];
  for (const [lang, title, hint] of [
    ["en", "GTEki failed to start", "Enable hardware acceleration"],
    ["ja", "GTEki を起動できませんでした", "ハードウェアアクセラレーション"],
  ]) {
    await page.goto(`/?lang=${lang}`);
    const message = page.getByRole("alert");
    await expect(message.getByRole("heading")).toHaveText(title!, { timeout: 30_000 });
    await expect(message.locator("p")).toContainText(hint!);
    await expect(message.locator(".startup-error-detail")).toContainText("WebGL");
    messages.push((await message.innerText()).trim());
    await page.locator("#boot-directory").click();
    await expect(page.getByRole("searchbox")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", lang!);
  }
  recordJ14(info, { noWebGL: { message: messages.join("\n") } });
});

test("Shinjuku episode starts loading after first control @phone", async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const card = document.querySelector<HTMLElement>(".cold-open");
      if (!card || card.hidden) return;
      performance.mark("first-control");
      observer.disconnect();
    });
    observer.observe(document, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
  });
  await ready(page, "/?station=shinjuku&next=1", info);
  const bytes = await page.evaluate(() => {
    const control = performance.getEntriesByName("first-control")[0]!.startTime;
    return (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter(entry => entry.responseEnd <= control).reduce((sum, entry) => sum + entry.transferSize, 0);
  });
  console.log(`[episode-cold-open] ${info.project.name}: ${bytes} bytes through first control`);
  const episodeStart = await page.waitForFunction(() => {
    const request = performance.getEntriesByType("resource")
      .find(entry => /\/shinjuku-episode(?:-[^/]+)?\.(?:js|ts)$/.test(new URL(entry.name).pathname));
    const control = performance.getEntriesByName("first-control")[0];
    return request && control ? { request: request.startTime, control: control.startTime } : null;
  }, null, { timeout: 10_000 });
  const { request, control } = await episodeStart.jsonValue();
  expect(request, "The episode module must be requested after the opening controls appear").toBeGreaterThan(control);
  await expect.poll(() => page.evaluate(() => {
    const { world } = (window as any).__gteki.scanProbe().explorer;
    return ["episode-commuter", "episode-fruit-owner"].filter(name => world.getObjectByName(name));
  }), { message: "Both episode actors must attach to the loaded world", timeout: 10_000 })
    .toEqual(["episode-commuter", "episode-fruit-owner"]);
});

test("Swat rolls the B1 tangerine out of the walking line @phone", async ({ page }, info) => {
  const phone = info.project.name.startsWith("phone");
  if (phone) await page.setViewportSize({ width: 320, height: 760 });
  // The fruit owner is on the Exit 1 approach. Gate 1 joins the hall on a different aisle.
  await ready(page, "/?station=shinjuku&next=1&from=poi:exit:1&to=poi:platform:oedo", info);
  expect(await page.evaluate(() => (window as any).__gteki.routeEndpoints())).toMatchObject({
    from: "poi:exit:1", to: "poi:platform:oedo",
  });
  // The first guide frame requests the episode. Render that real frame once,
  // then let the import settle without a queue of full SwiftShader draws.
  // The preceding test covers automatic startup through first control.
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  await page.locator(".sheet .card.route button.primary").click({ timeout: 60_000 });
  expect(await page.evaluate(() => {
    const g = (window as any).__gteki;
    g.goldenFrame();
    return g.mode();
  })).toBe("guide");
  await page.waitForFunction(() => !!(window as any).__gteki.scanProbe().explorer.world.getObjectByName("episode-fruit-owner"),
    null, { polling: 100 });

  const readFruit = () => {
    const e = (window as any).__gteki.scanProbe().explorer;
    const owner = e.world.getObjectByName("episode-fruit-owner");
    const fruit = owner.getObjectByName("episode-tangerine");
    const p = fruit.getWorldPosition(e.pos.clone());
    const toward = owner.worldToLocal(e.pos.clone());
    const chest = owner.getObjectByName("chest").rotation.y;
    const head = owner.getObjectByName("head").rotation.y;
    const error = chest + head - Math.atan2(toward.x, toward.z);
    const paw = (e.avatar.getObjectByName("forepaw_L") ?? e.avatar.getObjectByName("handL")).getWorldPosition(e.pos.clone());
    const bag = owner.getObjectByName("episode-bag");
    const front = bag.children.reduce((near: any, piece: any) => piece.position.z > near.position.z ? piece : near);
    front.geometry.computeBoundingBox();
    const face = front.geometry.boundingBox;
    const rim = front.localToWorld(face.max.clone().setX(0));
    const localPaw = front.worldToLocal(paw.clone());
    const knee = owner.getObjectByName("knee").getWorldPosition(e.pos.clone());
    const shoe = owner.getObjectByName("shoe").getWorldPosition(e.pos.clone());
    const inFrame = (point: typeof p) => point.clone().project(e.camera).toArray().every((value: number) => Math.abs(value) < 1);
    let clearance = Infinity;
    const { pts } = e.guide;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (Math.abs(p.y - a.y) > 0.4 || Math.abs(p.y - b.y) > 0.4) continue;
      const segment = b.clone().sub(a).setY(0);
      if (segment.lengthSq() === 0) continue;
      const offset = p.clone().sub(a).setY(0);
      const t = Math.max(0, Math.min(1, offset.dot(segment) / segment.lengthSq()));
      clearance = Math.min(clearance, offset.addScaledVector(segment, -t).length());
    }
    return {
      inBag: fruit.parent.name === "episode-bag",
      x: p.x, z: p.z, height: p.y - e.pos.y, clearance,
      wallSide: p.z > e.pos.z && Math.hypot(p.x - owner.position.x, p.z - owner.position.z) < 0.3,
      inFrame: inFrame(p),
      contactInFrame: inFrame(rim) && inFrame(paw) && inFrame(shoe),
      rimHeight: rim.y - knee.y,
      pawGap: face.distanceToPoint(localPaw),
      shoulderTurn: chest,
      headError: Math.abs(Math.atan2(Math.sin(error), Math.cos(error))),
    };
  };
  const offerSeconds = await page.evaluate(() => {
    const g = (window as any).__gteki;
    const e = g.scanProbe().explorer;
    const offer = document.querySelector<HTMLButtonElement>('[data-verb="swat"]')!;
    // Start on the B1 approach, then walk the last metres through the normal guide.
    g.seekGuide(39);
    for (let i = 0; offer.hidden && i < 300; i++) e.step(1 / 60, e.timer.getElapsed());
    const offeredAt = e.guide.s;
    let frames = 0;
    while (!offer.hidden && frames < 90) {
      e.step(1 / 60, e.timer.getElapsed());
      frames++;
    }
    g.seekGuide(offeredAt);
    e.step(0, e.timer.getElapsed());
    g.simulate(0);
    return frames / 60;
  });
  const swat = page.locator('[data-verb="swat"]');
  await expect(swat, "Swat must appear as the cat reaches the fruit owner").toBeVisible();
  await expect(swat).toBeInViewport({ ratio: 1 });
  const stillMoving = await page.evaluate(() => {
    const g = (window as any).__gteki;
    const e = g.scanProbe().explorer;
    const offeredAt = e.guide.s;
    g.simulate(0.6);
    return !e.guide.paused && e.guide.s > offeredAt;
  });
  expect(stillMoving, "The guide is still moving after the player has had time to react").toBe(true);
  expect(await swat.isVisible(), "Swat still accepts a click 600 ms after it appears").toBe(true);
  expect(offerSeconds, "Swat stays offered for at least 1.5 seconds along the guide").toBeGreaterThanOrEqual(1.5);
  const before = await page.evaluate(readFruit);
  expect(before.inBag).toBe(true);
  expect(before.inFrame).toBe(true);
  expect(Math.abs(before.rimHeight), "The front rim is level with the owner's knee").toBeLessThan(0.05);
  await swat.click();
  await page.evaluate(() => (window as any).__gteki.simulate(0.45));
  const atStrike = await page.evaluate(readFruit);
  await page.evaluate(() => (window as any).__gteki.simulate(0.05));
  const held = await page.evaluate(readFruit);
  expect(atStrike.inBag && held.inBag, "The tangerine stays in the bag through the paw strike").toBe(true);
  expect(atStrike.contactInFrame, "Basket rim, paw and shoe share the follow frame").toBe(true);
  expect(atStrike.pawGap, "The paw reaches the outside of the basket").toBeLessThan(0.045);
  await page.evaluate(() => (window as any).__gteki.simulate(0.50));
  const rolling = await page.evaluate(readFruit);
  expect(rolling.inBag, "Swat must knock the tangerine out of the bag").toBe(false);
  const reactionOutsideFrame = (frames: number) => {
    const g = (window as any).__gteki;
    const e = g.scanProbe().explorer;
    const owner = e.world.getObjectByName("episode-fruit-owner");
    const head = owner.getObjectByName("head");
    const shoulders = owner.getObjectByName("chest").children.filter((child: any) => child.name === "shoulder");
    const outside = (point: typeof e.pos) => point.project(e.camera).toArray().some((value: number) => Math.abs(value) >= 1);
    const missed = [];
    for (let frame = 1; frame <= frames; frame++) {
      e.step(1 / 60, e.timer.getElapsed());
      const headClipped = head.children.some((mesh: any) => {
        mesh.geometry.computeBoundingBox();
        const { min, max } = mesh.geometry.boundingBox;
        for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
          if (outside(mesh.localToWorld(e.pos.clone().set(x, y, z)))) return true;
        }
        return false;
      });
      if (headClipped || shoulders.some((shoulder: any) => outside(shoulder.getWorldPosition(e.pos.clone())))) missed.push(frame);
    }
    g.simulate(0);
    return missed;
  };
  await page.evaluate(() => (window as any).__gteki.simulate(0.75));
  expect(await page.evaluate(reactionOutsideFrame, 9), "Head and shoulders stay in frame from the start of the turn at 1.76 s").toEqual([]);
  const stopped = await page.evaluate(readFruit);
  if (phone) await expect(page.locator(".minimap"), "The phone minimap yields during the reaction").toBeHidden();
  expect(await page.evaluate(reactionOutsideFrame, 60), "Head and shoulders stay in frame through the turn at 2.90 s").toEqual([]);
  // Read the completed turn before the three-second Swat pose hands motion back to the guide.
  await page.evaluate(() => (window as any).__gteki.simulate(5 / 60));
  const reaction = await page.evaluate(readFruit);
  await page.evaluate(() => (window as any).__gteki.simulate(31 / 60));
  const after = await page.evaluate(readFruit);
  await expect(page.locator(".minimap"), "The minimap is available after the reaction").toBeVisible();
  expect(Math.hypot(stopped.x - rolling.x, stopped.z - rolling.z)).toBeGreaterThan(0.04);
  expect(Math.hypot(after.x - stopped.x, after.z - stopped.z)).toBeLessThan(0.01);
  expect(after.height).toBeCloseTo(0.047, 2);
  expect(after.clearance).toBeGreaterThan(0.18);
  expect(after.wallSide).toBe(true);
  expect(stopped.inFrame).toBe(true);
  expect(before.headError - reaction.headError).toBeGreaterThan(0.6);
  expect(reaction.headError).toBeLessThan(0.1);
  expect(Math.abs(reaction.shoulderTurn - before.shoulderTurn)).toBeGreaterThan(0.15);
});

// Real MLIT ticket gate 1 on B1 (station coordinates, metres).
function expectGateOne(first: { x: number; y: number; z: number }) {
  expect(first.x).toBeCloseTo(-45.93, 1);
  expect(first.y).toBeCloseTo(178.07, 1);
  expect(first.z).toBeCloseTo(-7.8, 1);
}

for (const url of ["/?station=shinjuku", "/?station=shinjuku&next=0", "/?open=world"])
test(`${url}: cold open starts a route and guide @phone`, async ({ page }, info) => {
  await page.setViewportSize(info.project.name === "phone-chromium" ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await page.addInitScript(() => {
    (window as any).__panelSeen = false;
    new MutationObserver(() => {
      const panel = document.querySelector<HTMLElement>(".panel");
      if (panel && getComputedStyle(panel).display !== "none" && (window as any).__gteki?.phase() !== "ready") (window as any).__panelSeen = true;
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await ready(page, url, info);
  await settleFrames(page, "cold open");
  expect(await page.locator("html").getAttribute("data-cold-open")).toBe("1");
  await expect(page.locator(".cold-open")).toBeVisible();
  expect(await page.evaluate(() => (window as any).__panelSeen)).toBe(false);
  expect(await page.locator(".station-select").inputValue()).toBe("shinjuku");
  const state = await page.evaluate(() => {
    const g = (window as any).__gteki;
    return { mode: g.mode(), route: g.route(), endpoints: g.routeEndpoints(), avatar: g.avatar() };
  });
  expect(state.mode).toBe("walk");
  expect(state.route.ok).toBe(true);
  // The landing is inside B1 at the real ticket gate 1, not on the Exit 1 street.
  expect(state.endpoints).toMatchObject({ from: "poi:gate:1", to: "poi:platform:oedo" });
  expect(state.endpoints.from).not.toBe("poi:exit:1");
  expectGateOne(state.endpoints.first);
  expect(Math.hypot(state.avatar.x - state.endpoints.first.x, state.avatar.y - state.endpoints.first.y, state.avatar.z - state.endpoints.first.z)).toBeLessThan(3);
  await expect(page.locator(".panel")).toBeHidden();
  await expect(page.locator(".minimap")).toBeHidden();
  expect(new URL(page.url()).searchParams.has("from")).toBe(false);
  expect(new URL(page.url()).searchParams.has("to")).toBe(false);
  const overlay = await overlayGrid(page);
  expect(overlay.share, `Top overlays: ${JSON.stringify(overlay.top)}`).toBeLessThanOrEqual(info.project.name === "phone-chromium" ? .30 : .20);
  expect(overlay.cat).toBe(true);
  await page.locator(".cold-open .primary").click({ timeout: 60_000 });
  await expect(page.locator(".minimap")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.mode())).toBe("guide");
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.audio().state)).toBe("running");
  await expect(page.locator(".cold-open")).toBeHidden();
  if (url === "/?station=shinjuku&next=0") {
    expect(await page.evaluate(() => Boolean((window as any).__gteki.scanProbe().explorer.world.getObjectByName("episode-fruit-owner")))).toBe(false);
    await expect(page.locator('[data-verb="swat"]')).toBeHidden();
  }
});


for (const url of ["/?station=shinjuku", "/?station=shinjuku&next=0"])
test(`${url}: search opens the destination field @phone`, async ({ page }, info) => {
  await page.addInitScript(() => {
    const attach = setInterval(() => {
      const g = (window as any).__gteki;
      const card = document.querySelector<HTMLElement>(".boot-card");
      if (!g || !card) return;
      clearInterval(attach);
      const hold = () => {
        if (!card.hidden) return;
        g.holdFrames(true);
        observer.disconnect();
      };
      const observer = new MutationObserver(hold);
      observer.observe(card, { attributes: true, attributeFilter: ["hidden"] });
      hold();
    }, 50);
  });
  await ready(page, url, info);
  try {
    await page.locator(".cold-open-search").click({ timeout: 60_000 });
    await expect(page.locator(".panel")).toBeVisible();
    await expect(page.locator("#gteki-to")).toBeFocused();
    await expect(page.locator(".cold-open")).toBeHidden();
    expect(await page.evaluate(() => (window as any).__gteki.mode())).toBe("walk");
  } finally {
    await page.evaluate(() => (window as any).__gteki.holdFrames(false));
  }
});


test("other stations and deep links retain their state @phone", async ({ page }, info) => {
  for (const url of ["/?open=search", "/?open=world&station=ikebukuro"]) {
    await ready(page, url, info);
    expect(await page.evaluate(() => (window as any).__gteki.mode())).toBe("overview");
    await expect(page.locator(".panel")).toBeVisible();
    await expect(page.locator(".cold-open")).toBeHidden();
    await expect(page.locator("#cold-open-poster")).toBeHidden();
    expect(await page.evaluate(() => performance.getEntriesByType("resource").some(r => r.name.includes("cold-open/poster-")))).toBe(false);
  }
  // Ikebukuro's Central jump other than central keeps its own view, with no landing card or poster.
  await ready(page, "/?station=ikebukuro&jump=sunshine", info);
  await expect(page.locator(".cold-open")).toBeHidden();
  await expect(page.locator("#cold-open-poster")).toBeHidden();
  expect(await page.evaluate(() => performance.getEntriesByType("resource").some(r => r.name.includes("cold-open/poster-")))).toBe(false);
  for (const [from, flag] of [["gate:1", ""], ["gate:1", "&open=world"], ["exit:1", ""]]) {
    await ready(page, `/?station=shinjuku&from=poi:${from}&to=poi:platform:oedo${flag}`, info);
    expect(await page.evaluate(() => (window as any).__gteki.route()?.ok)).toBe(true);
    expect(await page.evaluate(() => (window as any).__gteki.routeEndpoints().from)).toBe(`poi:${from}`);
    expect(await page.evaluate(() => (window as any).__gteki.mode())).toBe("overview");
    await expect(page.locator(".cold-open")).toBeHidden();
    await expect(page.locator("#cold-open-poster")).toBeHidden();
    expect(await page.evaluate(() => performance.getEntriesByType("resource").some(r => r.name.includes("cold-open/poster-")))).toBe(false);
  }
});

// Both station landings use the real Explorer. Explicit ?play= stays the rally.
async function expectRealExplorerHome(page: Page) {
  await expect(page.locator("#world")).toHaveCount(0);
  await expect(page.locator("#curtain")).toHaveCount(0);
  await expect(page.locator("#explore")).toHaveCount(0);
  expect(await page.locator("html").getAttribute("data-platform")).toBeNull();
  await expect(page.locator(".cold-open")).toBeVisible();
  await expect(page.locator(".panel")).toBeHidden();
}

test("Shinjuku opens the real Explorer with the B1 gate 1 → Oedo guide @phone", async ({ page }, info) => {
  const url = "/?station=shinjuku&lang=en";
  await page.setViewportSize(info.project.name === "phone-chromium" ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await ready(page, url, info);
  await expectRealExplorerHome(page);
  expect(await page.locator(".station-select").inputValue()).toBe("shinjuku");
  const state = await page.evaluate(() => {
    const g = (window as any).__gteki;
    return { phase: g.phase(), mode: g.mode(), route: g.route(), endpoints: g.routeEndpoints() };
  });
  expect(state.phase).toBe("ready");
  expect(state.mode).toBe("walk");
  expect(state.route.ok).toBe(true);
  expect(state.endpoints).toMatchObject({ from: "poi:gate:1", to: "poi:platform:oedo" });
  expectGateOne(state.endpoints.first);
  await expect(page.locator('.station-switch-link[data-station="shinjuku"]')).toHaveAttribute("aria-current", "page");
  await expect(page.locator('.station-switch-link[data-station="ikebukuro"]')).toHaveAttribute("href", /station=ikebukuro&jump=central&lang=/);
  await expect(page.locator("a.layer-preview")).toHaveAttribute("href", /station=shinjuku&next=0&lang=/);
  await expect(page.locator("a.layer-preview")).toHaveAttribute("data-on", "1");
  expect(new URL(page.url()).searchParams.has("play")).toBe(false);
  await page.locator(".cold-open .primary").click({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.mode())).toBe("guide");
  await expect(page.locator(".cold-open")).toBeHidden();
  await expect(page.locator("#world")).toHaveCount(0);
});

test("real Explorer home: overview button opens the 3D overview @phone", async ({ page }, info) => {
  await ready(page, "/", info);
  await page.locator(".cold-open-overview").click({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.mode())).toBe("overview");
  await expect(page.locator(".cold-open")).toBeHidden();
  await expect(page.locator("#world")).toHaveCount(0);
  // The full map owns the screen on every width: planner folded, one visible click reopens it.
  await expect(page.locator(".panel")).toBeHidden();
  await expect(page.locator(".panel-entry")).toBeVisible();
  await page.locator(".panel-entry").click();
  await expect(page.locator(".panel")).toBeVisible();
});

test("real Explorer home: search button opens the real planner @phone", async ({ page }, info) => {
  await ready(page, "/?lang=en", info);
  await page.locator(".cold-open-search").click({ timeout: 60_000 });
  await expect(page.locator(".panel")).toBeVisible();
  await expect(page.locator("#gteki-to")).toBeFocused();
  await expect(page.locator(".cold-open")).toBeHidden();
  await expect(page.locator("#world")).toHaveCount(0);
});

// Bare Ikebukuro (no jump, no open) opens c_g2 exactly like jump=central, each with the Ikebukuro poster.
for (const url of ["/", "/?lang=en&utm_source=qa", "/?station=ikebukuro&lang=en", "/?station=ikebukuro&jump=central&lang=en"])
test(`${url}: Ikebukuro Central landing without a sample route @phone`, async ({ page }, info) => {
  await ready(page, url, info);
  await expectRealExplorerHome(page);
  await expect(page.locator("html")).toHaveAttribute("lang", url === "/" ? "ja" : "en");
  expect(await page.locator(".station-select").inputValue()).toBe("ikebukuro");
  expect(await page.locator("html").getAttribute("data-cold-station")).toBe("ikebukuro");
  expect(await page.locator("html").evaluate(el => el.style.getPropertyValue("--boot-desktop"))).toContain("cold-open/poster-ikebukuro-");
  const state = await page.evaluate(() => {
    const g = (window as any).__gteki;
    return { phase: g.phase(), mode: g.mode(), route: g.route(), avatar: g.avatar() };
  });
  expect(state.phase).toBe("ready");
  expect(state.mode).toBe("walk");
  expect(state.route).toBeNull();
  expect(Math.hypot(state.avatar.x - (-14), state.avatar.y - 71.5)).toBeLessThan(2);
  const card = page.locator(".cold-open");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-station", "ikebukuro");
  await expect(card.locator(".primary")).toBeHidden();
  await expect(page.locator(".panel")).toBeHidden();
});

test("real Explorer: Ikebukuro Central landing, station switch and preview control @phone", async ({ page }, info) => {
  await ready(page, "/?station=ikebukuro&next=0&jump=central&lang=en", info);
  expect(await page.locator(".station-select").inputValue()).toBe("ikebukuro");
  const state = await page.evaluate(() => {
    const g = (window as any).__gteki;
    return { phase: g.phase(), mode: g.mode(), route: g.route(), avatar: g.avatar() };
  });
  expect(state.phase).toBe("ready");
  expect(state.mode).toBe("walk");
  expect(state.route).toBeNull();
  expect(Math.hypot(state.avatar.x - (-14), state.avatar.y - 71.5)).toBeLessThan(2);
  const card = page.locator(".cold-open");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-station", "ikebukuro");
  await expect(card.locator(".primary")).toBeHidden();
  await expect(card.locator(".cold-open-overview")).toBeVisible();
  await expect(card.locator(".cold-open-search")).toBeVisible();
  await expect(page.locator("#world")).toHaveCount(0);
  await expect(page.locator('.station-switch-link[data-station="ikebukuro"]')).toHaveAttribute("aria-current", "page");
  await expect(page.locator('.station-switch-link[data-station="shinjuku"]')).toHaveAttribute("href", /station=shinjuku&next=0&lang=en/);
  const preview = page.locator("a.layer-preview");
  await expect(preview).toHaveAttribute("data-on", "0");
  await expect(preview).toContainText("Preview");
  await expect(preview).toHaveAttribute("href", /station=ikebukuro&jump=central&lang=en/);
  await preview.click({ noWaitAfter: true });
  await page.waitForURL(url => url.searchParams.get("station") === "ikebukuro" && !url.searchParams.has("next"), { waitUntil: "commit", timeout: 120_000 });
  await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { timeout: 120_000, polling: 250 });
  await expect(preview).toHaveAttribute("data-on", "1");
  await expect(preview).toHaveAttribute("aria-label", /back to verified map/);
  const back = new URL((await preview.getAttribute("href"))!, page.url());
  expect(back.searchParams.get("station")).toBe("ikebukuro");
  expect(back.searchParams.get("lang")).toBe("en");
  expect(back.searchParams.get("next")).toBe("0");
  await preview.click({ noWaitAfter: true });
  await page.waitForURL(url => url.searchParams.get("next") === "0", { waitUntil: "commit", timeout: 120_000 });
  await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { timeout: 120_000, polling: 250 });
  expect(new URL(page.url()).searchParams.get("next")).toBe("0");
  await expect(page.locator("a.layer-preview")).toHaveAttribute("data-on", "0");
  // Back on the standard map: the overview button still opens the 3D overview.
  await expect(page.locator(".cold-open-overview")).toBeVisible({ timeout: 60_000 });
  await page.locator(".cold-open-overview").click({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.mode()), { timeout: 60_000 }).toBe("overview");
  await expect(page.locator(".cold-open")).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as any).__gteki.phase())).toBe("ready");
});

test("Ikebukuro phone topbar keeps the preview switch on row 2 clear of the Central 2 sign @phone", async ({ page }, info) => {
  test.skip(!info.project.name.startsWith("phone"), "phone viewport layout check (#2881)");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const lang of ["en", "ja"] as const) {
    await ready(page, `/?station=ikebukuro&lang=${lang}`, info);
    const layout = await page.evaluate(() => {
      const box = (sel: string) => {
        const r = document.querySelector(sel)!.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width };
      };
      return {
        topbar: box(".topbar"),
        brand: box(".brand"),
        actions: box(".top-actions"),
        switcher: box(".station-switch"),
        preview: box("a.layer-preview"),
      };
    });
    // Row 1: brand + utilities; Row 2: station switch + preview toggle side by side, clear of the Central 2 sign (y >= 103 px).
    expect(Math.abs(layout.switcher.top - layout.preview.top), `${lang}: preview switch stays on row 2 beside station switch`).toBeLessThanOrEqual(4);
    expect(layout.switcher.right, `${lang}: station switch does not overlap preview switch`).toBeLessThanOrEqual(layout.preview.left + 1);
    expect(layout.preview.right, `${lang}: preview switch fits within 390 px viewport`).toBeLessThanOrEqual(390);
    expect(layout.topbar.bottom, `${lang}: two-row topbar stays above Central 2 sign`).toBeLessThanOrEqual(98);
  }
});

