// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import * as portalCut from "../../../../apps/web/src/explorer/portalCut.ts";
import { loadShinjukuBundle } from "../../../shinjuku/data/bundle.ts";
import { depatoPreviewBundle, layouts as shinjukuLayouts } from "../../../shinjuku/scene/depato.ts";
import floorData from "../../data/depato-floors.json";
import manifest from "../../gteki/station.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import tenants from "../../gteki/tenants.json";
import { sunshineBundle, sunshineLayouts } from "../sunshine.ts";
import { buildDepatoInterior } from "./interior.ts";
import { buildPilotScene, ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { buildTobuInterior } from "./tobu-interior.ts";

it("keeps the Northeast B1 station passage and shopfronts outside the PARCO rollout cut", async () => {
  const ik = parseStationFiles(manifest, graph, pois, tenants);
  if (!ik.ok) throw new Error("Ikebukuro station files failed validation");
  const ctx = { THREE, bundle: previewBundle(ik.bundle), enuToRenderer, quality: "low" } as SceneContext;

  // Capture the station shell cuts before the hook builds the store interiors.
  const captured = new Error("Station shell cut regions captured");
  const cut = vi.spyOn(portalCut, "cutRegions").mockImplementationOnce(() => { throw captured; });
  try {
    const base = () => ({ root: new THREE.Group(), walkable: [], dispose() {} });
    await expect(buildPilotScene(ctx, base, [])).rejects.toBe(captured);
    const [, regions] = cut.mock.calls[0]!;
    const isCut = (point: THREE.Vector3) => regions.some(region =>
      region.bounds.containsPoint(point) && region.planes.every(plane => plane(point) >= 0));

    expect(isCut(new THREE.Vector3(89, 28.45, -119)), "PARCO B1 store interior").toBe(true);
    // Renderer-space samples from the guide edge, bay captures, and wall ray beneath the exit sign.
    const passage = {
      "passage floor by the deli": new THREE.Vector3(77.14, 28.45, -114.34),
      "guide path midpoint": new THREE.Vector3(80.75, 28.45, -111.75),
      "deli shopfront": new THREE.Vector3(74.83, 30.03, -108.97),
      "Wagashi shopfront": new THREE.Vector3(80.79, 30.03, -106.38),
      "passage wall beneath the exit sign": new THREE.Vector3(71.473, 30.249, -110.921),
    };
    expect(Object.entries(passage).filter(([, point]) => isCut(point)).map(([name]) => name)).toEqual([]);
  } finally {
    cut.mockRestore();
  }
});

it("builds tenant board atlases for every department-store preview", () => {
  const ik = parseStationFiles(manifest, graph, pois, tenants);
  if (!ik.ok) throw new Error("Ikebukuro station files failed validation");
  const previews = [
    { bundle: depatoPreviewBundle(loadShinjukuBundle().bundle), layouts: shinjukuLayouts },
    { bundle: sunshineBundle(previewBundle(ik.bundle)), layouts: [...ikebukuroDepatoLayouts(), ...sunshineLayouts()] },
  ];

  // Node has no canvas. Use full-em glyph widths to exercise the real packers conservatively.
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
    for (const { bundle, layouts } of previews) {
      for (const layout of layouts) {
        const store = layout.input.store.id;
        const ctx = { THREE, bundle, enuToRenderer, quality: store === "tobu-ikebukuro" ? "high" : "low" } as SceneContext;
        const build = store === "tobu-ikebukuro" ? buildTobuInterior : buildDepatoInterior;
        const interior = build(ctx, layout, store === "tobu-ikebukuro" ? new THREE.Texture() : undefined);
        try {
          const { level, point: [x, z] } = layout.input.entrances[0]!;
          interior.setAvatar({ x, y: layout.height(level), z });
          expect(() => interior.update(camera), store).not.toThrow();
          expect(interior.root.userData.depato, `${store} finished building`).toBeDefined();
          if (store === "tobu-ikebukuro") {
            const matrix = new THREE.Matrix4();
            const shoppers: THREE.Vector3[] = [];
            interior.root.traverse(object => {
              if (object.name !== "crowd_low") return;
              const mesh = object as THREE.InstancedMesh;
              for (let i = 0; i < mesh.count; i++) {
                mesh.getMatrixAt(i, matrix);
                shoppers.push(new THREE.Vector3().setFromMatrixPosition(matrix));
              }
            });
            expect(shoppers.length).toBeGreaterThan(1);
            const smallestGap = Math.min(...shoppers.flatMap((a, i) => shoppers.slice(i + 1).map(b => a.distanceTo(b))));
            expect(smallestGap).toBeGreaterThanOrEqual(0.5);
          }
        } finally {
          interior.dispose();
        }
      }
    }
  } finally {
    vi.unstubAllGlobals();
  }
}, 30_000);

it("keeps Lumine standing and riding phone-low within budget with every sourced fascia and clear public nodes", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "lumine-ikebukuro")!;
  const source = floorData.stores.find(store => store.id === plan.input.store.id)!;
  const { root, setAvatar, update, colliders, dispose } = buildDepatoInterior(ctx, plan);
  const camera = new THREE.PerspectiveCamera();
  const { x, from, to } = plan.stair;
  const [doorX, doorZ] = plan.input.entrances[0]!.point;
  try {
    for (const { state, level, avatar, maxTriangles, maxDraws } of [
      { state: "B1 standing", level: "B1", avatar: { x: x + 0.95, y: plan.height("B1"), z: to + 1 }, maxTriangles: 32_000, maxDraws: 26 },
      { state: "1F standing", level: "1F", avatar: { x: doorX, y: plan.height("1F"), z: doorZ }, maxTriangles: 22_000, maxDraws: 23 },
      { state: "B1 to 1F ride", level: "B1", avatar: { x: x - 0.95, y: (plan.height("B1") + plan.height("1F")) / 2, z: (from + to) / 2 }, maxTriangles: 40_000, maxDraws: 29 },
    ]) {
      const sourced = source.floors.find(floor => floor.level === level)!.tenants;
      setAvatar(avatar);
      update(camera);
      let triangles = 0, draws = 0;
      const listings: number[] = [];
      root.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const geometry = object.geometry;
        triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 *
          (object instanceof THREE.InstancedMesh ? object.count : 1);
        draws++;
        if (object.name === `retail-tenant-signs-${level}` &&
            (level === "B1" ? object.material instanceof THREE.MeshBasicMaterial && object.material.transparent :
              object.getObjectByName("retail-tenant-end-signs-1F"))) {
          listings.push(...object.userData.listings);
        }
      });
      console.info(`Lumine ${state} phone-low: ${triangles} triangles / ${draws} draws / ${listings.length} of ${sourced.length} names`);
      expect(listings.sort((a, b) => a - b), state).toEqual(sourced.map((_, i) => i));
      expect(triangles, state).toBeLessThanOrEqual(maxTriangles);
      expect(draws, state).toBeLessThanOrEqual(maxDraws);
    }

    const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, 2.45);
    const publicIds = new Set(station.bundle.nodes.map(node => node.id));
    for (const { id, position } of bundle.nodes) {
      if (!publicIds.has(id) && !id.startsWith("depato-lumine")) continue;
      if (position.z == null || !plan.floors.some(floor => Math.abs(position.z! - plan.height(floor.level)) < 1) ||
          !plan.contains([position.x, -position.y])) continue;
      ray.ray.origin.set(position.x, position.z + 2.5, -position.y);
      expect(ray.intersectObjects(colliders, false), id).toHaveLength(0);
    }
  } finally {
    dispose();
  }
});
