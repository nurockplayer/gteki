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
  // Stop at the equipment faces, but keep all four gate passages clear.
  for (const [x, z, dx, dz, distance] of [
    [-6.28, -3, 0, -1, 1.354], [-7, -3.64, 1, 0, 1.26], [-3, 3.93, -1, 0, 1.306],
    [-3, 13, -1, 0, 1.218],
    // Five cabinet centrelines after the transverse scale and hall offset.
    [-3, -2.68, -1, 0, 1.35], [-3, -1.45, -1, 0, 1.35], [-3, -0.22, -1, 0, 1.35],
    [-3, 1.01, -1, 0, 1.35], [-3, 2.69, -1, 0, 1.35],
  ] as const) {
    ray.set(new THREE.Vector3(x, 0.62, z), new THREE.Vector3(dx, 0, dz));
    ray.far = 2;
    expect(ray.intersectObjects(scene.colliders)[0]?.distance, `equipment at ${x},${z}`).toBeCloseTo(distance, 2);
  }
  for (const z of [-2.065, -0.835, 0.395, 1.85]) {
    ray.set(new THREE.Vector3(-3, 0.62, z), new THREE.Vector3(-1, 0, 0));
    ray.far = 4;
    expect(ray.intersectObjects(scene.colliders), `gate at ${z}`).toHaveLength(0);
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

it("parks one or two bicycles at a time along LOOK with a clear 3 m lane and solid bicycles on both tiers", async () => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  for (const quality of ["high", "low"] as const) {
    const scene = await buildScene({ THREE, quality } as Parameters<typeof buildScene>[0]);
    const lane = new THREE.Box3(new THREE.Vector3(-27.5, 0, 69), new THREE.Vector3(-24.5, 2, 112));
    const parked: any[] = [];
    for (const mesh of scene.root.children as any[]) {
      if (!mesh.isInstancedMesh || mesh.material.name !== "bike_parts") continue;
      mesh.geometry.computeBoundingBox();
      for (let i = 0; i < mesh.count; i++) {
        const matrix = new THREE.Matrix4();
        mesh.getMatrixAt(i, matrix);
        const bounds = mesh.geometry.boundingBox.clone().applyMatrix4(matrix);
        expect(bounds.intersectsBox(lane)).toBe(false);
        parked.push(bounds.getCenter(new THREE.Vector3()));
      }
    }
    expect(parked.length, quality).toBeLessThanOrEqual(8);
    // Bicycles within 3 m of each other share a place. Places are at least 5 m apart.
    const places: any[][] = [];
    for (const bike of parked) {
      const near = places.find(place => place.some(other => other.distanceTo(bike) < 3));
      if (near) near.push(bike); else places.push([bike]);
    }
    for (const place of places) {
      expect(place.length, `${quality} ${place[0].z}`).toBeLessThanOrEqual(2);
      for (const other of places) if (other !== place) for (const a of place) for (const b of other)
        expect(a.distanceTo(b), `${quality} ${a.z} ${b.z}`).toBeGreaterThan(5);
    }
    for (const side of [-1, 1]) {
      const bikes = parked.filter(bike => Math.sign(bike.x + 26) === side);
      expect(bikes.length, `${quality} side ${side}`).toBeGreaterThanOrEqual(2);
      for (const bike of bikes) {
        const ray = new THREE.Raycaster(new THREE.Vector3(-26, BODY_HEIGHTS[0], bike.z), new THREE.Vector3(side, 0, 0));
        const stop = (ray.intersectObjects(scene.colliders)[0]!.point.x + 26) * side;
        expect(stop).toBeLessThan((bike.x + 26) * side);
        expect(stop).toBeGreaterThanOrEqual(1.5);
      }
    }
    scene.dispose?.();
  }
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
}, 300_000);

it.each(["high", "low"] as const)("shades LOOK fronts and the station sign foot from one sun without stacking (%s)", async quality => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  const scene = await buildScene({ THREE, quality } as Parameters<typeof buildScene>[0]);
  try {
    const shade: any = scene.root.getObjectByName("look shade");
    expect(shade, "shade mesh on " + quality).toBeTruthy();
    expect(shade.isMesh && !shade.isInstancedMesh, "one shade draw").toBe(true);
    shade.updateMatrixWorld(true);
    const geo = shade.geometry, pos = geo.getAttribute("position"), col = geo.getAttribute("color");
    expect(col?.itemSize, "vertex alpha").toBe(4);
    const v = new THREE.Vector3();
    const tris: { x: number[]; z: number[]; a: number[]; bx0: number; bx1: number; bz0: number; bz1: number }[] = [];
    const index = geo.index, count = index ? index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const ids = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k);
      const t = { x: [] as number[], z: [] as number[], a: [] as number[], bx0: Infinity, bx1: -Infinity, bz0: Infinity, bz1: -Infinity };
      for (const id of ids) {
        v.fromBufferAttribute(pos, id).applyMatrix4(shade.matrixWorld);
        t.x.push(v.x); t.z.push(v.z); t.a.push(col.getW(id));
        t.bx0 = Math.min(t.bx0, v.x); t.bx1 = Math.max(t.bx1, v.x);
        t.bz0 = Math.min(t.bz0, v.z); t.bz1 = Math.max(t.bz1, v.z);
      }
      tris.push(t);
    }
    // Drawn as one layer per pixel: brightness factor is the product of every triangle covering the point.
    const groundFactor = (x: number, z: number) => {
      let f = 1;
      for (const t of tris) {
        if (x <= t.bx0 || x >= t.bx1 || z <= t.bz0 || z >= t.bz1) continue;
        const [x0, x1, x2] = t.x as [number, number, number], [z0, z1, z2] = t.z as [number, number, number];
        const den = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
        if (Math.abs(den) < 1e-12) continue;
        const l0 = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / den;
        const l1 = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / den;
        const l2 = 1 - l0 - l1;
        if (l0 <= 1e-6 || l1 <= 1e-6 || l2 <= 1e-6) continue;
        f *= 1 - (l0 * t.a[0]! + l1 * t.a[1]! + l2 * t.a[2]!);
      }
      return f;
    };
    // 1. A west front (布と糸, z 73.3..78.9, tone 0xd9c9ae) sits in the same shade as the ground before it.
    //    A sunny east front (z 70.1..74.6, tone 0xe4c494) keeps today's colour.
    const m = new THREE.Matrix4(), c = new THREE.Color();
    const boxes: { finish: string; x0: number; x1: number; y1: number; z0: number; z1: number; r: number; g: number; b: number }[] = [];
    scene.root.traverse((o: any) => {
      if (!o.isInstancedMesh) return;
      const finish = o.name.split("box:")[1];
      if (!finish) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m); o.getColorAt(i, c);
        let x0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const dx of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) for (const dz of [-0.5, 0.5]) {
          v.set(dx, dy, dz).applyMatrix4(m);
          x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y);
          z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
        }
        boxes.push({ finish, x0, x1, y1, z0, z1, r: c.r, g: c.g, b: c.b });
      }
    });
    const ratio = (q: (typeof boxes)[number], tone: number) => {
      const base = new THREE.Color(tone);
      return (q.r / base.r + q.g / base.g + q.b / base.b) / 3;
    };
    const west = boxes.find(q => q.finish === "wallTiles" && q.z0 > 73.2 && q.z1 < 79.0 && q.x0 > -28.7 && q.x0 < -28.6 && q.y1 > 5);
    const east = boxes.find(q => q.finish === "wallTiles" && q.z0 > 70.0 && q.z1 < 74.7 && q.x0 > -22.9 && q.x0 < -22.8 && q.y1 > 4);
    expect(west, "west front wall").toBeTruthy();
    expect(east, "east front wall").toBeTruthy();
    const ground = groundFactor(-28.4, 76);
    expect(ground, "ground shade before the west front").toBeLessThan(0.75);
    const shadedFront = ratio(west!, 0xd9c9ae);
    expect(Math.abs(shadedFront - ground), `west front ${shadedFront.toFixed(3)} vs ground ${ground.toFixed(3)}`).toBeLessThanOrEqual(0.1 * ground);
    expect(Math.abs(ratio(east!, 0xe4c494) - 1), "sunny front keeps its colour").toBeLessThan(1e-6);
    // A lit strip on the same west front keeps its own light.
    const lit = boxes.find(q => q.finish === "lit" && q.z0 > 73.4 && q.z1 < 78.8 && q.x1 < -27.9 && q.x0 > -28.3);
    expect(lit, "west front lit strip").toBeTruthy();
    expect(Math.abs(ratio(lit!, 0xffebbe) - 1), "lit strip keeps its light").toBeLessThan(1e-6);
    // 2. The 新高円寺駅 sign at the east kerb shades the ground on its side away from the sun.
    expect(groundFactor(-23.83, 99.71), "foot of the east station sign, away from the sun").toBeLessThan(0.9);
    expect(groundFactor(-24.3, 100.5), "sun side of the station sign").toBeCloseTo(1, 5);
    expect(groundFactor(-27.71, 73.95), "foot of the west station sign, away from the sun").toBeLessThan(0.8);
    // 3. No ground point is darker than one shade's factor (1 - 0.34), overlaps included.
    const limit = 1 - 0.34 - 1e-6;
    const rects = [[-28.5, -23.5, 51.1, 104.2], [-23.5, -13.7, 83.2, 87.4], [-28.4, -23.6, 104.2, 111.95], [-40, 20, 111.95, 137.45]];
    let darkest = 1;
    for (const [x0, x1, z0, z1] of rects) for (let x = x0! + 0.074; x < x1!; x += 0.2) for (let z = z0! + 0.074; z < z1!; z += 0.2)
      darkest = Math.min(darkest, groundFactor(x, z));
    expect(darkest, "darkest ground factor").toBeGreaterThanOrEqual(limit);
    // 4. Draws stay put: one shade mesh, the fronts recolour existing instances; dispose releases the shade.
    // LOOK street draws 673 meshes on high and 220 on low before and after the change.
    let draws = 0;
    scene.root.traverse((o: any) => { if (o.isMesh && o.visible !== false) draws++; });
    expect(draws, "draws on " + quality).toBeLessThanOrEqual(({ high: 673, low: 220 } as Record<string, number>)[quality]! + 2);
    let live = 0;
    const geoDispose = geo.dispose.bind(geo);
    geo.dispose = () => { live++; geoDispose(); };
    const matDispose = shade.material.dispose.bind(shade.material);
    shade.material.dispose = () => { live++; matDispose(); };
    scene.dispose?.();
    expect(live, "shade released on leave").toBe(2);
  } finally { scene.dispose?.(); }
}, 300_000);

it.each(["high", "low"] as const)("keeps the south junction's slanted shade edge within 5 cm of its true line (%s)", async quality => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  const scene = await buildScene({ THREE, quality } as Parameters<typeof buildScene>[0]);
  try {
    const shade: any = scene.root.getObjectByName("look shade");
    expect(shade, "shade mesh on " + quality).toBeTruthy();
    shade.updateMatrixWorld(true);
    const geo = shade.geometry, pos = geo.getAttribute("position"), col = geo.getAttribute("color");
    const v = new THREE.Vector3();
    const tris: { x: number[]; z: number[]; a: number[]; bx0: number; bx1: number; bz0: number; bz1: number }[] = [];
    const index = geo.index, count = index ? index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const ids = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k);
      const t = { x: [] as number[], z: [] as number[], a: [] as number[], bx0: Infinity, bx1: -Infinity, bz0: Infinity, bz1: -Infinity };
      for (const id of ids) {
        v.fromBufferAttribute(pos, id).applyMatrix4(shade.matrixWorld);
        t.x.push(v.x); t.z.push(v.z); t.a.push(col.getW(id));
        t.bx0 = Math.min(t.bx0, v.x); t.bx1 = Math.max(t.bx1, v.x);
        t.bz0 = Math.min(t.bz0, v.z); t.bz1 = Math.max(t.bz1, v.z);
      }
      tris.push(t);
    }
    const alphaAt = (x: number, z: number) => {
      let best = 0;
      for (const t of tris) {
        if (x <= t.bx0 || x >= t.bx1 || z <= t.bz0 || z >= t.bz1) continue;
        const [x0, x1, x2] = t.x as [number, number, number], [z0, z1, z2] = t.z as [number, number, number];
        const den = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
        if (Math.abs(den) < 1e-12) continue;
        const l0 = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / den;
        const l1 = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / den;
        const l2 = 1 - l0 - l1;
        if (l0 < -1e-6 || l1 < -1e-6 || l2 < -1e-6) continue;
        best = Math.max(best, l0 * t.a[0]! + l1 * t.a[1]! + l2 * t.a[2]!);
      }
      return best;
    };
    // The west front at z 104.8..110.8 casts the slanted roof shade seen from the south junction.
    const m = new THREE.Matrix4();
    let wall: { x1: number; y1: number; z1: number } | null = null;
    scene.root.traverse((o: any) => {
      if (!o.isInstancedMesh || !o.name.includes("box:")) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        let x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const dx of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) for (const dz of [-0.5, 0.5]) {
          v.set(dx, dy, dz).applyMatrix4(m);
          x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y);
          z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
        }
        if (x1 > -28.7 && x1 < -28.4 && y1 > 4 && y1 < 10 && z0 > 104.7 && z0 < 104.9 && z1 > 110.7 && z1 < 110.9) wall = { x1, y1, z1 };
      }
    });
    expect(wall, "south junction west front").toBeTruthy();
    const { x1, y1: h, z1 } = wall!;
    const dx = (6 / 14) * h, dz = (-10 / 14) * h;
    const ax = x1, az = z1, bx = x1 + dx, bz = z1 + dz;
    const len = Math.hypot(bx - ax, bz - az);
    // Unit normal pointing into the shaded side (south-west of this north edge).
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    let inside = Infinity, outside = -Infinity;
    // Skip the stretch beside the wall foot and the blue awning, whose own shade lies outside the slanted edge.
    for (let s = 1.0; s <= len - 0.2 + 1e-9; s += 0.05) {
      const t = s / len;
      const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      inside = Math.min(inside, alphaAt(px + nx * 0.05, pz + nz * 0.05));
      outside = Math.max(outside, alphaAt(px - nx * 0.05, pz - nz * 0.05));
    }
    expect(inside, "drawn shade 5 cm inside the slanted edge").toBeGreaterThan(0.32);
    expect(outside, "drawn shade 5 cm outside the slanted edge").toBeLessThan(0.02);
  } finally { scene.dispose?.(); }
}, 300_000);

it.each(["high", "low"] as const)("keeps a thin winter branch's cast shade unbroken along its centre line (%s)", async quality => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  const scene = await buildScene({ THREE, quality } as Parameters<typeof buildScene>[0]);
  try {
    const shade: any = scene.root.getObjectByName("look shade");
    expect(shade, "shade mesh on " + quality).toBeTruthy();
    shade.updateMatrixWorld(true);
    const geo = shade.geometry, pos = geo.getAttribute("position"), col = geo.getAttribute("color");
    const v = new THREE.Vector3();
    const tris: { x: number[]; z: number[]; a: number[]; bx0: number; bx1: number; bz0: number; bz1: number }[] = [];
    const index = geo.index, count = index ? index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const ids = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k);
      const t = { x: [] as number[], z: [] as number[], a: [] as number[], bx0: Infinity, bx1: -Infinity, bz0: Infinity, bz1: -Infinity };
      for (const id of ids) {
        v.fromBufferAttribute(pos, id).applyMatrix4(shade.matrixWorld);
        t.x.push(v.x); t.z.push(v.z); t.a.push(col.getW(id));
        t.bx0 = Math.min(t.bx0, v.x); t.bx1 = Math.max(t.bx1, v.x);
        t.bz0 = Math.min(t.bz0, v.z); t.bz1 = Math.max(t.bz1, v.z);
      }
      tris.push(t);
    }
    const alphaAt = (x: number, z: number) => {
      let best = 0;
      for (const t of tris) {
        if (x <= t.bx0 || x >= t.bx1 || z <= t.bz0 || z >= t.bz1) continue;
        const [x0, x1, x2] = t.x as [number, number, number], [z0, z1, z2] = t.z as [number, number, number];
        const den = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
        if (Math.abs(den) < 1e-12) continue;
        const l0 = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / den;
        const l1 = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / den;
        const l2 = 1 - l0 - l1;
        if (l0 < -1e-6 || l1 < -1e-6 || l2 < -1e-6) continue;
        best = Math.max(best, l0 * t.a[0]! + l1 * t.a[1]! + l2 * t.a[2]!);
      }
      return best;
    };
    // Longest thin winter branch whose cast is narrower than the old 0.14 m grid cell.
    const m = new THREE.Matrix4();
    let branch: { ax: number; az: number; bx: number; bz: number; len: number; width: number } | null = null;
    scene.root.traverse((o: any) => {
      if (!o.isInstancedMesh || !o.name.includes("rod:paint")) return;
      const me = m.elements;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        let cx = 0, cz = 0, y1 = -Infinity;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const dx of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) for (const dz of [-0.5, 0.5]) {
          v.set(dx, dy, dz).applyMatrix4(m);
          x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x);
          y1 = Math.max(y1, v.y); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
        }
        cx = (x0 + x1) / 2; cz = (z0 + z1) / 2;
        if (!(cx > -30 && cx < -15 && cz > 115 && cz < 119.5 && y1 > 0.1)) continue;
        const radius = Math.max(Math.hypot(me[0]!, me[1]!, me[2]!), Math.hypot(me[8]!, me[9]!, me[10]!)) * 0.5;
        const width = radius * 3.2;
        if (radius >= 0.05 || width >= 0.13) continue;
        const c = { x: me[12]!, y: me[13]!, z: me[14]! };
        const hy = { x: me[4]! * 0.5, y: me[5]! * 0.5, z: me[6]! * 0.5 };
        const a0 = { x: c.x - hy.x, y: c.y - hy.y, z: c.z - hy.z }, a1 = { x: c.x + hy.x, y: c.y + hy.y, z: c.z + hy.z };
        const g0 = { x: a0.x + (6 / 14) * a0.y, z: a0.z + (-10 / 14) * a0.y };
        const g1 = { x: a1.x + (6 / 14) * a1.y, z: a1.z + (-10 / 14) * a1.y };
        const len = Math.hypot(g1.x - g0.x, g1.z - g0.z);
        if (len < 0.6 || (branch && len <= branch.len)) continue;
        branch = { ax: g0.x, az: g0.z, bx: g1.x, bz: g1.z, len, width };
      }
    });
    expect(branch, "thin winter branch cast").toBeTruthy();
    const { ax, az, bx, bz, len } = branch!;
    let min = Infinity;
    for (let s = 0.05; s <= len - 0.05 + 1e-9; s += 0.05) {
      const t = s / len;
      min = Math.min(min, alphaAt(ax + (bx - ax) * t, az + (bz - az) * t));
    }
    expect(min, "shade along the thin branch centre line").toBeGreaterThan(0.1);
  } finally { scene.dispose?.(); }
}, 300_000);

it.each(["high", "low"] as const)("shades west pots and plants with their front and leaves sunny east plants bright (%s)", async quality => {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  const THREE = await import(/* @vite-ignore */ url.href);
  const scene = await buildScene({ THREE, quality } as Parameters<typeof buildScene>[0]);
  try {
    const m = new THREE.Matrix4(), c = new THREE.Color(), v = new THREE.Vector3();
    const pieces: { shape: string; finish: string; x0: number; x1: number; z0: number; z1: number; r: number; g: number; b: number }[] = [];
    scene.root.traverse((o: any) => {
      if (!o.isInstancedMesh || !o.instanceColor) return;
      const tag = o.name.split(" · ").pop() ?? "";
      const [shape, finish] = tag.split(":");
      if (!shape || !finish) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m); o.getColorAt(i, c);
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const dx of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) for (const dz of [-0.5, 0.5]) {
          v.set(dx, dy, dz).applyMatrix4(m);
          x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x);
          z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
        }
        pieces.push({ shape, finish, x0, x1, z0, z1, r: c.r, g: c.g, b: c.b });
      }
    });
    const ratio = (q: (typeof pieces)[number], tone: number) => {
      const base = new THREE.Color(tone);
      return (q.r / base.r + q.g / base.g + q.b / base.b) / 3;
    };
    const nearest = (q: (typeof pieces)[number], tones: readonly number[], scale = 1) => {
      let best = tones[0]!, err = Infinity, ratio0 = 1;
      for (const tone of tones) {
        const base = new THREE.Color(tone);
        const err0 = (q.r - base.r * scale) ** 2 + (q.g - base.g * scale) ** 2 + (q.b - base.b * scale) ** 2;
        if (err0 < err) { err = err0; best = tone; ratio0 = ratio(q, tone); }
      }
      return { tone: best, ratio: ratio0, err };
    };
    const palette = [0xa83456, 0xefe8d7, 0x24655f, 0xc99d57, 0x526474] as const;
    const leafTones = [0x587b3f, 0x6a8c48, 0x4d6e3a, 0x7a9650] as const;
    // 花と鉢: leaf balls and shelf pots on the shaded west front.
    const westLeaves = pieces.filter(q => q.shape === "ball" && q.finish === "leaf" && q.x0 > -29.5 && q.x1 < -27.6 && q.z0 > 83.2 && q.z1 < 87.42);
    const westPots = pieces.filter(q => q.shape === "rod" && q.finish === "paint" && q.x0 > -29.5 && q.x1 < -27.6 && q.z0 > 83.2 && q.z1 < 87.42);
    expect(westLeaves.length, "west plant leaves").toBeGreaterThan(0);
    expect(westPots.length, "west pots").toBeGreaterThan(0);
    for (const leaf of westLeaves) expect(ratio(leaf, 0x54704c), "west leaf shade").toBeCloseTo(0.66, 3);
    for (const pot of westPots) {
      const hit = nearest(pot, palette, 0.66);
      expect(hit.err, "west pot colour matches a shelf tone").toBeLessThan(1e-6);
      expect(hit.ratio, "west pot shade").toBeCloseTo(0.66, 3);
    }
    // The side-lane tree on the sunny east side keeps its full leaf colour.
    const eastLeaves = pieces.filter(q => q.shape === "ball" && q.finish === "leaf" && q.x0 > -20 && q.z0 > 83 && q.z1 < 88);
    expect(eastLeaves.length, "east plant leaves").toBeGreaterThan(0);
    for (const leaf of eastLeaves) {
      const hit = nearest(leaf, leafTones);
      expect(hit.err, "east leaf colour matches a tree tone").toBeLessThan(1e-6);
      expect(hit.ratio, "east leaf keeps full light").toBeCloseTo(1, 5);
    }
  } finally { scene.dispose?.(); }
}, 300_000);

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
