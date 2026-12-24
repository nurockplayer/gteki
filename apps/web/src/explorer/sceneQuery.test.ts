import * as THREE from "three";
import { expect, it } from "vitest";
import { SceneQuery } from "./sceneQuery.ts";

it("picks the mesh and its source data id at a viewport point", () => {
  const scene = new THREE.Scene();
  const floor = new THREE.Group();
  floor.userData.dataId = "fixture-floor-B1";
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.name = "west passage slab";
  floor.position.x = 1.5;
  floor.add(mesh);
  scene.add(floor);
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 50);
  camera.position.z = 3;
  const query = new SceneQuery(scene, camera, new THREE.Group(), () => ({
    left: 20, top: 40, width: 200, height: 200,
  }));

  expect(query.pick({ x: 180, y: 140 })).toMatchObject({
    name: "west passage slab",
    dataId: "fixture-floor-B1",
  });

  mesh.userData.sourceAt = (point: THREE.Vector3) => point.x > 0
    ? { dataId: "fixture-east-link", floorId: "fixture-floor-B1" }
    : { dataId: "fixture-west-link", floorId: "fixture-floor-B1" };
  const east = { name: "west passage slab", dataId: "fixture-east-link", floorId: "fixture-floor-B1" };
  expect(query.pick({ origin: [1.75, 0, 3], direction: [0, 0, -1] })).toMatchObject(east);
  camera.position.x = 2.25;
  expect(query.near(2.6)).toMatchObject([east]);
});

it("counts nearby station geometry through a route floor overlay", () => {
  const scene = new THREE.Scene();
  const overlay = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({
    blending: THREE.CustomBlending, depthWrite: false, userData: { routeFloorOverlay: true },
  }));
  overlay.position.z = -0.15;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  wall.position.z = -0.2;
  scene.add(overlay, wall);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
  const query = new SceneQuery(scene, camera, new THREE.Group(), () => ({
    left: 0, top: 0, width: 200, height: 200,
  }));

  expect(query.nearClip().hits.every(hit => hit.object === wall)).toBe(true);
  expect(query.nearClip().ratio).toBe(1);
});

it("steps from the near surface to the one behind it on the same ray", () => {
  const scene = new THREE.Scene();
  const slab = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial());
  slab.name = "slab";
  slab.position.z = -2;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial());
  wall.name = "wall";
  wall.position.z = -2.05;
  scene.add(wall, slab);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
  const query = new SceneQuery(scene, camera, new THREE.Group(), () => ({
    left: 0, top: 0, width: 200, height: 200,
  }));

  // The centre lies on both planes' diagonal, where one surface can answer with two triangles.
  expect(query.pick({ x: 100, y: 100 })?.name).toBe("slab");
  expect(query.pick({ x: 100, y: 100 }, 1)?.name).toBe("wall");
  expect(query.pick({ x: 100, y: 100 }, 2)).toBeNull();
});
