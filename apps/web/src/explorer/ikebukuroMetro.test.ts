// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import m25 from "../../../../stations/ikebukuro/data/rail/metro-m25.json";
import y09 from "../../../../stations/ikebukuro/data/rail/metro-y09.json";
import f09 from "../../../../stations/ikebukuro/data/rail/metro-f09.json";
import { buildMetroIsland } from "./ikebukuroMetro.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Keep the actual geometry, camera rays, texture coordinates and draw submissions.
// Only the 2D rasterizer is absent in the node test environment.
function preview(code: Parameters<typeof buildMetroIsland>[0]) {
  const ink: { text: string; x: number; y: number }[] = [];
  const gradient = () => ({ addColorStop() {} });
  const context = {
    fillRect() {}, save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, arc() {}, fill() {},
    createLinearGradient: gradient, createRadialGradient: gradient,
    fillText(text: string, x: number, y: number) { ink.push({ text, x, y }); },
  };
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
  const island = buildMetroIsland(code);
  island.root.updateMatrixWorld(true);
  return { ...island, ink };
}

for (const [code, lane, destinations] of [
  ["M25", m25, ["Ogikubo", "Ogikubo"]],
  ["Y09", y09, ["Shin-kiba", "Wakoshi"]],
  ["F09", f09, ["Shibuya", "Wakoshi"]],
] as const) {
  it(`${code} has a clear eye-level view of both sourced boards in both directions`, () => {
    const { root, spawn, ink, move, dispose } = preview(code);
    try {
      const eye = new THREE.Vector3(spawn.x, 1.58, spawn.z);
      const board = root.getObjectByName("metro-lettering") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      const sheet = board.material.map!.image as HTMLCanvasElement;
      const deck = root.getObjectByName("metro-deck")!;
      const size = new THREE.Box3().setFromObject(deck).getSize(new THREE.Vector3());
      expect(size.x).toBeCloseTo(lane.platforms[0]!.width_m);
      expect(size.z).toBeCloseTo(lane.platforms[0]!.length_m);
      const floor = new THREE.Raycaster(eye, new THREE.Vector3(0, -1, 0)).intersectObject(root)[0]!;
      expect(floor.object).toBe(deck);
      expect(floor.point.y).toBeCloseTo(0);
      for (const z of [-7.43, 7.43]) {
        for (const [i, face] of lane.platforms.entries()) {
          const aim = new THREE.Vector3(i === 0 ? -1.964 : 1.964, 2.574, z).sub(eye).normalize();
          const hit = new THREE.Raycaster(eye, aim, 0, 9).intersectObject(root)[0]!;
          expect(hit.object).toBe(board);
          const x = hit.uv!.x * sheet.width, y = (1 - hit.uv!.y) * sheet.height;
          const words = ink.filter(t => Math.abs(t.x - x) < 560 && Math.abs(t.y - y) < 152).map(t => t.text);
          expect(words).toEqual(expect.arrayContaining([
            String(face.number), face.services[0], "for " + destinations[i], face.level.toUpperCase(),
            lane.lineCode, lane.line.ja + "   " + lane.line.en,
          ]));
        }
      }
      expect(ink.map(t => t.text)).toEqual(expect.arrayContaining(["池 袋", "Ikebukuro"]));
      for (const s of [-1, 1]) {
        const edge = move(1.6 * s, 0, 0, 1000 * s);
        expect(edge.x).toBeCloseTo(1.6 * s);
        expect(edge.z).toBeCloseTo(s * (size.z / 2 - 0.48));
      }
    } finally {
      dispose();
    }
  });
}

it("gives each line its own ceiling, clear of the signs and lamps and within the lane budget", () => {
  const profiles = (["M25", "Y09", "F09"] as const).map(code => {
    const { root, dispose } = preview(code);
    try {
      const ceiling = root.getObjectByName("metro-canopy")!;
      const metal = root.getObjectByName("metro-metal")!;
      const bounds = new THREE.Box3().setFromObject(ceiling);
      // Sign housings end at 3.067, the slab starts at 3.99 and the services at x = 2.548.
      expect(bounds.min.y).toBeGreaterThan(3.09);
      expect(bounds.max.y).toBeLessThan(3.99);
      expect(bounds.max.x).toBeLessThan(2.548);
      expect(bounds.min.x).toBeCloseTo(-bounds.max.x);
      const up = new THREE.Vector3(0, 1, 0);
      const height = (x: number, z: number) =>
        new THREE.Raycaster(new THREE.Vector3(x, 1.58, z), up).intersectObject(ceiling)[0]!.point.y;
      for (const s of [-1, 1]) {
        for (const d of [-1, 1]) {
          const lamp = new THREE.Raycaster(new THREE.Vector3(1.834 * s, 1.58, 2 * d), up).intersectObject(root)[0]!;
          expect(lamp.object.name).toBe("metro-diffusers");
          // The lamp hanger must reach the ceiling it hangs from, not stop in the air.
          const joint = new THREE.Vector3(1.5 * s, height(1.76 * s, 5 * d) - 0.01, 5 * d);
          expect(new THREE.Raycaster(joint, new THREE.Vector3(s, 0, 0), 0, 0.4).intersectObject(metal)).not.toHaveLength(0);
        }
      }
      let draws = 0, triangles = 0;
      root.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const geometry = node.geometry as THREE.BufferGeometry;
        draws++;
        triangles += (node instanceof THREE.InstancedMesh ? node.count : 1) * geometry.index!.count / 3;
      });
      expect(draws).toBeLessThanOrEqual(30);
      expect(triangles).toBeLessThanOrEqual(60000);
      return [0.1, 1.2, 2.25].map(x => height(x, 2));
    } finally {
      dispose();
    }
  });
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]] as const) {
    expect(Math.max(...profiles[a]!.map((y, i) => Math.abs(y - profiles[b]![i]!)))).toBeGreaterThan(0.15);
  }
});

it("sweeps long strides against the first plinth, slides, and keeps the eye inside the doors", () => {
  const { move, dispose } = preview("F09");
  try {
    for (const s of [-1, 1]) {
      const headOn = move(0, 0, 0, 500 * s);
      expect(headOn.z).toBeCloseTo(6.87 * s);
      expect(move(0, headOn.z, 0, 10 * s)).toEqual(headOn);
      expect(move(0, headOn.z, 1, 0).x).toBeCloseTo(1);
      expect(move(1, headOn.z, 0, 20 * s).z).toBeCloseTo(headOn.z + 20 * s);
      expect(move(2 * s, 7.5, -100 * s, 0).x).toBeCloseTo(0.63 * s);
      expect(move(0, 0, 100 * s, 0).x).toBeCloseTo(3.4 * s);
      const diagonal = move(0, 0, 5 * s, -100 * s);
      expect(diagonal.x).toBeCloseTo(3.4 * s);
      expect(diagonal.z).toBeCloseTo(-6.87 * s);
    }
  } finally {
    dispose();
  }
});

it("keeps the entire long island under the lane budget and releases each shared GPU resource once", () => {
  const { root, dispose } = preview("Y09");
  const host = new THREE.Group();
  host.add(root);
  const resources = new Set<{ dispose(): void }>();
  let draws = 0, triangles = 0;
  root.traverse(node => {
    expect(node).not.toBeInstanceOf(THREE.Light);
    if (!(node instanceof THREE.Mesh)) return;
    const geometry = node.geometry as THREE.BufferGeometry;
    const copies = node instanceof THREE.InstancedMesh ? node.count : 1;
    const material = node.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
    expect(Array.isArray(material)).toBe(false);
    draws++;
    triangles += copies * (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
    resources.add(geometry);
    resources.add(material);
    if (material.map) resources.add(material.map);
    if (node instanceof THREE.InstancedMesh) resources.add(node);
  });
  expect(draws).toBeGreaterThan(0);
  expect(draws).toBeLessThanOrEqual(30);
  expect(triangles).toBeLessThanOrEqual(60000);
  const spies = [...resources].map(resource => vi.spyOn(resource, "dispose"));
  dispose();
  dispose();
  expect(host.children).toHaveLength(0);
  expect(root.children).toHaveLength(0);
  for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
});
