import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** Library GLBs embed their textures. Node walk replays only need geometry. */
export async function catalogPart(url: URL) {
  const loader = new GLTFLoader();
  if (url.protocol !== "file:") {
    const prod = (import.meta as { env?: { PROD?: boolean } }).env?.PROD === true;
    if (prod && url.pathname.endsWith(".glb")) {
      const response = await fetch(`${url.href}.gz`);
      if (response.ok) {
        const body = response.headers.get("Content-Encoding") === "gzip"
          ? response.body!
          : response.body!.pipeThrough(new DecompressionStream("gzip"));
        const buffer = await new Response(body).arrayBuffer();
        return (await loader.parseAsync(buffer, "")).scene;
      }
    }
    return (await loader.loadAsync(url.href)).scene;
  }
  const fs = "node:fs/promises";
  const { readFile } = await import(/* @vite-ignore */ fs);
  const bytes: Uint8Array = await readFile(url);
  loader.register(() => ({ name: "geometryOnly", loadTexture: async () => new THREE.Texture() }));
  return (await loader.parseAsync(new Uint8Array(bytes).buffer, "")).scene;
}

/** Keep individual authored collision volumes for Explorer, instance each visual primitive. */
export function placeCatalogPart(root: THREE.Group, part: THREE.Group, placements: THREE.Matrix4[]) {
  part.updateMatrixWorld(true);
  const landingStair = part.getObjectByName("COL_flight_1-colonly");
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
      if (landingStair && node.material instanceof THREE.MeshStandardMaterial && !node.material.transparent) {
        // Closed slabs meet back to back at the landing. The mobile atlas also bakes
        // near-black occlusion from the inset tread into the exposed steel lip.
        node.material.side = THREE.FrontSide;
        if (node.material.name === "gteki_palette") node.material.aoMapIntensity = 0.4;
      }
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

/** gteki_stairs_landing_w2400_r4000. Both GLBs have a 12 + 13 step profile
 * along local -Z. Keep COL_flight as a ramp for movement and camera tracking. */
export function landingStairs(placements: THREE.Matrix4[]) {
  const stairs = placements.map(matrix => {
    const m = matrix.clone().invert().elements, base = matrix.elements[13];
    const run = (x: number, z: number) => -(m[2] * x + m[10] * z + m[14]);
    const ramp = (d: number) => (Math.min(3.6, Math.max(0, d - 0.8)) + Math.min(3.9, Math.max(0, d - 5.9))) * (0.16 / 0.3);
    return {
      contains({ x, y, z }: THREE.Vector3) {
        const d = run(x, z);
        return d > 0.25 && d < 10.35 && Math.abs(m[0] * x + m[8] * z + m[12]) <= 1.2
          && Math.abs(y - base - ramp(d)) < 0.2;
      },
      grade(x: number, z: number, yaw: number) {
        const d = run(x, z);
        return (ramp(d + 0.25) - ramp(d - 0.25)) * 2 * (m[2] * Math.sin(yaw) + m[10] * Math.cos(yaw));
      },
      height(x: number, z: number, anticipate = false) {
        const d = run(x, z);
        if (d < 0.798) return base + (anticipate ? Math.max(0, 0.168 - (0.798 - d) * 1.8) : 0);
        if (d >= 9.8) return base + 4;
        if (d >= 4.4 && d < 5.898) return base + 1.92 + (anticipate ? Math.max(0, 0.168 - (5.898 - d) * 1.8) : 0);
        const upper = d >= 5.898;
        const along = d - (upper ? 5.9 : 0.8);
        const i = Math.min(upper ? 12 : 11, Math.floor((along + 0.002) / 0.3));
        // Include the steel lip and 8 mm warning strip at the front of each tread.
        const offset = along - i * 0.3;
        const lip = offset < 0.065 ? 0.008 : 0.002;
        const next = anticipate && i < (upper ? 12 : 11) ? 0.168 - (0.298 - offset) * 1.8 : 0;
        return base + (i + (upper ? 13 : 1)) * 0.16 + Math.max(lip, next);
      },
    };
  });
  return (p: THREE.Vector3) => stairs.find(s => s.contains(p)) ?? null;
}
