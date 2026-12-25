import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { enuToRenderer } from "@gteki/geo";
import { createRouter, routePolyline } from "@gteki/navigation";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { assembleScene } from "../gteki/scene.ts";
import nav from "../navmesh-paths.json" with { type: "json" };
import { loadExitLook } from "../scene/exit-look.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

// #2405: two 15.4 m floor borders of the B1 dressing lay across the hall, over the tactile paving. They were 7 mm
// high, so the corridor starts just above the floor; only the paving itself (6 mm) is let through.
const FROM = 0.002, TO = 0.6, SIDE = 0.5, BEFORE = 10;

it("keeps the guide path clear over the 10 m before sign 1ecbdf77", async () => {
  const { bundle } = loadShinjukuBundle();
  const ctx = { THREE, bundle, quality: "high", look: "day",
    loadGlb: async (uri: string) => {
      const file = readFileSync(new URL(`../gteki/${uri}`, import.meta.url));
      return new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, "");
    },
    loadTexture: async () => new THREE.Texture() } as never;
  const layoutBakeText = gunzipSync(readFileSync(new URL("../data/layout-baked.bin", import.meta.url))).toString("utf8");
  const exitLook = await withCanvasStub(() => loadExitLook(ctx, "day"));
  const scene = withCanvasStub(() => assembleScene(ctx, undefined, undefined, { exitLook, layoutBakeText }));
  scene.root.updateMatrixWorld(true);

  // The guide path of exit 1 -> Oedo platform, cut back to the 10 m that end at the sign.
  const nodes = (id: string) => bundle.pois.find((p) => p.id === id)!.connectorNodeIds;
  const route = createRouter(bundle).route(nodes("poi:exit:1")[0]!, nodes("poi:platform:oedo"), { fare: "ticketed", stepFree: false });
  if (!route.ok) throw new Error(route.reason);
  const node = bundle.nodes.find((n) => n.id.endsWith("1ecbdf77f58f423fa3142d1b71e078bf"))!;
  const sign = new THREE.Vector3(...enuToRenderer({ ...node.position, z: node.renderZ! }));
  const path = routePolyline(bundle, route, new Map(), nav.edges as never, nav.joins as never).map((p) => new THREE.Vector3(...enuToRenderer(p)));
  const end = path.reduce((best, p, i) => (p.distanceTo(sign) < path[best]!.distanceTo(sign) ? i : best), 0);
  expect(path[end]!.distanceTo(sign)).toBeLessThan(1);
  const boxes: { inverse: THREE.Matrix4; box: THREE.Box3 }[] = [];
  for (let i = end, left = BEFORE; i > 0 && left > 0; i--) {
    const a = path[i]!, b = path[i - 1]!, length = Math.min(left, a.distanceTo(b));
    left -= length;
    if (length < 1e-6) continue;
    const along = b.clone().sub(a).setY(0).normalize();
    const frame = new THREE.Matrix4().makeBasis(along, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-along.z, 0, along.x)).setPosition(a.x, sign.y, a.z);
    boxes.push({ inverse: frame.invert(), box: new THREE.Box3(new THREE.Vector3(0, FROM, -SIDE), new THREE.Vector3(length, TO, SIDE)) });
  }

  const found = new Set<string>(), at = new THREE.Matrix4(), triangle = new THREE.Triangle(), corners = [triangle.a, triangle.b, triangle.c];
  scene.root.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const material = [mesh.material].flat()[0] as THREE.Material, { index, attributes: { position } } = mesh.geometry as THREE.BufferGeometry;
    if (!material.visible || material.name === "mat.tactile" || /crowd/.test(`${mesh.parent?.name} ${mesh.name}`)) return;
    mesh.geometry.computeBoundingBox();
    for (let k = 0; k < (mesh instanceof THREE.InstancedMesh ? mesh.count : 1); k++) for (const { inverse, box } of boxes) {
      at.identity();
      if (mesh instanceof THREE.InstancedMesh) mesh.getMatrixAt(k, at);
      at.premultiply(mesh.matrixWorld).premultiply(inverse);
      if (!mesh.geometry.boundingBox!.clone().applyMatrix4(at).intersectsBox(box)) continue;
      const count = (index ?? position!).count, { start } = mesh.geometry.drawRange, stop = Math.min(count, start + mesh.geometry.drawRange.count);
      for (let i = start; i < stop; i += 3) {
        corners.forEach((c, j) => c.fromBufferAttribute(position as THREE.BufferAttribute, index ? index.getX(i + j) : i + j).applyMatrix4(at));
        if (box.intersectsTriangle(triangle)) found.add(`${mesh.parent?.name}/${mesh.name || material.name}`);
      }
    }
  });
  scene.dispose();
  expect([...found]).toEqual([]);
}, 180_000);
