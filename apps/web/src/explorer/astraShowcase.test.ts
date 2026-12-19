import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import ikebukuroGraph from "../../../../stations/ikebukuro/gteki/graph.json";
import ikebukuroPois from "../../../../stations/ikebukuro/gteki/pois.json";
import ikebukuroManifest from "../../../../stations/ikebukuro/gteki/station.json";
import ikebukuroTenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { buildDepatoInterior } from "../../../../stations/ikebukuro/scene/depato/interior.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "../../../../stations/ikebukuro/scene/depato/pilot.ts";
import { buildTobuInterior } from "../../../../stations/ikebukuro/scene/depato/tobu-interior.ts";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { depatoPreviewBundle, layouts } from "../../../../stations/shinjuku/scene/depato.ts";
import { dressDepato } from "./astraDepato.ts";
import { SHOWCASE_CODES, VELVET_DECK, jewelShowcases, showcaseKind, type Showcase } from "./astraShowcase.ts";

const stubDocument = () => vi.stubGlobal("document", {
  fonts: { load: async () => [] },
  createElement: () => ({ width: 1, height: 1, getContext: () => ({
    font: "", measureText: (v: string) => ({ width: v.length * 20 }), fillRect() {}, fillText() {},
  }) }),
});
afterEach(() => vi.unstubAllGlobals());

type Interior = ReturnType<typeof buildTobuInterior>;
/** Loads one floor of a built interior around a standing point, as the explorer and the atlas room do. */
function load(interior: Interior, at: THREE.Vector3) {
  const camera = new THREE.PerspectiveCamera(55, 390 / 844, 0.05, 120);
  camera.position.copy(at).y += 1.35;
  camera.updateMatrixWorld();
  interior.setAvatar(at);
  interior.update(camera);
  const station = new THREE.Group().add(interior.root);
  station.updateMatrixWorld(true);
  return station;
}
const levelOf = (interior: Interior, level: string) =>
  (interior.root.userData.astraDepato.levels as Array<{ level: string; y: number; categories: Array<string | null> }>).find(l => l.level === level)!;
const displayOf = (interior: Interior, level: string) => interior.root.getObjectByName(`retail-display-${level}`) as THREE.InstancedMesh;
const unitBox = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
const champagne = new THREE.Color(0xb39b76);
const tobuFloor = () => {
  const station = parseStationFiles(ikebukuroManifest, ikebukuroGraph, ikebukuroPois, ikebukuroTenants);
  if (!station.ok) throw new Error("Ikebukuro station files failed validation");
  const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "tobu-ikebukuro")!;
  const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
  const interior = buildTobuInterior(ctx, plan);
  const door = plan.input.entrances.find(e => e.level === "1F")!;
  const inward = new THREE.Vector3(door.inward![0], 0, door.inward![1]);
  const station3d = load(interior, new THREE.Vector3(door.point[0], plan.height("1F"), door.point[1]).addScaledVector(inward, 2));
  return { plan, interior, station3d, tenants: plan.input.store.floors.find(f => f.level === "1F")!.tenants };
};

/** Every piece stays inside its case: a vitrine's 1.18 m body footprint (front posts 0.608 m out) up to its 0.953 m frame top, contents under the 0.927 m glass line. */
function expectInsideCases(pieces: Array<[THREE.Matrix4, THREE.Color]>, cases: Showcase[], y: number) {
  for (const [matrix, color] of pieces) {
    const box = unitBox.clone().applyMatrix4(matrix), centre = box.getCenter(new THREE.Vector3());
    const owner = cases.find(c => Math.abs(centre.x - c.x) < 0.62 && Math.abs(centre.z - c.z) < c.length / 2 + 0.02)!;
    expect(owner, `piece at ${centre.toArray()} has no case`).toBeDefined();
    expect(Math.max(Math.abs(box.min.z - owner.z), Math.abs(box.max.z - owner.z))).toBeLessThanOrEqual(owner.length / 2 + 1e-6);
    if (owner.form === "vitrine") {
      expect(Math.max(Math.abs(box.min.x - owner.x), Math.abs(box.max.x - owner.x))).toBeLessThanOrEqual(0.608 + 1e-6);
      expect(box.min.y - y).toBeGreaterThanOrEqual(0.5275 - 1e-6);
      expect(box.max.y - y).toBeLessThanOrEqual(0.953 + 1e-6);
      const frame = color.equals(champagne) || Math.max(color.r, color.g, color.b) > 1.01;
      if (!frame) expect(box.max.y - y, "contents clear the glass line").toBeLessThanOrEqual(0.927 + 1e-6);
    } else {
      expect(Math.max(Math.abs(box.min.x - owner.x), Math.abs(box.max.x - owner.x))).toBeLessThanOrEqual(0.47 + 1e-6);
      expect(box.min.y - y).toBeGreaterThanOrEqual(0.88 - 1e-6);
      expect(box.max.y - y).toBeLessThanOrEqual(1.2);
    }
  }
}

it("classifies listings by their own directory category", () => {
  expect(showcaseKind("アクセサリー")).toBe("jewel");
  expect(showcaseKind("洋品雑貨 / アクセサリー")).toBe("jewel");
  expect(showcaseKind("時計")).toBe("watch");
  expect(showcaseKind("時計・宝飾")).toBe("jewel");
  expect(showcaseKind("ジュエリー・時計")).toBe("jewel");
  for (const other of ["洋品雑貨", "キャラクター雑貨 / 衣料 / おもちゃ", "生花 / プリザーブドフラワー", "ウイッグ", "イベントスペース", "スマホケース / テックアクセサリー", "", null]) {
    expect(showcaseKind(other)).toBeNull();
  }
});

// The real Tobu 1F arrival (tobu-arrival.ts bays from the sourced directory): STAR JEWELRY and the other 21 listings
// filed under アクセサリー get dressed vitrines; the 11 other listings in the accessories wing keep their stock case.
it("dresses every Tobu 1F jewellery vitrine within the phone budget and leaves the other cases alone", () => {
  stubDocument();
  const { interior, station3d, tenants, plan } = tobuFloor();
  try {
    const display = displayOf(interior, "1F"), level = levelOf(interior, "1F"), y = plan.height("1F");
    const phone = jewelShowcases(display, interior.root, level, false), hq = jewelShowcases(display, interior.root, level, true);
    const expected = tenants.flatMap((t, i) => showcaseKind(t.category) ? [i] : []);
    expect(expected).toHaveLength(22);
    expect(expected).toContain(tenants.findIndex(t => t.en === "STAR JEWELRY"));
    expect(phone.cases.map(c => c.listing).sort((a, b) => a - b)).toEqual(expected);
    for (const c of phone.cases) {
      expect(c).toMatchObject({ kind: "jewel", form: "vitrine" });
      expect(c.length).toBeCloseTo(4 - 0.16 - 0.5, 5);
    }
    // Budget-neutral on the phone: 33 stock boxes out, 33 authored pieces in, per vitrine.
    expect(phone.skip.size).toBe(22 * 33);
    expect(phone.pieces.length).toBe(phone.skip.size);
    expect(hq.skip).toEqual(phone.skip);
    // Desktop: 43 pieces per vitrine (gold hairlines, a second stud pair, a bangle tray), 10 over the stock 33.
    expect(hq.pieces.length).toBe(22 * 43);
    expectInsideCases(phone.pieces, phone.cases, y);
    expectInsideCases(hq.pieces, hq.cases, y);
    // Deterministic between passes (no per-frame or random placement).
    expect(jewelShowcases(display, interior.root, level, false).pieces.map(([m]) => m.elements.join())).toEqual(phone.pieces.map(([m]) => m.elements.join()));

    // No stock colour on the floor is close enough to a showcase code for the finish to mistake it.
    const c = new THREE.Color(), codes = SHOWCASE_CODES.map(h => new THREE.Color(h));
    const dist = (a: THREE.Color, b: THREE.Color) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
    for (let i = 0; i < display.count; i++) {
      display.getColorAt(i, c);
      for (const code of codes) expect(dist(c, code)).toBeGreaterThan(0.01);
    }
    for (let a = 0; a < codes.length; a++) for (let b = a + 1; b < codes.length; b++) expect(dist(codes[a]!, codes[b]!)).toBeGreaterThan(0.01);

    // Through the real dresser: the toy cubes (tobu-arrival.ts jewellery tones) are gone, the non-jewel cases keep
    // their stock dark pads (9 per case), and every showcase-coded instance stands in a jewellery case.
    // Instance colours read back as Float32 linear values: within 1e-4 of their hex (adjacent 8-bit tones are ≥ 3e-4
    // apart in linear), never bit-equal to a double-precision Color.
    const dark = new THREE.Color("#26252b"), toy = ["#dcd8d0", "#c8a867", "#efe8dc"].map(h => new THREE.Color(h));
    const same = (a: THREE.Color, b: THREE.Color) => dist(a, b) < 1e-4;
    const count = (mesh: THREE.InstancedMesh, test: (c: THREE.Color) => boolean) => {
      let k = 0;
      for (let i = 0; i < mesh.count; i++) { mesh.getColorAt(i, c); if (test(c)) k++; }
      return k;
    };
    // The 1–5番地 wing is 33 accessories vitrines (22 アクセサリー + 11 others); the four 9–11番地 listings are 婦人服 boutiques.
    const wing = tenants.filter(t => !/婦人服|紳士服/u.test(t.category ?? ""));
    expect(wing).toHaveLength(33);
    const builderDark = count(display, x => same(x, dark));
    expect(builderDark).toBe(wing.length * 9);
    expect(count(display, x => toy.some(t => same(t, x)))).toBeGreaterThan(0);
    const restore = dressDepato(station3d, false)!;
    const twin = interior.root.getObjectByName("astra-depato-display-1F") as THREE.InstancedMesh;
    expect(count(twin, x => toy.some(t => same(t, x)))).toBe(0);
    expect(count(twin, x => same(x, dark))).toBe(builderDark - 22 * 9);
    expect(count(twin, x => same(x, dark))).toBe(11 * 9);
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    let coded = 0;
    for (let i = 0; i < twin.count; i++) {
      twin.getColorAt(i, c);
      if (!codes.some(code => dist(code, c) < 1e-4)) continue;
      coded++;
      twin.getMatrixAt(i, m); p.setFromMatrixPosition(m);
      expect(phone.cases.some(s => Math.abs(p.x - s.x) < 0.62 && Math.abs(p.z - s.z) < s.length / 2)).toBe(true);
    }
    expect(coded).toBeGreaterThan(22 * 20);
    // Colour management: an instance colour reads back as the authored sRGB hex.
    expect(codes.map(x => x.getHex())).toContain(VELVET_DECK[0]);
    expect((twin.material as THREE.ShaderMaterial).fragmentShader).toContain("gemNear");
    expect((twin.material as THREE.ShaderMaterial).transparent).toBe(false);
    restore();
    expect(display.visible).toBe(true);
  } finally {
    interior.dispose();
  }
});

// Shinjuku stores that share the builder's cases: Lumine 1's HIROB (時計) vitrine and Keio's Rolex (時計) island.
it.each([["lumine-1-shinjuku", "HIROB", "vitrine"], ["keio-shinjuku", "ロレックス ブティック", "island"]] as const)(
  "dresses %s 1F %s as a watch %s", (id, tenant, form) => {
    stubDocument();
    const plan = layouts.find(layout => layout.input.store.id === id)!;
    const ctx = { THREE, bundle: depatoPreviewBundle(loadShinjukuBundle().bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
    const interior = buildDepatoInterior(ctx, plan) as unknown as Interior;
    try {
      load(interior, new THREE.Vector3(plan.stair.x, plan.height("1F"), plan.stair.to + 2));
      const level = levelOf(interior, "1F"), listing = plan.input.store.floors.find(f => f.level === "1F")!.tenants.findIndex(t => t.ja === tenant || t.en === tenant);
      const display = displayOf(interior, "1F");
      const { cases, pieces, skip } = jewelShowcases(display, interior.root, level, false);
      expect(listing).toBeGreaterThanOrEqual(0);
      expect(cases.find(c => c.listing === listing)).toMatchObject({ kind: "watch", form });
      expect(cases.every(c => showcaseKind(level.categories[c.listing]) === c.kind)).toBe(true);
      expect(pieces.length).toBeLessThanOrEqual(skip.size);
      // Only a case's own fittings give way: no case body and no instance outside a dressed case is dropped.
      const m = new THREE.Matrix4(), p = new THREE.Vector3();
      for (const k of skip) {
        display.getMatrixAt(k, m); p.setFromMatrixPosition(m);
        expect(cases.some(c => Math.abs(p.x - c.x) <= 0.62 && Math.abs(p.z - c.z) <= c.length / 2 + 0.03), `dropped ${k}`).toBe(true);
        expect(p.y - plan.height("1F"), `dropped ${k}`).toBeGreaterThan(0.5);
      }
      expectInsideCases(pieces, cases, plan.height("1F"));
    } finally {
      interior.dispose();
    }
  });
