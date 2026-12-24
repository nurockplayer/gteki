import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStationFiles, validateBundle } from "@gteki/schema";

const text = (f: string) => fs.readFileSync(new URL(`../gteki/${f}`, import.meta.url), "utf8");

describe("Shibuya Station data", () => {
  const parsed = parseStationFiles(JSON.parse(text("station.json")), JSON.parse(text("graph.json")), JSON.parse(text("pois.json")), undefined);
  it("has no validation errors", () => {
    expect(parsed.ok).toBe(true);
    expect(validateBundle(parsed.bundle!).filter(i => i.severity === "error")).toEqual([]);
  });
  it("states no Yamanote track number, because no public source confirms them since the 2023 change", () => {
    const names = parsed.bundle!.pois.filter(p => p.category === "platform").flatMap(p => [p.names.ja, p.names.en]);
    expect(names.length).toBeGreaterThan(0);
    expect(names.join(" ")).not.toMatch(/\d\s*番線|(?:track|platform)\s*\d/iu);
  });
});
