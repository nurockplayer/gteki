// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import type { SceneContext } from "@gteki/scene-api";
import { enuToRenderer } from "@gteki/geo";
import { parseStationFiles } from "@gteki/schema";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { previewBundle } from "../../../../stations/ikebukuro/scene/depato/pilot.ts";
import { buildDepatoInterior } from "../../../../stations/ikebukuro/scene/depato/interior.ts";
import { upperGalleryPlan } from "../../../../stations/ikebukuro/scene/depato/upper-gallery.ts";
import { buildGalleryBeauty } from "../../../../stations/ikebukuro/scene/depato/gallery-beauty.ts";
import { dressDepato } from "./astraDepato.ts";

it.each(["low", "high"] as const)("fits the beauty display to the actual %s gallery finish and restores it", quality => {
  const parsed = parseStationFiles(manifest, graph, pois, tenants);
  if (!parsed.ok) throw new Error("Invalid station");
  const ctx = { THREE, bundle: previewBundle(parsed.bundle), enuToRenderer, quality, previewNext: true } as SceneContext;
  let tested = 0;
  for (const store of ["lumine-ikebukuro", "esola-ikebukuro", "seibu-ikebukuro"]) for (let n = 2; n <= 10; n++) {
    const level = n + "F", plan = upperGalleryPlan(store, level);
    if (!plan) continue;
    const features = plan.input.floorTreatments?.[level]?.features.filter(f => f.display === "beauty") ?? [];
    if (!features.length) continue;
    const room = buildDepatoInterior(ctx, plan);
    const root = new THREE.Group().add(room.root);
    const y = plan.height(level);
    let restore: (() => void) | null = null;
    try {
      const { point, facing } = features[0]!;
      room.setAvatar({ x: point[0] + 2.95 * facing!, z: point[1], y });
      room.update(new THREE.PerspectiveCamera());
      root.updateMatrixWorld(true);
      restore = dressDepato(root, quality === "high");
      const visible = root.getObjectByName(`astra-depato-display-${level}`);
      if (!(visible instanceof THREE.InstancedMesh)) throw new Error("No dressed counter on " + store + level);
      const original = visible.instanceMatrix.array.slice();
      const count = visible.parent!.children.length;
      for (const { point: [x, z], facing, listing } of features) {
        const sample = buildGalleryBeauty(THREE, visible, y, { x, z, facing: facing! }, listing, null);
        expect(sample, store + " " + level + " " + listing).toBeTruthy();
        sample!.dispose();
        expect(visible.parent!.children).toHaveLength(count);
        expect(visible.instanceMatrix.array.every((v, i) => v === original[i])).toBe(true);
        tested++;
      }
    } finally { restore?.(); room.dispose(); }
  }
  expect(tested).toBeGreaterThan(0);
});
