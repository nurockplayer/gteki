// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./app.ts";
import { mountApproxArea } from "./searchPosition.ts";

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));

afterEach(async () => {
  await vi.dynamicImportSettled();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const blocked = () => { throw new Error("chunk unavailable"); };

it("retries the map on reopening the same figure control after a failed import", async () => {
  vi.doMock("./approxAreaDraw.ts", blocked);
  const anchor = document.createElement("div");
  document.body.append(anchor);
  const area = mountApproxArea(anchor, {
    id: "gate", name: "Gate", east: 0, north: 0, radiusM: 15, licence: { name: "S03", url: "#" },
  }, "en");
  const toggle = area.root.querySelector("button")!;
  toggle.click();
  await vi.dynamicImportSettled();
  const first = area.root.querySelector("figure")!;
  expect.soft(first.querySelector("[role=status]")?.textContent).toMatch(/load.*refresh/i);
  toggle.click();
  const drawApproxArea = vi.fn(() => ({ rail: true }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ setTransform: vi.fn() } as never);
  vi.doMock("./approxAreaDraw.ts", () => ({
    loadSurveyRailPlan: async () => ({}), drawApproxArea, insetView: () => ({ s: 1 }),
    W: 200, H: 100, N02_CREDIT: "Rail credit",
  }));
  toggle.click();
  await vi.dynamicImportSettled();
  expect(first.isConnected).toBe(false);
  expect(drawApproxArea).toHaveBeenCalledOnce();
  expect(area.root.textContent).toContain("Rail credit");
  area.dispose();
});

function station() {
  const app = new App(document.createElement("div")) as unknown as {
    s: { lang: string; entry: { key: string }; entries: { key: string }[] };
    stationReady: boolean;
    openGeneration: number;
    toast: ReturnType<typeof vi.fn>;
    chooseRailRide(): Promise<void>;
  };
  app.stationReady = true;
  app.s.lang = "ja";
  app.s.entry = { key: "shinjuku" };
  app.s.entries = [{ key: "tokyo" }, { key: "shibuya" }];
  app.toast = vi.fn();
  return app;
}

const routes = () => ({ railRides: () => [{ to: "tokyo" }, { to: "shibuya" }] });

it.each(["routes", "picker"])("handles a missing %s chunk and opens the picker on retry", async missing => {
  const app = station(), openRidePicker = vi.fn();
  vi.doMock("./railRoutes.ts", missing === "routes" ? blocked : routes);
  vi.doMock("./ridePicker.ts", missing === "picker" ? blocked : () => ({ openRidePicker }));
  await expect(app.chooseRailRide()).resolves.toBeUndefined();
  await vi.dynamicImportSettled();
  expect(app.toast.mock.calls[0]?.[0]).toMatch(/電車.*再読み込み/);
  expect(openRidePicker).not.toHaveBeenCalled();
  if (missing === "routes") vi.doMock("./railRoutes.ts", routes);
  else vi.doMock("./ridePicker.ts", () => ({ openRidePicker }));
  await app.chooseRailRide();
  expect(openRidePicker).toHaveBeenCalledOnce();
});

it.each([true, false])("ignores a previous station generation (blocked=%s)", async failed => {
  const app = station(), openRidePicker = vi.fn();
  vi.doMock("./railRoutes.ts", failed ? blocked : routes);
  vi.doMock("./ridePicker.ts", () => ({ openRidePicker }));
  const pending = app.chooseRailRide();
  app.openGeneration++;
  await pending;
  expect(app.toast).not.toHaveBeenCalled();
  expect(openRidePicker).not.toHaveBeenCalled();
});
