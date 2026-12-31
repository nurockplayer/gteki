import { readFileSync } from "node:fs";
import { routePolyline, type RouteResult } from "@gteki/navigation";
import { auditPolyline } from "../../../../packages/godot/src/route-clip-audit.ts";
import { describe, expect, it } from "vitest";
import type { Edge, StationBundle } from "@gteki/schema";
import { skippedConnectorPath, unmodelledVerticalEdges } from "./greyboxConnectors.ts";
import { createRouter } from "@gteki/navigation";
import { routeGroundCounts, sceneMeshProbe } from "./routeGroundQa.ts";
import { cumulativeLengths, resolveWalls, samplePolyline } from "./walker.ts";

const bundle = {
  floors: [{ id: "low", renderElevationM: 0 }, { id: "high", renderElevationM: 3 }],
  nodes: [
    { id: "a", floorId: "low", position: { x: 0, y: 0, z: 0 } },
    { id: "b", floorId: "high", position: { x: 4, y: 0, z: 3 } },
  ],
  edges: [{ id: "e", from: "a", to: "b", mode: "stairs" }],
} as unknown as StationBundle;

describe("vertical connector scope", () => {
  it("excludes modelled and non-traversable edges, and detects a single missing sample", () => {
    expect(unmodelledVerticalEdges(bundle, () => true, () => true, () => true)).toEqual([]);
    expect(unmodelledVerticalEdges(bundle, () => false, () => false, () => false)).toEqual([]);
    expect(unmodelledVerticalEdges(bundle, () => true, (p) => p.x !== 2, () => true)).toEqual(bundle.edges);
    expect(unmodelledVerticalEdges(bundle, () => true, () => true, () => false)).toEqual(bundle.edges);
  });

});

import * as THREE from "three";
import { buildConnectors, buildElevator, buildEscalator, buildStairs, withinGreyboxBudget } from "./greyboxConnectors.ts";
import { buildConnectors as buildLegacyConnectors, buildEscalator as buildLegacyEscalator } from "./greyboxConnectorsLegacy.ts";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";

it("suppresses only modelled stair visuals while preserving physical geometry", () => {
  const station = { ...bundle, nodes: [...bundle.nodes, ...bundle.nodes.map((n) => ({ ...n, id: n.id + "2", position: { ...n.position, y: n.position.y + 20 } }))],
    edges: [...bundle.edges, { ...bundle.edges[0]!, id: "other", from: "a2", to: "b2" }] } as StationBundle;
  const scope = { hasFloor: () => false, nearMesh: () => false };
  const plain = buildConnectors(station, () => true, scope, "high");
  const hidden = buildConnectors(station, () => true, { ...scope, visuallyModelled: new Set(["e"]) }, "high");
  const positions = (objects: THREE.Object3D[]) => objects.map((o) => Array.from((o as THREE.Mesh).geometry.getAttribute("position").array));
  expect(positions(hidden.walkable)).toEqual(positions(plain.walkable));
  expect(positions(hidden.colliders)).toEqual(positions(plain.colliders));
  expect(hidden.wallSegments).toEqual(plain.wallSegments);
  const triangles = (result: typeof plain, id: string) => result.root.children.reduce((sum, o) => sum + (o.userData.edgeRanges as { edgeId: string; start: number; end: number }[]).filter((r) => r.edgeId === id).reduce((n, r) => n + (r.end - r.start) / 3, 0), 0);
  expect(triangles(plain, "e")).toBeGreaterThan(0);
  expect(triangles(hidden, "e")).toBe(0);
  expect(triangles(hidden, "other")).toBe(triangles(plain, "other"));
  expect(triangles(hidden, "other")).toBeGreaterThan(0);
  expect(hidden.stats.visualSuppressed).toBe(1);
});

it("tags only supports for modelled stair edges", () => {
  const station = { ...bundle, nodes: [...bundle.nodes, ...bundle.nodes.map((n) => ({ ...n, id: n.id + "2", position: { ...n.position, y: n.position.y + 20 } }))],
    edges: [...bundle.edges, { ...bundle.edges[0]!, id: "other", from: "a2", to: "b2" }] } as StationBundle;
  const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false, visuallyModelled: new Set(["e"]) }, "high");
  expect(result.walkable.find((o) => o.userData.edgeId === "e")?.userData.gtekiStairWalkSupport).toBe(true);
  expect(result.walkable.find((o) => o.userData.edgeId === "other")?.userData.gtekiStairWalkSupport).toBeUndefined();
  expect(result.colliders.every((o) => !o.userData.gtekiStairWalkSupport)).toBe(true);
});

it("builds a lift scene gap as a shaft, not a stair or escalator (#645 step 2b)", () => {
  const station = { ...bundle, edges: [{ ...bundle.edges[0]!, mode: "elevator", attributes: { sceneGap: true } }] } as StationBundle;
  const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
  expect(result.stats.connectors).toEqual({ escalator: 0, stairs: 0, elevator: 1 });
  expect(result.walkable.length).toBeGreaterThan(0);
  expect(result.colliders.length).toBeGreaterThan(0);
});

describe("connector geometry", () => {
  const a = new THREE.Vector3(0, 0, 0), b = new THREE.Vector3(5.2, 3, 0);
  it("emits stairs and escalator parts", () => {
    const edge = bundle.edges[0]!;
    const stairs = buildStairs(a, b, 1.5, "high");
    expect(stairs.some((p) => p.material === "riser")).toBe(true);
    expect(stairs.some((p) => p.role === "walkable")).toBe(true);
    const escalator = buildEscalator(a, b, "high");
    expect(escalator.some((p) => p.material === "glass")).toBe(true);
    expect(escalator.some((p) => p.role === "collider")).toBe(true);

  });
  it("batches generated geometry and tags its meshes", () => {
    const result = buildConnectors(bundle, () => true, { hasFloor: () => false, nearMesh: () => false }, "low");
    expect(result.stats.connectors.stairs).toBe(1);
    expect(result.root.children.length).toBeLessThanOrEqual(3);
    result.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) expect(o.userData).toMatchObject({ greybox: true, connector: true, approximate: true }); });
  });
  it("gives the connector shell the station env map when one is supplied (#1008)", () => {
    const shellMaterials = (result: ReturnType<typeof buildConnectors>) => {
      const found: THREE.MeshStandardMaterial[] = [];
      result.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if (m instanceof THREE.MeshStandardMaterial && m.vertexColors && !m.transparent && m.emissive.getHex() === 0) found.push(m);
        }
      });
      return found;
    };
    const env = new THREE.Texture();
    const lit = buildConnectors(bundle, () => true, { hasFloor: () => false, nearMesh: () => false, envMap: env }, "low");
    expect(shellMaterials(lit).length).toBeGreaterThan(0);
    expect(shellMaterials(lit).every((m) => m.envMap === env)).toBe(true);
    const plain = buildConnectors(bundle, () => true, { hasFloor: () => false, nearMesh: () => false }, "low");
    expect(shellMaterials(plain).length).toBeGreaterThan(0);
    expect(shellMaterials(plain).every((m) => m.envMap === null)).toBe(true);
  });
});


it("adds rendered and walkable endpoint pads only where floors are missing", () => {
  for (const mode of ["stairs", "escalator"] as const) {
    const station = { ...bundle, nodes: [bundle.nodes[0]!, { ...bundle.nodes[1]!, position: { x: 5, y: 0, z: 3 } }], edges: [{ ...bundle.edges[0]!, mode, attributes: { sceneGap: true } }] } as StationBundle;
    const build = (missing: boolean) => buildConnectors(station, () => true, { hasFloor: (p) => !missing || p.z !== 3, nearMesh: () => false }, "high");
    const result = build(true), noPad = build(false);
    const x = 5.75;
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 3.2, 0), new THREE.Vector3(0, -1, 0), 0, 0.4);
    const ground = ray.intersectObjects(result.walkable, false);
    expect(ground[0]?.point.y).toBeCloseTo(3);
    expect(ray.intersectObjects(result.root.children, false).some((hit) => Math.abs(hit.point.y - 3) < 1e-5)).toBe(true);
    expect(ray.intersectObjects(noPad.walkable, false)).toHaveLength(0);
  }
});

describe("measured connector dimensions", () => {
  const extent = (p: { position: number[] }, axis: number) => {
    const values = p.position.filter((_, i) => i % 3 === axis);
    return Math.max(...values) - Math.min(...values);
  };
  it("ends stair side strips vertically at the floor and landing", () => {
    for (const tier of ["low", "high"] as const) {
      const strips = buildStairs(new THREE.Vector3(), new THREE.Vector3(4, 2, 0), 1.5, tier)
        .filter((p) => p.material === "nosing" && extent(p, 2) < 0.061);
      expect(strips).toHaveLength(2);
      for (const strip of strips) {
        const vertices = Array.from({ length: strip.position.length / 3 }, (_, i) => strip.position.slice(i * 3, i * 3 + 3));
        expect(Math.min(...vertices.map((v) => v[1]!))).toBeGreaterThanOrEqual(-0.001);
        expect(Math.max(...vertices.map((v) => v[1]!))).toBeLessThanOrEqual(2.271);
        for (const v of vertices) expect(Math.min(Math.abs(v[0]!), Math.abs(v[0]! - 4))).toBeLessThan(0.001);
        for (const x of [0, 4]) {
          const end = vertices.filter((v) => Math.abs(v[0]! - x) < 0.001);
          expect(Math.max(...end.map((v) => v[1]!)) - Math.min(...end.map((v) => v[1]!))).toBeGreaterThan(0.1);
        }
      }
    }
  });
  it("builds 0.18 m risers, 0.30 m treads and a 1.2 m landing before 3 m", () => {
    const p = buildStairs(new THREE.Vector3(), new THREE.Vector3(7.2, 3.6, 0), 1.5, "high");
    const risers = p.filter((v) => v.material === "riser"), treads = p.filter((v) => v.material === "tread");
    expect(risers).toHaveLength(20);
    expect(p.every((v) => v.userData?.fit === "exact")).toBe(true);
    for (const riser of risers) expect(extent(riser, 1)).toBeCloseTo(0.18);
    expect(treads.filter((v) => Math.abs(extent(v, 0) - 0.30) < 1e-5)).toHaveLength(20);
    const landing = treads.find((v) => Math.abs(extent(v, 0) - 1.2) < 1e-5)!;
    expect(landing).toBeDefined();
    expect(Math.max(...landing.position.filter((_, i) => i % 3 === 1))).toBeCloseTo(2.88);
  });
  it("hides end steps, colours the approach indicators and reduces low tier triangles", () => {
    const from = new THREE.Vector3(), to = new THREE.Vector3(5.064101615, 2, 0);
    const high = buildEscalator(from, to, "high"), low = buildEscalator(from, to, "low");
    const steps = high.filter((p) => p.material === "escStep" && p.role !== "walkable" && p.position.length === 108 && extent(p, 1) < 0.081);
    expect(steps).toHaveLength(2); // flat landings; flight tops follow the incline
    expect(high.every((v) => v.userData?.fit === "exact")).toBe(true);
    const indicators = high.filter((p) => ["lampOk", "lampNo"].includes(p.material) && Math.abs(extent(p, 2) - 0.16) < 1e-5);
    expect(indicators).toHaveLength(2);
    expect(indicators[0]!.colour.slice(0, 3)).toEqual([0, 1, 0]);
    expect(indicators[1]!.colour.slice(0, 3)).toEqual([1, 0, 0]);
    expect(low.reduce((n, p) => n + p.position.length, 0)).toBeLessThan(high.reduce((n, p) => n + p.position.length, 0));
  });
});


describe("endpoint fitting", () => {
  it("flags a short stair run, omits landings and reaches both endpoints", () => {
    const p = buildStairs(new THREE.Vector3(), new THREE.Vector3(3, 3.6, 0), 1.5, "high");
    expect(p.every((v) => v.userData?.fit === "approximate" && v.userData.omittedLandings === 1)).toBe(true);
    const treads = p.filter((v) => v.material === "tread");
    expect(Math.min(...treads[0]!.position.filter((_, i) => i % 3 === 0))).toBeCloseTo(0);
    expect(Math.max(...treads.at(-1)!.position.filter((_, i) => i % 3 === 0))).toBeCloseTo(3);
    expect(Math.max(...p.filter((v) => v.material === "riser").at(-1)!.position.filter((_, i) => i % 3 === 1))).toBeCloseTo(3.6);
  });
  it("joins both comb plates to the visible flight in both tiers", () => {
    for (const tier of ["high", "low"] as const) {
      const parts = buildEscalator(new THREE.Vector3(), new THREE.Vector3(5.064101615, 2, 0), tier);
      const surfaces = parts.filter((p) => p.material === "escStep" && p.role !== "walkable" && (p.position.length === 108 || p.position.length === 18));
      const intervals = surfaces.map((p) => {
        const xs = p.position.filter((_, i) => i % 3 === 0);
        return [Math.min(...xs), Math.max(...xs)] as const;
      }).sort((a, b) => a[0] - b[0]);
      expect(intervals[0]![0]).toBeCloseTo(0);
      expect(intervals.at(-1)![1]).toBeCloseTo(5.064101615);
      for (let i = 1; i < intervals.length; i++) expect(intervals[i]![0] - intervals[i - 1]![1]).toBeLessThanOrEqual(0.05);
    }
  });
  it("samples a continuous walkable incline in both tiers", () => {
    const station = { ...bundle, nodes: [bundle.nodes[0]!, { ...bundle.nodes[1]!, position: { x: 5.2, y: 0, z: 1.5 } }], edges: [{ ...bundle.edges[0]!, mode: "escalator" }] } as StationBundle;
    for (const tier of ["high", "low"] as const) {
      const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, tier);
      const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
      let previous: number | undefined;
      for (let i = 0; i <= 52; i++) {
        ray.ray.origin.set(Math.min(5.199, i * 0.1 + 0.001), 10, 0);
        const hit = ray.intersectObjects(result.walkable, false)[0];
        expect(hit).toBeDefined();
        if (previous !== undefined) expect(Math.abs(hit!.point.y - previous)).toBeLessThanOrEqual(0.050001);
        previous = hit!.point.y;
      }
      const parts = buildEscalator(new THREE.Vector3(), new THREE.Vector3(5.2, 1.5, 0), tier);
      expect(parts.filter((p) => p.role === "walkable")).toHaveLength(3);
      expect(parts.filter((p) => p.role === "walkable").every((p) => p.walkableOnly)).toBe(true);
    }
  });
  it("samples a 30-degree flight at 0.1 m intervals along its surface", () => {
    const run = 2 * Math.sqrt(3), length = run + 1.6;
    const station = { ...bundle, nodes: [bundle.nodes[0]!, { ...bundle.nodes[1]!, position: { x: length, y: 0, z: 2 } }], edges: [{ ...bundle.edges[0]!, mode: "escalator" }] } as StationBundle;
    for (const tier of ["high", "low"] as const) {
      const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, tier);
      const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
      let previous: number | undefined;
      for (let distance = 0.001; distance < 5.6; distance += 0.1) {
        const x = distance <= 0.8 ? distance : distance < 4.8 ? 0.8 + (distance - 0.8) * Math.sqrt(3) / 2 : 0.8 + run + distance - 4.8;
        ray.ray.origin.set(x, 10, 0);
        const hit = ray.intersectObjects(result.walkable, false)[0];
        expect(hit).toBeDefined();
        if (previous !== undefined) expect(Math.abs(hit!.point.y - previous)).toBeLessThanOrEqual(0.050001);
        previous = hit!.point.y;
      }
    }
  });
  it("flags escalator pitch outside the range and ends at the node", () => {
    const p = buildEscalator(new THREE.Vector3(), new THREE.Vector3(4, 3.6, 0), "high");
    expect(p.every((v) => v.userData?.fit === "approximate")).toBe(true);
    const landing = p.filter((v) => v.material === "escStep" && v.role === "walkable").slice(0, 2);
    expect(Math.min(...landing[0]!.position.filter((_, i) => i % 3 === 0))).toBeCloseTo(0);
    expect(Math.max(...landing[1]!.position.filter((_, i) => i % 3 === 0))).toBeCloseTo(4);
    expect(Math.max(...landing[1]!.position.filter((_, i) => i % 3 === 1))).toBeCloseTo(3.6);
  });
});

it("drops only connector soffits before reporting a combined over-budget result", () => {
  const station = { ...bundle, edges: [{ ...bundle.edges[0]!, mode: "escalator" }] } as StationBundle;
  const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
  const before = result.stats.triangles;
  expect(withinGreyboxBudget({ triangles: 150000 }, result.stats, "high")).toBe(false);
  expect(result.stats.triangles).toBeLessThan(before);
  expect(result.stats.overBudget).toMatch(/exceeds 150000/);
  expect(result.walkable.length).toBeGreaterThan(0);
});

it("builds a bent stair edge along both legs with a flat turning landing", () => {
  const station = createSyntheticBundle([syntheticEdge("bent", "start", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: [{ x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 2 }, { x: 4, y: 4, z: 4 }] })]);
  const upper = station.nodes.find((n) => n.id === "upper")!;
  upper.position = { x: 4, y: 4, z: 4 };
  const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
  const support = result.walkable[0] as THREE.Mesh;
  const rail = result.wallSegments.find((w) => Math.abs(w.az) > 0.7 && w.ax < 2 && w.bx > 1)!;
  const x = (rail.ax + rail.bx) / 2;
  expect(Math.abs(resolveWalls(x, rail.az + 0.05, 0.3, 0.7, 1.8, [rail]).z - rail.az)).toBeGreaterThanOrEqual(0.299);
  support.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(4, 2.1, 0), new THREE.Vector3(0, -1, 0), 0, 0.2);
  expect(ray.intersectObject(support).some((hit) => Math.abs(hit.point.y - 2) < 0.001)).toBe(true);
  const pos = support.geometry.getAttribute("position");
  let first = false, second = false;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    const inFirst = x >= -1.501 && x <= 4.751 && Math.abs(z) <= 0.751;
    const inSecond = Math.abs(x - 4) <= 0.751 && z <= 0.751 && z >= -5.501;
    expect(inFirst || inSecond).toBe(true);
    if (x < 3 && y > 0) first = true;
    if (z < -1 && y > 2) second = true;
  }
  expect(first && second).toBe(true);
});

it("keeps the L-shaped stair path clear and guards the two outside landing edges", () => {
  for (const direction of [-1, 1]) {
    const station = createSyntheticBundle([syntheticEdge("bent", "start", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: [{ x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 2 }, { x: 4, y: direction * 4, z: 4 }] })]);
    station.nodes.find((n) => n.id === "upper")!.position = { x: 4, y: direction * 4, z: 4 };
    const result = buildConnectors(station, () => true, { hasFloor: () => true, nearMesh: () => false }, "high");
    const path = result.pathByEdge.get("bent")!, cumulative = cumulativeLengths(path), total = cumulative.at(-1)!;
    for (let s = 0; s <= total; s += 0.05) {
      const p = samplePolyline(path, cumulative, s), resolved = resolveWalls(p.x, p.z, 0.3, p.y, 1.7, result.wallSegments);
      expect(Math.hypot(resolved.x - p.x, resolved.z - p.z), `direction=${direction}, s=${s}`).toBeLessThanOrEqual(0.05);
    }
    const outer = result.wallSegments.filter((w) => Math.abs(w.yMin - 1.88) < 1e-6 && Math.abs(w.yMax - 2.96) < 1e-6);
    expect(outer.some((w) => Math.abs(w.ax - 4.78) < 1e-6 && Math.abs(w.bx - 4.78) < 1e-6)).toBe(true);
    expect(outer.some((w) => Math.abs(w.az - direction * 0.78) < 1e-6 && Math.abs(w.bz - direction * 0.78) < 1e-6)).toBe(true);
    for (const w of outer) {
      const x = (w.ax + w.bx) / 2, z = (w.az + w.bz) / 2;
      const resolved = resolveWalls(x, z, 0.3, 2, 1.7, [w]);
      expect(Math.hypot(resolved.x - x, resolved.z - z)).toBeGreaterThan(0.29);
      const normal = new THREE.Vector3(-(w.bz - w.az), 0, w.bx - w.ax).normalize();
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 2.4, z).addScaledVector(normal, 0.1), normal.negate(), 0, 0.2);
      expect(ray.intersectObjects(result.colliders).length).toBeGreaterThan(0);
    }
  }
});

it("marks a bent escalator approximate once per edge", () => {
  const station = createSyntheticBundle([syntheticEdge("bent", "start", "upper", { mode: "escalator", attributes: { sceneGap: true }, geometry: [{ x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 2 }, { x: 4, y: 4, z: 4 }] })]);
  station.nodes.find((n) => n.id === "upper")!.position = { x: 4, y: 4, z: 4 };
  const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
  expect(result.stats.approximateFits).toBe(1);
});


it("renders the comb and flight at the walkable incline height in both tiers", () => {
  const station = { ...bundle, nodes: [bundle.nodes[0]!, { ...bundle.nodes[1]!, position: { x: 5.2, y: 0, z: 1.5 } }], edges: [{ ...bundle.edges[0]!, mode: "escalator", attributes: { sceneGap: true } }] } as StationBundle;
  for (const tier of ["high", "low"] as const) {
    const result = buildConnectors(station, () => true, { hasFloor: () => true, nearMesh: () => false }, tier);
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
    for (let x = 0.01; x < 5.2; x += 0.1) {
      ray.ray.origin.set(x, 2.05, 0);
      const physical = ray.intersectObjects(result.walkable)[0], visible = ray.intersectObjects(result.root.children)[0];
      expect(physical).toBeDefined(); expect(visible).toBeDefined();
      expect(Math.abs(visible!.point.y - physical!.point.y)).toBeLessThan(0.02);
    }
    const lights = result.root.children.find((o) => Array.isArray((o as THREE.Mesh).material)) as THREE.Mesh;
    const materials = lights.material as THREE.MeshStandardMaterial[];
    expect(materials[1]!.emissive.getHexString()).toBe("00ff00"); expect(materials[2]!.emissive.getHexString()).toBe("ff0000");
    expect(new Set(lights.geometry.groups.map((g) => g.materialIndex))).toEqual(new Set([0, 1, 2]));
  }
});

it.each([
  ["current", buildConnectors, buildEscalator],
  ["legacy", buildLegacyConnectors, buildLegacyEscalator],
] as const)("%s packs lamp parts into one range per material with correct edge offsets", (_name, build, escalator) => {
  const station = {
    ...bundle,
    nodes: [
      { ...bundle.nodes[0]!, position: { x: 0, y: 0, z: 0 } },
      { ...bundle.nodes[1]!, position: { x: 5.2, y: 0, z: 3 } },
      { ...bundle.nodes[0]!, id: "c", position: { x: 20, y: 0, z: 0 } },
      { ...bundle.nodes[1]!, id: "d", position: { x: 25.2, y: 0, z: 3 } },
    ],
    edges: [
      { ...bundle.edges[0]!, id: "up", from: "a", to: "b", mode: "escalator", attributes: { sceneGap: true } },
      { ...bundle.edges[0]!, id: "other", from: "c", to: "d", mode: "escalator", attributes: { sceneGap: true } },
    ],
  } as StationBundle;
  for (const tier of ["high", "low"] as const) {
    const parts = [
      ...escalator(new THREE.Vector3(0, 0, 0), new THREE.Vector3(5.2, 3, 0), tier).map((p) => ({ ...p, edgeId: "up" })),
      ...escalator(new THREE.Vector3(20, 0, 0), new THREE.Vector3(25.2, 3, 0), tier).map((p) => ({ ...p, edgeId: "other" })),
    ].filter((p) => ["light", "lampOk", "lampNo"].includes(p.material));
    expect(parts.length).toBeGreaterThan(3);
    expect(new Set(parts.map((p) => p.material)).size).toBe(3);
    const result = build(station, () => true, { hasFloor: () => true, nearMesh: () => false }, tier);
    const lamp = result.root.children.find((o) => Array.isArray((o as THREE.Mesh).material)) as THREE.Mesh;
    const check = (kept: typeof parts) => {
      const ordered = [...kept].sort((a, b) => ["light", "lampOk", "lampNo"].indexOf(a.material) - ["light", "lampOk", "lampNo"].indexOf(b.material));
      const groups = lamp.geometry.groups;
      expect(groups).toHaveLength(new Set(kept.map((p) => p.material)).size);
      let offset = 0, groupIndex = 0;
      for (const [materialIndex, material] of ["light", "lampOk", "lampNo"].entries()) {
        const count = kept.filter((p) => p.material === material).reduce((sum, p) => sum + p.position.length / 3, 0);
        if (count) expect(groups[groupIndex++]).toEqual({ start: offset, count, materialIndex });
        offset += count;
      }
      expect(offset).toBe(lamp.geometry.getAttribute("position").count);
      for (const [attribute, key] of [["position", "position"], ["normal", "normal"], ["color", "colour"]] as const) {
        expect(Array.from(lamp.geometry.getAttribute(attribute).array)).toEqual(Array.from(new Float32Array(ordered.flatMap((p) => p[key]))));
      }
      let start = 0;
      expect(lamp.userData.edgeRanges).toEqual(ordered.map((p) => {
        const range = { start, end: start + p.position.length / 3, edgeId: p.edgeId };
        start = range.end;
        return range;
      }));
    };
    check(parts);
    for (const mesh of result.root.children as THREE.Mesh[]) {
      if (!Array.isArray(mesh.material)) expect(mesh.geometry.groups).toHaveLength(0);
    }
    const triangles = result.stats.triangles;
    result.stats.dropSoffits();
    check(parts.filter((p) => !p.soffit));
    expect(result.stats.triangles).toBe(triangles - parts.filter((p) => p.soffit).reduce((sum, p) => sum + p.position.length / 9, 0));
  }
});

it("routes over inserted stair landings in both directions on the walkable surface", async () => {
  const { createRouter, routePolyline } = await import("@gteki/navigation");
  const { cumulativeLengths, samplePolyline } = await import("./walker.ts");
  const station = createSyntheticBundle([syntheticEdge("flight", "start", "upper", { mode: "stairs", attributes: { sceneGap: true } })]);
  station.nodes.find((n) => n.id === "upper")!.position = { x: 7.2, y: 0, z: 3.6 };
  const result = buildConnectors(station, () => true, { hasFloor: () => true, nearMesh: () => false }, "high");
  const paths = new Map([...result.pathByEdge].map(([id, path]) => [id, path.map((p) => ({ x: p.x, y: -p.z, z: p.y }))]));
  for (const [from, to] of [["start", "upper"], ["upper", "start"]]) {
    const route = createRouter(station).route(from!, to!); expect(route.ok).toBe(true); if (!route.ok) throw new Error("missing route");
    const polyline = routePolyline(station, route, paths), points = polyline.map((p) => new THREE.Vector3(p.x, p.z, -p.y));
    const cumulative = cumulativeLengths(points), total = cumulative.at(-1)!;
    expect(points[0]!.distanceTo(new THREE.Vector3(from === "start" ? 0 : 7.2, from === "start" ? 0 : 3.6, 0))).toBeLessThan(0.05);
    expect(points.at(-1)!.distanceTo(new THREE.Vector3(to === "start" ? 0 : 7.2, to === "start" ? 0 : 3.6, 0))).toBeLessThan(0.05);
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
    for (let s = 0; s <= total; s += 0.25) {
      const p = samplePolyline(points, cumulative, s); ray.ray.origin.set(p.x, p.y + 0.04, p.z);
      const hit = ray.intersectObjects(result.walkable)[0]; expect(hit, `s=${s} p=${JSON.stringify(p)}`).toBeDefined();
      expect(Math.abs(hit!.point.y - p.y)).toBeLessThan(0.05);
    }
  }
});

it("builds a steep stair in place and skips edges without a usable run", () => {
  for (const mode of ["stairs", "escalator"] as const) {
    const station = createSyntheticBundle([syntheticEdge("vertical", "start", "upper", { mode, attributes: { sceneGap: true } })]);
    const upper = station.nodes.find((n) => n.id === "upper")!;
    upper.position = { x: 1, y: 0, z: 4 };
    const result = buildConnectors(station, () => true, { hasFloor: () => true, nearMesh: () => false }, "high");
    expect(result.stats.approximateFits).toBe(1); expect(result.stats.connectorsSkipped).toBe(0);
    const path = result.pathByEdge.get("vertical")!;
    expect(path.every((p) => Math.abs(p.z) < 1e-6 && p.x >= -1e-6 && p.x <= 1 + 1e-6)).toBe(true);
    expect(path.at(-1)!.x).toBeCloseTo(1); expect(path.at(-1)!.y).toBeCloseTo(4);
    if (mode === "stairs") {
      const parts = buildStairs(new THREE.Vector3(), new THREE.Vector3(1, 4, 0), 1.5, "high");
      for (const riser of parts.filter((p) => p.material === "riser")) {
        const ys = riser.position.filter((_, i) => i % 3 === 1);
        expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(0.3);
      }
    }
    upper.position = { x: 0.2, y: 0, z: 4 };
    const skipped = buildConnectors(station, () => true, { hasFloor: () => true, nearMesh: () => false }, "high");
    expect(skipped.stats.connectorsSkipped).toBe(1); expect(skipped.pathByEdge.has("vertical")).toBe(false);
    expect(skipped.root.children).toHaveLength(0); expect(skipped.walkable).toHaveLength(0);
  }
});

it("keeps rendered stair treads at or below the walkable incline", () => {
  const station = createSyntheticBundle([syntheticEdge("stairs", "start", "upper", { mode: "stairs", attributes: { sceneGap: true } })]);
  station.nodes.find((n) => n.id === "upper")!.position = { x: 7.2, y: 0, z: 3.6 };
  for (const tier of ["high", "low"] as const) {
    const result = buildConnectors(station, () => true, { hasFloor: () => true, nearMesh: () => false }, tier);
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
    const shell = result.root.children.find((o) => { const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial; return !Array.isArray(material) && material.vertexColors && !material.transparent; })!;
    let checked = 0;
    for (let x = 0.013; x < 7.2; x += 0.01) {
      ray.ray.origin.set(x, 10, 0); const physical = ray.intersectObjects(result.walkable)[0];
      const visible = ray.intersectObject(shell)[0];
      expect(physical).toBeDefined();
      if (!visible) continue; // Float32 tread boundaries can fall between adjacent faces.
      checked++; expect(visible.point.y - physical!.point.y).toBeLessThanOrEqual(0.010001);
    }
    expect(checked).toBeGreaterThan(700);
  }
});

/** Renderer waypoints [x, height, z] of a stair with one turn of `degrees` toward `direction` (-1 or 1); legs are 4 m long in plan. */
function stackedWaypoints(degrees: number, direction: number): [number, number, number][] {
  const angle = degrees * Math.PI / 180;
  return [[0, 0, 0], [4, 2, 0], [4 + 4 * Math.cos(angle), 4, -direction * 4 * Math.sin(angle)]];
}

/**
 * Switchbacks of 135 degrees and more: two turns with a 1.7 m flat step (flight width + 0.2 m) between them,
 * so the return flight sits beside the first one instead of stacked on it. Below 135 degrees the single turn is kept.
 */
function switchbackWaypoints(degrees: number, direction: number): [number, number, number][] {
  if (degrees < 135) return stackedWaypoints(degrees, direction);
  const angle = degrees * Math.PI / 180;
  return [[0, 0, 0], [4, 2, 0], [4, 3, 1.7 * direction], [4 + 4 * Math.cos(angle), 5, direction * (1.7 + 4 * Math.sin(angle))]];
}

/** Synthetic stair through renderer waypoints; the station frame is (x, -z, height). */
function stairThrough(waypoints: [number, number, number][]) {
  const geometry = waypoints.map(([x, h, z]) => ({ x, y: -z, z: h }));
  const station = createSyntheticBundle([syntheticEdge("turn", "start", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry })]);
  station.nodes.find((n) => n.id === "upper")!.position = { ...geometry.at(-1)! };
  return station;
}

/** Each turning landing (plan bend of 20 degrees or more): centre (x, z), height, and the plan unit directions of its two flights, pointing away from the centre. */
function landingsOf(waypoints: [number, number, number][]) {
  return waypoints.slice(1, -1).map(([x, h, z], index) => {
    const centre = new THREE.Vector2(x, z);
    const before = new THREE.Vector2(waypoints[index]![0], waypoints[index]![2]).sub(centre).normalize();
    const after = new THREE.Vector2(waypoints[index + 2]![0], waypoints[index + 2]![2]).sub(centre).normalize();
    return { centre, height: h, flights: [before, after], bend: Math.PI - before.angleTo(after) };
  }).filter((landing) => landing.bend >= 20 * Math.PI / 180 - 1e-9);
}

/** Two 90 degree turns 0.5 m apart: an S-shaped stair whose two landing squares overlap. */
function closeS(direction: number): [number, number, number][] {
  const base: [number, number, number][] = [[0, 0, 0], [4, 2, 0], [4, 2.5, -0.5], [8, 4.5, -0.5]];
  return base.map(([x, h, z]): [number, number, number] => [x, h, direction * z]);
}
/**
 * A 0.78 m flat step, then a rise away from the landing: the two landing squares are equal, sit level and overlap by half, with
 * flush outer edges on x = 4.78 (the step runs toward -z). The second flight leaves the x = 4.78 edge over z in [-1.54, -0.02].
 */
function equalSquaresWaypoints(direction: number): [number, number, number][] {
  const base: [number, number, number][] = [[0, 0, 0], [4, 2, 0], [4, 2, -0.78], [8, 4, -0.78]];
  return base.map(([x, h, z]): [number, number, number] => [x, h, direction * z]);
}
/** Mirror renderer waypoints [x, height, z] across the plan's x axis when `direction` is -1. */
function mirror(waypoints: [number, number, number][], direction: number): [number, number, number][] {
  return waypoints.map(([x, h, z]): [number, number, number] => [x, h, direction * z]);
}
/** A 90 degree turn after three 10 degree bends 0.6 m apart, all turning the same way. */
function shallowThenTurn(direction: number): [number, number, number][] {
  const deg = (d: number) => (d * Math.PI) / 180;
  const headings = [0, 10, 20, 30, 120], lengths = [0.6, 0.6, 0.6, 0.6, 4], heights = [0, 0.2, 0.4, 0.6, 0.8, 2.8];
  const pts: [number, number, number][] = [[0, 0, 0]];
  let x = 0, z = 0;
  headings.forEach((heading, i) => { x += lengths[i]! * Math.cos(deg(heading)); z += lengths[i]! * Math.sin(deg(heading)); pts.push([x, heights[i + 1]!, z]); });
  return mirror(pts, direction);
}
/** #640 r17: shallow bends before a 90 degree landing; the landing opening would follow only the last bent segment. */
function bentLegThenTurn(direction: number): [number, number, number][] {
  const deg = (d: number) => (d * Math.PI) / 180;
  const headings = [0, 19, 38, -52], lengths = [4, 0.35, 0.35, 4], heights = [0, 2, 2.15, 2.3, 4.3];
  const pts: [number, number, number][] = [[0, 0, 0]];
  let x = 0, z = 0;
  headings.forEach((heading, i) => { x += lengths[i]! * Math.cos(deg(heading)); z += lengths[i]! * Math.sin(deg(heading)); pts.push([x, heights[i + 1]!, z]); });
  return mirror(pts, direction);
}
type StairCase = { name: string; waypoints: [number, number, number][]; hasFloor?: () => boolean };
/** One turning landing of a supported shape, mirrored for each direction. */
const singleTurnCases: StairCase[] = [15, 45, 90].flatMap((degrees) => [-1, 1].map((direction) => ({ name: `single ${degrees} degree turn, direction=${direction}`, waypoints: stackedWaypoints(degrees, direction) })));
/** #673 r1: four 90 degree turns; the last flight crosses the first landing's square in plan, about 4.3 m above it. */
function overFirstLanding(direction: number): [number, number, number][] {
  return mirror([[0, 0, 0], [4, 1, 0], [4, 2, 4], [-4, 3, 4], [-4, 4, 0], [8, 6, 0]], direction);
}
/** #673 r4: one revolution of 15 degree bends on a 2 m radius rising only 1.2 m, with no turning landing. */
function flatSpiral(direction: number): [number, number, number][] {
  const pts: [number, number, number][] = [];
  for (let deg = 0; deg <= 360; deg += 15) { const t = (deg * Math.PI) / 180; pts.push([2 * Math.sin(t), (1.2 * deg) / 360, 2 * (1 - Math.cos(t))]); }
  return mirror(pts, direction);
}
/** #673 r3: one revolution of 15 degree bends on a 2 m radius rising 4.8 m, then a turning landing into a 4 m leg. */
function spiral(direction: number): [number, number, number][] {
  const pts: [number, number, number][] = [];
  for (let deg = 0; deg <= 360; deg += 15) { const t = (deg * Math.PI) / 180; pts.push([2 * Math.sin(t), (4.8 * deg) / 360, 2 * (1 - Math.cos(t))]); }
  pts.push([pts.at(-1)![0], 5.5, pts.at(-1)![2] - 4]);
  return mirror(pts, direction);
}
/** A single 45 degree turn whose outgoing leg is only 1.05 m long (#668 r19). */
function shortOutgoingLeg(direction: number): [number, number, number][] {
  const run = 1.05, angle = Math.PI / 4;
  return mirror([[0, 0, 0], [4, 2, 0], [4 + run * Math.cos(angle), 2.5, -run * Math.sin(angle)]], direction);
}
/** Shapes with several turning landings or shallow bends, which the general landing guard builds (#668). */
const multiTurnCases: StairCase[] = ([
  { name: "U-turn", waypoints: (d: number) => mirror([[0, 0, 0], [4, 1, 0], [4, 2, -2], [0, 3, -2]], d) },
  { name: "switchback 180 degrees", waypoints: (d: number) => switchbackWaypoints(180, d) },
  { name: "switchback 135 degrees (a 45 degree landing)", waypoints: (d: number) => switchbackWaypoints(135, d) },
  { name: "19 degree bends on the leg into a 90 degree landing (safe path, #640 r17)", waypoints: (d: number) => bentLegThenTurn(d) },
  { name: "a 10 degree bend just before a 45 degree landing (#673 r11)", waypoints: (d: number) => mirror([[0, 0, 0], [4, 2, 0], [4.345, 2.2, 0.061], [6.639, 4.2, 3.337]], d) },
  { name: "a last flight ending 1.7 m short of the first landing's square (#673 r15)", waypoints: (d: number) => mirror([[0, 0, 0], [4, 2, 0], [4, 2.1, 4], [9, 2.2, 4], [9, 2.3, 0], [6.5, 2.4, 0]], d), hasFloor: () => false },
  { name: "a last flight ending 1.7 m short of the first landing's square on station floor (#673 r15)", waypoints: (d: number) => mirror([[0, 0, 0], [4, 2, 0], [4, 2.4, 4], [9, 2.9, 4], [9, 3.3, 0], [6.5, 3.6, 0]], d) },
  { name: "a zigzag of three 90 degree landings (#673 r6)", waypoints: (d: number) => mirror([[0, 0, 0], [3, 1, 0], [3, 2, 3], [6, 3, 3], [6, 4, 6]], d) },
] as { name: string; waypoints: (direction: number) => [number, number, number][]; hasFloor?: () => boolean }[]).flatMap((shape) => [-1, 1].map((direction): StairCase => ({ name: `${shape.name}, direction=${direction}`, waypoints: shape.waypoints(direction), ...(shape.hasFloor ? { hasFloor: shape.hasFloor } : {}) })));
/** Every stair with a turning landing whose guard the property tests check. */
const guardedCases: StairCase[] = [...singleTurnCases, ...multiTurnCases];
/** Shapes outside the supported set (overlapping landings, sharp returns, flights crossing or walls cutting). */
const unsupportedShapes: { name: string; waypoints: (direction: number) => [number, number, number][] }[] = [
  { name: "two 90 degree turns 0.5 m apart", waypoints: (d) => closeS(d) },
  { name: "two equal overlapping landing squares", waypoints: (d) => equalSquaresWaypoints(d) },
  { name: "landings 3 m apart vertically", waypoints: (d) => mirror([[0, 0, 0], [4, 2, 0], [4, 5, -0.5], [8, 7, -0.5]], d) },
  { name: "flight crossing a non-adjacent landing at 1 m", waypoints: (d) => mirror([[0, 0, 0], [4, 1, 0], [4, 1.2, 4], [2, 1.5, 0], [2, 2, -4]], d) },
  { name: "stacked non-adjacent flights", waypoints: (d) => mirror([[0, 0, 0], [4, 2, 0], [4, 2.2, 1.0], [0, 2.6, 1.0]], d) },
  { name: "three 10 degree bends 0.6 m apart and a 90 degree turn", waypoints: (d) => shallowThenTurn(d) },
  { name: "four 90 degree turns, the last flight passing 4.3 m over the first landing (#673 r1)", waypoints: (d) => overFirstLanding(d) },
  { name: "a spiral of 15 degree bends whose lower turns pass under its top landing (#673 r3)", waypoints: (d) => spiral(d) },
  { name: "a spiral of 15 degree bends rising 1.2 m per turn, with no turning landing (#673 r4)", waypoints: (d) => flatSpiral(d) },
  { name: "a last flight whose corner cuts an earlier landing's square 1.6 m above it (#673 r10)", waypoints: (d) => mirror([[0, 0, 0], [4, 2, 0], [4, 2.4, -10], [15, 2.8, -10], [15, 3.2, 5.4], [10, 3.6, 5.4], [4.92, 3.6, 0.32]], d) },
  { name: "a last flight whose side wall stands 0.4 m over an earlier landing (#673 r7)", waypoints: (d) => mirror([[0, 0, 0], [4, 1, 0], [4, 1.2, -4], [8, 1.2, -4], [8, 1.3, 2], [5.3, 1.4, 2], [5.3, 1.4, 0.1]], d) },
  { name: "a rising flight whose side wall runs through an earlier landing 0 to 0.9 m above it (#673 r5)", waypoints: (d) => mirror([[0, 0, 0], [4, 1, 0], [4, 1.3, -3], [5.2, 1.6, -3], [5.2, 1.9, 1.5]], d) },
  { name: "two 90 degree landings 1.2 m apart whose squares overlap (#673 r1)", waypoints: (d) => mirror([[0, 0, 0], [4, 2, 0], [4, 2.5, -1.2], [8, 4.5, -1.2]], d) },
  { name: "single-vertex 135 degree sharp return", waypoints: (d) => stackedWaypoints(135, d) },
  { name: "single-vertex 165 degree sharp return", waypoints: (d) => stackedWaypoints(165, d) },
  { name: "single 100 degree turn whose inner wall crosses the next flight", waypoints: (d) => stackedWaypoints(100, d) },
];
/**
 * Unsupported shapes whose flights or landings overlap in plan with less than body-height clearance between them: no
 * walker gets through them in reality either, so they are not walked end to end. The walls they need are #694.
 */
const obstructedShapes = new Set([
  "two 90 degree turns 0.5 m apart", "flight crossing a non-adjacent landing at 1 m",
  "stacked non-adjacent flights", "a spiral of 15 degree bends whose lower turns pass under its top landing (#673 r3)",
  "a last flight whose side wall stands 0.4 m over an earlier landing (#673 r7)",
  "a rising flight whose side wall runs through an earlier landing 0 to 0.9 m above it (#673 r5)",
  "two 90 degree landings 1.2 m apart whose squares overlap (#673 r1)", "single-vertex 135 degree sharp return",
  "single-vertex 165 degree sharp return", "single 100 degree turn whose inner wall crosses the next flight",
]);
const walkableUnsupportedCases: StairCase[] = unsupportedShapes.filter((shape) => !obstructedShapes.has(shape.name)).flatMap((shape) => [-1, 1].map((direction) => ({ name: `${shape.name}, direction=${direction}`, waypoints: shape.waypoints(direction) })));
const unsupportedCases = unsupportedShapes.flatMap((shape) => [-1, 1].map((direction) => ({ name: `${shape.name}, direction=${direction}`, waypoints: shape.waypoints(direction) })));

describe("turning landing guards", () => {
  const flat = { hasFloor: () => true, nearMesh: () => false };
  const scopeFor = (c: StairCase) => ({ ...flat, hasFloor: c.hasFloor ?? flat.hasFloor });
  const half = 1.5 / 2 + 0.03;
  const insideLanding = (p: THREE.Vector2, landing: { centre: THREE.Vector2; flights: THREE.Vector2[] }) => {
    const axis = landing.flights[0]!.clone().negate(), across = new THREE.Vector2(-axis.y, axis.x), rel = p.clone().sub(landing.centre);
    return Math.abs(rel.dot(axis)) <= half + 1e-6 && Math.abs(rel.dot(across)) <= half + 1e-6;
  };

  it("stops a walker leaving any turning landing except through a flight opening", () => {
    for (const c of guardedCases) {
      const { name, waypoints } = c;
      const result = buildConnectors(stairThrough(waypoints), () => true, scopeFor(c), "high");
      // The new builder must build it: a silent fallback to legacy would pass the geometry checks below (#673 r4).
      expect(result.stats.legacyConnectors, name).toBe(0);
      expect(result.stats.connectorsSkippedByReason.unsupported_shape ?? 0, name).toBe(0);
      const landings = landingsOf(waypoints);
      for (const landing of landings) {
        const { centre, height, flights } = landing;
        const axis = flights[0]!.clone().negate(), normal = new THREE.Vector2(-axis.y, axis.x);
        for (let k = 0; k < 36; k++) {
          const heading = k * Math.PI / 18, dir = new THREE.Vector2(Math.cos(heading), Math.sin(heading));
          // The ray leaves the square at `r`; it passes an opening when that exit lies inside a flight's footprint.
          const r = half / Math.max(Math.abs(dir.dot(axis)), Math.abs(dir.dot(normal)));
          const exit = dir.clone().multiplyScalar(r);
          if (flights.some((u) => exit.dot(u) > 1e-6 && Math.abs(exit.x * u.y - exit.y * u.x) < half - 1e-6)) continue;
          // Where two landings overlap, an exit inside the other square is open into it, not a gap.
          const absolute = centre.clone().add(exit);
          if (landings.some((other) => other !== landing && insideLanding(absolute, other))) continue;
          let stopped = false;
          for (let step = 1; step <= 50 && !stopped; step++) {
            const x = centre.x + dir.x * 0.03 * step, z = centre.y + dir.y * 0.03 * step;
            const resolved = resolveWalls(x, z, 0.3, height, 1.7, result.wallSegments);
            if (Math.hypot(resolved.x - x, resolved.z - z) > 0.05) stopped = true;
          }
          expect(stopped, `${name} landing=(${centre.x}, ${centre.y}) heading=${k * 10}`).toBe(true);
        }
      }
    }
  });

  // #710 review: the shapes the legacy builder used to take are walked end to end too, unless they are obstructed.
  it("lets a centreline walker and a walker 0.5 m off centre pass bottom to top", () => {
    expect(walkableUnsupportedCases.length).toBeGreaterThan(0);
    for (const c of [...guardedCases, ...walkableUnsupportedCases]) {
      const { name, waypoints } = c;
      const result = buildConnectors(stairThrough(waypoints), () => true, scopeFor(c), "high");
      // The new builder must build it: a silent fallback to legacy would pass the geometry checks below (#673 r4).
      expect(result.stats.legacyConnectors, name).toBe(0);
      expect(result.stats.connectorsSkippedByReason.unsupported_shape ?? 0, name).toBe(0);
      const path = result.pathByEdge.get("turn")!, cumulative = cumulativeLengths(path), total = cumulative.at(-1)!;
      const bendS = waypoints.slice(1, -1).map(([x, h, z]) => cumulative[path.findIndex((p) => Math.hypot(p.x - x, p.y - h, p.z - z) < 1e-6)]!);
      for (const offset of [-0.5, 0, 0.5]) for (let s = 0; s <= total; s += 0.05) {
        const p = samplePolyline(path, cumulative, s);
        const leg = bendS.filter((b) => s > b).length;
        const [x0, , z0] = waypoints[leg]!, [x1, , z1] = waypoints[leg + 1]!;
        const length = Math.hypot(x1 - x0, z1 - z0);
        // Offsets fade to the centreline at each turn and grow again along the next flight.
        const amount = offset * Math.min(1, Math.min(...bendS.map((b) => Math.abs(s - b))) / 0.75);
        const x = p.x - (z1 - z0) / length * amount, z = p.z + (x1 - x0) / length * amount;
        const resolved = resolveWalls(x, z, 0.3, p.y, 1.7, result.wallSegments);
        expect(Math.hypot(resolved.x - x, resolved.z - z), `${name} offset=${offset} s=${s}`).toBeLessThanOrEqual(0.05);
      }
    }
  }, 30_000);

  it("keeps every landing guard segment within the landing's diagonal", () => {
    const diagonal = 2 * half * Math.SQRT2;
    for (const c of guardedCases) {
      const { name, waypoints } = c;
      const result = buildConnectors(stairThrough(waypoints), () => true, scopeFor(c), "high");
      // The new builder must build it: a silent fallback to legacy would pass the geometry checks below (#673 r4).
      expect(result.stats.legacyConnectors, name).toBe(0);
      expect(result.stats.connectorsSkippedByReason.unsupported_shape ?? 0, name).toBe(0);
      const heights = landingsOf(waypoints).map((landing) => landing.height);
      if (heights.length === 0) continue; // only shallow bends: no landing guard to check
      const guards = result.wallSegments.filter((w) => heights.some((h) => Math.abs(w.yMin - (h - 0.12)) < 1e-6 && Math.abs(w.yMax - (h + 0.96)) < 1e-6));
      expect(guards.length, name).toBeGreaterThan(0);
      for (const w of guards) expect(Math.hypot(w.bx - w.ax, w.bz - w.az), name).toBeLessThanOrEqual(diagonal + 1e-6);
    }
  }, 30_000);

  // #673 r8: a wide flight lies further below its landing inside the square; it is still the landing's own flight.
  it("builds a 4 m wide single-turn stair with the new builder", () => {
    for (const direction of [-1, 1]) {
      const station = stairThrough(mirror([[0, 0, 0], [4, 2, 0], [4, 4, 4]], direction));
      (station.edges[0]!.attributes as Record<string, unknown>).width = { m: 4 };
      const result = buildConnectors(station, () => true, flat, "high");
      expect(result.stats.legacyConnectors, `direction=${direction}`).toBe(0);
      expect(result.stats.connectorsSkippedByReason.unsupported_shape ?? 0, `direction=${direction}`).toBe(0);
    }
  });

  it("meets the turning landing within one step along the walking path", () => {
    const station = stairThrough([[0, 0, 0], [4, 2, 0], [4, 4, 4]]);
    (station.edges[0]!.attributes as Record<string, unknown>).width = { m: 4 };
    const path = buildConnectors(station, () => true, flat, "high").pathByEdge.get("turn")!;
    const cumulative = cumulativeLengths(path), total = cumulative.at(-1)!;
    for (let s = 0; s <= total; s += 0.05) {
      const p = samplePolyline(path, cumulative, s);
      if (p.x >= 2 && p.x <= 6 && p.z >= -2 && p.z <= 2) expect(Math.abs(p.y - 2)).toBeLessThanOrEqual(0.2);
    }
  });

  it("leaves a flight untrimmed when trimming would exceed 45 degrees", () => {
    const station = stairThrough([[0, 0, 0], [4, 3, 0], [4, 6, 4]]);
    (station.edges[0]!.attributes as Record<string, unknown>).width = { m: 4 };
    const path = buildConnectors(station, () => true, flat, "high").pathByEdge.get("turn")!;
    expect(path.some((p) => Math.abs(p.x - 4) < 1e-6 && Math.abs(p.y - 3) < 1e-6 && Math.abs(p.z) < 1e-6)).toBe(true);
    expect(path.some((p) => Math.abs(p.x - 2) < 1e-6 && Math.abs(p.y - 3) < 1e-6)).toBe(false);
  });

  it("contains a walker at the raised end of a trimmed flight", () => {
    const station = stairThrough([[0, 0, 0], [4, 2, 0], [4, 4, 4]]);
    (station.edges[0]!.attributes as Record<string, unknown>).width = { m: 4 };
    const result = buildConnectors(station, () => true, flat, "high");
    const resolved = resolveWalls(1.97, 1.9, 0.3, 1.97, 1.7, result.wallSegments);
    expect(resolved.z).toBeLessThan(1.9);
  });

  // #673 r12: an earlier flight's side wall stops at its own landing's square, whatever its height there, so it never stands
  // in the outgoing flight's lane.
  it("keeps the outgoing lane clear on a 3 m wide stair with a shallow bend before its landing", () => {
    for (const direction of [-1, 1]) {
      const waypoints = mirror([[0, 0, 0], [4, 2, 0], [4.394, 2.2, 0.069], [5.089, 3.7, -3.87]], direction);
      const station = stairThrough(waypoints);
      (station.edges[0]!.attributes as Record<string, unknown>).width = { m: 3 };
      const result = buildConnectors(station, () => true, flat, "high");
      expect(result.stats.legacyConnectors, `direction=${direction}`).toBe(0);
      const [x0, y0, z0] = waypoints[2]!, [x1, y1, z1] = waypoints[3]!;
      const length = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / length, uz = (z1 - z0) / length;
      for (const offset of [-1, 0, 1]) for (let s = 0; s <= length; s += 0.05) {
        const x = x0 + ux * s - uz * offset, z = z0 + uz * s + ux * offset, y = y0 + (y1 - y0) * s / length;
        const resolved = resolveWalls(x, z, 0.3, y, 1.7, result.wallSegments);
        expect(Math.hypot(resolved.x - x, resolved.z - z), `direction=${direction} offset=${offset} s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.05);
      }
    }
  });

  // #645 step 2: an escalator with two turns is one strip level with discs at its bends, built by the model, not legacy.
  it("builds a two-turn escalator from the walkable model", () => {
    const geometry = ([[0, 0, 0], [4, 2, 0], [4, 2, 3], [8, 4, 3]] as const).map(([x, h, z]) => ({ x, y: -z, z: h }));
    const station = createSyntheticBundle([syntheticEdge("turn", "start", "upper", { mode: "escalator", attributes: { sceneGap: true }, geometry })]);
    station.nodes.find((n) => n.id === "upper")!.position = { ...geometry.at(-1)! };
    const result = buildConnectors(station, () => true, flat, "high");
    expect(result.stats.connectorsSkippedByReason.unsupported_shape).toBe(0);
    expect(result.stats.legacyConnectors).toBe(0);
    expect(result.pathByEdge.has("turn")).toBe(true);
    expect(result.wallSegments.length).toBeGreaterThan(0);
  });

  // #673 r13: the floor continues past both ends of a stair, so nothing may stand across either exit.
  it("lets a walker reach and step past both exits of every built shape", () => {
    const shortOutgoing: StairCase[] = [-1, 1].map((d) => ({ name: `short 1.05 m outgoing flight, direction=${d}`, waypoints: shortOutgoingLeg(d) }));
    for (const c of [...guardedCases, ...shortOutgoing]) {
      const { name, waypoints } = c;
      const result = buildConnectors(stairThrough(waypoints), () => true, scopeFor(c), "high");
      expect(result.stats.legacyConnectors, name).toBe(0);
      for (const [end, prev] of [[0, 1], [waypoints.length - 1, waypoints.length - 2]] as const) {
        const [ex, ey, ez] = waypoints[end]!, [px, , pz] = waypoints[prev]!;
        const length = Math.hypot(ex - px, ez - pz), ux = (ex - px) / length, uz = (ez - pz) / length;
        // From 0.6 m inside the stair to 0.6 m past its end, on the centreline and 0.4 m to each side.
        for (const offset of [-0.4, 0, 0.4]) for (let s = -0.6; s <= 0.6 + 1e-9; s += 0.05) {
          const x = ex + ux * s - uz * offset, z = ez + uz * s + ux * offset;
          const resolved = resolveWalls(x, z, 0.3, ey, 1.7, result.wallSegments);
          expect(Math.hypot(resolved.x - x, resolved.z - z), `${name} end=${end} offset=${offset} s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.05);
        }
      }
    }
  });

  // #673 r2: a steep flight is still the landing's own flight, so its entrance stays open.
  it("leaves a steep flight's entrance to its landing open", () => {
    for (const direction of [-1, 1]) {
      const waypoints = mirror([[0, 0, 0], [4, 3.2, 0], [4, 4, 4]], direction);
      const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
      expect(result.stats.legacyConnectors).toBe(0);
      // Walk the incoming flight's centreline up onto the landing: nothing may push the walker aside.
      for (let x = 2.5; x <= 4; x += 0.05) {
        const y = 3.2 * x / 4, resolved = resolveWalls(x, 0, 0.3, y, 1.7, result.wallSegments);
        expect(Math.hypot(resolved.x - x, resolved.z), `direction=${direction} x=${x.toFixed(2)}`).toBeLessThanOrEqual(0.05);
      }
    }
  });

  // #668 r19: the opening follows each flight's own width, not the landing square's extent, so the guard closes the corner
  // beside a 45 degree flight of 1.05 m. Both legs end at the stair's mouths, where the floor continues (#673 r13), so only
  // the lateral bound applies.
  it("stops a walker at every landing exit beside a short outgoing flight", () => {
    const legLengths = [Infinity, Infinity];
    for (const direction of [-1, 1]) {
      const waypoints = shortOutgoingLeg(direction);
      const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
      expect(result.stats.connectorsSkippedByReason.unsupported_shape, `direction=${direction}`).toBe(0);
      const { centre, height, flights } = landingsOf(waypoints)[0]!;
      const axis = flights[0]!.clone().negate(), normal = new THREE.Vector2(-axis.y, axis.x);
      let outside = 0;
      for (let k = 0; k < 36; k++) {
        const heading = (k * Math.PI) / 18, dir = new THREE.Vector2(Math.cos(heading), Math.sin(heading));
        const r = half / Math.max(Math.abs(dir.dot(axis)), Math.abs(dir.dot(normal)));
        const exit = dir.clone().multiplyScalar(r);
        // An exit inside a flight's real footprint, no further than that flight's own leg reaches, is a walking opening.
        if (flights.some((u, i) => exit.dot(u) > 1e-6 && exit.dot(u) <= legLengths[i]! && Math.abs(exit.x * u.y - exit.y * u.x) < half - 1e-6)) continue;
        outside++;
        let stopped = false;
        for (let step = 1; step <= 50 && !stopped; step++) {
          const x = centre.x + dir.x * 0.03 * step, z = centre.y + dir.y * 0.03 * step;
          const resolved = resolveWalls(x, z, 0.3, height, 1.7, result.wallSegments);
          if (Math.hypot(resolved.x - x, resolved.z - z) > 0.05) stopped = true;
        }
        expect(stopped, `direction=${direction} heading=${k * 10}`).toBe(true);
      }
      expect(outside, `direction=${direction}`).toBeGreaterThan(0);
    }
  });

  it("guards the landing outline beside a short angled flight", () => {
    const legLengths = [Infinity, Infinity];
    for (const direction of [-1, 1]) {
      const waypoints = shortOutgoingLeg(direction);
      const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
      expect(result.stats.connectorsSkippedByReason.unsupported_shape, `direction=${direction}`).toBe(0);
      const { centre, flights } = landingsOf(waypoints)[0]!;
      const d = flights[0]!.clone().negate(), n = new THREE.Vector2(-d.y, d.x);
      const corner = (along: number, across: number) => centre.clone().addScaledVector(d, along * half).addScaledVector(n, across * half);
      const sides: [THREE.Vector2, THREE.Vector2][] = [
        [corner(-1, 1), corner(-1, -1)], [corner(1, -1), corner(1, 1)], [corner(-1, -1), corner(1, -1)], [corner(1, 1), corner(-1, 1)],
      ];
      for (const [a, b] of sides) {
        const run = b.clone().sub(a);
        // The parameter spans of this side that a wall lies on: every landing guard runs exactly along the outline.
        const guards = result.wallSegments.flatMap((w): [number, number][] => {
          const p = new THREE.Vector2(w.ax, w.az), q = new THREE.Vector2(w.bx, w.bz);
          const tp = p.clone().sub(a).dot(run) / run.lengthSq(), tq = q.clone().sub(a).dot(run) / run.lengthSq();
          const offP = p.clone().sub(a).addScaledVector(run, -tp).length(), offQ = q.clone().sub(a).addScaledVector(run, -tq).length();
          return offP < 1e-3 && offQ < 1e-3 ? [[Math.min(tp, tq), Math.max(tp, tq)]] : [];
        });
        for (let k = 0; k <= 200; k++) {
          const t = k / 200, p = a.clone().lerp(b, t).sub(centre);
          // A walker steps off the landing only within a flight's width; beside it is a drop.
          if (flights.some((u, i) => p.dot(u) > 1e-6 && p.dot(u) <= legLengths[i]! + 0.02 && Math.abs(p.x * u.y - p.y * u.x) < half + 1e-6)) continue;
          const guarded = guards.some(([lo, hi]) => t >= lo - 1e-6 && t <= hi + 1e-6);
          expect(guarded, `direction=${direction} unguarded outline point (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`).toBe(true);
        }
      }
    }
  });

  it("builds a stair with two 10 degree bends 0.5 m apart and lets both walkers pass", () => {
    const a = (10 * Math.PI) / 180, b = (20 * Math.PI) / 180;
    const p2: [number, number, number] = [4 + 0.5 * Math.cos(a), 2.5, 0.5 * Math.sin(a)];
    const shallow: [number, number, number][] = [[0, 0, 0], [4, 2, 0], p2, [p2[0] + 4 * Math.cos(b), 4.5, p2[2] + 4 * Math.sin(b)]];
    for (const direction of [-1, 1]) {
      const waypoints = shallow.map(([x, h, z]): [number, number, number] => [x, h, direction * z]);
      const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
      expect(result.stats.connectorsSkipped, `direction=${direction}`).toBe(0);
      const path = result.pathByEdge.get("turn")!, cumulative = cumulativeLengths(path), total = cumulative.at(-1)!;
      const bendS = waypoints.slice(1, -1).map(([x, h, z]) => cumulative[path.findIndex((q) => Math.hypot(q.x - x, q.y - h, q.z - z) < 1e-6)]!);
      for (const offset of [-0.5, 0, 0.5]) for (let s = 0; s <= total; s += 0.05) {
        const q = samplePolyline(path, cumulative, s);
        const leg = bendS.filter((bs) => s > bs).length;
        const [x0, , z0] = waypoints[leg]!, [x1, , z1] = waypoints[leg + 1]!;
        const length = Math.hypot(x1 - x0, z1 - z0);
        const x = q.x - (z1 - z0) / length * offset, z = q.z + (x1 - x0) / length * offset;
        const resolved = resolveWalls(x, z, 0.3, q.y, 1.7, result.wallSegments);
        expect(Math.hypot(resolved.x - x, resolved.z - z), `direction=${direction} offset=${offset} s=${s}`).toBeLessThanOrEqual(0.05);
      }
    }
  });

  it("keeps every landing guard off the flights, in every stair", () => {
    for (const { name, waypoints } of singleTurnCases) {
      const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
      const heights = landingsOf(waypoints).map((landing) => landing.height);
      const legs = waypoints.slice(1).map((p, i) => {
        const a = waypoints[i]!, run = new THREE.Vector2(p[0] - a[0], p[2] - a[2]);
        return { origin: new THREE.Vector2(a[0], a[2]), dir: run.clone().normalize(), length: run.length() };
      }).filter((leg) => leg.length > 1e-6);
      const guards = result.wallSegments.filter((w) => heights.some((h) => Math.abs(w.yMin - (h - 0.12)) < 1e-6 && Math.abs(w.yMax - (h + 0.96)) < 1e-6));
      for (const w of guards) for (let t = 0; t <= 1; t += 0.01) {
        const p = new THREE.Vector2(w.ax + (w.bx - w.ax) * t, w.az + (w.bz - w.az) * t);
        for (const leg of legs) {
          const rel = p.clone().sub(leg.origin);
          const along = rel.dot(leg.dir), lateral = Math.abs(rel.x * leg.dir.y - rel.y * leg.dir.x);
          // The flight's own half width, 1 cm in: a guard piece starts exactly on that edge.
          const crosses = along > 0.05 && along < leg.length - 0.05 && lateral < half - 0.04;
          expect(crosses, `${name} guard (${w.ax}, ${w.az})-(${w.bx}, ${w.bz}) at (${p.x}, ${p.y})`).toBe(false);
        }
      }
    }
  });

  it("never builds two guard segments on the same stretch of a line", () => {
    for (const { name, waypoints } of singleTurnCases) {
      const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
      const heights = landingsOf(waypoints).map((landing) => landing.height);
      const guards = result.wallSegments.filter((w) => heights.some((h) => Math.abs(w.yMin - (h - 0.12)) < 1e-6 && Math.abs(w.yMax - (h + 0.96)) < 1e-6));
      for (let i = 0; i < guards.length; i++) for (let j = i + 1; j < guards.length; j++) {
        const u = guards[i]!, v = guards[j]!;
        const du = new THREE.Vector2(u.bx - u.ax, u.bz - u.az), dv = new THREE.Vector2(v.bx - v.ax, v.bz - v.az);
        if (du.length() < 1e-9 || dv.length() < 1e-9) continue;
        const unit = du.clone().normalize();
        const parallel = Math.abs(unit.x * dv.clone().normalize().y - unit.y * dv.clone().normalize().x) < 1e-9;
        if (!parallel) continue;
        const offset = new THREE.Vector2(v.ax - u.ax, v.az - u.az);
        if (Math.abs(unit.x * offset.y - unit.y * offset.x) > 1e-6) continue;
        const t = (q: THREE.Vector2) => q.dot(unit);
        const overlap = Math.min(t(new THREE.Vector2(u.ax, u.az)), t(new THREE.Vector2(u.bx, u.bz))) >= 0 ? 0 : 0;
        const a0 = Math.min(t(new THREE.Vector2(u.ax, u.az)), t(new THREE.Vector2(u.bx, u.bz))), a1 = Math.max(t(new THREE.Vector2(u.ax, u.az)), t(new THREE.Vector2(u.bx, u.bz)));
        const b0 = Math.min(t(new THREE.Vector2(v.ax, v.az)), t(new THREE.Vector2(v.bx, v.bz))), b1 = Math.max(t(new THREE.Vector2(v.ax, v.az)), t(new THREE.Vector2(v.bx, v.bz)));
        expect(Math.min(a1, b1) - Math.max(a0, b0) - overlap <= 1e-6, `${name} duplicate guard (${u.ax}, ${u.az})-(${u.bx}, ${u.bz}) and (${v.ax}, ${v.az})-(${v.bx}, ${v.bz})`).toBe(true);
      }
    }
  });

  it("builds a normal 90 degree landing turn in both directions", () => {
    for (const direction of [-1, 1]) {
      const turn: [number, number, number][] = [[0, 0, 0], [4, 2, 0], [4, 4, 4]];
      const waypoints = turn.map(([x, h, z]): [number, number, number] => [x, h, direction * z]);
      const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
      expect(result.stats.connectorsSkipped, `direction=${direction}`).toBe(0);
      expect(result.pathByEdge.has("turn")).toBe(true);
    }
  });

  // A 90 degree landing: the outline is open only where each flight enters, at that flight's width, and solid elsewhere.
  it("opens a 90 degree landing's outline only where each flight enters, and is solid elsewhere", () => {
    const result = buildConnectors(stairThrough([[0, 0, 0], [4, 2, 0], [4, 4, 4]]), () => true, flat, "high");
    const guards = result.wallSegments.filter((w) => Math.abs(w.yMin - 1.88) < 1e-6 && Math.abs(w.yMax - 2.96) < 1e-6);
    const covered = (x: number, z: number) => guards.some((w) => {
      const dx = w.bx - w.ax, dz = w.bz - w.az, length2 = dx * dx + dz * dz;
      const t = THREE.MathUtils.clamp(((x - w.ax) * dx + (z - w.az) * dz) / length2, 0, 1);
      return Math.hypot(x - (w.ax + dx * t), z - (w.az + dz * t)) < 0.01;
    });
    // The approach enters on x = 3.22 over z in (-0.75, 0.75); the departure leaves on z = 0.78 over x in (3.25, 4.75).
    const solid: [number, number][] = [[4.78, 0.5], [4.78, -0.5], [3.5, -0.78], [4.5, -0.78]], open: [number, number][] = [[3.22, 0], [3.22, -0.4], [3.5, 0.78], [4.5, 0.78]];
    for (const [x, z] of solid) expect(covered(x, z), `solid ${x},${z}`).toBe(true);
    for (const [x, z] of open) expect(covered(x, z), `open ${x},${z}`).toBe(false);
  });

  // The same 90 degree landing turned by 30 and 45 degrees: openings sit on each flight's centreline, solid elsewhere.
  it.each([0, 30, 45])("opens a 90 degree landing turned by %d degrees only where each flight enters", (degrees) => {
    const angle = (degrees * Math.PI) / 180, c = Math.cos(angle), sn = Math.sin(angle);
    const rotate = ([x, h, z]: [number, number, number]): [number, number, number] => [x * c - z * sn, h, x * sn + z * c];
    const waypoints = ([[0, 0, 0], [4, 2, 0], [4, 4, 4]] as [number, number, number][]).map(rotate);
    const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
    expect(result.stats.connectorsSkipped).toBe(0);
    const guards = result.wallSegments.filter((w) => Math.abs(w.yMin - 1.88) < 1e-6 && Math.abs(w.yMax - 2.96) < 1e-6);
    const covered = (x: number, z: number) => guards.some((w) => {
      const dx = w.bx - w.ax, dz = w.bz - w.az, length2 = dx * dx + dz * dz;
      const t = THREE.MathUtils.clamp(((x - w.ax) * dx + (z - w.az) * dz) / length2, 0, 1);
      return Math.hypot(x - (w.ax + dx * t), z - (w.az + dz * t)) < 0.01;
    });
    // Square frame: centre C, axis u along leg 0, v across it. Leg 0 enters on -u, leg 1 leaves on +v (both at their centrelines).
    const C = new THREE.Vector2(waypoints[1]![0], waypoints[1]![2]);
    const u = new THREE.Vector2(c, sn), v = new THREE.Vector2(-sn, c);
    const point = (along: number, across: number) => C.clone().addScaledVector(u, along).addScaledVector(v, across);
    const h = 0.78;
    for (const [x, z] of [point(-h, 0), point(0, h)].map((p) => [p.x, p.y])) expect(covered(x!, z!), `open entry ${degrees}`).toBe(false);
    for (const offset of [-0.5, 0, 0.5]) {
      const solid = [point(h, offset), point(offset, -h)];
      for (const p of solid) expect(covered(p.x, p.y), `solid ${degrees} offset=${offset}`).toBe(true);
    }
  });

  // A repeated corner and a point on the straight line between its neighbours do not hide the turn.
  it("builds a 90 degree turn with a repeated corner and a collinear point, with its landing guard", () => {
    const result = buildConnectors(stairThrough([[0, 0, 0], [2, 1, 0], [4, 2, 0], [4, 2, 0], [4, 4, 4]]), () => true, flat, "high");
    expect(result.stats.connectorsSkipped).toBe(0);
    const guards = result.wallSegments.filter((w) => Math.abs(w.yMin - 1.88) < 1e-6 && Math.abs(w.yMax - 2.96) < 1e-6);
    expect(guards.length).toBeGreaterThan(0);
  });

  // A skipped stair's route path: end heights come from its floors (z null on the nodes), middle heights are interpolated.
  it("gives a skipped stair's route path its end heights from the floors and interpolates the middle", () => {
    const floorsBundle = {
      floors: [{ id: "lower", renderElevationM: 0 }, { id: "upper", renderElevationM: 4 }],
      nodes: [{ id: "a", floorId: "lower", position: { x: 0, y: 0, z: null } }, { id: "b", floorId: "upper", position: { x: 10, y: 0, z: null } }],
      edges: [{ id: "s", from: "a", to: "b", mode: "stairs", geometry: [{ x: 0, y: 0, z: null }, { x: 5, y: 0, z: null }, { x: 10, y: 0, z: null }] }],
    } as unknown as StationBundle;
    const path = skippedConnectorPath(floorsBundle, floorsBundle.edges[0] as unknown as Edge);
    expect(path.map((p) => p.z)).toEqual([0, 2, 4]);
    expect(path.map((p) => p.x)).toEqual([0, 5, 10]);
  });

  it("lists no shape in skippedEdgeIds and leaves none to the legacy builder (#645 step 2)", () => {
    const result = buildConnectors(stairThrough(closeS(1)), () => true, flat, "high");
    expect(result.skippedEdgeIds).toEqual([]);
    expect(result.stats.legacyConnectors).toBe(0);
  });

  // #645 step 2: the shapes main's legacy builder used to take (#640 r18) are built from the model, one level per flight and
  // landing, and a walker reaches and steps past both of their exits.
  it.each(unsupportedCases)("builds $name from the walkable model, with both exits clear", ({ name, waypoints }) => {
    for (const tier of ["high", "low"] as const) {
      const result = buildConnectors(stairThrough(waypoints), () => true, flat, tier);
      expect(result.stats.connectorsSkippedByReason.unsupported_shape).toBe(0);
      expect(result.stats.legacyConnectors).toBe(0);
      expect(result.root.children.length).toBeGreaterThan(0);
      expect(result.pathByEdge.has("turn")).toBe(true);
      for (const [end, prev] of [[0, 1], [waypoints.length - 1, waypoints.length - 2]] as const) {
        const [ex, ey, ez] = waypoints[end]!, [px, , pz] = waypoints[prev]!;
        const length = Math.hypot(ex - px, ez - pz), ux = (ex - px) / length, uz = (ez - pz) / length;
        for (let s = -0.6; s <= 0.6 + 1e-9; s += 0.05) {
          const x = ex + ux * s, z = ez + uz * s;
          const resolved = resolveWalls(x, z, 0.3, ey, 1.7, result.wallSegments);
          expect(Math.hypot(resolved.x - x, resolved.z - z), `${name} ${tier} end=${end} s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.05);
        }
      }
    }
  });

  // #710 review: each connector is its own model, so two flights 1.7 m apart keep the walls that face each other.
  it("keeps the facing side walls of two independent flights side by side", () => {
    const geometry = (y: number) => [{ x: 0, y, z: 0 }, { x: 4, y, z: 2 }];
    const station = createSyntheticBundle([
      syntheticEdge("left", "start", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: geometry(0) }),
      syntheticEdge("right", "a", "upper-2", { mode: "stairs", attributes: { sceneGap: true }, geometry: geometry(1.7) }),
    ]);
    for (const [id, y, h] of [["start", 0, 0], ["upper", 0, 2], ["a", 1.7, 0], ["upper-2", 1.7, 2]] as const) station.nodes.find((n) => n.id === id)!.position = { x: h ? 4 : 0, y, z: h };
    const result = buildConnectors(station, () => true, flat, "high");
    const near = (x: number, z: number) => result.wallSegments.some((w) => {
      const dx = w.bx - w.ax, dz = w.bz - w.az, t = THREE.MathUtils.clamp(((x - w.ax) * dx + (z - w.az) * dz) / (dx * dx + dz * dz), 0, 1);
      return Math.hypot(x - (w.ax + dx * t), z - (w.az + dz * t)) < 0.02;
    });
    // Wall frame z is the bundle's -y: the left flight's far side is z = -0.78, the right flight's near side z = -0.92.
    expect(near(2, -0.78)).toBe(true);
    expect(near(2, -0.92)).toBe(true);
  });

  // #710 review: a spiral of shallow bends is split into levels of at most 90 degrees, so where it meets itself in plan
  // both heights keep their outer wall.
  it("keeps the outer wall of a shallow-bend spiral at both heights where it meets itself in plan", () => {
    const waypoints = flatSpiral(1);
    const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
    expect(result.stats.legacyConnectors).toBe(0);
    const outer = (i: number) => {
      const [ax, , az] = waypoints[i]!, [bx, , bz] = waypoints[i + 1]!, length = Math.hypot(bx - ax, bz - az);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = (bz - az) / length, nz = -(bx - ax) / length;
      // Outward is away from the spiral's centre (0, 2).
      const sign = Math.sign(nx * mx + nz * (mz - 2));
      return [mx + sign * nx * 0.78, mz + sign * nz * 0.78] as const;
    };
    const wallsAt = (x: number, z: number) => result.wallSegments.filter((w) => {
      const dx = w.bx - w.ax, dz = w.bz - w.az, t = THREE.MathUtils.clamp(((x - w.ax) * dx + (z - w.az) * dz) / (dx * dx + dz * dz), 0, 1);
      return Math.hypot(x - (w.ax + dx * t), z - (w.az + dz * t)) < 0.03;
    });
    const [lx, lz] = outer(0), [hx, hz] = outer(waypoints.length - 2);
    expect(wallsAt(lx, lz).some((w) => w.yMin < 0.5), "first leg, low").toBe(true);
    expect(wallsAt(hx, hz).some((w) => w.yMin > 0.6), "last leg, high").toBe(true);
  });

  // #710 review: a level leg before the first climb keeps its side walls unless station floor lies under it.
  it("walls a level approach leg off the floor and leaves it open on the floor", () => {
    const waypoints: [number, number, number][] = [[0, 0, 0], [3, 0, 0], [6, 2, 0]];
    const sideWall = (result: ReturnType<typeof buildConnectors>) => result.wallSegments.some((w) => Math.abs(w.az - w.bz) < 1e-6 && Math.abs(Math.abs(w.az) - 0.78) < 0.02 && Math.min(w.ax, w.bx) < 1.5 && Math.max(w.ax, w.bx) > 1.5);
    expect(sideWall(buildConnectors(stairThrough(waypoints), () => true, { hasFloor: () => false, nearMesh: () => false }, "high"))).toBe(true);
    expect(sideWall(buildConnectors(stairThrough(waypoints), () => true, { hasFloor: (p) => p.z < 1e-6, nearMesh: () => false }, "high"))).toBe(false);
    // Floor missing over 0.3 m between the leg's ends and middle: the walls stay.
    expect(sideWall(buildConnectors(stairThrough(waypoints), () => true, { hasFloor: (p) => p.z < 1e-6 && !(p.x > 1.1 && p.x < 1.4), nearMesh: () => false }, "high"))).toBe(true);
  });

  it("keeps the landing at a bend where a level floor-backed approach meets the flight", () => {
    const waypoints: [number, number, number][] = [[0, 0, 0], [3, 0, 0], [6, 2, 3]];
    const result = buildConnectors(stairThrough(waypoints), () => true, { hasFloor: () => true, nearMesh: () => false }, "high");
    const path = result.pathByEdge.get("turn")!;
    const dir = new THREE.Vector2(1, 1).normalize();
    const landing = new THREE.Vector3(3 + dir.x * 0.75, 0, dir.y * 0.75);
    expect(path.some((p) => Math.hypot(p.x - landing.x, p.z - landing.z) < 0.02 && Math.abs(p.y - landing.y) < 0.02), JSON.stringify(path)).toBe(true);
  });

  // #710 review: a landing's opening stubs follow its flight through a shallow bend without leaving a wedge for a guard.
  it("leaves no guard in a flight that bends shallowly next to its landing", () => {
    const waypoints: [number, number, number][] = [[0, 0, 0], [4, 2, 0], [4.7, 2.5, -0.7], [6.45, 4, -4.3]];
    const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
    expect(result.stats.legacyConnectors).toBe(0);
    const r = resolveWalls(4.7, -0.7, 0.3, 2.5, 1.7, result.wallSegments);
    expect(Math.hypot(r.x - 4.7, r.z + 0.7)).toBeLessThanOrEqual(0.05);
  });

  // #710 review: two turns on one flat landing, with a shallow bend between them, make one landing.
  it("keeps the walkway clear on a flat landing with a shallow bend between its turns", () => {
    const waypoints: [number, number, number][] = [[0, 0, 0], [4, 2, 0], [4, 2, -0.4], [4.05, 2, -0.8], [8, 4, -0.8]];
    const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
    expect(result.stats.legacyConnectors).toBe(0);
    const path = result.pathByEdge.get("turn")!, cumulative = cumulativeLengths(path), total = cumulative.at(-1)!;
    for (let s = 0; s <= total; s += 0.05) {
      const p = samplePolyline(path, cumulative, s), r = resolveWalls(p.x, p.z, 0.3, p.y, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - p.x, r.z - p.z), `s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.05);
    }
  });

  // #710 review: two stairs meeting at a node attach there, so neither's walls stand across the other's exit.
  it("lets a walker turn from one stair onto another that shares its top node", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [4, 2, 0]]), b = g([[4, 2, 0], [4, 4, 4]]);
    const station = createSyntheticBundle([
      syntheticEdge("first", "start", "a", { mode: "stairs", attributes: { sceneGap: true, width: { m: 1 } } as unknown as Edge["attributes"], geometry: a }),
      syntheticEdge("second", "a", "upper", { mode: "stairs", attributes: { sceneGap: true, width: { m: 1 } } as unknown as Edge["attributes"], geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["upper", b[1]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    // With station floor at the junction, and without it (the builder adds endpoint pads there).
    for (const scope of [flat, { hasFloor: () => false, nearMesh: () => false }]) {
    const result = buildConnectors(station, () => true, scope, "high");
    expect(result.stats.legacyConnectors).toBe(0);
    for (const [x, z] of [[3.45, 0], [3.5, 0], [3.7, 0], [4, 0], [4, 0.3]] as const) {
      const r = resolveWalls(x, z, 0.3, 1.725, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - x, r.z - z), `(${x}, ${z})`).toBeLessThanOrEqual(0.05);
    }
    }
  });

  it("leaves a walk approach clear at a shared stair node", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const stair = g([[0, 0, 0], [4, 2, 0]]), walk = g([[0, 0, -3], [0, 0, 0]]);
    const station = createSyntheticBundle([
      syntheticEdge("stair", "a", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: stair }),
      syntheticEdge("walk", "start", "a", { mode: "walk", geometry: walk }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["a", stair[0]!], ["upper", stair[1]!], ["start", walk[0]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    for (let z = -1.2; z <= 0; z += 0.1) {
      const r = resolveWalls(0, z, 0.3, 0, 1.7, result.wallSegments);
      expect(Math.hypot(r.x, r.z - z), `z=${z.toFixed(1)}`).toBeLessThanOrEqual(0.05);
    }
  });

  it("leaves a shallow walk approach clear along a stair's level run", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const slope = Math.tan((15 * Math.PI) / 180);
    const stair = g([[0, 0, 0], [4, 0, 0], [8, 2, 0]]), walk = g([[0, 0, 0], [6, 0, 6 * slope]]);
    const station = createSyntheticBundle([
      syntheticEdge("stair", "a", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: stair }),
      syntheticEdge("walk", "a", "start", { mode: "walk", geometry: walk }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["a", stair[0]!], ["upper", stair[2]!], ["start", walk[1]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    for (let x = 0; x <= 3.8; x += 0.1) {
      const z = x * slope, r = resolveWalls(x, z, 0.3, 0, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - x, r.z - z), `x=${x.toFixed(1)}`).toBeLessThanOrEqual(0.05);
    }
  });

  // #710 review: at a junction of a narrow stair and a wide one, the opening reaches the wide one's side wall.
  it("lets a walker from a narrow stair onto a wide one that shares its node", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[-6, -2, 0], [-2.5, 0, 0], [0, 0, 0]]), b = g([[0, 0, 0], [0, 2, 4]]);
    const station = createSyntheticBundle([
      syntheticEdge("first", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("second", "a", "upper", { mode: "stairs", attributes: { sceneGap: true, width: { m: 4 } } as unknown as Edge["attributes"], geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a.at(-1)!], ["upper", b[1]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, { hasFloor: (p) => p.z > -1e-6 && p.x > -2.6, nearMesh: () => false }, "high");
    for (let x = -2.5; x <= -0.5; x += 0.1) {
      const r = resolveWalls(x, 0, 0.3, 0, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - x, r.z), `x=${x.toFixed(1)}`).toBeLessThanOrEqual(0.05);
    }
  });

  // #710 review: two flights converging on one node at 30 degrees leave the incoming route clear.
  it("lets a walker up a flight that meets another at 30 degrees on its top node", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [4, 2, 0]]), b = g([[4 - 2 * Math.sqrt(3), 0, 2], [4, 2, 0]]);
    const station = createSyntheticBundle([
      syntheticEdge("first", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("second", "b", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["b", b[0]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, flat, "high");
    for (let x = 0.5; x <= 4; x += 0.1) {
      const r = resolveWalls(x, 0, 0.3, x / 2, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - x, r.z), `x=${x.toFixed(1)}`).toBeLessThanOrEqual(0.05);
    }
  });

  // #710 review: two stairs leaving one node almost together but at different pitches part in height long before plan.
  it("keeps the guard of the steeper of two stairs that leave one node together at different pitches", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [6, 3, 0]]), b = g([[0, 0, 0], [6, 1.5, 1.2]]);
    const station = createSyntheticBundle([
      syntheticEdge("steep", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("shallow", "start", "b", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["b", b[1]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    // 5 m out the steep flight is 2.5 m up and the shallow one about 1.2 m: its side toward the shallow one keeps a guard.
    // Nearer, 2 m out, they are already 0.5 m apart, more than a step: the guard stands there too.
    for (const x of [5, 2]) {
      const r = resolveWalls(x, 0.6, 0.3, x / 2, 1.7, result.wallSegments);
      expect(r.z, `x=${x}`).toBeLessThanOrEqual(0.75 + 0.03 - 0.3 + 0.01);
    }
  });

  // #710 review: a steep flight keeps its guard even inside the usual junction reach beside a level approach.
  it("keeps a steep stair's guard beside a level approach inside the junction reach", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [6, 4.2, 0]]), b = g([[0, 0, 0], [3, 0, 0.6], [6, 2, 1.2]]);
    const station = createSyntheticBundle([
      syntheticEdge("steep", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("shallow", "start", "b", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["b", b.at(-1)!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    for (const x of [1.2, 1.0, 1.5]) {
      const r = resolveWalls(x, 0.6, 0.3, 0.7 * x, 1.7, result.wallSegments);
      expect(r.z, `x=${x}`).toBeLessThanOrEqual(0.75 + 0.03 - 0.3 + 0.01);
    }
  });

  // #710 review: level approaches do not let later flights with different pitches erase the lower flight's guard.
  it("keeps the lower stair's guard when shared level approaches lead to different pitches", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const angle = Math.PI / 18, c = Math.cos(angle), s = Math.sin(angle);
    const a = g([[0, 0, 0], [0.5, 0, 0], [8.5, 2.4, 0]]), b = g([[0, 0, 0], [0.5 * c, 0, 0.5 * s], [8.5 * c, 5.2, 8.5 * s]]);
    const station = createSyntheticBundle([
      syntheticEdge("lower", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("upper", "start", "b", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a.at(-1)!], ["b", b.at(-1)!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    expect(result.stats.legacyConnectors).toBe(0);
    for (const x of [5, 6, 7]) {
      const r = resolveWalls(x, 0.6, 0.3, 0.3 * (x - 0.5), 1.7, result.wallSegments);
      expect(r.z, `x=${x}`).toBeLessThanOrEqual(0.75 + 0.03 - 0.3 + 0.01);
    }
  });

  // #710 review: two flights meeting end to end at a shared node keep both side guards through the node.
  it("keeps the side guards of two flights that meet end to end", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [4, 2, 0]]), b = g([[4, 2, 0], [8, 4, 0]]);
    const station = createSyntheticBundle([
      syntheticEdge("first", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("second", "a", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["upper", b[1]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    for (const x of [3, 3.6, 4, 4.4, 5]) for (const side of [1, -1]) {
      const r = resolveWalls(x, side * 0.6, 0.3, x / 2, 1.7, result.wallSegments);
      expect(Math.abs(r.z), `x=${x} side=${side}`).toBeLessThanOrEqual(0.75 + 0.03 - 0.3 + 0.01);
    }
  });

  // #710 review: a junction opens only over the other stair's real footprint, not past its short first leg.
  it("keeps a wide stair's guard beside a narrow stair whose first leg is short", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [6, 3, 0]]), b = g([[6, 3, 0], [6, 3, 0.4], [10, 5, 0.4]]);
    const station = createSyntheticBundle([
      syntheticEdge("first", "start", "a", { mode: "stairs", attributes: { sceneGap: true, width: { m: 4 } } as unknown as Edge["attributes"], geometry: a }),
      syntheticEdge("second", "a", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["upper", b.at(-1)!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    const r = resolveWalls(5.6, 1.85, 0.3, 2.8, 1.7, result.wallSegments);
    expect(Math.hypot(r.x - 5.6, r.z - 1.85)).toBeGreaterThan(0.05);
  });

  // #710 review: only the level of the other stair that meets the node opens a junction; one passing overhead does not.
  it("keeps a stair's guard under another stair's later flight that passes overhead", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [6, 3, 0]]), b = g([[6, 3, 0], [6, 5, 4], [2, 7, 4], [2, 9, 0], [8, 12, 0]]);
    const station = createSyntheticBundle([
      syntheticEdge("first", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("second", "a", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["upper", b.at(-1)!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, flat, "high");
    const r = resolveWalls(5, -0.85, 0.3, 2.5, 1.7, result.wallSegments);
    expect(Math.hypot(r.x - 5, r.z + 0.85)).toBeGreaterThan(0.05);
  });

  // #710 review: a junction still opens where a floor-backed level leg at the stair's end is trimmed off.
  it("opens a junction behind a trimmed level leg at the shared node", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [4, 2, 0], [4.1, 2, 0]]), b = g([[4.1, 2, 0], [4.1, 4, 4]]);
    const station = createSyntheticBundle([
      syntheticEdge("first", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("second", "a", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a.at(-1)!], ["upper", b[1]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, flat, "high");
    const r = resolveWalls(4.1, 0.78, 0.3, 2.39, 1.7, result.wallSegments);
    expect(Math.hypot(r.x - 4.1, r.z - 0.78)).toBeLessThanOrEqual(0.05);
  });

  // #710 review: a connector skipped as too short opens no junction in the one it meets.
  it("keeps a stair's guards where a skipped short connector meets it", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [4, 2, 0]]), b = g([[4, 2, 0], [4, 5, 0.2]]);
    const station = createSyntheticBundle([
      syntheticEdge("first", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("second", "a", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["upper", b[1]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, flat, "high");
    const r = resolveWalls(3.6, 0.7, 0.3, 1.8, 1.7, result.wallSegments);
    expect(Math.hypot(r.x - 3.6, r.z - 0.7)).toBeGreaterThan(0.05);
  });

  // #710 review: a junction opens only where the other stair is; the incoming flight keeps its outer guard before the landing.
  it("keeps a stair's outer guard short of a junction with another stair", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    const a = g([[0, 0, 0], [4, 2, 0]]), b = g([[4, 2, 0], [4, 4, 4]]);
    const station = createSyntheticBundle([
      syntheticEdge("first", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("second", "a", "upper", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["upper", b[1]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const landing = { hasFloor: (p: { x: number; y: number; z: number }) => (p.x >= 3.25 && p.x <= 4.75 && p.y >= -0.75 && p.y <= 0.75) || p.z < 1e-6, nearMesh: () => false };
    const result = buildConnectors(station, () => true, landing, "high");
    const r = resolveWalls(3, -0.7, 0.3, 1.5, 1.7, result.wallSegments);
    expect(Math.hypot(r.x - 3, r.z + 0.7)).toBeGreaterThan(0.05);
  });

  // #688: the junction opening follows the drawn walking surface. Both flights climb at 0.55 m per plan metre, so their
  // straight polylines are the same height all the way; their drawn surfaces are not: 7.5 m out the long one's treads
  // are 0.56 m above the short one's, because each flight climbs between its mid-flight landings and the landings sit at
  // different plan positions. A walker must not step across that drop.
  it("keeps a guard where mid-flight landings part one flight's drawn surface from another's", () => {
    const g = (pts: [number, number, number][]) => pts.map(([x, h, z]) => ({ x, y: -z, z: h }));
    // Two flights leave one node 10 degrees apart: the junction reach is 2 * half / sin(10 degrees), about 9 m.
    const a = g([[0, 0, 0], [10.5, 5.78, 0]]), b = g([[0, 0, 0], [15.7567, 8.8, 2.7784]]);
    const station = createSyntheticBundle([
      syntheticEdge("long", "start", "a", { mode: "stairs", attributes: { sceneGap: true }, geometry: a }),
      syntheticEdge("second", "start", "b", { mode: "stairs", attributes: { sceneGap: true }, geometry: b }),
    ] as Parameters<typeof createSyntheticBundle>[0]);
    for (const [id, p] of [["start", a[0]!], ["a", a[1]!], ["b", b[1]!]] as const) station.nodes.find((n) => n.id === id)!.position = { ...p };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    expect(result.stats.legacyConnectors).toBe(0);
    // 7.5 m out, the long flight's drawn surface is at 3.92 m and the other's at 4.47 m; both polylines are at 4.13 m.
    const r = resolveWalls(7.5, 0.65, 0.3, 4.125, 1.7, result.wallSegments);
    expect(Math.hypot(r.x - 7.5, r.z - 0.65)).toBeGreaterThan(0.05);
  });

  // #710 review: two flights of one stair side by side, a 0.2 m empty gap apart, keep the guards on their facing sides.
  it.each([[1.7, 0.85], [1.6, 0.8], [1.55, 0.775]])("keeps the facing guards of two flights of one stair across a narrow empty gap, %f m apart", (apart, mid) => {
    const waypoints: [number, number, number][] = [[0, 0, 0], [4, 0.4, 0], [4, 0.4, apart], [0, 0.8, apart]];
    const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
    expect(result.stats.legacyConnectors).toBe(0);
    // Where the two flights come within a step of each other's height (x from about 2.3 m to the landing), a wall still
    // lines the gap on both flights' facing sides.
    for (const x of [2.4, 2.6, 2.8, 3.0]) for (const [z0, z1] of [[mid - 0.15, mid], [mid, mid + 0.15]] as const) {
      const lined = result.wallSegments.some((w) => Math.min(w.ax, w.bx) <= x && Math.max(w.ax, w.bx) >= x
        && Math.min(w.az, w.bz) >= z0 && Math.max(w.az, w.bz) <= z1);
      expect(lined, `x=${x} z=${z0}..${z1}`).toBe(true);
    }
  });

  // #710 review: 5 cm apart, the two 3 cm footprint pads overlap; padding is no floor, so the guards stay and hold the body.
  it("keeps a walker on the lower flight when the two flights are only 5 cm apart", () => {
    const result = buildConnectors(stairThrough([[0, 0, 0], [4, 0.4, 0], [4, 0.4, 1.55], [0, 0.8, 1.55]]), () => true, flat, "high");
    const r = resolveWalls(2.6, 0.7, 0.3, 0.26, 1.7, result.wallSegments);
    expect(r.z).toBeLessThanOrEqual(0.75 + 0.03 - 0.3 + 0.01);
  });

  // #710 review: on a curve of long legs the opening still covers the whole of the split's disc.
  it("keeps the walkway clear across a soft split on a curved stair with long legs", () => {
    const waypoints = Array.from({ length: 9 }, (_v, i): [number, number, number] => [2.3 * Math.sin(i * 19 * Math.PI / 180), 0.35 * i, 2.3 * (1 - Math.cos(i * 19 * Math.PI / 180))]);
    const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
    expect(result.stats.legacyConnectors).toBe(0);
    const path = result.pathByEdge.get("turn")!, cumulative = cumulativeLengths(path), total = cumulative.at(-1)!;
    for (const offset of [-0.4, 0, 0.4]) for (let s = 0; s <= total; s += 0.05) {
      const p = samplePolyline(path, cumulative, s), q = samplePolyline(path, cumulative, Math.min(total, s + 0.01));
      const len = Math.hypot(q.x - p.x, q.z - p.z) || 1, x = p.x - (q.z - p.z) / len * offset, z = p.z + (q.x - p.x) / len * offset;
      const r = resolveWalls(x, z, 0.3, p.y, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - x, r.z - z), `offset=${offset} s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.05);
    }
  });

  // #710 review: a walker off centre passes the shallow bend next to a landing.
  it("lets a walker 0.4 m off centre past a shallow bend next to its landing", () => {
    const waypoints: [number, number, number][] = [[0, 0, 0], [4, 2, 0], [4.7, 2.5, -0.7], [6.45, 4, -4.3]];
    const result = buildConnectors(stairThrough(waypoints), () => true, flat, "high");
    const path = result.pathByEdge.get("turn")!, cumulative = cumulativeLengths(path), total = cumulative.at(-1)!;
    const bendS = cumulative[path.findIndex((p) => Math.hypot(p.x - 4.7, p.y - 2.5, p.z + 0.7) < 1e-6)]!;
    for (const offset of [-0.4, 0.4]) for (let s = bendS - 1; s <= Math.min(total, bendS + 1); s += 0.05) {
      const p = samplePolyline(path, cumulative, s), q = samplePolyline(path, cumulative, Math.min(total, s + 0.01));
      const len = Math.hypot(q.x - p.x, q.z - p.z) || 1, x = p.x - (q.z - p.z) / len * offset, z = p.z + (q.x - p.x) / len * offset;
      const r = resolveWalls(x, z, 0.3, p.y, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - x, r.z - z), `offset=${offset} s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.05);
    }
  });

  // #710 review: where a curved stair splits into levels, each level's opening reaches as far as the split's joint disc.
  it.each([1.5, 2])("keeps the walkway clear across a soft split on a curved stair with short legs, %f m wide", (width) => {
    const waypoints = Array.from({ length: 10 }, (_v, i): [number, number, number] => [2 * Math.sin(i * Math.PI / 12), 0.3 * i, 2 * (1 - Math.cos(i * Math.PI / 12))]);
    const stair = stairThrough(waypoints);
    stair.edges[0]!.attributes = { ...stair.edges[0]!.attributes, width: { m: width } } as unknown as Edge["attributes"];
    const result = buildConnectors(stair, () => true, flat, "high");
    expect(result.stats.legacyConnectors).toBe(0);
    const path = result.pathByEdge.get("turn")!, cumulative = cumulativeLengths(path), total = cumulative.at(-1)!;
    for (let s = 0; s <= total; s += 0.05) {
      const p = samplePolyline(path, cumulative, s), r = resolveWalls(p.x, p.z, 0.3, p.y, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - p.x, r.z - p.z), `s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.05);
    }
  });

  // #645 step 2b (#648): a lift is a 2.2 m shaft, walled but for a 0.9 m door toward each stop's hall, and the ride goes
  // straight up the shaft centre, never along the slanted graph line through the landing pads.
  function liftStation(extra: Edge[] = []) {
    const station = createSyntheticBundle([
      syntheticEdge("lift", "start", "upper", { mode: "elevator", attributes: { sceneGap: true } }),
      syntheticEdge("hall-low", "start", "a", { mode: "walk" }),
      syntheticEdge("hall-high", "upper", "upper-2", { mode: "walk" }),
      ...extra,
    ]);
    station.nodes.find((n) => n.id === "upper")!.position = { x: 0.47, y: 0, z: 4 };
    return station;
  }
  it("builds a lift shaft walled but for its doors, with a vertical ride at the shaft centre", () => {
    const result = buildConnectors(liftStation(), () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    expect(result.stats.connectors.elevator).toBe(1);
    const ride = result.pathByEdge.get("lift")!;
    expect(ride.length).toBe(4);
    expect(ride[1]!.x).toBeCloseTo(0.235); expect(ride[2]!.x).toBeCloseTo(0.235);
    expect(ride[1]!.z).toBeCloseTo(ride[2]!.z); expect(ride[2]!.y - ride[1]!.y).toBeCloseTo(4);
    const pushed = (x: number, y: number) => { const r = resolveWalls(x, 0, 0.3, y, 1.7, result.wallSegments); return Math.hypot(r.x - x, r.z); };
    for (const y of [0, 4]) {
      // Out through the door (+x, toward the hall) is open; out through the back face (-x) is walled.
      for (let x = 0.235; x <= 2.2; x += 0.05) expect(pushed(x, y), `door y=${y} x=${x.toFixed(2)}`).toBeLessThanOrEqual(0.05);
      let stopped = false;
      for (let x = 0.235; x >= -1.6 && !stopped; x -= 0.05) if (pushed(x, y) > 0.05) stopped = true;
      expect(stopped, `back face y=${y}`).toBe(true);
    }
  });

  it("opens a lift's door where its hall edge leaves the shaft, off the face centre", () => {
    const station = liftStation();
    station.nodes.find((n) => n.id === "a")!.position = { x: 3, y: 0.9, z: 0 };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    // Walk the hall edge from the car node (0, 0) out to (3, 0.9) in bundle axes; the wall frame's z is the bundle's -y.
    for (let k = 0; k <= 60; k++) {
      const x = 3 * k / 60, z = -0.9 * k / 60, r = resolveWalls(x, z, 0.3, 0, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - x, r.z - z), `k=${k}`).toBeLessThanOrEqual(0.05);
    }
  });

  it("opens lift doors at the first shaft exit of a bent hall in either edge direction", () => {
    for (const bendInside of [false, true]) for (const reverse of [false, true]) {
      const station = liftStation();
      station.nodes.find((n) => n.id === "start")!.position = { x: 0, y: 0, z: 0 };
      station.nodes.find((n) => n.id === "upper")!.position = { x: 0, y: 0, z: 4 };
      station.nodes.find((n) => n.id === "a")!.position = { x: 3, y: 5, z: 0 };
      const line = [{ x: 0, y: 0, z: 0 }, ...(bendInside ? [{ x: 0.5, y: 0.4, z: 0 }] : []), { x: 3, y: bendInside ? 0.4 : 0, z: 0 }, { x: 3, y: 5, z: 0 }];
      const hall = station.edges.find((e) => e.id === "hall-low")!;
      hall.geometry = reverse ? [...line].reverse() : line;
      if (reverse) [hall.from, hall.to] = [hall.to, hall.from];
      const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
      expect(result.stats.connectors.elevator).toBe(1);
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]!, b = line[i]!, steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05);
        for (let k = 0; k <= steps; k++) {
          const x = a.x + (b.x - a.x) * k / steps, z = -(a.y + (b.y - a.y) * k / steps);
          const r = resolveWalls(x, z, 0.3, 0, 1.7, result.wallSegments);
          expect(Math.hypot(r.x - x, r.z - z), `bendInside=${bendInside} reverse=${reverse} leg=${i} k=${k}`).toBeLessThanOrEqual(0.01);
        }
      }
    }
  });

  it("ignores a modelled lower lift ride when choosing the shared stop's hall door", () => {
    for (const reverseOrder of [false, true]) {
      const station = liftStation([syntheticEdge("modelled-lower", "b", "start", { mode: "elevator" })]);
      station.nodes.find((n) => n.id === "start")!.position = { x: 0, y: 0, z: 0 };
      station.nodes.find((n) => n.id === "upper")!.position = { x: 0, y: 0, z: 4 };
      station.nodes.find((n) => n.id === "b")!.position = { x: 0, y: -0.2, z: -4 };
      station.nodes.find((n) => n.id === "a")!.position = { x: 3, y: 0, z: 0 };
      station.edges.unshift(station.edges.pop()!);
      if (reverseOrder) station.edges.reverse();
      const result = buildConnectors(station, () => true, { hasFloor: () => true, nearMesh: () => true }, "high");
      expect(result.stats.connectors.elevator).toBe(1);
      expect(result.pathByEdge.has("modelled-lower")).toBe(false);
      for (let k = 0; k <= 60; k++) {
        const x = 3 * k / 60, r = resolveWalls(x, 0, 0.3, 0, 1.7, result.wallSegments);
        expect(Math.hypot(r.x - x, r.z), `reverseOrder=${reverseOrder} k=${k}`).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it("chooses the lowest hall edge id independently of bundle order when a stop has several halls", () => {
    for (const reverseOrder of [false, true]) {
      const station = liftStation([syntheticEdge("hall-a-rise", "start", "b", { mode: "walk" }), syntheticEdge("hall-z", "start", "goal", { mode: "walk" })]);
      station.nodes.find((n) => n.id === "start")!.position = { x: 0, y: 0, z: 0 };
      station.nodes.find((n) => n.id === "upper")!.position = { x: 0, y: 0, z: 4 };
      station.nodes.find((n) => n.id === "a")!.position = { x: 3, y: 0, z: 0 };
      station.nodes.find((n) => n.id === "goal")!.position = { x: 0, y: 3, z: 0 };
      station.nodes.find((n) => n.id === "b")!.position = { x: 0, y: 3, z: 4 };
      station.edges.unshift(station.edges.pop()!);
      if (reverseOrder) station.edges.reverse();
      const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
      for (let k = 0; k <= 60; k++) {
        const x = 3 * k / 60, r = resolveWalls(x, 0, 0.3, 0, 1.7, result.wallSegments);
        expect(Math.hypot(r.x - x, r.z), `reverseOrder=${reverseOrder} k=${k}`).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it("follows the walking hall beyond a same-level lift-labelled landing stub", () => {
    for (const reverseOrder of [false, true]) {
      const station = liftStation([syntheticEdge("landing-stub", "start", "a", { mode: "elevator" }), syntheticEdge("hall-after-stub", "a", "goal", { mode: "walk" })]);
      station.edges = station.edges.filter((e) => e.id !== "hall-low");
      station.nodes.find((n) => n.id === "start")!.position = { x: 0, y: 0, z: 0 };
      station.nodes.find((n) => n.id === "upper")!.position = { x: 0, y: 0, z: 4 };
      station.nodes.find((n) => n.id === "a")!.position = { x: 3, y: 0.9, z: 0 };
      station.nodes.find((n) => n.id === "goal")!.position = { x: 3, y: 5, z: 0 };
      if (reverseOrder) station.edges.reverse();
      const result = buildConnectors(station, () => true, { hasFloor: () => true, nearMesh: () => true }, "high");
      expect(result.stats.connectors.elevator).toBe(1);
      expect(result.pathByEdge.has("landing-stub")).toBe(false);
      for (let k = 0; k <= 60; k++) {
        const x = 3 * k / 60, z = -0.9 * k / 60, r = resolveWalls(x, z, 0.3, 0, 1.7, result.wallSegments);
        expect(Math.hypot(r.x - x, r.z - z), `reverseOrder=${reverseOrder} k=${k}`).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it("opens the west door for a gently sloped hall whose shaft crossing is near the stop height", () => {
    for (const rise of [0.6, -0.6]) for (const reverse of [false, true]) {
      const station = liftStation();
      station.nodes.find((n) => n.id === "start")!.position = { x: 0, y: 0, z: 0 };
      station.nodes.find((n) => n.id === "upper")!.position = { x: 0, y: 0, z: 4 };
      station.nodes.find((n) => n.id === "a")!.position = { x: -12, y: 0, z: rise };
      const hall = station.edges.find((e) => e.id === "hall-low")!;
      if (reverse) [hall.from, hall.to] = [hall.to, hall.from];
      const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
      for (let k = 0; k <= 240; k++) {
        const x = -12 * k / 240, y = rise * k / 240, r = resolveWalls(x, 0, 0.3, y, 1.7, result.wallSegments);
        expect(Math.hypot(r.x - x, r.z), `rise=${rise} reverse=${reverse} k=${k}`).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it("keeps shaft collision walls continuous between widely spaced stops and opens only the stop doors", () => {
    const station = liftStation();
    station.nodes.find((n) => n.id === "start")!.position = { x: 0, y: 0, z: 0 };
    station.nodes.find((n) => n.id === "upper")!.position = { x: 0, y: 0, z: 10 };
    station.nodes.find((n) => n.id === "upper-2")!.position = { x: 3, y: 0, z: 10 };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const r = resolveWalls(dx!, dz!, 0.3, 5, 1.7, result.wallSegments);
      expect(Math.hypot(r.x - dx!, r.z - dz!), `mid-shaft face ${dx},${dz}`).toBeGreaterThan(0.1);
      const ray = new THREE.Raycaster(new THREE.Vector3(0, 5.8, 0), new THREE.Vector3(dx!, 0, dz!), 0, 2);
      expect(ray.intersectObjects(result.colliders).length, `collider mesh face ${dx},${dz}`).toBeGreaterThan(0);
    }
    for (const y of [0, 10]) {
      for (let k = 0; k <= 44; k++) {
        const x = 2.2 * k / 44, r = resolveWalls(x, 0, 0.3, y, 1.7, result.wallSegments);
        expect(Math.hypot(r.x - x, r.z), `door y=${y} k=${k}`).toBeLessThanOrEqual(0.01);
      }
      const ray = new THREE.Raycaster(new THREE.Vector3(0, y + 0.8, 0), new THREE.Vector3(1, 0, 0), 0, 2);
      expect(ray.intersectObjects(result.colliders).length, `door collider mesh y=${y}`).toBe(0);
    }
  });

  it("matches low-tier shaft wall visuals to collision around every face and door band", () => {
    const normals = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
    for (let lowerFace = 0; lowerFace < 4; lowerFace++) {
      const upperFace = (lowerFace + 1) % 4, station = liftStation();
      station.nodes.find((n) => n.id === "start")!.position = { x: 0, y: 0, z: 0 };
      station.nodes.find((n) => n.id === "upper")!.position = { x: 0, y: 0, z: 10 };
      for (const [id, face, z, side] of [["a", lowerFace, 0, 1], ["upper-2", upperFace, 10, -1]] as const) {
        const [nx, nz] = normals[face]!;
        station.nodes.find((n) => n.id === id)!.position = { x: 3 * nx - 0.6 * side * nz, y: -3 * nz - 0.6 * side * nx, z };
      }
      const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "low");
      const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      // Compare the shaft wall panels, independently of decorative frames, rings and the car.
      const visuals = buildElevator(new THREE.Vector3(), [{ y: 0, face: lowerFace, offset: 0.22 }, { y: 10, face: upperFace, offset: -0.22 }], "low")
        .filter((part) => part.material === "escTruss").map((part) => {
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute("position", new THREE.Float32BufferAttribute(part.position, 3));
          return new THREE.Mesh(geometry, material);
        });
      for (const mesh of [...visuals, ...result.colliders]) mesh.updateMatrixWorld(true);
      for (let face = 0; face < 4; face++) for (const u of [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9]) {
        const [nx, nz] = normals[face]!;
        for (const y of [0.8, 2.15, 2.4, 2.65, 5, 9.89, 10.8, 12.4, 12.59, -0.11]) {
          const ray = new THREE.Raycaster(new THREE.Vector3(nx * 1.4 - nz * u, y, nz * 1.4 + nx * u), new THREE.Vector3(-nx, 0, -nz), 0, 0.6);
          const visible = ray.intersectObjects(visuals).length > 0;
          const blocked = ray.intersectObjects(result.colliders).length > 0;
          expect(visible, `doors=${lowerFace}/${upperFace} face=${face} u=${u} y=${y}`).toBe(blocked);
        }
      }
      for (const mesh of visuals) mesh.geometry.dispose();
      material.dispose();
    }
  });

  it("puts lift edges whose cars share a footprint in one shaft and leaves a same-floor car stub alone", () => {
    const station = liftStation([syntheticEdge("lift-2", "b", "upper-2", { mode: "elevator", attributes: { sceneGap: true } }), syntheticEdge("stub", "start", "goal", { mode: "elevator", attributes: { sceneGap: true } })]);
    station.nodes.find((n) => n.id === "b")!.position = { x: 0.3, y: 0.4, z: 0 };
    station.nodes.find((n) => n.id === "upper-2")!.position = { x: 0.2, y: -0.3, z: 4 };
    const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    expect(result.stats.connectors.elevator).toBe(2);
    expect(result.pathByEdge.has("stub")).toBe(false);
    const a = result.pathByEdge.get("lift")!, b = result.pathByEdge.get("lift-2")!;
    expect(a[1]!.x).toBeCloseTo(b[1]!.x); expect(a[1]!.z).toBeCloseTo(b[1]!.z);
  });

  it("finds the shared shaft for a route using its second elevator edge", () => {
    const station = liftStation([syntheticEdge("lift-2", "b", "upper-2", { mode: "elevator", attributes: { sceneGap: true } })]);
    station.nodes.find((n) => n.id === "b")!.position = { x: 0.3, y: 0.4, z: 0 };
    station.nodes.find((n) => n.id === "upper-2")!.position = { x: 0.2, y: -0.3, z: 4 };
    const route = createRouter(station).route("b", "upper-2");
    expect(route.ok).toBe(true);
    if (!route.ok) throw new Error(route.reason);
    expect(route.steps.map((step) => step.edgeId)).toEqual(["lift-2"]);
    for (const tier of ["low", "high"] as const) {
      const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, tier);
      const counts = routeGroundCounts([], () => null, route.steps, station, sceneMeshProbe([result.root]), result.pathByEdge);
      expect(counts.verticalWithoutConnector, tier).toBe(0);
    }
  });

  // A generated shaft showed an open void under the rider: one visible deck per shaft, at the actor's stop and under the
  // ride, never a slab per stop. Stops at 0 and 4 m; a centred +x door at the bottom, a -z door 0.22 m off centre on top.
  function deckStation() {
    const station = liftStation();
    station.nodes.find((n) => n.id === "start")!.position = { x: 0, y: 0, z: 0 };
    station.nodes.find((n) => n.id === "upper")!.position = { x: 0, y: 0, z: 4 };
    station.nodes.find((n) => n.id === "a")!.position = { x: 3, y: 0, z: 0 };
    station.nodes.find((n) => n.id === "upper-2")!.position = { x: 0.6, y: 3, z: 4 };
    return station;
  }
  const down = (objects: THREE.Object3D[], x: number, z: number, top: number, bottom: number) =>
    new THREE.Raycaster(new THREE.Vector3(x, top, z), new THREE.Vector3(0, -1, 0), 0, top - bottom).intersectObjects(objects, false);
  // Every upward-facing visible surface over the whole shaft height, clear of the corner posts, car corner drops and luminaire.
  const surfaces = (result: ReturnType<typeof buildConnectors>) => {
    result.root.updateMatrixWorld(true);
    return down(result.root.children, 0.9, 0.9, 8, -2).filter((hit) => hit.face!.normal.y > 0.9).map((hit) => hit.point.y);
  };
  // The car's only upward surfaces: its roof top (2.32 m over the stop) above its one deck, both at height `y`; no slab between.
  const car = (shown: number[], y: number, label: string) => {
    expect(shown, label).toHaveLength(2);
    expect(shown[0]! - y, label).toBeCloseTo(2.32, 4);
    expect(shown[1]! - y, label).toBeCloseTo(0.003, 4);
  };

  it("shows one deck per shaft at the actor's stop and under the vertical ride, never a stack", () => {
    for (const tier of ["high", "low"] as const) {
      const result = buildConnectors(deckStation(), () => true, { hasFloor: () => false, nearMesh: () => false }, tier);
      const decks = result.liftDecks!;
      expect(decks.mesh.count, tier).toBe(1);
      expect(result.stats.liftDecks, tier).toBe(1);
      expect([...result.walkable, ...result.colliders], tier).not.toContain(decks.mesh);
      // At the bottom door the one surface is the deck, flush with the walk-only stop square's top.
      decks.update({ x: 2.5, y: 0, z: 0 });
      const floor = down(result.walkable, 0.9, 0.9, 1, -1)[0]!.point.y;
      expect(floor, tier).toBeCloseTo(0, 6);
      let shown = surfaces(result);
      car(shown, 0, tier);
      expect(shown[1]! - floor, tier).toBeGreaterThanOrEqual(0);
      expect(shown[1]! - floor, tier).toBeLessThanOrEqual(0.005);
      // Riding up the shaft centre, the deck stays under the rider and the roof over them, the only surfaces in the shaft.
      for (let y = 0; y <= 4 + 1e-9; y += 0.25) {
        decks.update({ x: 0, y, z: 0 });
        car(surfaces(result), y, `${tier} y=${y}`);
      }
      // Leaving at the top door, coming back in, and walking far away do not move it.
      const version = decks.mesh.instanceMatrix.version;
      for (const at of [{ x: 0.22, y: 4, z: -1.6 }, { x: 0.1, y: 4, z: -0.5 }, { x: 30, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }]) decks.update(at);
      expect(decks.mesh.instanceMatrix.version, tier).toBe(version);
      car(surfaces(result), 4, tier);
      // Back near the bottom hall, it rests at the bottom stop again.
      decks.update({ x: 2.5, y: 0, z: 0 });
      car(surfaces(result), 0, tier);
    }
  });

  it("frames centred and offset doors over a flush threshold, with no raised sill and an open doorway", () => {
    for (const tier of ["high", "low"] as const) {
      const result = buildConnectors(deckStation(), () => true, { hasFloor: () => false, nearMesh: () => false }, tier);
      result.root.updateMatrixWorld(true);
      for (const { y, at, inward } of [
        { y: 0, at: (s: number) => new THREE.Vector3(1.1, 0, s), inward: new THREE.Vector3(-1, 0, 0) },
        { y: 4, at: (s: number) => new THREE.Vector3(0.22 + s, 0, -1.1), inward: new THREE.Vector3(0, 0, 1) },
      ]) for (let s = -0.4; s <= 0.4 + 1e-9; s += 0.05) {
        const p = at(s), top = down(result.root.children, p.x, p.z, y + 0.9, y - 0.5)[0];
        expect(top, `${tier} y=${y} s=${s.toFixed(2)}`).toBeDefined();
        expect(top!.point.y - y, `${tier} y=${y} s=${s.toFixed(2)}`).toBeGreaterThanOrEqual(-0.01);
        expect(top!.point.y - y, `${tier} y=${y} s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.0045);
        // Nothing visible stands in the doorway between the hall and the shaft centre.
        const origin = p.clone().addScaledVector(inward, -1.4).setY(y + 1);
        const through = new THREE.Raycaster(origin, inward, 0, 1.4 + 1.1 - 0.3).intersectObjects(result.root.children, false);
        expect(through, `${tier} doorway y=${y} s=${s.toFixed(2)}`).toHaveLength(0);
      }
    }
  });

  it("moves the whole open car with its deck, clear of every possible doorway and with no car left parked in the shaft", () => {
    for (const tier of ["high", "low"] as const) {
      // The shaft decoration keeps nothing inside its corner posts' inner faces at any stop: no stationary car or ceiling.
      for (const face of [0, 1, 2, 3]) for (const offset of [0, 0.65, -0.65]) {
        for (const part of buildElevator(new THREE.Vector3(), [{ y: 0, face, offset }, { y: 4, face: (face + 2) % 4, offset: -offset }], tier)) {
          for (let i = 0; i < part.position.length; i += 3) expect(Math.max(Math.abs(part.position[i]!), Math.abs(part.position[i + 2]!)), `${tier} ${part.material} face=${face} offset=${offset}`).toBeGreaterThanOrEqual(1.0);
        }
      }
      const result = buildConnectors(deckStation(), () => true, { hasFloor: () => false, nearMesh: () => false }, tier);
      const decks = result.liftDecks!;
      // One geometry on the shared shell material: deck, roof, luminaire and four corner drops, 12 triangles each.
      expect(Array.isArray(decks.mesh.material), tier).toBe(false);
      expect(result.root.children.some((o) => o !== decks.mesh && (o as THREE.Mesh).material === decks.mesh.material), tier).toBe(true);
      expect(decks.mesh.geometry.getAttribute("position").count / 3, tier).toBe(84);
      for (const y of [0, 1.7, 4]) {
        decks.update({ x: 0, y, z: 0 });
        result.root.updateMatrixWorld(true);
        // Straight through the car on every face, at any door offset, from the deck to the 2.1 m door head: nothing of it.
        for (const [nx, nz] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) for (let u = -1.05; u <= 1.05 + 1e-9; u += 0.15) {
          for (const h of [0.05, 0.6, 1.2, 1.8, 2.1]) {
            const ray = new THREE.Raycaster(new THREE.Vector3(nx * 1.4 - nz * u, y + h, nz * 1.4 + nx * u), new THREE.Vector3(-nx, 0, -nz), 0, 2.8);
            expect(ray.intersectObject(decks.mesh, false), `${tier} y=${y} n=${nx},${nz} u=${u.toFixed(2)} h=${h}`).toHaveLength(0);
          }
          // Its roof travels with it.
          const roof = new THREE.Raycaster(new THREE.Vector3(nx * 1.4 - nz * u * 0.9, y + 2.29, nz * 1.4 + nx * u * 0.9), new THREE.Vector3(-nx, 0, -nz), 0, 2.8);
          expect(roof.intersectObject(decks.mesh, false).length, `${tier} roof y=${y} n=${nx},${nz} u=${u.toFixed(2)}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("puts the call points beside the door inside the shaft corners, and leaves them off the low tier", () => {
    for (const offset of [0, 0.65, -0.65]) {
      const stops = [{ y: 0, face: 0, offset }, { y: 4, face: 0, offset }];
      const points = buildElevator(new THREE.Vector3(), stops, "high").filter((part) => part.material === "tread");
      expect(points, `offset=${offset}`).toHaveLength(4);
      for (const part of points) for (let i = 0; i < part.position.length; i += 3) {
        // Face 0 faces +x: its points sit on the hall side of the glass, and its tangent is the renderer z axis.
        expect(part.position[i]!, `offset=${offset}`).toBeGreaterThan(1.11);
        expect(Math.abs(part.position[i + 2]!), `offset=${offset}`).toBeLessThanOrEqual(1.02);
        const door = -offset;
        expect(Math.abs(-part.position[i + 2]! - door), `offset=${offset}`).toBeGreaterThan(0.56);
      }
      expect(buildElevator(new THREE.Vector3(), stops, "low").some((part) => part.material === "tread"), `offset=${offset}`).toBe(false);
    }
  });

  it("draws every shaft's deck in one instanced batch counted in the triangle stats", () => {
    const station = deckStation();
    const start = station.nodes.find((n) => n.id === "start")!, upper = station.nodes.find((n) => n.id === "upper")!;
    station.nodes.push({ ...start, id: "far-low", position: { x: 40, y: 0, z: 0 } }, { ...upper, id: "far-high", position: { x: 40, y: 0, z: 4 } });
    station.edges.push(syntheticEdge("far-lift", "far-low", "far-high", { mode: "elevator", attributes: { sceneGap: true } }));
    for (const tier of ["high", "low"] as const) {
      const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, tier);
      const decks = result.liftDecks!;
      expect(result.stats.connectors.elevator, tier).toBe(2);
      expect(decks.mesh.count, tier).toBe(2);
      expect(result.root.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh), tier).toEqual([decks.mesh]);
      expect(result.stats.meshes, tier).toBe(result.root.children.length);
      const triangles = result.root.children.reduce((sum, o) => {
        const mesh = o as THREE.Mesh, count = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1;
        return sum + mesh.geometry.getAttribute("position").count / 3 * count;
      }, 0);
      expect(result.stats.triangles, tier).toBe(triangles);
      // A ride in the near shaft leaves the far shaft's deck at its own lowest stop.
      for (const y of [0, 2, 4]) decks.update({ x: 0, y, z: 0 });
      const matrix = new THREE.Matrix4(), at = new THREE.Vector3();
      decks.mesh.getMatrixAt(0, matrix); expect(at.setFromMatrixPosition(matrix).y, tier).toBe(4);
      decks.mesh.getMatrixAt(1, matrix); at.setFromMatrixPosition(matrix);
      expect(at.x, tier).toBe(40); expect(at.y, tier).toBeCloseTo(0, 9); expect(at.z, tier).toBeCloseTo(0, 9);
    }
  });

  it("adds no deck batch or deck stat to a station without generated lifts", () => {
    const result = buildConnectors(bundle, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
    expect(result.liftDecks).toBeNull();
    expect("liftDecks" in result.stats).toBe(false);
    expect(result.root.children.some((o) => (o as THREE.InstancedMesh).isInstancedMesh)).toBe(false);
  });

  // A straight flight is built.
  it("builds a straight stair in both directions", () => {
    for (const direction of [-1, 1]) {
      const result = buildConnectors(stairThrough(mirror([[0, 0, 0], [4, 2, 0]], direction)), () => true, flat, "high");
      expect(result.stats.connectorsSkipped, `direction=${direction}`).toBe(0);
      expect(result.pathByEdge.has("turn")).toBe(true);
    }
  });

});


it.each([
  ["escalator", 2, 3.6],
  ["stairs", 3, 3.6],
] as const)("keeps the drawn %s route on its own connector", (mode, length, height) => {
  const station = { ...bundle, nodes: [bundle.nodes[0]!, { ...bundle.nodes[1]!, position: { x: length, y: 0, z: height } }], edges: [{ ...bundle.edges[0]!, mode, attributes: { sceneGap: true } }] } as StationBundle;
  const result = buildConnectors(station, () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
  result.root.updateMatrixWorld(true);
  const route = { nodeIds: ["a", "b"], steps: [{ edgeId: "e", fromNodeId: "a", toNodeId: "b", fromFloorId: "low", toFloorId: "high", mode, reversed: false }] } as unknown as RouteResult;
  const audit = auditPolyline({ ground: result.walkable, collider: result.colliders, walls: [] }, routePolyline(station, route));
  expect(audit.wallHits).toBe(0);
  expect(audit.offFloor).toBe(0);
  expect(audit.noFloor).toBe(0);
});

it("keeps a nearly level approach with station floor plain, and guards it without floor", () => {
  const waypoints: [number, number, number][] = [[0, 0, 0], [5, 0.117, 0], [8, 2.777, 0]];
  const sideWallAt = (result: ReturnType<typeof buildConnectors>, x: number) => result.wallSegments.some((w) => Math.abs(w.az - w.bz) < 1e-6 && Math.abs(Math.abs(w.az) - 0.78) < 0.02 && Math.min(w.ax, w.bx) < x && Math.max(w.ax, w.bx) > x);
  // Floor under the approach only (altitude below the bend).
  const onFloor = buildConnectors(stairThrough(waypoints), () => true, { hasFloor: (p) => p.z < 0.2, nearMesh: () => false }, "high");
  expect(sideWallAt(onFloor, 2.5)).toBe(false);
  // No side strip or handrail stands on the floor-backed approach.
  const nosing = new THREE.Color("#2a2b2c"), steel = new THREE.Color("#aab2b5");
  const approachBody = onFloor.root.children.flatMap((child) => {
    const mesh = child as THREE.Mesh, ranges = (mesh.userData.edgeRanges ?? []) as { start: number; end: number; edgeId?: string }[];
    const positions = mesh.geometry.getAttribute("position"), colours = mesh.geometry.getAttribute("color");
    mesh.updateMatrixWorld(true);
    const out: THREE.Vector3[] = [];
    for (const range of ranges) if (range.edgeId === "turn") for (let v = range.start; v < range.end; v += 3) {
      const c = [colours.getX(v), colours.getY(v), colours.getZ(v)];
      const near = (target: THREE.Color) => c.every((value, i) => Math.abs(value - [target.r, target.g, target.b][i]!) < 1e-4);
      if (!near(nosing) && !near(steel)) continue;
      const centroid = new THREE.Vector3();
      for (let i = 0; i < 3; i++) centroid.add(new THREE.Vector3(positions.getX(v + i), positions.getY(v + i), positions.getZ(v + i)).applyMatrix4(mesh.matrixWorld));
      centroid.multiplyScalar(1 / 3);
      if (centroid.x > 0.1 && centroid.x < 4.2 && centroid.y < 1.4 && Math.abs(centroid.z) < 1.0) out.push(centroid);
    }
    return out;
  });
  expect(approachBody).toEqual([]);
  // Off the floor the same gentle slope keeps its guard with no station floor under it.
  const offFloor = buildConnectors(stairThrough(waypoints), () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
  expect(sideWallAt(offFloor, 2.5)).toBe(true);
  // A hole in the floor under the approach restores the guard there.
  const holed = buildConnectors(stairThrough(waypoints), () => true, { hasFloor: (p) => p.z < 0.2 && !(p.x > 2.2 && p.x < 2.5), nearMesh: () => false }, "high");
  expect(sideWallAt(holed, 2.5)).toBe(true);
});

it("lets a walker step onto a floor-backed gentle approach from the side and up the first steps", () => {
  const waypoints: [number, number, number][] = [[0, 0, 0], [5, 0.117, 0], [8, 2.777, 0]];
  const result = buildConnectors(stairThrough(waypoints), () => true, { hasFloor: (p) => p.z < 0.2, nearMesh: () => false }, "high");
  // Crossing sideways onto the approach at its middle meets no guard.
  const feet = 0.0585;
  for (let z = -1.6; z <= 1.6; z += 0.1) {
    const r = resolveWalls(2.5, z, 0.3, feet, 1.7, result.wallSegments);
    expect(Math.hypot(r.x - 2.5, r.z - z), `z=${z.toFixed(1)}`).toBeLessThanOrEqual(0.02);
  }
  // The support surface runs from the floor through the approach and the first steps with no gap or step too tall.
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  let previous: number | undefined;
  for (let x = 0.001; x <= 6.4; x += 0.05) {
    ray.ray.origin.set(x, 10, 0);
    const hit = ray.intersectObjects(result.walkable, false)[0];
    expect(hit, `x=${x.toFixed(2)}`).toBeDefined();
    if (previous !== undefined) expect(Math.abs(hit!.point.y - previous), `x=${x.toFixed(2)}`).toBeLessThanOrEqual(0.45);
    previous = hit!.point.y;
  }
  // Climbing the first steps along the centreline stays clear and reaches the top.
  let y = 0.06;
  for (let x = 5.0; x <= 5.8; x += 0.1) {
    y = Math.min(0.117 + (x - 5) * 2.66 / 3, 2.777) + 0.05;
    const r = resolveWalls(x, 0, 0.3, y, 1.7, result.wallSegments);
    expect(Math.hypot(r.x - x, r.z), `x=${x.toFixed(1)}`).toBeLessThanOrEqual(0.02);
  }
});

it("Ikebukuro e_27j: clears the Exit 27 stair approach from the guided path and keeps its flight strips and rails", async () => {
  const { parseStationFiles } = await import("@gteki/schema");
  const { loadScene } = await import("../../../../packages/godot/src/route-clip-audit.ts");
  const { makeGreybox } = await import("../../../../packages/godot/src/navmesh-greybox.ts");
  const read = (name: string) => JSON.parse(readFileSync(`stations/ikebukuro/gteki/${name}.json`, "utf8"));
  const graph = read("graph");
  const parsed = parseStationFiles(read("station"), graph, read("pois"), read("tenants"));
  if (!parsed.ok) throw new Error("Invalid public station bundle");
  const bundle = parsed.bundle;
  const scene = await loadScene("ikebukuro", bundle, "low");
  const connectors = makeGreybox(bundle, scene, false).connectors;
  const edgeId = "e_27j__x27";
  const renderer = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.z, -p.y);
  const edge = graph.edges.find((e: { id: string }) => e.id === edgeId) as { geometry: { x: number; y: number; z: number }[] };
  const [p0, p1, p2, p3] = edge.geometry.map(renderer) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const nosing = new THREE.Color("#2a2b2c"), steel = new THREE.Color("#aab2b5");
  const colourOf = (c: THREE.Color) => [c.r, c.g, c.b] as const;
  const materialOf = (colours: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, v: number) => {
    const value = [colours.getX(v), colours.getY(v), colours.getZ(v)];
    const near = (target: THREE.Color) => value.every((x, i) => Math.abs(x - colourOf(target)[i]!) < 1e-4);
    return near(nosing) ? "nosing" : near(steel) ? "steel" : undefined;
  };
  type Tri = { points: [THREE.Vector3, THREE.Vector3, THREE.Vector3]; kind: "strip" | "rail" | "guard collider" };
  const collect = (objects: THREE.Object3D[], physical: boolean): Tri[] => {
    const out: Tri[] = [];
    for (const object of objects) {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) continue;
      mesh.updateMatrixWorld(true);
      const ranges = (mesh.userData.edgeRanges ?? []) as { start: number; end: number; edgeId?: string }[];
      const positions = mesh.geometry.getAttribute("position"), colours = mesh.geometry.getAttribute("color");
      for (const range of ranges) if (range.edgeId === edgeId) for (let t = range.start; t < range.end; t += 3) {
        const v = (i: number) => new THREE.Vector3(positions.getX(t + i), positions.getY(t + i), positions.getZ(t + i)).applyMatrix4(mesh.matrixWorld);
        const material = physical ? "guard collider" : materialOf(colours, t);
        if (!material) continue;
        out.push({ points: [v(0), v(1), v(2)], kind: material === "guard collider" ? material : material === "nosing" ? "strip" : "rail" });
      }
    }
    return out;
  };
  const guide = ["c_e2__e_27j", "e_27j__e_hall"].map((id) => {
    const e = graph.edges.find((edge: { id: string }) => edge.id === id) as { geometry: { x: number; y: number; z: number }[] };
    return e.geometry.map(renderer);
  });
  const inside = (x: number, z: number, [a, b, c]: THREE.Vector3[]) => {
    const cross = (p: THREE.Vector3, q: THREE.Vector3) => (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x);
    const d1 = cross(a!, b!), d2 = cross(b!, c!), d3 = cross(c!, a!);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  const triangles = [...collect(connectors.root.children, false), ...collect(connectors.colliders, true)];
  // Nothing generated for the stair crosses either guided walk leg at the junction.
  const crossing: string[] = [];
  for (const leg of guide) for (let i = 1; i < leg.length; i++) {
    const a = leg[i - 1]!, b = leg[i]!, length = Math.hypot(b.x - a.x, b.z - a.z);
    for (let s = 0; s <= length; s += 0.005) {
      const x = a.x + (b.x - a.x) * s / length, z = a.z + (b.z - a.z) * s / length;
      for (const tri of triangles) {
        const xs = tri.points.map((p) => p.x), zs = tri.points.map((p) => p.z);
        if (x < Math.min(...xs) - 1e-6 || x > Math.max(...xs) + 1e-6 || z < Math.min(...zs) - 1e-6 || z > Math.max(...zs) + 1e-6) continue;
        if (inside(x, z, tri.points)) crossing.push(`${tri.kind} at (${x.toFixed(2)}, ${z.toFixed(2)})`);
      }
    }
  }
  expect([...new Set(crossing)]).toEqual([]);
  // Nothing of the stair stands beside the approach before the first real step.
  const approachParts = triangles.filter((tri) => {
    const c = tri.points[0]!.clone().add(tri.points[1]!).add(tri.points[2]!).multiplyScalar(1 / 3);
    return c.x > 78.1 && c.x < 79.9 && c.z < p0.z + 0.1 && c.z > p1.z + 1.0 && c.y < p1.y + 1.2;
  });
  expect(approachParts).toEqual([]);
  // The steep flight from the first real step still has both side strips and both handrails.
  const dir = new THREE.Vector3(p2.x - p1.x, 0, p2.z - p1.z), run = Math.hypot(dir.x, dir.z);
  dir.normalize();
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  const centroid = (tri: Tri) => tri.points[0]!.clone().add(tri.points[1]!).add(tri.points[2]!).multiplyScalar(1 / 3);
  const alongFlight = (tri: Tri, kind: Tri["kind"], sign: number) => {
    const c = centroid(tri), along = (c.x - p1.x) * dir.x + (c.z - p1.z) * dir.z;
    const perp = (c.x - p1.x) * side.x + (c.z - p1.z) * side.z;
    const surface = p1.y + (p2.y - p1.y) * along / run;
    return kind === "strip"
      ? Math.abs(perp - sign * 0.78) < 0.08 && c.y > surface - 0.1 && c.y < surface + 0.45
      : Math.abs(perp - sign * 0.78) < 0.08 && c.y > surface + 0.75 && c.y < surface + 1.1;
  };
  for (const sign of [-1, 1]) {
    const strip = triangles.some((tri) => tri.kind === "strip" && alongFlight(tri, "strip", sign));
    const rail = triangles.some((tri) => tri.kind === "rail" && alongFlight(tri, "rail", sign));
    expect(strip, `strip side=${sign}`).toBe(true);
    expect(rail, `rail side=${sign}`).toBe(true);
  }
}, 30_000);
