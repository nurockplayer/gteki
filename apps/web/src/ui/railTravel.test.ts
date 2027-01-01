import { describe, expect, it } from "vitest";
import { chuoKoenjiRide, railDemoLink, railRides, southPlatformRide, yoyogiOnwardRide, yoyogiReturnRide } from "./railRoutes.ts";
import { hasRailRides, platformRide, railArrivalClip, railStationName } from "./railTravel.ts";

describe("JR Saikyo ride demo", () => {
  it("keeps the two-way Saikyo ride as the first ride of Ikebukuro and Shinjuku", () => {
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

describe("four-station rides", () => {
  const KEYS = ["tokyo", "ikebukuro", "shinjuku", "shibuya"] as const;
  it("links every pair of stations both ways, on the same line each way", () => {
    for (const from of KEYS) for (const to of KEYS) {
      if (from === to) continue;
      const out = railRides(from).filter(r => r.to === to), back = railRides(to).filter(r => r.to === from);
      expect(out, `${from} → ${to}`).toHaveLength(1);
      expect(out[0]!.lineId, `${from} ⇄ ${to}`).toBe(back[0]!.lineId);
    }
  });
  it("arrives at a node that exists in the committed station graph", async () => {
    const graphs: Record<string, { nodes: { id: string }[] }> = {
      tokyo: (await import("../../../../stations/tokyo/gteki/graph.json")).default,
      shibuya: (await import("../../../../stations/shibuya/gteki/graph.json")).default,
    };
    const arrivals = KEYS.flatMap(k => railRides(k)).filter(r => r.to === "tokyo" || r.to === "shibuya");
    expect(arrivals).toHaveLength(6);
    for (const r of arrivals) expect(graphs[r.to]!.nodes.some(n => n.id === r.arrivalNode), `${r.from} → ${r.to}: ${r.arrivalNode}`).toBe(true);
  });
  it("offers the button exactly where rides exist", () => {
    for (const key of [...KEYS, "toei-oedo", "_synthetic-demo", ""]) expect(hasRailRides(key), key).toBe(railRides(key).length > 0);
  });
  it("prints no Shibuya track number and no journey time", () => {
    for (const r of KEYS.flatMap(k => railRides(k))) {
      if (r.from === "shibuya") expect(r.platformJa + r.platformEn).not.toMatch(/\d+\s*番線|platform \d/iu);
      expect(JSON.stringify(r)).not.toMatch(/\d+\s*(?:分|min)/u);
    }
  });
});

it("boards the Yamanote service at the chosen Shinjuku South platform", () => {
  const inner = southPlatformRide(14), outer = southPlatformRide(15);
  expect(inner).toMatchObject({ lineId: "jr-yamanote", to: "tokyo", arrivalNode: "platform-4" });
  expect(inner.platformJa).toContain("14 番線");
  expect(inner.via?.map(s => s.ja)).toEqual(["代々木","原宿","渋谷","恵比寿","目黒","五反田","大崎","品川","高輪ゲートウェイ","田町","浜松町","新橋","有楽町"]);
  expect(outer).toMatchObject({ lineId: "jr-yamanote", to: "ikebukuro", arrivalNode: "jr-island-7-8" });
  expect(outer.platformJa).toContain("15 番線");
  expect(outer.via?.map(s => s.ja)).toEqual(["新大久保","高田馬場","目白"]);
});

it("marks only the actual inner-loop Yoyogi stop on the two Shinjuku services", () => {
  const rides = railRides("shinjuku");
  for (const ride of [rides.find(r => r.to === "shibuya")!, southPlatformRide(14)]) {
    expect(ride.via?.[0]).toMatchObject({ ja: "代々木", en: "Yoyogi", alight: { to: "yoyogi", arrivalNode: "platform-2" } });
    expect(ride.via?.slice(1).some(s => s.alight)).toBe(false);
  }
  expect(rides.find(r => r.to === "tokyo")).toMatchObject({ lineId: "jr-chuo-rapid", arrivalNode: "west-c" });
  for (const ride of [...rides.filter(r => r.to !== "shibuya"), ...railRides("shibuya"), southPlatformRide(15)])
    expect(ride.via?.some(s => s.alight)).toBeFalsy();
});

it("continues the Shinjuku 14 inner loop only from Yoyogi 2", () => {
  const ride = yoyogiOnwardRide("platform-2");
  expect(ride).toMatchObject({
    from: "yoyogi", to: "tokyo", arrivalNode: "platform-4", lineId: "jr-yamanote",
    lineJa: "JR 山手線内回り", lineEn: "JR Yamanote Line · Inner loop",
  });
  expect(ride?.platformJa).toContain("代々木駅 2 番線（渋谷・品川方面）");
  expect(ride?.platformEn).toContain("Yoyogi Station track 2 (toward Shibuya and Shinagawa)");
  expect(ride?.via?.[0]).toMatchObject({ ja: "原宿", en: "Harajuku" });
  expect(ride?.via).toEqual(southPlatformRide(14).via!.slice(1));
  expect(ride?.via?.map(s => s.en)).not.toContain("Yoyogi");
  expect(yoyogiOnwardRide("platform-1")).toBeNull();
  expect(yoyogiOnwardRide("west-exit")).toBeNull();
});

it("rides from Koenji through Nakano to Shinjuku platform 8, and the reverse uses the same builder", () => {
  const ride = chuoKoenjiRide("koenji", "shinjuku", "4", "platform-8");
  expect(ride).toMatchObject({ from: "koenji", to: "shinjuku", lineId: "jr-chuo-rapid", lineJa: "JR 中央線快速", lineEn: "JR Chuo Line Rapid", arrivalNode: "platform-8" });
  expect(ride.via?.map(s => [s.ja, s.en])).toEqual([["中野", "Nakano"]]);
  expect(ride.via?.some(s => s.alight)).toBeFalsy();
  expect(ride.platformJa).toContain("JR 高円寺駅 4 番線（新宿方面）、JR 東日本公表（未調査）");
  expect(ride.platformEn).toContain("JR Koenji Station track 4 (toward Shinjuku), per JR East, not surveyed");
  expect(JSON.stringify(ride)).not.toMatch(/\d+\s*(?:分|min)/u);
  const back = chuoKoenjiRide("shinjuku", "koenji", "12", "platform-3");
  expect(back).toMatchObject({ from: "shinjuku", to: "koenji", lineId: "jr-chuo-rapid", arrivalNode: "platform-3" });
  expect(back.via?.map(s => s.en)).toEqual(["Nakano"]);
  expect(back.platformJa).toContain("JR 新宿駅 12 番線（高円寺方面）");
  expect(back.platformEn).toContain("JR Shinjuku Station track 12 (toward Koenji), per JR East, not surveyed");
});

it("names Koenji but keeps it off the station-wide picker, leaving the other rides as they were", () => {
  expect(railStationName("koenji", "ja")).toBe("高円寺");
  expect(railStationName("koenji", "en")).toBe("Koenji");
  expect(hasRailRides("koenji")).toBe(false);
  expect(railRides("koenji")).toEqual([]);
  expect(railDemoLink("koenji")).toBeNull();
  expect(railRides("shinjuku").map(r => r.to)).toEqual(["ikebukuro", "shibuya", "tokyo"]);
  expect(railRides("tokyo").find(r => r.to === "shinjuku")).toMatchObject({ lineId: "jr-chuo-rapid" });
  expect(railRides("tokyo").find(r => r.to === "shinjuku")!.arrivalNode).toBeUndefined();
  expect(yoyogiReturnRide("platform-1")?.arrivalNode).toBe("platform-15");
  expect(southPlatformRide(14).arrivalNode).toBe("platform-4");
});

it("maps every supported arrival station to its own in-car voice clip", async () => {
  const { VOICE_CLIPS } = await import("../../../../stations/shared/voice.ts");
  const keys = ["ikebukuro", "shinjuku", "tokyo", "shibuya", "yoyogi", "koenji"] as const;
  const clips = keys.map(railArrivalClip);
  expect(new Set(clips).size).toBe(6);
  for (const [i, key] of keys.entries()) {
    expect(clips[i], key).toBe(`arrival-${key}`);
    const spec = VOICE_CLIPS[clips[i]!];
    expect(spec.space, key).toBe("car");
    expect(spec.pa, key).toBe(true);
    expect(spec.url, key).toContain(`/audio/voice/arrival-${key}.opus`);
  }
});

it("boards the return only at Yoyogi 1, with no generic station ride or default spawn", () => {
  const back = yoyogiReturnRide("platform-1");
  expect(back).toMatchObject({ from: "yoyogi", to: "shinjuku", lineId: "jr-yamanote", arrivalNode: "platform-15", via: [] });
  expect(back?.platformJa).toContain("代々木駅 1 番線");
  expect(back?.lineEn).toContain("Outer loop");
  expect(yoyogiReturnRide("platform-2")).toBeNull();
  for (const key of ["yoyogi", "harajuku", "toei-oedo", "_synthetic-demo"]) {
    expect(hasRailRides(key)).toBe(false);
    expect(railRides(key)).toEqual([]);
  }
});
