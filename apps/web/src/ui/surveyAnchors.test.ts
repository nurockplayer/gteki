// Survey anchors (2026-12-17 JST) on the real Ikebukuro bundle; Shinjuku and synthetic bundles fail closed.
import { describe, expect, it } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { createSyntheticBundle } from "../../../../packages/navigation/src/fixtures.ts";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { surveyAnchors } from "./surveyAnchors.ts";

const parsed = parseStationFiles(manifest, graph, pois);
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const ik: StationBundle = parsed.bundle;
const anchors = surveyAnchors(ik);
const by = (id: string) => anchors.find((a) => a.id === id);
/** One changed POI or node, sharing everything else with the real bundle. */
const withPoi = (id: string, patch: object): StationBundle => ({ ...ik, pois: ik.pois.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
const withNode = (id: string, patch: object): StationBundle => ({ ...ik, nodes: ik.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });

describe("Ikebukuro public exit and gate anchors", () => {
  it("lists exactly the four JR gates, 22 street exits and four B1 stair feet", () => {
    const list = (k: string) => anchors.filter((a) => a.kind === k).map((a) => a.short.ja).sort();
    expect(list("gate")).toEqual(["JR 中央1", "JR 中央2", "JR 北", "JR 南"].sort());
    expect(list("exit")).toEqual(["10", "11", "15", "17", "18", "20a", "22", "25", "26", "27", "28", "32", "33", "34", "35", "37", "38", "39", "40", "41", "42", "43"].sort());
    expect(list("foot")).toEqual(["4↓", "13↓", "20c↓", "36↓"].sort());
    expect(new Set(anchors.map((a) => a.id)).size).toBe(anchors.length);
  });

  it("sits on the connector node itself, at its surveyed T.P. height (origin hM 0, EPSG:6697)", () => {
    expect(ik.station.origin).toMatchObject({ lat: 35.7297, lon: 139.7114, hM: 0, crs: "EPSG:6697" }); // = the survey's origin
    for (const a of anchors) {
      const poi = ik.pois.find((p) => p.id === a.id)!, node = ik.nodes.find((n) => n.id === poi.connectorNodeIds[0])!;
      expect(poi.connectorNodeIds).toHaveLength(1);
      expect(poi.paid).toBe(false);
      expect([a.east, a.north, a.tp]).toEqual([node.position.x, node.position.y, node.position.z]);
      expect(node.kind).toBe({ gate: "ticket_gate", exit: "exit", foot: "stair_end" }[a.kind]);
      expect(a.tp).toBeGreaterThan(a.kind === "exit" ? 31 : 27); // street tops TP 31.27–33.17 m, B1 TP 27.58–28.49 m
      expect(a.tp).toBeLessThan(a.kind === "exit" ? 33.2 : 28.5);
    }
  });

  it("keeps the published names and states the stair foot and the top-step limit", () => {
    expect(by("exit-4")).toMatchObject({ label: { ja: "4番出口（階段下）", en: "Exit 4 (stair foot)" }, short: { ja: "4↓", en: "4↓" } });
    expect(by("exit-20c")).toMatchObject({ kind: "foot", tp: 27.91, label: { ja: "20c番出口（階段下）", en: "Exit 20c (stair foot)" }, short: { ja: "20c↓", en: "20c↓" } });
    expect(by("exit-20a")).toMatchObject({ kind: "exit", tp: 32.794, label: { ja: "20a番出口（最上段）", en: "Exit 20a (top step)" }, short: { ja: "20a", en: "20a" } });
    expect(by("exit-25")).toMatchObject({ kind: "exit", tp: 32.323, label: { ja: "25番出口（最上段）", en: "Exit 25 (top step)" }, short: { ja: "25", en: "25" } });
    const translated = withPoi("exit-25", { notes: [{ lang: "en", at: "modeled_end", text: "Last tread" }] });
    expect(surveyAnchors(translated).find(a => a.id === "exit-25")?.label).toEqual(by("exit-25")!.label);
    const originOnly = withPoi("exit-22", { notes: [{ lang: "ja", at: "origin", text: "最上段から出発" }] });
    expect(surveyAnchors(originOnly).find(a => a.id === "exit-22")?.label).toEqual(by("exit-22")!.label);
    expect(by("exit-22")).toMatchObject({ label: { ja: "22番出口", en: "Exit 22" }, short: { ja: "22", en: "22" } });
    expect(by("jr-central-gate-1")).toMatchObject({ label: { ja: "JR 中央1改札", en: "JR Central Gate 1" }, short: { ja: "JR 中央1", en: "JR Central 1" } });
    expect(by("jr-south-gate")?.short).toEqual({ ja: "JR 南", en: "JR South" });
    // No English name is recorded for the North Gate: the published Japanese name stays as is.
    expect(by("jr-north-gate")).toMatchObject({ label: { ja: "JR 北改札", en: "JR 北改札" }, short: { ja: "JR 北", en: "JR 北" } });
    const text = anchors.flatMap((a) => [a.label.ja, a.label.en, a.short.ja, a.short.en]).join("\n");
    expect(text).not.toMatch(/PLATEAU|営業|時間|open|hours|\d{1,2}:\d{2}/i);
  });

  it("leaves out gates without their own gate node, connector-less POIs and anything not an exit or gate", () => {
    expect(by("tobu-central-gate-2")).toBeUndefined(); // tied to passage junction c_w; the gate opening is unverified
    for (const p of ik.pois) if (!p.connectorNodeIds.length) expect(by(p.id)).toBeUndefined();
    expect(ik.pois.filter((p) => p.category === "ticket_gate")).toHaveLength(19);
    expect(anchors.every((a) => /^(exit|jr)-/.test(a.id))).toBe(true);
  });

  it("fails closed on unknown fare side, unknown height, symbolic floors, shared connectors and hidden sources", () => {
    expect(surveyAnchors(withPoi("exit-22", { paid: null })).map((a) => a.id)).not.toContain("exit-22");
    expect(surveyAnchors(withNode("x22", { position: { x: 80, y: 114.5, z: null }, renderZ: 32.4 })).map((a) => a.id)).not.toContain("exit-22");
    expect(surveyAnchors(withPoi("exit-26", { connectorNodeIds: ["x22"] })).map((a) => a.id)).not.toContain("exit-22");
    expect(surveyAnchors(withPoi("exit-22", { connectorNodeIds: ["x22", "x26"] })).map((a) => a.id)).not.toContain("exit-22");
    const b1Symbolic = { ...ik, floors: ik.floors.map((f) => (f.id === "b1" ? { ...f, elevationSource: "symbolic" as const } : f)) };
    expect(surveyAnchors(b1Symbolic).map((a) => a.kind)).toEqual(Array(22).fill("exit"));
    const preview = { ...ik, sources: ik.sources.map((s) => (s.id === "toshima-terminal-sign-guideline-draft-v1.3" ? { ...s, notes: `[preview] ${s.notes ?? ""}` } : s)) };
    expect(surveyAnchors(preview).map((a) => a.id)).not.toContain("exit-22");
    expect(surveyAnchors({ ...ik, station: { ...ik.station, origin: { ...ik.station.origin, hM: null } } })).toEqual([]);
    expect(surveyAnchors({ ...ik, station: { ...ik.station, origin: { ...ik.station.origin, crs: "EPSG:6668" } } })).toEqual([]);
  });
});

describe("other stations", () => {
  it("Shinjuku: symbolic floors and no origin height give no anchors", () => {
    const sj = loadShinjukuBundle().bundle;
    expect(sj.station.origin.hM).toBeNull();
    expect(sj.floors.every((f) => f.elevationSource === "symbolic")).toBe(true);
    expect(surveyAnchors(sj)).toEqual([]);
  });

  it("synthetic bundles give none", () => {
    expect(surveyAnchors(createSyntheticBundle())).toEqual([]);
  });
});
