import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** Library GLBs embed their textures. Node walk replays only need geometry. */
export async function catalogPart(url: URL) {
  const loader = new GLTFLoader();
  if (url.protocol !== "file:") return (await loader.loadAsync(url.href)).scene;
  const fs = "node:fs/promises";
  const { readFile } = await import(/* @vite-ignore */ fs);
  const bytes: Uint8Array = await readFile(url);
  loader.register(() => ({ name: "geometryOnly", loadTexture: async () => new THREE.Texture() }));
  return (await loader.parseAsync(new Uint8Array(bytes).buffer, "")).scene;
}

/** Keep individual authored collision volumes for Explorer, instance each visual primitive. */
export function placeCatalogPart(root: THREE.Group, part: THREE.Group, placements: THREE.Matrix4[]) {
  part.updateMatrixWorld(true);
  part.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const transforms = placements.map(m => m.clone().multiply(node.matrixWorld));
    if (node.name.startsWith("COL_")) {
      const ground = /^COL_(bottom|flight|intermediate|top)/.test(node.name);
      for (const matrix of transforms) {
        const volume = node.clone(false);
        volume.userData.gteki_role = ground ? "stairs" : "collider";
        volume.visible = false;
        volume.matrixAutoUpdate = false;
        volume.matrix.copy(matrix);
        root.add(volume);
      }
    } else {
      const mesh = new THREE.InstancedMesh(node.geometry, node.material, transforms.length);
      mesh.name = node.name;
      transforms.forEach((m, i) => mesh.setMatrixAt(i, m));
      root.add(mesh);
    }
  });
}

export function disposePlacement(root: THREE.Group) {
  const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    if (node instanceof THREE.InstancedMesh) node.dispose();
    resources.add(node.geometry);
    for (const mat of [node.material].flat()) {
      resources.add(mat);
      for (const value of Object.values(mat)) if (value instanceof THREE.Texture) resources.add(value);
    }
  });
  for (const resource of resources) resource.dispose();
}
