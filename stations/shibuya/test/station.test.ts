import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStationFiles, validateBundle } from "@gteki/schema";
import { createSearchIndex } from "../../../packages/search/src/index.ts";

const text = (f: string) => fs.readFileSync(new URL(`../gteki/${f}`, import.meta.url), "utf8");

describe("Shibuya Station data", () => {
  const parsed = parseStationFiles(JSON.parse(text("station.json")), JSON.parse(text("graph.json")), JSON.parse(text("pois.json")), undefined);
  it("has no validation errors", () => {
    expect(parsed.ok).toBe(true);
    expect(validateBundle(parsed.bundle!).filter(i => i.level === "error")).toEqual([]);
  });
  const index = createSearchIndex(parsed.bundle!);
  it.each([
    ["ハチ公口", "exit-hachiko"],
    ["はちこうぐち", "exit-hachiko"],
    ["忠犬ハチ公像", "hachiko-statue"],
    ["八公像", "hachiko-statue"],
    ["忠犬八公像", "hachiko-statue"],
  ])("finds only the intended Hachiko POI for %s", (query, id) => {
    expect(index.search(query).map(hit => hit.poi.id)).toEqual([id]);
  });
  it("ranks the Hachiko gate first for ハチ公改札 and keeps all four ハチ公 places distinct", () => {
    expect(index.search("ハチ公改札")[0]?.poi.id).toBe("gate-hachiko");
    expect(index.search("ハチ公")[0]?.poi.id).toBe("hachiko-statue");
    expect(index.search("ハチ公").map(hit => hit.poi.id).sort()).toEqual([
      "exit-hachiko", "gate-hachiko", "hachiko-statue", "place-hall",
    ]);
  });
  it("states no Yamanote track number, because no public source confirms them since the 2023 change", () => {
    const names = parsed.bundle!.pois.filter(p => p.category === "platform").flatMap(p => p.names.map(name => name.text));
    expect(names.length).toBeGreaterThan(0);
    expect(names.join(" ")).not.toMatch(/\d\s*番線|(?:track|platform)\s*\d/iu);
  });
});
