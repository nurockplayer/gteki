// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import * as portalCut from "../../../../apps/web/src/explorer/portalCut.ts";
import { loadShinjukuBundle } from "../../../shinjuku/data/bundle.ts";
import { depatoPreviewBundle, layouts as shinjukuLayouts } from "../../../shinjuku/scene/depato.ts";
import floorData from "../../data/depato-floors.json";
import manifest from "../../gteki/station.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import tenants from "../../gteki/tenants.json";
import { sunshineBundle, sunshineLayouts } from "../sunshine.ts";
import { buildDepatoInterior } from "./interior.ts";
import { buildPilotScene, ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { buildTobuInterior } from "./tobu-interior.ts";

it("keeps the Northeast B1 station passage and shopfronts outside the PARCO rollout cut", async () => {
  const ik = parseStationFiles(manifest, graph, pois, tenants);
  if (!ik.ok) throw new Error("Ikebukuro station files failed validation");
  const ctx = { THREE, bundle: previewBundle(ik.bundle), enuToRenderer, quality: "low" } as SceneContext;

  // Capture the station shell cuts before the hook builds the store interiors.
  const captured = new Error("Station shell cut regions captured");
  const cut = vi.spyOn(portalCut, "cutRegions").mockImplementationOnce(() => { throw captured; });
  try {
    const base = () => ({ root: new THREE.Group(), walkable: [], dispose() {} });
    await expect(buildPilotScene(ctx, base, [])).rejects.toBe(captured);
    const [, regions] = cut.mock.calls[0]!;
    const isCut = (point: THREE.Vector3) => regions.some(region =>
      region.bounds.containsPoint(point) && region.planes.every(plane => plane(point) >= 0));

    expect(isCut(new THREE.Vector3(89, 28.45, -119)), "PARCO B1 store interior").toBe(true);
    // Renderer-space samples from the guide edge, bay captures, and wall ray beneath the exit sign.
    const passage = {
      "passage floor by the deli": new THREE.Vector3(77.14, 28.45, -114.34),
      "guide path midpoint": new THREE.Vector3(80.75, 28.45, -111.75),
      "deli shopfront": new THREE.Vector3(74.83, 30.03, -108.97),
      "Wagashi shopfront": new THREE.Vector3(80.79, 30.03, -106.38),
      "passage wall beneath the exit sign": new THREE.Vector3(71.473, 30.249, -110.921),
    };
    expect(Object.entries(passage).filter(([, point]) => isCut(point)).map(([name]) => name)).toEqual([]);
  } finally {
    cut.mockRestore();
  }
});

it("builds tenant board atlases for every department-store preview", () => {
  const ik = parseStationFiles(manifest, graph, pois, tenants);
  if (!ik.ok) throw new Error("Ikebukuro station files failed validation");
  const previews = [
    { bundle: depatoPreviewBundle(loadShinjukuBundle().bundle), layouts: shinjukuLayouts },
    { bundle: sunshineBundle(previewBundle(ik.bundle)), layouts: [...ikebukuroDepatoLayouts(), ...sunshineLayouts()] },
  ];

  // Node has no canvas. Use full-em glyph widths to exercise the real packers conservatively.
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({
        font: "",
        measureText(text: string) { return { width: text.length * Number(this.font.match(/([\d.]+)px/)![1]) }; },
        fillRect() {},
        fillText() {},
      }),
    }),
  });
  try {
    const camera = new THREE.PerspectiveCamera();
    for (const { bundle, layouts } of previews) {
      for (const layout of layouts) {
        const store = layout.input.store.id;
        const ctx = { THREE, bundle, enuToRenderer, quality: store === "tobu-ikebukuro" ? "high" : "low" } as SceneContext;
        const build = store === "tobu-ikebukuro" ? buildTobuInterior : buildDepatoInterior;
        const interior = build(ctx, layout, store === "tobu-ikebukuro" ? new THREE.Texture() : undefined);
        try {
          const { level, point: [x, z] } = layout.input.entrances[0]!;
          interior.setAvatar({ x, y: layout.height(level), z });
          expect(() => interior.update(camera), store).not.toThrow();
          expect(interior.root.userData.depato, `${store} finished building`).toBeDefined();
          if (store === "tobu-ikebukuro") {
            const matrix = new THREE.Matrix4();
            const shoppers: THREE.Vector3[] = [];
            interior.root.traverse(object => {
              if (object.name !== "crowd_low") return;
              const mesh = object as THREE.InstancedMesh;
              for (let i = 0; i < mesh.count; i++) {
                mesh.getMatrixAt(i, matrix);
                shoppers.push(new THREE.Vector3().setFromMatrixPosition(matrix));
              }
            });
            expect(shoppers.length).toBeGreaterThan(1);
            const smallestGap = Math.min(...shoppers.flatMap((a, i) => shoppers.slice(i + 1).map(b => a.distanceTo(b))));
            expect(smallestGap).toBeGreaterThanOrEqual(0.5);
          }
        } finally {
          interior.dispose();
        }
      }
    }
  } finally {
    vi.unstubAllGlobals();
  }
}, 30_000);

it("keeps Lumine standing and riding phone-low within budget with every sourced fascia and clear public nodes", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "lumine-ikebukuro")!;
  const source = floorData.stores.find(store => store.id === plan.input.store.id)!;
  const { root, setAvatar, update, colliders, dispose } = buildDepatoInterior(ctx, plan);
  const camera = new THREE.PerspectiveCamera();
  const { x, from, to } = plan.stair;
  const [doorX, doorZ] = plan.input.entrances[0]!.point;
  try {
    for (const { state, level, avatar, maxTriangles, maxDraws } of [
      { state: "B1 standing", level: "B1", avatar: { x: x + 0.95, y: plan.height("B1"), z: to + 1 }, maxTriangles: 32_000, maxDraws: 26 },
      { state: "1F standing", level: "1F", avatar: { x: doorX, y: plan.height("1F"), z: doorZ }, maxTriangles: 22_000, maxDraws: 23 },
      { state: "B1 to 1F ride", level: "B1", avatar: { x: x - 0.95, y: (plan.height("B1") + plan.height("1F")) / 2, z: (from + to) / 2 }, maxTriangles: 40_000, maxDraws: 29 },
    ]) {
      const sourced = source.floors.find(floor => floor.level === level)!.tenants;
      setAvatar(avatar);
      update(camera);
      let triangles = 0, draws = 0;
      const listings: number[] = [];
      root.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const geometry = object.geometry;
        triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 *
          (object instanceof THREE.InstancedMesh ? object.count : 1);
        draws++;
        if (object.name === `retail-tenant-signs-${level}` &&
            (level === "B1" ? object.material instanceof THREE.MeshBasicMaterial && object.material.transparent :
              object.getObjectByName("retail-tenant-end-signs-1F"))) {
          listings.push(...object.userData.listings);
        }
      });
      console.info(`Lumine ${state} phone-low: ${triangles} triangles / ${draws} draws / ${listings.length} of ${sourced.length} names`);
      expect(listings.sort((a, b) => a - b), state).toEqual(sourced.map((_, i) => i));
      expect(triangles, state).toBeLessThanOrEqual(maxTriangles);
      expect(draws, state).toBeLessThanOrEqual(maxDraws);
    }

    const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, 2.45);
    const publicIds = new Set(station.bundle.nodes.map(node => node.id));
    for (const { id, position } of bundle.nodes) {
      if (!publicIds.has(id) && !id.startsWith("depato-lumine")) continue;
      if (position.z == null || !plan.floors.some(floor => Math.abs(position.z! - plan.height(floor.level)) < 1) ||
          !plan.contains([position.x, -position.y])) continue;
      ray.ray.origin.set(position.x, position.z + 2.5, -position.y);
      expect(ray.intersectObjects(colliders, false), id).toHaveLength(0);
    }
  } finally {
    dispose();
  }
});

function checkDirectories(check: (frame: THREE.Box3, interior: ReturnType<typeof buildDepatoInterior>,
  routes: THREE.Line3[], label: string) => void) {
  const ik = parseStationFiles(manifest, graph, pois, tenants);
  if (!ik.ok) throw new Error("Ikebukuro station files failed validation");
  const sunshine = sunshineLayouts();
  const previews = [
    { bundle: depatoPreviewBundle(loadShinjukuBundle().bundle), layouts: shinjukuLayouts },
    { bundle: sunshineBundle(previewBundle(ik.bundle)), layouts: [...ikebukuroDepatoLayouts(), ...sunshine] },
  ];
  const camera = new THREE.PerspectiveCamera();
  for (const { bundle, layouts } of previews) for (const plan of layouts) {
    const store = plan.input.store.id;
    const tobu = store === "tobu-ikebukuro";
    const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
    const interior = tobu ? buildTobuInterior(ctx, plan) : buildDepatoInterior(ctx, plan, undefined, sunshine.find(s => s === plan)?.plaza);
    try {
      const { level, point: [x, z] } = plan.input.entrances[0]!;
      interior.setAvatar({ x, y: plan.height(level), z });
      interior.update(camera);
      const floors = new Map(bundle.nodes.map(node => [node.id, node.floorId]));
      for (const floor of plan.floors) {
        const y = plan.height(floor.level);
        const floorId = `depato-${store}-${floor.level}-floor`;
        const routes = bundle.edges.filter(edge => edge.mode === "walk" &&
          (floors.get(edge.from) === floorId || floors.get(edge.to) === floorId)).flatMap(edge =>
          edge.geometry.slice(1).map((b, i) => {
            const a = edge.geometry[i]!;
            return new THREE.Line3(new THREE.Vector3(a.x, y + 1, -a.y), new THREE.Vector3(b.x, y + 1, -b.y));
          }));
        const frames: THREE.Box3[] = [];
        interior.root.traverse(object => {
          if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh) return;
          const position = object.geometry.getAttribute("position");
          if (object.geometry.index || position.count % 36 !== 0) return;
          // The frames are merged, non-indexed box meshes with 36 vertices per box.
          for (let i = 0; i < position.count; i += 36) {
            if (Math.abs(position.getY(i) - y - (tobu ? 2.3 + 0.475 * Math.min(1, 2 / plan.floors.length) + 0.0375 : 1.96)) > 0.001) continue;
            const frame = new THREE.Box3();
            for (let j = i; j < i + 36; j++) frame.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, j));
            const size = frame.getSize(new THREE.Vector3());
            if (Math.abs(size.y - (tobu ? 0.075 : 1.96)) > 0.001 ||
                Math.abs(Math.hypot(size.x, size.z) - Math.hypot(1.56, 0.085)) > 0.09) continue;
            if (tobu) frame.min.y = y;
            frames.push(frame);
          }
        });
        expect(frames.length, floorId).toBeGreaterThan(0);
        for (const frame of frames) check(frame, interior, routes, floorId);
      }
    } finally {
      interior.dispose();
    }
  }
}

it("matches the directory colliders to their rendered frames", () => {
  checkDirectories((frame, interior, _, floor) => {
    const center = frame.getCenter(new THREE.Vector3());
    const colliders = interior.colliders.map(mesh => new THREE.Box3().setFromObject(mesh));
    const collider = colliders.find(box => box.containsPoint(center) &&
      box.getSize(new THREE.Vector3()).distanceTo(frame.getSize(new THREE.Vector3())) < 0.1);
    expect(collider, floor).toBeDefined();
    expect(collider!.min.distanceTo(frame.min), floor).toBeLessThan(0.1);
    expect(collider!.max.distanceTo(frame.max), floor).toBeLessThan(0.1);
    expect(colliders.some(box => box !== collider && Math.abs(box.max.y - box.min.y - 0.95) < 0.001 &&
      box.intersectsBox(frame)), floor).toBe(false);
  });
}, 30_000);

it("keeps generated walk links clear of directory frames", () => {
  checkDirectories((frame, _, routes, floor) => {
    const walkerSpace = frame.clone().expandByScalar(0.3);
    const ray = new THREE.Ray(), hit = new THREE.Vector3();
    const blocked = routes.some(({ start, end }) => walkerSpace.containsPoint(start) ||
      (ray.set(start, end.clone().sub(start).normalize()).intersectBox(walkerSpace, hit) !== null &&
        start.distanceToSquared(hit) <= start.distanceToSquared(end)));
    expect(blocked, floor).toBe(false);
  });
}, 30_000);

it("keeps every store's perimeter walls inside its outline so no interior wall pokes through a building facade", () => {
  const ik = parseStationFiles(manifest, graph, pois, tenants);
  if (!ik.ok) throw new Error("Ikebukuro station files failed validation");
  const previews = [
    { bundle: depatoPreviewBundle(loadShinjukuBundle().bundle), layouts: shinjukuLayouts },
    { bundle: previewBundle(ik.bundle), layouts: ikebukuroDepatoLayouts() },
  ];
  const outside = (footprint: readonly (readonly [number, number])[], x: number, z: number) => {
    let inside = false;
    let edge = Infinity;
    for (let i = 0, j = footprint.length - 1; i < footprint.length; j = i++) {
      const [ax, az] = footprint[j]!, [bx, bz] = footprint[i]!;
      if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      edge = Math.min(edge, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)));
    }
    return inside ? 0 : edge;
  };
  const camera = new THREE.PerspectiveCamera();
  const worst: string[] = [];
  for (const { bundle, layouts } of previews) {
    for (const layout of layouts) {
      if (layout.input.store.id === "tobu-ikebukuro") continue;
      const interior = buildDepatoInterior({ THREE, bundle, enuToRenderer, quality: "low" } as SceneContext, layout);
      try {
        const { level, point: [x, z] } = layout.input.entrances[0]!;
        interior.setAvatar({ x, y: layout.height(level), z });
        interior.update(camera);
        interior.root.updateMatrixWorld(true);
        const v = new THREE.Vector3();
        interior.root.traverse(object => {
          if (!(object instanceof THREE.Mesh) || !object.name.startsWith("retail-shell-")) return;
          const positions = object.geometry.getAttribute("position");
          let max = 0;
          for (let i = 0; i < positions.count; i++) {
            v.fromBufferAttribute(positions, i).applyMatrix4(object.matrixWorld);
            max = Math.max(max, outside(layout.input.footprint, v.x, v.z));
          }
          if (max > 0.002) worst.push(`${layout.input.store.id} ${object.name}: ${max.toFixed(3)} m outside`);
        });
      } finally {
        interior.dispose();
      }
    }
  }
  expect(worst).toEqual([]);
});
