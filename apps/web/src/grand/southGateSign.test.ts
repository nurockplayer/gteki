// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The boards over the South Gate name every platform the hall reaches, with arrows turned from where they hang. */
import { expect, it, vi } from "vitest";
import { EXPLORER_SOUTH, GRAND_SOUTH, LINES, southTurn } from "./plan.ts";
import { buildSouthHall } from "./station.ts";

/** The gate sign's rows: the two Yamanote tracks and the two Chuo rapid stairways the hall reaches. */
const ROWS = [
  { no: 14, tag: "14", ja: "渋谷・品川", en: "Shibuya, Shinagawa", color: LINES.yamanote.color },
  { no: 15, tag: "15", ja: "池袋・上野", en: "Ikebukuro, Ueno", color: LINES.yamanote.color },
  { no: 12, tag: "JC", ja: "11・12 高尾方面", en: "for Takao", color: LINES.chuo.color },
  { no: 8, tag: "JC", ja: "7・8 四ツ谷・東京方面", en: "for Yotsuya, Tōkyō", color: LINES.chuo.color },
] as const;

const PLACES = [["Explorer", EXPLORER_SOUTH], ["Grand", GRAND_SOUTH]] as const;

it.each(PLACES)("draws 14, 15, 12 and 8 on the %s South Gate sign, each with the arrow southTurn gives where it hangs", (_, place) => {
  const texts: string[] = [], tags: { at: number; fill: string }[] = [];
  let fill = "";
  const context = new Proxy({}, {
    get: (_, key) => key === "fillText" ? (s: string) => { texts.push(String(s)); }
      : key === "roundRect" ? () => { tags.push({ at: texts.length, fill }); }
      : key === "createLinearGradient" || key === "createRadialGradient" ? () => ({ addColorStop() {} })
      : key === "measureText" ? () => ({ width: 10 }) : () => undefined,
    set: (_, key, value) => { if (key === "fillStyle") fill = String(value); return true; },
  });
  const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  try { buildSouthHall(1, place, null); } finally { spy.mockRestore(); }

  for (const { no, tag, ja, en, color } of ROWS) {
    const arrow = southTurn(no, place);
    const at = texts.findIndex((_, i) => texts[i] === arrow && texts[i + 1] === tag && texts[i + 2] === ja && texts[i + 3] === en);
    expect(at, `row "${arrow} ${tag} ${ja} ${en}" drawn on the gate sign`).toBeGreaterThanOrEqual(0);
    const tagColor = tags.find(t => t.at === at + 1 && t.fill === color);
    expect(tagColor, `row ${no} tag drawn in ${color}`).toBeDefined();
  }
});
