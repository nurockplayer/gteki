// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import stationTenants from "../../gteki/tenants.json";
import { buildFrontageDisplay, retailStyle } from "./frontage-display.ts";
import { GALLERY_BEAUTY_BUDGET, GALLERY_BEAUTY_ENVELOPE as AIR, buildGalleryBeauty } from "./gallery-beauty.ts";
import { depatoFrontages } from "./layout.ts";
import { previewBundle } from "./pilot.ts";
import { upperGalleryPlan } from "./upper-gallery.ts";

const station = parseStationFiles(manifest, graph, pois, stationTenants);
if (!station.ok) throw new Error("Ikebukuro station files failed validation");
const bundle = previewBundle(station.bundle);

/** A real gallery floor's display batch in its group, and its beauty frontages. */
function gallery(id: string, level: string, phone: boolean) {
  const plan = upperGalleryPlan(id, level)!, floor = plan.floors[0]!, y = plan.height(level);
  const { width, counters } = depatoFrontages(plan, floor, bundle, [], () => true);
  const palette = plan.input.floorTreatments?.[level]?.palette ?? plan.input.palette;
  const display = buildFrontageDisplay(THREE, retailStyle(id), floor, y, 4, width, counters, phone, palette, false, [], [], [], id === "lumine-ikebukuro");
  const group = new THREE.Group();
  group.add(display);
  return { display, group, y, bays: counters.filter(bay => bay.kind === "fragrance") };
}
const extras = (group: THREE.Object3D) => group.children.slice(1) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
const FLOORS = [["lumine-ikebukuro", "2F"], ["lumine-ikebukuro", "7F"], ["seibu-ikebukuro", "3F"]] as const;

for (const [id, level] of FLOORS) for (const phone of [false, true]) {
  it(`dresses and restores each beauty frontage of ${id} ${level} (${phone ? "phone" : "desktop"})`, () => {
    const { display, group, y, bays } = gallery(id, level, phone);
    const matrices = display.instanceMatrix.array.slice(), colours = display.instanceColor!.array.slice();
    // Compare every byte after every restoration without recursively matching
    // tens of thousands of individual array indexes for each counter on 3F.
    const matrixBytes = Buffer.from(matrices.buffer, matrices.byteOffset, matrices.byteLength);
    const colourBytes = Buffer.from(colours.buffer, colours.byteOffset, colours.byteLength);
    const liveMatrices = display.instanceMatrix.array, liveColours = display.instanceColor!.array;
    expect(bays.length).toBeGreaterThan(0);
    for (const [seed, bay] of bays.entries()) {
      const dressed = buildGalleryBeauty(THREE, display, y, bay, seed, null);
      expect(dressed, `bay ${seed}`).not.toBeNull();
      const meshes = extras(group);
      expect(meshes.map(mesh => mesh.name)).toEqual(["gallery-beauty", "gallery-beauty-glass"]);
      expect(meshes.reduce((sum, mesh) => sum + mesh.geometry.getAttribute("position").count / 3, 0)).toBeLessThanOrEqual(GALLERY_BEAUTY_BUDGET);

      // Every vertex stands in the case's free air, in the bay's own frame.
      const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      for (const { geometry } of meshes) {
        const at = geometry.getAttribute("position");
        for (let i = 0; i < at.count; i++) [(at.getX(i) - bay.x) * bay.facing!, at.getY(i) - y, at.getZ(i) - bay.z].forEach((v, k) => {
          low[k] = Math.min(low[k]!, v);
          high[k] = Math.max(high[k]!, v);
        });
      }
      const slack = 1e-4;
      [AIR.x0, AIR.h0, AIR.z0].forEach((edge, k) => expect(low[k]).toBeGreaterThanOrEqual(edge - slack));
      [AIR.x1, AIR.h1, AIR.z1].forEach((edge, k) => expect(high[k]).toBeLessThanOrEqual(edge + slack));

      // Only this case's plain bottles and caps are flattened.
      const changed = new Set<number>();
      display.instanceMatrix.array.forEach((v, i) => { if (v !== matrices[i]) changed.add(Math.floor(i / 16)); });
      expect(changed.size).toBe(phone ? 12 : 18);
      for (const i of changed) {
        const [sx, sy, sz, x, h, z] = [0, 5, 10, 12, 13, 14].map(k => matrices[i * 16 + k]!) as [number, number, number, number, number, number];
        expect((x - bay.x) * bay.facing!).toBeCloseTo(0.18, 3);
        expect(Math.abs(z - bay.z)).toBeLessThan(1.6);
        expect(h - y).toBeGreaterThan(0.79);
        expect(Math.max(sx, sy, sz)).toBeLessThan(0.22);
        expect([0, 5, 10].map(k => display.instanceMatrix.array[i * 16 + k])).toEqual([0, 0, 0]);
      }

      let freed = 0;
      for (const { geometry, material } of meshes) {
        geometry.addEventListener("dispose", () => { freed++; });
        material.addEventListener("dispose", () => { freed++; });
      }
      dressed!.dispose();
      expect(freed).toBe(4);
      expect(group.children).toEqual([display]);
      expect(display.instanceMatrix.array).toBe(liveMatrices);
      expect(display.instanceColor!.array).toBe(liveColours);
      expect(matrixBytes.equals(Buffer.from(liveMatrices.buffer, liveMatrices.byteOffset, liveMatrices.byteLength))).toBe(true);
      expect(colourBytes.equals(Buffer.from(liveColours.buffer, liveColours.byteOffset, liveColours.byteLength))).toBe(true);
    }
  });
}

it("winds every face with its normal on both sides of an aisle, with finite data and no textures of its own", () => {
  const { display, group, y, bays } = gallery("lumine-ikebukuro", "2F", false);
  const sides = [1, -1].flatMap(side => bays.find(bay => bay.facing === side) ?? []);
  expect(sides).toHaveLength(2);
  const env = new THREE.Texture();
  let envFreed = false;
  env.addEventListener("dispose", () => { envFreed = true; });
  for (const bay of sides) {
    const dressed = buildGalleryBeauty(THREE, display, y, bay, 4, env)!;
    const [solid, glass] = extras(group);
    const [a, b, c, n] = [0, 1, 2, 3].map(() => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    for (const { geometry, material } of [solid!, glass!]) {
      for (const name of Object.keys(geometry.attributes)) expect(geometry.getAttribute(name).array.every(Number.isFinite), name).toBe(true);
      const at = geometry.getAttribute("position"), normal = geometry.getAttribute("normal");
      let wrong = 0;
      for (let i = 0; i < at.count; i += 3) {
        a.fromBufferAttribute(at, i);
        b.fromBufferAttribute(at, i + 1).sub(a);
        c.fromBufferAttribute(at, i + 2).sub(a);
        if (b.cross(c).normalize().dot(n.fromBufferAttribute(normal, i)) < 0.9) wrong++;
      }
      expect(wrong).toBe(0);
      expect(material.map).toBeNull();
      expect(material.envMap).toBe(env);
    }
    expect(solid!.material.transparent).toBe(false);
    expect(glass!.material.transparent).toBe(true);
    expect(glass!.material.depthWrite).toBe(false);
    expect(glass!.geometry.getAttribute("color").itemSize).toBe(4);
    dressed.dispose();
  }
  expect(envFreed).toBe(false);
});

it("varies by seed and repeats for the same seed", () => {
  const { display, group, y, bays } = gallery("lumine-ikebukuro", "2F", true);
  const look = (seed: number) => {
    const dressed = buildGalleryBeauty(THREE, display, y, bays[0]!, seed, null)!;
    const [solid] = extras(group);
    const data = [solid!.geometry.getAttribute("position"), solid!.geometry.getAttribute("color")].map(part => [...part.array].join()).join("|");
    dressed.dispose();
    return data;
  };
  expect(look(2)).toBe(look(2));
  expect(new Set([0, 1, 2, 3].map(look)).size).toBe(4);
});

it("touches nothing unless the whole case is where the builder puts it", () => {
  const { display, group, y, bays } = gallery("lumine-ikebukuro", "2F", false);
  const bay = bays[0]!, untouched = (at: { x: number; z: number; facing: number }, floor = y) => {
    const before = display.instanceMatrix.array.slice(), version = display.instanceMatrix.version;
    expect(buildGalleryBeauty(THREE, display, floor, at, 1, null)).toBeNull();
    expect(display.instanceMatrix.array).toEqual(before);
    expect(display.instanceMatrix.version).toBe(version);
    expect(group.children).toEqual([display]);
  };
  const { x, z } = bay, facing = bay.facing!;
  untouched({ x, z, facing: -facing });
  untouched({ x, z: z + 0.05, facing });
  untouched({ x, z, facing }, y + 0.05);
  // One cap of the case has moved.
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < display.count; i++) {
    display.getMatrixAt(i, matrix);
    const e = matrix.elements;
    if (Math.abs(e[5]! - 0.038) < 1e-4 && Math.abs(e[12]! - x) < 0.3 && Math.abs(e[14]! - z) < 1.7) {
      display.setMatrixAt(i, matrix.setPosition(e[12]!, e[13]! + 0.02, e[14]!));
      break;
    }
  }
  untouched({ x, z, facing });
});
