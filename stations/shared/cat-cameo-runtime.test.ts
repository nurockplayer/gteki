// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it, vi } from "vitest";
import { HERO_CAT_ROSTER } from "./cat-roster.js";
import { CatCameoController } from "./cat-cameo-runtime.js";

const key = "gteki.befriendedCats";

describe("station cat cameos", () => {
  it.each(["shinjuku", "ikebukuro"])("places the two non-selected cats in %s", (station) => {
    const controller = new CatCameoController(() => undefined);
    for (const selected of HERO_CAT_ROSTER) {
      controller.setStation(station, new URLSearchParams({ cat: selected.queryAlias }));
      expect(controller.cameos.map(({ cat }) => cat.id)).toEqual(
        HERO_CAT_ROSTER.filter((cat) => cat.id !== selected.id).map((cat) => cat.id),
      );
      expect(controller.cameos.map(({ spotId }) => spotId)).toEqual(["bench-side", "quiet-corner"]);
      for (const { anchor, label, greeting } of controller.cameos) {
        expect(Object.values(anchor).every(Number.isFinite)).toBe(true);
        expect(label.ja && label.en).toBeTruthy();
        expect(greeting.ja && greeting.en).toBeTruthy();
      }
    }
  });

  it("finds the closest cat within range, including vertical separation", () => {
    const controller = new CatCameoController(() => undefined);
    controller.setStation("shinjuku", new URLSearchParams());
    const [first, second] = controller.cameos;
    expect(controller.nearestCameo(first!.anchor)).toBe(first);
    expect(controller.nearestCameo(second!.anchor, 100)).toBe(second);
    expect(controller.nearestCameo({ ...first!.anchor, y: first!.anchor.y + 4 })).toBe(first);
    expect(controller.nearestCameo({ ...first!.anchor, y: first!.anchor.y + 4.1 })).toBeNull();
  });

  it("replies with a heart, applies cooldown, and restores unique friends", () => {
    const saved = new Map<string, string>();
    const storage = {
      getItem: (name: string) => saved.get(name) ?? null,
      setItem: vi.fn((name: string, value: string) => saved.set(name, value)),
    };
    const controller = new CatCameoController(() => storage);
    controller.setStation("ikebukuro", new URLSearchParams());
    expect(controller.greetCameo("ginger-tabby", 0)).toBeNull();
    const reply = controller.greetCameo("silver-tabby", 100);
    expect(reply?.name).toMatchObject({ ja: "まんまるサバトラ", en: "Round Silver Tabby" });
    expect(reply?.text.ja).toContain("♥");
    expect(reply?.text.en).toContain("♥");
    expect(controller.greetCameo("silver-tabby", 2599)).toBeNull();
    expect(controller.greetCameo("silver-tabby", 2600)).toEqual(reply);
    expect(controller.befriendedCount()).toBe(1);
    expect(storage.setItem).toHaveBeenCalledExactlyOnceWith(key, '["silver-tabby"]');
    expect(new CatCameoController(() => storage).isBefriended("silver-tabby")).toBe(true);
  });

  it("keeps the greeting and the friend when storage reads and writes throw", () => {
    const denied = () => { throw new Error("storage denied"); };
    const controller = new CatCameoController(() => ({ getItem: denied, setItem: denied }));
    controller.setStation("shinjuku", new URLSearchParams());
    expect(controller.greetCameo("tokyo-calico", 0)).not.toBeNull();
    expect(controller.isBefriended("tokyo-calico")).toBe(true);
    expect(controller.befriendedCount()).toBe(1);
  });
});
