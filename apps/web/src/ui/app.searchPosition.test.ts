// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BufferGeometry } from "three";
import type { Poi } from "@gteki/schema";
import type { Lang } from "../i18n.ts";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
const rail = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./surveyRailPlan.ts", () => ({ N02_CREDIT: "N02", loadSurveyRailPlan: rail.load, drawSurveyRailPlan: vi.fn() }));
import { App } from "./app.ts";

type Harness = {
  s: { lang: Lang; loaded: unknown; destination: Poi | null };
  ui: { toNote: HTMLElement; fromNote: HTMLElement };
  stationReady: boolean;
  explorer: unknown;
  renderEndpointNote: (box: HTMLElement, poi: Poi | null) => void;
};
const { bundle } = loadShinjukuBundle();
const poi = (id: string) => bundle.pois.find(p => p.id === id)!;

function app(previewNext = true, surveyCity?: () => Promise<BufferGeometry | null>) {
  const root = document.createElement("div");
  document.body.append(root);
  const a = new App(root) as unknown as Harness;
  a.s.lang = "ja";
  a.s.loaded = { key: "shinjuku", bundle };
  a.stationReady = true;
  a.explorer = { previewNext, surveyCity, refitOverview: vi.fn() };
  const field = document.createElement("div");
  field.append(a.ui.fromNote, a.ui.toNote);
  document.body.append(field);
  return a;
}
const pick = (a: Harness, p: Poi | null, box = a.ui.toNote) => { a.s.destination = p; a.renderEndpointNote(box, p); };
const panels = () => document.querySelectorAll(".sp");

beforeEach(() => rail.load.mockResolvedValue(null));
afterEach(() => { vi.restoreAllMocks(); rail.load.mockReset(); document.body.replaceChildren(); });

describe("App approximate-area figure (#463)", () => {
  it("appears beside the note only for an approximate S03 record picked in the next preview", () => {
    const off = app(false);
    pick(off, poi("poi:keio-gate:6"));
    expect(panels()).toHaveLength(0);
    document.body.replaceChildren();

    const a = app();
    for (const id of ["poi:keio-gate:1", ...bundle.pois.filter(p => p.category === "ticket_gate" && p.connectorNodeIds.length).slice(0, 3).map(p => p.id)]) {
      pick(a, poi(id));
      expect(panels()).toHaveLength(0);
    }
    // A POI that is not the loaded station's own object is never accepted.
    pick(a, { ...poi("poi:keio-gate:6") });
    expect(panels()).toHaveLength(0);
    pick(a, poi("poi:keio-gate:6"));
    expect(panels()).toHaveLength(1);
    expect(a.ui.toNote.nextElementSibling?.className).toBe("sp");
    expect(a.ui.toNote.textContent).toContain("±15 m"); // the existing note line is unchanged
  });

  it("keeps one figure across re-renders and replaces it on a new pick, language or station load", () => {
    const a = app();
    pick(a, poi("poi:jreast-gate:7"));
    const first = document.querySelector(".sp")!;
    first.querySelector<HTMLButtonElement>(".sp-open")!.click();
    a.renderEndpointNote(a.ui.toNote, poi("poi:jreast-gate:7"));
    expect(document.querySelector(".sp")).toBe(first);
    expect(first.querySelectorAll("figure")).toHaveLength(1);

    pick(a, poi("poi:jreast-gate:9"));
    expect(panels()).toHaveLength(1);
    expect(first.isConnected).toBe(false);
    expect(document.querySelector("figure")).toBeNull();

    a.s.lang = "en";
    a.renderEndpointNote(a.ui.toNote, poi("poi:jreast-gate:9"));
    expect(panels()).toHaveLength(1);
    expect(document.querySelector(".sp-open")!.textContent).toBe("Approx. area");

    const prev = document.querySelector(".sp");
    a.s.loaded = { key: "shinjuku", bundle };
    a.renderEndpointNote(a.ui.toNote, poi("poi:jreast-gate:9"));
    expect(document.querySelector(".sp")).not.toBe(prev);
    expect(panels()).toHaveLength(1);

    pick(a, null);
    expect(panels()).toHaveLength(0);
  });

  it("gives each endpoint its own figure", () => {
    const a = app();
    a.renderEndpointNote(a.ui.fromNote, poi("poi:odakyu-gate:1"));
    pick(a, poi("poi:odakyu-gate:2"));
    expect(panels()).toHaveLength(2);
    expect(a.ui.fromNote.nextElementSibling?.className).toBe("sp");
  });

  it("disposes a city copy that lands after the station is dropped", async () => {
    let resolve!: (g: BufferGeometry) => void;
    const geo = new BufferGeometry(), dispose = vi.spyOn(geo, "dispose");
    const city = vi.fn(() => new Promise<BufferGeometry>(r => { resolve = r; }));
    const a = app(true, city);
    pick(a, poi("poi:keio-gate:3"));
    document.querySelector<HTMLButtonElement>(".sp-open")!.click();
    await new Promise(r => setTimeout(r, 0));
    expect(city).toHaveBeenCalledTimes(1);
    // openStation drops the station first, then clears both notes.
    a.stationReady = false;
    a.s.loaded = null;
    a.renderEndpointNote(a.ui.toNote, null);
    expect(panels()).toHaveLength(0);
    expect((rail.load.mock.calls[0]![1] as AbortSignal).aborted).toBe(true);
    resolve(geo);
    for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0));
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(document.querySelector("canvas")).toBeNull();
  });
});
