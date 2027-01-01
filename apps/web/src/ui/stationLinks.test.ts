import { nextRequested } from "../next.ts";
import { describe, expect, it } from "vitest";
import ikebukuroPois from "../../../../stations/ikebukuro/gteki/pois.json" with { type: "json" };
import shinjukuPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import { hasGameContext, homeHref, landingFor, landingHref, rallyTrip, stationHref, SWITCH_STATIONS } from "./stationLinks.ts";

const q = (search: string) => new URLSearchParams(search);

describe("first-screen landings", () => {
  it.each([
    ["", "ikebukuro"],
    ["?lang=en", "ikebukuro"],
    ["?utm_source=x&gclid=1", "ikebukuro"],
    ["?station=shinjuku", "shinjuku"],
    ["?open=world", "shinjuku"],
    ["?look=night", "shinjuku"],
    ["?next=1", "ikebukuro"],
    ["?station=ikebukuro&jump=central", "ikebukuro"],
    ["?station=ikebukuro&next=1&jump=central&lang=en", "ikebukuro"],
    // A fresh bare Ikebukuro visit lands at Central 2 like jump=central, in the preview too.
    ["?station=ikebukuro", "ikebukuro"],
    ["?station=ikebukuro&next=1", "ikebukuro"],
    ["?station=ikebukuro&lang=en&next=1", "ikebukuro"],
  ] as const)("%s lands on %s", (search, station) => {
    expect(landingFor(q(search))).toBe(station);
  });

  it.each([
    "?open=search",
    "?station=shinjuku&from=poi:gate:1&to=poi:platform:oedo",
    "?station=shinjuku&to=poi:platform:oedo",
    "?open=world&station=ikebukuro",
    "?station=ikebukuro&open=search",
    "?station=ikebukuro&next=1&jump=sunshine",
    "?station=ikebukuro&jump=sunshine",
    "?station=ikebukuro&jump=central&from=jr-central-gate-2",
    "?station=ikebukuro&to=jr-central-gate-2",
    "?station=_synthetic-demo",
  ])("%s keeps its own deep-link or legacy view", (search) => {
    expect(landingFor(q(search))).toBeNull();
  });

  it("links each station to its landing, keeping language, preview and stamps", () => {
    expect(landingHref("shinjuku", "ja", false)).toBe("?station=shinjuku&next=0&lang=ja");
    expect(landingHref("shinjuku", "en", true)).toBe("?station=shinjuku&lang=en");
    expect(landingHref("ikebukuro", "en", false)).toBe("?station=ikebukuro&next=0&jump=central&lang=en");
    expect(landingHref("ikebukuro", "ja", true, "#stamps=13")).toBe("?station=ikebukuro&jump=central&lang=ja#stamps=13");
    for (const href of [landingHref("shinjuku", "ja", true), landingHref("ikebukuro", "en", false)]) {
      expect(landingFor(q(href.slice(1)))).not.toBeNull();
    }
  });

  it.each(["tokyo", "shibuya"])("%s opens the current walk by default", (station) => {
    expect(nextRequested(q(`station=${station}`))).toBe(true);
    expect(nextRequested(q(`station=${station}&next=0`))).toBe(false);
    expect(nextRequested(q(`station=${station}&next=1`))).toBe(true);
  });

  it("links a station without a landing to its own opening, with the same options", () => {
    expect(stationHref("tokyo", "ja", false)).toBe("?station=tokyo&next=0&lang=ja");
    expect(stationHref("shibuya", "en", true, "#stamps=13")).toBe("?station=shibuya&lang=en#stamps=13");
    expect(stationHref("ikebukuro", "en", false)).toBe(landingHref("ikebukuro", "en", false));
    expect(landingFor(q("station=tokyo&lang=ja"))).toBeNull();
  });

  it("links Koenji in each language and keeps the old walk", () => {
    expect(stationHref("koenji", "ja", true)).toBe("?station=koenji&lang=ja");
    expect(stationHref("koenji", "en", true)).toBe("?station=koenji&lang=en");
    expect(stationHref("koenji", "ja", false)).toBe("?station=koenji&next=0&lang=ja");
    expect(stationHref("koenji", "en", false, "#stamps=13")).toBe("?station=koenji&next=0&lang=en#stamps=13");
    expect(landingFor(q("station=koenji&lang=ja"))).toBeNull();
    expect(nextRequested(q("station=koenji"))).toBe(true);
    expect(nextRequested(q("station=koenji&next=0"))).toBe(false);
  });

  it("keeps the four station switch links unchanged", () => {
    expect(SWITCH_STATIONS).toEqual(["tokyo", "ikebukuro", "shinjuku", "shibuya"]);
    expect(stationHref("tokyo", "ja", true)).toBe("?station=tokyo&lang=ja");
    expect(stationHref("ikebukuro", "en", true)).toBe("?station=ikebukuro&jump=central&lang=en");
    expect(stationHref("shinjuku", "ja", true)).toBe("?station=shinjuku&lang=ja");
    expect(stationHref("shibuya", "en", false)).toBe("?station=shibuya&next=0&lang=en");
  });

  it("sends home to the Explorer, never the rally", () => {
    expect(homeHref("en")).toBe("./?lang=en");
    expect(homeHref("en", false)).toBe("./?lang=en&next=0");
    expect(homeHref("ja")).not.toMatch(/play=|tour=/);
  });

  it("offers the rally only to a visit that came from it", () => {
    expect(hasGameContext(q(""), "")).toBe(false);
    expect(hasGameContext(q("station=ikebukuro&jump=central"), "")).toBe(false);
    expect(hasGameContext(q("station=ikebukuro&next=1"), "")).toBe(false);
    expect(hasGameContext(q("station=shinjuku&next=1&lang=en"), "")).toBe(false);
    expect(hasGameContext(q("station=ikebukuro&next=1&returnLang=ja"), "")).toBe(true);
    expect(hasGameContext(q("returnLang=zh"), "")).toBe(true);
    expect(hasGameContext(q("station=shinjuku"), "#stamps=13")).toBe(true);
  });
});

describe("rally route shortcut", () => {
  it.each([["ikebukuro", ikebukuroPois], ["shinjuku", shinjukuPois]] as const)(
    "%s offers only a trip its old walk (next=0) has places for",
    (station, pois) => {
      const ids = new Set(pois.pois.map((poi) => poi.id));
      const trip = rallyTrip(station, false);
      const missing = trip ? [trip.from, trip.to].filter((id) => !ids.has(id)) : [];
      expect(missing).toEqual([]);
    },
  );

  it("keeps the current Ikebukuro trip and both Shinjuku trips", () => {
    const oedo = { from: "poi:gate:1", to: "poi:platform:oedo" };
    expect(rallyTrip("ikebukuro", true)).toEqual({ from: "jr-central-gate-1", to: "jr-platform-6" });
    expect(rallyTrip("shinjuku", true)).toEqual(oedo);
    expect(rallyTrip("shinjuku", false)).toEqual(oedo);
  });
});
