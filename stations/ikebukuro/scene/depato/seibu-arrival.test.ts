// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import floorData from "../../data/depato-floors.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { buildDepatoInterior } from "./interior.ts";
import { depatoFrontages } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";

it("opens onto dressed Seibu B1F rows from the South Passage within the phone-low budget", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const id = "seibu-ikebukuro", level = "B1";
  const sourced = floorData.stores.find(store => store.id === id)!.floors.find(floor => floor.level === level)!.tenants;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === id)!;
  const floor = plan.floors.find(row => row.level === level)!;
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const entrance = plan.input.entrances.find(door => door.outsideNode === "sp_e")!;
  const door = bundle.nodes.find(node => node.id === `depato-${id}-${level}-door0`)!;
  const inside = bundle.nodes.find(node => node.id === `depato-${id}-${level}-inside0`)!;
  expect(entrance.level).toBe(level);
  expect(bundle.edges.some(edge => edge.from === entrance.outsideNode && edge.to === door.id)).toBe(true);
  const avatar = new THREE.Vector3(...enuToRenderer({ ...inside.position, z: inside.position.z! }));
  const threshold = new THREE.Vector3(...enuToRenderer({ ...door.position, z: door.position.z! }));
  const inward = avatar.clone().sub(threshold).normalize();
  const camera = new THREE.PerspectiveCamera(55, 390 / 844, 0.05, 120);
  camera.position.copy(avatar).addScaledVector(inward, -3).y += 1.35;
  camera.lookAt(avatar.clone().addScaledVector(inward, 5).add(new THREE.Vector3(0, 1, 0)));
  camera.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));

  // Capture the real atlas painter's text and check which sign quad receives it.
  type Ink = { text: string; x: number; y: number };
  vi.stubGlobal("document", {
    createElement() {
      const ink: Ink[] = [];
      return { width: 1, height: 1, ink, getContext: () => ({
        font: "",
        measureText(text: string) {
          const px = Number(this.font.match(/([\d.]+)px/)![1]);
          return { width: [...text].reduce((width, char) => width + (/^[\x00-\x7f]$/.test(char) ? px * 0.55 : px), 0) };
        },
        fillRect() {},
        fillText(text: string, x: number, y: number) { ink.push({ text, x, y }); },
      }) };
    },
  });
  const interior = buildDepatoInterior(ctx, plan);
  try {
    interior.setAvatar(avatar);
    interior.update(camera);
    interior.root.updateMatrixWorld(true);
    const { counters, width } = depatoFrontages(plan, floor, bundle, plan.counters);
    const signs: { listing: number; text: string[]; center: THREE.Vector3 }[] = [];
    const boxes: { center: THREE.Vector3; size: THREE.Vector3 }[] = [];
    const matrix = new THREE.Matrix4();
    let triangles = 0, draws = 0;
    interior.root.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = object.geometry;
      const instanced = object instanceof THREE.InstancedMesh;
      if (!object.frustumCulled || frustum.intersectsObject(object)) {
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
        const text = ink.filter(line => slot.containsPoint(new THREE.Vector2(line.x / width, 1 - line.y / height))).map(line => line.text);
        const center = new THREE.Box3().setFromPoints(vertices.map(j => new THREE.Vector3().fromBufferAttribute(position, j))).getCenter(new THREE.Vector3());
        signs.push({ listing, text, center });
      }
    });
    const dressed = counters.filter(bay => bay.dressed);
    console.info(`Seibu B1F phone-low arrival: ${triangles} triangles / ${draws} draws / ${dressed.length} of ${sourced.length} dressed fronts`);
    for (const side of [-1, 1]) {
      const row = dressed.filter(bay => Math.sign(bay.x - avatar.x) === side && bay.facing === -side && Math.abs(bay.x - avatar.x) < 4.5);
      expect(row.some(bay => bay.z > avatar.z && bay.z <= avatar.z + 10), `counter starts at the entrance on side ${side}`).toBe(true);
      expect(row.filter(bay => bay.z > avatar.z && bay.z <= avatar.z + 19).length, `counter row on side ${side}`).toBeGreaterThanOrEqual(3);
    }
    expect(dressed.map(bay => floor.tenants[bay.listing!]!.ja).sort()).toEqual(sourced.map(tenant => tenant.ja).sort());
    expect(signs.map(sign => sign.text[0]).sort()).toEqual(sourced.map(tenant => tenant.ja).sort());
    for (const bay of dressed) {
      const { ja } = floor.tenants[bay.listing!]!;
      const sign = signs.find(sign => sign.listing === bay.listing)!;
      expect(Math.hypot(sign.center.x - bay.x, sign.center.z - bay.z), `${ja} name panel`).toBeLessThan(0.6);
      const span = bay.showcaseWidth ?? width;
      const pieces = boxes.filter(({ center }) => Math.abs(center.x - bay.x) < 0.55 && Math.abs(center.z - bay.z) < span / 2);
      expect(pieces.some(({ center, size }) => center.y < avatar.y + 0.55 && size.x > 0.5 && size.z >= span - 0.17), `${ja} counter`).toBe(true);
      expect(pieces.filter(({ center, size }) => center.y > avatar.y + 0.57 && center.y < avatar.y + 1 && size.x < 0.3 && size.z < 0.35).length,
        `${ja} goods`).toBeGreaterThanOrEqual(3);
    }
    expect(triangles).toBeLessThanOrEqual(32_000);
    expect(draws).toBeLessThanOrEqual(26);
  } finally {
    interior.dispose();
    vi.unstubAllGlobals();
  }
});
