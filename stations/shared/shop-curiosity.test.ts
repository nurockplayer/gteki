// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { classifyShop, shopThought, ShopCuriosityController } from "./shop-curiosity.ts";

const at = (x: number, z = 0) => ({ x, y: 0, z });
const bakery = { id: "bakery", name: "駅のパン屋", category: "shop", position: at(0) };
const cafe = { id: "cafe", name: "Station Café", category: "food", position: at(15) };

describe("shop curiosity", () => {
  it.each([
    ["駅のパン屋", "shop", "bakery"],
    ["Corner Bakery", "shop", "bakery"],
    ["新宿らーめん", "food", "ramen"],
    ["Ramen Alley", "shop", "ramen"],
    ["東京洋菓子店", "shop", "sweets"],
    ["Sweet Treats", "shop", "sweets"],
    ["駅前喫茶店", "shop", "cafe"],
    ["Station Café", "shop", "cafe"],
    ["紀伊國屋書店", "shop", "bookstore"],
    ["Station Books", "shop", "bookstore"],
    ["Daily Stop", "コンビニ", "convenience"],
    ["伊勢丹新宿店", "百貨店", "fashion"],
    ["Station Shop", "shop", "general"],
  ])("classifies %s and provides a thought in both languages", (name, category, expected) => {
    const bucket = classifyShop(name, category);
    expect(bucket).toBe(expected);
    expect(shopThought(bucket).ja.trim()).not.toBe("");
    expect(shopThought(bucket).en.trim()).not.toBe("");
  });

  it("chooses the nearest valid shop within 4.5 m in three dimensions", () => {
    const controller = new ShopCuriosityController([
      bakery, cafe,
      { ...bakery, id: "exit", category: "exit", position: at(4) },
      { ...bakery, id: "unknown-height", position: { ...at(4), z: null } },
      { ...bakery, id: "other-floor", position: at(4, -5) },
      { ...bakery, id: "farther", category: "tenant", position: at(8.4) },
    ]);
    expect(controller.update(at(-4.51), 0)).toBeNull();
    expect(controller.update(at(4), 1)).toBe(bakery);
  });

  it("keeps the thought visible through 6 m, then cools down that shop for 20 s", () => {
    const controller = new ShopCuriosityController([bakery, cafe]);
    expect(controller.update(at(4.5), 0)).toBe(bakery);
    expect(controller.update(at(6), 25_000)).toBe(bakery);
    expect(controller.update(at(6.01), 25_100)).toBeNull();
    expect(controller.update(at(0), 25_200)).toBeNull();
    expect(controller.update(at(15), 26_000)).toBe(cafe);
    expect(controller.update(at(0), 45_099)).toBeNull();
    expect(controller.update(at(0), 45_100)).toBe(bakery);
  });
});
