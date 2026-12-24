import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSunshineEntry } from "./sunshine-entry.ts";

// Limits from the entry brief, written out here rather than read back from the builder.
const ramp = (z: number) => -Math.min(Math.max(z - 12, 0), 9) / 2;
const EPS = 1e-4;
type Built = ReturnType<typeof buildSunshineEntry>;
const meshes = (b: Built) => b.root.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];

interface Tri { mesh: string; p: THREE.Vector3[]; uv: THREE.Vector2[] }
function triangles(b: Built): Tri[] {
  const out: Tri[] = [];
  for (const mesh of meshes(b)) {
    const { position, uv } = mesh.geometry.attributes, index = mesh.geometry.index!;
    for (let i = 0; i < index.count; i += 3) {
      const v = [0, 1, 2].map((k) => index.getX(i + k));
      out.push({
        mesh: mesh.name, p: v.map((k) => new THREE.Vector3().fromBufferAttribute(position!, k)),
        uv: v.map((k) => new THREE.Vector2(uv!.getX(k), uv!.getY(k))),
      });
    }
  }
  return out;
}
/** Same geometry with the default raycast. Front faces only, so a flipped surface is a miss. */
function probe(b: Built) {
  const solid = meshes(b).find((m) => m.name.endsWith("solid"))!;
  const target = new THREE.Mesh(solid.geometry, new THREE.MeshBasicMaterial({ side: THREE.FrontSide }));
  return (from: [number, number, number], to: [number, number, number]) =>
    new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...to)).intersectObject(target)[0]?.point;
}
function stubCanvas(texts: string[]) {
  vi.stubGlobal("document", {
    createElement: () => {
      const context = new Proxy({} as Record<string, unknown>, {
        get: (state, key: string) => key in state ? state[key]
          : key.endsWith("Gradient") ? () => ({ addColorStop() {} })
            : (...args: unknown[]) => { if (key === "fillText") texts.push(String(args[0])); },
      });
      return { width: 0, height: 0, getContext: () => context };
    },
  });
}
afterEach(() => vi.unstubAllGlobals());

describe.each([["high", false], ["low", true]] as const)("Sunshine City entry, %s tier", (_tier, low) => {
  it("fits its volume and leaves the street alone", () => {
    const b = buildSunshineEntry(THREE, low);
    const outside = triangles(b).flatMap(t => t.p).find(v => !Number.isFinite(v.x + v.y + v.z)
      || Math.abs(v.x) > 3.45 + EPS || v.z < 7.7 - EPS || v.z > 23 + EPS || v.y > 5.2 + EPS
      || (v.z < 9.05 - EPS && v.y < -EPS));
    expect(outside).toBeUndefined();
    b.dispose();
  });

  it("stays inside the draw and triangle budget", () => {
    const b = buildSunshineEntry(THREE, low);
    expect(meshes(b).length).toBeLessThanOrEqual(4);
    const count = meshes(b).reduce((n, m) => n + m.geometry.index!.count / 3, 0);
    expect(count).toBeGreaterThan(2000);
    expect(count).toBeLessThanOrEqual(36_000);
    b.dispose();
  });

  it("keeps the centre lane clear from the floor to 3.05 m", () => {
    const b = buildSunshineEntry(THREE, low);
    const p = new THREE.Vector3();
    for (const t of triangles(b)) for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10 - i; j++) {
      p.set(0, 0, 0).addScaledVector(t.p[0]!, i / 10).addScaledVector(t.p[1]!, j / 10).addScaledVector(t.p[2]!, 1 - (i + j) / 10);
      if (Math.abs(p.x) >= 0.71) continue;
      const h = p.y - ramp(p.z);
      if (h > .025 + EPS && h < 3.05 - EPS) throw Error("Obstructed lane at " + p.toArray());
    }
    b.dispose();
  });

  it("has a stepped floor under the whole walk, never above the line, and none before 9.05", () => {
    const b = buildSunshineEntry(THREE, low), cast = probe(b);
    for (const lane of [-2.1, 0, 2.1]) for (const dx of [-0.6, 0.03, 0.6]) {
      const heights = new Set<number>();
      for (let z = 9.061; z < 23; z += 0.1351) {
        const hit = cast([lane + dx, ramp(z) + 1.5, z], [0, -1, 0]);
        expect(hit, `floor at ${lane + dx}, ${z}`).toBeDefined();
        const h = hit!.y - ramp(z);
        expect(h).toBeLessThanOrEqual(0.025);
        expect(h).toBeGreaterThan(-0.21);
        heights.add(Math.round(hit!.y * 1000));
      }
      expect(heights.size).toBe(23);
      expect(cast([lane + dx, 1.5, 9], [0, -1, 0])).toBeUndefined();
    }
    b.dispose();
  });

  it("has a ceiling facing the walk at 3.05 m or more, meeting the B1 room at -1.14", () => {
    const b = buildSunshineEntry(THREE, low), cast = probe(b);
    for (const x of [-3, -1.05, 0.02, 2.1]) for (let z = 8.85; z < 23; z += 0.1631) {
      const hit = cast([x, ramp(z) + 1.5, z], [0, 1, 0]);
      expect(hit, `ceiling at ${x}, ${z}`).toBeDefined();
      expect(hit!.y - ramp(z)).toBeGreaterThanOrEqual(3.05);
    }
    expect(cast([0.02, -3, 22.99], [0, 1, 0])!.y).toBeCloseTo(-1.14, 4);
    b.dispose();
  });

  it("shows walls, risers and the header to someone on the walk", () => {
    const b = buildSunshineEntry(THREE, low), cast = probe(b);
    for (const z of [9.5, 13.5, 16.3, 20.5, 22.5]) for (const s of [-1, 1]) {
      expect(Math.abs(cast([s * 2.1, ramp(z) + 2, z], [s, 0, 0])!.x)).toBeGreaterThan(3.1);
    }
    // Uphill, just above the bottom landing: the last riser.
    expect(cast([0.03, -4.4, 22], [0, 0, -1])!.z).toBeCloseTo(12 + 21 * 9 / 22, 4);
    expect(cast([0.03, 4.3, 0], [0, 0, 1])!.z).toBeCloseTo(7.73, 4);
    b.dispose();
  });

  it("letters the header and both faces of each hanging sign without mirroring them", () => {
    const b = buildSunshineEntry(THREE, low);
    // Lettered cells sit in these atlas rows (1024 units from the top).
    const signs = triangles(b).filter((t) => t.mesh.endsWith("solid") && t.uv.every((u) => {
      const y = (1 - u.y) * 1024;
      return y > 20 && y < 390;
    }));
    expect(signs.length).toBe(10);
    for (const { p, uv } of signs) {
      const facing = p[1]!.clone().sub(p[0]!).cross(p[2]!.clone().sub(p[0]!));
      const turn = uv[1]!.clone().sub(uv[0]!).cross(uv[2]!.clone().sub(uv[0]!));
      expect(Math.abs(facing.z)).toBeGreaterThan(0.01);
      // Counter-clockwise from the front and counter-clockwise in the artwork.
      expect(turn).toBeGreaterThan(0);
    }
    b.dispose();
  });

  it("draws Japanese and English names", () => {
    const texts: string[] = [];
    stubCanvas(texts);
    const b = buildSunshineEntry(THREE, low);
    expect(meshes(b)[0]!.material.map).toBeInstanceOf(THREE.CanvasTexture);
    expect(texts).toEqual(expect.arrayContaining(["Sunshine City", "サンシャインシティ"]));
    b.dispose();
  });

  it("answers no rays and releases every resource", () => {
    const b = buildSunshineEntry(THREE, low), parent = new THREE.Group().add(b.root);
    const ray = new THREE.Raycaster(new THREE.Vector3(0.03, 1.5, 15), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(b.root, true)).toEqual([]);
    const resources = new Set(meshes(b).flatMap((m) => [m.geometry, m.material, m.material.map!]));
    let released = 0;
    for (const r of resources) (r as THREE.EventDispatcher<{ dispose: object }>).addEventListener("dispose", () => { released++; });
    b.dispose();
    expect(released).toBe(resources.size);
    expect(parent.children).toEqual([]);
  });
});
