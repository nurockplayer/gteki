import { describe, expect, it } from "vitest";
import { bayPlateLabels, paintBayPlate, paintShutter, shutterTones } from "./shuttered-bay.ts";

/** Records fills and text on a stand-in 2D context. */
function recorder() {
  const fills: string[] = [], texts: string[] = [];
  const g = {
    fillStyle: "", font: "", textAlign: "", textBaseline: "",
    fillRect() { fills.push(String(g.fillStyle)); },
    fillText(text: string) { texts.push(text); },
  };
  return { g: g as unknown as CanvasRenderingContext2D, fills, texts };
}

describe("shuttered bay kit", () => {
  it("paints the shutter only in tones of the wall colour, with no lettering", () => {
    const { g, fills, texts } = recorder();
    paintShutter(g, 0, 0, 512, 512, "#d9d4c6", 21);
    expect(texts).toEqual([]);
    expect(new Set(fills)).toEqual(new Set(Object.values(shutterTones("#d9d4c6"))));
    expect(shutterTones("#d9d4c6").face).toBe("#d9d4c6");
  });

  it("prints only the bay number on the plate", () => {
    const { g, texts } = recorder();
    paintBayPlate(g, 0, 0, 160, 58, "07");
    expect(texts).toEqual(["07"]);
    expect(bayPlateLabels(10)).toEqual(["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"]);
  });
});
