// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { buildMetroIsland } from "./ikebukuroMetro.ts";
import { buildPlatformStock } from "./ikebukuroStock.ts";

afterEach(() => { vi.unstubAllGlobals(); });

// The gauges are published figures, measured between the inner faces of the rail heads.
// Car spacing, stopping positions and door centres are this model's own illustration.
const wide = [-7.5, -2.5, 2.5, 7.5];
const lines = [
  { code: "M25", gauge: 1.435, track: -5.8, end: 60, doors: [-6, 0, 6], cars: [44, 26, 8, -10, -28, -46] },
  { code: "Y09", gauge: 1.067, track: 5.8, end: 105, doors: wide,
    cars: [92.5, 72.5, 52.5, 32.5, 12.5, -7.5, -27.5, -47.5, -67.5, -87.5] },
  { code: "F09", gauge: 1.067, track: -5.8, end: 105, doors: wide,
    cars: [72.5, 52.5, 32.5, 12.5, -7.5, -27.5, -47.5, -67.5] },
] as const;
const tiers = [false, true];
const sides = [-1, 1] as const;

// The real geometry and draw submissions. Only the 2D rasterizer is stubbed.
function island(code: Parameters<typeof buildMetroIsland>[0]) {
  const gradient = () => ({ addColorStop() {} });
  const ctx = new Proxy({ createRadialGradient: gradient, createLinearGradient: gradient },
    { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
  const room = buildMetroIsland(code);
  room.root.updateMatrixWorld(true);
  return room;
}

function train(code: Parameters<typeof buildPlatformStock>[0], low: boolean) {
  const stock = buildPlatformStock(code, low);
  stock.root.updateMatrixWorld(true);
  return stock;
}

const look = (target: THREE.Object3D, from: [number, number, number], to: [number, number, number]) =>
  new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...to)).intersectObject(target)[0];

// World bounds of every copy in one batch, in draw order.
function copies(root: THREE.Object3D, name: string) {
  const mesh = root.getObjectByName(name) as THREE.InstancedMesh;
  mesh.geometry.computeBoundingBox();
  return Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(i, matrix);
    return mesh.geometry.boundingBox!.clone().applyMatrix4(matrix.premultiply(mesh.matrixWorld));
  });
}
const middle = (box: THREE.Box3) => (box.min.z + box.max.z) / 2;
const round = (n: number) => Math.round(n * 1000) / 1000 + 0;

it.each(lines)("$code has its published gauge between the rail heads, with each tread over its rail", ({ code, gauge, track, cars }) => {
  const room = island(code);
  try {
    for (const centre of [-5.8, 5.8]) {
      const [left, right] = sides.map(s => {
        const inner = look(room.root, [centre, -.61, 3.3], [s, 0, 0])!.distance;
        const outer = 1.3 - look(room.root, [centre + s * 1.3, -.61, 3.3], [-s, 0, 0])!.distance;
        expect(outer - inner).toBeCloseTo(.101, 4);
        return inner;
      });
      expect(left! + right!).toBeCloseTo(gauge, 4);
      expect(left).toBeCloseTo(right!, 4);
    }
    for (const low of tiers) {
      const { root, dispose } = train(code, low);
      try {
        const wheels = copies(root, "stock-wheels");
        expect(wheels).toHaveLength(8 * cars.length);
        for (const box of wheels) {
          const [near, far] = [box.min.x - track, box.max.x - track].map(Math.abs).sort((a, b) => a - b);
          expect(near).toBeLessThan(gauge / 2);
          expect(far).toBeGreaterThan(gauge / 2 + .101);
          expect(box.min.y).toBeCloseTo(-.5835, 4);
          expect(box.max.y - box.min.y).toBeCloseTo(box.max.z - box.min.z, 4);
        }
      } finally {
        dispose();
      }
    }
  } finally {
    room.dispose();
  }
});

it.each(lines)("$code parks one train of whole cars, joined end to end between two cabs", ({ code, track, cars }) => {
  for (const low of tiers) {
    const { root, dispose } = train(code, low);
    try {
      const bodies = copies(root, "stock-body"), gangways = copies(root, "stock-gangways");
      expect(bodies.map(box => round(middle(box)))).toEqual(cars);
      expect(gangways).toHaveLength(cars.length - 1);
      gangways.forEach((box, i) => {
        expect(box.max.z).toBeCloseTo(bodies[i]!.min.z, 4);
        expect(box.min.z).toBeCloseTo(bodies[i + 1]!.max.z, 4);
      });
      // Every bogie stays under its own car.
      copies(root, "stock-wheels").forEach((box, i) => {
        const body = bodies[Math.floor(i / 8)]!;
        expect(box.min.z).toBeGreaterThan(body.min.z + 1);
        expect(box.max.z).toBeLessThan(body.max.z - 1);
      });
      // The noses start exactly where the end cars stop.
      const s = -Math.sign(track);
      for (const [edge, d] of [[bodies[0]!.max.z, 1], [bodies.at(-1)!.min.z, -1]] as const) {
        const skin = (z: number) => look(root, [track + s * 2.8, .3, z], [-s, 0, 0])?.object.name;
        expect(skin(edge - d * .03)).toBe("stock-body");
        expect(skin(edge + d * .03)).toBe("stock-cabs");
      }
    } finally {
      dispose();
    }
  }
});

it.each(lines)("$code lines up its train doors with openings in an unbroken platform barrier", ({ code, track, end, doors, cars }) => {
  const room = island(code);
  try {
    // Door leaves are the only part of the bodyside recessed behind its skin.
    for (const low of tiers) {
      const { root, dispose } = train(code, low);
      try {
        const body = root.getObjectByName("stock-body")!, reach = (cars[0] - cars[1]) / 2;
        for (const s of sides) {
          const found: number[][] = [];
          let open = false;
          for (let i = -reach * 10; i <= reach * 10; i++) {
            const hit = look(body, [track + s * 2.8, .35, cars[1] + i / 10], [-s, 0, 0]);
            const leaf = !!hit && hit.distance > 1.44 && hit.distance < 1.5;
            if (leaf && !open) found.push([]);
            if (leaf) found.at(-1)!.push(i / 10);
            open = leaf;
          }
          expect(found.map(run => round((run[0]! + run.at(-1)!) / 2))).toEqual(doors);
          for (const run of found) expect(run.at(-1)! - run[0]!).toBeCloseTo(1.4);
        }
      } finally {
        dispose();
      }
    }

    const stops = cars.flatMap(z => doors.map(d => round(z + d))).sort((a, b) => a - b);
    for (const s of sides) {
      // Everything standing between ankle and waist height along this edge. The
      // narrow post in the middle of each opening is part of its glazed leaf.
      const [solid, glazed] = ["metro-structure", "metro-door-glass"].map(name => copies(room.root, name).filter(box => {
        const x = s * (box.min.x + box.max.x) / 2;
        return x > 3.6 && x < 4 && box.min.y < .3 && box.max.y > 1.1 && box.max.z - box.min.z > .1;
      }));
      const openings = glazed!.map(box => round(middle(box))).sort((a, b) => a - b);
      // The six cars of M25 leave no spare opening. The long islands keep an even row.
      if (code === "M25") expect(openings).toEqual(stops);
      else expect(openings).toEqual(expect.arrayContaining(stops));
      for (const box of glazed!) expect(box.max.z - box.min.z).toBeCloseTo(2.2, 4);
      // Panels and leaves tile the platform from one end wall to the other.
      let reach = -end;
      for (const box of [...solid!, ...glazed!].sort((a, b) => a.min.z - b.min.z)) {
        expect(box.min.z).toBeCloseTo(reach, 4);
        reach = box.max.z;
      }
      expect(reach).toBeCloseTo(end, 4);
    }
  } finally {
    room.dispose();
  }
});
