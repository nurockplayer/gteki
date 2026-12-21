import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sun60Shops, type Sun60Run } from "./astraSun60Shops.ts";

// astraIkebukuroStreet.ts: the walking line, its grade and the frontage line.
const CORRIDOR: Array<[number, number]> = [[280, 9.7], [351, -11], [470, -53], [509, -66]];
const GRADE = 31.6, FRONTAGE = 9, CLEAR = 7.35;

/** Runs as corridor() lays its filler prisms: 8–17 m wide on both sides of the first two legs, 12–40 m tall. */
function fillerRuns(): Sun60Run[] {
  let seed = 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const runs: Sun60Run[] = [];
  for (let i = 0; i < 2; i++) {
    const a = new THREE.Vector2(...CORRIDOR[i]!), b = new THREE.Vector2(...CORRIDOR[i + 1]!);
    const length = a.distanceTo(b), u = b.clone().sub(a).divideScalar(length);
    for (const side of [-1, 1]) for (let d = i === 0 ? 4 : 0; d < length - 2;) {
      const width = 8 + rand() * 9, gap = rand() < 0.3 ? 1.2 : 0.15, height = rand() < 0.2 ? 28 + rand() * 12 : 12 + rand() * 14;
      runs.push({ a: a.clone().addScaledVector(u, d), b: a.clone().addScaledVector(u, Math.min(length, d + width)), side, height });
      d += width + gap;
    }
  }
  return runs;
}

function walkDistance(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < CORRIDOR.length; i++) {
    const [ax, az] = CORRIDOR[i]!, [bx, bz] = CORRIDOR[i + 1]!, dx = bx - ax, dz = bz - az;
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** A 2D context that takes every call and assignment the painters make. */
function stubCanvas() {
  const canvases: Array<{ width: number; height: number }> = [];
  const ink = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  vi.stubGlobal("document", { createElement: () => { const canvas = { width: 0, height: 0, getContext: () => ink }; canvases.push(canvas); return canvas; } });
  return canvases;
}

afterEach(() => vi.unstubAllGlobals());

describe("Sunshine 60-dori shopfronts", () => {
  it("dresses 28 filler runs in one draw on one atlas, inside the triangle budget", () => {
    const canvases = stubCanvas(), runs = fillerRuns().slice(0, 28);
    expect(runs).toHaveLength(28);
    const shops = sun60Shops(runs, GRADE, FRONTAGE)!;
    const { geometry, material } = shops.mesh;
    expect(Array.isArray(material)).toBe(false);
    expect(geometry.groups).toHaveLength(0);
    expect(canvases).toEqual([expect.objectContaining({ width: 1024, height: 1024 })]);
    const triangles = geometry.index!.count / 3;
    expect(triangles).toBeGreaterThan(4000);
    expect(triangles).toBeLessThan(20000);
    // Look only: nothing to pick, nothing for the skin to restyle.
    const hits: THREE.Intersection[] = [];
    shops.mesh.raycast(new THREE.Raycaster(), hits);
    expect(hits).toHaveLength(0);
    expect(shops.mesh.userData.astraSkin).toBe(false);
    shops.dispose();
  });

  it("keeps every run's dressing off the walk, inside its two ends, in front of its face and under its parapet", () => {
    for (const run of fillerRuns()) {
      const shops = sun60Shops([run], GRADE, FRONTAGE)!, position = shops.mesh.geometry.attributes.position!;
      const length = run.a.distanceTo(run.b), u = run.b.clone().sub(run.a).divideScalar(length);
      for (let i = 0; i < position.count; i++) {
        const dx = position.getX(i) - run.a.x, dz = position.getZ(i) - run.a.y;
        const s = dx * u.x + dz * u.y, o = run.side * (dz * u.x - dx * u.y), y = position.getY(i) - GRADE;
        expect(s).toBeGreaterThan(0.01);
        expect(s).toBeLessThan(length - 0.01);
        expect(o).toBeGreaterThanOrEqual(7.5 - 1e-4);
        expect(o).toBeLessThanOrEqual(FRONTAGE + 1e-4);
        expect(y).toBeGreaterThanOrEqual(-1e-4);
        expect(y).toBeLessThanOrEqual(run.height + 0.6);
        expect(walkDistance(position.getX(i), position.getZ(i))).toBeGreaterThanOrEqual(CLEAR);
      }
      shops.dispose();
    }
  });

  it("stands every street-facing face clear of the prism face, winds faces to their normals and keeps the atlas lookups in range", () => {
    const run = fillerRuns()[3]!, shops = sun60Shops([run], GRADE, FRONTAGE)!, { geometry } = shops.mesh;
    const position = geometry.attributes.position!, normal = geometry.attributes.normal!, uv = geometry.attributes.uv!, tint = geometry.attributes.tint!;
    const index = geometry.index!, u = run.b.clone().sub(run.a).normalize();
    const street = new THREE.Vector3(u.y * run.side, 0, -u.x * run.side);
    const p = [0, 1, 2].map(() => new THREE.Vector3()), n = new THREE.Vector3(), face = new THREE.Vector3();
    let facing = 0;
    for (let i = 0; i < index.count; i += 3) {
      p.forEach((v, k) => v.fromBufferAttribute(position, index.getX(i + k)));
      n.fromBufferAttribute(normal, index.getX(i));
      face.subVectors(p[1]!, p[0]!).cross(p[2]!.clone().sub(p[0]!));
      expect(face.dot(n)).toBeGreaterThanOrEqual(-1e-9);
      if (n.dot(street) < 0.99 || face.lengthSq() < 1e-12) continue;
      facing++;
      // No flicker with the prism's own shader windows: at least 10 cm of air.
      for (const v of p) expect(run.side * ((v.z - run.a.y) * u.x - (v.x - run.a.x) * u.y)).toBeLessThanOrEqual(FRONTAGE - 0.1);
    }
    expect(facing).toBeGreaterThan(index.count / 3 * 0.25);
    for (let i = 0; i < position.count; i++) {
      expect(n.fromBufferAttribute(normal, i).length()).toBeCloseTo(1, 5);
      for (const v of [uv.getX(i), uv.getY(i), tint.getW(i)]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      for (const v of [tint.getX(i), tint.getY(i), tint.getZ(i)]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1.05); }
    }
    shops.dispose();
  });

  it("builds the same building for a run whatever the order, with or without a canvas", () => {
    const runs = fillerRuns().slice(0, 6);
    vi.stubGlobal("document", undefined);
    const flat = sun60Shops(runs, GRADE, FRONTAGE)!;
    expect((flat.mesh.material as THREE.ShaderMaterial).uniforms.map!.value).toBeInstanceOf(THREE.DataTexture);
    stubCanvas();
    const again = sun60Shops(runs, GRADE, FRONTAGE)!, reversed = sun60Shops([...runs].reverse(), GRADE, FRONTAGE)!;
    expect(again.mesh.geometry.attributes.position!.array).toEqual(flat.mesh.geometry.attributes.position!.array);
    expect(again.mesh.geometry.attributes.tint!.array).toEqual(flat.mesh.geometry.attributes.tint!.array);
    expect(reversed.mesh.geometry.index!.count).toBe(flat.mesh.geometry.index!.count);
    const last = sun60Shops([runs[5]!], GRADE, FRONTAGE)!, count = last.mesh.geometry.attributes.position!.count;
    expect(Array.from(reversed.mesh.geometry.attributes.position!.array.slice(0, count * 3)))
      .toEqual(Array.from(last.mesh.geometry.attributes.position!.array));
    for (const shops of [flat, again, reversed, last]) shops.dispose();
  });

  it("draws nothing for no runs or a sliver, and gives back everything it made", () => {
    expect(sun60Shops([], GRADE, FRONTAGE)).toBeNull();
    const a = new THREE.Vector2(300, 3.8);
    expect(sun60Shops([{ a, b: a.clone().add(new THREE.Vector2(1, 0)), side: 1, height: 20 }], GRADE, FRONTAGE)).toBeNull();
    expect(sun60Shops([{ a, b: a.clone().add(new THREE.Vector2(12, 0)), side: -1, height: 4 }], GRADE, FRONTAGE)).toBeNull();
    stubCanvas();
    const shops = sun60Shops(fillerRuns().slice(0, 2), GRADE, FRONTAGE)!, parent = new THREE.Group();
    parent.add(shops.mesh);
    const material = shops.mesh.material as THREE.ShaderMaterial, map = material.uniforms.map!.value as THREE.Texture;
    const gone: string[] = [];
    shops.mesh.geometry.addEventListener("dispose", () => gone.push("geometry"));
    material.addEventListener("dispose", () => gone.push("material"));
    map.addEventListener("dispose", () => gone.push("map"));
    shops.dispose();
    expect(gone.sort()).toEqual(["geometry", "map", "material"]);
    expect(parent.children).toHaveLength(0);
  });
});
