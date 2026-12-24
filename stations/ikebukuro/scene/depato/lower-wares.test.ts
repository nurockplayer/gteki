// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { buildDepatoInterior } from "./interior.ts";
import { LOWER_WARES_BAY_BUDGET, LOWER_WARES_FLOOR_BUDGET, freshFood, type LowerWaresBay, type WareZone } from "./lower-wares.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";

const station = parseStationFiles(manifest, graph, pois, tenants);
if (!station.ok) throw new Error("Ikebukuro station files failed validation");
const bundle = previewBundle(station.bundle);

const open = (id: string, level: string, quality: "low" | "high") => {
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === id)!;
  const interior = buildDepatoInterior({ THREE, bundle, enuToRenderer, quality, previewNext: true } as SceneContext, plan);
  interior.setAvatar({ x: plan.aisleX, y: plan.height(level), z: plan.stair.to + 2 });
  interior.update(new THREE.PerspectiveCamera());
  return { plan, interior };
};
const waresIn = (root: THREE.Object3D) => {
  const found: THREE.Mesh[] = [];
  root.traverse(object => { if (object.name.startsWith("lower-wares-")) found.push(object as THREE.Mesh); });
  return found;
};

it("reads a Seibu B2 counter only from an explicit food word in the listed name", () => {
  expect(freshFood("新宿高野（サラダ）")).toBe("salad");
  expect(freshFood("吉祥寺 塚田水産")).toBe("seafood");
  expect(freshFood("とんかつ まい泉")).toBe("fried");
  expect(freshFood("ミート矢澤")).toBe("meat");
  expect(freshFood("好餃子")).toBe("dumpling");
  expect(["bento", "deli", "salad"]).toContain(freshFood("I.T.O."));
});

it.each([
  ["seibu-ikebukuro", "B2", ["kiosk"]],
  ["seibu-ikebukuro", "1F", ["portal", "vanity"]],
  ["esola-ikebukuro", "B1", ["counter", "rail"]],
  ["esola-ikebukuro", "1F", ["case", "portal", "vanity"]],
  ["lumine-ikebukuro", "B1", ["portal", "vanity"]],
  ["lumine-ikebukuro", "1F", ["lidded", "portal"]],
  ["ikebukuro-parco", "B2", ["case", "shelved", "vanity"]],
  ["ikebukuro-parco", "B1", ["case", "ledge", "open", "portal"]],
  ["ikebukuro-parco", "1F", ["portal", "shelved", "vanity"]],
  ["ikebukuro-pparco", "B2", ["portal"]],
  ["ikebukuro-pparco", "B1", ["portal"]],
  ["ikebukuro-pparco", "1F", ["portal"]],
] as const)("stocks %s %s in one draw, inside free air and clear of every existing fitting", (id, level, fixtures) => {
  const { plan, interior } = open(id, level, "high");
  try {
    const y = plan.height(level);
    const meshes = waresIn(interior.root).filter(mesh => mesh.name === `lower-wares-${level}`);
    expect(meshes).toHaveLength(1);
    const mesh = meshes[0]!, { bays, triangles } = mesh.userData.lowerWares as { bays: LowerWaresBay[]; triangles: number };
    console.info(`${id} ${level} lower wares: ${triangles} triangles / ${bays.length} bays / peak ${Math.max(...bays.map(bay => bay.triangles))}`);
    expect([...new Set(bays.map(bay => bay.fixture))].sort()).toEqual(fixtures);
    expect(triangles).toBeLessThanOrEqual(LOWER_WARES_FLOOR_BUDGET);

    const display = interior.root.getObjectByName(`retail-display-${level}`) as THREE.InstancedMesh;
    const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    const fittings = Array.from({ length: display.count }, (_, i) => {
      const matrix = new THREE.Matrix4();
      display.getMatrixAt(i, matrix);
      return unit.clone().applyMatrix4(matrix);
    }).filter(box => box.max.y - box.min.y > 0.0045); // The goods blocks flattened inside a counter's bed.
    const position = mesh.geometry.getAttribute("position"), normal = mesh.geometry.getAttribute("normal"), eps = 1e-3;
    const within = (zone: WareZone, dx: number, up: number, dz: number) => dx >= zone.x0 - eps && dx <= zone.x1 + eps &&
      up >= zone.y0 - eps && up <= zone.y1 + eps && dz >= zone.z0 - eps && dz <= zone.z1 + eps;
    for (const { x, z, facing, listing, fixture, zones, vertices: [first, count], triangles: spent } of bays) {
      const name = `${fixture} ${plan.floors.find(floor => floor.level === level)!.tenants[listing]!.ja}`;
      expect(spent, name).toBeGreaterThan(100);
      expect(spent, name).toBeLessThanOrEqual(LOWER_WARES_BAY_BUDGET);
      const strays: string[] = [];
      for (let i = first; i < first + count; i++) {
        const dx = (position.getX(i) - x) * facing, up = position.getY(i) - y, dz = position.getZ(i) - z;
        if (!zones.some(zone => within(zone, dx, up, dz))) strays.push([dx, up, dz].map(v => v.toFixed(3)).join());
      }
      expect(strays.slice(0, 5), `${name} leaves its free air`).toEqual([]);
      for (const zone of zones) {
        const box = new THREE.Box3().setFromPoints([
          new THREE.Vector3(x + facing * zone.x0, y + zone.y0, z + zone.z0), new THREE.Vector3(x + facing * zone.x1, y + zone.y1, z + zone.z1),
        ]).expandByScalar(-eps);
        const hits = fittings.filter(fitting => fitting.intersectsBox(box))
          .map(({ min, max }) => `${min.toArray().map(v => v.toFixed(3))} → ${max.toArray().map(v => v.toFixed(3))}`);
        expect(hits, `${name} zone ${JSON.stringify(zone)}`).toEqual([]);
      }
    }

    // Outward winding on both shopper sides: the material is front-sided.
    const index = mesh.geometry.index!, [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let inward = 0;
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(position, index.getX(i));
      b.fromBufferAttribute(position, index.getX(i + 1)).sub(a);
      c.fromBufferAttribute(position, index.getX(i + 2)).sub(a);
      const shading = new THREE.Vector3();
      for (let j = 0; j < 3; j++) shading.add(n.fromBufferAttribute(normal, index.getX(i + j)));
      if (b.cross(c).dot(shading) < 0) inward++;
    }
    expect(inward).toBe(0);
  } finally { interior.dispose(); }
}, 60_000);

it("leaves the phone tier, Seibu B1 and Tobu alone and releases its buffers on departure", () => {
  const phone = open("ikebukuro-parco", "B1", "low");
  try { expect(waresIn(phone.interior.root)).toEqual([]); } finally { phone.interior.dispose(); }

  const { interior } = open("seibu-ikebukuro", "B2", "high"), found = waresIn(interior.root);
  try {
    expect(found.map(mesh => mesh.name).sort()).toEqual(["lower-wares-1F", "lower-wares-B2"]);
    let released = 0;
    for (const mesh of found) {
      mesh.geometry.addEventListener("dispose", () => { released++; });
      (mesh.material as THREE.Material).addEventListener("dispose", () => { released++; });
    }
    interior.update(new THREE.PerspectiveCamera(), 0, 0, false);
    expect(released).toBe(4);
    expect(waresIn(interior.root)).toEqual([]);
  } finally { interior.dispose(); }
}, 60_000);
