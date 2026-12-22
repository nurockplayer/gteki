import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SceneContext } from "@gteki/scene-api";
import type { DepatoLayout } from "./depato/layout.ts";
import { buildFountainPlaza } from "./sunshine-fountain-plaza.ts";

type Mesh = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
type Plaza = ReturnType<typeof buildFountainPlaza>;

/** A canvas whose 2D context accepts every call. */
function stubDocument() {
  const paint: unknown = new Proxy(() => {}, { get: () => paint, set: () => true, apply: () => paint });
  return { createElement: () => ({ width: 0, height: 0, getContext: () => paint }) };
}

// Sunshine plan metres turned 30° and scaled 1.25, so the root carries a real placement.
const turn = Math.PI / 6, planScale = 1.25, floorB1 = -19.4, floor1F = -14;
const point = (u: number, v: number) => [
  40 + planScale * (u * Math.cos(turn) - v * Math.sin(turn)),
  -60 + planScale * (u * Math.sin(turn) + v * Math.cos(turn)),
] as const;
const layout = { height: (level: string) => (level === "B1" ? floorB1 : floor1F) } as unknown as DepatoLayout;
const build = (quality: "high" | "low") => buildFountainPlaza({ THREE, quality } as unknown as SceneContext, point, layout);

const meshes = (plaza: Plaza) => plaza.root.children.filter((o): o is Mesh => (o as Mesh).isMesh === true);
const single = (mesh: Mesh) => mesh.material as THREE.MeshBasicMaterial;
/** What the renderer issues: one call per material group of a multi-material mesh, else one per object. */
function drawCalls(root: THREE.Object3D): number {
  let calls = 0;
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh && !(o as THREE.Points).isPoints) return;
    calls += Array.isArray(mesh.material) ? mesh.geometry.groups.length : 1;
  });
  return calls;
}
function bounds(mesh: Mesh): THREE.Box3 {
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox!;
}
const jetsOf = (plaza: Plaza) => meshes(plaza).filter((m) => !Array.isArray(m.material) && m.material.type === "ShaderMaterial" && m.material.transparent);
const isGlass = (m: Mesh) => !Array.isArray(m.material) && m.material.transparent && single(m).opacity === 0.18;

beforeEach(() => vi.stubGlobal("document", stubDocument()));
afterEach(() => vi.unstubAllGlobals());

describe.each(["high", "low"] as const)("Fountain Plaza, %s tier", (quality) => {
  it("draws in under 130 calls with nothing nested below the root", () => {
    const plaza = build(quality);
    expect(drawCalls(plaza.root)).toBeLessThan(130);
    expect(plaza.root.children.every((o) => o.children.length === 0)).toBe(true);
    plaza.dispose();
  });

  it("keeps the named landmarks as their own meshes at the authored places", () => {
    const plaza = build(quality);
    const named = (name: string) => plaza.root.getObjectByName(name) as Mesh;
    for (const name of [
      "fountain-plaza-B1-floor", "fountain-plaza-water", "fountain-plaza-stage", "fountain-plaza-basin-guard",
      "fountain-plaza-led", "fountain-plaza-entry-sign", "fountain-plaza-rear-escalators",
      "fountain-plaza-gallery-1F", "fountain-plaza-gallery-2F", "fountain-plaza-gallery-3F",
    ]) {
      expect(named(name)?.isMesh, name).toBe(true);
      expect(named(name).parent, name).toBe(plaza.root);
    }
    // Operator elevation, p. 17. The lower edge sits at 3.67 m above B1.
    expect(named("fountain-plaza-led").position.toArray()).toEqual([0, expect.closeTo(3.67 + 4.32 / 2, 6), expect.closeTo(10.473, 6)]);
    expect(named("fountain-plaza-entry-sign").position.toArray()).toEqual([0, 2.93, expect.closeTo(-16.1, 6)]);
    expect(named("fountain-plaza-basin-guard").position.toArray()).toEqual([0, expect.closeTo(1.26, 6), 4.8]);
    expect((named("fountain-plaza-led").geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: expect.closeTo(15.36, 6), height: expect.closeTo(4.32, 6) });
    expect(named("fountain-plaza-stage").material).toHaveLength(2);
    expect(plaza.walkable[0]).toBe(named("fountain-plaza-B1-floor"));
    expect(plaza.walkable[1]).toBe(named("fountain-plaza-stage"));
    expect(plaza.colliders).toContain(named("fountain-plaza-basin-guard"));
    plaza.dispose();
  });

  it("hands the host the same walk surfaces, colliders and camera blockers, each still drawn with its own material", () => {
    const plaza = build(quality);
    expect(plaza.walkable).toHaveLength(6);
    expect(plaza.colliders).toHaveLength(34);
    const listed = [...plaza.walkable, ...plaza.colliders, ...plaza.cameraBlockers] as Mesh[];
    for (const mesh of listed) {
      expect(mesh.isMesh).toBe(true);
      expect(mesh.parent).toBe(plaza.root);
      expect(mesh.visible).toBe(true);
      for (const material of [mesh.material].flat()) {
        expect(material.visible).toBe(true);
        expect(material.side).toBe(THREE.DoubleSide);
      }
    }
    // A gallery slab, then its 62 glass rail panes as one blocker, for each of the three levels.
    expect(plaza.cameraBlockers.map((o) => o.name)).toEqual([1, 2, 3].flatMap((n) => [`fountain-plaza-gallery-${n}F`, `fountain-plaza-well-rail-${n}F`]));
    for (const [i, y] of [5, 9.15, 13.25].entries()) {
      const panes = plaza.cameraBlockers[i * 2 + 1] as Mesh;
      expect(isGlass(panes)).toBe(true);
      expect(panes.geometry.getAttribute("position").count).toBe(62 * 36);
      const box = bounds(panes);
      expect(box.min.x).toBeCloseTo(-9.6, 1);
      expect(box.max.x).toBeCloseTo(12.4, 1);
      expect(box.min.y).toBeCloseTo(y + 0.03, 5);
      expect(box.max.y).toBeCloseTo(y + 1.09, 5);
      expect(box.min.z).toBeCloseTo(-14, 1);
      expect(box.max.z).toBeCloseTo(26, 1);
    }
    plaza.dispose();
  });

  it("bakes the batches into root space, so only the root places the plaza in the station", () => {
    const plaza = build(quality);
    const [x, z] = point(14, 120);
    expect(plaza.root.position.toArray()).toEqual([x, floorB1, z]);
    expect(plaza.root.scale.toArray()).toEqual([expect.closeTo(-planScale, 9), 1, expect.closeTo(planScale, 9)]);
    const solids = plaza.root.getObjectByName("fountain-plaza-solids") as Mesh;
    const batches = [solids, ...plaza.cameraBlockers.filter((_, i) => i % 2 === 1) as Mesh[]];
    for (const batch of batches) {
      batch.updateMatrix();
      expect(batch.matrix.equals(new THREE.Matrix4())).toBe(true);
    }
    // Storefront counters stand on B1 and the roof mullions hang under the 15 m glazing.
    const box = bounds(solids);
    expect(box.min.y).toBeCloseTo(0, 5);
    expect(box.max.y).toBeCloseTo(15.02, 5);
    expect(box.min.x).toBeGreaterThan(-13.6);
    expect(box.max.x).toBeLessThan(13.6);
    expect(box.min.z).toBeCloseTo(-24, 5);
    expect(box.max.z).toBeLessThan(27);
    for (const mesh of meshes(plaza)) {
      if (plaza.walkable.includes(mesh) || plaza.colliders.includes(mesh)) continue;
      const position = mesh.geometry.getAttribute("position");
      for (let i = 0; i < position.count; i += 97) expect(Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i))).toBe(true);
    }
    plaza.root.updateMatrixWorld(true);
    expect(plaza.occupies(plaza.root.localToWorld(new THREE.Vector3(0, 1, 0)))).toBe(true);
    expect(plaza.occupies(plaza.root.localToWorld(new THREE.Vector3(0, 1, 27)))).toBe(false);
    plaza.dispose();
  });

  it("colours the merged plain solids per vertex with the authored material colours", () => {
    const plaza = build(quality);
    const solids = plaza.root.getObjectByName("fountain-plaza-solids") as Mesh;
    const material = single(solids), color = solids.geometry.getAttribute("color");
    expect(material.vertexColors).toBe(true);
    expect(material.color.getHex()).toBe(0xffffff);
    expect(material.map).toBeNull();
    expect(material.transparent).toBe(false);
    expect(color.count).toBe(solids.geometry.getAttribute("position").count);
    const seen = new Set<number>(), probe = new THREE.Color();
    for (let i = 0; i < color.count; i++) seen.add(probe.setRGB(color.getX(i), color.getY(i), color.getZ(i)).getHex());
    // trim, fascia, guard cap, warm light, LED backing, mullion, truss, display, shop frame, shop floor, reveal, arcade trim
    for (const hex of [0x797e7d, 0xfaf9f3, 0xf6ffff, 0xfff3d4, 0x202b35, 0x7d8b8b, 0xc7cecb, 0x9a5d3b, 0x494039, 0xf1cf9c, 0x654d3d, 0xad8a67]) {
      expect(seen.has(hex), hex.toString(16)).toBe(true);
    }
    // No plain single-colour part is left drawing on its own unless the host collides with it.
    const strays = meshes(plaza).filter((m) => m !== solids && !Array.isArray(m.material) && m.material.type === "MeshBasicMaterial"
      && !m.material.transparent && !single(m).map && !single(m).vertexColors && !(m as unknown as THREE.InstancedMesh).isInstancedMesh
      && !plaza.colliders.includes(m) && !plaza.walkable.includes(m));
    expect(strays).toEqual([]);
    plaza.dispose();
  });

  it("leaves the jets, spray and basin glass sorting per object and draws the gallery glass before them", () => {
    const plaza = build(quality);
    const jets = jetsOf(plaza);
    expect(jets).toHaveLength(9);
    expect(new Set(jets.map((jet) => jet.material)).size).toBe(1);
    expect(plaza.root.children.filter((o) => (o as THREE.Points).isPoints)).toHaveLength(1);
    const strips = meshes(plaza).filter((m) => isGlass(m) && (m.geometry as THREE.BoxGeometry).parameters?.height === 0.15);
    expect(strips).toHaveLength(33);
    const early = meshes(plaza).filter((m) => m.renderOrder !== 0);
    expect(early).toHaveLength(4);
    for (const mesh of early) {
      expect(mesh.renderOrder).toBe(-1);
      expect(single(mesh).transparent).toBe(true);
      expect(single(mesh).depthWrite).toBe(false);
      // Above the first gallery floor, where the B1 camera never has glass between it and the water.
      expect(bounds(mesh).min.y).toBeGreaterThan(4.999);
    }
    for (const mesh of [...jets, ...strips, plaza.root.getObjectByName("fountain-plaza-basin-guard")!]) expect(mesh.renderOrder).toBe(0);
    plaza.dispose();
  });

  it("keeps the three high plumes and their side fans inside the pool and under the truss", () => {
    const plaza = build(quality);
    const jets = jetsOf(plaza);
    const limits = jets.map(jet => bounds(jet).clone().translate(new THREE.Vector3(jet.position.x, 0, jet.position.z)));
    for (const box of limits) {
      // Inner curved coping, including the end nozzles in the narrow part.
      const x = Math.max(Math.abs(box.min.x), Math.abs(box.max.x));
      expect(box.min.z).toBeGreaterThan(9.78 - 4.5 * (1 - (x / 7.1) ** 2) ** 0.35);
      expect(box.max.z).toBeLessThan(9.78);
    }
    const peak = jets.map(() => 0);
    for (let frame = 0; frame < 60; frame++) {
      plaza.update(0.1, frame / 10);
      jets.forEach((jet, i) => {
        const box = limits[i]!;
        peak[i] = Math.max(peak[i]!, jet.position.y + jet.scale.y * box.max.y);
        expect(jet.position.y + jet.scale.y * box.min.y).toBeGreaterThan(0.79);
      });
    }
    expect(peak.filter(y => y > 9.15)).toHaveLength(3);
    expect(Math.max(...peak)).toBeLessThan(14.2);
    plaza.dispose();
  });

  it("animates the jets, the spray and the shader clock", () => {
    const plaza = build(quality);
    const jets = jetsOf(plaza);
    const spray = plaza.root.children.find((o) => (o as THREE.Points).isPoints) as THREE.Points;
    const drops = spray.geometry.getAttribute("position") as THREE.BufferAttribute;
    expect(drops.count).toBe(9 * 52);
    const version = drops.version, elapsed = 1.3;
    plaza.update(0.016, elapsed);
    for (const [i, [a, d, height]] of ([[-6.05, 7.8, 1.55], [-4.55, 7.5, 2.50], [-3.05, 7.1, 10.2]] as const).entries()) {
      const h = height * (0.87 + 0.13 * Math.sin(elapsed * (2.1 + i % 3 * 0.32) + i * 1.7));
      expect(jets[i]!.scale.y).toBeCloseTo(h, 9);
      expect(jets[i]!.position.toArray()).toEqual([a, expect.closeTo(0.82 + h / 2, 9), d]);
    }
    expect((jets[0]!.material as THREE.ShaderMaterial).uniforms.time!.value).toBe(elapsed);
    expect((plaza.root.getObjectByName("fountain-plaza-led") as Mesh).material).toMatchObject({ uniforms: { time: { value: elapsed } } });
    expect(drops.version).toBeGreaterThan(version);
    plaza.dispose();
  });

  it("disposes every geometry, material and texture it leaves in the scene", () => {
    const plaza = build(quality);
    new THREE.Scene().add(plaza.root);
    const owned = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>(), released = new Set<unknown>();
    plaza.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.geometry) return;
      owned.add(mesh.geometry);
      for (const material of [mesh.material].flat()) {
        owned.add(material);
        const map = (material as THREE.MeshBasicMaterial).map;
        if (map) owned.add(map);
      }
    });
    expect(owned.size).toBeGreaterThan(100);
    for (const item of owned) (item as THREE.Texture).addEventListener("dispose", () => void released.add(item));
    plaza.dispose();
    expect(plaza.root.parent).toBeNull();
    expect(released.size).toBe(owned.size);
  });
});
