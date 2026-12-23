// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { buildMetroIsland } from "./ikebukuroMetro.ts";
import { buildPlatformStock } from "./ikebukuroStock.ts";
import { buildTerminal } from "./ikebukuroTerminals.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Rasterization alone is stubbed. Use both room builders' actual signs,
// screens, end stops, spawn points and swept movement boundaries.
function stubCanvas() {
  const gradient = () => ({ addColorStop() {} });
  const ctx = {
    fillRect() {}, fillText() {}, save() {}, restore() {}, translate() {}, scale() {},
    beginPath() {}, arc() {}, fill() {}, createLinearGradient: gradient, createRadialGradient: gradient,
  };
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
}

for (const [code, track, back, front] of [
  ["M25", -5.8, -60, 60], ["Y09", 5.8, -105, 105], ["F09", -5.8, -105, 105],
  ["TJ01", -2, -200, -3.91], ["SI01", -6, -200, -3.91],
] as const) {
  it(code + " shows a parked train from spawn and stays entirely inside one track on both tiers", () => {
    stubCanvas();
    const terminal = code === "TJ01" || code === "SI01";
    const room = terminal ? buildTerminal(code) : buildMetroIsland(code);
    const { spawn, move } = room;
    room.root.updateMatrixWorld(true);
    const eye = new THREE.Vector3(spawn.x, 1.58, spawn.z);
    // The minimum horizontal angle used by platformRoom, including on portrait phones.
    const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan((terminal ? .74 : .52) / .5)), .5, .05, 260);
    camera.position.copy(eye);
    camera.rotation.set(.035, 0, 0, "YXZ");
    camera.updateMatrixWorld();
    const aim = terminal ? new THREE.Vector3(track + .66, 1.59, -5.24)
      : new THREE.Vector3(track - Math.sign(track) * 1.335, 1.54, -11.8);
    const ndc = aim.clone().project(camera);
    expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z))).toBeLessThan(1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
    try {
      for (const low of [false, true]) {
        const { root, dispose } = buildPlatformStock(code, low);
        try {
          root.updateMatrixWorld(true);
          const hit = ray.intersectObjects([room.root, root])[0];
          expect(hit?.object.name).toBe(terminal ? "stock-windscreens" : "stock-windows");
          expect(hit!.distance).toBeLessThan(22); // before the fog's near plane
          const bounds = new THREE.Box3().setFromObject(root);
          expect(bounds.min.x).toBeCloseTo(track - 1.414);
          expect(bounds.max.x).toBeCloseTo(track + 1.414);
          expect(bounds.min.z).toBeGreaterThan(back + .2);
          expect(bounds.max.z).toBeLessThan(front - .2);
          expect(bounds.min.y).toBeCloseTo(terminal ? -.9925 : -.5835, 4);
          expect(bounds.max.y).toBeLessThan(terminal ? 4.41 : 3.1445);
          if (terminal) {
            expect(track).toBe(spawn.x);
            expect(move(spawn.x, spawn.z, 0, -300).z).toBeGreaterThan(bounds.max.z);
            for (const s of [-1, 1]) {
              const stop = move(track + s * 3.25, -14.3, -s * 100, 0);
              expect(s * (stop.x - track)).toBeGreaterThan(2);
            }
          } else {
            const stop = move(0, -11.8, Math.sign(track) * 100, 0);
            expect(Math.abs(stop.x)).toBeLessThan(4);
            expect(Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x))).toBeLessThan(7.274);
            expect(Math.min(Math.abs(bounds.min.x), Math.abs(bounds.max.x))).toBeGreaterThan(4);
          }

          // Looking straight across, see two separated panes and a real bench
          // between them. A ray on the double door's seam hits opaque metal.
          const s = terminal ? -1 : -Math.sign(track);
          const z = terminal ? -14.3 : -11.8;
          const from = new THREE.Vector3(track + s * 2.8, 1.55, z);
          const across = new THREE.Raycaster(from, new THREE.Vector3(-s, 0, 0));
          const views = across.intersectObject(root);
          expect(views[0]?.object.name).toBe("stock-windows");
          expect(views.at(-1)?.object.name).toBe("stock-windows");
          expect(views.at(-1)!.distance - views[0]!.distance).toBeCloseTo(2.67);
          const seat = new THREE.Vector3(track - s * 1.21, .83, z);
          const into = new THREE.Raycaster(from, seat.sub(from).normalize()).intersectObject(root);
          expect(into[0]?.object.name).toBe("stock-windows");
          expect(into.find(h => h.object.name !== "stock-windows")?.object.name).toBe("stock-interior");
          across.ray.origin.z = terminal ? -12.5 : -10;
          expect(across.intersectObject(root)[0]?.object.name).toBe("stock-body");
        } finally {
          dispose();
        }
      }
    } finally {
      room.dispose();
    }
  });

  it(code + " reduces mobile geometry, budgets transparent passes and frees each resource once", () => {
    let previous = Infinity;
    for (const low of [false, true]) {
      const { root, dispose } = buildPlatformStock(code, low);
      const host = new THREE.Group();
      host.add(root);
      const resources = new Set<{ dispose(): void }>();
      let draws = 0, triangles = 0;
      root.traverse(node => {
        expect(node).not.toBeInstanceOf(THREE.Light);
        if (!(node instanceof THREE.Mesh)) return;
        const geometry = node.geometry as THREE.BufferGeometry;
        const material = node.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
        expect(Array.isArray(material)).toBe(false);
        draws += material.transparent && material.side === THREE.DoubleSide && !material.forceSinglePass ? 2 : 1;
        const copies = node instanceof THREE.InstancedMesh ? node.count : 1;
        triangles += copies * (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
        resources.add(geometry);
        resources.add(material);
        if (material.map) resources.add(material.map);
        if (node instanceof THREE.InstancedMesh) resources.add(node);
      });
      expect(draws).toBeGreaterThan(0);
      expect(draws).toBeLessThanOrEqual(16);
      expect(triangles).toBeGreaterThan(0);
      expect(triangles).toBeLessThan(previous);
      expect(triangles).toBeLessThanOrEqual(low ? 18_000 : 28_000);
      previous = triangles;
      const release = [...resources].map(resource => vi.spyOn(resource, "dispose"));
      dispose();
      dispose();
      expect(host.children).toHaveLength(0);
      expect(root.children).toHaveLength(0);
      for (const spy of release) expect(spy).toHaveBeenCalledTimes(1);
    }
  });
}

// Points on each cab's own lamp, read from in front of the leading car.
const lamps = {
  M25: [.81, .72], Y09: [.95, .775], F09: [.8, .74], TJ01: [.75, .7], SI01: [.8, .835],
} as const;

it("gives the five cabs different noses, proud lamps and recessed windscreens on both tiers", () => {
  const codes = ["M25", "Y09", "F09", "TJ01", "SI01"] as const;
  for (const low of [false, true]) {
    const noses = new Set<string>();
    for (const code of codes) {
      const { root, dispose } = buildPlatformStock(code, low);
      try {
        root.updateMatrixWorld(true);
        const front = new THREE.Box3().setFromObject(root).max.z + 1;
        const look = (u: number, y: number) => {
          const from = new THREE.Vector3(root.position.x + u, y, front);
          return new THREE.Raycaster(from, new THREE.Vector3(0, 0, -1)).intersectObject(root)[0];
        };
        for (const s of [-1, 1]) {
          const [u, y] = lamps[code];
          expect(look(s * u, y)?.object.name).toBe("stock-lamps");
          const glass = look(s * .66, 1.59), sill = look(s * .66, .95);
          expect(glass?.object.name).toBe("stock-windscreens");
          expect(sill?.object.name).toBe("stock-cabs");
          expect(sill!.point.z - glass!.point.z).toBeGreaterThan(.07);
        }
        // Tip and corner measured from the coupler, so parking position is irrelevant.
        const centre = look(0, .86), corner = look(1.08, .3);
        expect(centre?.object.name).toBe("stock-cabs");
        expect(corner?.object.name).toBe("stock-cabs");
        noses.add((centre!.point.z - corner!.point.z).toFixed(2));
      } finally {
        dispose();
      }
    }
    expect(noses.size).toBe(codes.length);
  }
});
