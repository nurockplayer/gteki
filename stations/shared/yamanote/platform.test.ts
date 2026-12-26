import { expect, it } from "vitest";
import { kitGuide } from "./platform.ts";

it.each([
  ["shinjuku", "新宿", "Shinjuku", "JY17"],
  ["ikebukuro", "池袋", "Ikebukuro", "JY13"],
  ["tokyo", "東京", "Tokyo", "JY01"],
  ["shibuya", "渋谷", "Shibuya", "JY20"],
] as const)("kitGuide names %s", (station, ja, en, code) => {
  const guide = kitGuide({ station, width: 10, length: 60, number: 1 });
  expect(guide.station).toEqual({ ja, en });
  expect(guide.rows[0]!.code).toBe(code);
});
