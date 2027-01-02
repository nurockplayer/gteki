import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { describe, expect, it, vi } from "vitest";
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

  it("prints only a given line guide on a JR kit board, and keeps the game's board", () => {
    const guide: LineGuide = {
      station: { ja: "新宿", en: "Shinjuku" },
      rows: [{ number: "14", line: { ja: "山手線内回り", en: "Yamanote Line" }, code: "JY", color: "#82c737", direction: { ja: "渋谷・品川方面" } }],
    };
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

// The product Occupancy class, compiled from its source so these rules are tested without a test-only export.
interface OccupancyProbe {
  readonly cell: number;
  readonly cells: Set<number>;
  mark(x: number, z: number): void;
  markBox(x0: number, z0: number, x1: number, z1: number): void;
  get size(): number;
}
function occupancyClass(): new () => OccupancyProbe {
  const source = readFileSync(new URL("./astraShinjukuDress.ts", import.meta.url), "utf8");
  const start = source.indexOf("class Occupancy {");
  let depth = 0, end = -1;
  for (let i = source.indexOf("{", start); i >= 0 && i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) { end = i + 1; break; }
  }
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const js = stripTypeScriptTypes(source.slice(start, end), { mode: "strip" });
  return new Function(`${js}\nreturn Occupancy;`)() as new () => OccupancyProbe;
}
/** The previous half-cell sweep, kept only as the reference the optimized markBox must match. */
class LegacyOccupancy {
  readonly cell = 0.25;
  readonly cells = new Set<number>();
  private key(i: number, j: number) { return (i + 32768) * 65536 + (j + 32768); }
  mark(x: number, z: number) { this.cells.add(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))); }
  markBox(x0: number, z0: number, x1: number, z1: number) {
    for (let x = x0; x <= x1 + this.cell * 0.5; x += this.cell * 0.5) for (let z = z0; z <= z1 + this.cell * 0.5; z += this.cell * 0.5) this.mark(Math.min(x, x1), Math.min(z, z1));
  }
  get size() { return this.cells.size; }
}

describe("Occupancy.markBox covers the same cells as the half-cell sweep", () => {
  const New = occupancyClass();
  const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b);
  const boxes: Array<[number, number, number, number, string]> = [
    [0.2, -0.3, 0.3, -0.2, "across a grid line on both axes"],
    [-0.26, -0.05, -0.24, 0.05, "negative and positive sides of the origin lines"],
    [0, 0, 0.25, 0.5, "exact grid endpoints"],
    [-0.5, -0.25, -0.25, 0, "exact negative grid endpoints"],
    [0.1, -0.4, 0.1, -0.4, "zero width and zero depth"],
    [-0.25, 0, -0.25, 0, "zero width on a negative grid line"],
    [-0.251, -0.251, -0.249, -0.249, "thin box just across a negative grid corner"],
    [0.249, 0.249, 0.251, 0.251, "thin box just across a positive grid corner"],
    [0.24999999999999997, 0.01, 0.25000000000000006, 0.02, "straddling a grid line by one ulp"],
    [-0.25000000000000006, -0.52, -0.24999999999999997, -0.51, "straddling a negative grid line by one ulp"],
  ];
  let seed = 2527;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 0x100000000);
  for (let i = 0; i < 250; i++) {
    const x = (rnd() - 0.5) * 4, z = (rnd() - 0.5) * 4;
    boxes.push([x, z, x + rnd() * 0.7, z + rnd() * 0.7, `random box ${i}`]);
  }
  it("matches the old sweep on grid lines, negatives, exact endpoints, zero width and random boxes", () => {
    for (const [x0, z0, x1, z1, why] of boxes) {
      const old = new LegacyOccupancy(), next = new New();
      old.markBox(x0, z0, x1, z1);
      next.markBox(x0, z0, x1, z1);
      expect(sorted(next.cells), why).toEqual(sorted(old.cells));
      expect(next.size, why).toBe(old.size);
    }
  });
  it("marks each covered cell once, including both sides of a grid boundary", () => {
    const next = new New();
    const add = vi.spyOn(next.cells, "add");
    next.markBox(-0.3, -0.3, 0.3, 0.3);
    expect(add).toHaveBeenCalledTimes(16); // i, j in {-2, -1, 0, 1}, each cell added once
    expect(new Set(add.mock.calls.map(([key]) => key)).size).toBe(16);
    expect(next.size).toBe(16);
    const zero = new New();
    zero.markBox(0.1, 0.1, 0.1, 0.1);
    expect(sorted(zero.cells)).toEqual([(0 + 32768) * 65536 + (0 + 32768)]);
    const onLine = new New();
    onLine.markBox(-0.25, -0.25, -0.25, -0.25);
    expect(sorted(onLine.cells)).toEqual([(-1 + 32768) * 65536 + (-1 + 32768)]);
  });
});
