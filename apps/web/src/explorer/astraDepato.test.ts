import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import { buildDepartmentStores } from "../../../../stations/shinjuku/scene/department-stores.ts";
import { attachDepatoPreview, depatoPreviewBundle, layouts } from "../../../../stations/shinjuku/scene/depato.ts";
import { parseStationFiles } from "@gteki/schema";
import ikebukuroGraph from "../../../../stations/ikebukuro/gteki/graph.json";
import ikebukuroPois from "../../../../stations/ikebukuro/gteki/pois.json";
import ikebukuroManifest from "../../../../stations/ikebukuro/gteki/station.json";
import ikebukuroTenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { ikebukuroDepatoLayouts, previewBundle } from "../../../../stations/ikebukuro/scene/depato/pilot.ts";
import { buildDepatoInterior } from "../../../../stations/ikebukuro/scene/depato/interior.ts";
import { buildTobuInterior } from "../../../../stations/ikebukuro/scene/depato/tobu-interior.ts";
import { dressDepato } from "./astraDepato.ts";

// The dressed Keio 1F must stay inside the phone arrival budget the undressed floor is held to
// (stations/shinjuku/scene/depato-keio1.test.ts), and the restore must give back the builder's own floor.
// Odakyu 1F (the next street door on the Exit 1 approach) is held to the same arrival budget, and so is Keio 2F,
// a step off the up escalator from Keio 1F (the store nearest the Exit 1 cold open), and Keio 3F, the next flight up.
// NEWoMan 1F opens off the Exit 3 street walk on foot.
it.each([["keio-shinjuku", "1F"], ["odakyu-shinjuku", "1F"], ["keio-shinjuku", "2F"], ["keio-shinjuku", "3F"], ["newoman-shinjuku", "1F"]])("dresses %s %s within the phone budget and restores it", async (id, level) => {
  const { entrance } = rollout.stores.find(store => store.id === id)!;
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
    const plan = layouts.find(layout => layout.input.store.id === id)!;
    const avatar = level === "1F" ? door : new THREE.Vector3(plan.stair.x, plan.height(level), plan.stair.to + 2);
    const camera = new THREE.PerspectiveCamera(55, 390 / 844);
    camera.position.copy(avatar).y += 1.35;
    scene.setCameraFocus!(avatar, null, null, avatar);
    scene.update!(0, 0, camera);
    scene.root.updateMatrixWorld(true);
    const store = scene.root.getObjectByName(`depato-interior:${id}`)!;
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
    const floor = store.getObjectByName(`retail-floor-${level}`) as THREE.Mesh;
    const original = floor.material;
    const restore = dressDepato(scene.root, false)!;
    const after = budget();
    console.info(`${id} ${level} phone: ${before.triangles} → ${after.triangles} triangles, ${before.draws} → ${after.draws} draws`);
    expect(store.getObjectByName(`astra-depato-${level}-luminaires`)).toBeDefined();
    expect(after.triangles).toBeLessThanOrEqual(32_000);
    expect(after.draws).toBeLessThanOrEqual(26);
    expect(dressDepato(scene.root, false), "a second pass finds nothing new").toBeNull();
    restore();
    expect(floor.material).toBe(original);
    expect(budget()).toEqual(before);
  } finally {
    scene.dispose();
    vi.unstubAllGlobals();
  }
});

// Tobu has its own builder (stations/ikebukuro/scene/depato/tobu-interior.ts); its phone arrival budget is held
// undressed in tobu-b1-public.test.ts, so the dressed floor is held to the same counting (frustum, two-pass glass).
// B1 is the food hall one flight down (the arrival is a step off the bank's foot, turned into the hall).
it.each(["1F", "B1"])("dresses Tobu %s within the phone budget", (level) => {
  const station = parseStationFiles(ikebukuroManifest, ikebukuroGraph, ikebukuroPois, ikebukuroTenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "tobu-ikebukuro")!;
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const interior = buildTobuInterior(ctx, plan);
  vi.stubGlobal("document", {
    createElement: () => ({ width: 1, height: 1, getContext: () => ({
      font: "", measureText: (v: string) => ({ width: v.length * 20 }), fillRect() {}, fillText() {},
    }) }),
  });
  const station3d = new THREE.Group().add(interior.root);
  try {
    const entrance = plan.input.entrances.find(door => door.level === "1F")!;
    const y = plan.height(level);
    const inward = level === "1F" ? new THREE.Vector3(entrance.inward![0], 0, entrance.inward![1]) : new THREE.Vector3(Math.sin(Math.PI / 3), 0, -0.5);
    const avatar = level === "1F" ? new THREE.Vector3(entrance.point[0], y, entrance.point[1]).addScaledVector(inward, 2)
      : new THREE.Vector3(plan.stair.x + 1, y, plan.stair.to + 1.8);
    const camera = new THREE.PerspectiveCamera(55, 390 / 844, 0.05, 120);
    camera.position.copy(avatar).addScaledVector(inward, -3).y += 1.35;
    camera.lookAt(avatar.clone().addScaledVector(inward, 5).setY(y + 1));
    camera.updateMatrixWorld();
    interior.setAvatar(avatar);
    interior.update(camera);
    station3d.updateMatrixWorld(true);
    const budget = () => {
      const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
      let triangles = 0, draws = 0;
      interior.root.traverseVisible(o => {
        if (!(o instanceof THREE.Mesh) || !frustum.intersectsObject(o)) return;
        const material = o.material as THREE.Material;
        const passes = material.transparent && material.side === THREE.DoubleSide && !material.forceSinglePass ? 2 : 1;
        triangles += (o.geometry.index?.count ?? o.geometry.getAttribute("position").count) / 3 * (o instanceof THREE.InstancedMesh ? o.count : 1) * passes;
        draws += passes;
      });
      return { triangles, draws };
    };
    const before = budget();
    const restore = dressDepato(station3d, false)!;
    station3d.updateMatrixWorld(true);
    const after = budget();
    console.info(`Tobu ${level} phone: ${before.triangles} → ${after.triangles} triangles, ${before.draws} → ${after.draws} draws`);
    expect(interior.root.getObjectByName(`astra-depato-${level}-luminaires`)).toBeDefined();
    expect(after.triangles).toBeLessThanOrEqual(32_000);
    expect(after.draws).toBeLessThanOrEqual(26);
    restore();
    expect(budget()).toEqual(before);
  } finally {
    interior.dispose();
    vi.unstubAllGlobals();
  }
});

// The two station-side B1 doors (Seibu off the JR South Passage, PARCO off the north passage): the dressed arrival
// a step in from the door stays inside the phone budget, counted like Tobu above. Seibu's B1 food hall is held to
// its own standing budget (seibu-budget.test.ts: 35k triangles, 29 draws), which its undressed arrival already uses.
it.each([["seibu-ikebukuro", "B1", 35_000, 29], ["ikebukuro-parco", "B1", 32_000, 26]] as const)("dresses %s %s within the phone budget", (id, level, maxTriangles, maxDraws) => {
  const station = parseStationFiles(ikebukuroManifest, ikebukuroGraph, ikebukuroPois, ikebukuroTenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === id)!;
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const interior = buildDepatoInterior(ctx, plan);
  vi.stubGlobal("document", {
    createElement: () => ({ width: 1, height: 1, getContext: () => ({
      font: "", measureText: (v: string) => ({ width: v.length * 20 }), fillRect() {}, fillText() {},
    }) }),
  });
  const station3d = new THREE.Group().add(interior.root);
  try {
    const entrance = plan.input.entrances.find(door => door.level === level)!;
    const outside = previewBundle(station.bundle).nodes.find(node => node.id === entrance.outsideNode)!.position;
    const y = plan.height(level);
    const door = new THREE.Vector3(entrance.point[0], y, entrance.point[1]);
    const inward = door.clone().sub(new THREE.Vector3(...enuToRenderer({ ...outside, z: y }))).setY(0).normalize();
    const avatar = door.clone().addScaledVector(inward, 3);
    const camera = new THREE.PerspectiveCamera(55, 390 / 844, 0.05, 120);
    camera.position.copy(avatar).addScaledVector(inward, -3).y += 1.35;
    camera.lookAt(avatar.clone().addScaledVector(inward, 5).setY(y + 1));
    camera.updateMatrixWorld();
    interior.setAvatar(avatar);
    interior.update(camera);
    station3d.updateMatrixWorld(true);
    const budget = () => {
      const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
      let triangles = 0, draws = 0;
      interior.root.traverseVisible(o => {
        if (!(o instanceof THREE.Mesh) || !frustum.intersectsObject(o)) return;
        const material = o.material as THREE.Material;
        const passes = material.transparent && material.side === THREE.DoubleSide && !material.forceSinglePass ? 2 : 1;
        triangles += (o.geometry.index?.count ?? o.geometry.getAttribute("position").count) / 3 * (o instanceof THREE.InstancedMesh ? o.count : 1) * passes;
        draws += passes;
      });
      return { triangles, draws };
    };
    const before = budget();
    const restore = dressDepato(station3d, false)!;
    station3d.updateMatrixWorld(true);
    const after = budget();
    console.info(`${id} ${level} phone: ${before.triangles} → ${after.triangles} triangles, ${before.draws} → ${after.draws} draws`);
    expect(interior.root.getObjectByName(`astra-depato-${level}-luminaires`)).toBeDefined();
    expect(after.triangles).toBeLessThanOrEqual(maxTriangles);
    expect(after.draws).toBeLessThanOrEqual(maxDraws);
    restore();
    expect(budget()).toEqual(before);
  } finally {
    interior.dispose();
    vi.unstubAllGlobals();
  }
});
