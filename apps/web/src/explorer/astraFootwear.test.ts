import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { buildDepatoInterior } from "../../../../stations/ikebukuro/scene/depato/interior.ts";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { depatoPreviewBundle, layouts } from "../../../../stations/shinjuku/scene/depato.ts";
import { dressDepato } from "./astraDepato.ts";
import { HEELS, SHOE_TRIANGLES, footwearIslands, footwearMaterial, isFootwear, shoeGeometry } from "./astraFootwear.ts";

afterEach(() => vi.unstubAllGlobals());
type Level = { level: string; y: number; categories: Array<string | null> };
type Interior = { root: THREE.Object3D; setAvatar(p: THREE.Vector3): void; update(c: THREE.Camera): void; dispose(): void };
const triangles = (root: THREE.Object3D) => {
  let t = 0, draws = 0;
  root.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    t += (o.geometry.index?.count ?? o.geometry.getAttribute("position").count) / 3 * (o instanceof THREE.InstancedMesh ? o.count : 1);
    draws++;
  });
  return { t, draws };
};

it("classifies footwear listings by their own directory category", () => {
  for (const yes of ["婦人靴", "婦人靴、ハンドバッグ", "婦人靴、紳士靴", "Women's shoes", "Women’s shoes", "Shoes／Bags"]) expect(isFootwear(yes), yes).toBe(true);
  for (const no of ["靴修理、傘修理、鞄修理、合カギ作成", "シューケア用品", "婦人服・洋品", "時計", "", null]) expect(isFootwear(no), String(no)).toBe(false);
});

it("authors a standing shoe whose heel morph keeps toe and heel on the deck", () => {
  const g = shoeGeometry(), pos = g.getAttribute("position"), lift = g.getAttribute("lift");
  expect(g.index!.count / 3).toBe(SHOE_TRIANGLES);
  g.computeBoundingBox();
  const size = g.boundingBox!.getSize(new THREE.Vector3());
  expect(size.x).toBeCloseTo(0.256, 3); // 0.25 m last with a 3 mm welt at each end
  expect(size.z).toBeCloseTo(0.088, 3); // 82 mm ball plus the welt
  for (const heel of HEELS) {
    const ys = Array.from({ length: pos.count }, (_, i) => pos.getY(i) + (heel - HEELS[1]) * lift.getX(i));
    expect(Math.min(...ys)).toBeCloseTo(0, 6);
    const grounded = ys.flatMap((y, i) => Math.abs(y) < 1e-6 ? [pos.getX(i) + 0.125] : []);
    expect(grounded.some((x) => x < 0.06), `heel ${heel} stands on its heel`).toBe(true);
    expect(grounded.some((x) => x > 0.15), `heel ${heel} stands on its forefoot`).toBe(true);
    expect(Math.max(...ys)).toBeLessThan(heel + 0.07);
  }
  g.dispose();
  const m = footwearMaterial();
  expect(m.side).toBe(THREE.DoubleSide);
  expect(m.transparent).toBe(false);
  expect(m.vertexShader).toContain("*lift");
  m.dispose();
});

// The real Keio 1F islands (depato.ts keioTreatments): 48 listings filed under 婦人靴 get sculpted shoes; ミスターミニット
// (靴修理, stocked as shoes by the builder's /靴/ rule) keeps its stock boxes; no other island or fixture is touched.
it("dresses every Keio 1F women's shoe island in one extra draw and releases it", () => {
  vi.stubGlobal("document", {
    fonts: { load: async () => [] },
    createElement: () => ({ width: 1, height: 1, getContext: () => ({
      font: "", measureText: (v: string) => ({ width: v.length * 20 }), fillRect() {}, fillText() {},
    }) }),
  });
  const plan = layouts.find((l) => l.input.store.id === "keio-shinjuku")!;
  const ctx = { THREE, bundle: depatoPreviewBundle(loadShinjukuBundle().bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const interior = buildDepatoInterior(ctx, plan) as unknown as Interior;
  try {
    const at = new THREE.Vector3(plan.stair.x, plan.height("1F"), plan.stair.to + 2);
    const camera = new THREE.PerspectiveCamera(55, 390 / 844, 0.05, 120);
    camera.position.copy(at).y += 1.35;
    camera.updateMatrixWorld();
    interior.setAvatar(at);
    interior.update(camera);
    const station = new THREE.Group().add(interior.root);
    station.updateMatrixWorld(true);
    const level = (interior.root.userData.astraDepato.levels as Level[]).find((l) => l.level === "1F")!, y = level.y;
    const display = interior.root.getObjectByName("retail-display-1F") as THREE.InstancedMesh;
    const tenants = plan.input.store.floors.find((f) => f.level === "1F")!.tenants;
    const expected = level.categories.flatMap((c, i) => isFootwear(c) ? [i] : []);
    expect(expected).toHaveLength(48);
    expect(level.categories.flatMap((c, i) => /靴/u.test(c ?? "") && !isFootwear(c) ? [tenants[i]!.ja] : [])).toEqual(["ミスターミニット"]);

    const phone = footwearIslands(display, interior.root, level, false), hq = footwearIslands(display, interior.root, level, true);
    expect(phone.islands.map((c) => c.listing).sort((a, b) => a - b)).toEqual(expected);
    expect(phone.skip.size).toBe(48 * 9);
    expect(hq.skip).toEqual(phone.skip);
    expect(phone.shoes).toHaveLength(48 * 2);
    expect(hq.shoes).toHaveLength(48 * 4);
    // Only the builder's stock shoe boxes are dropped.
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const stockSizes = [[0.42, 0.11, 0.21], [0.18, 0.13, 0.2], [0.27, 0.13, 0.16]].map(([a, b, c]) => new THREE.Vector3(a, b, c));
    for (const k of phone.skip) {
      display.getMatrixAt(k, m); m.decompose(p, q, s);
      expect(stockSizes.some((v) => v.distanceTo(s) < 1e-3), `dropped ${k}`).toBe(true);
    }
    const slabs = (mesh: THREE.InstancedMesh) => {
      let n = 0;
      for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); m.decompose(p, q, s); if (s.distanceTo(stockSizes[0]!) < 1e-3) n++; }
      return n;
    };
    expect(slabs(display)).toBe(49 * 3);

    // Every shoe stands on its island's deck or riser, inside the posts, clear of the other tier.
    const g0 = shoeGeometry();
    g0.computeBoundingBox();
    const box = g0.boundingBox!;
    g0.dispose();
    for (const shoe of [...phone.shoes, ...hq.shoes]) {
      p.setFromMatrixPosition(shoe.matrix);
      const island = phone.islands.find((c) => Math.abs(p.x - c.x) < 0.52 && Math.abs(p.z - c.z) < c.span / 2)!;
      expect(island).toBeDefined();
      const top = p.y - y, deck = Math.abs(top - 0.88) < 1e-4;
      expect(deck || Math.abs(top - 1.03) < 1e-4, `tier ${top}`).toBe(true);
      const world = box.clone().applyMatrix4(shoe.matrix);
      const u = [world.min.x, world.max.x].map((x) => (x - island.x) * island.facing);
      expect(Math.min(...u)).toBeGreaterThanOrEqual(deck ? 0.07 : -0.47);
      expect(Math.max(...u)).toBeLessThanOrEqual(deck ? 0.54 : 0.07);
      expect(Math.max(Math.abs(world.min.z - island.z), Math.abs(world.max.z - island.z))).toBeLessThanOrEqual(island.span / 2 - 0.1225);
    }
    // Deterministic between passes.
    expect(footwearIslands(display, interior.root, level, false).shoes.map((x) => x.matrix.elements.join())).toEqual(phone.shoes.map((x) => x.matrix.elements.join()));

    // Through the real dresser on the phone: one 96-shoe draw, the stock slabs gone except ミスターミニット's.
    const before = triangles(interior.root);
    const restore = dressDepato(station, false)!;
    const twin = interior.root.getObjectByName("astra-depato-display-1F") as THREE.InstancedMesh;
    const shoes = interior.root.getObjectByName("astra-depato-footwear-1F") as THREE.InstancedMesh;
    expect(shoes.count).toBe(48 * 2);
    expect(slabs(twin)).toBe(3);
    expect(shoes.geometry.index!.count / 3).toBe(SHOE_TRIANGLES);
    expect((shoes.material as THREE.ShaderMaterial).name).toBe("astra-depato-footwear");
    const after = triangles(interior.root);
    console.info(`Keio 1F footwear (phone): ${before.t} → ${after.t} triangles, ${before.draws} → ${after.draws} draws`);
    const disposed: string[] = [];
    shoes.geometry.addEventListener("dispose", () => disposed.push("geometry"));
    (shoes.material as THREE.Material).addEventListener("dispose", () => disposed.push("material"));
    restore();
    expect(interior.root.getObjectByName("astra-depato-footwear-1F")).toBeUndefined();
    expect(display.visible).toBe(true);
    expect(disposed.sort()).toEqual(["geometry", "material"]);
    expect(triangles(interior.root)).toEqual(before);
  } finally {
    interior.dispose();
  }
});
