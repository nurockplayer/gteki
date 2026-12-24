// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { depatoFrontages } from "../../ikebukuro/scene/depato/layout.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import floors from "../data/depato-floors.json";
import rollout from "../data/depato-rollout.json";
import { buildDepartmentStores } from "./department-stores.ts";
import { attachDepatoPreview, buildShinjukuInterior, depatoPreviewBundle, layouts } from "./depato.ts";

type PaintedText = { value: string; x: number; y: number; size: number };

it("only permutes Keio 1F island listings, preserving all 104 picks and other floor layouts", () => {
  const plan = layouts.find(l => l.input.store.id === "keio-shinjuku")!;
  const bundle = depatoPreviewBundle(loadShinjukuBundle().bundle);
  const treatment = plan.input.floorTreatments!["1F"]!;
  const withOrder = (islandOrder: typeof treatment.islandOrder) => ({ ...plan, input: { ...plan.input,
    floorTreatments: { ...plan.input.floorTreatments, "1F": { ...treatment, islandOrder } },
  } });
  expect(plan.input.slotOrders).toBeUndefined();
  expect(layouts.flatMap(l => Object.entries(l.input.floorTreatments ?? {})
    .filter(([, t]) => t.islandOrder).map(([level]) => [l.input.store.id, level]))).toEqual([["keio-shinjuku", "1F"]]);
  for (const floor of plan.floors) {
    const front = (p: typeof plan) => depatoFrontages(p, floor, bundle, p.counters);
    const before = front(withOrder(undefined)), after = front(plan);
    if (floor.level !== "1F") {
      expect(after, floor.level).toEqual(before);
      continue;
    }
    const fixtures = (f: typeof after) => f.counters.map(c => [c.x, c.z, c.facing, c.kind, c.showcaseWidth]);
    expect(fixtures(after)).toEqual(fixtures(before));
    expect(after.width).toBe(before.width);
    expect(after.capacity).toEqual(before.capacity);
    expect(after.counters).toHaveLength(104);
    expect(after.counters.map(c => c.listing!).sort((a, b) => a - b)).toEqual([...floor.tenants.keys()]);
    expect(() => front(withOrder((_, ids) => ids.map(() => ids[0]!)))).toThrow(/Invalid island listing permutation/);
    expect(() => front(withOrder((_, ids) => [...ids.slice(1), 9999]))).toThrow(/Invalid island listing permutation/);
  }
});

it("opens the Keio door onto every sourced 1F front within the phone budget", async () => {
  const id = "keio-shinjuku";
  const { buildingId, entrance } = rollout.stores.find(store => store.id === id)!;
  const imported = floors.stores.find(store => store.id === id)!.floors.find(floor => floor.level === "1F")!.tenants;
  const sourced = layouts.find(l => l.input.store.id === id)!.floors.find(f => f.level === "1F")!.tenants;
  expect(imported).toHaveLength(113);
  expect(sourced.map(t => t.ja).sort()).toEqual([
    ...floors.slotOrders["keio-shinjuku-1階"].map(r => r.name), "レインシューズ", "ベティクラブ", "モード・エ・ジャコモ", "ストロバー",
  ].sort());
  const { bundle: shipping } = loadShinjukuBundle();
  const bundle = depatoPreviewBundle(shipping);
  const resources: { dispose(): void }[] = [];
  const colliders: THREE.Object3D[] = [];
  const ctx: SceneContext = {
    THREE, bundle, enuToRenderer, quality: "low", previewNext: true,
    assetUrl: uri => uri,
    loadGlb: async () => { throw new Error("Keio test does not load GLBs"); },
    loadTexture: async () => new THREE.Texture(),
    renderer: {} as THREE.WebGLRenderer,
    mountChunk: chunk => colliders.push(...chunk.colliders!),
  };
  vi.stubGlobal("document", {
    fonts: { load: async () => [] },
    createElement() {
      const text: PaintedText[] = [];
      const paint = {
        font: "",
        measureText(value: string) { return { width: value.length * Number.parseFloat(this.font.split(" ")[1]!) }; },
        fillRect() {}, save() {}, restore() {}, translate() {}, beginPath() {}, closePath() {},
        roundRect() {}, quadraticCurveTo() {}, bezierCurveTo() {}, moveTo() {}, lineTo() {}, fill() {}, stroke() {},
        fillText(value: string, x: number, y: number) { text.push({ value, x, y, size: Number.parseFloat(this.font.split(" ")[1]!) }); },
      };
      return { width: 1, height: 1, text, getContext: () => paint };
    },
  });
  const exterior = buildDepartmentStores(resource => { resources.push(resource); return resource; });
  const scene = attachDepatoPreview(ctx, {
    root: exterior, walkable: [], dispose: () => resources.forEach(resource => resource.dispose()),
  });
  try {
    const [x, z] = entrance.point;
    const [nx, nz] = entrance.inward;
    const door = new THREE.Vector3(x, entrance.elevation, z);
    const inward = new THREE.Vector3(nx, 0, nz).normalize();
    const outside = bundle.nodes.find(node => node.id === entrance.outsideNode)!;
    const approach = new THREE.Vector3(...enuToRenderer({ ...outside.position, z: outside.position.z! }));
    scene.approach!(approach);
    await Promise.resolve();
    const camera = new THREE.PerspectiveCamera(55, 390 / 844);
    camera.position.copy(door).addScaledVector(inward, -3).y += 1.35;
    camera.lookAt(door.clone().addScaledVector(inward, 4).setY(1));
    scene.setCameraFocus!(door, null, null, door);
    scene.update!(0, 0, camera);
    scene.root.updateMatrixWorld(true);

    const from = approach.clone().add(new THREE.Vector3(0, 1.15, 0));
    const delta = door.clone().addScaledVector(inward, 2).add(new THREE.Vector3(0, 1.15, 0)).sub(from);
    const ray = new THREE.Raycaster(from, delta.clone().normalize(), 0, delta.length());
    const facade = exterior.getObjectByName(`department-store:${buildingId}`)!;
    expect(ray.intersectObjects([facade, ...colliders]), "wall or fixture across the public entrance").toHaveLength(0);

    const root = scene.root.getObjectByName(`depato-interior:${id}`)!;
    // The AD phone still looks diagonally down the first counter aisle from the door.
    const arrival = new THREE.PerspectiveCamera(82, 390 / 844, 0.05, 150);
    arrival.position.set(-36.22, 0.97, -295.485);
    arrival.lookAt(arrival.position.clone().add(new THREE.Vector3(0.829, -0.109, 0.549)));
    arrival.updateMatrixWorld();
    let triangles = 0, draws = 0;
    const signs: { listing: number; center: THREE.Vector3 }[] = [];
    const plates: { center: THREE.Vector3; normal: THREE.Vector3; bounds: THREE.Box2; side: THREE.Side }[] = [];
    const boxes: { position: THREE.Vector3; size: THREE.Vector3 }[] = [];
    root.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = object.geometry;
      const instanced = object instanceof THREE.InstancedMesh;
      triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 * (instanced ? object.count : 1);
      draws++;
      if (instanced && object.instanceColor) {
        const matrix = new THREE.Matrix4();
        for (let i = 0; i < object.count; i++) {
          object.getMatrixAt(i, matrix);
          boxes.push({ position: new THREE.Vector3().setFromMatrixPosition(matrix), size: new THREE.Vector3().setFromMatrixScale(matrix) });
        }
      }
      if (object.name === "retail-tenant-signs-1F") {
        const material = object.material as THREE.MeshBasicMaterial;
        const atlas = material.map!;
        const { width, height, text } = atlas.image as { width: number; height: number; text: PaintedText[] };
        const uv = geometry.getAttribute("uv");
        const position = geometry.getAttribute("position");
        for (const [i, listing] of (object.userData.listings as number[]).entries()) {
          const corners = Array.from({ length: 6 }, (_, j) => new THREE.Vector2().fromBufferAttribute(uv, i * 6 + j));
          const { min, max } = new THREE.Box2().setFromPoints(corners);
          const painted = text.filter(({ x, y }) => x / width > min.x && x / width < max.x &&
            1 - y / height > min.y && 1 - y / height < max.y);
          const primary = Math.max(...painted.map(line => line.size));
          const lines = painted.filter(line => line.size === primary).map(line => line.value);
          expect([lines.join(" "), lines.join("")]).toContain(sourced[listing]!.ja);
          const vertices = Array.from({ length: 6 }, (_, j) => new THREE.Vector3().fromBufferAttribute(position, i * 6 + j));
          const center = new THREE.Box3().setFromPoints(vertices).getCenter(new THREE.Vector3());
          signs.push({ listing, center });
          const world = center.clone().applyMatrix4(object.matrixWorld);
          const ndc = world.clone().project(arrival);
          if (Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z)) < 1) {
            const normal = new THREE.Vector3().fromBufferAttribute(geometry.getAttribute("normal"), i * 6)
              .transformDirection(object.matrixWorld);
            const bounds = new THREE.Box2().setFromPoints(vertices.map(vertex => {
              const point = vertex.applyMatrix4(object.matrixWorld).project(arrival);
              return new THREE.Vector2(point.x, point.y);
            }));
            plates.push({ center: world, normal, bounds, side: material.side });
          }
        }
      }
    });
    const bodies = boxes.filter(({ size }) => size.x > 0.75 && size.z > 1 && size.y > 0.5 && size.y < 0.9);
    expect.soft(plates.every(({ center, normal, side }) => side === THREE.FrontSide && bodies.some(({ position }) =>
      Math.abs(center.z - position.z) < 0.01 && Math.abs(center.x - position.x) < 0.55 &&
      normal.dot(center.clone().sub(position)) > 0)), "only the aisle-facing side of each name plate carries text").toBe(true);
    const facingArrival = plates.filter(({ center, normal }) => normal.dot(arrival.position.clone().sub(center)) > 0);
    const nearestX = Math.min(...facingArrival.map(({ center }) => center.x));
    const nearestRow = facingArrival.filter(({ center }) => Math.abs(center.x - nearestX) < 0.01);
    expect(nearestRow.length).toBeGreaterThan(1);
    expect(nearestRow.some(({ bounds }, i) => nearestRow.slice(i + 1).some(plate => bounds.intersectsBox(plate.bounds))),
      "nearest-row name plates overlap in the phone arrival view").toBe(false);
    expect(signs.map(sign => sign.listing).sort((a, b) => a - b)).toEqual([...sourced.keys()]);
    const right = new THREE.Vector3(-inward.z, 0, inward.x);
    const wings = { left: new Set<number>(), right: new Set<number>() };
    for (const { listing, center } of signs) {
      const name = sourced[listing]!.ja;
      const pieces = boxes.filter(({ position }) => Math.abs(position.x - center.x) < 0.75 && Math.abs(position.z - center.z) < 0.72);
      expect(pieces.some(({ position, size }) => size.x > 0.75 && size.z > 1 && position.y < door.y + 1), `${name} counter`).toBe(true);
      const goods = pieces.filter(({ position, size }) => position.y > door.y + 0.88 && position.y < door.y + 1.35 && size.z < 0.35 && size.y < 0.4);
      expect(goods.length, `${name} goods`).toBeGreaterThanOrEqual(3);
      // Read actual fascia positions and instanced products in the visitor's frame.
      const delta = center.clone().sub(door), across = delta.dot(right), depth = delta.dot(inward);
      if (depth < 3 || depth > 12 || Math.abs(across) > 8) continue;
      const beauty = across < 0;
      const tenant = sourced[listing]!;
      expect(tenant.category, name).toMatch(beauty ? /化粧品|香水/u : /^婦人靴/u);
      const cap = new THREE.Vector3(0.085, 0.04, 0.09), sole = new THREE.Vector3(0.42, 0.11, 0.21);
      const matches = (shape: THREE.Vector3) => goods.filter(p => p.size.distanceTo(shape) < 1e-5).length;
      expect(matches(beauty ? cap : sole), `${name} cosmetics caps or shoe soles`).toBe(3);
      expect(matches(beauty ? sole : cap), `${name} mixed goods`).toBe(0);
      // First two aisle-facing rows visible through the southern threshold.
      const body = bodies.find(b => Math.abs(b.position.z - center.z) < 0.01 && Math.abs(b.position.x - center.x) < 0.55)!;
      if (center.x > body.position.x || Math.abs(across) > 4) continue;
      wings[beauty ? "left" : "right"].add(body.position.x);
      expect(beauty ? ["クリニーク", "ラ・メール", "ハーバー", "コスメデコルテ（コーセー）", "エスト（花王ソフィーナ）",
        "ポーラ", "エステダム", "カネボウ", "ラ・プレリー", "ボビイ ブラウン"] :
        ["アカイシ", "アトリエ", "H.P.S", "MBT", "コンフォートクリニック", "ペダラ", "アシックス",
          "ボンステップ", "楽歩堂", "フィールアフィール"]).toContain(name);
    }
    expect(wings.left.size).toBeGreaterThanOrEqual(2);
    expect(wings.right.size).toBeGreaterThanOrEqual(2);
    expect(triangles).toBeLessThanOrEqual(32_000);
    expect(draws).toBeLessThanOrEqual(26);
    // The separate room calls this same builder on its own copy of the preview.
    const room = buildShinjukuInterior({ THREE, bundle, enuToRenderer, quality: "low" } as SceneContext,
      layouts.find(l => l.input.store.id === id)!);
    try {
      room.setAvatar(door.clone().addScaledVector(inward, 1.4));
      room.update(camera);
      const picked: number[] = [];
      room.root.traverseVisible(o => {
        if (o.name === "retail-tenant-signs-1F") picked.push(...o.userData.listings);
      });
      expect(picked).toEqual(signs.map(s => s.listing));
    } finally { room.dispose(); }
    console.info(`Keio 1F: ${triangles} triangles / ${draws} draws / ${signs.length} dressed fronts`);
  } finally {
    scene.dispose();
    vi.unstubAllGlobals();
  }
});
