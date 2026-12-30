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
import { cutSouthShells } from "../../pilots/koenji/scene/look-south.ts";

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
