import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { AtlasStore } from "./storeAtlas.ts";
import { mountStoreAtlas, STORE_ATLAS_RENDER_ORDER } from "./storeAtlasView.ts";

const t = (s: string) => ({ ja: s, en: s });
const rect = (x0: number, z0: number, x1: number, z1: number) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as const;

// Two stores; the first steps back above 2F (smaller plate), the second sits far away.
const STORES: AtlasStore[] = [
  {
    id: "a", poiId: "poi:a", name: t("A"), exitPoiId: null,
    floors: [
      { level: "B1", label: t("B1"), elevation: -6.25, footprint: rect(0, 0, 40, 30), tenants: [] },
      { level: "1F", label: t("1F"), elevation: 0.5, footprint: rect(0, 0, 40, 30), tenants: [] },
      { level: "2F", label: t("2F"), elevation: 5.1, footprint: rect(0, 0, 40, 30), tenants: [] },
      { level: "3F", label: t("3F"), elevation: 9.7, footprint: rect(5, 5, 35, 25), tenants: [] },
    ],
  },
  {
    id: "b", poiId: "poi:b", name: t("B"), exitPoiId: null,
    floors: [{ level: "1F", label: t("1F"), elevation: 0, footprint: rect(200, 200, 220, 230), tenants: [] }],
  },
];

const ys = (o: THREE.Object3D): number[] => {
  const a = ((o as THREE.Mesh).geometry.getAttribute("position") as THREE.BufferAttribute).array;
  const out: number[] = [];
  for (let i = 1; i < a.length; i += 3) out.push(a[i]!);
  return out;
};
const named = (scene: THREE.Scene, name: string) => scene.getObjectByName(name) as THREE.Mesh;
const fround = Math.fround;

describe("store atlas view", () => {
  it("frames the selected store's full height, identically for every level, and never the other store", () => {
    const scene = new THREE.Scene();
    const view = mountStoreAtlas(scene, STORES);
    const boxes = ["B1", "1F", "2F", "3F"].map((l) => view.select("a", l));
    for (const b of boxes) expect(b.equals(boxes[0]!)).toBe(true);
    const b = boxes[0]!;
    expect([b.min.x, b.min.y, b.min.z]).toEqual([0, -6.25, 0]);
    // Top floor plus one storey of head room (the 2F→3F gap).
    expect([b.max.x, b.max.z]).toEqual([40, 30]);
    expect(b.max.y).toBeCloseTo(9.7 + 4.6, 9);
    // A caller mutating the returned box does not leak into the next selection.
    b.expandByScalar(100);
    expect(view.select("a", "1F").max.x).toBe(40);
    const single = view.select("b", "1F");
    expect([single.min.y, single.max.y, single.max.x]).toEqual([0, 4, 220]);
  });

  it("puts the chosen slab's top and its tick at the exact authored elevation and keeps the lower structure below it", () => {
    const scene = new THREE.Scene();
    const view = mountStoreAtlas(scene, STORES);
    view.select("a", "2F");
    const slab = named(scene, "store-atlas-slab");
    const top = Math.max(...ys(slab));
    expect(top).toBe(fround(5.1));
    // Glass edge loop lies on the slab surface; the slab hangs below it, never above.
    const edges = ys(named(scene, "store-atlas-edges"));
    expect(Math.max(...edges)).toBe(fround(5.1));
    expect(edges.filter((y) => y === fround(5.1)).length).toBeGreaterThanOrEqual(8);
    // Lower accent: B1 → 2F only, nothing from 3F.
    const lower = ys(named(scene, "store-atlas-lower"));
    expect(Math.max(...lower)).toBe(fround(5.1));
    expect(Math.min(...lower)).toBe(fround(-6.25));
    // Spine spans B1..3F and has tick bars centred on every real level.
    const spine = ys(named(scene, "store-atlas-spine"));
    expect(Math.min(...spine)).toBeLessThan(-6.25);
    expect(Math.max(...spine)).toBeGreaterThan(9.7);
    expect(Math.max(...spine)).toBeLessThan(9.7 + 1);

    view.select("a", "B1");
    expect(Math.max(...ys(slab))).toBe(fround(-6.25));
    expect(Math.max(...ys(named(scene, "store-atlas-lower")))).toBe(fround(-6.25));
  });

  it("draws every store's every floor as context wires at their real elevations", () => {
    const scene = new THREE.Scene();
    mountStoreAtlas(scene, STORES);
    const context = new Set(ys(named(scene, "store-atlas-context")));
    expect([...context].sort((a, b) => a - b)).toEqual([-6.25, 0, 0.5, 5.1, 9.7].map(fround));
    // Before a selection only the context is drawn.
    for (const n of ["store-atlas-lower", "store-atlas-slab", "store-atlas-edges", "store-atlas-spine", "store-atlas-badge"]) expect(named(scene, n).visible).toBe(false);
  });

  it("stays a handful of non-pickable, transparent, always-on-top batches above the station and route", () => {
    const scene = new THREE.Scene();
    const view = mountStoreAtlas(scene, STORES);
    view.select("a", "1F");
    const root = scene.getObjectByName("store-atlas")!;
    const draws = root.children.filter((o) => (o as THREE.Mesh).geometry);
    expect(draws.length).toBe(6);
    for (const o of draws) {
      const m = (o as THREE.Mesh).material as THREE.Material;
      expect(m.transparent).toBe(true);
      expect(m.depthWrite).toBe(false);
      expect(m.depthTest).toBe(false);
      expect(o.renderOrder).toBeGreaterThanOrEqual(STORE_ATLAS_RENDER_ORDER);
      expect(o.renderOrder).toBeGreaterThan(21);
    }
    const ray = new THREE.Raycaster(new THREE.Vector3(20, 50, 15), new THREE.Vector3(0, -1, 0));
    ray.params.Line = { threshold: 10 };
    expect(ray.intersectObject(scene, true)).toEqual([]);
    expect(scene.children.filter((o) => (o as THREE.Light).isLight)).toEqual([]);
  });

  it("skips override-material passes (GTAO normals) and restores the draw range afterwards", () => {
    const scene = new THREE.Scene();
    const view = mountStoreAtlas(scene, STORES);
    view.select("a", "1F");
    const slab = named(scene, "store-atlas-slab");
    const renderer = {} as THREE.WebGLRenderer;
    const camera = new THREE.PerspectiveCamera();
    scene.overrideMaterial = new THREE.MeshNormalMaterial();
    slab.onBeforeRender(renderer, scene, camera, slab.geometry, slab.material as THREE.Material, null as unknown as THREE.Group);
    expect(slab.geometry.drawRange.count).toBe(0);
    slab.onAfterRender(renderer, scene, camera, slab.geometry, slab.material as THREE.Material, null as unknown as THREE.Group);
    expect(slab.geometry.drawRange.count).toBe(Infinity);
    scene.overrideMaterial = null;
    slab.onBeforeRender(renderer, scene, camera, slab.geometry, slab.material as THREE.Material, null as unknown as THREE.Group);
    expect(slab.geometry.drawRange.count).toBe(Infinity);
  });

  it("rejects an unknown store or level", () => {
    const view = mountStoreAtlas(new THREE.Scene(), STORES);
    expect(() => view.select("zz", "1F")).toThrow();
    expect(() => view.select("b", "B1")).toThrow();
  });

  it("disposes every geometry it built (including replaced ones) and every material, and leaves the scene as found", () => {
    const scene = new THREE.Scene();
    const other = new THREE.Group();
    scene.add(other);
    const visible = scene.visible;
    const view = mountStoreAtlas(scene, STORES);
    const root = scene.getObjectByName("store-atlas")!;
    const disposed = new Set<unknown>();
    const watch = () => {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.geometry) return;
        m.geometry.addEventListener("dispose", () => disposed.add(m.geometry));
        (m.material as THREE.Material).addEventListener("dispose", () => disposed.add(m.material));
      });
    };
    watch();
    const before = root.children.map((o) => (o as THREE.Mesh).geometry);
    view.select("a", "3F");
    // Replaced placeholder geometries were released on select.
    for (const g of before.slice(1)) expect(disposed.has(g)).toBe(true);
    watch();
    const live = root.children.flatMap((o) => [(o as THREE.Mesh).geometry, (o as THREE.Mesh).material]);
    view.dispose();
    for (const r of live) expect(disposed.has(r)).toBe(true);
    expect(scene.children.length).toBe(1);
    expect(scene.children[0]).toBe(other);
    expect(scene.visible).toBe(visible);
  });

  describe("selected-level badge and scale", () => {
    // A wide podium with a 15F tower standing in one corner: the building box's centre (50, 30) is off the tower.
    // Its 3F is L-shaped, so that floor's area centroid falls outside its own plate.
    const L = [[0, 0], [40, 0], [40, 10], [10, 10], [10, 40], [0, 40]] as const;
    const TOWER: AtlasStore = {
      id: "t", poiId: "poi:t", name: t("T"), exitPoiId: null,
      floors: [
        { level: "B1", label: t("地下1階"), elevation: -5, footprint: rect(0, 0, 100, 60), tenants: [] },
        { level: "1F", label: t("1階"), elevation: 0.4, footprint: rect(0, 0, 100, 60), tenants: [] },
        { level: "3F", label: t("3階"), elevation: 9, footprint: L, tenants: [] },
        { level: "15F", label: t("15階"), elevation: 62.5, footprint: rect(70, 0, 100, 20), tenants: [] },
      ],
    };
    const xzBox = (o: THREE.Object3D) => {
      const a = ((o as THREE.Mesh).geometry.getAttribute("position") as THREE.BufferAttribute).array;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < a.length; i += 3) { x0 = Math.min(x0, a[i]!); x1 = Math.max(x1, a[i]!); z0 = Math.min(z0, a[i + 2]!); z1 = Math.max(z1, a[i + 2]!); }
      return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
    };
    const anchorOf = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);

    type Ctx = { fillText: ReturnType<typeof vi.fn> };
    const stubCanvas = (): Ctx => {
      const fillText = vi.fn();
      const ctx = new Proxy({ fillText, measureText: (s: string) => ({ width: s.length * 30 }) } as Record<string | symbol, unknown>, {
        get: (target, key) => (key in target ? target[key] : () => {}),
        set: () => true,
      });
      const canvas = { width: 0, height: 0, getContext: () => ctx };
      vi.stubGlobal("document", { createElement: () => canvas });
      return { fillText };
    };
    afterEach(() => { vi.unstubAllGlobals(); });

    it("pins the scale and badge to an interior point of the chosen floor's own footprint, at its exact elevation", () => {
      const scene = new THREE.Scene();
      const view = mountStoreAtlas(scene, [TOWER]);
      const box = view.select("t", "15F");
      expect([box.min.x, box.max.x, box.max.z]).toEqual([0, 100, 60]);
      const spine = xzBox(named(scene, "store-atlas-spine"));
      const at = anchorOf(named(scene, "store-atlas-badge"));
      for (const p of [{ x: spine.cx, z: spine.cz }, at]) {
        expect(p.x).toBeGreaterThan(72);
        expect(p.x).toBeLessThan(98);
        expect(p.z).toBeGreaterThan(2);
        expect(p.z).toBeLessThan(18);
      }
      expect(at.y).toBe(62.5);
      expect(at.x).toBeCloseTo(spine.cx, 9);
      expect(at.z).toBeCloseTo(spine.cz, 9);

      view.select("t", "3F");
      const l = anchorOf(named(scene, "store-atlas-badge"));
      expect(l.y).toBe(9);
      // Inside the L (not in its missing quarter) and clear of its edges.
      expect(l.x >= 0 && l.x <= 40 && l.z >= 0 && l.z <= 40).toBe(true);
      expect(l.x > 10 && l.z > 10).toBe(false);
      const clearance = Math.min(...L.map(([ax, az], i) => {
        const [bx, bz] = L[(i + 1) % L.length]!;
        const tt = Math.max(0, Math.min(1, ((l.x - ax) * (bx - ax) + (l.z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
        return Math.hypot(l.x - (ax + tt * (bx - ax)), l.z - (az + tt * (bz - az)));
      }));
      // The L's arms are 10 m wide, so the most interior point is ~5 m from every edge.
      expect(clearance).toBeGreaterThan(3.5);
    });

    it("stays hidden without a 2D canvas, so the view runs headless", () => {
      const scene = new THREE.Scene();
      const view = mountStoreAtlas(scene, [TOWER]);
      expect(() => view.select("t", "15F")).not.toThrow();
      expect(named(scene, "store-atlas-badge").visible).toBe(false);
      expect((named(scene, "store-atlas-badge").material as THREE.MeshBasicMaterial).map).toBeNull();
    });

    it("prints only the level code, faces the camera at a fixed on-screen size, and frees its texture", () => {
      const { fillText } = stubCanvas();
      const scene = new THREE.Scene();
      const view = mountStoreAtlas(scene, [TOWER]);
      view.select("t", "15F");
      const badge = named(scene, "store-atlas-badge");
      const mat = badge.material as THREE.MeshBasicMaterial;
      expect(badge.visible).toBe(true);
      expect(fillText.mock.calls.map((c) => c[0])).toEqual(["15F"]);
      expect(mat.map).toBeInstanceOf(THREE.CanvasTexture);
      expect([mat.transparent, mat.depthTest, mat.depthWrite]).toEqual([true, false, false]);
      expect(badge.renderOrder).toBeGreaterThan(named(scene, "store-atlas-spine").renderOrder);
      const anchor = anchorOf(badge);

      // Same pixel size at any distance: the world scale grows linearly with depth.
      const renderer = { getSize: (v: THREE.Vector2) => v.set(800, 600) } as unknown as THREE.WebGLRenderer;
      const camera = new THREE.PerspectiveCamera(50, 800 / 600, 0.1, 5000);
      const draw = (d: number) => {
        camera.position.copy(anchor).add(new THREE.Vector3(0, d * 0.6, d * 0.8));
        camera.lookAt(anchor);
        camera.updateMatrixWorld(true);
        badge.onBeforeRender(renderer, scene, camera, badge.geometry, mat, null as unknown as THREE.Group);
        const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
        badge.matrixWorld.decompose(p, q, s);
        return { p, q, s };
      };
      const near = draw(100);
      const far = draw(300);
      expect(near.s.x).toBeCloseTo((2 * 100 * Math.tan(THREE.MathUtils.degToRad(25))) / 600, 6);
      expect(far.s.x / near.s.x).toBeCloseTo(3, 6);
      expect(far.p.distanceTo(anchor)).toBeLessThan(1e-4);
      expect(Math.abs(far.q.dot(camera.quaternion))).toBeCloseTo(1, 6);

      // Override passes skip it like every other atlas draw.
      scene.overrideMaterial = new THREE.MeshNormalMaterial();
      badge.onBeforeRender(renderer, scene, camera, badge.geometry, mat, null as unknown as THREE.Group);
      expect(badge.geometry.drawRange.count).toBe(0);
      badge.onAfterRender(renderer, scene, camera, badge.geometry, mat, null as unknown as THREE.Group);
      scene.overrideMaterial = null;

      const first = mat.map!;
      const freed = new Set<unknown>();
      first.addEventListener("dispose", () => freed.add(first));
      view.select("t", "B1");
      expect(fillText.mock.calls.at(-1)![0]).toBe("B1");
      expect(freed.has(first)).toBe(true);
      const second = mat.map!;
      second.addEventListener("dispose", () => freed.add(second));
      view.dispose();
      expect(freed.has(second)).toBe(true);
      expect(scene.getObjectByName("store-atlas-badge")).toBeUndefined();
    });

    it("moves only the pill off the mapped exit's label (below, then aside on a leader), keeps the pin and the text upright", () => {
      stubCanvas();
      const scene = new THREE.Scene();
      const view = mountStoreAtlas(scene, [TOWER]);
      view.select("t", "B1");
      const badge = named(scene, "store-atlas-badge");
      const mat = badge.material as THREE.MeshBasicMaterial;
      const anchor = anchorOf(badge);
      const renderer = { getSize: (v: THREE.Vector2) => v.set(800, 600) } as unknown as THREE.WebGLRenderer;
      const camera = new THREE.PerspectiveCamera(50, 800 / 600, 0.1, 5000);
      camera.position.copy(anchor).add(new THREE.Vector3(0, 60, 80));
      camera.lookAt(anchor);
      camera.updateMatrixWorld(true);
      // One CSS pixel at the anchor's depth (the camera looks straight at it, 100 m away).
      const px = (2 * 100 * Math.tan(THREE.MathUtils.degToRad(25))) / 600;
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      const draw = () => {
        badge.onBeforeRender(renderer, scene, camera, badge.geometry, mat, null as unknown as THREE.Group);
        const range = { ...badge.geometry.drawRange };
        badge.onAfterRender(renderer, scene, camera, badge.geometry, mat, null as unknown as THREE.Group);
        return range;
      };
      // Quad k (0 stem, 1 dot, 2 pill) of the placement drawn from `start`: its CSS-pixel box and its uv rows.
      const quad = (start: number, k: number) => {
        const pos = badge.geometry.getAttribute("position");
        const uv = badge.geometry.getAttribute("uv");
        const v = Array.from({ length: 6 }, (_, i) => start + 6 * k + i);
        const xs = v.map((i) => pos.getX(i)), ysq = v.map((i) => pos.getY(i));
        const top = v.filter((i) => pos.getY(i) === Math.max(...ysq)).map((i) => uv.getY(i));
        const bottom = v.filter((i) => pos.getY(i) === Math.min(...ysq)).map((i) => uv.getY(i));
        return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ysq), y1: Math.max(...ysq), upright: Math.min(...top) > Math.max(...bottom) };
      };
      const pinFixed = () => {
        expect(anchorOf(badge).distanceTo(anchor)).toBeLessThan(1e-4);
        const r = badge.geometry.drawRange.start;
        const dot = quad(r, 1);
        expect(dot.x0 + dot.x1).toBeCloseTo(0, 9);
        expect(dot.y0 + dot.y1).toBeCloseTo(0, 9);
      };

      // Nothing to avoid: the pill stands above the pin.
      expect(draw()).toEqual({ start: 0, count: 18 });
      expect(quad(0, 2).y0).toBeGreaterThan(0);
      expect(quad(0, 2).upright).toBe(true);

      // An exit label centred 40 px straight above the pin covers that pill: it hangs below instead.
      view.avoid({ at: anchor.clone().addScaledVector(up, 40 * px), w: 120, h: 26 });
      expect(draw().start).toBe(18);
      pinFixed();
      const below = quad(18, 2);
      expect(below.y1).toBeLessThan(-20);
      expect(below.upright).toBe(true);

      // A tall label over the pin and to its left: above and below are both covered, the pill goes right on a leader.
      view.avoid({ at: anchor.clone().addScaledVector(right, -32 * px), w: 60, h: 140 });
      expect(draw().start).toBe(36);
      pinFixed();
      const aside = quad(36, 2);
      expect(aside.x0).toBeGreaterThan(20);
      expect(aside.y0).toBeLessThan(0);
      expect(aside.y1).toBeGreaterThan(0);
      expect(aside.upright).toBe(true);
      const leader = quad(36, 0);
      expect([leader.x0, leader.x1]).toEqual([0, 22.5]);

      // A label far away, and then none: back above. A new level starts above too.
      view.avoid({ at: anchor.clone().addScaledVector(right, 300 * px), w: 60, h: 26 });
      expect(draw().start).toBe(0);
      view.avoid(null);
      expect(draw().start).toBe(0);
      view.avoid({ at: anchor.clone().addScaledVector(up, 40 * px), w: 120, h: 26 });
      view.select("t", "1F");
      expect(badge.geometry.drawRange.start).toBe(0);
      view.dispose();
    });
  });
});
