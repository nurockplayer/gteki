// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoreAccess } from "./storeAccess.ts";
import { ACCESS_AMBER, mountStoreAccess, STORE_ACCESS_RENDER_ORDER } from "./storeAccessView.ts";

const ACCESS: StoreAccess = {
  doors: [
    { level: "1F", name: { ja: "1F 明治通り口", en: "1F Meiji-dori entrance" }, point: [10, 2, 20], inward: [0, 1], source: "https://example.jp/1f", checked: "2026-11-25 JST" },
    { level: "B1", name: { ja: "B1 入口（参考位置）", en: "B1 entrance (modeled)" }, point: [-40, -3, 5], inward: [-1, 0] },
  ],
  approach: [[10, 2, -40], [10, 2, -10], [10, 2, 20]],
};
const named = (scene: THREE.Scene, name: string) => {
  const found: THREE.Object3D[] = [];
  scene.traverse(o => { if (o.name === name) found.push(o); });
  return found;
};
const stubCanvas = () => {
  const fillText = vi.fn();
  const ctx = new Proxy({ fillText, measureText: (s: string) => ({ width: s.length * 30 }) } as Record<string | symbol, unknown>, {
    get: (target, key) => (key in target ? target[key] : () => {}),
    set: () => true,
  });
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
  return fillText;
};
afterEach(() => { vi.unstubAllGlobals(); });

describe("store access view", () => {
  it("stands each door frame on its own point, turned to its inward direction", () => {
    const scene = new THREE.Scene();
    mountStoreAccess(scene, ACCESS, 0, "ja");
    const [one] = named(scene, "store-access-door:1F");
    const [b1] = named(scene, "store-access-door:B1");
    expect(one!.position.toArray()).toEqual([10, 2, 20]);
    expect(b1!.position.toArray()).toEqual([-40, -3, 5]);
    const inward = (o: THREE.Object3D) => new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion);
    expect(inward(one!).x).toBeCloseTo(0, 9);
    expect(inward(one!).z).toBeCloseTo(1, 9);
    expect(inward(b1!).x).toBeCloseTo(-1, 9);
    // The sill sits on the authored height: the frame's lowest point is the door point.
    const frame = new THREE.Box3().setFromObject(named(scene, "store-access-frame")[0]!);
    expect(frame.min.y).toBeCloseTo(2, 6);
  });

  it("dashes the approach in amber along its own vertices, apart from the cyan route", () => {
    const scene = new THREE.Scene();
    mountStoreAccess(scene, ACCESS, 0, "en");
    const stroke = named(scene, "store-access-approach")[0] as THREE.Mesh;
    const material = stroke.material as THREE.MeshBasicMaterial;
    expect(material.color.getHex()).toBe(ACCESS_AMBER);
    const hsl = material.color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    expect(hsl.h).toBeGreaterThan(0.05);
    expect(hsl.h).toBeLessThan(0.15);
    const pos = stroke.geometry.getAttribute("position");
    const dashes = pos.count / 4;
    // 60 m at a 3.1 m period.
    expect(dashes).toBeGreaterThanOrEqual(19);
    expect(dashes).toBeLessThanOrEqual(20);
    for (let i = 0; i < pos.count; i++) {
      expect(Math.abs(pos.getX(i) - 10)).toBeLessThanOrEqual(0.25 + 1e-6);
      expect(pos.getZ(i)).toBeGreaterThanOrEqual(-40 - 1e-6);
      expect(pos.getZ(i)).toBeLessThanOrEqual(20 + 1e-6);
      expect(pos.getY(i)).toBeCloseTo(2.08, 6);
    }
    expect(stroke.renderOrder).toBeGreaterThanOrEqual(STORE_ACCESS_RENDER_ORDER);
  });

  it("frames the chosen door with room for its label", () => {
    const scene = new THREE.Scene();
    const first = mountStoreAccess(scene, ACCESS, 0, "ja");
    expect(first.box.containsPoint(new THREE.Vector3(10, 2, 20))).toBe(true);
    expect(first.box.max.y).toBeGreaterThan(2 + 3 + 1);
    first.dispose();
    const second = mountStoreAccess(scene, ACCESS, 1, "ja");
    expect(second.box.containsPoint(new THREE.Vector3(-40, -3, 5))).toBe(true);
    expect(second.box.containsPoint(new THREE.Vector3(10, 2, 20))).toBe(false);
  });

  it("looks at the chosen door close up from outside it, a little to the side and above, for any facing", () => {
    for (const inward of [[0, 1], [1, 0], [-1, 0]] as const) {
      const door = { ...ACCESS.doors[0]!, inward };
      const view = mountStoreAccess(new THREE.Scene(), { doors: [door] }, 0, "ja");
      const { center, radius, offset } = view.closeUp!;
      expect(center.x).toBeCloseTo(10, 6);
      expect(center.z).toBeCloseTo(20, 6);
      expect(center.y).toBeGreaterThan(2);
      expect(center.y).toBeLessThan(2 + 3);
      expect(radius).toBeLessThan(4);
      expect(offset.length()).toBeCloseTo(1, 6);
      const across = offset.x * inward[0] + offset.z * inward[1];
      const along = offset.x * inward[1] - offset.z * inward[0];
      // Outside the door, mostly square on, turned a little along the facade, modestly raised.
      expect(across).toBeLessThan(-0.75);
      expect(Math.abs(along)).toBeGreaterThan(0.2);
      expect(offset.y).toBeGreaterThan(0.1);
      expect(offset.y).toBeLessThan(0.4);
      view.dispose();
    }
  });

  it("keeps the unverified door plain: no storefront accents, the sourced one gets them in one draw", () => {
    const scene = new THREE.Scene();
    mountStoreAccess(scene, ACCESS, 0, "ja");
    const accents = named(scene, "store-access-accents");
    expect(accents).toHaveLength(1);
    expect(accents[0]!.parent!.name).toBe("store-access-door:1F");
    const b1 = named(scene, "store-access-door:B1")[0]!;
    expect(b1.children.filter(c => c instanceof THREE.Mesh).map(c => c.name).sort()).toEqual(["store-access-frame", "store-access-glass", "store-access-threshold"]);
    // The storefront stays inside the authored opening: 3.2 m wide, 3 m high.
    const frame = new THREE.Box3().setFromObject(named(scene, "store-access-frame")[0]!);
    expect(frame.max.x - frame.min.x).toBeLessThanOrEqual(3.2 + 1e-6);
    expect(frame.max.y - frame.min.y).toBeCloseTo(3, 6);
  });

  it("draws the chosen unsourced door close up as a quiet unlit x-ray marker, and leaves it solid otherwise", () => {
    const close = new THREE.Scene();
    mountStoreAccess(close, ACCESS, 1, "ja");
    const b1 = named(close, "store-access-door:B1")[0]!;
    const frame = b1.children.find(c => c.name === "store-access-frame") as THREE.Mesh;
    const pane = b1.children.find(c => c.name === "store-access-glass") as THREE.Mesh;
    for (const m of [frame, pane]) {
      const material = m.material as THREE.MeshBasicMaterial;
      expect(material).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect(material.depthTest).toBe(false);
      expect(material.depthWrite).toBe(false);
      expect(m.renderOrder).toBeGreaterThan(STORE_ACCESS_RENDER_ORDER);
    }
    expect((pane.material as THREE.MeshBasicMaterial).opacity).toBeGreaterThanOrEqual(0.55);
    expect((pane.material as THREE.MeshBasicMaterial).opacity).toBeLessThanOrEqual(0.68);

    const full = new THREE.Scene();
    mountStoreAccess(full, ACCESS, 1, "ja", true);
    const solid = named(full, "store-access-door:B1")[0]!.children.find(c => c.name === "store-access-frame") as THREE.Mesh;
    expect((solid.material as THREE.Material).depthTest).toBe(true);
  });

  it("is never picked", () => {
    const scene = new THREE.Scene();
    mountStoreAccess(scene, ACCESS, 0, "ja");
    scene.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(10, 50, 20), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(scene, true)).toEqual([]);
  });

  it("runs headless without a 2D canvas and labels each door in the chosen language when one exists", () => {
    const headless = new THREE.Scene();
    mountStoreAccess(headless, ACCESS, 0, "ja");
    expect(named(headless, "store-access-label")).toHaveLength(0);

    const fillText = stubCanvas();
    const overview = new THREE.Scene();
    // The whole approach labels every door at overview size.
    mountStoreAccess(overview, ACCESS, 0, "en", true);
    expect(fillText.mock.calls.map(c => c[0])).toEqual(["1F Meiji-dori entrance", "B1 entrance (modeled)"]);
    for (const sprite of named(overview, "store-access-label")) expect(sprite.scale.y).toBeCloseTo(1.4, 6);

    fillText.mockClear();
    const scene = new THREE.Scene();
    mountStoreAccess(scene, ACCESS, 0, "en");
    // Close up only the chosen door is labelled, so no other door's label can float over it.
    expect(fillText.mock.calls.map(c => c[0])).toEqual(["1F Meiji-dori entrance"]);
    const [label, ...others] = named(scene, "store-access-label") as THREE.Sprite[];
    expect(others).toHaveLength(0);
    expect(label!.material.depthTest).toBe(false);
    // Compact, just above the lintel.
    expect(label!.scale.x).toBeLessThanOrEqual(3.3 + 1e-6);
    expect(label!.scale.y).toBeGreaterThanOrEqual(0.36 - 1e-6);
    expect(label!.scale.y).toBeLessThanOrEqual(0.46 + 1e-6);
    const y = label!.getWorldPosition(new THREE.Vector3()).y - label!.scale.y / 2;
    expect(y).toBeGreaterThan(2 + 3);
    expect(y).toBeLessThan(2 + 3 + 0.3);
  });

  it("keeps a long close-up label within 3.3 m by setting it smaller, never cutting it", () => {
    const fillText = stubCanvas();
    const name = "B1 西武池袋本店 地下1階 南改札方面 地下通路口（参考位置）";
    const scene = new THREE.Scene();
    mountStoreAccess(scene, { doors: [{ ...ACCESS.doors[1]!, name: { ja: name, en: name } }] }, 0, "ja");
    expect(fillText.mock.calls.map(c => c[0])).toEqual([name]);
    const [label] = named(scene, "store-access-label") as THREE.Sprite[];
    expect(label!.scale.x).toBeLessThanOrEqual(3.3 + 1e-6);
    expect(label!.scale.y).toBeCloseTo(0.36, 2);
  });

  it("marks the threshold with slim depth-tested ribs on other doors, the chosen one's drawn through, inside the opening", () => {
    const scene = new THREE.Scene();
    mountStoreAccess(scene, ACCESS, 0, "ja");
    const [one, b1] = named(scene, "store-access-threshold") as THREE.Mesh[];
    const box = new THREE.Box3().setFromObject(one!);
    expect(box.max.x - box.min.x).toBeLessThanOrEqual(3.2);
    expect(box.max.z - box.min.z).toBeLessThan(1);
    expect(box.max.y - box.min.y).toBeLessThan(1e-6);
    const material = (m: THREE.Mesh) => m.material as THREE.MeshBasicMaterial;
    expect(one!.parent!.visible).toBe(true);
    expect(b1!.parent!.visible).toBe(false);
    expect(material(one!).blending).toBe(THREE.NormalBlending);
    expect(material(one!).depthTest).toBe(false);
    expect(material(b1!).depthTest).toBe(true);
    expect(one!.renderOrder).toBeGreaterThan(b1!.renderOrder);
  });

  it("removes itself and frees everything it made", () => {
    stubCanvas();
    const scene = new THREE.Scene();
    const view = mountStoreAccess(scene, ACCESS, 0, "ja");
    const made = new Set<{ dispose(): void }>();
    scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.geometry && !(o instanceof THREE.Sprite)) made.add(m.geometry);
      for (const mat of m.material ? [m.material].flat() : []) {
        made.add(mat);
        const map = (mat as THREE.MeshBasicMaterial).map;
        if (map) made.add(map);
      }
    });
    const spies = [...made].map(item => vi.spyOn(item, "dispose"));
    view.dispose();
    expect(scene.children).toHaveLength(0);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    view.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
