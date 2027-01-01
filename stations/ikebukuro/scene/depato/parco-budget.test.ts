// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { loadAstraDressers, runAstraDressers } from "../../../../apps/web/src/explorer/astraDressers.ts";
import { AstraSkin, astraStationFrame } from "../../../../apps/web/src/explorer/astraSkin.ts";
import { makeGreybox } from "../../../../packages/godot/src/navmesh-greybox.ts";
import { headlessGltfTextures, headlessThree, installHeadlessDom, newShimUsage, stubRenderer } from "../../../../packages/godot/src/headless-dom.ts";
import { settleScene } from "../../../../packages/godot/src/export-scene.ts";
import { glbPrimitivePlugin, type StationSceneModule } from "../../../../packages/scene-api/src/index.ts";
import { expect, it, vi } from "vitest";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import floorData from "../../data/depato-floors.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import { buildDepatoInterior } from "./interior.ts";
import { depatoFrontages } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";

it("reserves the public north-east stair in the illustrative B1 perimeter and keeps the adjacent walls", () => {
  const parsed = parseStationFiles(manifest, graph, pois, tenants);
  if (!parsed.ok) throw new Error("Invalid station");
  const bundle = previewBundle(parsed.bundle);
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "ikebukuro-parco")!;
  const ctx = { THREE, bundle, enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const { root, setAvatar, update, colliders, walkable, dispose } = buildDepatoInterior(ctx, plan);
  try {
    setAvatar({ x: 70.7, y: plan.height("B1"), z: -111.45 });
    update(new THREE.PerspectiveCamera());
    root.updateMatrixWorld(true);
    const shell = root.getObjectByName("retail-shell-B1")!;
    const axis = new THREE.Vector3(3,0,1).normalize();
    const across = new THREE.Vector3(-1,0,3).normalize();
    for (const dx of [-1.5,-.8,0,.8,1.5]) for (const y of [28.7,29.7,30.9,31.6]) {
      const center = new THREE.Vector3(102.537,y,-111.654).addScaledVector(across,dx);
      const ray = new THREE.Raycaster(center.addScaledVector(axis,-1.5),axis,0,3);
      const wall = Math.abs(dx) > 1.1 || y > 31.25;
      expect(ray.intersectObjects(colliders, false).length > 0, `body ${dx} / ${y}`).toBe(wall);
      expect(ray.intersectObject(shell, false).length > 0, `wall ${dx} / ${y}`).toBe(wall);
    }
    // The floor stops at the stair head: over the first step the walker stands on the stair, not on the store.
    const b1 = plan.height("B1");
    const floorAt = (x: number, y: number) => [...walkable, shell].some(mesh =>
      new THREE.Raycaster(new THREE.Vector3(x, b1 + 0.5, -y), new THREE.Vector3(0, -1, 0), 0, 0.6).intersectObject(mesh, false).length > 0);
    for (const [x, y] of [[102.3, 111.73], [102.5, 111.67], [102.25, 111.1]] as const) expect(floorAt(x, y), `step ${x},${y}`).toBe(false);
    for (const [x, y] of [[102.1, 111.8], [101.8, 110.5], [102.8, 113]] as const) expect(floorAt(x, y), `hall ${x},${y}`).toBe(true);
  } finally { dispose(); }
});

it("separates the PARCO B1 ceiling, walls and warm floor in the built interior", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "ikebukuro-parco")!;
  const { root, setAvatar, update, dispose } = buildDepatoInterior(ctx, plan);
  const luma = (color: THREE.Color) => {
    const { r, g, b } = color.getRGB(new THREE.Color(), THREE.SRGBColorSpace);
    return 255 * (0.2126 * r + 0.7152 * g + 0.0722 * b);
  };
  try {
    setAvatar({ x: 70.7, y: plan.height("B1"), z: -111.45 });
    update(new THREE.PerspectiveCamera());
    const shell = root.getObjectByName("retail-shell-B1") as THREE.Mesh;
    const colors = shell.geometry.getAttribute("color");
    const normals = shell.geometry.getAttribute("normal");
    const positions = shell.geometry.getAttribute("position");
    const sample = (index: number) => luma(new THREE.Color().fromBufferAttribute(colors, index));
    const wall = Math.max(...Array.from({ length: colors.count }, (_, i) =>
      Math.abs(normals.getY(i)) < 0.01 && positions.getY(i) < plan.height("B1") + 0.1 ? sample(i) : 0));
    const floor = root.getObjectByName("retail-floor-B1") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const floorLuma = luma(floor.material.color);
    expect(sample(0) - wall, "ceiling above the wall finish").toBeGreaterThanOrEqual(12);
    expect(wall - floorLuma, "wall above the brightest floor finish").toBeGreaterThanOrEqual(60);
    expect(wall - floorLuma).toBeLessThanOrEqual(90);
    expect(floor.material.color.r).toBeGreaterThan(floor.material.color.b);
  } finally {
    dispose();
  }
});

it("places the sourced PARCO Main tenants within the standing and riding phone budgets and clears public nodes", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "ikebukuro-parco")!;
  const { root, setAvatar, update, colliders, dispose } = buildDepatoInterior(ctx, plan);
  const camera = new THREE.PerspectiveCamera();
  const pose = { x: 70.7, y: 28.45, z: -111.45 };
  const source = floorData.stores.find(store => store.id === "ikebukuro-parco")!;
  const { x, from, to } = plan.stair;
  try {
    for (const [level, next] of [["B2", "B1"], ["B1", "1F"], ["1F", undefined]] as const) {
      const height = plan.height(level);
      for (const riding of next ? [false, true] : [false]) {
        const state = riding ? `${level} to ${next} ride` : `${level} standing`;
        setAvatar(riding ? { x: x - 0.95, y: (height + plan.height(next!)) / 2, z: (from + to) / 2 } :
          level === "B1" ? pose : { x: x - 4, y: height, z: to + 2 });
        update(camera);
        let triangles = 0, draws = 0;
        const listings: number[] = [];
        root.traverseVisible(object => {
          if (!(object instanceof THREE.Mesh)) return;
          const geometry = object.geometry;
          triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 *
            (object instanceof THREE.InstancedMesh ? object.count : 1);
          draws += 1;
          if (object.name === `retail-tenant-signs-${level}`) listings.push(...object.userData.listings);
        });
        const sourced = source.floors.find(floor => floor.level === level)!.tenants;
        console.info(`PARCO Main ${state}: ${triangles} triangles / ${draws} draws / ${listings.length} of ${sourced.length} names`);
        expect(triangles, state).toBeGreaterThan(0);
        expect(triangles, state).toBeLessThanOrEqual(riding ? 40_000 : 32_000);
        expect(draws, state).toBeLessThanOrEqual(riding ? 29 : 26);
        if (!riding) expect(listings.sort((a, b) => a - b), state).toEqual(sourced.map((_, i) => i));
      }
    }
    const b2 = plan.floors.find(floor => floor.level === "B2")!;
    const b2Bays = depatoFrontages(plan, b2, bundle, plan.counters).counters;
    expect(b2Bays.filter(bay => bay.dressed).map(bay => b2.tenants[bay.listing!]!.en)).toEqual([
      "POMME d 'AMOUR TOKYO", "SYLVANIAN MORINO KITCHEN",
    ]);

    // At each public node, check the built solids above foot level on all three modeled plates.
    const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, 2.45);
    const publicNodes = bundle.nodes.filter(node =>
      station.bundle.nodes.some(original => original.id === node.id) || node.id.startsWith("depato-ikebukuro-parco-"));
    for (const { id, position } of publicNodes) {
      if (position.z == null || !plan.floors.some(floor => Math.abs(plan.height(floor.level) - position.z!) < 1)) continue;
      ray.ray.origin.set(position.x, position.z + 2.5, -position.y);
      expect(ray.intersectObjects(colliders, false), id).toHaveLength(0);
    }

    const b1 = plan.floors.find(floor => floor.level === "B1")!;
    const { counters } = depatoFrontages(plan, b1, bundle, plan.counters);
    const endSigns: number[] = [];
    setAvatar(pose);
    update(camera);
    root.traverseVisible(object => {
      if (object.name === "retail-tenant-signs-B1" && object.getObjectByName("retail-tenant-end-signs-B1")) {
        endSigns.push(...object.userData.listings);
      }
    });
    const arrival = counters.filter(bay => bay.listing !== undefined && Math.hypot(bay.x - pose.x, bay.z - pose.z) < 15);
    expect(arrival.filter(bay => bay.kind && endSigns.includes(bay.listing!))
      .map(bay => [b1.tenants[bay.listing!]!.en, bay.kind])).toEqual([
      ["SNIDEL", "boutique"],
      ["Samantha Vega", "accessories"],
    ]);
  } finally {
    dispose();
  }
});

it("places the P'PARCO tenant fascias within the standing and riding phone budgets and clears public nodes", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const bundle = previewBundle(station.bundle);
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "ikebukuro-pparco")!;
  const { root, setAvatar, update, colliders, dispose } = buildDepatoInterior(ctx, plan);
  const source = floorData.stores.find(store => store.id === plan.input.store.id)!;
  const camera = new THREE.PerspectiveCamera();
  const { x, from, to } = plan.stair;
  try {
    for (const [level, next] of [["B2", "B1"], ["B1", "1F"], ["1F", undefined]] as const) {
      const height = plan.height(level);
      const sourced = source.floors.find(floor => floor.level === level)!.tenants;
      for (const riding of next ? [false, true] : [false]) {
        const state = riding ? `${level} to ${next} ride` : `${level} standing`;
        setAvatar(riding ? { x: x - 0.95, y: (height + plan.height(next!)) / 2, z: (from + to) / 2 } :
          level === "1F" ? { x: 86.4, y: height, z: -198.2 } : { x: x - 0.95, y: height, z: from - 2 });
        update(camera);
        let triangles = 0, draws = 0;
        const listings: number[] = [];
        root.traverseVisible(object => {
          if (!(object instanceof THREE.Mesh)) return;
          const geometry = object.geometry;
          triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 *
            (object instanceof THREE.InstancedMesh ? object.count : 1);
          draws++;
          if (object.name === `retail-tenant-signs-${level}` && object.getObjectByName(`retail-tenant-end-signs-${level}`)) {
            listings.push(...object.userData.listings);
          }
        });
        console.info(`P'PARCO ${state}: ${triangles} triangles / ${draws} draws / ${listings.length} of ${sourced.length} names`);
        expect(triangles, state).toBeLessThanOrEqual(riding ? 40_000 : 22_000);
        expect(draws, state).toBeLessThanOrEqual(riding ? 29 : 23);
        expect(listings.sort((a, b) => a - b), state).toEqual(sourced.map((_, i) => i));
      }
    }

    const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, 2.45);
    const originalNodes = new Set(station.bundle.nodes.map(node => node.id));
    for (const { id, position } of bundle.nodes) {
      if (!originalNodes.has(id) && !id.startsWith("depato-ikebukuro-pparco-") && id !== "depato-pparco-street") continue;
      if (position.z == null || !plan.floors.some(floor => Math.abs(plan.height(floor.level) - position.z!) < 1)) continue;
      ray.ray.origin.set(position.x, position.z + 2.5, -position.y);
      expect(ray.intersectObjects(colliders, false), id).toHaveLength(0);
    }
  } finally {
    dispose();
  }
});

type X22Tri = { ax:number; ay:number; az:number; bx:number; by:number; bz:number; cx:number; cy:number; cz:number; ny:number; label:string };
const X22_REGION = { x0: 69.0, x1: 83.0, y0: 27.6, y1: 35.6, z0: -119.8, z1: -112.0 };

function x22Tris(roots: THREE.Object3D[]): X22Tri[] {
  const tris: X22Tri[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverseVisible(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry?.getAttribute) return;
      const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
      if (!pos) return;
      const idx = m.geometry.index, count = idx ? idx.count : pos.count;
      const label = m.name || m.parent?.name || "?";
      for (let i = 0; i + 2 < count; i += 3) {
        a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(m.matrixWorld);
        c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(m.matrixWorld);
        if (Math.max(a.x, b.x, c.x) < X22_REGION.x0 || Math.min(a.x, b.x, c.x) > X22_REGION.x1 ||
          Math.max(a.y, b.y, c.y) < X22_REGION.y0 || Math.min(a.y, b.y, c.y) > X22_REGION.y1 ||
          Math.max(a.z, b.z, c.z) < X22_REGION.z0 || Math.min(a.z, b.z, c.z) > X22_REGION.z1) continue;
        const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        tris.push({ ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, cx: c.x, cy: c.y, cz: c.z, ny: ny / (Math.hypot(nx, ny, nz) || 1), label });
      }
    });
  }
  return tris;
}

function x22Ray(t: X22Tri, o: readonly number[], d: readonly number[], tMax: number): number | null {
  const e1x = t.bx - t.ax, e1y = t.by - t.ay, e1z = t.bz - t.az, e2x = t.cx - t.ax, e2y = t.cy - t.ay, e2z = t.cz - t.az;
  const px = d[1]! * e2z - d[2]! * e2y, py = d[2]! * e2x - d[0]! * e2z, pz = d[0]! * e2y - d[1]! * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det, sx = o[0]! - t.ax, sy = o[1]! - t.ay, sz = o[2]! - t.az;
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return null;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (d[0]! * qx + d[1]! * qy + d[2]! * qz) * inv;
  if (v < 0 || u + v > 1) return null;
  const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return tt > 1e-5 && tt <= tMax ? tt : null;
}

/** Body width (0.3 m radius, 0.2-1.7 m above the step), 2.0 m headroom and stair treads along n_c__x22. */
function measureX22(roots: THREE.Object3D[], line: readonly THREE.Vector3[]) {
  const tris = x22Tris(roots);
  const missing: string[] = [], body: string[] = [], head: string[] = [];
  const STEP = 0.25, REACH = 0.35;
  let s = 0;
  for (let seg = 1; seg < line.length; seg++) {
    const p0 = line[seg - 1]!, p1 = line[seg]!, len = p0.distanceTo(p1), n = Math.max(1, Math.ceil(len / STEP));
    for (let k = seg === 1 ? 0 : 1; k <= n; k++) {
      const p = p0.clone().lerp(p1, k / n);
      const at = `s=${s.toFixed(2)} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
      // Tread under the line, or PARCO's floor before the first step: a near-level surface within one step of the line.
      const origin: [number, number, number] = [p.x, p.y + REACH, p.z];
      let floor: number | null = null, floorLabel = "";
      for (const t of tris) {
        if (Math.abs(t.ny) <= 0.5) continue;
        if (Math.max(t.ax, t.bx, t.cx) < p.x - 0.05 || Math.min(t.ax, t.bx, t.cx) > p.x + 0.05 ||
          Math.max(t.az, t.bz, t.cz) < p.z - 0.05 || Math.min(t.az, t.bz, t.cz) > p.z + 0.05) continue;
        // Treads meet end to end: a ray down the joint may pass between two, so look 2 cm to either side as well.
        const hits = [0, -0.02, 0.02].map(dx => x22Ray(t, [origin[0] + dx, origin[1], origin[2]], [0, -1, 0], 2 * REACH));
        const tt = hits.find(hit => hit !== null);
        if (tt === undefined || tt === null) continue;
        const h = origin[1] - tt;
        if (!/stairs_ramps|nosing|^floor$|connector|greybox|^retail-floor-B1$/i.test(t.label)) continue;
        if (floor === null || Math.abs(h - p.y) < Math.abs(floor - p.y)) { floor = h; floorLabel = t.label; }
      }
      if (floor === null) missing.push(`${at}: no stair tread within ${REACH} m of the line`);
      const base = floor ?? p.y;
      // 2.0 m headroom above the step.
      for (const t of tris) {
        if (Math.max(t.ax, t.bx, t.cx) < p.x - 0.05 || Math.min(t.ax, t.bx, t.cx) > p.x + 0.05 ||
          Math.max(t.az, t.bz, t.cz) < p.z - 0.05 || Math.min(t.az, t.bz, t.cz) > p.z + 0.05) continue;
        const tt = x22Ray(t, [p.x, base + 0.02, p.z], [0, 1, 0], 1.98);
        if (tt !== null) { head.push(`${at}: ${t.label} ${(tt + 0.02).toFixed(2)} m over the tread (${floorLabel || "no tread"})`); break; }
      }
      // Full body width: 8 rays around the body at heights 0.2-1.7 m above the step, out to 0.29 m.
      const cand = tris.filter(t => Math.max(t.ax, t.bx, t.cx) >= p.x - 0.4 && Math.min(t.ax, t.bx, t.cx) <= p.x + 0.4 &&
        Math.max(t.az, t.bz, t.cz) >= p.z - 0.4 && Math.min(t.az, t.bz, t.cz) <= p.z + 0.4 &&
        Math.max(t.ay, t.by, t.cy) >= base + 0.19 && Math.min(t.ay, t.by, t.cy) <= base + 1.71);
      let blocked: string | null = null;
      for (let h = 0.2; h <= 1.701 && !blocked; h += 0.15) {
        for (let a = 0; a < 8 && !blocked; a++) {
          const dir = [Math.cos(a * Math.PI / 4), 0, Math.sin(a * Math.PI / 4)] as const;
          for (const t of cand) {
            const tt = x22Ray(t, [p.x, base + h, p.z], dir, 0.29);
            if (tt !== null) { blocked = `${t.label} at ${tt.toFixed(2)} m, ${h.toFixed(2)} m over the tread (${floorLabel || "no tread"})`; break; }
          }
        }
      }
      if (blocked) body.push(`${at}: ${blocked}`);
      s += len / n;
    }
  }
  return { tris: tris.length, missing, body, head };
}

it("keeps Exit 22 (n_c__x22) whole, its treads drawn and its body and 2.0 m headroom clear in the preview with PARCO B1 open", async () => {
  const dir = path.resolve("stations/ikebukuro/gteki");
  const read = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
  const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"), read("tenants.json"));
  if (!parsed.ok) throw new Error("Invalid station");
  const usage = newShimUsage();
  installHeadlessDom(usage);
  vi.stubGlobal("self", globalThis);
  vi.stubGlobal("ProgressEvent", class { type: string; lengthComputable = false; loaded = 0; total = 0;
    constructor(type: string, init: Record<string, unknown> = {}) { this.type = type; Object.assign(this, init); } });
  (globalThis.document as unknown as { fonts: unknown }).fonts = { check: () => true, load: async () => [] };
  const realFetch = globalThis.fetch, RealRequest = globalThis.Request;
  vi.stubGlobal("Request", class extends RealRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === "string" && input.startsWith("/") ? `http://local${input}` : input, init);
    }
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://local/")) return new Response(fs.readFileSync(path.resolve(process.cwd(), "." + url.slice("http://local".length).split("?")[0]!)), { status: 200 });
    return realFetch(input, init);
  });
  try {
    const module = (await import(pathToFileURL(path.join(dir, "scene.ts")).href)) as StationSceneModule & { previewBundle: (b: typeof parsed.bundle) => Promise<typeof parsed.bundle> };
    const bundle = await module.previewBundle(parsed.bundle);
    const inStation = (uri: string) => path.resolve(dir, uri);
    const edge = parsed.bundle.edges.find(e => e.id === "n_c__x22")!;
    const line = edge.geometry.map(g => { const p = enuToRenderer(g); return new THREE.Vector3(p[0], p[1], p[2]); });
    for (const quality of ["high", "low"] as const) {
      const ctx: SceneContext = {
        THREE: headlessThree(usage), bundle, enuToRenderer: (p) => enuToRenderer(p),
        assetUrl: (uri) => pathToFileURL(inStation(uri)).href,
        loadGlb: async (uri) => {
          const buf = fs.readFileSync(inStation(uri));
          const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
          const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register(glbPrimitivePlugin).register(headlessGltfTextures(usage));
          return new Promise((ok, fail) => loader.parse(ab, "", ok, fail));
        },
        loadTexture: async () => new THREE.Texture(),
        quality, previewNext: true, renderer: stubRenderer(),
      };
      const scene = await module.buildScene(ctx) as StationSceneModule extends { buildScene(c: SceneContext): infer R } ? Awaited<R> & { update?(dt: number, elapsed: number, camera?: THREE.Camera): void; styleGeneratedShell?(root: THREE.Object3D): void; dispose?(): void } : never;
      await settleScene(scene, "ikebukuro", 60_000);
      scene.update?.(0, 0);
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(74.1, 30.8, -117.26);
      camera.updateMatrixWorld(true);
      scene.update?.(0, 0.016, camera);
      await loadAstraDressers("ikebukuro", true, quality);
      runAstraDressers({ root: scene.root, camera, station: "ikebukuro", search: "?next=1", previewNext: true, highQuality: quality === "high" });
      scene.root.updateMatrixWorld(true);
      const live = makeGreybox(bundle, scene, false, [], quality);
      live.grey.root.name ||= "greybox";
      if (live.stairwellCut.finish) live.grey.root.add(live.stairwellCut.finish);
      const skin = new AstraSkin({ day: true, ...astraStationFrame(bundle) });
      skin.apply(scene.root);
      scene.styleGeneratedShell?.(live.grey.root);
      skin.restore();
      live.connectors.root.name ||= "connectors";
      const found = measureX22([scene.root, live.grey.root, live.connectors.root], line);
      console.info(`x22 preview ${quality}: ${found.tris} triangles in the stair region; missing treads ${found.missing.length}, body blocks ${found.body.length}, headroom blocks ${found.head.length}` +
        (found.missing.length ? `\n  missing: ${found.missing.slice(0, 6).join(" | ")}` : "") +
        (found.body.length ? `\n  body: ${found.body.slice(0, 4).join(" | ")}` : "") +
        (found.head.length ? `\n  headroom: ${found.head.slice(0, 4).join(" | ")}` : ""));
      expect(found.missing, `${quality}: treads missing along n_c__x22`).toEqual([]);
      expect(found.body, `${quality}: geometry inside the body along n_c__x22`).toEqual([]);
      expect(found.head, `${quality}: geometry within 2.0 m headroom along n_c__x22`).toEqual([]);
      scene.dispose?.();
    }
  } finally {
    vi.stubGlobal("Request", RealRequest);
    vi.stubGlobal("fetch", realFetch);
  }
}, 240_000);
