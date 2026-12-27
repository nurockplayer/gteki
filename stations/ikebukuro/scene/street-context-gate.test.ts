// The Explorer supplies the current walker via approach(), then updates the station before placing
// this frame's camera. It may step repeatedly without drawing a single floor mesh in between.
import * as THREE from "three";
import { expect, it } from "vitest";
import { createStreetContextGate } from "./scene.ts";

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
