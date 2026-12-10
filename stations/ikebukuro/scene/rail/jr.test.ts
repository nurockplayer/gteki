import { readFileSync } from "node:fs";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import jr from "../../data/rail/jr.json";
import { railBundle } from "../rail.ts";
import buildJr from "./jr.ts";

afterEach(() => vi.unstubAllGlobals());

it("keeps the surveyed B1 ceiling over the JR South and Central 2 gate openings", async () => {
  const read = (file: string) => JSON.parse(readFileSync(new URL(`../../gteki/${file}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  const bundle = railBundle(parsed.bundle);
  const loader = new GLTFLoader().register(() => ({
    name: "headless-survey-textures",
    loadTexture: async () => new THREE.Texture(),
  }));
  const bytes = readFileSync(new URL("../../gteki/assets/ikebukuro_b1_lit.glb", import.meta.url));
  const { scene: root } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  const ceiling = root.getObjectByName("ceiling") as THREE.Mesh;
  ceiling.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const scene = { root, walkable: [] };
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) });
  const ctx = { THREE, bundle, enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  const chunk = buildJr(ctx, jr as unknown as Parameters<typeof buildJr>[1], scene);
  try {
    const aboveGate = (x: number, y: number, floor: number) =>
      new THREE.Raycaster(new THREE.Vector3(x, floor + 1, -y), new THREE.Vector3(0, 1, 0))
        .intersectObject(ceiling).length > 0;
    expect([aboveGate(-69.5, -29, 27.58), aboveGate(-14, 80, 27.91)]).toEqual([true, true]);

    chunk.root.updateMatrixWorld(true);
    const intoPaidCeiling = new THREE.Raycaster(new THREE.Vector3(-69.5, 28.58, 24), new THREE.Vector3(0, 1, 0), 0, 2);
    expect(intoPaidCeiling.intersectObject(chunk.root).length).toBeGreaterThan(0);
  } finally {
    chunk.dispose();
  }
});
