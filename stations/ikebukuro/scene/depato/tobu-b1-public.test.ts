// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import floorData from "../../data/depato-floors.json";
import manifest from "../../gteki/station.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import tenants from "../../gteki/tenants.json";
import { depatoFrontages } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { buildTobuInterior } from "./tobu-interior.ts";

it("keeps Tobu crowds visible and B1 preview geometry off public graph nodes", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const plan = ikebukuroDepatoLayouts().find(p => p.input.store.id === "tobu-ikebukuro")!;
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low" } as SceneContext;
  const interior = buildTobuInterior(ctx, plan);
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({
        font: "",
        measureText(text: string) { return { width: text.length * Number(this.font.match(/([\d.]+)px/)![1]) }; },
        fillRect() {},
        fillText() {},
      }),
    }),
  });
  try {
    const camera = new THREE.PerspectiveCamera();
    for (const { level } of plan.floors) {
      const bank = plan.bank(level);
      interior.setAvatar({ x: bank.x, y: plan.height(level), z: bank.from - 2 });
      interior.update(camera);
      const shoppers: THREE.InstancedMesh[] = [];
      let compact = false;
      interior.root.traverseVisible(object => {
        if (!(object instanceof THREE.InstancedMesh)) return;
        if (object.parent?.name === "ikebukuro_crowd") shoppers.push(object);
        if (object.geometry instanceof THREE.CircleGeometry) compact = true;
      });
      expect(compact, level).toBe(true);
      expect(shoppers.some(mesh => mesh.count > 0), level).toBe(true);
    }
    interior.setAvatar({ x: plan.stair.x, y: plan.height("B1"), z: plan.stair.to + 2 });
    interior.update(camera);
    const floor = interior.root.getObjectByName("retail-floor-B1") as THREE.Mesh;
    const shell = interior.root.getObjectByName("retail-shell-B1") as THREE.Mesh;
    const top = plan.height("1F") - 0.01;
    const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, top - plan.height("B1") + 0.01);
    const surfaces: [string, THREE.Mesh[]][] = [
      ["floor", [floor]],
      ["shell", [shell]],
      ["walkable", interior.walkable],
      ["collider", interior.colliders],
    ];
    const overlaps = station.bundle.nodes.filter(node => node.floorId === "b1").flatMap(node => {
      const [x, , z] = enuToRenderer({ ...node.position, z: node.position.z! });
      ray.ray.origin.set(x, top, z);
      return surfaces.filter(([, meshes]) => ray.intersectObjects(meshes, false).length)
        .map(([kind]) => `${node.id}: ${kind}`);
    });
    expect(overlaps).toEqual([]);

    // Vertical rays miss upright signs. Check tenant signs and store board batches.
    const boardBounds = new THREE.Box3();
    interior.root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const storeBoard = object.name.startsWith("retail-board-B1-");
      const canvasSign = object.material.map instanceof THREE.CanvasTexture;
      if (!storeBoard && !canvasSign) return;
      const bounds = new THREE.Box3().setFromBufferAttribute(object.geometry.getAttribute("position"));
      if (storeBoard || (bounds.min.y > plan.height("B1") && bounds.max.y < top)) boardBounds.union(bounds);
    });
    const hall = plan.plate("B1").bounds;
    expect(boardBounds.isEmpty()).toBe(false);
    expect(boardBounds.min.x).toBeGreaterThanOrEqual(hall.left);
    expect(boardBounds.max.x).toBeLessThanOrEqual(hall.right);
    expect(boardBounds.min.z).toBeGreaterThanOrEqual(hall.front);
    expect(boardBounds.max.z).toBeLessThanOrEqual(hall.back);
  } finally {
    interior.dispose();
    vi.unstubAllGlobals();
  }
});

it("dresses each sourced Tobu 1F name at the next-preview arrival within the phone budget", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const id = "tobu-ikebukuro";
  const level = "1F";
  const sourced = floorData.stores.find(store => store.id === id)!.floors.find(floor => floor.level === level)!.tenants;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === id)!;
  const floor = plan.floors.find(row => row.level === level)!;
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const { counters } = depatoFrontages(plan, floor, bundle, plan.plate(level).counters);
  const interior = buildTobuInterior(ctx, plan);
  type Ink = { value: string; x: number; y: number };
  vi.stubGlobal("document", {
    createElement() {
      const ink: Ink[] = [];
      return { width: 1, height: 1, ink, getContext: () => ({
        font: "",
        measureText(value: string) {
          const px = Number(this.font.match(/([\d.]+)px/)![1]);
          return { width: [...value].reduce((width, char) => width + (/^[\x00-\x7f]$/.test(char) ? px * 0.55 : px), 0) };
        },
        fillRect() {},
        fillText(value: string, x: number, y: number) { ink.push({ value, x, y }); },
      }) };
    },
  });
  try {
    const entrance = plan.input.entrances.find(door => door.level === level)!;
    const y = plan.height(level);
    const door = new THREE.Vector3(entrance.point[0], y, entrance.point[1]);
    const inward = new THREE.Vector3(entrance.inward![0], 0, entrance.inward![1]);
    const avatar = door.clone().addScaledVector(inward, 2);
    const camera = new THREE.PerspectiveCamera(55, 390 / 844, 0.05, 120);
    camera.position.copy(avatar).addScaledVector(inward, -3).y += 1.35;
    camera.lookAt(avatar.clone().addScaledVector(inward, 5).setY(y + 1));
    camera.updateMatrixWorld();
    interior.setAvatar(avatar);
    interior.update(camera);
    interior.root.updateMatrixWorld(true);

    let triangles = 0, draws = 0;
    const signs: { listing: number; text: string; center: THREE.Vector3 }[] = [];
    const boxes: { center: THREE.Vector3; size: THREE.Vector3 }[] = [];
    const matrix = new THREE.Matrix4();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
    interior.root.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = object.geometry;
      const instanced = object instanceof THREE.InstancedMesh;
      if (frustum.intersectsObject(object)) {
        const material = object.material as THREE.Material;
        const passes = material.transparent && material.side === THREE.DoubleSide && !material.forceSinglePass ? 2 : 1;
        triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 * (instanced ? object.count : 1) * passes;
        draws += passes;
      }
      if (instanced && object.instanceColor && geometry instanceof THREE.BoxGeometry) {
        for (let i = 0; i < object.count; i++) {
          object.getMatrixAt(i, matrix);
          boxes.push({ center: new THREE.Vector3().setFromMatrixPosition(matrix), size: new THREE.Vector3().setFromMatrixScale(matrix) });
        }
      }
      if (object.name !== `retail-tenant-signs-${level}`) return;
      const { width, height, ink } = (object.material as THREE.MeshBasicMaterial).map!.image as { width: number; height: number; ink: Ink[] };
      const position = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
      for (const [i, listing] of (object.userData.listings as number[]).entries()) {
        const vertices = Array.from({ length: 6 }, (_, j) => i * 6 + j);
        const slot = new THREE.Box2().setFromPoints(vertices.map(j => new THREE.Vector2().fromBufferAttribute(uv, j)));
        const text = ink.filter(({ x, y }) => slot.containsPoint(new THREE.Vector2(x / width, 1 - y / height)))[0]!.value;
        const center = new THREE.Box3().setFromPoints(vertices.map(j => new THREE.Vector3().fromBufferAttribute(position, j))).getCenter(new THREE.Vector3());
        signs.push({ listing, text, center });
      }
    });
    console.info(`Tobu ${level} phone-low arrival: ${triangles} triangles / ${draws} draws / ${signs.length} of ${sourced.length} names`);
    const dressed = counters.filter(bay => bay.dressed || bay.kind);
    expect(dressed.map(bay => floor.tenants[bay.listing!]!.ja).sort()).toEqual(sourced.map(tenant => tenant.ja).sort());
    expect(signs.map(sign => sign.text).sort()).toEqual(sourced.map(tenant => tenant.ja).sort());
    for (const bay of dressed) {
      const { ja } = floor.tenants[bay.listing!]!;
      const sign = signs.find(sign => sign.listing === bay.listing)!;
      expect(Math.hypot(sign.center.x - bay.x, sign.center.z - bay.z), ja).toBeLessThan(0.6);
      const pieces = boxes.filter(({ center }) => Math.abs(center.x - bay.x) < 1.6 && Math.abs(center.z - bay.z) < 1.9);
      const counter = pieces.some(({ center, size }) => center.y < y + 1 && size.x > 0.5 && size.z > 1.5);
      const rail = pieces.some(({ center, size }) => center.y > y + 1.6 && size.x < 0.09 && size.y < 0.1 && size.z > 1.5);
      expect(counter || rail, `${ja} counter or rail`).toBe(true);
      expect(pieces.filter(({ center, size }) => center.y > y + 0.55 && size.x > 0.07 && size.z < 0.8).length, `${ja} goods`).toBeGreaterThanOrEqual(3);
    }
    expect(triangles).toBeLessThanOrEqual(32_000);
    expect(draws).toBeLessThanOrEqual(26);
  } finally {
    interior.dispose();
    vi.unstubAllGlobals();
  }
});
