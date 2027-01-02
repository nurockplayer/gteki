// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { assign, checkSettings, chooseTier, type Settings } from "./profiles.ts";

const ids = ["a", "b", "c", "d"];
const settings: Settings = {
  version: 1,
  people: ids.map((id, i) => ({
    id, name: id, enabled: i !== 1, accessory: i === 0 ? "tote" : "none",
    style: i < 2 ? "formal" : i === 2 ? "smart" : "casual",
  })),
  lod: { desktop: { full: 6, mobile: 14, limit: 12 }, phone: { full: 0, mobile: 9, limit: 5 } },
  profiles: [
    { station: "*", area: "*", band: "*", weights: [0, 0, 100] },
    { station: "ikebukuro", area: "*", band: "morning", weights: [0, 100, 0] },
    { station: "ikebukuro", area: "gate", band: "morning", weights: [100, 0, 0] },
  ],
};
const check = (value: unknown) => checkSettings(value, ids, ["tote"]);

describe("station NPC profiles", () => {
  it("keeps identity stable, honours the local mix and never draws disabled people", () => {
    check(settings);
    for (let i = 0; i < 20; i++) {
      expect(assign(settings, "ikebukuro", "gate", "morning", i).id).toBe("a");
      expect(assign(settings, "ikebukuro", "concourse", "morning", i).id).toBe("c");
      expect(assign(settings, "shinjuku", "gate", "morning", i).id).toBe("d");
      expect(assign(settings, "ikebukuro", "gate", "evening", i).id).toBe("d");
    }
    const mixed = structuredClone(settings);
    mixed.profiles[0]!.weights = [50, 30, 20];
    const casts = () => Array.from({ length: 1000 }, (_, i) => assign(mixed, "test", "gate", "morning", i).id);
    const sample = casts();
    expect(casts()).toEqual(sample);
    expect(new Set(sample)).toEqual(new Set(["a", "c", "d"]));
    expect(sample.filter(id => id === "a").length).toBeGreaterThan(430);
    expect(sample.filter(id => id === "a").length).toBeLessThan(570);
  });
  it("fills a style with distinct neighbours before repeating a person", () => {
    const crowd = structuredClone(settings);
    crowd.people[1]!.enabled = true;
    const pick = (seen: string[]) => assign(crowd, "ikebukuro", "gate", "morning", 0, new Set(seen)).id;
    expect(pick([])).toBe("a");
    expect(pick(["a"])).toBe("b");
    // Both suits have been used. Reuse the one farther away, preserving the formal mix.
    expect(pick(["b", "a"])).toBe("b");
    expect(pick(["a", "b"])).toBe("a");
  });
  it("rejects invalid edits before a file reaches the game", () => {
    for (const edit of [
      (s: Settings) => { s.people[1]!.id = "a"; },
      (s: Settings) => { s.people[0]!.accessory = "unknown"; },
      (s: Settings) => { s.people[0]!.enabled = false; },
      (s: Settings) => { s.profiles[0]!.weights = [40, -50, 110]; },
      (s: Settings) => { s.profiles[1]!.weights = [0, 10, 40]; },
      (s: Settings) => { s.profiles.shift(); },
      (s: Settings) => { s.profiles.push(s.profiles[1]!); },
      (s: Settings) => { s.lod.phone.limit = -1; },
      (s: Settings) => { s.lod.desktop.full = 22; },
    ]) {
      const draft = structuredClone(settings);
      edit(draft);
      expect(() => check(draft)).toThrow();
    }
  });
  it("uses mobile-only on phone, with hysteresis when crossing a boundary", () => {
    const { desktop, phone } = settings.lod;
    expect(chooseTier(phone, 0)).toBe("mobile");
    expect(chooseTier(desktop, 4)).toBe("full");
    expect(chooseTier(desktop, 6.3, "full")).toBe("full");
    expect(chooseTier(desktop, 7, "full")).toBe("mobile");
    expect(chooseTier(desktop, 14.2, "mobile")).toBe("mobile");
    expect(chooseTier(desktop, 16)).toBeNull();
  });
});
