import { enuToRenderer } from "@gteki/geo";
import { WALKER_BODY, type SceneContext } from "@gteki/scene-api";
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
import floorData from "../../../../stations/shinjuku/data/depato-floors.json";
import { aisleCampaign, bayGoods, dressDepato } from "./astraDepato.ts";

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
    renderer: {} as SceneContext["renderer"],
  };
  // A 2D context with every call the real sign painters make (tenant plates and keio-arrival.ts's directory sheet).
  const painted: string[] = [];
  vi.stubGlobal("document", {
    fonts: { load: async () => [] },
    createElement() {
      const paint = {
        font: "", measureText: (v: string) => ({ width: v.length * 20 }), fillRect() {}, save() {}, restore() {}, translate() {},
        beginPath() {}, closePath() {}, roundRect() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {},
        fill() {}, stroke() {}, fillText(v: string) { painted.push(v); },
      };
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
    if (id === "keio-shinjuku" && level === "1F") {
      // The whole south-door arrival (inlays, suspended rig, painted faces) is inside the counted store.
      for (const name of ["keio-south-door-sections-1F", "keio-south-suspension-1F", "keio-south-directory-1F"]) {
        let shown = false;
        store.traverseVisible(o => { if (o.name === name) shown = true; });
        expect(shown, name).toBe(true);
      }
      expect(painted).toEqual(expect.arrayContaining(["化粧品", "Cosmetics", "婦人靴", "Women’s Shoes"]));
    }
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

// The dresser adds no colliders, so every box it adds where the walker's body is (bay garments, counter strips,
// wall bays) must stand where the builder's own colliders already keep the walker's centre out: inside a counter's
// box, or within the walker's radius of a wall. A free-standing fixture on open floor would be walked through.
it.each([["keio-shinjuku", "2F"], ["keio-shinjuku", "3F"], ["newoman-shinjuku", "1F"]])("keeps every dressed fixture on %s %s out of the walker's reach", (id, level) => {
  vi.stubGlobal("document", {
    fonts: { load: async () => [] },
    createElement: () => ({ width: 1, height: 1, getContext: () => ({
      font: "", measureText: (v: string) => ({ width: v.length * 20 }), fillRect() {}, fillText() {},
    }) }),
  });
  const plan = layouts.find(layout => layout.input.store.id === id)!;
  const ctx = { THREE, bundle: depatoPreviewBundle(loadShinjukuBundle().bundle), enuToRenderer, quality: "high", previewNext: true } as SceneContext;
  const interior = buildDepatoInterior(ctx, plan);
  const station3d = new THREE.Group().add(interior.root);
  try {
    const y = plan.height(level);
    const avatar = new THREE.Vector3(plan.stair.x, y, plan.stair.to + 2);
    const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 120);
    camera.position.copy(avatar).y += 1.35;
    camera.updateMatrixWorld();
    interior.setAvatar(avatar);
    interior.update(camera);
    station3d.updateMatrixWorld(true);
    const display = interior.root.getObjectByName(`retail-display-${level}`) as THREE.InstancedMesh;
    const m = new THREE.Matrix4(), key = (matrix: THREE.Matrix4) => matrix.elements.map(e => e.toFixed(4)).join();
    const builder = new Set<string>();
    for (let i = 0; i < display.count; i++) { display.getMatrixAt(i, m); builder.add(key(m)); }
    const restore = dressDepato(station3d, true)!;
    const twin = interior.root.getObjectByName(`astra-depato-display-${level}`) as THREE.InstancedMesh;
    // The builder's colliders that meet the walker's body (WALKER_BODY): small boxes, and wall faces as plan segments.
    const low = y + WALKER_BODY.bodyBottomM, high = y + WALKER_BODY.bodyTopM, radius = WALKER_BODY.radiusM - 0.01;
    const boxes: THREE.Box3[] = [], walls: THREE.Line3[] = [];
    for (const collider of interior.colliders) {
      collider.updateMatrixWorld();
      const box = new THREE.Box3().setFromObject(collider);
      if (box.max.y < low || box.min.y > high) continue;
      if (box.max.x - box.min.x < 8 && box.max.z - box.min.z < 8) { boxes.push(box); continue; }
      const position = collider.geometry.getAttribute("position"), index = collider.geometry.getIndex();
      const at = (i: number) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(collider.matrixWorld);
      for (let k = 0; k < (index?.count ?? position.count) / 3; k++) {
        const t = [at(k * 3), at(k * 3 + 1), at(k * 3 + 2)];
        if (Math.max(...t.map(v => v.y)) < low || Math.min(...t.map(v => v.y)) > high) continue;
        const flat = t.map(v => v.clone().setY(0));
        let [a, b] = [flat[0]!, flat[1]!];
        for (const u of flat) for (const w of flat) if (u.distanceTo(w) > a.distanceTo(b)) [a, b] = [u, w];
        if (a.distanceTo(b) > 0.01) walls.push(new THREE.Line3(a, b));
      }
    }
    const blocked = (p: THREE.Vector3) => boxes.some(box => p.x > box.min.x - radius && p.x < box.max.x + radius && p.z > box.min.z - radius && p.z < box.max.z + radius) ||
      walls.some(wall => wall.closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p) < radius);
    const loose: string[] = [];
    const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    let added = 0;
    for (let i = 0; i < twin.count; i++) {
      twin.getMatrixAt(i, m);
      if (builder.has(key(m))) continue;
      added++;
      const box = unit.clone().applyMatrix4(m);
      if (box.max.y < low || box.min.y > high) continue;
      const inset = 0.01;
      const samples = [[box.min.x + inset, box.min.z + inset], [box.min.x + inset, box.max.z - inset], [box.max.x - inset, box.min.z + inset],
        [box.max.x - inset, box.max.z - inset], [(box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2]].map(([x, z]) => new THREE.Vector3(x, 0, z));
      if (!samples.every(blocked)) loose.push(`${box.min.x.toFixed(2)},${box.min.z.toFixed(2)} → ${box.max.x.toFixed(2)},${box.max.z.toFixed(2)} @${(box.min.y - y).toFixed(2)}`);
    }
    expect(added, "the dresser adds fixtures here").toBeGreaterThan(0);
    expect(loose, "dressed boxes the walker could walk through").toEqual([]);
    restore();
  } finally {
    interior.dispose();
    vi.unstubAllGlobals();
  }
});

// A bay's goods and a floor's aisle-end campaign follow the floor guide's listed categories: Keio 2F (accessories
// and cosmetics) and 3F (women's fashion) must not read as the same floor.
it("reads bay goods and the aisle-end campaign from the listed categories", () => {
  expect(bayGoods("化粧品、美容グッズ")).toBe("cosmetics");
  expect(bayGoods("ハンドバッグ、アクセサリー、婦人洋品")).toBe("small-goods");
  expect(bayGoods("婦人服、ハンドバッグ、アクセサリー")).toBe("garments");
  expect(bayGoods(null)).toBe("garments");
  const keio = floorData.stores.find(store => store.id === "keio-shinjuku")!;
  const categories = (level: string) => keio.floors.find(floor => floor.level === level)!.tenants.map(tenant => tenant.category ?? null);
  expect(aisleCampaign(categories("2F"))).not.toBe(aisleCampaign(categories("3F")));
});

// The live registry is per root: dressing a second station root must not release what the first root added.
it("keeps each root's dressing independent", () => {
  const station = parseStationFiles(ikebukuroManifest, ikebukuroGraph, ikebukuroPois, ikebukuroTenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "tobu-ikebukuro")!;
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  vi.stubGlobal("document", {
    createElement: () => ({ width: 1, height: 1, getContext: () => ({
      font: "", measureText: (v: string) => ({ width: v.length * 20 }), fillRect() {}, fillText() {},
    }) }),
  });
  const a = buildTobuInterior(ctx, plan), b = buildTobuInterior(ctx, plan);
  const rootA = new THREE.Group().add(a.root), rootB = new THREE.Group().add(b.root);
  try {
    // The builder defers its floor content until the avatar and camera place it: open both on 1F at the entrance.
    const entrance = plan.input.entrances.find(door => door.level === "1F")!;
    const y = plan.height("1F");
    const inward = new THREE.Vector3(entrance.inward![0], 0, entrance.inward![1]);
    const avatar = new THREE.Vector3(entrance.point[0], y, entrance.point[1]).addScaledVector(inward, 2);
    const camera = new THREE.PerspectiveCamera(55, 390 / 844, 0.05, 120);
    camera.position.copy(avatar).addScaledVector(inward, -3).y += 1.35;
    camera.lookAt(avatar.clone().addScaledVector(inward, 5).setY(y + 1));
    camera.updateMatrixWorld();
    for (const [interior, root] of [[a, rootA], [b, rootB]] as const) {
      interior.setAvatar(avatar);
      interior.update(camera);
      root.updateMatrixWorld(true);
    }
    const added = (root: THREE.Object3D) => { const names: string[] = []; root.traverse(o => { if (o.name.startsWith("astra-depato-")) names.push(o.name); }); return names; };
    expect(added(rootA), "nothing dressed yet").toEqual([]);
    const undoA = dressDepato(rootA, false)!;
    const first = added(rootA);
    expect(first).toContain("astra-depato-display-1F");
    const undoB = dressDepato(rootB, false)!;
    expect(added(rootB)).toContain("astra-depato-display-1F");
    expect(dressDepato(rootA, false), "another root's pass leaves the first alone").toBeNull();
    expect(added(rootA)).toEqual(first);
    expect(added(rootA)).toContain("astra-depato-display-1F");
    undoB();
    expect(added(rootB)).toEqual([]);
    expect(added(rootA)).toEqual(first);
    undoA();
    expect(added(rootA)).toEqual([]);
  } finally {
    a.dispose(); b.dispose();
    vi.unstubAllGlobals();
  }
});
