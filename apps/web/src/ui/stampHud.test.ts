// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, expect, it, vi } from "vitest";
import { DISCOVERY_SPOTS } from "../../../../stations/shared/cat-explore-game.ts";
import { createStampHud } from "./stampHud.ts";

afterEach(() => vi.useRealTimers());

it("leaves the host and storage untouched when the preview is off", () => {
  const root = document.createElement("main");
  root.innerHTML = "<p>Existing HUD</p>";
  const getItem = vi.fn();
  expect(createStampHud({ root, previewNext: false, station: "shinjuku", lang: "ja", storage: { getItem, setItem: vi.fn() } })).toBeNull();
  expect(root.innerHTML).toBe("<p>Existing HUD</p>");
  expect(getItem).not.toHaveBeenCalled();
});

it("shows the preview passport and updates the count, reaction and saved progress", () => {
  vi.useFakeTimers();
  const root = document.createElement("main");
  const storage = { getItem: vi.fn(() => null), setItem: vi.fn() };
  const hud = createStampHud({ root, previewNext: true, station: "shinjuku", lang: "en", storage })!;
  const counter = root.querySelector("button")!;
  const passport = root.querySelector<HTMLElement>(".stamp-passport")!;
  const toast = root.querySelector<HTMLElement>(".stamp-toast")!;
  expect(counter.textContent).toContain("0/8");
  expect(passport.hidden).toBe(true);
  counter.click();
  expect(counter.getAttribute("aria-expanded")).toBe("true");
  expect(passport.hidden).toBe(false);
  expect(passport.querySelectorAll("li")).toHaveLength(8);
  counter.click();
  expect(passport.hidden).toBe(true);

  const shop = DISCOVERY_SPOTS.find((spot) => spot.station === "shinjuku" && spot.category === "shop")!;
  hud.update(shop);
  expect(counter.textContent).toContain("1/8");
  expect(toast.textContent).toContain(shop.titleEn);
  expect(toast.textContent).toContain(shop.reactionEn);
  expect(storage.setItem).toHaveBeenCalledOnce();
  hud.setLanguage("ja");
  expect(toast.textContent).toContain(shop.reactionJa);
  vi.advanceTimersByTime(3499);
  expect(toast.hidden).toBe(false);
  vi.advanceTimersByTime(1);
  expect(toast.hidden).toBe(true);
  hud.update(null);
  hud.update(shop);
  expect(toast.textContent).toContain(shop.reactionJa);
  expect(toast.hidden).toBe(false);
  expect(storage.setItem).toHaveBeenCalledOnce();

  hud.dispose();
  expect(root.childElementCount).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});
