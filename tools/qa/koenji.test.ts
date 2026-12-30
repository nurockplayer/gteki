// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it, vi } from "vitest";
import { parseStationFiles, validateBundle } from "../../packages/schema/src/index.ts";
import { createRouter } from "../../packages/navigation/src/index.ts";
import { graph, manifest, places } from "../../pilots/koenji/pipeline/data.ts";
import { paths, blocked } from "../../pilots/koenji/scene/route.ts";
import { buildScene } from "../../pilots/koenji/gteki/scene.ts";
import { CameraCut, cameraCutMeshes } from "../../apps/web/src/explorer/cameraCut.ts";
import { cuttableSigns } from "../../apps/web/src/explorer/raycast.ts";
import { seeThroughMeshes } from "../../packages/scene-api/src/index.ts";
import { slitCabinets } from "../../stations/shared/plateau-city/slit-gate.ts";
import { BODY_HEIGHTS } from "../../apps/web/src/explorer/bodyCollision.ts";
import { cutSouthShells, SOUTH_ROW } from "../../pilots/koenji/scene/look-south.ts";
import { catalogPart } from "../../stations/shared/catalog-placement.ts";

it("keeps both islands and the public passage illustrative", () => {
  const parsed = parseStationFiles(manifest, graph, places);
  expect(parsed.ok, JSON.stringify(parsed.issues)).toBe(true);
  const bundle = parsed.bundle!;
  expect(validateBundle(bundle).filter(i => i.level === "error")).toEqual([]);
  expect(bundle.station.codes?.map(c => c.code)).toEqual(["JB06", "JC07"]);
  expect(bundle.floors.every(f => f.elevationM === null)).toBe(true);
  expect(bundle.pois.map(p => p.connectorNodeIds[0])).toEqual(["south", "north", "gate", "mezzanine", "local", "rapid"]);
  const router = createRouter(bundle);
  for (const e of bundle.edges) {
    expect(e.verification).toBe("geometry_only");
    expect(e.accessEvidence).toBeNull();
    expect(e.wheelchair).toBeNull();
    expect(router.isTraversable(e, { fare: "ticketed", stepFree: false })).toBe(false);
  }
  for (const id of ["north", "local", "rapid"]) expect(router.route("south", id).ok).toBe(false);
});

vi.mock("../../stations/shared/plateau-city/city.ts", () => ({
  loadCityBackdrop: async ({ THREE }: any) => ({ root: new THREE.Group(), dispose() {} }),
}));

it.each(["high", "low"] as const)("supports the walks and blocks cabinets, stairwells and drop edges (%s)", async quality => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  const scene = await buildScene({ THREE, quality } as Parameters<typeof buildScene>[0]);
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  const v = new THREE.Vector3();
  // At 1.2 m into each placement the walking ramp passes below the second tread.
  for (const [x, base, z] of [[-12.2, 0, 0], [-27.2, 4, 7.5], [-20.2, 4, -7.5], [-21.6, 0, 38.75]] as const) {
    v.set(x, base + 0.213, z);
    expect(scene.catStairAt?.(v)?.height(x, z)).toBeCloseTo(base + 0.322, 3);
  }
  expect(scene.catStairAt?.(v.set(-23.7, 4, 0))).toBeNull();
  for (const path of Object.values(paths)) for (const [i, a] of path.entries()) {
    const b = path[i + 1];
    if (!b) continue;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const samples = Math.ceil(length / 0.24);
    for (let j = 0; j <= samples; j++) {
      const t = j / samples;
      v.set(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y) + 0.2, a.z + t * (b.z - a.z));
      ray.set(v, down);
      ray.far = 0.4;
      const hit = ray.intersectObjects(scene.walkable)[0];
      if (!hit || Math.abs(hit.distance - 0.2) > 0.02) throw Error(a.id + " → " + b.id + " missing floor at " + v.toArray());
    }
    if (a.y === b.y) {
      ray.set(new THREE.Vector3(a.x, a.y + 0.65, a.z), new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize());
      ray.far = length;
      expect(ray.intersectObjects(scene.colliders).length, a.id + " → " + b.id).toBe(0);
    }
  }
  for (const { from, to, height } of blocked) {
    const start = new THREE.Vector3(...from), delta = new THREE.Vector3(...to).sub(start);
    ray.far = delta.length();
    start.y += height ?? 0.62;
    ray.set(start, delta.normalize());
    expect(ray.intersectObjects(scene.colliders).length, from.join(",")).toBeGreaterThan(0);
  }
  // Turning round in the pub, the follow camera backs onto the counter or a side wall.
  for (const [what, z, dx, dz] of [["counter", 67.1, 1, 0], ["north wall", 66.4, 0, -1], ["south wall", 68.6, 0, 1]] as const) {
    ray.set(new THREE.Vector3(-20.6, 0.62, z), new THREE.Vector3(dx, 0, dz));
    expect(ray.intersectObjects(scene.colliders)[0]?.object.userData.gtekiCameraLevel, "pub " + what).toBe(true);
  }
  scene.dispose?.();
// Builds the whole station: under a second alone, over the 5 s default on a loaded host.
}, 60_000);

it.each(["high", "low"] as const)("keeps the record bins readable and in view from the aisles (%s)", async quality => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  // Signs are only built where there is a document. A canvas without a context is enough for their meshes.
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
  try {
    const scene = await buildScene({ THREE, quality } as Parameters<typeof buildScene>[0]);
    const cut = new CameraCut();
    const solids = [scene.walkable, scene.colliders, scene.cameraBlockers].map(list => list ?? []);
    const stools = cuttableSigns(cameraCutMeshes(scene.root), solids);
    cut.apply(scene.root, [...cuttableSigns(seeThroughMeshes(scene.root), solids), ...stools]);
    // The pub stools have their own materials and are cut; the street's shared rod meshes stay solid.
    expect(stools).toHaveLength(2);
    expect(stools.every(o => (o as any).isInstancedMesh && cut.cuts((o as any).material))).toBe(true);
    // Stools cut only between camera and head; the cut sign materials keep the capsule.
    expect(stools.every(o => String((o as any).material.customProgramCacheKey()).endsWith("|head-stop"))).toBe(true);
    let signCut = 0;
    scene.root.traverse((o: any) => {
      if (o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material) && cut.cuts(o.material)) {
        signCut++;
        expect(String(o.material.customProgramCacheKey()), o.name).not.toContain("head-stop");
      }
    });
    expect(signCut).toBeGreaterThan(0);
    let streetRod: any = null;
    scene.root.traverse((o: any) => {
      if (o.isInstancedMesh && o.name.includes("passage and squares") && o.name.endsWith("rod:metal")) streetRod ??= o;
    });
    expect(streetRod && cut.cuts(streetRod.material)).toBe(false);
    // The sign face centred here: does the camera cut fade it, and does the phone minimap yield to it (by mesh name)?
    const faces = (x: number, y: number, z: number) => {
      const found: { fades: boolean; minimapYields: boolean }[] = [];
      scene.root.traverse((o: any) => {
        const p = o.isMesh && !o.isInstancedMesh && o.geometry.type === "BufferGeometry" && o.geometry.getAttribute("position");
        if (!p || Array.isArray(o.material)) return;
        for (let i = 0; i + 2 < p.count; i++) if (Math.abs(p.getX(i) - x) < 0.002 && Math.abs(p.getY(i) - y) < 0.2 && Math.abs(p.getZ(i) - z) < 0.8) {
          found.push({ fades: cut.cuts(o.material), minimapYields: o.name.startsWith("sign-faces:") });
          return;
        }
      });
      return found;
    };
    expect(faces(-10.243, 4.653, 38.75), "label on the bins").toEqual([{ fades: false, minimapYields: true }]);
    expect(faces(-12.098, 6.39, 38.75), "sign over the stair head").toEqual([{ fades: true, minimapYields: true }]);
    // From either end of the window aisle, the follow camera backs onto the wall there.
    for (const [z, dir] of [[40.7, 1], [36.95, -1]] as const) {
      const back = new THREE.Raycaster(new THREE.Vector3(-8.5, 4.62, z), new THREE.Vector3(0, 0, dir), 0, 2);
      expect(back.intersectObjects(scene.colliders)[0]?.object.userData.gtekiCameraLevel, "wall behind the window aisle at z " + z).toBe(true);
    }
    cut.clear();
    scene.dispose?.();
  } finally { vi.unstubAllGlobals(); }
}, 60_000);

it("slitCabinets handles non-indexed meshes and leaves COL_ colliders intact", async () => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  const group = new THREE.Group();

  // Non-indexed visual mesh with one triangle in the opening (along=3, y=0.5) and one outside (along=1, y=0.5).
  const visGeo = new THREE.BufferGeometry();
  visGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        0, 0.5, -3.0, 0.2, 0.5, -3.0, 0.1, 0.8, -3.0,
        0, 0.5, -1.0, 0.2, 0.5, -1.0, 0.1, 0.8, -1.0,
      ],
      3,
    ),
  );
  const visMat = new THREE.MeshStandardMaterial({ name: "platform_leaf_red" });
  const visMesh = new THREE.Mesh(visGeo, visMat);
  visMesh.name = "Cabinet_Visual";

  // COL_ collider with a triangle inside the opening that must NOT be trimmed or recolored.
  const colGeo = new THREE.BufferGeometry();
  colGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0.5, -3.0, 0.2, 0.5, -3.0, 0.1, 0.8, -3.0], 3),
  );
  colGeo.setIndex([0, 1, 2]);
  const colMat = new THREE.MeshStandardMaterial({ name: "platform_leaf_red", color: 0xff0000 });
  const colMesh = new THREE.Mesh(colGeo, colMat);
  colMesh.name = "COL_cabinet";

  group.add(visMesh, colMesh);
  slitCabinets(group);

  expect(Array.from(visGeo.index!.array)).toEqual([3, 4, 5]);
  expect(visMat.color.getHex()).toBe(0xf5f6f2);
  expect(Array.from(colGeo.index!.array)).toEqual([0, 1, 2]);
  expect(colMat.color.getHex()).toBe(0xff0000);

  visGeo.dispose();
  visMat.dispose();
  colGeo.dispose();
  colMat.dispose();
});

it("breaks the repeated south row and keeps the LOOK mouth walkway clear", async () => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
  try {
    const scene = await buildScene({ THREE, quality: "high" } as Parameters<typeof buildScene>[0]);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    type Inst = { name: string; x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number };
    const inst: Inst[] = [];
    const corridor = new THREE.Box3(new THREE.Vector3(-27.4, 0.05, 104), new THREE.Vector3(-24.6, 2.5, 110.8));
    const inWalkway: string[] = [];
    scene.root.traverse((o: any) => {
      if (!o.isInstancedMesh) return;
      o.geometry.computeBoundingBox();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        m.decompose(p, q, s);
        inst.push({ name: o.name, x: p.x, y: p.y, z: p.z, sx: s.x, sy: s.y, sz: s.z, rx: Math.atan2(m.elements[6], m.elements[5]) });
        if (o.geometry.boundingBox.clone().applyMatrix4(m).intersectsBox(corridor))
          inWalkway.push(`${o.name} at ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`);
      }
    });
    // Nothing visible stands in the walkway from the end of LOOK street to the notice.
    expect(inWalkway).toEqual([]);
    // Far row: about a third of the fronts have no awning, fascias sit at three
    // heights, one or two shutters are down and no two doors share a place.
    const row = inst.filter(o => o.name.includes("box:") && o.z > 135 && o.z < 139.5);
    const awnings = row.filter(o => Math.abs(o.rx + 0.3) < 0.02 && o.z > 136 && o.z < 137.2 && o.sx > 3);
    expect(awnings.length, "fronts with an awning").toBeGreaterThanOrEqual(6);
    expect(awnings.length, "fronts with an awning").toBeLessThanOrEqual(8);
    const bands = row.filter(o => Math.abs(o.z - 137.44) < 0.02 && Math.abs(o.sy - 0.55) < 0.03 && Math.abs(o.sz - 0.18) < 0.03 && Math.abs(o.rx) < 0.01);
    expect(bands.length, "sign bands").toBe(11);
    expect(new Set(bands.map(o => o.y.toFixed(2))).size, "sign band heights").toBeGreaterThanOrEqual(3);
    const slats = row.filter(o => o.name.endsWith("box:metal") && Math.abs(o.sy - 0.018) < 0.004 && Math.abs(o.sz - 0.042) < 0.01 && o.sx > 3);
    expect(slats.length % 17, "shutter slats").toBe(0);
    expect(slats.length / 17, "shutters down").toBeGreaterThanOrEqual(1);
    expect(slats.length / 17, "shutters down").toBeLessThanOrEqual(2);
    const walls = inst.filter(o => o.name.includes("box:") && o.z > 143 && o.z < 144 && o.sy > 10);
    expect(walls.length, "front walls").toBe(11);
    const doors = row.filter(o => Math.abs(o.z - 137.325) < 0.01 && Math.abs(o.sx - 0.95) < 0.02 && Math.abs(o.sy - 2.3) < 0.03);
    expect(doors.length, "doors").toBe(11 - slats.length / 17);
    const places = doors.map(d => {
      const near = walls.reduce((a, b) => Math.abs(b.x - d.x) < Math.abs(a.x - d.x) ? b : a);
      return ((d.x - near.x) / (near.sx + 0.04)).toFixed(2);
    });
    expect(new Set(places).size, "door places " + places.join(" ")).toBeGreaterThanOrEqual(5);
    const names = SOUTH_ROW.map(r => r[7]), old = ["かえで", "つばき", "わかな", "ひばり", "やまね", "こもれび", "あおば", "すみれ", "丸十パン", "みどり", "あさひ"];
    expect(new Set(names).size).toBe(names.length);
    expect(names).not.toContain("丸十パン");
    expect(names.filter(n => !old.includes(n)).length, "new shop names " + names.join(" ")).toBeGreaterThanOrEqual(3);
    // The two mouth shopfronts stand behind the side railings, no deeper than 0.52 m.
    const mouth = (x0: number, x1: number) => inst.filter(o => o.name.includes("box:") && o.z > 104.8 && o.z < 110.8 && o.x > x0 && o.x < x1);
    const mouthE = mouth(-24.2, -23.0), mouthW = mouth(-29.2, -28.0);
    expect(mouthE.length, "east mouth shopfront").toBeGreaterThanOrEqual(10);
    expect(mouthW.length, "west mouth shopfront").toBeGreaterThanOrEqual(8);
    expect(Math.min(...mouthE.map(o => o.x - o.sz / 2)), "east depth").toBeGreaterThanOrEqual(-24.02);
    expect(Math.max(...mouthW.map(o => o.x + o.sz / 2)), "west depth").toBeLessThanOrEqual(-28.04);
    // Colliders: fence, rails and both lamps keep their bounds; nothing blocks the walkway.
    const cboxes: any[] = scene.colliders.map((o: any) => new THREE.Box3().setFromObject(o));
    const solid = (x: number, y: number, z: number) => cboxes.some((b: any) => b.min.x - 0.01 <= x && b.max.x + 0.01 >= x && b.min.y - 0.01 <= y && b.max.y + 0.01 >= y && b.min.z - 0.01 <= z && b.max.z + 0.01 >= z);
    expect(solid(-23.586, 0.56, 108), "east fence").toBe(true);
    expect(solid(-28.414, 0.56, 108), "west fence").toBe(true);
    expect(solid(-23.586, 1.3, 108), "fence top").toBe(false);
    expect(solid(-27.95, 0.3, 111.7), "west bollard rail").toBe(true);
    expect(solid(-24.05, 0.3, 111.7), "east bollard rail").toBe(true);
    expect(solid(-26, 0.5, 112), "central rail").toBe(true);
    expect(solid(-23.965, 0.5, 105.07), "east lamp pole").toBe(true);
    expect(solid(-28.035, 0.5, 105.07), "west lamp pole").toBe(true);
    expect(cboxes.filter(b => b.intersectsBox(corridor)).length, "colliders in the walkway").toBe(0);
    // Where the player is stopped from the end of the street has not moved.
    const stop = (dir: [number, number, number]) => {
      const r = new THREE.Raycaster(new THREE.Vector3(-26, 0.6, 108.5), new THREE.Vector3(...dir).normalize(), 0, 12);
      return r.intersectObjects(scene.colliders)[0]?.point;
    };
    expect(stop([1, 0, 0])?.x, "east stop").toBeCloseTo(-23.672, 2);
    expect(stop([-1, 0, 0])?.x, "west stop").toBeCloseTo(-28.328, 2);
    expect(stop([0, 0, 1])?.z, "south stop").toBeCloseTo(111.96, 2);
    scene.dispose?.();
  } finally { vi.unstubAllGlobals(); }
}, 60_000);

it("cutSouthShells skips the cut when the city backplate triangle counts differ", async () => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  const make = (name: string, tris: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(tris * 9), 3));
    geo.setIndex(new THREE.Uint32BufferAttribute(Array.from({ length: tris * 3 }, (_, i) => i), 1));
    const mesh = new THREE.Mesh(geo);
    mesh.name = name;
    return mesh;
  };
  const cut = (walls: number, roofs: number) => {
    const root = new THREE.Group();
    const w = make("walls", walls), r = make("roofs", roofs);
    root.add(w, r);
    cutSouthShells(THREE, root);
    return [w.geometry.index!.count / 3, r.geometry.index!.count / 3];
  };
  // walls 4380 -> 4240, roofs 1616 -> 1556 when both counts match.
  expect(cut(4380, 1616)).toEqual([4240, 1556]);
  // A rebuilt backplate leaves both meshes untouched.
  expect(cut(4381, 1616)).toEqual([4381, 1616]);
  expect(cut(4380, 1617)).toEqual([4380, 1617]);
});

it.each(["high", "low"] as const)("casts west shop shade east and north along the sun vector and keeps it out of footprints (%s)", async quality => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  const scene = await buildScene({ THREE, quality } as Parameters<typeof buildScene>[0]);
  const shade: any = scene.root.getObjectByName("look shade");
  expect(shade, "shade mesh on " + quality).toBeTruthy();
  const geo = shade.geometry, pos = geo.getAttribute("position"), col = geo.getAttribute("color");
  expect(col?.itemSize, "vertex alpha").toBe(4);
  shade.updateMatrixWorld(true);
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  const tris: { x: number[]; z: number[]; a: number[] }[] = [];
  const index = geo.index;
  const count = index ? index.count : pos.count;
  for (let i = 0; i < count; i += 3) {
    const ids = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k);
    const t = { x: [] as number[], z: [] as number[], a: [] as number[] };
    for (const id of ids) {
      v.fromBufferAttribute(pos, id).applyMatrix4(shade.matrixWorld);
      t.x.push(v.x); t.z.push(v.z); t.a.push(col.getW(id));
    }
    tris.push(t);
  }
  // Shot from the player's side at the real one-sided mesh: a triangle facing down is never drawn.
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  const unseen = tris.filter((t, i) => {
    const [x0, x1, x2] = t.x as [number, number, number], [z0, z1, z2] = t.z as [number, number, number];
    if (Math.abs((z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0)) < 1e-9) return false;
    ray.set(w.set((x0 + x1 + x2) / 3, 2, (z0 + z1 + z2) / 3), down);
    return !ray.intersectObject(shade, false).some((h: any) => h.faceIndex === i);
  });
  expect(unseen.length, "shade triangles unseen from above").toBe(0);
  const alphaAt = (x: number, z: number) => {
    let best = 0;
    for (const t of tris) {
      const [x0, x1, x2] = t.x as [number, number, number], [z0, z1, z2] = t.z as [number, number, number];
      const den = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
      if (Math.abs(den) < 1e-9) continue;
      const l0 = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / den;
      const l1 = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / den;
      const l2 = 1 - l0 - l1;
      if (l0 < -1e-4 || l1 < -1e-4 || l2 < -1e-4) continue;
      best = Math.max(best, l0 * t.a[0]! + l1 * t.a[1]! + l2 * t.a[2]!);
    }
    return best;
  };
  // The west shop bay between z 69.1 and 73.3: its real roof front and height.
  let wall: { x: number; h: number; z0: number; z1: number } | null = null;
  const m = new THREE.Matrix4();
  scene.root.traverse((o: any) => {
    if (!o.isInstancedMesh || !o.name.includes("box:wallTiles")) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      let x0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const dx of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) for (const dz of [-0.5, 0.5]) {
        w.set(dx, dy, dz).applyMatrix4(m);
        x0 = Math.min(x0, w.x); x1 = Math.max(x1, w.x); y1 = Math.max(y1, w.y);
        z0 = Math.min(z0, w.z); z1 = Math.max(z1, w.z);
      }
      if (x1 > -29.0 && x1 < -28.4 && y1 > 5 && z0 > 68.9 && z1 < 73.5) wall = { x: x1, h: y1, z0, z1 };
    }
  });
  expect(wall, "west shop wall").toBeTruthy();
  const { x, h, z0, z1 } = wall!;
  const zMid = (z0 + z1) / 2, east = 6 / 14, north = 10 / 6;
  const near = 0.4 * east * h, far = east * h + 0.15;
  const pin = { x: x + near, z: zMid - north * near };
  expect(pin.x, "shade lies east of the wall").toBeGreaterThan(x);
  expect(pin.z, "shade lies north of the wall").toBeLessThan(zMid);
  expect(alphaAt(pin.x, pin.z), "shade along the sun vector").toBeGreaterThan(0.08);
  expect(alphaAt(x + 0.2 * east * h, zMid - north * 0.2 * east * h), "shade reaches the wall foot").toBeGreaterThan(0.08);
  expect(alphaAt(x + far, zMid - north * far), "shade ends at the height's length").toBeLessThan(0.04);
  // The east shops stand at x = -23.5; their foot shade lies on the street in front of them.
  for (const z of [52, 60, 70, 80, 90, 100]) {
    expect(alphaAt(-23.52, z), `east wall foot shade at z ${z}`).toBeGreaterThan(0.2);
  }
  // A lamp banner hangs clear of the shops; shade straight under it would float on the sunny paving.
  let floating = 0;
  for (let px = -25; px <= -24; px += 0.05) for (let pz = 78.8; pz <= 80.2; pz += 0.05) floating = Math.max(floating, alphaAt(px, pz));
  expect(floating, "shade floating under the lamp banner").toBeLessThan(0.02);
  const allowed = (px: number, pz: number) =>
    (px >= -28.51 && px <= -23.49 && pz >= 51.09 && pz <= 104.21) ||
    (px >= -23.51 && px <= -13.69 && pz >= 83.19 && pz <= 87.41) ||
    (px >= -28.41 && px <= -23.59 && pz >= 104.19 && pz <= 111.96) ||
    (px >= -40.01 && px <= 20.01 && pz >= 111.94 && pz <= 137.46);
  for (const t of tris) for (let k = 0; k < 3; k++) {
    expect(t.z[k], "shade stays out of PAL").toBeGreaterThan(51.0);
    expect(allowed(t.x[k]!, t.z[k]!), `shade outside footprints at ${t.x[k]!.toFixed(2)},${t.z[k]!.toFixed(2)}`).toBe(true);
  }
  scene.dispose?.();
}, 60_000);

it("gives the phone platform edge the desktop paving yellow and leaves coping and safety line alone", async () => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  const phoneRaw = await catalogPart(new URL("../../assets/library/mobile/glb/gteki_platform_edge_l6000_dots.glb", import.meta.url));
  const desktopRaw = await catalogPart(new URL("../../assets/library/glb/gteki_platform_edge_l6000_dots.glb", import.meta.url));
  const low = await buildScene({ THREE, quality: "low" } as Parameters<typeof buildScene>[0]);
  const high = await buildScene({ THREE, quality: "high" } as Parameters<typeof buildScene>[0]);
  try {
    const materialOf = (root: any, name: string) => {
      let found: any = null;
      root.traverse((n: any) => { if (n.isMesh && n.material?.name === name) found ??= n.material; });
      return found;
    };
    const edgeMeshes = (root: any) => {
      const out: any[] = [];
      root.traverse((o: any) => { if (o.isInstancedMesh && o.parent?.name?.startsWith("kit edge ")) out.push(o); });
      return out;
    };
    // Each phone palette swatch has one constant UV per face. The tactile band is the swatch at
    // (0.09375, 0.21875); the safety line is (0.71875, 0.21875) and the coping body (0.34375, 0.09375).
    const cells = (mesh: any) => {
      const g = mesh.geometry, uv = g.getAttribute("uv"), index = g.getIndex();
      const count = index ? index.count : g.getAttribute("position").count;
      const out: { cell: string; material: any }[] = [];
      for (let i = 0; i < count; i += 3) {
        const verts = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k);
        const u = uv.getX(verts[0]!), v = uv.getY(verts[0]!);
        for (const w of verts.slice(1)) {
          expect(Math.abs(uv.getX(w) - u), "one palette cell per face").toBeLessThan(1e-6);
          expect(Math.abs(uv.getY(w) - v), "one palette cell per face").toBeLessThan(1e-6);
        }
        const near = (cu: number, cv: number) => Math.abs(u - cu) < 1e-3 && Math.abs(v - cv) < 1e-3;
        const cell = near(0.09375, 0.21875) ? "tactile" : near(0.71875, 0.21875) ? "line" : near(0.34375, 0.09375) ? "coping" : "other";
        out.push({ cell, material: mesh.material });
      }
      return out;
    };
    const phoneTris = edgeMeshes(low.root).flatMap(cells);
    const materials = (cell: string) => [...new Set(phoneTris.filter(t => t.cell === cell).map(t => t.material))];
    expect(phoneTris.filter(t => t.cell === "other"), "unclassified palette faces").toEqual([]);
    const tactile = materials("tactile"), line = materials("line"), coping = materials("coping");
    expect(tactile, "one paving material").toHaveLength(1);
    expect(line, "one safety line material").toHaveLength(1);
    expect(coping, "one coping material").toHaveLength(1);
    expect(line[0]).toBe(coping[0]);
    expect(tactile[0]).not.toBe(line[0]);
    // The paving takes the desktop rule's colour and emissive; the rest stays the untouched palette.
    const paving = tactile[0], rest = line[0], rawPalette = materialOf(phoneRaw, "gteki_palette");
    const deskYellow = edgeMeshes(high.root).map((m: any) => m.material).find((m: any) => m.name === "gteki_tactile_dots");
    expect(deskYellow, "desktop tactile material").toBeTruthy();
    expect(paving.color.r).toBe(1.4);
    expect(paving.color.g).toBe(1.2);
    expect(paving.color.b).toBe(0.18);
    expect([paving.color.r, paving.color.g, paving.color.b]).toEqual([deskYellow.color.r, deskYellow.color.g, deskYellow.color.b]);
    expect(paving.emissive.getHex()).toBe(0xd6a500);
    expect(paving.emissive.getHex()).toBe(deskYellow.emissive.getHex());
    expect(paving.emissiveIntensity).toBe(deskYellow.emissiveIntensity);
    expect(paving.emissiveMap).toBe(deskYellow.emissiveMap);
    expect(paving.emissiveMap).toBeNull();
    expect(rest.name).toBe("gteki_palette");
    expect([rest.color.r, rest.color.g, rest.color.b]).toEqual([rawPalette.color.r, rawPalette.color.g, rawPalette.color.b]);
    expect([rest.emissive.r, rest.emissive.g, rest.emissive.b]).toEqual([rawPalette.emissive.r, rawPalette.emissive.g, rawPalette.emissive.b]);
    expect(rest.emissiveIntensity).toBe(rawPalette.emissiveIntensity);
    expect(Boolean(rest.emissiveMap)).toBe(true);
    // The desktop edge keeps the tactile rule and leaves coping and safety line as loaded.
    expect(deskYellow.color.r).toBe(1.4);
    expect(deskYellow.color.g).toBe(1.2);
    expect(deskYellow.color.b).toBe(0.18);
    expect(deskYellow.emissive.getHex()).toBe(0xd6a500);
    for (const name of ["gteki_floor_granite_dark", "gteki_vertical_safety_yellow"]) {
      const built = edgeMeshes(high.root).map((m: any) => m.material).find((m: any) => m.name === name);
      const base = materialOf(desktopRaw, name);
      expect(built, name).toBeTruthy();
      expect(built.color.getHex(), name).toBe(base.color.getHex());
      expect(built.emissive.getHex(), name).toBe(base.emissive.getHex());
    }
  } finally {
    low.dispose?.();
    high.dispose?.();
  }
}, 60_000);
