// The Explorer supplies the current walker via approach(), then updates the station before placing
// this frame's camera. It may step repeatedly without drawing a single floor mesh in between.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { expect, it } from "vitest";
import { createStreetContextGate, isOverviewCamera, nearAnyXZ, OTHER_GATE_LOAD_RADIUS_M, SQUARE_COLUMN_LOAD_RADIUS_M } from "./scene.ts";
import graph from "../gteki/graph.json" with { type: "json" };
import columnsFile from "./columns.json" with { type: "json" };

const top = new THREE.Vector3(113.5, 32.323, -122.5);
const streetY = 32.5;
function fixture() {
  const scene = new THREE.Scene(), root = new THREE.Group(), camera = new THREE.PerspectiveCamera();
  const fog = new THREE.Fog(0xb9c4cc, 18, 240);
  scene.add(new THREE.Group().add(root));
  scene.fog = fog;
  // Last floor draw was in the overview, or in a desktop normal/depth pass without fog.
  const gate = createStreetContextGate(root, [top], { read: () => ({ y: 300, fogged: false }) });
  return { camera, gate, scene, fog };
}

it("shows the street on an exit spawn or jump, before the follow camera moves or the floor draws", () => {
  const { gate, camera } = fixture();
  for (const previous of [300, 29.4]) {
    camera.position.y = previous;
    gate.approach(new THREE.Vector3(113.5, 32.25, -122.4)); // Exit 25 guide start in renderer coordinates
    expect(gate.visible(camera, streetY)).toBe(true);
    // A top fix lasts one step. No old exit position leaks into the next frame.
    expect(gate.visible(camera, streetY)).toBe(false);
  }
  camera.position.y = 34.9;
  for (let i = 1; i <= 7; i++) {
    gate.approach(new THREE.Vector3(113.5, 32.25 - 0.01 * i, -122.4 + 0.015 * i));
    expect(gate.visible(camera, streetY)).toBe(true);
  }
});

it("respects the host overview, underground walk, preview grade and camera-less host fallback", () => {
  const { gate, camera, scene, fog } = fixture();
  scene.fog = null;
  camera.position.y = 34.9;
  gate.approach(top);
  expect(gate.visible(camera, streetY)).toBe(false);
  scene.fog = fog;
  camera.position.y = 30;
  gate.approach(new THREE.Vector3(113.5, 26.24, -122.5));
  expect(gate.visible(camera, streetY)).toBe(false);
  expect(gate.visible(camera, 30.5)).toBe(true);
  expect(gate.visible(undefined, streetY)).toBe(false);
  const tracked = createStreetContextGate(scene, [top], { read: () => ({ y: 34.9, fogged: true }) });
  expect(tracked.visible(undefined, streetY)).toBe(true);
  camera.position.y = 29;
  expect(tracked.visible(camera, streetY)).toBe(false);
});

it("keeps the street in sight on both Exit 35 flights, without turning it on across B1", () => {
  const { gate, camera, scene } = fixture();
  // Walker positions at 186 m, the landing, and 191 m of the walk from JR Central 2.
  const flights = [
    new THREE.Vector3(147.936, 27.9, -22.947),
    new THREE.Vector3(149.941, 29.08, -21.476),
    new THREE.Vector3(151.084, 29.486, -20.638),
  ];
  for (const feet of [...flights, ...flights.slice().reverse()]) {
    camera.position.y = feet.y + 0.95;
    gate.approach(feet);
    expect(gate.visible(camera, 32.95)).toBe(true);
    expect(gate.visible(camera, 32.95)).toBe(false);
  }
  for (const other of [
    new THREE.Vector3(151.084, 26.88, -20.638), // below the upper flight
    new THREE.Vector3(151.084, 29.486, -17.638), // beyond the escalator divider
    new THREE.Vector3(145.126, 26.88, -25.082), // B1 before the stair
  ]) {
    gate.approach(other);
    expect(gate.visible(camera, 32.95)).toBe(false);
  }
  gate.approach(flights[0]!);
  expect(gate.visible(camera, null)).toBe(false);
  scene.fog = null;
  gate.approach(flights[0]!);
  expect(gate.visible(camera, 32.95)).toBe(false);
});

it("loads deferred gates and square columns immediately at Central 1 / South spawns while keeping Central 2 deferred", () => {
  const toR = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.z, -p.y);
  const nodePos = (id: string) => toR(graph.nodes.find((n) => n.id === id)!.position);
  const otherGateAnchors = ["g_jr_c1", "g_jr_s"].map(nodePos);
  const squareColumnAnchors = columnsFile.columns
    .filter((c) => c.kit === "gteki_column_square_600")
    .map((c) => new THREE.Vector3(c.centre[0]!, c.base_z, -c.centre[1]!));

  // Standing still at Central 1 or South Gate immediately matches deferred gates and nearby square columns.
  expect(nearAnyXZ(nodePos("g_jr_c1"), otherGateAnchors, OTHER_GATE_LOAD_RADIUS_M)).toBe(true);
  expect(nearAnyXZ(nodePos("g_jr_s"), otherGateAnchors, OTHER_GATE_LOAD_RADIUS_M)).toBe(true);
  expect(nearAnyXZ(nodePos("g_jr_c1"), squareColumnAnchors, SQUARE_COLUMN_LOAD_RADIUS_M)).toBe(true);
  expect(nearAnyXZ(nodePos("g_jr_s"), squareColumnAnchors, SQUARE_COLUMN_LOAD_RADIUS_M)).toBe(true);

  // Central 2 cold-open walker and camera stay clear of deferred gates and square columns.
  const cG2 = nodePos("c_g2");
  const cG2Camera = cG2.clone().add(new THREE.Vector3(0.08, 0.72, 1.54));
  expect(nearAnyXZ(cG2, otherGateAnchors, OTHER_GATE_LOAD_RADIUS_M)).toBe(false);
  expect(nearAnyXZ(cG2Camera, otherGateAnchors, OTHER_GATE_LOAD_RADIUS_M)).toBe(false);
  expect(nearAnyXZ(cG2, squareColumnAnchors, SQUARE_COLUMN_LOAD_RADIUS_M)).toBe(false);
});

it("detects overview mode for deferred kit loading and mutates shared shopBays in place", () => {
  const host = new THREE.Scene();
  const world = new THREE.Group();
  const root = new THREE.Group();
  world.add(root);
  host.add(world);
  const camera = new THREE.PerspectiveCamera();

  camera.position.set(-14, 28.6, -70);
  expect(isOverviewCamera(root, camera, 32.5)).toBe(false);

  const grid = new THREE.Object3D();
  grid.name = "overview-metric-grid";
  host.add(grid);
  expect(isOverviewCamera(root, camera, 32.5)).toBe(true);
  host.remove(grid);

  camera.position.set(0, 180, 0);
  expect(isOverviewCamera(root, camera, 32.5)).toBe(true);

  const sceneCode = readFileSync(new URL("./scene.ts", import.meta.url), "utf8");
  expect(sceneCode).toContain("shopBays.splice(0, shopBays.length, ...collectShopBays(root))");
  expect(sceneCode).not.toContain("scene.shopBays =");
});
