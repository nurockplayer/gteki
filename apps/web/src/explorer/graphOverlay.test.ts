import * as THREE from "three";
import { expect, it } from "vitest";
import { createRouter } from "@gteki/navigation";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";
import { Explorer } from "./explorer.ts";
import { buildGraphView } from "./graphView.ts";

it("attaches the graph overlay only while it is on", () => {
  const bundle = createSyntheticBundle([syntheticEdge("start-a", "start", "a")]);
  const graph = buildGraphView(bundle, createRouter(bundle));
  const overlays = new THREE.Group();
  const scene = new THREE.Scene();
  const stationScene = { root: new THREE.Group() };
  scene.add(overlays, stationScene.root);
  const explorer = Object.assign(Object.create(Explorer.prototype), { graph, overlays, scene, stationScene }) as Explorer;
  const children = [...graph.overlay.children];

  explorer.setGraphOverlay(false);
  expect(explorer.graphOverlayOn).toBe(false);
  expect(scene.getObjectById(graph.overlay.id)).toBeUndefined();

  explorer.setGraphOverlay(true);
  expect(explorer.graphOverlayOn).toBe(true);
  expect(scene.getObjectById(graph.overlay.id)).toBe(graph.overlay);
  expect(graph.overlay.children).toEqual(children);

  explorer.setGraphOverlay(false);
  expect(explorer.graphOverlayOn).toBe(false);
  expect(scene.getObjectById(graph.overlay.id)).toBeUndefined();
  graph.dispose();
});
