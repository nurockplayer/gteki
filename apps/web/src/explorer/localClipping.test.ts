// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { stubRenderer } from "../../../../packages/godot/src/headless-dom.ts";
import { loadBundle } from "../../../../packages/godot/src/load-bundle.ts";
import { loadScene } from "../../../../packages/godot/src/route-clip-audit.ts";
import { createRouter } from "../../../../packages/navigation/src/index.ts";
import * as liveScene from "./liveScene.ts";
import { CameraCut } from "./cameraCut.ts";
import { Explorer } from "./explorer.ts";
import { InteractionController } from "./interaction.ts";
import { OverviewLook } from "./overviewLook.ts";
import { disposePortalCuts, type PortalCutResources } from "./portalCut.ts";
import { StationCaches } from "./stationCaches.ts";
import { StreetBackdrop } from "./streetBackdrop.ts";

it("enables renderer local clipping when the Ikebukuro scene loads", async () => {
  const bundle = await loadBundle("stations/ikebukuro");
  const street = new StreetBackdrop();
  const built = await loadScene("ikebukuro", bundle, "low", false);
  const renderer = Object.assign(stubRenderer(), { localClippingEnabled: false });
  const portalCutResources: PortalCutResources = {
    geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [],
  };
  const cameraCut = new CameraCut();
  const noop = () => {};
  // Run the real station loader on the headlessly built scene without starting the browser UI or render loop.
  const explorer = Object.create(Explorer.prototype) as Explorer;
  Object.assign(explorer, {
    renderer, street, portalCutResources, cameraCut,
    loadGeneration: 0, quality: "low", mode: "walk",
    scene: new THREE.Scene(), world: new THREE.Group(), overlays: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(), minimapSigns: [], minimapSignRects: [],
    overviewLook: new OverviewLook(), interactionController: new InteractionController([]),
    stationCaches: new StationCaches(),
    catLight: { rim: { value: new THREE.Color() }, fur: { value: 1 } },
    clearStation: noop, applyLighting: noop, attachZone: noop, attachShadows: noop,
    skinStation: noop, buildOccluders: noop, setupComposer: noop, frameAll: noop,
  });
  const build = vi.spyOn(liveScene, "buildLiveScene");
  try {
    await explorer.loadStation({
      key: "ikebukuro", bundle, scene: { buildScene: () => built },
      issues: [], sceneImportError: null, assetUrls: new Map(),
    }, createRouter(bundle));
    expect(build).toHaveBeenCalledWith(expect.objectContaining({ replayCompatibleMeshes: true }));
    expect(renderer.localClippingEnabled, "The explorer must apply the railway overlay's clipping planes").toBe(true);
  } finally {
    build.mockRestore();
    explorer["stairwellCut"]?.dispose();
    cameraCut.clear();
    disposePortalCuts(portalCutResources);
    built.dispose();
    street.dispose();
  }
}, 30_000);
