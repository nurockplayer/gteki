import fs from "node:fs";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import { glbPrimitivePlugin } from "@gteki/scene-api";
import { sunshineGrade, sunshinePoint } from "../../../../stations/ikebukuro/scene/sunshine-observatory-arcade.ts";
import { clipTriangleXZ, hallTriangles, skirtStrips, type HallRect } from "./astraIkebukuro.ts";
import { dressIkebukuroStreet, pavedAt } from "./astraIkebukuroStreet.ts";
import { mirrorFloor, soffitMaterial } from "./astraKit.ts";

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
