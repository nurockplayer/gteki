// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, test } from "@playwright/test";
import { hooks, openStation, watch } from "../lib/gteki.ts";

test.use({ trace: "off", video: "off", screenshot: "off" });

// #2255: platform 14 has no public source for its entrance, so the planner keeps it search-only.
test("Shinjuku next shows Yamanote platform 14 as unverified, with no route @phone", async ({ page }) => {
  const diagnostics = watch(page);
  await openStation(page, "shinjuku", "&next=1&from=poi:exit:1&to=poi:jreast-platform:14");
  await expect.poll(async () => await hooks.route(page), { timeout: 30_000 }).toMatchObject({ ok: false, reason: "unknown_goal" });
  const card = page.locator(".card.no-route");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Location and entrance not verified (search only, no route).");
  await expect(page.getByRole("button", { name: "Start guide", exact: true })).toHaveCount(0);
  expect(diagnostics.pageErrors).toEqual([]);
  expect(diagnostics.console.filter(message => message.startsWith("[error]"))).toEqual([]);
});
