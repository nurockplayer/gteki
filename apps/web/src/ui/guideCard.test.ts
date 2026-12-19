import { describe, expect, it } from "vitest";
import { countdownCard, escalatorArrow, guideCardText } from "./guideCard.ts";

const opts = { arrived: false, connector: false, name: "Platform", lang: "en" as const, t: { arrived: "You have arrived", arrivedAt: (name: string) => `Arrived · ${name}` } };
describe("guideCardText", () => {
  it("shortens next instructions without ellipses", () => {
    const next = { ...opts, next: true };
    expect(guideCardText({ text: "Turn left, ~26 m. After ~16 m, continue…" }, next).line).toBe("Turn left");
    expect(guideCardText({ text: "Turn left" }, next).line).toBe("Turn left");
    expect(guideCardText({ text: "約26m進み、左に曲がる。" }, { ...next, lang: "ja" }).line).toBe("左に曲がる");
    expect(guideCardText({ text: "Walk about 26 m, then turn left." }, next).line).toBe("Turn left");
    expect(guideCardText({ text: "Walk about 1.5 m, then take the escalator down to B1." }, next).line).toBe("Take the escalator down to B1");
    expect(guideCardText({ text: "GL–B1 landing" }, next).line).toBe("B1");
  });
  it("shows the arrival name and notes in both languages", () => {
    expect(guideCardText({ text: "Platform data" }, { ...opts, next: true, arrived: true })).toEqual({ line: "Arrived · Platform", detail: "Platform data" });
    expect(guideCardText({ text: "ホームのデータ" }, { ...opts, next: true, arrived: true, lang: "ja", t: { arrived: "到着", arrivedAt: (name) => `到着 · ${name}` } })).toEqual({ line: "到着 · Platform", detail: "ホームのデータ" });
  });
  it("keeps the distance in the Marui halfway card in the preview", () => {
    const instruction = { text: "左へ曲がり、すぐ右へ曲がり約358m" };
    const japanese = { ...opts, next: true, lang: "ja" as const };
    const preview = { ...japanese, keepDistance: true };
    expect(guideCardText(instruction, japanese).line).toBe("左へ曲がり");
    expect(guideCardText(instruction, preview).line).toContain("358m");
  });
  it("keeps a moving walkway distance with the walkway action", () => {
    const text = "Turn left, then take the moving walkway ~10 m";
    expect(guideCardText({ text }, { ...opts, next: true, keepDistance: true }).line).toBe(text);
  });
  describe("countdownCard", () => {
    // Ikebukuro Exit 35 → Sunshine 60: the "~306 m" leg runs from 85 m to 374 m of the drawn guide (289 guide metres).
    const span = { startM: 85, endM: 374 };
    const preview = { ...opts, next: true, keepDistance: true };
    const english = guideCardText({ text: "Turn left, ~306 m. After ~120 m, continue straight through the junction." }, preview);
    it("opens on the stated figure, counts down in the stated style, and reads ~1 m at the boundary", () => {
      expect(countdownCard(english, 85, span)).toBe(english);
      expect(countdownCard(english, 229.5, span)).toEqual({ ...english, line: "Turn left, ~153 m", distance: "~153 m" });
      expect(countdownCard(english, 373.9, span).line).toBe("Turn left, ~1 m");
      expect(countdownCard(english, 380, span).line).toBe("Turn left, ~1 m");
      expect(countdownCard(english, 229.5, span).detail).toBe(english.detail);
    });
    it("counts down every intermediate figure of a long leg, once each, and back up on rewind", () => {
      const figures: string[] = [];
      for (let s = 85; s < 374; s += 0.25) {
        const shown = countdownCard(english, s, span).distance!;
        if (shown !== figures.at(-1)) figures.push(shown);
      }
      const metres = figures.map((f) => Number(f.match(/\d+/)![0]));
      expect(metres[0]).toBe(306);
      expect(metres.at(-1)).toBe(1);
      expect(metres.every((m, i) => i === 0 || m < metres[i - 1]!)).toBe(true);
      expect(metres.length).toBeGreaterThan(290);
      expect(countdownCard(english, 300, span).distance).toBe("~78 m");
      expect(countdownCard(english, 150, span).distance).toBe("~237 m");
    });
    it("keeps the stated figure on a short turn previewed before its start", () => {
      const next = guideCardText({ text: "Turn right, ~46 m" }, preview);
      expect(countdownCard(next, 370, { startM: 374, endM: 420 })).toBe(next);
      expect(countdownCard(next, 397, { startM: 374, endM: 420 }).line).toBe("Turn right, ~23 m");
    });
    it("counts down Japanese and zh distances in their own style", () => {
      const japanese = guideCardText({ text: "左へ曲がり約246m。約90m先の分岐はそのまま直進" }, { ...preview, lang: "ja" });
      expect(japanese.distance).toBe("約246m");
      expect(countdownCard(japanese, 50, { startM: 0, endM: 200 }).line).toBe("左へ曲がり約185m");
      const zh = guideCardText({ text: "左轉約201公尺" }, { ...preview, lang: "ja" });
      expect(countdownCard(zh, 50, { startM: 0, endM: 100 }).line).toBe("左轉約101公尺");
    });
    it("leaves cards without a distance, or without a span, as they are", () => {
      const publicCard = guideCardText({ text: "Turn left, ~306 m" }, { ...opts, next: true });
      expect(publicCard.distance).toBeUndefined();
      expect(countdownCard(publicCard, 300, span)).toBe(publicCard);
      expect(countdownCard(english, 300, null)).toBe(english);
      expect(countdownCard(english, 300, { startM: 85, endM: 85 })).toBe(english);
      const arrival = guideCardText({ text: "Arrive at destination" }, { ...preview, arrived: true });
      expect(countdownCard(arrival, 300, span)).toBe(arrival);
    });
  });
  it("shows the up arrow for an upward escalator", () => expect(escalatorArrow(1, 2)).toBe("↑"));
  it("keeps walk instructions", () => expect(guideCardText({ text: "Walk ahead" }, opts)).toEqual({ line: "Walk ahead", detail: null }));
  it("puts an arrival note behind the line", () => expect(guideCardText({ text: "Arrive at destination. Data for the platform." }, { ...opts, arrived: true })).toEqual({ line: "Arrived · Platform", detail: "Arrive at destination. Data for the platform." }));
  it("keeps connector arrival instructions in both modes", () => {
    for (const next of [false, true]) expect(guideCardText({ text: "Stairs start here, destination not reached." }, { ...opts, arrived: true, connector: true, next })).toEqual({ line: "Stairs start here, destination not reached.", detail: null });
  });
});
