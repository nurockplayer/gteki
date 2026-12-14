import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import jr from "../../../../stations/ikebukuro/data/rail/jr.json";
import { railBundle } from "../../../../stations/ikebukuro/scene/rail.ts";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import { dressIkebukuroRail, findIslands, JR_FLAT, readBoxes } from "./astraIkebukuroRail.ts";

// A 2D context that draws nothing: the lane's signs and the rally platform's faces only need it to exist.
const ink = new Proxy({}, { get: (_, key) => key === "measureText" ? () => ({ width: 10 }) : key === "createRadialGradient" || key === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => undefined, set: () => true });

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
      const { station, chunk } = lane(previewNext);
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

      const restore = dressIkebukuroRail(station);
      expect(restore).toBeTypeOf("function");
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
