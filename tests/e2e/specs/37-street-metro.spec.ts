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
  await use("#passage");
  await is("metro", "running");
  await is("station", home);
  await is("zone", "gates");
  await is("zone", "platform");
  await is("guiding", "false");
  await expect(page).toHaveURL(url);
  expect(await canvas!.evaluate((node) => node === document.querySelector("#world canvas"))).toBe(true);
  await expect(page.locator("#count")).toHaveText("1 / 2");
});
