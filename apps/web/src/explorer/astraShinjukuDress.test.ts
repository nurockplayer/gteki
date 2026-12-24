import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import { departures, type LineGuide } from "../../../../stations/shared/yamanote/graphics.ts";
import type { Kit } from "../../../../stations/shared/yamanote/kit.ts";
import { drawOedoGuide, OEDO_GUIDE, segmentToFootprint, type Footprint } from "./astraShinjukuDress.ts";

const data = (file: string) => JSON.parse(readFileSync(new URL(`../../../../stations/shinjuku/${file}`, import.meta.url), "utf8"));
/** A 2D context that only records the text it is asked to print. */
function recorder() {
  const printed: string[] = [];
  const g = new Proxy({}, { get: (_, key) => key === "fillText" ? (t: string) => { printed.push(String(t)); } : key === "measureText" ? () => ({ width: 10 }) : () => undefined, set: () => true });
  return { g: g as CanvasRenderingContext2D, printed };
}
/** Sample schedules: clock times, minutes to wait, car counts, arrival calls. */
const FAKE = /\d{1,2}:\d{2}|\d\s*分|\d\s*両|まいります|先発|次発|DEPARTURES/;
/** Draw a departures() board on a stand-in Kit and return what both faces print. */
function board(guide?: LineGuide) {
  const { g, printed } = recorder();
  const kit = { day: false, spec: { station: "shinjuku", number: 15 }, box() {}, rod() {}, face: (...a: unknown[]) => { (a[7] as (g: CanvasRenderingContext2D) => void)(g); return { userData: {} }; } };
  departures(kit as unknown as Kit, 0, 0, 3.82, guide);
  return printed;
}

describe("Shinjuku boards say only what the data says (#2204)", () => {
  it("draws the Oedo guide from the station and platform data, with no sides or schedule", () => {
    const station = data("gteki/station.json").station;
    const oedo = data("gteki/pois.json").pois.find((p: { id: string }) => p.id === "poi:platform:oedo");
    const known = new Set<string>([...oedo.names, ...oedo.aliases, ...station.identity.names, ...station.names].map((n: { text: string }) => n.text));
    for (const text of [OEDO_GUIDE.station.ja, OEDO_GUIDE.station.en, OEDO_GUIDE.line.ja, OEDO_GUIDE.line.en, OEDO_GUIDE.caption, ...OEDO_GUIDE.directions.flatMap((d) => [d.ja, d.en])]) {
      expect(known.has(text), text).toBe(true);
    }
    expect(station.codes.map((c: { code: string }) => c.code)).toContain(OEDO_GUIDE.code);
    // The source does not say which side serves which direction.
    expect(oedo.evidence.note).toMatch(/not in source/);
    const { g, printed } = recorder();
    drawOedoGuide(g);
    expect(printed).toEqual(expect.arrayContaining(["都庁前・光が丘方面", "Tochomae / Hikarigaoka", "六本木・大門方面", "Roppongi / Daimon", "都営大江戸線", "Toei Oedo Line"]));
    expect(printed.filter((t) => /両国/.test(t))).toEqual([]);
    expect(printed.filter((t) => FAKE.test(t) || /[◀▶←→]|番線|\d+番/.test(t))).toEqual([]);
  });

  it("gives track 14's JR kit boards the lane's line and the POI's direction, and keeps the game's board", async () => {
    type Guide = (lane: RailLane, bundle: unknown) => LineGuide;
    // Loaded by path (as the rail registry does) so the app typecheck does not pull the station's scene modules.
    const path = "../../../../stations/shinjuku/scene/rail/jr-yamanote.ts";
    const { yamanoteGuide } = (await import(/* @vite-ignore */ path)) as { yamanoteGuide: Guide };
    const guide = yamanoteGuide(data("data/rail/jr-yamanote.json"), { station: data("gteki/station.json").station, pois: data("gteki/pois.json").pois });
    expect(guide).toEqual({
      station: { ja: "新宿", en: "Shinjuku" },
      rows: [{ number: "14", line: { ja: "山手線内回り", en: "Yamanote Line" }, code: "JY", color: "#82c737", direction: { ja: "渋谷・品川方面" } }],
    });
    // No POI direction: the row drops it rather than guess.
    expect(yamanoteGuide(data("data/rail/jr-yamanote.json"), { station: data("gteki/station.json").station, pois: [] }).rows[0]!.direction).toBeNull();
    const honest = board(guide);
    expect(honest.filter((t) => FAKE.test(t))).toEqual([]);
    expect(honest).toEqual(expect.arrayContaining(["14", "山手線内回り", "Yamanote Line  JY", "渋谷・品川方面"]));
    // The rally game's own platform (no guide) is unchanged.
    expect(board()).toEqual(expect.arrayContaining(["21:25", "21:29", "11 両", "池袋・上野"]));
  });
});


// The walk clearance rests on this distance: a wrong answer puts a bench on a walk line.
describe("segmentToFootprint", () => {
  const bench: Footprint = { x: 0, z: 0, ax: 1, az: 0, hw: 1.2, hd: 0.4 };

  it("is zero when a walk line crosses the prop, even with both ends outside it", () => {
    expect(segmentToFootprint(bench, -3, 0, 3, 0)).toBe(0);
    expect(segmentToFootprint(bench, 0, -2, 0, 2)).toBe(0);
  });

  it("measures a parallel walk line from the prop's long side and a passing one from its corner", () => {
    expect(segmentToFootprint(bench, -5, 1.4, 5, 1.4)).toBeCloseTo(1.0);
    expect(segmentToFootprint(bench, 2.2, 1.4, 4, 1.4)).toBeCloseTo(Math.hypot(1.0, 1.0));
  });

  it("follows the prop's own axis", () => {
    const turned: Footprint = { ...bench, ax: 0, az: 1 };
    // Turned 90°, the long side faces x: a line at x = 1.4 clears it by 1.0 m, one at z = 1.4 crosses it.
    expect(segmentToFootprint(turned, 1.4, -5, 1.4, 5)).toBeCloseTo(1.0);
    expect(segmentToFootprint(turned, -5, 1.0, 5, 1.0)).toBe(0);
  });
});
