import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import { buildDepartmentStores } from "../../../../stations/shinjuku/scene/department-stores.ts";
import { attachDepatoPreview, depatoPreviewBundle } from "../../../../stations/shinjuku/scene/depato.ts";
import { dressDepato } from "./astraDepato.ts";

// The dressed Keio 1F must stay inside the phone arrival budget the undressed floor is held to
// (stations/shinjuku/scene/depato-keio1.test.ts), and the restore must give back the builder's own floor.
it("dresses Keio 1F within the phone budget and restores it", async () => {
  const { entrance } = rollout.stores.find(store => store.id === "keio-shinjuku")!;
  const bundle = depatoPreviewBundle(loadShinjukuBundle().bundle);
  const resources: { dispose(): void }[] = [];
  const ctx: SceneContext = {
    THREE, bundle, enuToRenderer, quality: "low", previewNext: true,
    assetUrl: uri => uri,
    loadGlb: async () => { throw new Error("no GLBs"); },
    loadTexture: async () => new THREE.Texture(),
    renderer: {} as THREE.WebGLRenderer,
  };
  vi.stubGlobal("document", {
    fonts: { load: async () => [] },
    createElement() {
      const paint = { font: "", measureText: (v: string) => ({ width: v.length * 20 }), fillRect() {}, fillText() {} };
      return { width: 1, height: 1, getContext: () => paint };
    },
  });
  const exterior = buildDepartmentStores(resource => { resources.push(resource); return resource; });
  const scene = attachDepatoPreview(ctx, { root: exterior, walkable: [], dispose: () => resources.forEach(r => r.dispose()) });
  try {
    const door = new THREE.Vector3(entrance.point[0], entrance.elevation, entrance.point[1]);
    const outside = bundle.nodes.find(node => node.id === entrance.outsideNode)!;
    scene.approach!(new THREE.Vector3(...enuToRenderer({ ...outside.position, z: outside.position.z! })));
    await Promise.resolve();
    const camera = new THREE.PerspectiveCamera(55, 390 / 844);
    camera.position.copy(door).y += 1.35;
    scene.setCameraFocus!(door, null, null, door);
    scene.update!(0, 0, camera);
    scene.root.updateMatrixWorld(true);
    const store = scene.root.getObjectByName("depato-interior:keio-shinjuku")!;
    const budget = () => {
      let triangles = 0, draws = 0;
      store.traverseVisible(o => {
        if (!(o instanceof THREE.Mesh)) return;
        const g = o.geometry;
        triangles += (g.index?.count ?? g.getAttribute("position").count) / 3 * (o instanceof THREE.InstancedMesh ? o.count : 1);
        draws++;
      });
      return { triangles, draws };
    };
    const before = budget();
    const floor = store.getObjectByName("retail-floor-1F") as THREE.Mesh;
    const original = floor.material;
    const restore = dressDepato(scene.root, camera, "", false)!;
    const after = budget();
    console.info(`Keio 1F phone: ${before.triangles} → ${after.triangles} triangles, ${before.draws} → ${after.draws} draws`);
    expect(store.getObjectByName("astra-depato-1F-luminaires")).toBeDefined();
    expect(after.triangles).toBeLessThanOrEqual(32_000);
    expect(after.draws).toBeLessThanOrEqual(26);
    expect(dressDepato(scene.root, camera, "", false), "a second pass finds nothing new").toBeNull();
    restore();
    expect(floor.material).toBe(original);
    expect(budget()).toEqual(before);
  } finally {
    scene.dispose();
    vi.unstubAllGlobals();
  }
});
