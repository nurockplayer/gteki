import { describe, expect, it } from "vitest";
import { platformRide, railDemoLink, railStationName } from "./railTravel.ts";

describe("JR Saikyo ride demo", () => {
  it("has explicit two-way direct station edges and no other destinations", () => {
    const fromIkebukuro = railDemoLink("ikebukuro");
    const fromShinjuku = railDemoLink("shinjuku");
    expect(fromIkebukuro).toMatchObject({ from: "ikebukuro", to: "shinjuku", lineId: "jr-saikyo" });
    expect(fromShinjuku).toMatchObject({ from: "shinjuku", to: "ikebukuro", lineId: "jr-saikyo" });
    expect(railDemoLink("_synthetic-demo")).toBeNull();
    expect(railDemoLink("toei-oedo")).toBeNull();
  });
  it("labels the *JR* station, never Oedo platform E27", () => {
    expect(railDemoLink("ikebukuro")!.platformJa).toContain("JR 池袋駅 1 番線");
    expect(railDemoLink("shinjuku")!.platformJa).toContain("JR 新宿駅");
    expect(railDemoLink("shinjuku")!.platformJa).not.toContain("大江戸線");
  });
  it("marks published platform numbers as JR East's, not surveyed, in ja and en alike", () => {
    for (const key of ["ikebukuro", "shinjuku"] as const) {
      const link = railDemoLink(key)!;
      expect(link.platformJa, key).toContain("JR 東日本公表（未調査）");
      expect(link.platformEn, key).toContain("per JR East, not surveyed");
      // Both languages carry the same platform information, so neither reads as a surveyed fact.
      expect(link.platformJa.match(/番線/), key).not.toBeNull();
      expect(link.platformEn, key).toMatch(/platform/i);
      expect(link.platformEn, key).not.toMatch(/大江戸|Oedo/);
    }
  });
  it("renders destination names in either language", () => {
    expect(railStationName("shinjuku", "ja")).toBe("新宿");
    expect(railStationName("ikebukuro", "en")).toBe("Ikebukuro");
  });
});

it("keeps each Ikebukuro boarding face on its own service and the local stops in travel order", () => {
  expect(platformRide("jr-platform-1")).toEqual(railDemoLink("ikebukuro"));
  expect(platformRide("jr-platform-2")?.lineId).toBe("jr-shonan-shinjuku");
  for (const n of [5, 6]) {
    const ride = platformRide("jr-platform-" + n)!;
    expect(ride.lineId).toBe("jr-yamanote");
    expect(ride.platformEn).toContain("platform " + n);
    expect(ride.via?.map(stop => stop.en)).toEqual(["Mejiro", "Takadanobaba", "Shin-Okubo"]);
  }
  for (const id of ["", "jr-platform-11", "jr-platform-3", "jr-platform-4", "jr-platform-7", "jr-platform-8", "exit-35"])
    expect(platformRide(id)).toBeNull();
});
