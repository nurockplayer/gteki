// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import floors from "../data/depato-floors.json";
import rollout from "../data/depato-rollout.json";
import { buildDepartmentStores } from "./department-stores.ts";
import { attachDepatoPreview, depatoPreviewBundle } from "./depato.ts";

type PaintedText = { value: string; x: number; y: number; size: number };

it("opens the Odakyu door onto every sourced 1F front within the phone budget", async () => {
  const id = "odakyu-shinjuku";
  const { buildingId, entrance } = rollout.stores.find(store => store.id === id)!;
  const sourced = floors.stores.find(store => store.id === id)!.floors.find(floor => floor.level === "1F")!.tenants;
  const { bundle: shipping } = loadShinjukuBundle();
  const bundle = depatoPreviewBundle(shipping);
  const resources: { dispose(): void }[] = [];
  const colliders: THREE.Object3D[] = [];
  const ctx: SceneContext = {
    THREE, bundle, enuToRenderer, quality: "low", previewNext: true,
    assetUrl: uri => uri,
    loadGlb: async () => { throw new Error("Odakyu test does not load GLBs"); },
    loadTexture: async () => new THREE.Texture(),
    renderer: {} as THREE.WebGLRenderer,
    mountChunk: chunk => colliders.push(...chunk.colliders!),
  };
  vi.stubGlobal("document", {
    fonts: { load: async () => [] },
    createElement() {
      const text: PaintedText[] = [];
      const paint = {
        font: "",
        measureText(value: string) { return { width: value.length * Number.parseFloat(this.font.split(" ")[1]!) }; },
        fillRect() {},
        fillText(value: string, x: number, y: number) { text.push({ value, x, y, size: Number.parseFloat(this.font.split(" ")[1]!) }); },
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
    camera.lookAt(door.clone().addScaledVector(inward, 4).add(new THREE.Vector3(0, 1, 0)));
    scene.setCameraFocus!(door, null, null, door);
    scene.update!(0, 0, camera);
    scene.root.updateMatrixWorld(true);

    const waist = new THREE.Vector3(0, 0.78, 0);
    const from = approach.clone().add(waist);
    const delta = door.clone().addScaledVector(inward, 2).add(waist).sub(from);
    const ray = new THREE.Raycaster(from, delta.clone().normalize(), 0, delta.length());
    const facade = exterior.getObjectByName(`department-store:${buildingId}`)!;
    expect(ray.intersectObjects([facade, ...colliders]), "wall or fixture across the public entrance").toHaveLength(0);

    const root = scene.root.getObjectByName(`depato-interior:${id}`)!;
    // Match the phone arrival used for the art-direction still.
    const arrival = new THREE.PerspectiveCamera(82, 390 / 844, 0.05, 150);
    arrival.position.set(-44.277, 0.97, -588.496);
    arrival.lookAt(arrival.position.clone().add(new THREE.Vector3(0.944, -0.02, -0.33)));
    arrival.updateMatrixWorld();
    const screenBounds = (vertices: THREE.Vector3[]) => new THREE.Box2().setFromPoints(vertices.map(vertex => {
      const projected = vertex.clone().project(arrival);
      return new THREE.Vector2(projected.x, projected.y);
    }));
    let triangles = 0, draws = 0;
    const signs: { listing: number; center: THREE.Vector3; normal: THREE.Vector3; bounds: THREE.Box2; side: THREE.Side }[] = [];
    const boxes: { position: THREE.Vector3; size: THREE.Vector3; tilted: boolean }[] = [];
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
          boxes.push({ position: new THREE.Vector3().setFromMatrixPosition(matrix), size: new THREE.Vector3().setFromMatrixScale(matrix),
            tilted: Math.abs(matrix.elements[6]!) > 0.01 });
        }
      }
      if (object.name === "retail-tenant-signs-1F") {
        const material = object.material as THREE.MeshBasicMaterial;
        const atlas = material.map!;
        const { width, height, text } = atlas.image as { width: number; height: number; text: PaintedText[] };
        const uv = geometry.getAttribute("uv");
        const position = geometry.getAttribute("position");
        for (const [i, listing] of (object.userData.listings as number[]).entries()) {
          const corners = Array.from({ length: 6 }, (_, j) => new THREE.Vector2().fromBufferAttribute(uv, i * 6 + j));
          const { min, max } = new THREE.Box2().setFromPoints(corners);
          const painted = text.filter(({ x, y }) => x / width > min.x && x / width < max.x &&
            1 - y / height > min.y && 1 - y / height < max.y);
          const primary = Math.max(...painted.map(line => line.size));
          const lines = painted.filter(line => line.size === primary).map(line => line.value);
          expect([lines.join(" "), lines.join("")]).toContain(sourced[listing]!.ja);
          const vertices = Array.from({ length: 6 }, (_, j) => new THREE.Vector3()
            .fromBufferAttribute(position, i * 6 + j).applyMatrix4(object.matrixWorld));
          const center = new THREE.Box3().setFromPoints(vertices).getCenter(new THREE.Vector3());
          const normal = new THREE.Vector3().fromBufferAttribute(geometry.getAttribute("normal"), i * 6)
            .transformDirection(object.matrixWorld);
          signs.push({ listing, center, normal, bounds: screenBounds(vertices), side: material.side });
        }
      }
    });
    const facingArrival = signs.filter(({ center, normal }) => {
      const ndc = center.clone().project(arrival);
      return Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z)) < 1 &&
        normal.dot(arrival.position.clone().sub(center)) > 0;
    });
    const nearestX = Math.min(...facingArrival.map(({ center }) => center.x));
    const nearest = facingArrival.filter(({ center }) => Math.abs(center.x - nearestX) < 0.01);
    const displayTypes = new Set(nearest.map(({ center }) => {
      const goods = boxes.filter(({ position, size }) => Math.abs(position.x - center.x) < 0.95 &&
        Math.abs(position.z - center.z) < 0.67 && position.y > door.y + 0.93 && position.y < door.y + 1.45 && size.z < 0.35);
      if (goods.some(({ size }) => size.y > 0.26 && size.x > 0.18)) return "luggage";
      if (goods.some(({ tilted }) => tilted)) return "jewellery";
      if (goods.some(({ size }) => size.x > 0.24 && size.y < 0.035 && size.z < 0.08)) return "watch";
      return undefined;
    }).filter(type => type !== undefined));
    expect.soft([...displayTypes].sort(), nearest.map(({ listing }) => sourced[listing]!.ja).join(", "))
      .toEqual(["jewellery", "luggage", "watch"]);
    expect.soft(signs.every(({ side }) => side === THREE.FrontSide), "reversed text visible from behind a name plate").toBe(true);
    expect.soft(nearest.some(({ bounds }, i) => nearest.slice(i + 1).some(plate => bounds.intersectsBox(plate.bounds))),
      "nearest-row name plates overlap in the phone arrival view").toBe(false);
    expect(signs.map(sign => sign.listing).sort((a, b) => a - b)).toEqual([...sourced.keys()]);
    const usedCounters = new Set<typeof boxes[number]>();
    for (const { listing, center } of signs) {
      const name = sourced[listing]!.ja;
      const counter = boxes.find(({ position, size }) => Math.abs(position.x - center.x) < 0.65 &&
        Math.abs(position.z - center.z) < 0.01 && size.x > 0.75 && size.z > 1 &&
        size.y > 0.5 && position.y < door.y + 0.55);
      expect(counter, `${name} counter`).toBeDefined();
      expect(usedCounters.has(counter!), `${name} has its own counter`).toBe(false);
      usedCounters.add(counter!);
      const goods = boxes.filter(({ position, size }) =>
        Math.abs(position.x - counter!.position.x) < counter!.size.x / 2 &&
        Math.abs(position.z - counter!.position.z) < counter!.size.z / 2 &&
        position.y > door.y + 0.6 && position.y < door.y + 1.35 &&
        size.x > 0.07 && size.y < 0.4 && size.z > 0.08 && size.z < 0.35);
      expect(goods.length, `${name} goods`).toBeGreaterThanOrEqual(3);
    }
    expect(triangles).toBeLessThanOrEqual(32_000);
    expect(draws).toBeLessThanOrEqual(26);
    console.info(`Odakyu 1F: ${triangles} triangles / ${draws} draws / ${signs.length} dressed fronts`);
  } finally {
    scene.dispose();
    vi.unstubAllGlobals();
  }
});
