import { expect, test } from "@playwright/test";

test("walk the two streets and ride one stop out and back @phone", async ({ page, isMobile }) => {
  test.setTimeout(540_000);
  const city = isMobile ? "shinjuku" : "ikebukuro";
  const home = isMobile ? "E27" : "Y09",
    away = isMobile ? "E28" : "Y10";
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1160, height: 680 });
  await page.goto("/?play=" + city + "&lang=en#stamps=" + (isMobile ? "13" : "17"));
  const url = page.url(),
    scene = page.locator("#world");
  const is = (key: string, value: string) => expect(scene).toHaveAttribute("data-" + key, value, { timeout: 150_000 });
  const use = async (selector: string) => {
    if (isMobile) await page.locator(selector).tap({ timeout: 45000 });
    else await page.locator(selector).click({ timeout: 45000 });
  };
  await is("zone", "platform");
  const canvas = await scene.locator("canvas").elementHandle();
  await use("#passage");
  await is("guiding", "true");
  await is("guiding", "false");
  const visit = async (n: number) => {
    await use("#connections");
    await use("#wayfinding button:nth-child(" + n + ")");
    await is("guiding", "true");
    await is("guiding", "false");
  };
  await visit(1);
  await is("district", "8");
  for (const n of [12, 13, 14, 8]) {
    await use("#action");
    await is("guiding", "true");
    await is("guiding", "false");
    await is("district", String(n));
    await is("level", "1F");
  }
  await visit(2);
  await is("station", home);
  await use("#action");
  await is("metro", "running");
  await is("station", away);
  await is("metro", "platform");
  await expect(page.locator("#connections")).toBeHidden();
  await expect(page.locator("#passage")).toContainText("JR");
  // The exit button appears as soon as the cat alights and walks up through
  // the fare gates and the ticket hall to the street above.
  await is("rail", "away");
  await is("level", "B2");
  await expect(page.locator("#exit")).toBeVisible();
  await expect(page.locator("#exit")).toContainText("Exit");
  await use("#exit");
  await is("guiding", "true");
  await is("level", "B1");
  await is("level", "1F");
  await is("guiding", "false");
  await is("away-stop", "0");
  await is("station", away);
  // The guided loop continues around the square, from the button and from E.
  await use("#exit");
  await is("guiding", "true");
  await is("guiding", "false");
  await is("away-stop", "1");
  await use("#action");
  await is("guiding", "true");
  await is("guiding", "false");
  await is("away-stop", "2");
  await expect(page.locator("#connections")).toBeHidden();
  // From the street, the return walks back down, boards and rides home.
  await use("#passage");
  await is("guiding", "true");
  await expect(page.locator("#exit")).toBeHidden();
  await is("level", "B2");
  await is("metro", "running");
  await is("station", home);
  await is("zone", "gates");
  await is("zone", "platform");
  await is("guiding", "false");
  await expect(page).toHaveURL(url);
  expect(await canvas!.evaluate((node) => node === document.querySelector("#world canvas"))).toBe(true);
  await expect(page.locator("#count")).toHaveText("1 / 2");
});

test("ride the Metro line through its stops, between away stops and back to JR @phone", async ({ page, isMobile }) => {
  test.setTimeout(720_000);
  const city = isMobile ? "shinjuku" : "ikebukuro";
  const [home, second, third, far] = isMobile ? ["E27", "E28", "E29", "E30"] : ["Y09", "Y10", "Y11", "Y12"];
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1160, height: 680 });
  await page.goto("/?play=" + city + "&lang=en#stamps=" + (isMobile ? "13" : "17"));
  const url = page.url(),
    scene = page.locator("#world"),
    sheet = page.locator("#metro-sheet");
  const is = (key: string, value: string) => expect(scene).toHaveAttribute("data-" + key, value, { timeout: 150_000 });
  const use = async (selector: string) => {
    if (isMobile) await page.locator(selector).tap({ timeout: 45000 });
    else await page.locator(selector).click({ timeout: 45000 });
  };
  // No two visible controls may overlap.
  const apart = async (...selectors: string[]) => {
    const boxes: { name: string; x: number; y: number; width: number; height: number }[] = [];
    for (const name of selectors) {
      const target = page.locator(name);
      if (!(await target.isVisible())) continue;
      const box = await target.boundingBox();
      if (box) boxes.push({ name, ...box });
    }
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) {
        const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
        expect(overlap, a.name + " overlaps " + b.name).toBe(false);
      }
  };
  const controls = ["#metro-map", "#exit", "#connections", "#circuit", "#passage", "#action", "#explore", "#menu", "#camera"];
  const pick = async (code: string) => {
    await use("#metro-map");
    await expect(sheet).toBeVisible();
    await use(`#metro-sheet [data-to="${code}"]`);
    await expect(sheet).toBeHidden();
    await is("target", code);
  };

  await is("zone", "platform");
  const canvas = await scene.locator("canvas").elementHandle();
  // Down to the home Metro platform, where the line map appears.
  await use("#passage");
  await is("guiding", "true");
  await is("guiding", "false");
  await use("#connections");
  await use("#wayfinding button:nth-child(2)");
  await is("guiding", "true");
  await is("guiding", "false");
  await is("station", home);
  await expect(page.locator("#metro-map")).toBeVisible();
  await apart(...controls);

  // The whole network from this hub: the home line first in line order, then
  // on across the walk at Iidabashi (Y13 ⇄ E06) and the change of platform
  // at Tochomae (E28 ⇄ E28). Fifteen platform codes, fourteen stations;
  // Tochomae is one button and a marker on the other run. This stop is here
  // and can't be chosen.
  await use("#metro-map");
  const codes = (selector: string) =>
    sheet.locator(selector).evaluateAll((all) => all.map((b) => b.getAttribute("data-to") ?? b.textContent));
  const network = isMobile
    ? ["E27", "E28", "E29", "E30", "E01", "E02", "E03", "E04", "E05", "E06", "Y13", "Y12", "Y11", "Y10", "Y09"]
    : ["Y09", "Y10", "Y11", "Y12", "Y13", "E06", "E05", "E04", "E03", "E02", "E01", "E28", "E27", "E29", "E30"];
  await expect(sheet.locator("[data-to]")).toHaveCount(15);
  expect(await codes("[data-to]")).toEqual(network);
  expect(await codes(".run:first-of-type [data-to]")).toEqual(
    isMobile ? [home, second, third, far] : [home, second, third, far, "Y13"],
  );
  expect(new Set(await sheet.locator("[data-to] > span").allTextContents()).size).toBe(14);
  expect(await sheet.locator(".run").evaluateAll((all) => all.map((r) => r.getAttribute("data-line")))).toEqual(
    isMobile ? ["E", "N", "Y"] : ["Y", "N", "E"],
  );
  expect(await sheet.locator(".via").evaluateAll((all) => all.map((v) => v.getAttribute("data-kind")))).toEqual(
    isMobile ? ["platform", "walk"] : ["walk", "platform"],
  );
  expect(await sheet.locator(".marker > b").allTextContents()).toEqual(["E28"]);
  expect((await codes("[data-hub]")).sort()).toEqual(["E27", "Y09"]);
  expect((await codes("[data-junction]")).sort()).toEqual(["E06", "E28", "Y13"]);
  // Neither change is offered at the hub, and no trip is under way.
  await expect(sheet.locator("[data-change]")).toHaveCount(2);
  for (const kind of ["walk", "platform"]) await expect(sheet.locator(`[data-change="${kind}"]`)).toBeHidden();
  await expect(sheet.locator(".trip")).toBeHidden();
  await is("metro-line", isMobile ? "E" : "Y");
  await is("metro-code", home);
  await expect(sheet.locator(`[data-to="${home}"]`)).toHaveAttribute("aria-current", "location");
  await expect(sheet.locator(`[data-to="${home}"]`)).toBeDisabled();
  await expect(sheet.locator(`[data-to="${far}"]`)).toContainText(isMobile ? "Nakano-sakaue" : "Edogawabashi");
  await expect(sheet.locator(".flip")).toBeDisabled();
  await use(`#metro-sheet [data-to="${far}"]`);
  await expect(sheet).toBeHidden();
  await is("target", far);

  // One ride, three stops: the train halts at both stops on the way with the
  // rider aboard, and the signs follow it.
  await is("metro", "running");
  await is("next", second);
  await is("metro", "stopped");
  await is("station", second);
  await is("next", third);
  await is("metro", "running");
  await is("metro", "stopped");
  await is("station", third);
  await is("next", far);
  await is("station", far);
  await is("metro", "platform");
  await is("rail", "away");
  await is("target", "");
  await is("level", "B2");
  await expect(page.locator("#connections")).toBeHidden();
  await expect(page.locator("#passage")).toContainText("JR");

  // Up through the fare gates to the far stop's square.
  await use("#exit");
  await is("guiding", "true");
  await is("level", "B1");
  await is("level", "1F");
  await is("guiding", "false");
  await is("away-stop", "0");
  await is("station", far);
  await apart(...controls);
  if (isMobile) {
    // Landscape keeps the controls and the sheet clear of each other and on screen.
    await page.setViewportSize({ width: 844, height: 390 });
    await apart(...controls);
    await use("#metro-map");
    const box = (await sheet.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(390);
    expect(box.x + box.width).toBeLessThanOrEqual(844);
    await use("#metro-sheet .dismiss");
    await expect(sheet).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
  }

  // A trip chosen on the square can be cancelled on the way down.
  await pick(third);
  await is("guiding", "true");
  await use("#metro-map");
  await expect(sheet.locator(".trip")).toBeVisible();
  await use("#metro-sheet [data-cancel]");
  await is("target", "");
  await is("guiding", "false");
  await is("rail", "away");

  // From one away stop to another: walk back down, board and ride one stop.
  await pick(third);
  await is("level", "B2");
  await is("metro", "running");
  await is("station", third);
  await is("metro", "platform");
  await is("rail", "away");
  await expect(page.locator("#exit")).toBeVisible();

  // Toward the hub, getting off at the stop on the way.
  await pick(home);
  await is("metro", "stopped");
  await is("station", second);
  await expect(page.locator("#action")).toHaveText("Get off", { timeout: 20_000 });
  await use("#action");
  await is("target", second);
  await is("metro", "platform");
  await is("station", second);
  await is("rail", "away");
  await is("target", "");

  // G boards from the platform here and continues to the JR platform.
  await use("#passage");
  await is("target", home);
  await is("metro", "running");
  await is("station", home);
  await is("zone", "gates");
  await is("zone", "platform");
  await is("guiding", "false");
  await expect(page).toHaveURL(url);
  expect(await canvas!.evaluate((node) => node === document.querySelector("#world canvas"))).toBe(true);
  await expect(page.locator("#count")).toHaveText("1 / 2");
});
