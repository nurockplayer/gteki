import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import jr from "../../../../stations/ikebukuro/data/rail/jr.json";
import { railBundle } from "../../../../stations/ikebukuro/scene/rail.ts";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import { AstraSkin } from "./astraSkin.ts";
import { collectIdentityBoards } from "./identityBoards.ts";
import { buildPlatform } from "../../../../stations/shared/yamanote/platform.ts";
import {
  BOARD, canopyTruss, dressIkebukuroRail, findIslands, guideSpot, islandRows, JR_FLAT, lightRowX, readBoxes, TRUSS_CLEAR, type Slab,
} from "./astraIkebukuroRail.ts";

// A 2D context that draws nothing but records the text it is asked to print (truthfulness checks).
const printed: string[] = [];
const ink = new Proxy({}, { get: (_, key) => key === "measureText" ? () => ({ width: 10 }) : key === "createRadialGradient" || key === "createLinearGradient" ? () => ({ addColorStop() {} })
  : key === "fillText" ? (text: string) => { printed.push(String(text)); } : () => undefined, set: () => true });
/** Sample schedules the rally game prints: clock times, minutes to wait, car counts, arrival calls. */
const FAKE = /\d{1,2}:\d{2}|\d\s*分|\d\s*両|まいります|先発|次発|DEPARTURES/;

/** World AABB of a Kit box (unit box, scale, Euler YXZ like Kit.box). */
function aabb([x, y, z, w, h, d, , , rz = 0, ry = 0, , rx = 0]: unknown[]) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x as number, y as number, z as number),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx as number, ry as number, rz as number, "YXZ")), new THREE.Vector3(w as number, h as number, d as number));
  return new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5)).applyMatrix4(m);
}

// The lane builder is loaded by path, as the rail registry does, so this suite does not pull the station's scene
// modules into the app typecheck.
type LaneBuilder = (ctx: SceneContext, lane: RailLane, scene: { root: THREE.Object3D; walkable: THREE.Object3D[]; dispose(): void }) => {
  root: THREE.Object3D; walkable: THREE.Object3D[]; colliders?: THREE.Object3D[]; dispose(): void;
};
const JR_BUILDER = "../../../../stations/ikebukuro/scene/rail/jr.ts";
let buildJr: LaneBuilder;

function lane(previewNext: boolean) {
  const read = (file: string) => JSON.parse(readFileSync(new URL(`../../../../stations/ikebukuro/gteki/${file}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  const ctx = { THREE, bundle: railBundle(parsed.bundle), enuToRenderer: ({ x, y, z }) => [x, z, -y], previewNext } as SceneContext;
  const station = new THREE.Group();
  const chunk = buildJr(ctx, jr as unknown as RailLane, { root: new THREE.Group(), walkable: [], dispose() {} });
  station.add(chunk.root);
  station.updateMatrixWorld(true);
  return { station, chunk };
}

const digest = (meshes: THREE.Object3D[]) => {
  const h = createHash("sha256");
  for (const o of meshes) {
    const m = o as THREE.Mesh;
    h.update(new Uint8Array((m.geometry.attributes.position!.array as Float32Array).buffer.slice(0)));
    if (m.geometry.index) h.update(new Uint8Array((m.geometry.index.array as Uint16Array).buffer.slice(0)));
    h.update(new Float32Array(m.matrixWorld.elements));
  }
  return h.digest("hex");
};

/** Visible meshes under the lane, skipping the rally platform's own build (islands 5/6, already the rally look). */
function shown(root: THREE.Object3D) {
  const out: THREE.Mesh[] = [];
  const walk = (o: THREE.Object3D) => {
    if (!o.visible || o.name.startsWith("Yamanote")) return;
    if (o instanceof THREE.Mesh) out.push(o);
    o.children.forEach(walk);
  };
  walk(root);
  return out;
}
const flatUnlit = (m: THREE.Mesh) => m.material instanceof THREE.MeshBasicMaterial && !m.material.map;

beforeAll(async () => {
  buildJr = ((await import(/* @vite-ignore */ JR_BUILDER)) as { default: LaneBuilder }).default;
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ink }) });
});
afterAll(() => vi.unstubAllGlobals());

describe("Ikebukuro JR canopy truss and line guides", () => {
  // Island 3/4 as the lane builds it: 14 m deck, slab 12.7 × 66 m with its soffit 3.41 m up, four columns 1.4 m east.
  const slab: Slab = { x: 0, z: 0, w: 12.7, d: 66, bottom: 3.41 };
  const columns = [-22, -11, 13, 21].map((z) => ({ x: 1.4, z }));

  it("fits the truss under the slab, over head height and clear of the light rows", () => {
    const parts: unknown[][] = [];
    const n = canopyTruss({ box: (...a: unknown[]) => { parts.push(a); } } as never, slab, columns);
    expect(n).toBe(parts.length);
    expect(n).toBeGreaterThan(100);
    const lx = lightRowX(slab.w);
    for (const a of parts) {
      const b = aabb(a);
      expect(b.min.y).toBeGreaterThanOrEqual(TRUSS_CLEAR - 0.04);
      expect(b.max.y).toBeLessThanOrEqual(slab.bottom + 1e-6);
      expect(b.min.x).toBeGreaterThanOrEqual(slab.x - slab.w / 2);
      expect(b.max.x).toBeLessThanOrEqual(slab.x + slab.w / 2);
      expect(b.min.z).toBeGreaterThanOrEqual(slab.z - slab.d / 2);
      expect(b.max.z).toBeLessThanOrEqual(slab.z + slab.d / 2);
      // The cased light rows (0.35 m wide) keep their run under the battens.
      for (const s of [-1, 1]) expect(b.max.x < slab.x + s * lx - 0.175 || b.min.x > slab.x + s * lx + 0.175).toBe(true);
    }
    // The spine runs on the builder's own column line.
    expect(parts.some((a) => a[0] === 1.4 && (a[5] as number) > 60)).toBe(true);
  });

  it("hangs the guide clear of the platform signs and columns, above the sign line", () => {
    const z = guideSpot(slab, columns, [-4.5])!;
    expect(z).not.toBeNull();
    expect(Math.abs(z + 4.5)).toBeGreaterThanOrEqual(3);
    for (const c of columns) expect(Math.abs(c.z - z)).toBeGreaterThanOrEqual(2.2);
    // Case 4 cm under the face, warm lip 1.2 cm under that.
    expect(BOARD.y - BOARD.h / 2 - 0.051).toBeGreaterThanOrEqual(2.1);
    expect(BOARD.y + BOARD.h / 2 + 0.04).toBeLessThan(slab.bottom - 0.61 - 0.05);
    expect(guideSpot(slab, [{ z: -1 }, { z: 1 }], [])).toBeNull();
  });

  it("takes every row from the lane's data, west first", () => {
    const rows = islandRows({ x0: -61.5, x1: -53.5 });
    expect(rows.map((r) => [r.number, r.line.ja, r.code, r.direction?.ja])).toEqual([
      ["1", "埼京線", "JA12", "新宿方面"],
      ["2", "湘南新宿ライン", "JS21", "新宿方面"],
    ]);
    const all = [-61.5, -47, -26, -5].map((x0, i) => islandRows({ x0, x1: x0 + [8, 14, 14, 14][i]! }));
    expect(all.flat().map((r) => r.number)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
    for (const row of all.flat()) {
      const p = jr.platforms.find((q) => String(q.number) === row.number)!;
      expect(row.direction).toEqual(p.direction);
      expect(row.line.en).toBe((jr.serviceNames as Record<string, { en: string }>)[p.services[0]!]!.en);
    }
  });

  it("keeps the rally game's own board and gives the Explorer's in-map platform no sample schedule", () => {
    const spec = { station: "ikebukuro" as const, number: 6, width: 14, length: 68 };
    printed.length = 0;
    buildPlatform(spec, false, false).dispose();
    expect(printed).toContain("17:25");
    printed.length = 0;
    buildPlatform(spec, true, false).dispose();
    expect(printed.filter((t) => FAKE.test(t))).toEqual([]);
    expect(printed).toEqual(expect.arrayContaining(["5", "6", "山手線", "Yamanote Line  JY13", "内回り・新宿方面", "Inner loop toward Shinjuku"]));
  });
});

describe("Ikebukuro JR lane in the rally look", () => {
  it("reads the merged flat boxes back exactly", () => {
    const geometry = new THREE.BoxGeometry().scale(2, 0.28, 5).rotateY(0.3).translate(1, 2, 3);
    const [box] = readBoxes(geometry, "deck")!;
    expect(box!.size.toArray().map((v) => +v.toFixed(5))).toEqual([2, 0.28, 5]);
    const again = new THREE.BoxGeometry().applyMatrix4(box!.matrix);
    const a = geometry.attributes.position!.array, b = again.attributes.position!.array;
    expect(Math.max(...Array.from(a, (v, i) => Math.abs(v - b[i]!)))).toBeLessThan(1e-5);
  });

  for (const previewNext of [true, false]) {
    it(`dresses islands 1–8, the paid halls, stairs and lifts once, look only (previewNext ${previewNext})`, () => {
      printed.length = 0;
      const { station, chunk } = lane(previewNext);
      const built = [...printed];
      const before = digest([...chunk.walkable, ...(chunk.colliders ?? [])]);
      const lists = [chunk.walkable.length, chunk.colliders?.length ?? 0];
      const children = chunk.root.children.length;
      const drawsBefore = shown(chunk.root).length;
      const flatBefore = shown(chunk.root).filter(flatUnlit);
      expect(flatBefore.length).toBeGreaterThan(5);

      // Four island pairs (1/2, 3/4, 5/6, 7/8) from the deck slabs.
      const deck = chunk.root.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial
        && o.material.color.getHex() === JR_FLAT.deck && o.geometry.type !== "BoxGeometry");
      expect(findIslands(deck.flatMap((m) => readBoxes(m.geometry, "deck") ?? [])).length).toBe(4);

      printed.length = 0;
      const restore = dressIkebukuroRail(station);
      expect(restore).toBeTypeOf("function");
      // The 5/6 panel faces keep their protect-only tag into the dressed lane the explorer reads.
      expect(collectIdentityBoards(station).filter((b) => b.protectOnly)).toHaveLength(previewNext ? 20 : 0);
      // Trusses and guides on every island but the rally's; the rally's 5/6 island keeps the kit's own B guide.
      const stats = chunk.root.userData.astraIkebukuroRail as { trusses: number; guides: number; rallyBoards: number };
      expect([stats.trusses, stats.guides]).toEqual(previewNext ? [3, 3] : [4, 4]);
      expect(stats.rallyBoards).toBe(0);
      // Truthful: every direction and line in the data is printed, no clock times, waits, car counts or calls.
      expect([...built, ...printed].filter((t) => FAKE.test(t))).toEqual([]);
      expect(printed).toEqual(expect.arrayContaining(["埼京線", "湘南新宿ライン", "山手線", "新宿方面", "赤羽・大宮方面", "外回り・上野方面", "Toward Akabane and Ōmiya"]));
      if (previewNext) expect(built).toEqual(expect.arrayContaining(["内回り・新宿方面", "5", "6"]));
      const guide = chunk.root.children.find((o) => o.name === "jr-line-guide") as THREE.Mesh;
      expect(guide.userData.astraSkin).toBe(false);
      expect(guide.geometry.attributes.position!.count).toBe(4 * 2 * stats.guides);
      // Idempotent: the next skin pass finds the lane dressed.
      expect(dressIkebukuroRail(station)).toBeNull();
      station.updateMatrixWorld(true);

      const after = shown(chunk.root);
      // No flat unlit colour left anywhere in the lane (signs keep their art; the cased lights are rally emitters).
      expect(after.filter(flatUnlit).map((m) => (m.material as THREE.MeshBasicMaterial).color.getHexString())).toEqual([]);
      // Every island-pair kit carries the rally finishes, with lit cased lights under the four canopies.
      const kits = after.filter((m) => m instanceof THREE.InstancedMesh && m.name.startsWith("JR · "));
      expect(kits.filter((m) => m.name === "JR · lit").length).toBeGreaterThanOrEqual(previewNext ? 3 : 4);
      expect(kits.every((m) => m.userData.astraSkin === false)).toBe(true);
      // Halls and stairs: lit MeshStandard parts the global skin converts.
      const hall = after.filter((m) => m.name.startsWith("astra-jr-"));
      expect(hall.map((m) => m.name).sort()).toEqual(expect.arrayContaining(["astra-jr-floor", "astra-jr-tread", "astra-jr-nosing", "astra-jr-steel", "astra-jr-shell"]));
      expect(hall.every((m) => m.material instanceof THREE.MeshStandardMaterial)).toBe(true);
      // The train needs the station shader for light, with RGBA for the glass.
      const train = chunk.root.getObjectByName("jr-trains") as THREE.Mesh;
      const skin = new AstraSkin({ day: true, streetY: 32.5, floors: [32.21] });
      const paint = train.material;
      expect(skin.apply(train)).toBe(1);
      const shader = train.material as THREE.ShaderMaterial;
      expect(shader).toMatchObject({ vertexColors: true, transparent: true });
      expect(shader.vertexShader).toContain("USE_COLOR_ALPHA");
      expect(shader.fragmentShader).toContain("texel.a *= col.a");
      skin.restore();
      expect(train.material).toBe(paint);
      // Phone budget: draw calls added in the lane (all islands at once; a platform view sees fewer).
      console.info(`[astraIkebukuroRail] previewNext=${previewNext} lane draws ${drawsBefore} -> ${after.length}`);
      expect(after.length - drawsBefore).toBeLessThanOrEqual(22);

      // Look only: walk and wall geometry byte-identical, lists unchanged.
      expect(digest([...chunk.walkable, ...(chunk.colliders ?? [])])).toBe(before);
      expect([chunk.walkable.length, chunk.colliders?.length ?? 0]).toEqual(lists);
      // The hidden batches still take rays: a ray down onto an island deck hits the lane's walkable.
      const island = findIslands(deck.flatMap((m) => readBoxes(m.geometry, "deck") ?? []))[0]!;
      const ray = new THREE.Raycaster(new THREE.Vector3((island.x0 + island.x1) / 2 + 0.5, island.top + 2, (island.z0 + island.z1) / 2 + 3), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObjects(chunk.walkable, false).length).toBeGreaterThan(0);

      restore!();
      expect(chunk.root.children.length).toBe(children);
      expect(shown(chunk.root).length).toBe(drawsBefore);
      expect(shown(chunk.root).filter(flatUnlit).length).toBe(flatBefore.length);
      expect(digest([...chunk.walkable, ...(chunk.colliders ?? [])])).toBe(before);
      expect(dressIkebukuroRail(station)).toBeTypeOf("function");
      chunk.dispose();
    });
  }
});
