// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { StationBundle } from "@gteki/schema";
import { WALKER_BODY, type StationScene } from "@gteki/scene-api";
import { FOLLOW_CAT, followPose } from "../../../apps/web/src/explorer/followCamera.ts";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castAll, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { loadScene } from "../../../packages/godot/src/route-clip-audit.ts";

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const golden = (read("../../../tests/e2e/golden-cameras.json").cameras as {
  id: string; position: { x: number; y: number; z: number }; headingDeg: number; pitch: number; firstPerson?: boolean;
}[]).find(camera => camera.id === "ike-x39")!;
const RISER = 0.19;
const BODY = { radius: 0.25, height: 1.0 };

let bundle: StationBundle, scene: StationScene, ground: THREE.Object3D[], rails: THREE.Mesh<THREE.CylinderGeometry>[];
beforeAll(async () => {
  bundle = await loadBundle("stations/ikebukuro");
  scene = await loadScene("ikebukuro", bundle, "high", false);
  ground = explorerTargets(scene.walkable, [], []).ground;
  prepareRayTrees(ground);
  const shell = scene.root.getObjectByName("ikebukuro-exit-stair-enclosures")!;
  rails = shell.children.filter(child => child instanceof THREE.Mesh && child.geometry instanceof THREE.CylinderGeometry) as typeof rails;
}, 60_000);
afterAll(() => scene?.dispose?.());

it("joins every x39 landing to its flight and to the slab beside it", () => {
  const down = new THREE.Vector3(0, -1, 0), misses: string[] = [];
  const probe = (name: string, x: number, y: number, ...heights: number[]) => {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, heights[0]! + 0.5, -y), down, 0, 1);
    const hit = castAll(ray, ground)[0]?.point.y;
    if (hit === undefined || !heights.some(height => Math.abs(hit - height) <= RISER)) misses.push(`${name} ${x.toFixed(2)},${y.toFixed(2)}: ${hit}`);
  };
  // Surveyed tread edges a → b in ENU, with the surveyed heights right and left of that direction. The first
  // step of the middle flight is 0.327 m high in the survey (floor 29.86, first nosing 30.187).
  for (const [name, right, left, ax, ay, bx, by] of [
    ["upper landing / upper flight", 32.646, 32.646, 172.431, -178.354, 172.993, -179.753],
    ["middle landing / upper flight", 31.41, 31.565, 170.802, -178.512, 171.364, -179.912],
    ["middle landing / middle flight", 31.07, 31.22, 170.414, -181.159, 171.302, -179.986],
    ["lower landing / middle flight", 29.86, 30.187, 171.657, -182.1, 172.545, -180.926],
    ["lower landing / lower flight", 29.86, 29.86, 172.576, -180.882, 173.782, -181.801],
    ["floor / lower flight", 29.487, 29.3, 173.047, -180.264, 174.253, -181.183],
  ] as const) {
    const width = Math.hypot(bx - ax, by - ay);
    // Across the edge; the upper flight's nosings are skewed in the survey, so follow its sides (due east) there.
    const [nx, ny] = name.endsWith("upper flight") ? [1, 0] : [-(by - ay) / width, (bx - ax) / width];
    for (let across = 0.04 * width; across <= 0.96 * width; across += 0.05) {
      for (let along = -0.2; along <= 0.201; along += 0.05) {
        const t = across / width;
        probe(name, ax + (bx - ax) * t + nx * along, ay + (by - ay) * t + ny * along, ...(Math.abs(along) < 0.01 ? [right, left] : [along < 0 ? right : left]));
      }
    }
  }
  // The lower landing's slab reaches the surveyed wall (173.252 … 173.375 … the flight's side) beside the lower flight.
  const corner = new THREE.Triangle(new THREE.Vector3(172.9, -179.8, 0), new THREE.Vector3(173.36, -179.83, 0), new THREE.Vector3(172.9, -180.43, 0));
  for (let x = 172.91; x < 173.36; x += 0.05) for (let y = -180.43; y < -179.8; y += 0.05) {
    if (corner.containsPoint(new THREE.Vector3(x, y, 0))) probe("lower landing / wall beside the lower flight", x, y, 29.84);
  }
  expect(misses).toEqual([]);

  // Nothing in the golden view looks through the stairwell. The pose is the walker's own eyes when the entry says so,
  // else the default cat boom, unobstructed.
  const { position: p, headingDeg, pitch, firstPerson } = golden;
  const yaw = -headingDeg * Math.PI / 180;
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.05, 100);
  if (firstPerson) {
    camera.position.set(p.x, p.z + WALKER_BODY.eyeM, -p.y);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
  } else {
    const pose = followPose(new THREE.Vector3(p.x, p.z + FOLLOW_CAT.pivotY, -p.y), yaw, pitch,
      FOLLOW_CAT.shoulder, FOLLOW_CAT.lift, FOLLOW_CAT.drop);
    camera.position.copy(pose.pivot).addScaledVector(pose.back, FOLLOW_CAT.distance);
    camera.lookAt(pose.target);
  }
  camera.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(), visible: THREE.Mesh[] = [];
  scene.root.traverseVisible(o => { if (o instanceof THREE.Mesh && ray.layers.test(o.layers)) visible.push(o); });
  const open: number[][] = [];
  for (let i = 0; i < 64; i++) for (let j = 0; j < 40; j++) {
    ray.setFromCamera(new THREE.Vector2((i + 0.5) / 32 - 1, 1 - (j + 0.5) / 20), camera);
    // The stairwell is under 9 m across: a hit past that shows through an opening.
    if (!((castAll(ray, visible)[0]?.distance ?? Infinity) < 9)) open.push([i, j]);
  }
  expect(open, "see-through cells of the 64 × 40 golden frame").toEqual([]);
}, 60_000);

/** Clear space between an upright body and the nearest rail or post, in metres (negative: it stands in one). */
function railClearance(feet: THREE.Vector3) {
  let nearest = Infinity;
  const point = new THREE.Vector3();
  for (const rail of rails) for (let i = 0; i <= 200; i++) {
    point.set(0, i / 200 - 0.5, 0).applyMatrix4(rail.matrixWorld);
    if (point.y < feet.y || point.y > feet.y + BODY.height) continue;
    nearest = Math.min(nearest, Math.hypot(point.x - feet.x, point.z - feet.z) - rail.geometry.parameters.radiusTop - BODY.radius);
  }
  return nearest;
}

it("keeps rails and posts out of a visitor standing at x39", () => {
  const node = bundle.nodes.find(n => n.id === "x39")!.position;
  for (const [name, { x, y, z }] of [["ike-x39 position", golden.position], ["x39 node", node]] as const) {
    expect(railClearance(new THREE.Vector3(x, z!, -y)), name).toBeGreaterThan(0);
  }
});

it("keeps rails and posts clear of the walk line on the upper and lower flight", () => {
  const line = read("../navmesh-paths.json").edges.s39_f__x39.forward as number[][];
  for (const [name, low, high] of [["lower flight", 29.3, 29.86], ["upper flight", 31.41, 32.5]] as const) {
    const flight = line.filter(p => p[1]! < -178.31 && p[2]! >= low && p[2]! <= high);
    expect(flight.length, name).toBeGreaterThan(5);
    for (let i = 1; i < flight.length; i++) {
      const a = new THREE.Vector3(flight[i - 1]![0], flight[i - 1]![2], -flight[i - 1]![1]!);
      const b = new THREE.Vector3(flight[i]![0], flight[i]![2], -flight[i]![1]!);
      for (let t = 0; t <= 1; t += 0.1) {
        const feet = a.clone().lerp(b, t);
        expect(railClearance(feet), `${name} at ${feet.x.toFixed(2)}, ${(-feet.z).toFixed(2)}`).toBeGreaterThan(0);
      }
    }
  }
});
