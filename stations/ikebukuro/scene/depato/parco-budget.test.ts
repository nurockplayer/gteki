// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import floorData from "../../data/depato-floors.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { buildDepatoInterior } from "./interior.ts";
import { depatoFrontages } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";

it("reserves the public north-east stair in the illustrative B1 perimeter and keeps the adjacent walls", () => {
  const parsed = parseStationFiles(manifest, graph, pois, tenants);
  if (!parsed.ok) throw new Error("Invalid station");
  const bundle = previewBundle(parsed.bundle);
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "ikebukuro-parco")!;
  const ctx = { THREE, bundle, enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const { root, setAvatar, update, colliders, walkable, dispose } = buildDepatoInterior(ctx, plan);
  try {
    setAvatar({ x: 70.7, y: plan.height("B1"), z: -111.45 });
    update(new THREE.PerspectiveCamera());
    root.updateMatrixWorld(true);
    const shell = root.getObjectByName("retail-shell-B1")!;
    const axis = new THREE.Vector3(3,0,1).normalize();
    const across = new THREE.Vector3(-1,0,3).normalize();
    for (const dx of [-1.5,-.8,0,.8,1.5]) for (const y of [28.7,29.7,30.9,31.6]) {
      const center = new THREE.Vector3(102.537,y,-111.654).addScaledVector(across,dx);
      const ray = new THREE.Raycaster(center.addScaledVector(axis,-1.5),axis,0,3);
      const wall = Math.abs(dx) > 1.1 || y > 31.25;
      expect(ray.intersectObjects(colliders, false).length > 0, `body ${dx} / ${y}`).toBe(wall);
      expect(ray.intersectObject(shell, false).length > 0, `wall ${dx} / ${y}`).toBe(wall);
    }
    // The floor stops at the stair head: over the first step the walker stands on the stair, not on the store.
    const b1 = plan.height("B1");
    const floorAt = (x: number, y: number) => [...walkable, shell].some(mesh =>
      new THREE.Raycaster(new THREE.Vector3(x, b1 + 0.5, -y), new THREE.Vector3(0, -1, 0), 0, 0.6).intersectObject(mesh, false).length > 0);
    for (const [x, y] of [[102.3, 111.73], [102.5, 111.67], [102.25, 111.1]] as const) expect(floorAt(x, y), `step ${x},${y}`).toBe(false);
    for (const [x, y] of [[102.1, 111.8], [101.8, 110.5], [102.8, 113]] as const) expect(floorAt(x, y), `hall ${x},${y}`).toBe(true);
  } finally { dispose(); }
});

it("separates the PARCO B1 ceiling, walls and warm floor in the built interior", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "ikebukuro-parco")!;
  const { root, setAvatar, update, dispose } = buildDepatoInterior(ctx, plan);
  const luma = (color: THREE.Color) => {
    const { r, g, b } = color.getRGB(new THREE.Color(), THREE.SRGBColorSpace);
    return 255 * (0.2126 * r + 0.7152 * g + 0.0722 * b);
  };
  try {
    setAvatar({ x: 70.7, y: plan.height("B1"), z: -111.45 });
    update(new THREE.PerspectiveCamera());
    const shell = root.getObjectByName("retail-shell-B1") as THREE.Mesh;
    const colors = shell.geometry.getAttribute("color");
    const normals = shell.geometry.getAttribute("normal");
    const positions = shell.geometry.getAttribute("position");
    const sample = (index: number) => luma(new THREE.Color().fromBufferAttribute(colors, index));
    const wall = Math.max(...Array.from({ length: colors.count }, (_, i) =>
      Math.abs(normals.getY(i)) < 0.01 && positions.getY(i) < plan.height("B1") + 0.1 ? sample(i) : 0));
    const floor = root.getObjectByName("retail-floor-B1") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const floorLuma = luma(floor.material.color);
    expect(sample(0) - wall, "ceiling above the wall finish").toBeGreaterThanOrEqual(12);
    expect(wall - floorLuma, "wall above the brightest floor finish").toBeGreaterThanOrEqual(60);
    expect(wall - floorLuma).toBeLessThanOrEqual(90);
    expect(floor.material.color.r).toBeGreaterThan(floor.material.color.b);
  } finally {
    dispose();
  }
});

it("places the sourced PARCO Main tenants within the standing and riding phone budgets and clears public nodes", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "ikebukuro-parco")!;
  const { root, setAvatar, update, colliders, dispose } = buildDepatoInterior(ctx, plan);
  const camera = new THREE.PerspectiveCamera();
  const pose = { x: 70.7, y: 28.45, z: -111.45 };
  const source = floorData.stores.find(store => store.id === "ikebukuro-parco")!;
  const { x, from, to } = plan.stair;
  try {
    for (const [level, next] of [["B2", "B1"], ["B1", "1F"], ["1F", undefined]] as const) {
      const height = plan.height(level);
      for (const riding of next ? [false, true] : [false]) {
        const state = riding ? `${level} to ${next} ride` : `${level} standing`;
        setAvatar(riding ? { x: x - 0.95, y: (height + plan.height(next!)) / 2, z: (from + to) / 2 } :
          level === "B1" ? pose : { x: x - 4, y: height, z: to + 2 });
        update(camera);
        let triangles = 0, draws = 0;
        const listings: number[] = [];
        root.traverseVisible(object => {
          if (!(object instanceof THREE.Mesh)) return;
          const geometry = object.geometry;
          triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 *
            (object instanceof THREE.InstancedMesh ? object.count : 1);
          draws += 1;
          if (object.name === `retail-tenant-signs-${level}`) listings.push(...object.userData.listings);
        });
        const sourced = source.floors.find(floor => floor.level === level)!.tenants;
        console.info(`PARCO Main ${state}: ${triangles} triangles / ${draws} draws / ${listings.length} of ${sourced.length} names`);
        expect(triangles, state).toBeGreaterThan(0);
        expect(triangles, state).toBeLessThanOrEqual(riding ? 40_000 : 32_000);
        expect(draws, state).toBeLessThanOrEqual(riding ? 29 : 26);
        if (!riding) expect(listings.sort((a, b) => a - b), state).toEqual(sourced.map((_, i) => i));
      }
    }
    const b2 = plan.floors.find(floor => floor.level === "B2")!;
    const b2Bays = depatoFrontages(plan, b2, bundle, plan.counters).counters;
    expect(b2Bays.filter(bay => bay.dressed).map(bay => b2.tenants[bay.listing!]!.en)).toEqual([
      "POMME d 'AMOUR TOKYO", "SYLVANIAN MORINO KITCHEN",
    ]);

    // At each public node, check the built solids above foot level on all three modeled plates.
    const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, 2.45);
    const publicNodes = bundle.nodes.filter(node =>
      station.bundle.nodes.some(original => original.id === node.id) || node.id.startsWith("depato-ikebukuro-parco-"));
    for (const { id, position } of publicNodes) {
      if (position.z == null || !plan.floors.some(floor => Math.abs(plan.height(floor.level) - position.z!) < 1)) continue;
      ray.ray.origin.set(position.x, position.z + 2.5, -position.y);
      expect(ray.intersectObjects(colliders, false), id).toHaveLength(0);
    }

    const b1 = plan.floors.find(floor => floor.level === "B1")!;
    const { counters } = depatoFrontages(plan, b1, bundle, plan.counters);
    const endSigns: number[] = [];
    setAvatar(pose);
    update(camera);
    root.traverseVisible(object => {
      if (object.name === "retail-tenant-signs-B1" && object.getObjectByName("retail-tenant-end-signs-B1")) {
        endSigns.push(...object.userData.listings);
      }
    });
    const arrival = counters.filter(bay => bay.listing !== undefined && Math.hypot(bay.x - pose.x, bay.z - pose.z) < 15);
    expect(arrival.filter(bay => bay.kind && endSigns.includes(bay.listing!))
      .map(bay => [b1.tenants[bay.listing!]!.en, bay.kind])).toEqual([
      ["SNIDEL", "boutique"],
      ["Samantha Vega", "accessories"],
    ]);
  } finally {
    dispose();
  }
});

it("places the P'PARCO tenant fascias within the standing and riding phone budgets and clears public nodes", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "ikebukuro-pparco")!;
  const { root, setAvatar, update, colliders, dispose } = buildDepatoInterior(ctx, plan);
  const source = floorData.stores.find(store => store.id === plan.input.store.id)!;
  const camera = new THREE.PerspectiveCamera();
  const { x, from, to } = plan.stair;
  try {
    for (const [level, next] of [["B2", "B1"], ["B1", "1F"], ["1F", undefined]] as const) {
      const height = plan.height(level);
      const sourced = source.floors.find(floor => floor.level === level)!.tenants;
      for (const riding of next ? [false, true] : [false]) {
        const state = riding ? `${level} to ${next} ride` : `${level} standing`;
        setAvatar(riding ? { x: x - 0.95, y: (height + plan.height(next!)) / 2, z: (from + to) / 2 } :
          level === "1F" ? { x: 86.4, y: height, z: -198.2 } : { x: x - 0.95, y: height, z: from - 2 });
        update(camera);
        let triangles = 0, draws = 0;
        const listings: number[] = [];
        root.traverseVisible(object => {
          if (!(object instanceof THREE.Mesh)) return;
          const geometry = object.geometry;
          triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 *
            (object instanceof THREE.InstancedMesh ? object.count : 1);
          draws++;
          if (object.name === `retail-tenant-signs-${level}` && object.getObjectByName(`retail-tenant-end-signs-${level}`)) {
            listings.push(...object.userData.listings);
          }
        });
        console.info(`P'PARCO ${state}: ${triangles} triangles / ${draws} draws / ${listings.length} of ${sourced.length} names`);
        expect(triangles, state).toBeLessThanOrEqual(riding ? 40_000 : 22_000);
        expect(draws, state).toBeLessThanOrEqual(riding ? 29 : 23);
        expect(listings.sort((a, b) => a - b), state).toEqual(sourced.map((_, i) => i));
      }
    }

    const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, 2.45);
    const originalNodes = new Set(station.bundle.nodes.map(node => node.id));
    for (const { id, position } of bundle.nodes) {
      if (!originalNodes.has(id) && !id.startsWith("depato-ikebukuro-pparco-") && id !== "depato-pparco-street") continue;
      if (position.z == null || !plan.floors.some(floor => Math.abs(plan.height(floor.level) - position.z!) < 1)) continue;
      ray.ray.origin.set(position.x, position.z + 2.5, -position.y);
      expect(ray.intersectObjects(colliders, false), id).toHaveLength(0);
    }
  } finally {
    dispose();
  }
});
