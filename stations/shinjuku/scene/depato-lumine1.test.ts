// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { depatoFrontages } from "../../ikebukuro/scene/depato/layout.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import floors from "../data/depato-floors.json";
import rollout from "../data/depato-rollout.json";
import { buildDepartmentStores } from "./department-stores.ts";
import { attachDepatoPreview, depatoPreviewBundle, layouts } from "./depato.ts";

it("opens the Lumine 1 door onto seven dressed 1F fronts within the phone budget", async () => {
  const id = "lumine-1-shinjuku";
  const { buildingId, entrance } = rollout.stores.find(store => store.id === id)!;
  const sourced = floors.stores.find(store => store.id === id)!.floors.find(floor => floor.level === "1F")!.tenants;
  const plan = layouts.find(layout => layout.input.store.id === id)!;
  const floor = plan.floors.find(row => row.level === "1F")!;
  const { bundle: shipping } = loadShinjukuBundle();
  const bundle = depatoPreviewBundle(shipping);
  const resources: { dispose(): void }[] = [];
  const colliders: THREE.Object3D[] = [];
  const ctx: SceneContext = {
    THREE, bundle, enuToRenderer, quality: "low", previewNext: true,
    assetUrl: uri => uri,
    loadGlb: async () => { throw new Error("Lumine 1 test does not load GLBs"); },
    loadTexture: async () => new THREE.Texture(),
    renderer: {} as THREE.WebGLRenderer,
    mountChunk: chunk => colliders.push(...chunk.colliders!),
  };
  vi.stubGlobal("document", {
    fonts: { load: async () => [] },
    createElement() {
      const text: { value: string; x: number; y: number }[] = [];
      const paint = {
        font: "",
        measureText(value: string) { return { width: value.length * Number.parseFloat(this.font.split(" ")[1]!) / 2 }; },
        fillRect() {},
        fillText(value: string, x: number, y: number) { text.push({ value, x, y }); },
      };
      return { width: 1, height: 1, text, getContext: () => paint };
    },
  });
  const exterior = buildDepartmentStores(resource => { resources.push(resource); return resource; });
  const scene = attachDepatoPreview(ctx, {
    root: exterior, walkable: [], dispose: () => resources.forEach(resource => resource.dispose()),
  });
  try {
    const [x, z] = entrance.point;
    const [nx, nz] = entrance.inward;
    const door = new THREE.Vector3(x, entrance.elevation, z);
    const inward = new THREE.Vector3(nx, 0, nz).normalize();
    const outside = bundle.nodes.find(node => node.id === entrance.outsideNode)!;
    const approach = new THREE.Vector3(...enuToRenderer({ ...outside.position, z: outside.position.z! }));
    scene.approach!(approach);
    await Promise.resolve();
    const camera = new THREE.PerspectiveCamera(55, 390 / 844);
    camera.position.copy(door).addScaledVector(inward, -3).y += 1.35;
    camera.lookAt(door.clone().addScaledVector(inward, 4).setY(1));
    scene.setCameraFocus!(door, null, null, door);
    scene.update!(0, 0, camera);
    scene.root.updateMatrixWorld(true);

    const from = approach.clone().add(new THREE.Vector3(0, 1.15, 0));
    const delta = door.clone().addScaledVector(inward, 2).add(new THREE.Vector3(0, 1.15, 0)).sub(from);
    const ray = new THREE.Raycaster(from, delta.clone().normalize(), 0, delta.length());
    const facade = exterior.getObjectByName(`department-store:${buildingId}`)!;
    expect(ray.intersectObjects([facade, ...colliders]), "wall or fixture across the public entrance").toHaveLength(0);

    const fronts = depatoFrontages(plan, floor, bundle, plan.counters).counters;
    const dressed = fronts.filter(bay => bay.dressed || bay.kind);
    expect(sourced).toHaveLength(7);
    expect(dressed.map(bay => floor.tenants[bay.listing!]!.ja).sort()).toEqual(sourced.map(tenant => tenant.ja).sort());

    const root = scene.root.getObjectByName(`depato-interior:${id}`)!;
    let triangles = 0, draws = 0;
    const signed: number[] = [];
    const boxes: { position: THREE.Vector3; size: THREE.Vector3 }[] = [];
    root.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = object.geometry;
      const instanced = object instanceof THREE.InstancedMesh;
      triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 * (instanced ? object.count : 1);
      draws++;
      if (instanced && object.instanceColor) {
        const matrix = new THREE.Matrix4();
        for (let i = 0; i < object.count; i++) {
          object.getMatrixAt(i, matrix);
          boxes.push({ position: new THREE.Vector3().setFromMatrixPosition(matrix), size: new THREE.Vector3().setFromMatrixScale(matrix) });
        }
      }
      if (object.name === "retail-tenant-signs-1F") {
        const atlas = (object.material as THREE.MeshBasicMaterial).map!;
        const { width, height, text } = atlas.image as { width: number; height: number; text: { value: string; x: number; y: number }[] };
        const uv = geometry.getAttribute("uv");
        for (const [i, listing] of (object.userData.listings as number[]).entries()) {
          const corners = Array.from({ length: 6 }, (_, j) => new THREE.Vector2().fromBufferAttribute(uv, i * 6 + j));
          const { min, max } = new THREE.Box2().setFromPoints(corners);
          const lines = text.filter(({ x, y }) => x / width > min.x && x / width < max.x &&
            1 - y / height > min.y && 1 - y / height < max.y).map(({ value }) => value);
          expect([lines.join(" "), lines.join("")]).toContain(floor.tenants[listing]!.ja);
          signed.push(listing);
        }
      }
    });
    console.info(`Lumine 1 1F: ${triangles} triangles / ${draws} draws / ${dressed.length} dressed fronts`);
    expect(signed.sort((a, b) => a - b)).toEqual(dressed.map(bay => bay.listing!).sort((a, b) => a - b));
    for (const bay of dressed) {
      const name = floor.tenants[bay.listing!]!.ja;
      const pieces = boxes.filter(({ position }) => Math.abs(position.x - bay.x) < 1.5 && Math.abs(position.z - bay.z) < 2);
      expect(pieces.some(({ position, size }) => size.z > 1 && (position.y < door.y + 1 || size.x < 0.08 && size.y < 0.06)), `${name} counter or rail`).toBe(true);
      expect(pieces.filter(({ position, size }) => position.y > door.y + 0.55 && size.z < 0.8 && size.y < 0.8).length, `${name} goods`).toBeGreaterThanOrEqual(3);
    }
    expect(triangles).toBeLessThanOrEqual(32_000);
    expect(draws).toBeLessThanOrEqual(26);
  } finally {
    scene.dispose();
    vi.unstubAllGlobals();
  }
});
