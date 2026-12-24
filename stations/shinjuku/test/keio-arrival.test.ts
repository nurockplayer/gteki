// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import floors from "../data/depato-floors.json";
import rollout from "../data/depato-rollout.json";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { buildShinjukuInterior, depatoPreviewBundle, layouts } from "../scene/depato.ts";
import { buildKeioArrival, keioArrivalPads } from "../scene/keio-arrival.ts";

const layout = layouts.find(l => l.input.store.id === "keio-shinjuku")!;
const row = rollout.stores.find(s => s.id === "keio-shinjuku")!;
const door = row.entrance.point as [number, number];
const inward = row.entrance.inward as [number, number];
// The rollout stores rounded components. Keep passing those to the inlay
// builder, but measure both axes in metres independently of that rounding.
const forward = new THREE.Vector2(...inward).normalize();
const right = new THREE.Vector2(-forward.y, forward.x);
const frame = ([x, z]: [number, number]) => ({
  depth: (x - door[0]) * forward.x + (z - door[1]) * forward.y,
  across: (x - door[0]) * right.x + (z - door[1]) * right.y,
});

describe("Keio south-door section inlays", () => {
  const pads = keioArrivalPads(door, inward);
  const zone = (id: string) => pads.find(p => p.id === id)!;

  it("tints cosmetics to the walker's left and shoes to the right, with a neutral walking line between", () => {
    const [cosmetics, shoes] = [zone("cosmetics-left"), zone("shoes-right")].map(p => p.quad.map(frame));
    expect(cosmetics!.every(c => c.across < -0.19)).toBe(true);
    expect(shoes!.every(c => c.across > 0.19)).toBe(true);
    // World check, independent of the helper: the left of a walker facing +X lies towards -Z.
    expect(Math.sign(inward[0])).toBe(1);
    const meanZ = (id: string) => zone(id).quad.reduce((sum, [, z]) => sum + z, 0) / 4;
    expect(meanZ("cosmetics-left")).toBeLessThan(door[1]);
    expect(meanZ("shoes-right")).toBeGreaterThan(door[1]);
  });

  it("stays inside the vestibule the layout keeps clear of counters, and inside the 1F plate", () => {
    for (const { id, quad } of pads) for (const corner of quad) {
      const { depth, across } = frame(corner);
      expect(depth, id).toBeGreaterThan(0.2);
      expect(depth, id).toBeLessThan(7.6);
      expect(Math.abs(across), id).toBeLessThanOrEqual(1.9 + 1e-9);
      expect(layout.plate("1F").contains(corner), id).toBe(true);
    }
    for (const [x, z] of layout.counters) {
      const { depth, across } = frame([x, z]);
      expect(depth > 0 && depth < 8 && Math.abs(across) < 2, `counter ${x},${z} in the vestibule`).toBe(false);
    }
  });

  it("keeps the three inlays in one unlit, non-colliding floor draw and disposes it", () => {
    const arrival = buildKeioArrival({ THREE }, layout, 3.8);
    const mesh = arrival.root as THREE.Mesh;
    const position = mesh.geometry.getAttribute("position");
    expect(position.count).toBe(18);
    expect(mesh.userData.gteki_role).toBeUndefined();
    expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    const ys = new Set(Array.from({ length: position.count }, (_, i) => position.getY(i)));
    expect([...ys]).toHaveLength(1);
    expect([...ys][0]! - layout.height("1F")).toBeGreaterThan(0.005);
    expect([...ys][0]! - layout.height("1F")).toBeLessThan(0.03);
    let disposed = 0;
    mesh.geometry.addEventListener("dispose", () => disposed++);
    (mesh.material as THREE.Material).addEventListener("dispose", () => disposed++);
    arrival.dispose();
    expect(disposed).toBe(2);
  });

  it("faces arriving visitors, with bilingual labels in the correct texture row and no mirrored back", () => {
    const labels: string[] = [];
    const ctx = {
      save() {}, restore() {}, translate() {}, fillRect() {}, beginPath() {}, closePath() {}, moveTo() {},
      roundRect() {}, quadraticCurveTo() {}, bezierCurveTo() {}, lineTo() {}, fill() {}, stroke() {},
      fillText(label: string) { labels.push(label); },
    };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
    try {
      const arrival = buildKeioArrival({ THREE }, layout, 3.8);
      const rig = arrival.root.getObjectByName("keio-south-suspension-1F") as THREE.InstancedMesh;
      const faces = rig.getObjectByName("keio-south-directory-1F") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      expect(labels).toEqual(["化粧品", "Cosmetics", "婦人靴", "Women’s Shoes"]);
      expect(faces.material.side).toBe(THREE.FrontSide);
      expect(faces.material.map!.colorSpace).toBe(THREE.SRGBColorSpace);
      arrival.root.updateMatrixWorld(true);
      const eye = new THREE.Vector3(door[0], layout.height("1F") + 1.58, door[1]);
      const into = new THREE.Vector3(inward[0], 0, inward[1]).normalize();
      const position = faces.geometry.getAttribute("position"), uv = faces.geometry.getAttribute("uv");
      expect(position.count).toBe(8);
      // 1F walk at the threshold and the closer, wider entrance view of the independent room.
      for (const [offset, fov, ratio] of [[0, 60, 390 / 844], [1.4, 84, 390 / 844], [1.4, 64, 16 / 9]] as const) {
        const camera = new THREE.PerspectiveCamera(fov, ratio, 0.05, 50);
        camera.position.copy(eye).addScaledVector(into, offset);
        camera.lookAt(camera.position.clone().add(into));
        camera.updateMatrixWorld(true);
        for (let i = 0; i < position.count; i++) {
          const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(faces.matrixWorld);
          const { depth, across } = frame([p.x, p.z]);
          expect(depth).toBeCloseTo(6.476, 4);
          expect(across < 0).toBe(uv.getY(i) > 0.5);
          expect(Math.abs(across)).toBeLessThan(1.9);
          const ndc = p.project(camera);
          expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y))).toBeLessThan(1);
          expect(ndc.x < 0).toBe(i < 4);
        }
      }
      for (const sign of [-1, 1]) {
        const point = new THREE.Vector3(sign * 0.94, 2.6, 0.074).applyMatrix4(faces.matrixWorld);
        const ray = new THREE.Raycaster(eye, point.clone().sub(eye).normalize());
        const hits = ray.intersectObject(rig);
        expect(hits[0]!.object).toBe(faces);
        expect(hits[0]!.uv!.y > 0.5).toBe(sign < 0);
        // Screen right increases texture U on both faces.
        ray.set(eye, point.clone().addScaledVector(new THREE.Vector3(right.x, 0, right.y), 0.35).sub(eye).normalize());
        expect(ray.intersectObject(faces)[0]!.uv!.x).toBeGreaterThan(0.5);
      }
      const dispose = [rig, rig.geometry, rig.material as THREE.Material, faces.geometry, faces.material, faces.material.map!]
        .map(item => vi.spyOn(item, "dispose"));
      arrival.dispose();
      for (const spy of dispose) expect(spy).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it("follows the kit's active group across 1F, MB, departure and a fresh visit, with no physical additions", () => {
    const bundle = depatoPreviewBundle(loadShinjukuBundle().bundle);
    const interior = buildShinjukuInterior({ THREE, bundle, enuToRenderer, quality: "low" } as SceneContext, layout);
    const camera = new THREE.PerspectiveCamera();
    const visible = () => {
      const signs: THREE.Object3D[] = [];
      interior.root.traverseVisible(o => { if (o.name === "keio-south-directory-1F") signs.push(o); });
      return signs;
    };
    const enter = (level: string) => {
      interior.setAvatar({ x: door[0] + 2, y: layout.height(level), z: door[1] });
      interior.update(camera);
      interior.root.updateMatrixWorld(true);
    };
    const physical = () => [...interior.colliders, ...interior.cameraBlockers, ...interior.walkable].map(o => o.uuid);
    const before = physical();
    try {
      enter("MB");
      expect(interior.root.getObjectByName("keio-south-door-sections-1F")).toBeUndefined();
      enter("1F");
      expect(visible()).toHaveLength(1);
      const face = visible()[0] as THREE.Mesh;
      const rig = face.parent as THREE.InstancedMesh;
      const bounds = new THREE.Box3().setFromObject(rig);
      const shell = interior.root.getObjectByName("retail-shell-1F")!;
      const up = new THREE.Raycaster(new THREE.Vector3(door[0] + 6.5, 1.6, door[1]), new THREE.Vector3(0, 1, 0));
      const ceiling = up.intersectObject(shell)[0]!.point.y;
      expect(bounds.min.y - layout.height("1F")).toBeGreaterThan(2.25);
      expect(bounds.max.y).toBeCloseTo(ceiling, 4);
      expect(rig.count).toBe(14);
      expect(physical()).toEqual(before);
      expect(rig.parent!.parent).toBe(interior.root.getObjectByName("retail-apron-1F")!.parent);
      enter("MB");
      expect(visible()).toHaveLength(0);
      enter("1F");
      expect(visible()[0]).toBe(face);
      let released = 0;
      face.geometry.addEventListener("dispose", () => released++);
      interior.update(camera, 0, 0, false);
      expect(released).toBe(1);
      expect(visible()).toHaveLength(0);
      enter("1F");
      expect(visible()).toHaveLength(1);
      expect(visible()[0]).not.toBe(face);
      expect(physical()).toEqual(before);
    } finally { interior.dispose(); }
  }, 15_000);

  it("keeps the full operator directory and four unpaired labels in the 1F preview", () => {
    const source = floors.stores.find(s => s.id === "keio-shinjuku")!.floors;
    const imported = source.find(f => f.level === "1F")!.tenants;
    const shown = layout.floors.find(f => f.level === "1F")!.tenants;
    const rows = readFileSync(new URL("../data/depato-tenants/keio-shinjuku.tsv", import.meta.url), "utf8")
      .trimEnd().split(/\r?\n/).map(line => line.split("\t")).filter(([level]) => level === "1階");
    const official = rows.map(row => row[1]!);
    const sheet = floors.slotOrders["keio-shinjuku-1階"];
    expect(official).toHaveLength(100);
    expect(sheet.map(r => r.name)).toEqual(official);
    expect(sheet.filter(r => r.run === "GAP")).toHaveLength(89);
    expect(imported).toHaveLength(113);
    expect(imported.filter(t => !official.some(n => n.normalize("NFKC") === t.ja.normalize("NFKC"))).map(t => t.ja)).toEqual([
      "SABON", "ジョー マローン ロンドン", "コスメデコルテ", "エスト", "レインシューズ", "ツモリチサト ウォーク",
      "ベティクラブ", "モード・エ・ジャコモ", "リズ ラフィーネ", "H.P.S.", "ストロバー", "ポンステップ", "フィール ア フィール",
    ]);
    expect(shown).toHaveLength(104);
    expect(shown.map(t => t.ja).sort()).toEqual([...official, "レインシューズ", "ベティクラブ", "モード・エ・ジャコモ", "ストロバー"].sort());
    for (const [, ja, en, category, zone] of rows) {
      const entry = shown.find(t => t.ja === ja)!;
      expect(entry.category, ja).toBe(category || undefined);
      expect(entry.zone_text, ja).toBe(zone || undefined);
      if (en) expect(entry.en, ja).toBe(en);
    }
    expect(shown.find(t => t.ja === "サボン")!.en).toBe("SABON");
    for (const f of source.filter(f => f.level !== "1F")) {
      expect(layout.floors.find(other => other.level === f.level)!.tenants, f.level).toEqual(f.tenants);
    }
  });

  it("leaves the tested Keio doorway and preview boundaries unchanged", () => {
    expect(row.entrance.point).toEqual([-37.887712, -296.5]);
    expect(row.entrance.inward).toEqual([0.9936066, -0.1128982]);
    expect(row.circulation).toEqual({ aisleX: -20, from: -310, to: -292 });
    // No authored brand placement or slot order is introduced for the south door.
    expect(layout.input.floorTreatments!["1F"]!.features).toEqual([]);
    expect(layout.input.slotOrders).toBeUndefined();
    expect(Object.keys(layout.input.floorTreatments!)).toEqual(["1F"]);
  });
});
