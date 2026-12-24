import { expect, test } from "@playwright/test";

test("concourse round trip keeps the live station, cat and stamps @phone", async ({ page, isMobile }) => {
  test.setTimeout(420_000);
  const play = isMobile ? "shinjuku" : "ikebukuro";
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 960, height: 540 });
  await page.goto("/?play=" + play + "&lang=en#stamps=" + (isMobile ? "13" : "17"));
  const scene = page.locator("#world");
  const passage = page.locator("#passage");
  const zone = (name: string) => expect(scene).toHaveAttribute("data-zone", name, { timeout: 140_000 });
  const guiding = (value: boolean) =>
    expect(scene).toHaveAttribute("data-guiding", String(value), { timeout: 120_000 });
  await zone("platform");
  const url = page.url();
  const canvas = await scene.locator("canvas").elementHandle();
  await passage.click({ timeout: 60_000 });
  await guiding(true);
  await page.keyboard.press("w");
  await guiding(false);
  await page.keyboard.press("g");
  await zone("stairs");
  await zone("gates");
  await zone("arcade");
  await guiding(false);
  await expect(passage).toContainText("Platform");
  if (isMobile) {
    await page.touchscreen.tap(195, 417);
  } else {
    // Look along the arcade at eye height. The Travel Store lightbox
    // projects from the wall, in front of the storefront picking plane.
    await page.locator("#camera").click();
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    );
    await page.mouse.click(897, 182);
  }
  await expect(scene).toHaveAttribute("data-shop", isMobile ? "5" : "6", { timeout: 90_000 });
  await guiding(false);
  await expect(page.locator("#hint")).toContainText("B1");
  if (isMobile) await page.locator("#camera").click();
  const circuit = page.locator("#circuit");
  await expect(circuit).toContainText(isMobile ? "Star Clock" : "Owl Square");
  for (const stop of [0, 1, 2, 3, 4, 5, 0]) {
    // The neighboring yakitori sign is visible from the soba counter.
    if (!isMobile && stop === 2) await page.mouse.click(67, 105);
    else await circuit.click();
    await guiding(true);
    await guiding(false);
    await expect(scene).toHaveAttribute("data-district", String(stop));
    await expect(scene).toHaveAttribute("data-shop", "-1");
    await expect(page.locator("#hint")).toContainText("B1");
  }
  // Cross the mural, visit both ends of the fork, then return from the
  // opposite level. Use the actual chooser with touch on the phone tier.
  for (const stop of isMobile ? [6, 8, 9] : [7, 9, 8]) {
    const button = page.locator("#connections");
    const choice = page.locator("#wayfinding button").nth([8, 9, 7, 6].indexOf(stop));
    if (isMobile) {
      await button.tap();
      await choice.tap();
    } else {
      await button.click();
      await choice.click();
    }
    await guiding(true);
    await guiding(false);
    await expect(scene).toHaveAttribute("data-district", String(stop));
    await expect(scene).toHaveAttribute("data-level", stop === 8 ? "1F" : stop === 9 ? "B2" : "B1");
    await expect(page.locator("#wayfinding")).toBeHidden();
  }
  await passage.click();
  await zone("gates");
  await zone("stairs");
  await zone("platform");
  await guiding(false);
  await expect(page).toHaveURL(url);
  expect(await canvas!.evaluate((node) => node === document.querySelector("#world canvas"))).toBe(true);
  await expect(page.locator("#count")).toHaveText("1 / 2");
  await page.locator("#action").click();
  await expect(page.locator("#action")).toHaveText("Stamp", { timeout: 120_000 });
});
