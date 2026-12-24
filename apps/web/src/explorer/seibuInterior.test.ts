// @vitest-environment jsdom
import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildSeibuRoom, disposeSeibuRoom } from "./seibuInterior.ts";

beforeEach(() => {
  // Only geometry, viewpoints and ownership are tested here. Verify the paint in the browser.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    const pixels = (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
    const gradient = () => ({ addColorStop() {} });
    return new Proxy({
      canvas: this, createImageData: pixels, getImageData: (_x: number, _y: number, w: number, h: number) => pixels(w, h),
      measureText: (s: string) => ({ width: s.length * 10 }), createLinearGradient: gradient, createRadialGradient: gradient,
    }, { get: (target, k) => Reflect.get(target, k) ?? (() => {}) }) as never;
  });
});
afterEach(() => { vi.restoreAllMocks(); });

const signal = new AbortController().signal;
for (const wing of ["books", "annex"] as const) {
  const levels = wing === "books" ? ["B1", "1F"] : ["B2", "B1", "1F", "2F", "3F", "4F", "5F", "6F", "8F", "9F", "RF"];
  it.each(levels)(wing + " %s has two eye-level compositions and bounded geometry at both settings", async level => {
    for (const low of [true, false]) {
      const room = await buildSeibuRoom(wing, level, low, signal);
      try {
        let triangles = 0, calls = 0;
        room.group.traverse(obj => {
          if (!(obj instanceof THREE.Mesh)) return;
          const geo = obj.geometry;
          geo.computeBoundingSphere();
          if (!Number.isFinite(geo.boundingSphere?.radius)) throw new Error("Invalid mesh " + obj.name);
          triangles += (geo.index?.count ?? geo.getAttribute("position").count) / 3 * (obj instanceof THREE.InstancedMesh ? obj.count : 1);
          calls += Array.isArray(obj.material) ? geo.groups.length : 1;
        });
        expect(calls).toBeLessThanOrEqual(18);
        expect(triangles).toBeGreaterThan(1000);
        expect(triangles).toBeLessThanOrEqual(low ? 85_000 : 170_000);
        expect(room.aisle.eye).not.toEqual(room.display.eye);
        for (const { eye, target } of [room.aisle, room.display]) {
          expect(eye[1]).toBeGreaterThanOrEqual(1.5);
          expect(eye[1]).toBeLessThanOrEqual(1.65);
          expect(new THREE.Vector3().fromArray(eye).distanceTo(new THREE.Vector3().fromArray(target))).toBeGreaterThan(.1);
        }
      } finally { disposeSeibuRoom(room.group); }
    }
  });
}

it("rejects an unlisted floor or an aborted load before constructing a room", async () => {
  await expect(buildSeibuRoom("books", "2F", false, signal)).rejects.toThrow();
  await expect(buildSeibuRoom("annex", "7F", false, signal)).rejects.toThrow();
  await expect(buildSeibuRoom("annex", "1F", true, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
});

it("releases shared geometry, materials and texture maps once per room", () => {
  const group = new THREE.Group(), map = new THREE.Texture(), mat = new THREE.MeshBasicMaterial({ map });
  const geo = new THREE.BoxGeometry();
  const release = [map, mat, geo].map(r => vi.spyOn(r, "dispose"));
  group.add(new THREE.Mesh(geo, mat), new THREE.Mesh(geo, mat));
  disposeSeibuRoom(group);
  for (const spy of release) expect(spy).toHaveBeenCalledTimes(1);
});
