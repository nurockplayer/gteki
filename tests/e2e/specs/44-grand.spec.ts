import { expect, test, type Page } from "@playwright/test";

// Keep the real keyboard, controls, collision and navigation. Step the world clock
// between interactions so a slow software renderer doesn't stretch a 600 m walk.
test.use({ viewport: { width: 640, height: 360 } });

// The flow tests drive the clock. Pause the Grand scene as soon as boot finishes,
// before software WebGL can queue frames and stall the next page navigation.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!location.pathname.endsWith("/grand.html")) return;
    const watcher = new MutationObserver(() => {
      if (!document.querySelector(".boot.off")) return;
      watcher.disconnect();
      (window as any).grand.stage.renderer.setAnimationLoop(null);
    });
    watcher.observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
  });
});

async function ready(page: Page) {
  await page.waitForSelector(".boot.off", { state: "attached", timeout: 120_000 });
  return page.evaluate(() => {
    const g = (window as any).grand;
    g.step(0);
    return g.state();
  });
}

async function advance(page: Page, seconds: number, stop: "board" | "door" | "guide" | "swap") {
  return page.evaluate(({ seconds, stop }) => {
    const g = (window as any).grand;
    for (let i = 0; i < seconds * 20; i++) {
      const s = g.state();
      if (s.busy || (stop === "guide" && !s.path) || (stop === "board" && s.zone?.startsWith("train-")) ||
        (stop === "door" && s.options[0]?.startsWith("進入"))) break;
      g.step(.05);
    }
    return g.state();
  }, { seconds, stop });
}

async function settled(page: Page) {
  await page.waitForFunction(() => !(window as any).grand.state().busy, null, { polling: 100 });
  return page.evaluate(() => { const g = (window as any).grand; g.step(0); return g.state(); });
}

for (const [no, line, destination, back] of [[8, "chuo", "tokyo", 12], [15, "yamanote", "ikebukuro", 14]] as const) {
  test(`board track ${no}, open Explorer ${destination} and ride back to Shinjuku`, async ({ page }) => {
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.goto("/grand.html?q=low", { waitUntil: "commit" });
    await ready(page);
    await page.locator(".open").click();
    const row = page.locator(".list .row").filter({ has: page.locator("i", { hasText: new RegExp(`^${no}$`) }) });
    await row.getByRole("button", { name: no === 8 ? "帶路" : "直接前往" }).click();
    if (no === 8) await advance(page, 240, "guide");
    const platform = await settled(page);
    expect(platform).toMatchObject({ world: "shinjuku", zone: "platform", path: 0 });
    if (platform.options.length) {
      expect(platform.options[0]).toContain(`叫 ${no} 番線`);
      await page.keyboard.press("e");
    }
    // No repositioning at the platform. Walk forward from where the map left the rider.
    await page.keyboard.down("w");
    expect((await advance(page, 2, "board")).zone).toBe(`train-${no}`);
    await page.keyboard.up("w");
    await page.keyboard.press("e");
    await advance(page, 3, "swap");
    expect((await settled(page)).world).toBe(`ride:${line}-${destination}`);

    await page.keyboard.press("e");
    await advance(page, 6, "swap");
    await page.waitForURL(url => url.pathname === "/index.html" && url.searchParams.get("station") === destination &&
      url.searchParams.get("via") === "grand", { waitUntil: "commit", timeout: 60_000 });
    // Hold Explorer's automatic rendering too. Its station loader and UI still run.
    await page.waitForFunction(() => {
      const api = (window as any).__gteki;
      if (!api) return false;
      api.holdFrames(true);
      return true;
    });
    await page.waitForFunction(() => (window as any).__gteki?.phase() === "ready", null, { polling: 250, timeout: 120_000 });
    expect(await page.evaluate(() => (window as any).__gteki.scanProbe().explorer.sceneError)).toBeNull();
    await expect(page.locator(".station-select")).toHaveValue(destination);
    const link = page.locator(".grand-return a");
    await expect(link).toHaveAttribute("href", `./grand.html?ride=${line}-shinjuku`);
    await link.click({ timeout: 60_000 });
    expect((await ready(page)).world).toBe(`ride:${line}-shinjuku`);
    await page.keyboard.press("e");
    await advance(page, 6, "swap");
    expect(await settled(page)).toMatchObject({ world: "shinjuku", zone: "platform" });
    await expect(page.locator(".toast")).toContainText(`${back} 番線`);
    expect(errors).toEqual([]);
  });
}

test("the two new department stores have guided street walks and matching exits", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto("/grand.html?q=low", { waitUntil: "commit" });
  await ready(page);
  for (const [id, name] of [["shinjuku-marui-men", "新宿マルイ メン"], ["takashimaya-shinjuku-south", "タイムズスクエア 南館"]] as const) {
    await page.locator(".open").click();
    await page.locator(".tabs button", { hasText: "百貨" }).click();
    await expect(page.locator(".list .row")).toHaveCount(13);
    await page.locator(".list .row", { hasText: name }).getByRole("button", { name: "帶路" }).click();
    const arrival = await advance(page, 400, "guide");
    expect(arrival.path).toBe(0);
    expect(arrival.options[0]).toContain(name);
    await page.locator(".prompt .main").click();
    expect((await settled(page)).world).toMatch(new RegExp(`^store:${id}:`));
    await expect(page.locator(".where b")).toHaveText("1F");
    await page.locator(".prompt button", { hasText: "走出百貨" }).click();
    expect((await settled(page)).options[0]).toContain(name);
    if (id === "shinjuku-marui-men") {
      await page.locator(".open").click();
      await page.locator(".tabs button", { hasText: "車站" }).click();
      await page.locator(".list .row", { hasText: "東西自由通路" }).getByRole("button", { name: "直接前往" }).click();
      expect((await settled(page)).zone).toBe("b1");
    }
  }
  expect(errors).toEqual([]);
});

test("walk into Isetan, take the escalator and open the floor directory", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto("/grand.html?q=low&at=door-isetan-shinjuku-main", { waitUntil: "commit" });
  await ready(page);
  await page.keyboard.down("w");
  expect((await advance(page, 5, "door")).options[0]).toMatch(/^進入.*伊勢丹/);
  await page.keyboard.up("w");
  await page.keyboard.press("e");
  const ground = (await settled(page)).world;
  expect(ground).toMatch(/^store:isetan-shinjuku-main:/);
  await page.evaluate(() => { const g = (window as any).grand, [x, z] = g.plan().core; g.guide({ x: x - 1.5, y: 3, z: z + 1.3 }, true); });
  await advance(page, 120, "swap");
  expect((await settled(page)).world).not.toBe(ground);
  await page.locator(".open").click();
  await expect(page.locator(".tabs button[aria-selected=true]")).toHaveText("樓層");
  await page.locator(".list .row", { has: page.locator("i", { hasText: /^1F$/ }) }).getByRole("button", { name: "前往" }).click();
  expect((await settled(page)).world).toBe(ground);
  await expect(page.locator(".panel.on")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the B1 passage shows both glass shopfronts while the street is hidden", async ({ page }) => {
  await page.goto("/grand.html?q=low", { waitUntil: "commit" });
  await ready(page);
  for (const id of ["keio-shinjuku", "lumine-est-shinjuku"]) {
    await page.evaluate(id => (window as any).grand.at(`door-${id}-b1`), id);
    await settled(page);
    await page.keyboard.down("w");
    const at = await advance(page, 8, "door");
    await page.keyboard.up("w");
    expect(at.options[0]).toContain("B1");
    // A valid prompt and nearby pane centres do not show that the visitor can see the glass.
    // Render the same view twice at low resolution. Keep the depth test against the other geometry.
    const view = await page.evaluate(() => {
      const { scene, camera, renderer } = (window as any).grand.stage;
      const glass: any[] = [];
      scene.getObjectByName("passage-doors").traverseVisible((mesh: any) => {
        if (mesh.isInstancedMesh && mesh.material.transparent) glass.push(mesh);
      });
      const gl = renderer.getContext(), ratio = renderer.getPixelRatio();
      const near = camera.clone();
      near.far = 5;
      near.updateProjectionMatrix();
      const render = () => {
        renderer.render(scene, near);
        const pixels = new Uint8Array(48 * 27 * 4);
        gl.readPixels(24, 13, 48, 27, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      const shadows = renderer.shadowMap.enabled;
      renderer.shadowMap.enabled = false;
      renderer.setViewport(0, 0, 96 / ratio, 54 / ratio);
      try {
        for (const mesh of glass) mesh.visible = false;
        const without = render();
        for (const mesh of glass) mesh.visible = true;
        const withGlass = render();
        let changed = 0;
        for (let i = 0; i < without.length; i += 4) {
          const delta = (c: number) => Math.abs(without[i + c]! - withGlass[i + c]!);
          if (delta(0) + delta(1) + delta(2) >= 12) changed++;
        }
        return { fraction: changed * 4 / without.length, street: scene.getObjectByName("city").visible };
      } finally {
        for (const mesh of glass) mesh.visible = true;
        renderer.shadowMap.enabled = shadows;
        renderer.setViewport(0, 0, gl.drawingBufferWidth / ratio, gl.drawingBufferHeight / ratio);
      }
    });
    expect(view.street, id).toBe(false);
    expect(view.fraction, id).toBeGreaterThan(0.05);
    await page.locator(".prompt .main").click();
    expect((await settled(page)).world).toMatch(new RegExp(`^store:${id}:`));
    await expect(page.locator(".where b")).toHaveText("B1");
    await page.locator(".prompt button", { hasText: "走出百貨" }).click();
    expect((await settled(page)).options[0]).toContain("B1");
  }
});
