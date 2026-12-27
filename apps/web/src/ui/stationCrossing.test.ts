import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { StationBundle } from "@gteki/schema";
import { crossingHref, crossingRequest, stationCrossing } from "./stationCrossing.ts";
import { landingFor } from "./stationLinks.ts";

for (const key of ["ikebukuro", "shinjuku"] as const) {
  const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../../stations/${key}/gteki/${name}.json`, import.meta.url), "utf8"));
  const bundle: StationBundle = { ...read("station"), ...read("graph"), ...read("pois") };
  it(key + " arrives facing out of the fare boundary on its public B1 walk", () => {
    const gate = stationCrossing(key, bundle)!;
    const { position: p } = gate;
    expect(gate.near(p)).toBe(true);
    expect(gate.near({ ...p, z: p.z + 3 })).toBe(false);
    const ik = key === "ikebukuro";
    expect(gate.heading).toBeCloseTo(ik ? -5.44 : 70.15, 1);
    expect(p.z).toBe(ik ? 27.91 : -7.8);
    expect(gate.near(ik ? { x: -24, y: 58, z: p.z } : { x: -66.15, y: 181.44, z: p.z })).toBe(false);
    expect(stationCrossing(key, { ...bundle, edges: bundle.edges.filter(e => e.paid) })).toBeNull();
    expect(stationCrossing(key, { ...bundle, pois: [] })).toBeNull();
  });
  it(key + " keeps deep links separate from the two-way gate crossing", () => {
    const params = new URL(crossingHref(key, "zh"), "https://example.test").searchParams;
    expect(params.has("next")).toBe(false);
    expect(crossingRequest(params)).toBe(true);
    expect(landingFor(params)).toBeNull();
    expect(params.get("returnLang")).toBe("zh");
    expect(crossingRequest(new URLSearchParams({ station: key, jump: key === "ikebukuro" ? "e27" : "central1" }))).toBe(false);
    for (const k of ["from", "to", "open"]) {
      const deep = new URLSearchParams(params);
      deep.set(k, "search");
      expect(crossingRequest(deep)).toBe(false);
    }
  });
}
