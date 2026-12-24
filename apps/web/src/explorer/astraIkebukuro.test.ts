import fs, { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it, vi } from "vitest";
import { glbPrimitivePlugin } from "@gteki/scene-api";
import { sunshineGrade, sunshinePoint } from "../../../../stations/ikebukuro/scene/sunshine-observatory-arcade.ts";
import { gatePlacements, mergeByMaterial, visibleParts, type KitGraph, type KitManifest } from "../../../../stations/ikebukuro/scene/kit.ts";
import kitManifest from "../../../../stations/ikebukuro/scene/kit/kit.json";
import {
  B1_HALLS, b1HallTriangles, CENTRAL_B1, CENTRAL_GATES, centralGateFrames, clipTriangleXZ, dressIkebukuroCentral, dressIkebukuroGates, GATE_PIECE,
  GATE_REACH, hallTriangles, inHall, skirtStrips, subtractRectXZ, unionFade, type HallRect,
} from "./astraIkebukuro.ts";
import { dressIkebukuroStreet, pavedAt } from "./astraIkebukuroStreet.ts";
import { mirrorFloor, soffitMaterial } from "./astraKit.ts";

// Several tests build the real station; at background priority on the host one takes up to 18 s.
vi.setConfig({ testTimeout: 60_000 });

// A hall along +x: along = x, across = z.
const box: HallRect = { axis: new THREE.Vector2(1, 0), along: [0, 10], across: [0, 10] };

describe("Central B1 overlays", () => {
  it("clips a triangle to the hall and keeps its area inside", () => {
    const tri = [new THREE.Vector3(-5, 0, 5), new THREE.Vector3(5, 0, 5), new THREE.Vector3(5, 0, 15)];
    const poly = clipTriangleXZ(tri, box);
    expect(poly.every((v) => v.x >= 0 && v.x <= 10 && v.z >= 0 && v.z <= 10)).toBe(true);
    // Shoelace area of the clipped part: x 0…5, z 5…10 (the hypotenuse z = x + 10 lies above the box).
    const area = Math.abs(poly.reduce((sum, v, i) => { const w = poly[(i + 1) % poly.length]!; return sum + v.x * w.z - w.x * v.z; }, 0)) / 2;
    expect(area).toBeCloseTo(25, 5);
    expect(clipTriangleXZ([new THREE.Vector3(20, 0, 20), new THREE.Vector3(30, 0, 20), new THREE.Vector3(20, 0, 30)], box)).toEqual([]);
  });

  it("takes only the floor at the datum, in world space", () => {
    const quad = (y: number, x0: number) => [x0, y, 2, x0 + 2, y, 2, x0 + 2, y, 4, x0, y, 2, x0 + 2, y, 4, x0, y, 4];
    const wall = [1, 0, 1, 3, 0, 1, 3, 3, 1];
    const geometry = new THREE.BufferGeometry();
    // Datum floor in the box, a raised landing in the box and a datum floor outside it.
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([...quad(0, 2), ...quad(0.5, 6), ...quad(0, 20), ...wall], 3));
    const mesh = new THREE.Mesh(geometry);
    mesh.position.set(0, 27.91, 0);
    const out = hallTriangles(mesh, box, (n, y) => Math.abs(n.y) > 0.95 && Math.abs(y - 27.91) < 0.06);
    expect(out.length).toBe(2 * 9);
    expect(out.filter((_, i) => i % 3 === 1).every((y) => Math.abs(y - 27.91) < 1e-6)).toBe(true);
  });
});

describe("Ikebukuro skirt strips", () => {
  // A wall face along +x at z = 0 (in the hall), 6 m long in two triangles, with the floor on its −z side.
  const wall = (footAt: (x: number) => number) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([
      0, footAt(0), 0, 6, footAt(6), 0, 6, 30.5, 0,
      0, footAt(0), 0, 6, 30.5, 0, 0, 30.5, 0,
    ], 3));
    return new THREE.Mesh(geometry);
  };
  const hall: HallRect = { axis: new THREE.Vector2(1, 0), along: [-1, 10], across: [-10, 10] };
  const strips = (footAt: (x: number) => number) =>
    skirtStrips(wall(footAt), [hall], (x, z) => (z < 0 && x > -1 && x < 7 ? footAt(x) : null), 0.3, () => false);
  /** Strip vertices outside the band from 5 cm under the floor beside them to 0.3 m above it (#2218). */
  const offBand = (positions: number[], footAt: (x: number) => number) =>
    positions.filter((_, i) => i % 3 === 1).filter((y, k) => y < footAt(positions[k * 3]!) - 0.05 - 1e-4 || y > footAt(positions[k * 3]!) + 0.3 + 1e-4);

  it("follows a level floor", () => {
    const level = () => 28.49;
    const positions = strips(level);
    expect(positions.length).toBeGreaterThan(0);
    expect(offBand(positions, level)).toEqual([]);
  });

  it("never floats off a sloped floor in per-triangle steps (#2218: the East concourse ramp, 28.49 → 28.25 m)", () => {
    const ramp = (x: number) => 28.49 - 0.04 * x;
    expect(offBand(strips(ramp), ramp)).toEqual([]);
  });

  it("keeps the plain wall when the hall starts 0.5 m along a sloped face, so one end has no floor height (#2218)", () => {
    const ramp = (x: number) => 28.49 - 0.04 * x;
    const cut: HallRect = { ...hall, along: [0.5, 10] };
    const positions = skirtStrips(wall(ramp), [cut], (x, z) => (z < 0 && x < 7 && inHall(cut, x, z) ? ramp(x) : null), 0.3, () => false);
    expect(offBand(positions, ramp)).toEqual([]);
  });
});

describe("kit options used by the Ikebukuro overlays", () => {
  it("leave the default mirror and soffit shaders without option code, and add it only when asked", () => {
    const axis = new THREE.Vector2(1, 0);
    const fade = { axis, along: [0, 10] as [number, number], across: [0, 10] as [number, number], width: 1.5 };
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
    const source = (m: { material: THREE.Material | THREE.Material[] }) => (m.material as THREE.ShaderMaterial).fragmentShader;
    const plain = source(mirrorFloor([new THREE.Mesh(geometry)], 0)), tuned = source(mirrorFloor([new THREE.Mesh(geometry)], 0, "m", { strength: 0.7, fade }));
    expect(plain).toBe(source(mirrorFloor([new THREE.Mesh(geometry)], 0, "astra-b1-mirror", {})));
    expect(plain).not.toMatch(/astraFade|mirrorStrength/);
    expect(tuned).toMatch(/float mirrorStrength = strength\*0\.700\*astraFade\(p\);/);
    expect(plain).toMatch(/float\(j\)\*\.0035, float\(i\)\*\.0055/);
    expect(plain).not.toMatch(/r = mix\(r, vec3\(dot\(r, vec3\(\.2126/);
    const soft = source(mirrorFloor([new THREE.Mesh(geometry)], 0, "m", { neutral: 1, blur: 2 }));
    expect(soft).toMatch(/float\(j\)\*\.0070, float\(i\)\*\.0110/);
    expect(soft).toMatch(/r = mix\(r, vec3\(dot\(r, vec3\(\.2126,\.7152,\.0722\)\)\), 1\.000\);/);
    const timber = soffitMaterial(axis, 0), panel = soffitMaterial(axis, 0, "p", { finish: "panel", fade });
    expect(timber.fragmentShader).toBe(soffitMaterial(axis, 0, "astra-b1-soffit", {}).fragmentShader);
    expect(timber.fragmentShader).not.toMatch(/PANEL|astraFade/);
    expect(timber.transparent).toBe(false);
    expect(panel.fragmentShader).toMatch(/defined\(PANEL\)/);
    expect(panel.transparent).toBe(true);
  });
});

describe("Ikebukuro street slice 6 (#2231)", () => {
  const GRADE = sunshineGrade;
  /** The station's street context as the explorer has it once the street layer is in, with the block's slab material. */
  const streetRoot = async (quality: "low" | "high") => {
    const buf = fs.readFileSync(new URL(`../../../../stations/ikebukuro/gteki/assets/ikebukuro_context_${quality}.glb`, import.meta.url));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    const gltf = await new Promise<GLTF>((res, rej) => new GLTFLoader().register(glbPrimitivePlugin).parse(ab, "", res, rej));
    const root = new THREE.Group();
    gltf.scene.name = "street-context";
    root.add(gltf.scene);
    const block = new THREE.Group();
    block.name = "sunshine-60-dori-street-dressing";
    block.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.Texture() })));
    root.add(block);
    root.updateMatrixWorld(true);
    return root;
  };
  /** World triangles of a mesh as [a, b, c] vectors. */
  const tris = (mesh: THREE.Mesh) => {
    mesh.updateWorldMatrix(true, false);
    const p = mesh.geometry.attributes.position!, index = mesh.geometry.index, out: THREE.Triangle[] = [];
    const v = (i: number) => new THREE.Vector3().fromBufferAttribute(p, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i + 2 < (index ? index.count : p.count); i += 3) out.push(new THREE.Triangle(v(i), v(i + 1), v(i + 2)));
    return out;
  };
  /** Points spread over a triangle (barycentric grid, n per side). */
  const samples = (t: THREE.Triangle, n = 6) => {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++)
      out.push(t.a.clone().multiplyScalar(i / n).addScaledVector(t.b, j / n).addScaledVector(t.c, (n - i - j) / n));
    return out;
  };
  /** Heights of the triangles over plan (x, z). */
  const heightsAt = (list: THREE.Triangle[], x: number, z: number) => list.flatMap((t) => {
    const flat = new THREE.Triangle(new THREE.Vector3(t.a.x, 0, t.a.z), new THREE.Vector3(t.b.x, 0, t.b.z), new THREE.Vector3(t.c.x, 0, t.c.z));
    const w = flat.getBarycoord(new THREE.Vector3(x, 0, z), new THREE.Vector3());
    if (!w || w.x < -1e-6 || w.y < -1e-6 || w.z < -1e-6) return [];
    return [t.a.y * w.x + t.b.y * w.y + t.c.y * w.z];
  });
  const mesh = (root: THREE.Object3D, name: string) => root.getObjectByName(name) as THREE.Mesh;
  const ctxRoads = (root: THREE.Object3D) => {
    const out: THREE.Mesh[] = [];
    root.getObjectByName("street-context")!.traverse((o) => { if (o instanceof THREE.Mesh && /^ctx_road_t/.test(o.name)) out.push(o); });
    return out;
  };
  /** Sunshine City's site frame back from renderer (x, z) (the inverse of sunshinePoint). */
  const site = (x: number, z: number) => [-0.55 * (x - 592) + 0.835 * (z + 19), 0.835 * (x - 592) + 0.55 * (z + 19)] as const;

  for (const quality of ["low", "high"] as const) {
    it(`fits the screen to the right bank of real filler runs and releases both street atlases (${quality})`, async () => {
      const root = await streetRoot(quality);
      const marker = new THREE.Group();
      marker.name = "ikebukuro-x35-street";
      root.getObjectByName("street-context")!.add(marker);
      const ink = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
      vi.stubGlobal("document", { createElement: () => ({ getContext: () => ink }) });
      try {
        const undo = dressIkebukuroStreet(root)!;
        const vision = mesh(root, "sun60-vision"), shops = mesh(root, "astra-sun60-shops");
        const asphalt = tris(mesh(root, "astra-ikb-street-60dori-paving")).filter(t => t.getNormal(new THREE.Vector3()).y > .99);
        for (const v of [-44,-29,-10,10,29,44]) {
          const ys = heightsAt(asphalt, 489.5 + v / Math.sqrt(10), -59.5 + 3*v / Math.sqrt(10));
          expect(ys).toHaveLength(1);
          expect(ys[0]).toBeCloseTo(GRADE + .004, 3);
        }
        // Also check the rail returns and distant piers, outside the
        // detailed bridge module. Include the square ends of the walk strip.
        const street = tris(mesh(root, "astra-ikb-street-frontage"));
        for (const [x,z,dx,dz] of [[470,-53,39,-13],[509,-66,3,91],[512,25,16,-1]] as const) {
          const length = Math.hypot(dx,dz);
          const local = (v: THREE.Vector3) => new THREE.Vector3(((v.x-x)*dx+(v.z-z)*dz)/length,
            v.y-GRADE, ((v.z-z)*dx-(v.x-x)*dz)/length);
          const strip = new THREE.Box3(new THREE.Vector3(-2.1,.01,-2.1),new THREE.Vector3(length+2.1,2.4,2.1));
          const intrusion = street.find(t => strip.intersectsTriangle(new THREE.Triangle(local(t.a),local(t.b),local(t.c))));
          expect(intrusion).toBeUndefined();
        }
        expect(root.userData.astraIkbStreet.draws).toBe(7);
        expect(shops.geometry.index!.count / 3).toBeLessThan(20000);
        const pos = vision.geometry.attributes.position!;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), z = pos.getZ(i);
          const right = ((x-470)*42 + (z+53)*119) / Math.hypot(119,42);
          expect(right).toBeGreaterThan(6.9);
          expect(right).toBeLessThan(9);
          expect(x).toBeGreaterThan(432);
          expect(x).toBeLessThan(474);
        }
        const release = vi.fn();
        (vision.material as THREE.MeshBasicMaterial).map!.addEventListener("dispose", release);
        (shops.material as THREE.ShaderMaterial).uniforms.map!.value.addEventListener("dispose", release);
        undo();
        expect(release).toHaveBeenCalledTimes(2);
        expect(vision.parent).toBeNull();
        expect(shops.parent).toBeNull();
      } finally { vi.unstubAllGlobals(); }
    });

    it(`continues the preview pavement onto the 35 landing, never the stair flight (${quality})`, async () => {
      const root = await streetRoot(quality);
      const road = ctxRoads(root)[0]!, original = road.material;
      const fragment = () => (road.material as THREE.ShaderMaterial).fragmentShader;
      const plain = dressIkebukuroStreet(root)!;
      expect(fragment()).not.toContain("float o = dx*.792+dz*.611");
      plain();
      expect(road.material).toBe(original);
      const group = new THREE.Group();
      group.name = "ikebukuro-x35-street";
      root.getObjectByName("street-context")!.add(group);
      const restore = dressIkebukuroStreet(root)!;
      expect(fragment()).toContain("float o = dx*.792+dz*.611");
      const panels = tris(mesh(root, "astra-ikb-street-carriageway"));
      const at = (o: number) => heightsAt(panels, 154 + .792 * o, -18.5 + .611 * o);
      expect(at(1)[0]).toBeCloseTo(31.269, 3);
      expect(at(-.1)).toHaveLength(0);
      const paint = tris(mesh(root, "astra-ikb-street-kerbs"));
      const onPavement = (p: THREE.Vector3) => {
        const x = p.x - 154, z = p.z + 18.5, o = .792 * x + .611 * z, l = .611 * x - .792 * z;
        return o > 0 && o < 76 && l > -5.2 && l < 11.6;
      };
      expect(paint.filter(t => samples(t).some(onPavement))).toHaveLength(0);
      restore();
      expect(road.material).toBe(original);
    });

    it(`drops the PLATEAU road wherever 60-dori is paved, so no asphalt stands above the paving (${quality})`, async () => {
      const root = await streetRoot(quality);
      const restore = dressIkebukuroStreet(root)!;
      const roads = ctxRoads(root);
      expect(roads.length).toBe(4);
      const material = roads[0]!.material as THREE.ShaderMaterial;
      for (const road of roads) expect(road.material).toBe(material);
      expect(material.fragmentShader).toMatch(/bool astraIkbPaved\(vec2 p\)/);
      expect(material.fragmentShader).toMatch(/if \(world\.y > 31\.550 && astraIkbPaved\(world\.xz\)\) discard;/);
      // Road over the grade along 60-dori, from the block's near end to the context's edge (the band: PLATEAU climbs
      // to ~1.1 m over the walk at the block's east end), up to 15 m either side of its axis.
      const yaw = Math.atan(0.36);
      const onDori = (x: number, z: number) => {
        const u = (x - 260) * Math.cos(yaw) - (z - 16.6) * Math.sin(yaw), v = (x - 260) * Math.sin(yaw) + (z - 16.6) * Math.cos(yaw);
        return u > -50 && u < 80 && Math.abs(v) < 15;
      };
      let raised = 0;
      const offenders: string[] = [];
      for (const road of roads) for (const t of tris(road)) for (const p of samples(t)) {
        if (!onDori(p.x, p.z) || p.y <= GRADE + 0.02) continue;
        raised++;
        if (!pavedAt(p.x, p.z)) offenders.push(`${p.x.toFixed(1)},${p.y.toFixed(2)},${p.z.toFixed(1)}`);
      }
      expect(raised).toBeGreaterThan(100);
      expect(offenders.slice(0, 10)).toEqual([]);
      restore();
      for (const road of roads) expect(road.material).not.toBe(material);
    });
  }

  it("paves everywhere the road is dropped, at the walk grade (no raised slab, no hole)", async () => {
    const root = await streetRoot("low");
    dressIkebukuroStreet(root);
    const corridor = tris(mesh(root, "astra-ikb-street-60dori-paving")), pavement = tris(mesh(root, "astra-ikb-street-pavement"));
    const yaw = Math.atan(0.36);
    let block = 0, carried = 0, plaza = 0;
    const misses: string[] = [];
    for (let x = 200; x <= 640; x += 1.5) for (let z = -110; z <= 50; z += 1.5) {
      if (!pavedAt(x, z)) continue;
      const u = (x - 260) * Math.cos(yaw) - (z - 16.6) * Math.sin(yaw), v = (x - 260) * Math.sin(yaw) + (z - 16.6) * Math.cos(yaw);
      if (u < 27 && Math.abs(v) < 9) {
        // The block's own paving (sunshine.ts buildStreetDressing) runs u −44 … 27, its slabs out to ≥ 8.30 m.
        expect(Math.abs(v) < 8.3 && u > -44, `${x},${z}`).toBe(true);
        block++;
        continue;
      }
      const list = x < 520 ? corridor : pavement;
      const heights = heightsAt(list, x, z);
      if (x < 520) carried++; else plaza++;
      if (!heights.length || heights.some((y) => Math.abs(y - GRADE) > 0.02)) misses.push(`${x},${z}:${heights.map((y) => y.toFixed(3))}`);
    }
    expect(block).toBeGreaterThan(500);
    expect(carried).toBeGreaterThan(1500);
    expect(plaza).toBeGreaterThan(2000);
    expect(misses.slice(0, 10)).toEqual([]);
  });

  it("paves the Sunshine approach at the walk grade up to the podium fronts, not into them", async () => {
    const root = await streetRoot("low");
    dressIkebukuroStreet(root);
    const pavement = tris(mesh(root, "astra-ikb-street-pavement"));
    // Walk nodes past the road (sunshine.ts approach and door points), and the camera spot of the sunshine_app shot.
    const door = (u: number, v: number, ou: number, ov: number) => { const [x, z] = sunshinePoint(u, v); return [x + ou, z + ov] as const; };
    for (const [x, z] of [[590, -33], [599, -26], [606, -57], [631, -96], [560, 15], door(15, 0, -0.835 * 12, -0.55 * 12), door(15, 0, -0.835, -0.55), door(-17, 12, -0.835, -0.55)] as const) {
      const heights = heightsAt(pavement, x, z);
      expect(heights.length, `${x},${z}`).toBeGreaterThan(0);
      for (const y of heights) expect(Math.abs(y - GRADE), `${x},${z}`).toBeLessThanOrEqual(0.02);
    }
    // Plaza triangles (east of the road's pavement) stay outside the Sunshine 60 and ALPA masses.
    const inMass = (u: number, v: number) => (u > 0.05 && u < 57 && v > 0.05 && v < 84) || (u > -34 && u < -5.05 && v > 12.05 && v < 88);
    const inside = pavement.filter((t) => t.a.x > 548.4 || t.b.x > 548.4 || t.c.x > 548.4)
      .flatMap((t) => samples(t, 10)).filter((p) => inMass(...site(p.x, p.z)));
    expect(inside.length).toBe(0);
  });

  it("skins the Sunshine 60 and ALPA podium fronts in cream, leaves the signed doors open and plants clear of the walk", async () => {
    const root = await streetRoot("low");
    dressIkebukuroStreet(root);
    const info = root.userData.astraIkbStreet as { skins: number; planting: number; draws: number };
    expect(info.skins).toBe(7);
    expect(info.planting).toBeGreaterThanOrEqual(10);
    // No new draw call: the plaza joins the pavement batch, skins and planting the frontage batch.
    expect(info.draws).toBe(5);
    const frontage = tris(mesh(root, "astra-ikb-street-frontage")).filter((t) => t.a.x > 540);
    const points = frontage.flatMap((t) => samples(t, 8));
    // The tower's face (v = 0) and ALPA's (v = 12) carry skin to their tops, in front of the face.
    const onFace = (v0: number, top: number) => points.filter((p) => { const [, v] = site(p.x, p.z); return v > v0 - 0.31 && v < v0 && p.y > GRADE + top - 0.2; });
    expect(onFace(0, 20.9).length).toBeGreaterThan(0);
    expect(onFace(12, 15.9).length).toBeGreaterThan(0);
    // The door overlays (sunshine.ts: tower 10 × 4.65 m at u 15, 0.17 m out; ALPA 8 × 4 m at u −17, 0.025 m out).
    const blocked = points.filter((p) => {
      const [u, v] = site(p.x, p.z), h = p.y - GRADE;
      return (u > 10 && u < 20 && v > -0.4 && v < 0.1 && h < 4.65) || (u > -21 && u < -13 && v > 11.6 && v < 12.1 && h < 4);
    });
    expect(blocked.length).toBe(0);
    // Trunks and planters stand off the walk lines (sunshine.ts approach).
    const walk: Array<[number, number]> = [[528, 24], [547, 35], [590, -33], [606, -57], [631, -96]];
    const seg = new THREE.Line3(), c = new THREE.Vector3();
    const near = points.filter((p) => p.y < GRADE + 2.5 && !(site(p.x, p.z)[1] > -0.35)).filter((p) => walk.slice(1).some((b, i) => {
      seg.set(new THREE.Vector3(walk[i]![0], 0, walk[i]![1]), new THREE.Vector3(b[0], 0, b[1]));
      return seg.closestPointToPoint(new THREE.Vector3(p.x, 0, p.z), true, c).distanceTo(new THREE.Vector3(p.x, 0, p.z)) < 2;
    }));
    expect(near.length).toBe(0);
  });

  it("is look only and idempotent: context geometry untouched, nothing raycastable, restore puts it back", async () => {
    const root = await streetRoot("low");
    const context = root.getObjectByName("street-context")!;
    const before = new Map<THREE.Mesh, THREE.BufferGeometry>();
    context.traverse((o) => { if (o instanceof THREE.Mesh) before.set(o, o.geometry); });
    const restore = dressIkebukuroStreet(root)!;
    const children = context.children.length;
    const again = dressIkebukuroStreet(root);
    expect(context.children.length).toBe(children);
    again?.();
    for (const [m, g] of before) expect(m.geometry).toBe(g);
    const added = context.children.filter((o) => o.name.startsWith("astra-ikb-street-")) as THREE.Mesh[];
    expect(added.length).toBe(5);
    const ray = new THREE.Raycaster(new THREE.Vector3(560, 40, 0), new THREE.Vector3(0, -1, 0));
    for (const m of added) expect(ray.intersectObject(m)).toEqual([]);
    restore();
    expect(context.children.filter((o) => o.name.startsWith("astra-ikb-street-"))).toEqual([]);
    expect(root.userData.astraIkbStreet).toBeUndefined();
  });
});

// Slice 7 (2026-12-14 JST): the 19 B1 graph nodes the gap audit (19:1x JST) found outside every dressed hall, and the
// slice-7 hall that dresses each. None is left out: the two stair ends (x13f, x4f) and the Exit 35 stair top are
// floor-level nodes at a stair foot or head, so their hall floor is dressed and the treads (their own mesh) are not.
const AUDIT_NODES: Record<string, string> = {
  w_w: "west-hall", x13f: "west-hall", w_nw: "north-west",
  sw_h: "south-west", sp_m: "south-west", g_jr_s: "south-west", x4f: "south-west",
  c_s: "south-link", e_27j: "east-hall", e_hall: "east-hall", e_hall_stair_top: "x35-stair-top", se_1: "south-east", se_j: "south-east",
  ne_j: "north-east", ne_m: "north-east", ne_e: "north-east", ne_k: "north-east", s38_j: "exit-38", s40_j: "deep",
};
const stationFile = (path: string) => readFileSync(new URL(`../../../../stations/ikebukuro/gteki/${path}`, import.meta.url));
type GraphNode = { id: string; floorId: string; position: { x: number; y: number; z: number } };
const graph = JSON.parse(stationFile("graph.json").toString()) as { nodes: GraphNode[] };
/** Renderer x, z and the walk floor height of a node (ENU x east, y north, z height). */
const at = (id: string) => { const p = graph.nodes.find((n) => n.id === id)!.position; return { x: p.x, z: -p.y, y: p.z }; };
const loadStation = async () => {
  const loader = new GLTFLoader().register(() => ({ name: "headless-textures", loadTexture: async () => new THREE.Texture() }));
  const bytes = stationFile("assets/ikebukuro_b1_lit.glb");
  return (await loader.parseAsync(new Uint8Array(bytes).buffer, "")).scene;
};
/** Heights of the overlay triangles over (x, z) in plan. */
const overlayAt = (positions: number[], x: number, z: number) => {
  const ys: number[] = [];
  for (let i = 0; i < positions.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.slice(i, i + 9) as [number, number, number, number, number, number, number, number, number];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
    if (l1 >= 0 && l2 >= 0 && l3 >= 0) ys.push(l1 * ay + l2 * by + l3 * cy);
  }
  return ys;
};

describe("Ikebukuro B1 slice 7 halls", () => {
  const halls = B1_HALLS.map((h) => h.rect);

  it("covers every audit node with a hall, fully faded in, at the node's floor height", () => {
    expect(Object.keys(AUDIT_NODES)).toHaveLength(19);
    for (const [id, name] of Object.entries(AUDIT_NODES)) {
      const hall = B1_HALLS.find((h) => h.name === name)!, { x, y, z } = at(id);
      expect(inHall(hall.rect, x, z), id).toBe(true);
      expect(unionFade(halls, x, z), id).toBeGreaterThan(0.999);
      expect(y > hall.floor[0] && y < hall.floor[1], id).toBe(true);
    }
  });

  it("subtracts a rect from a triangle without losing or doubling area", () => {
    const area = (poly: THREE.Vector3[]) => Math.abs(poly.reduce((sum, v, i) => { const w = poly[(i + 1) % poly.length]!; return sum + v.x * w.z - w.x * v.z; }, 0)) / 2;
    const tri = [new THREE.Vector3(-5, 0, -5), new THREE.Vector3(15, 0, -5), new THREE.Vector3(-5, 0, 15)];
    const rest = subtractRectXZ(tri, box).reduce((sum, p) => sum + area(p), 0);
    expect(rest + area(clipTriangleXZ(tri, box))).toBeCloseTo(200, 5);
    expect(subtractRectXZ(tri, { axis: box.axis, along: [40, 50], across: [40, 50] })).toEqual([tri]);
  });

  it("lays one stone overlay within 2 cm of the walk floor under each audit node, drawn once", async () => {
    const floor = (await loadStation()).getObjectByName("floor") as THREE.Mesh;
    const stone = b1HallTriangles(floor, "floor").flat();
    for (const id of Object.keys(AUDIT_NODES)) {
      const { x, y, z } = at(id);
      // A hair off the node, so it never sits on a shared triangle edge.
      const ys = overlayAt(stone, x + 0.0123, z + 0.0071);
      expect(ys, id).toHaveLength(1);
      expect(Math.abs(ys[0]! - y), id).toBeLessThan(0.02);
    }
  });

  it("dresses the halls with one stone overlay and a soffit per row direction, fading on the halls' union", async () => {
    const root = new THREE.Group();
    root.add(await loadStation());
    root.updateMatrixWorld(true);
    const before = root.children.length;
    const dispose = dressIkebukuroCentral(root, new THREE.PerspectiveCamera(), "", false)!;
    const added = root.children.slice(before) as THREE.Mesh[];
    const shader = (m: THREE.Mesh) => (m.material as THREE.ShaderMaterial).fragmentShader;
    const unioned = added.filter((m) => m.material instanceof THREE.ShaderMaterial && /astraFadeIn/.test(shader(m)));
    // Stone (one) and soffit (AXIS, CROSS, south, deep passage): five draws for all of slice 7's halls.
    expect(unioned.map((m) => m.name).sort()).toEqual(["astra-ikb-soffit", "astra-ikb-soffit", "astra-ikb-soffit", "astra-ikb-soffit", "astra-ikb-stone"]);
    expect(unioned.every((m) => !/uniform vec4 astraFadeRect/.test(shader(m)))).toBe(true);
    // Stone overlays: slope bias -4 (-1 depth-fought the floor at grazing angles on Metal), depth test kept, no depth write.
    for (const stone of added.filter((m) => m.name === "astra-ikb-stone")) {
      const material = stone.material as THREE.ShaderMaterial;
      expect([material.polygonOffset, material.polygonOffsetFactor, material.polygonOffsetUnits]).toEqual([true, -4, -4]);
      expect([material.depthTest, material.depthWrite]).toEqual([true, false]);
    }
    const stats = root.userData.astraIkebukuro;
    expect(stats.hallFloorTris).toBeGreaterThan(0);
    // eslint-disable-next-line no-console
    console.log("astra-ikb slice 7", JSON.stringify({ ...stats, added: added.length, unioned: unioned.length }));
    dispose();
    expect(root.children.length).toBe(before);
  });
});

describe("Ikebukuro North Passage lower corridor (2026-12-22 JST)", () => {
  const NORTH_NODES: Record<string, string> = {
    n_top: "north-landing", n_low: "north-corridor", n_jr: "north-corridor", g_jr_n: "north-corridor", n_west: "north-link",
    n_20: "north-corridor-west", n_20a: "north-corridor-west", n_20c: "north-corridor-west", x20cf: "north-corridor-west",
  };
  const NORTH_WALKS = ["n_low__n_jr", "g_jr_n__n_jr", "n_jr__n_west", "n_west__n_20", "n_20__n_20a", "n_20a__n_20c", "n_20c__x20cf", "n_west__c_w"];
  const halls = B1_HALLS.map((h) => h.rect);
  const rectOf = (name: string) => B1_HALLS.find((h) => h.name === name)!.rect;
  /** Points every 2 m at most along a public walk edge (renderer x, z, floor height), a hair off any shared triangle edge. */
  const walk = (id: string) => {
    const line = (graph as unknown as { edges: Array<{ id: string; geometry: GraphNode["position"][] }> }).edges.find((e) => e.id === id)!.geometry;
    return line.slice(1).flatMap((b, i) => {
      const a = line[i]!, steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2);
      return Array.from({ length: steps + 1 }, (_, k) => {
        const t = k / steps;
        return { x: a.x + (b.x - a.x) * t + 0.0123, z: -(a.y + (b.y - a.y) * t) + 0.0071, y: a.z + (b.z - a.z) * t };
      });
    });
  };
  /** Hall coordinate across of a point (every north rect lies on the hall axis). */
  const across = (x: number, z: number) => { const { axis } = CENTRAL_B1; return -x * axis.y + z * axis.x; };

  it("covers every north node once, fully faded in, at the measured floor under it", async () => {
    const floor = (await loadStation()).getObjectByName("floor") as THREE.Mesh;
    const stone = b1HallTriangles(floor, "floor").flat();
    for (const [id, name] of Object.entries(NORTH_NODES)) {
      const { x, y, z } = at(id), hall = B1_HALLS.find((h) => h.name === name)!;
      expect(inHall(hall.rect, x, z), id).toBe(true);
      expect(y > hall.floor[0] && y < hall.floor[1], id).toBe(true);
      expect(unionFade(halls, x, z), id).toBeGreaterThan(0.999);
      const ys = overlayAt(stone, x + 0.0123, z + 0.0071);
      expect(ys, id).toHaveLength(1);
      expect(Math.abs(ys[0]! - y), id).toBeLessThan(0.02);
    }
    // c_w itself stays Central B1's.
    const c = at("c_w");
    expect(overlayAt(stone, c.x + 0.0123, c.z + 0.0071)).toHaveLength(0);
  });

  it("applies the stone gain exactly once all along the public walks, on the grade, and keeps lamps over the vaults", async () => {
    const root = new THREE.Group();
    root.add(await loadStation());
    root.updateMatrixWorld(true);
    const fixtures = root.getObjectByName("light_fixtures") as THREE.Mesh;
    /** Station fixtures (12-triangle boxes) whose centre passes `keep`. */
    const lamps = (keep: (x: number, z: number, y: number) => boolean) => {
      const pos = fixtures.geometry.attributes.position!, index = fixtures.geometry.index!, p = new THREE.Vector3(), c = new THREE.Vector3();
      let n = 0;
      for (let o = 0; o < index.count; o += 36) {
        c.set(0, 0, 0);
        for (let k = o; k < o + 36; k++) c.add(p.fromBufferAttribute(pos, index.getX(k)));
        c.multiplyScalar(1 / 36).applyMatrix4(fixtures.matrixWorld);
        if (keep(c.x, c.z, c.y)) n++;
      }
      return n;
    };
    const inVaults = (x: number, z: number, y: number) => inHall(rectOf("north-link-vaults"), x, z) && across(x, z) > -110 && across(x, z) < -84 && y > 29.5 && y < 32;
    const inCorridor = (x: number, z: number, y: number) => inHall(rectOf("north-corridor"), x, z, 1) && y > 29.5 && y < 31;
    const vaultLamps = lamps(inVaults);
    expect(vaultLamps).toBeGreaterThan(0);
    expect(lamps(inCorridor)).toBeGreaterThan(0);

    const before = root.children.length;
    const dispose = dressIkebukuroCentral(root, new THREE.PerspectiveCamera(), "", false)!;
    const added = root.children.slice(before) as THREE.Mesh[];
    // Each stone draw with the fade its shader applies: its own rect, or the union of B1_HALLS.
    const stones = added.filter((m) => m.name === "astra-ikb-stone").map((m) => {
      const rect = (m.material as THREE.ShaderMaterial).uniforms.astraFadeRect?.value as THREE.Vector4 | undefined;
      const rects: HallRect[] = rect ? [{ axis: CENTRAL_B1.axis, along: [rect.x, rect.z], across: [rect.y, rect.w] }] : halls;
      return { positions: Array.from(m.geometry.attributes.position!.array), rects };
    });
    for (const id of NORTH_WALKS) for (const { x, y, z } of walk(id)) {
      const label = `${id} ${x.toFixed(1)},${z.toFixed(1)}`;
      let gain = 0, layers = 0;
      for (const { positions, rects } of stones) for (const h of overlayAt(positions, x, z)) {
        // The walk's height is interpolated between its vertices, up to 9 cm off the floor beside the ramp's ends.
        expect(Math.abs(h - y), label).toBeLessThan(0.12);
        gain += unionFade(rects, x, z);
        layers++;
      }
      expect(gain, label).toBeCloseTo(1, 3);
      // Two layers only where the passage crosses over to Central B1.
      const c = across(x, z);
      if (c < -78 || c > -76.5) expect(layers, label).toBe(1);
    }

    expect(lamps(inVaults)).toBe(vaultLamps);
    expect(lamps(inCorridor)).toBe(0);
    const luminaires = root.getObjectByName("astra-ikb-luminaires") as THREE.InstancedMesh;
    const m = new THREE.Matrix4(), v = new THREE.Vector3();
    let hung = 0;
    for (let i = 0; i < luminaires.count; i++) {
      luminaires.getMatrixAt(i, m);
      v.setFromMatrixPosition(m).applyMatrix4(luminaires.matrixWorld);
      expect(inVaults(v.x, v.z, v.y)).toBe(false);
      const hall = B1_HALLS.find((h) => /^north-(corridor|corridor-west|link)$/.test(h.name) && inHall(h.rect, v.x, v.z) && v.y > h.ceiling[0] && v.y < h.ceiling[1]);
      if (!hall) continue;
      hung++;
      // Housing and diffuser reach 0.143 m below the ceiling: clear headroom over the walk.
      const floorY = hall.name === "north-corridor" ? at("n_jr").y : at("n_west").y;
      expect(v.y - 0.143 - floorY).toBeGreaterThan(2.3);
    }
    expect(hung).toBeGreaterThan(0);
    dispose();
    expect(lamps(inCorridor)).toBeGreaterThan(0);
  }, 20_000);

  it("panels the level soffits over the corridor once and leaves the vault crowns alone", async () => {
    const ceiling = (await loadStation()).getObjectByName("ceiling") as THREE.Mesh;
    const lists = b1HallTriangles(ceiling, "ceiling");
    const soffit = lists.flat();
    for (const id of ["n_low", "n_jr", "n_20", "n_20a", "n_20c"]) {
      const { x, y, z } = at(id), ys = overlayAt(soffit, x + 0.0123, z + 0.0071);
      expect(ys, id).toHaveLength(1);
      expect(ys[0]! - y, id).toBeGreaterThan(2.4);
    }
    const vaults = lists[B1_HALLS.findIndex((h) => h.name === "north-link-vaults")]!;
    expect(vaults.length).toBeGreaterThan(0);
    for (let i = 1; i < vaults.length; i += 3) expect(vaults[i]!).toBeLessThan(31.25);
  });
});

describe("Ikebukuro JR Central gate landmark (2026-12-15 JST)", () => {
  /** The kit's gate arrays as kit.ts builds them: the real piece, merged per material, at the graph's gate nodes. */
  const gateGroup = async (tier: "high" | "low") => {
    const bytes = stationFile(`kit/${tier}/gteki_gate_array_2.glb`);
    const loader = new GLTFLoader().register(() => ({ name: "headless-textures", loadTexture: async () => new THREE.Texture() }));
    const gltf = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
    const merged = mergeByMaterial(THREE, visibleParts(THREE, gltf));
    const [id, piece] = Object.entries((kitManifest as unknown as KitManifest).pieces).find(([, p]) => p.use === "gate_array_representative")!;
    const gates = gatePlacements(id, piece, JSON.parse(stationFile("graph.json").toString()) as KitGraph);
    const group = new THREE.Group();
    group.name = "ikebukuro_kit_gate_arrays";
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (const part of merged) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, gates.length);
      im.userData = { gteki_role: "kit_gate_array", gteki_note: "representative", gteki_nodes: gates.map((g) => g.node) };
      gates.forEach((g, i) => {
        const yaw = Math.atan2(-g.dir[0], g.dir[1]);
        q.setFromAxisAngle(up, yaw);
        im.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(g.x, g.z + g.lift, -g.y), q, new THREE.Vector3(1, 1, 1))
          .multiply(new THREE.Matrix4().makeTranslation(-g.aisleCentreX, 0, g.depth / 2)));
      });
      group.add(im);
    }
    return { group, gates };
  };

  it("reads the real piece on both tiers: frames at both Central gate nodes, the first aisle centred on the node", async () => {
    for (const tier of ["high", "low"] as const) {
      const root = new THREE.Group();
      const { group, gates } = await gateGroup(tier);
      root.add(group);
      const found = centralGateFrames(root)!;
      expect([...found.frames.keys()].sort(), tier).toEqual([...CENTRAL_GATES].sort());
      for (const node of CENTRAL_GATES) {
        const g = gates.find((p) => p.node === node)!;
        // The first aisle's centre (piece x −0.41) at mid-depth lands on the node, 1 cm over its floor.
        const p = new THREE.Vector3(-0.41, 0, -GATE_PIECE.depth / 2).applyMatrix4(found.frames.get(node)!);
        expect(p.distanceTo(new THREE.Vector3(g.x, g.z + GATE_PIECE.lift, -g.y)), `${tier} ${node}`).toBeLessThan(1e-4);
      }
    }
  });

  it("dresses both gates and their piers look only, out of the aisles, and restores", async () => {
    const root = new THREE.Group();
    root.add(await loadStation());
    const { group } = await gateGroup("high");
    root.add(group);
    root.updateMatrixWorld(true);
    const before = root.children.length;
    expect(dressIkebukuroGates(new THREE.Group(), true)).toBeNull();
    const restore = dressIkebukuroGates(root, true)!;
    expect(restore).toBeTypeOf("function");
    expect(dressIkebukuroGates(root, true)).toBeNull();
    const stats = root.userData.astraIkbGates;
    // eslint-disable-next-line no-console
    console.log("astra-ikb gates", JSON.stringify(stats));
    expect(stats).toMatchObject({ gates: 2, cabinetSides: 12, pools: 4 });
    expect(stats.washTris).toBeGreaterThan(0);
    expect(stats.trimTris).toBeGreaterThan(0);
    expect(stats.draws).toBeLessThanOrEqual(5);
    const added = root.children.slice(before) as THREE.Mesh[];
    const hits: THREE.Intersection[] = [];
    const ray = new THREE.Raycaster(new THREE.Vector3(-24, 40, 59.5 * -1), new THREE.Vector3(0, -1, 0));
    for (const mesh of added) {
      expect(mesh.userData.astraSkin, mesh.name).toBe(false);
      mesh.raycast(ray, hits);
    }
    expect(hits).toHaveLength(0);
    // Instanced parts carry the arrays' representative label; above 9 cm they hug a cabinet side (within 1 cm), so
    // every aisle keeps its clear width, and nothing hangs overhead.
    const frames = centralGateFrames(root)!.frames;
    const inverse = [...frames.values()].map((f) => f.clone().invert());
    const m = new THREE.Matrix4(), corner = new THREE.Vector3();
    for (const mesh of added.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh)) {
      expect(mesh.userData.gteki_note).toBe("representative");
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        const centre = new THREE.Vector3().setFromMatrixPosition(m);
        const inv = inverse.sort((a, b) => centre.clone().applyMatrix4(a).length() - centre.clone().applyMatrix4(b).length())[0]!;
        const box = new THREE.Box3();
        for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) box.expandByPoint(corner.set(sx, sy, sz).applyMatrix4(m).applyMatrix4(inv));
        if (mesh.name.includes("glow")) { expect(box.getCenter(corner).y).toBeLessThan(0.01); continue; }
        const hugs = [-0.82, 0, 0.82].some((cx) => box.min.x >= cx - 0.12 && box.max.x <= cx + 0.12);
        expect(box.max.y < 0.09 || (hugs && box.max.y < GATE_PIECE.cabH), `${mesh.name} ${i}`).toBe(true);
      }
    }
    // Pier dressing within reach of a gate, on Central's datum between the skirt top and 2.6 m.
    const centres = CENTRAL_GATES.map((n) => { const p = at(n); return new THREE.Vector2(p.x, p.z); });
    for (const name of ["astra-ikb-gate-wash", "astra-ikb-gate-trim"]) {
      const pos = (root.getObjectByName(name) as THREE.Mesh).geometry.attributes.position!;
      for (let i = 0; i < pos.count; i++) {
        const h = pos.getY(i) - CENTRAL_B1.floorY;
        expect(h).toBeGreaterThanOrEqual(0.41 - 1e-4);
        expect(h).toBeLessThanOrEqual(2.6 + 1e-4);
        expect(Math.min(...centres.map((c) => Math.hypot(c.x - pos.getX(i), c.y - pos.getZ(i))))).toBeLessThan(GATE_REACH + 4);
      }
    }
    restore();
    expect(root.children.length).toBe(before);
    expect(root.userData.astraIkbGates).toBeUndefined();
  });
});
