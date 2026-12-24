// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { floorDisplayName } from "@gteki/navigation";
import { parseStationFiles, type Edge, type Floor, type Node as StationNode, type Poi, type StationBundle, type Vec3N } from "@gteki/schema";
import { createSyntheticBundle, syntheticEdge, syntheticEvidence } from "../../../../packages/navigation/src/fixtures.ts";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { mountStationLevel, stationLevelPois, stationLevels, type StationLevel } from "./stationLevels.ts";

// ---- Invented fixture (coordinates, names and evidence are made up for tests) ----

type P = readonly [number, number, number];

const floor = (id: string, label: string, elevationM: number, operatorId = "operator-a", intermediate = false): Floor => ({
  id, operatorId, sourceLabels: [{ operatorId, label, sourceId: "fixture-geometry" }], ordinal: null, intermediate,
  elevationM, elevationSource: "source-derived", renderElevationM: elevationM,
});
const node = (id: string, floorId: string, x: number, y: number, z: number, kind: StationNode["kind"] = "junction"): StationNode =>
  ({ id, floorId, position: { x, y, z }, kind, inOut: null, sourceRefs: [] });
const line = (pts: readonly P[]): Vec3N[] => pts.map(([x, y, z]) => ({ x, y, z }));
const edge = (id: string, from: string, to: string, pts: readonly P[] | null, overrides: Partial<Edge> = {}): Edge =>
  syntheticEdge(id, from, to, { verification: "verified", ...(pts ? { geometry: line(pts) } : {}), ...overrides });
const poi = (id: string, category: Poi["category"], connectorNodeIds: string[], floorId: Poi["floorId"], overrides: Partial<Poi> = {}): Poi => ({
  id, category, names: [{ lang: "en", text: id }], aliases: [], floorId, displayPosition: null, connectorNodeIds, paid: false,
  evidence: syntheticEvidence(), ...overrides,
});

/** Same-level edges that must never be drawn or anchor anything; each sits at ENU y >= 100 on the concourse. */
const NEGATIVE: [string, Partial<Edge> | null][] = [
  ["unverified", { verification: "unverified" }],
  ["geometry-only", { verification: "geometry_only" }],
  ["synthetic", { verification: "synthetic" }],
  ["closed", { closed: true }],
  ["fare-crossing", { crossesFareBoundary: true }],
  ["fare-unknown", { crossesFareBoundary: null }],
  ["paid-unknown", { paid: null }],
  ["gate-mode", { mode: "gate" }],
  ["private", { geometryEvidence: syntheticEvidence("private-src") }],
  ["restricted", { geometryEvidence: syntheticEvidence("restricted-src") }],
  ["private-access", { accessEvidence: syntheticEvidence("private-src") }],
  ["scene-gap", { attributes: { sceneGap: true } }],
  ["approx-height", { attributes: { displayHeightApprox: true } }],
  ["chord", null], // no polyline: a node-to-node chord is never drawn
];

/** Floor-changing edges that must never count as vertical access. */
const NEGATIVE_VERTICAL: [string, Partial<Edge>][] = [
  ["v-unverified", { mode: "stairs", verification: "unverified" }],
  ["v-closed", { mode: "escalator", closed: true }],
  ["v-fare", { mode: "stairs", crossesFareBoundary: true }],
  ["v-paid-unknown", { mode: "ramp", paid: null }],
  ["v-walk", { mode: "walk" }],
];

function fixture(): StationBundle {
  const b = createSyntheticBundle([]);
  b.sources.push(
    { ...b.sources[0]!, id: "private-src", notes: "[tier P] invented private addition" },
    { ...b.sources[0]!, id: "restricted-src", rights: "RESTRICTED" },
  );
  b.floors = [
    floor("upper", "1F", 4),
    floor("upper-ramp", "1F", 4.6), // a raised slab of the same storey, reached by a ramp
    floor("landing", "B1–1F", 2, "operator-a", true),
    floor("concourse", "B1", 0),
    floor("other-concourse", "B1", 0, "operator-b"),
    floor("deep", "B3", -10),
    floor("ghost", "2F", 8),
  ];
  b.nodes = [
    node("cx", "concourse", 0, -10, 0, "exit"),
    node("c0", "concourse", 0, 0, 0),
    node("c1", "concourse", 20, 0, 0),
    node("c2", "concourse", 20, 15, 0, "stair_end"),
    node("g", "concourse", 30, 0, 0, "ticket_gate"),
    node("p0", "concourse", 40, 0, 0),
    node("p1", "concourse", 50, 0, 0),
    node("e0", "concourse", 5, 5, 0, "elevator"),
    node("l0", "landing", 20, 20, 2),
    node("l1", "landing", 22, 20, 2),
    node("u0", "upper", 20, 25, 4, "stair_end"),
    node("u1", "upper", 35, 25, 4, "exit"),
    node("ur", "upper-ramp", 35, 30, 4.6),
    node("e1", "deep", 5, 5, -10, "elevator"),
    node("d1", "deep", 25, 5, -10),
    node("o0", "other-concourse", 60, 0, 0),
    node("o1", "other-concourse", 70, 0, 0),
    node("h0", "ghost", 0, 0, 8),
    node("h1", "ghost", 10, 0, 8),
  ];
  b.edges = [
    edge("cx-c0", "cx", "c0", [[0, -10, 0], [0, 0, 0]]),
    edge("c0-c1", "c0", "c1", [[0, 0, 0], [10, -2, 0], [20, 0, 0]]),
    edge("c1-c2", "c1", "c2", [[20, 0, 0], [20, 15, 0]]),
    // A short flight up and down again on one level: a trace, not a level change.
    edge("c1-g", "c1", "g", [[20, 0, 0], [25, 0, 0.8], [30, 0, 0]], { mode: "stairs" }),
    edge("g-p0", "g", "p0", [[30, 0, 0], [35, 1, 0], [40, 0, 0]], { mode: "gate", crossesFareBoundary: true, paid: null }),
    edge("p0-p1", "p0", "p1", [[40, 0, 0], [45, -1, 0], [50, 0, 0]], { paid: true }),
    edge("c2-l0", "c2", "l0", [[20, 15, 0], [20, 17.5, 1], [20, 20, 2]], { mode: "stairs" }),
    edge("c2-l0-esc", "c2", "l0", [[20, 15, 0], [20.5, 17.5, 1], [20, 20, 2]], { mode: "escalator", direction: "forward" }),
    edge("l0-l1", "l0", "l1", [[20, 20, 2], [22, 20, 2]]),
    edge("l0-u0", "l0", "u0", [[20, 20, 2], [20, 22.5, 3], [20, 25, 4]], { mode: "stairs" }),
    edge("u0-u1", "u0", "u1", [[20, 25, 4], [27, 26, 4], [35, 25, 4]]),
    edge("u1-ur", "u1", "ur", [[35, 25, 4], [35, 27.5, 4.3], [35, 30, 4.6]], { mode: "ramp" }),
    edge("e0-e1", "e0", "e1", null, { mode: "elevator", lengthM: null }),
    edge("e1-d1", "e1", "d1", [[5, 5, -10], [15, 6, -10], [25, 5, -10]], { paid: true }),
    edge("o0-o1", "o0", "o1", [[60, 0, 0], [65, 1, 0], [70, 0, 0]]),
    edge("h-unverified", "h0", "h1", [[0, 0, 8], [5, 1, 8], [10, 0, 8]], { verification: "unverified" }),
    edge("h-closed", "h0", "h1", [[0, 0, 8], [5, -1, 8], [10, 0, 8]], { closed: true }),
  ];
  NEGATIVE.forEach(([name, overrides], i) => {
    const y = 100 + i * 5;
    b.nodes.push(node(`n-${name}-a`, "concourse", 0, y, 0), node(`n-${name}-b`, "concourse", 10, y, 0));
    b.edges.push(edge(`n-${name}`, `n-${name}-a`, `n-${name}-b`, overrides ? [[0, y, 0], [5, y + 1, 0], [10, y, 0]] : null, overrides ?? {}));
  });
  NEGATIVE_VERTICAL.forEach(([name, overrides], i) => {
    const x = 100 + i * 10;
    b.nodes.push(node(`${name}-a`, "concourse", x, 200, 0), node(`${name}-b`, "deep", x, 200, -10));
    b.edges.push(edge(name, `${name}-a`, `${name}-b`, [[x, 200, 0], [x, 205, -10]], overrides));
  });
  b.pois = [
    poi("exit-a", "exit", ["cx"], "concourse"),
    poi("exit-unroutable", "exit", [], "concourse"),
    poi("exit-unverified", "exit", ["n-unverified-a"], "concourse"),
    poi("exit-private", "exit", ["c0"], "concourse", { evidence: syntheticEvidence("private-src") }),
    poi("exit-ghost", "exit", ["h0"], "ghost"),
    poi("gate-main", "ticket_gate", ["g"], "concourse", { paid: null }),
    poi("exit-upper", "exit", ["u1"], "upper"),
    poi("shop", "shop", ["c0"], "concourse"),
  ];
  return b;
}

const has = (points: readonly THREE.Vector3[], x: number, y: number, z: number) =>
  points.some((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6 && Math.abs(p.z - z) < 1e-6);
const byId = (levels: StationLevel[], id: string) => levels.find((l) => l.id === id)!;

const PAID = 0xc39bff, UNPAID = 0x2fe6a0;

/** x coordinates of the core-draw vertices in one colour. */
function coreXs(root: THREE.Object3D, hex: number): number[] {
  const cores = root.getObjectByName("station-level-cores") as THREE.Mesh;
  const pos = cores.geometry.getAttribute("position"), col = cores.geometry.getAttribute("color");
  const c = new THREE.Color(hex);
  const xs: number[] = [];
  for (let i = 0; i < col.count; i++) {
    if (Math.abs(col.getX(i) - c.r) < 1e-5 && Math.abs(col.getY(i) - c.g) < 1e-5 && Math.abs(col.getZ(i) - c.b) < 1e-5) xs.push(pos.getX(i));
  }
  return xs;
}

/** The fixture plus labels: multi-level connectors, a private-ref stair node and a scene-gap stair. */
function labelled(): StationBundle {
  const b = fixture();
  b.sources.push({ ...b.sources[0]!, id: "preview-src", notes: "[preview] invented preview layer" });
  b.nodes.push(
    { ...node("pv", "concourse", 5, 10, 0, "stair_end"), sourceRefs: [{ sourceId: "private-src", featureId: "invented" }] },
    node("pvd", "deep", 5, 10, -10, "stair_end"),
    node("gp", "concourse", 8, 14, 0, "stair_end"),
    node("gpd", "deep", 8, 14, -10, "stair_end"),
  );
  b.edges.push(
    edge("pv-stairs", "pv", "pvd", [[5, 10, 0], [5, 10, -10]], { mode: "stairs" }),
    edge("gp-stairs", "gp", "gpd", [[8, 14, 0], [8, 14, -10]], { mode: "stairs", attributes: { sceneGap: true } }),
  );
  b.pois.push(
    poi("toilet-b1", "toilet", ["c0"], "concourse"),
    poi("toilet-b3", "toilet", ["d1"], "deep"),
    poi("lift-both", "elevator", ["e1", "e0"], null),
    poi("transfer-both", "transfer", ["d1", "c1", "c2"], null),
    poi("exit-from-upper", "exit", ["u1", "cx"], "upper"),
    poi("toilet-private", "toilet", ["c0"], "concourse", { evidence: syntheticEvidence("private-src") }),
    poi("toilet-restricted", "toilet", ["c0"], "concourse", { evidence: syntheticEvidence("restricted-src") }),
    poi("toilet-preview", "toilet", ["c0"], "concourse", { evidence: syntheticEvidence("preview-src") }),
    poi("toilet-private-node", "toilet", ["pv"], "concourse"),
    poi("toilet-gap", "toilet", ["gp"], "concourse"),
    poi("toilet-closed", "toilet", ["n-closed-a"], "concourse"),
    poi("toilet-display-only", "toilet", [], "concourse", { displayPosition: { x: 0, y: 0, z: 0 } }),
    poi("toilet-misfiled", "toilet", ["c0"], "deep"),
  );
  return b;
}

describe("stationLevels on an invented fixture", () => {
  it("lists levels highest to lowest, merging a same-storey slab and leaving out landings and empty floors", () => {
    const levels = stationLevels(fixture(), "en");
    expect(levels.map((l) => l.id)).toEqual(["upper+upper-ramp", "concourse", "other-concourse", "deep"]);
  });

  it("labels with floorDisplayName and names the operator only where two levels share a label", () => {
    const b = fixture();
    expect(stationLevels(b, "en").map((l) => l.label)).toEqual(["1F", "B1 (Synthetic operator A)", "B1 (Synthetic operator B)", "B3"]);
    expect(stationLevels(b, "ja").map((l) => l.label)).toEqual(["1F", "B1（Synthetic operator A）", "B1（Synthetic operator B）", "B3"]);
    b.floors.find((f) => f.id === "deep")!.displayNames = [{ lang: "ja", text: "地下3階" }, { lang: "en", text: "B3" }];
    expect(stationLevels(b, "ja").at(-1)!.label).toBe(floorDisplayName(b.floors.find((f) => f.id === "deep"), "ja"));
  });

  it("counts tied exits and gates, and distinct vertical access points rather than edges", () => {
    const levels = stationLevels(fixture(), "en");
    const counts = (id: string) => { const l = byId(levels, id); return { exits: l.exits, gates: l.gates, vertical: l.vertical }; };
    // c2 carries a stair and an escalator (one point); e0 is the lift; every negative vertical edge is ignored.
    expect(counts("concourse")).toEqual({ exits: 1, gates: 1, vertical: 2 });
    // The ramp to the raised slab is inside the storey, so only the stair from the landing counts.
    expect(counts("upper+upper-ramp")).toEqual({ exits: 1, gates: 0, vertical: 1 });
    expect(counts("deep")).toEqual({ exits: 0, gates: 0, vertical: 1 });
    expect(counts("other-concourse")).toEqual({ exits: 0, gates: 0, vertical: 0 });
  });

  it("returns renderer coordinates (x, z, -y) on the true polylines, never chords or other floors", () => {
    const levels = stationLevels(fixture(), "en");
    const concourse = byId(levels, "concourse").points;
    expect(has(concourse, 10, 0, 2)).toBe(true); // c0-c1 bend at ENU (10, -2, 0)
    expect(has(concourse, 25, 0.8, 0)).toBe(true); // same-level flight keeps its real height
    expect(has(concourse, 45, 0, 1)).toBe(true); // paid passage, drawn apart from the public one
    expect(has(concourse, 0, 0, 10)).toBe(true); // exit node
    expect(has(concourse, 5, 0, -5)).toBe(true); // lift node
    expect(has(concourse, 35, 0, -1)).toBe(false); // the fare gate edge itself
    expect(has(concourse, 20, 1, -17.5)).toBe(false); // the stair towards the landing
    expect(concourse.every((p) => p.z > -100)).toBe(true); // every negative edge
    const upper = byId(levels, "upper+upper-ramp").points;
    expect(has(upper, 35, 4.3, -27.5)).toBe(true);
    expect(has(upper, 35, 4, -25)).toBe(true);
    expect(has(byId(levels, "deep").points, 15, -10, -6)).toBe(true);
    expect(levels.some((l) => has(l.points, 22, 2, -20))).toBe(false); // the landing's own walk
  });

  it("hands out fresh points each call", () => {
    const b = fixture();
    const first = stationLevels(b, "en");
    const x = first[0]!.points[0]!.x;
    first[0]!.points[0]!.x += 1000;
    expect(stationLevels(b, "en")[0]!.points[0]!.x).toBe(x);
  });

  it("finds nothing in a bundle with only unverified data", () => {
    const b = fixture();
    b.edges = b.edges.map((e) => ({ ...e, verification: "unverified" as const }));
    expect(stationLevels(b, "en")).toEqual([]);
  });
});

describe("stationLevelPois on an invented fixture", () => {
  const idsOn = (b: StationBundle, id: string) => stationLevelPois(b, byId(stationLevels(b, "en"), id)).map((p) => p.id);

  it("flags paid and unpaid traces per level", () => {
    const flags = (id: string) => { const l = byId(stationLevels(fixture(), "en"), id); return [l.hasPaid, l.hasUnpaid]; };
    expect(flags("concourse")).toEqual([true, true]);
    expect(flags("deep")).toEqual([true, false]);
    expect(flags("other-concourse")).toEqual([false, true]);
    expect(flags("upper+upper-ramp")).toEqual([false, true]);
  });

  it("keeps each label on its own storey: the B3 toilet never shows from B1, nor B1's from B3", () => {
    const b = labelled();
    const concourse = idsOn(b, "concourse"), deep = idsOn(b, "deep"), upper = idsOn(b, "upper+upper-ramp");
    expect(concourse).toEqual(expect.arrayContaining(["toilet-b1", "shop", "exit-a"]));
    expect(concourse).not.toContain("toilet-b3");
    expect(deep).toContain("toilet-b3");
    expect(deep).not.toContain("toilet-b1");
    expect(deep).not.toContain("shop");
    expect(upper).not.toContain("toilet-b1");
    expect(upper).not.toContain("toilet-b3");
    const nodes = new Map(b.nodes.map((n) => [n.id, n]));
    for (const level of stationLevels(b, "en")) {
      const members = new Set(level.id.split("+"));
      for (const p of stationLevelPois(b, level)) for (const id of p.connectorNodeIds) expect(members.has(nodes.get(id)!.floorId), `${level.id} ${p.id}`).toBe(true);
    }
  });

  it("trims multi-level connectors to the level's own, first on the level, same id, bundle untouched", () => {
    const b = labelled();
    const before = JSON.stringify(b.pois);
    const original = (id: string) => b.pois.find((p) => p.id === id)!;
    const on = (level: string, id: string) => stationLevelPois(b, byId(stationLevels(b, "en"), level)).find((p) => p.id === id)!;
    expect(on("concourse", "lift-both").connectorNodeIds).toEqual(["e0"]);
    expect(on("deep", "lift-both").connectorNodeIds).toEqual(["e1"]);
    expect(on("concourse", "transfer-both").connectorNodeIds).toEqual(["c1", "c2"]);
    expect(on("deep", "transfer-both").connectorNodeIds).toEqual(["d1"]);
    // An exit is tied by its connector, like the overlay's rings: the street exit's B1 end labels B1.
    expect(on("concourse", "exit-from-upper").connectorNodeIds).toEqual(["cx"]);
    expect(on("upper+upper-ramp", "exit-from-upper").connectorNodeIds).toEqual(["u1"]);
    const trimmed = on("concourse", "lift-both");
    expect(trimmed).not.toBe(original("lift-both"));
    expect({ ...trimmed, connectorNodeIds: original("lift-both").connectorNodeIds }).toEqual(original("lift-both"));
    expect(on("concourse", "shop")).toBe(original("shop"));
    expect(on("deep", "toilet-b3")).toBe(original("toilet-b3"));
    expect(JSON.stringify(b.pois)).toBe(before);
  });

  it("drops private, restricted, preview, private-node, gap, closed, display-only and misfiled POIs", () => {
    const b = labelled();
    const shown = new Set(stationLevels(b, "en").flatMap((l) => stationLevelPois(b, l).map((p) => p.id)));
    for (const id of ["exit-private", "exit-unverified", "exit-unroutable", "exit-ghost", "toilet-private", "toilet-restricted", "toilet-preview",
      "toilet-private-node", "toilet-gap", "toilet-closed", "toilet-display-only", "toilet-misfiled"]) expect(shown.has(id), id).toBe(false);
    // The stair from a private-ref node is no vertical access; the scene-gap stair still is, but anchors nothing.
    const levels = stationLevels(b, "en");
    expect(byId(levels, "concourse").vertical).toBe(3);
    expect(byId(levels, "deep").vertical).toBe(2);
    expect(levels.flatMap((l) => l.points).some((p) => Math.abs(p.x - 5) < 1e-6 && Math.abs(p.z + 10) < 1e-6)).toBe(false);
  });

  it("leaves out a floor whose own source labels are private, and every label on it", () => {
    const b = labelled();
    b.pois.push(poi("toilet-other", "toilet", ["o0"], "other-concourse"));
    const other = b.floors.find((f) => f.id === "other-concourse")!;
    other.sourceLabels = [{ ...other.sourceLabels[0]!, sourceId: "private-src" }];
    const levels = stationLevels(b, "en");
    expect(levels.map((l) => l.id)).not.toContain("other-concourse");
    expect(levels.flatMap((l) => stationLevelPois(b, l)).some((p) => p.id === "toilet-other")).toBe(false);
  });

  it("returns nothing for a level the bundle does not have", () => {
    const b = labelled();
    expect(stationLevelPois(b, { id: "nowhere", label: "?", points: [], exits: 0, gates: 0, vertical: 0 })).toEqual([]);
  });
});

describe("mountStationLevel on an invented fixture", () => {
  it("draws paid passages in lilac at a legible width and unpaid ones a little narrower in green", () => {
    const b = fixture();
    const scene = new THREE.Scene();
    const mounted = mountStationLevel(scene, b, byId(stationLevels(b, "en"), "concourse"));
    const paid = coreXs(scene, PAID), unpaid = coreXs(scene, UNPAID);
    // The paid run p0-p1 spans x 40..50 and ends in discs of its half-width.
    expect(Math.min(...paid)).toBeCloseTo(40 - 0.58, 4);
    expect(Math.max(...paid)).toBeCloseTo(50 + 0.58, 4);
    // The public run starts at x 0 (cx and c0), ending in discs of its half-width.
    expect(Math.min(...unpaid)).toBeCloseTo(-0.48, 4);
    mounted.dispose();
  });

  const drawablesOf = (root: THREE.Object3D) => {
    const out: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh || (o as THREE.LineSegments).isLineSegments) out.push(o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>);
    });
    return out;
  };

  it("adds one unpickable overlay group of three draws, on its own level only, and disposes it", () => {
    const b = fixture();
    const level = byId(stationLevels(b, "en"), "concourse");
    const scene = new THREE.Scene();
    const keep = new THREE.Object3D();
    scene.add(keep);
    const mounted = mountStationLevel(scene, b, level);
    expect(scene.children.length).toBe(2);
    expect(scene.children[0]).toBe(keep);
    const drawables = drawablesOf(scene.children[1]!);
    expect(drawables.length).toBe(3);
    for (const d of drawables) {
      expect(d.material.depthTest).toBe(false);
      expect(d.material.depthWrite).toBe(false);
      expect(d.material.transparent).toBe(true);
      expect(d.renderOrder).toBeGreaterThan(0);
      expect(d.renderOrder).toBeLessThan(5); // under the route overlays
      const pos = d.geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        // Nothing reaches the landing (y 2), the upper storey (y 4) or the stair towards them (z < -16.5).
        expect(Math.abs(pos.getY(i))).toBeLessThanOrEqual(1.5);
        expect(pos.getZ(i)).toBeGreaterThan(-16.5);
        expect(pos.getX(i)).toBeLessThan(55);
      }
    }
    const ray = new THREE.Raycaster(new THREE.Vector3(10, 50, 2), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(scene, true)).toEqual([]);

    expect(mounted.bounds.isEmpty()).toBe(false);
    for (const p of level.points) expect(mounted.bounds.containsPoint(p)).toBe(true);

    let disposed = 0;
    for (const d of drawables) {
      d.geometry.addEventListener("dispose", () => disposed++);
      d.material.addEventListener("dispose", () => disposed++);
    }
    mounted.dispose();
    mounted.dispose();
    expect(disposed).toBe(6);
    expect(scene.children).toEqual([keep]);
  });

  it("frames a small level with a usable minimum extent", () => {
    const b = fixture();
    const scene = new THREE.Scene();
    const mounted = mountStationLevel(scene, b, byId(stationLevels(b, "en"), "other-concourse"));
    const size = mounted.bounds.getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThanOrEqual(30);
    expect(size.z).toBeGreaterThanOrEqual(30);
    mounted.dispose();
    expect(scene.children).toEqual([]);
  });

  /** Renderer positions of one overlay draw. */
  const verts = (root: THREE.Object3D, name: string) => {
    const pos = (root.getObjectByName(name) as THREE.Mesh).geometry.getAttribute("position");
    return Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i));
  };

  it("draws a zoomed place's close-up compactly: 0.24x passages and rails, 0.37x marks, same centrelines, colours, draws and frame", () => {
    const b = fixture();
    const level = byId(stationLevels(b, "en"), "concourse");
    const whole = new THREE.Scene(), close = new THREE.Scene();
    const full = mountStationLevel(whole, b, level);
    const detail = mountStationLevel(close, b, level, true);
    for (const [root, line, mark] of [[whole, 1, 1], [close, 0.24, 0.37]] as const) {
      // Passages around the same centrelines: the paid run x 40..50 and the public run from x 0, ending in discs.
      expect(Math.min(...coreXs(root, PAID))).toBeCloseTo(40 - 0.58 * line, 4);
      expect(Math.max(...coreXs(root, PAID))).toBeCloseTo(50 + 0.58 * line, 4);
      expect(Math.min(...coreXs(root, UNPAID))).toBeCloseTo(-0.48 * line, 4);
      // Rails either side of the exit run's end (cx at x 0, renderer z 10), at the casing half-width.
      const rails = verts(root, "station-level-rails").filter((p) => Math.abs(p.z - 10) < 1e-6);
      expect(rails.length).toBe(2);
      for (const p of rails) expect(Math.abs(p.x)).toBeCloseTo(1.1 * line, 4);
      // The gate at x 30: pale ring and dark back (2.45 m half-width, about 0.91 m close up).
      expect(Math.max(...coreXs(root, 0xf4f8f6))).toBeCloseTo(30 + 1.95 * mark, 4);
      expect(Math.max(...verts(root, "station-level-casing").filter((p) => p.x > 29 && p.x < 35).map((p) => p.x))).toBeCloseTo(30 + 2.45 * mark, 4);
      // The exit ring at cx and the vertical tick at the stair node c2 (20, 15).
      expect(Math.max(...coreXs(root, 0xffc83d))).toBeCloseTo(2.2 * mark, 4);
      const tick = verts(root, "station-level-rails").filter((p) => Math.abs(p.x - 20) < 1e-6 && Math.abs(p.z + 15) < 1e-6);
      expect(Math.max(...tick.map((p) => p.y))).toBeCloseTo(1.2 * mark, 4);
    }
    expect(Math.max(...verts(close, "station-level-casing").filter((p) => p.x > 29 && p.x < 35).map((p) => p.x)) - 30).toBeCloseTo(0.91, 2);
    // Same draws in the same order, the same colours per vertex, and the same frame.
    const draws = (root: THREE.Object3D) => drawablesOf(root).map((d) => [d.name, d.renderOrder, d.geometry.getAttribute("position").count]);
    expect(draws(close)).toEqual(draws(whole));
    const colours = (root: THREE.Object3D) => Array.from((root.getObjectByName("station-level-cores") as THREE.Mesh).geometry.getAttribute("color").array);
    expect(colours(close)).toEqual(colours(whole));
    expect(detail.bounds).toEqual(full.bounds);
    full.dispose();
    detail.dispose();
    expect(whole.children).toEqual([]);
    expect(close.children).toEqual([]);
  });
});

// ---- Real station data ----

const ikebukuro = (): StationBundle => {
  const parsed = parseStationFiles(manifest, graph, pois, tenants);
  if (!parsed.ok) throw new Error("Ikebukuro station files failed validation");
  return parsed.bundle;
};
const shinjuku = (): StationBundle => loadShinjukuBundle().bundle;

const stations: [name: string, load: () => StationBundle, floorId: string][] = [
  ["Shinjuku", shinjuku, "toei-nwd-m1"],
  ["Ikebukuro", ikebukuro, "b1"],
];

for (const [name, load, concourseFloor] of stations) {
  describe(`stationLevels on the real ${name} bundle`, () => {
    const bundle = load();
    const floors = new Map(bundle.floors.map((f) => [f.id, f]));
    const levels = stationLevels(bundle, "en");
    const members = (l: StationLevel) => l.id.split("+").map((id) => floors.get(id)!);

    it("lists real floors, highest first, with their display names", () => {
      expect(levels.length).toBeGreaterThan(name === "Shinjuku" ? 1 : 0);
      expect(new Set(levels.map((l) => l.id)).size).toBe(levels.length);
      for (const l of levels) expect(members(l).every(Boolean)).toBe(true);
      const heights = levels.map((l) => Math.max(...members(l).map((f) => f.renderElevationM)));
      for (let i = 1; i < heights.length; i++) expect(heights[i]!).toBeLessThanOrEqual(heights[i - 1]!);
      for (const lang of ["ja", "en"] as const) {
        stationLevels(bundle, lang).forEach((l, i) => {
          expect(l.id).toBe(levels[i]!.id);
          expect(l.label.startsWith(floorDisplayName(members(l)[0], lang))).toBe(true);
        });
      }
      expect(levels.some((l) => l.id.split("+").includes(concourseFloor))).toBe(true);
    });

    it("keeps landings out unless an exit or gate is tied to them, and ties real exits", () => {
      for (const l of levels) {
        expect(l.points.length).toBeGreaterThan(0);
        for (const n of [l.exits, l.gates, l.vertical]) expect(Number.isInteger(n) && n >= 0).toBe(true);
        if (members(l).every((f) => f.intermediate)) expect(l.exits + l.gates).toBeGreaterThan(0);
      }
      expect(levels.reduce((sum, l) => sum + l.exits, 0)).toBeGreaterThan(0);
    });

    it("invents no coordinates: every point is a node or a polyline vertex of the bundle", () => {
      const key = (x: number, y: number) => `${x.toFixed(3)},${y.toFixed(3)}`;
      const real = new Set<string>();
      for (const n of bundle.nodes) real.add(key(n.position.x, n.position.y));
      for (const e of bundle.edges) for (const p of e.geometry ?? []) real.add(key(p.x, p.y));
      for (const l of levels) for (const p of l.points) expect(real.has(key(p.x, -p.z)), `${l.id} ${p.x},${-p.z}`).toBe(true);
    });

    it("mounts and disposes every level without leaving anything in the scene", () => {
      const scene = new THREE.Scene();
      for (const l of levels) {
        const mounted = mountStationLevel(scene, bundle, l);
        expect(scene.children.length).toBe(1);
        expect(mounted.bounds.isEmpty()).toBe(false);
        for (const p of l.points) expect(mounted.bounds.containsPoint(p)).toBe(true);
        mounted.dispose();
        expect(scene.children.length).toBe(0);
      }
    });

    it("labels each level only with POIs whose connectors are on it, matching the exit and gate rings", () => {
      const original = new Map(bundle.pois.map((p) => [p.id, p]));
      const nodes = new Map(bundle.nodes.map((n) => [n.id, n]));
      let total = 0;
      for (const l of levels) {
        const own = new Set(l.id.split("+"));
        const shown = stationLevelPois(bundle, l);
        total += shown.length;
        expect(typeof l.hasPaid).toBe("boolean");
        expect(typeof l.hasUnpaid).toBe("boolean");
        for (const p of shown) {
          const source = original.get(p.id)!;
          expect(source).toBeDefined();
          expect(p.connectorNodeIds.length).toBeGreaterThan(0);
          for (const id of p.connectorNodeIds) {
            expect(source.connectorNodeIds).toContain(id);
            expect(own.has(nodes.get(id)!.floorId), `${l.id} ${p.id} ${id}`).toBe(true);
          }
          if (p.category !== "exit" && p.category !== "ticket_gate" && p.floorId !== null) expect(own.has(p.floorId), `${l.id} ${p.id}`).toBe(true);
          if (p.connectorNodeIds.length === source.connectorNodeIds.length) expect(p).toBe(source);
          else expect({ ...p, connectorNodeIds: source.connectorNodeIds }).toEqual(source);
        }
        expect(shown.filter((p) => p.category === "exit").length, l.id).toBe(l.exits);
        expect(shown.filter((p) => p.category === "ticket_gate").length, l.id).toBe(l.gates);
      }
      expect(total).toBeGreaterThan(0);
    });
  });
}

describe("stationLevelPois and paid traces on the real Shinjuku bundle", () => {
  const bundle = shinjuku();
  const levels = stationLevels(bundle, "en");

  it("never shows a B4 toilet from B7, and the Oedo platform is on B7", () => {
    const b7 = levels.find((l) => /^B7(?!\d)/.test(l.label));
    expect(b7).toBeDefined();
    const onDisplayed = (label: RegExp) => new Set(bundle.floors.filter((f) => label.test(floorDisplayName(f, "en"))).map((f) => f.id));
    const b4 = onDisplayed(/^B4(?!\d)/);
    const b7Floors = onDisplayed(/^B7(?!\d)/);
    const floorOf = new Map(bundle.nodes.map((n) => [n.id, n.floorId]));
    const b4Toilets = bundle.pois.filter((p) => p.category === "toilet" && ((p.floorId !== null && b4.has(p.floorId))
      || (p.connectorNodeIds.length > 0 && p.connectorNodeIds.every((id) => b4.has(floorOf.get(id) ?? "")))));
    expect(b4Toilets.length).toBeGreaterThan(0);
    const shown = new Set(stationLevelPois(bundle, b7!).map((p) => p.id));
    for (const t of b4Toilets) expect(shown.has(t.id), t.id).toBe(false);
    const platforms = bundle.pois.filter((p) => p.category === "platform" && p.floorId !== null && b7Floors.has(p.floorId));
    expect(platforms.length).toBeGreaterThan(0);
    expect(b7!.id.split("+").some((id) => b7Floors.has(id))).toBe(true);
  });

  it("has a genuine paid layer, drawn in lilac", () => {
    const paid = levels.filter((l) => l.hasPaid);
    expect(paid.length).toBeGreaterThan(0);
    const scene = new THREE.Scene();
    for (const l of paid) {
      const mounted = mountStationLevel(scene, bundle, l);
      expect(coreXs(scene, PAID).length, l.id).toBeGreaterThan(0);
      mounted.dispose();
    }
    for (const l of levels.filter((l) => !l.hasPaid && l.hasUnpaid)) {
      const mounted = mountStationLevel(scene, bundle, l);
      expect(coreXs(scene, UNPAID).length, l.id).toBeGreaterThan(0);
      mounted.dispose();
    }
  });
});

// ---- Shinjuku E27: 1階 and 地上 as one storey, and the B1/B3 lift's recorded note (2026-12-17 JST) ----
describe("the E27 street storey and lift note on the real Shinjuku bundle", () => {
  const bundle = shinjuku();
  const JOIN = "e:e65b70241dc5462c893ee0aacc3b935f";
  const STREET = "toei-nwd-1+toei-nwd-0";
  const EXITS = ["poi:exit:1", "poi:exit:2", "poi:exit:3", "poi:exit:4"];
  const LIFT = "poi:elevator:2";
  const withEdge = (patch: Partial<Edge>): StationBundle => ({ ...bundle, edges: bundle.edges.map((e) => (e.id === JOIN ? { ...e, ...patch } : e)) });
  const withFloor = (id: string, patch: Partial<Floor>): StationBundle => ({ ...bundle, floors: bundle.floors.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const ids = (b: StationBundle) => stationLevels(b, "en").map((l) => l.id);

  it("proves the join from the data itself: one Toei walk, verified, unpaid, level, between symbolic 0 m floors", () => {
    const edge = bundle.edges.find((e) => e.id === JOIN)!;
    const floorOf = new Map(bundle.nodes.map((n) => [n.id, n.floorId]));
    expect([floorOf.get(edge.from), floorOf.get(edge.to)].sort()).toEqual(["toei-nwd-0", "toei-nwd-1"]);
    expect(edge).toMatchObject({ mode: "walk", verification: "verified", paid: false, crossesFareBoundary: false, closed: false });
    for (const id of ["toei-nwd-0", "toei-nwd-1"]) {
      expect(bundle.floors.find((f) => f.id === id)).toMatchObject({ operatorId: "toei", intermediate: false, elevationSource: "symbolic", renderElevationM: 0 });
    }
    // Exit 3's own evidence is the station map's F108 on map level 1.
    const exit3 = bundle.pois.find((p) => p.id === "poi:exit:3")!;
    expect(exit3.floorId).toBe("toei-nwd-1");
    expect(exit3.evidence.method).toContain("F108 on map level 1");
  });

  it("lists one street storey, highest, with both floor ids and both names, and no separate 1階 or 地上", () => {
    const en = stationLevels(bundle, "en"), ja = stationLevels(bundle, "ja");
    expect(en[0]!.id).toBe(STREET);
    expect(en[0]!.label).toBe("1F / Street");
    expect(ja[0]!.label).toBe("1階・地上");
    expect(en[0]!.elevation).toBe(0);
    expect(en[0]!.intermediate).toBe(false);
    for (const id of ["toei-nwd-0", "toei-nwd-1"]) expect(en.filter((l) => l.id.split("+").includes(id)).map((l) => l.id)).toEqual([STREET]);
    // Every other level is exactly the one derived without the join.
    const apart = ids(withEdge({ verification: "unverified" }));
    expect(apart).toContain("toei-nwd-0");
    expect(apart.some((id) => id.includes("+") && id.split("+").includes("toei-nwd-1"))).toBe(false);
    expect(en.slice(1).map((l) => l.id)).toEqual(apart.filter((id) => id !== "toei-nwd-0" && id !== "toei-nwd-1"));
  });

  it("anchors exits 1-4 on that storey as the bundle's own POIs, exit 3 on its own node, and draws the walk unpaid", () => {
    const street = stationLevels(bundle, "en")[0]!;
    const shown = stationLevelPois(bundle, street);
    const original = new Map(bundle.pois.map((p) => [p.id, p]));
    for (const id of EXITS) expect(shown.find((p) => p.id === id), id).toBe(original.get(id));
    expect(street.exits).toBe(shown.filter((p) => p.category === "exit").length);
    expect(street.hasUnpaid).toBe(true);
    const exit3 = bundle.nodes.find((n) => n.id === original.get("poi:exit:3")!.connectorNodeIds[0])!;
    expect(street.points.some((p) => p.x === exit3.position.x && -p.z === exit3.position.y)).toBe(true);
    // Before the join the exit had no anchor on any level, so neither the ring nor the planner could see it.
    const apartBundle = withEdge({ verification: "unverified" });
    expect(stationLevels(apartBundle, "en").some((l) => stationLevelPois(apartBundle, l).some((p) => p.id === "poi:exit:3"))).toBe(false);
  });

  it("keeps the floors apart when any proof fails, and never joins on another station", () => {
    const broken: [string, StationBundle][] = [
      ["unverified", withEdge({ verification: "unverified" })],
      ["paid", withEdge({ paid: true })],
      ["fare-crossing", withEdge({ crossesFareBoundary: true })],
      ["closed", withEdge({ closed: true })],
      ["not a walk", withEdge({ mode: "ramp" })],
      ["scene gap", withEdge({ attributes: { ...bundle.edges.find((e) => e.id === JOIN)!.attributes, sceneGap: true } })],
      ["not level", withEdge({ geometry: bundle.edges.find((e) => e.id === JOIN)!.geometry!.map((p, i) => ({ ...p, z: i ? 1 : null })) })],
      ["another height", withFloor("toei-nwd-1", { renderElevationM: 0.5 })],
      ["measured", withFloor("toei-nwd-1", { elevationSource: "source-derived" })],
      ["landing", withFloor("toei-nwd-0", { intermediate: true })],
      ["another operator", withFloor("toei-nwd-1", { operatorId: "tokyometro" })],
      ["another station", { ...bundle, station: { ...bundle.station, id: "elsewhere" } }],
    ];
    for (const [why, b] of broken) expect(ids(b), why).not.toContain(STREET);
  });

  it("puts the lift's own B1/B3 note on each level that lists it, in the level's language, and nowhere else", () => {
    const lift = bundle.pois.find((p) => p.id === LIFT)!;
    const own = (lang: "ja" | "en") => lift.notes!.find((n) => n.lang === lang)!.text;
    expect(own("ja")).toContain("B3の停止は構内地図で確認できません");
    expect(own("en")).toContain("the B3 stop is not confirmed by the station map");
    for (const lang of ["ja", "en"] as const) {
      const levels = stationLevels(bundle, lang);
      const listing = levels.filter((l) => stationLevelPois(bundle, l).some((p) => p.id === LIFT));
      expect(listing.length, lang).toBeGreaterThan(0);
      for (const l of levels) expect(l.placeNotes, `${lang} ${l.id}`).toEqual(listing.includes(l) ? { [LIFT]: own(lang) } : undefined);
    }
    expect(stationLevels({ ...bundle, station: { ...bundle.station, id: "elsewhere" } }, "en").every((l) => !l.placeNotes)).toBe(true);
    expect(stationLevels(ikebukuro(), "en").every((l) => !l.placeNotes)).toBe(true);
  });
});
