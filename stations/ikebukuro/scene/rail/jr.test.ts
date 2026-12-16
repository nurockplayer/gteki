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

const stationBundle = () => {
  const read = (file: string) => JSON.parse(readFileSync(new URL(`../../gteki/${file}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  return railBundle(parsed.bundle);
};
const stubCanvas = () =>
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) });

it("keeps the surveyed B1 ceiling over the JR South and Central 2 gate openings", async () => {
  const bundle = stationBundle();
  const loader = new GLTFLoader().register(() => ({
    name: "headless-survey-textures",
    loadTexture: async () => new THREE.Texture(),
  }));
  const bytes = readFileSync(new URL("../../gteki/assets/ikebukuro_b1_lit.glb", import.meta.url));
  const { scene: root } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  const ceiling = root.getObjectByName("ceiling") as THREE.Mesh;
  ceiling.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const scene = { root, walkable: [] };
  stubCanvas();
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

it("dresses each bare island in one extra batch, above a 3 m datum or at deck level, clear of the stair wells", () => {
  const bundle = stationBundle();
  stubCanvas();
  const ctx = { THREE, bundle, enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  const lane = jr as unknown as Parameters<typeof buildJr>[1];
  const chunk = buildJr(ctx, lane, { root: new THREE.Group(), walkable: [] });
  try {
    // Budget: the dress is the only new draw. Flat batches keep the lane's seven existing materials.
    const meshes = chunk.root.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh);
    const dress = meshes.filter(mesh => mesh.name === "jr-island-dress");
    expect(dress).toHaveLength(1);
    const coloured = meshes.filter(mesh => (mesh.material as THREE.MeshBasicMaterial).vertexColors);
    expect(coloured.filter(mesh => !mesh.name.startsWith("jr-metropolitan-deck-")).map(mesh => mesh.name))
      .toEqual(["jr-island-dress"]);
    const flat = meshes.filter(mesh => !(mesh as THREE.InstancedMesh).isInstancedMesh
      && !(mesh.material as THREE.MeshBasicMaterial).vertexColors && !(mesh.material as THREE.MeshBasicMaterial).map);
    expect(new Set(flat.map(mesh => mesh.material)).size).toBe(7);
    const [mesh] = dress as [THREE.Mesh];
    expect(chunk.walkable).not.toContain(mesh);
    expect(chunk.colliders ?? []).not.toContain(mesh);

    const height = bundle.floors.find(floor => floor.id === "jr-1f")!.renderElevationM;
    const columnYs = [47, 58, 82, 90];
    const islands: { left: number; right: number; south: number; north: number; columnX: number; seen: number }[] = [];
    for (let i = 0; i < lane.platforms.length; i += 2) {
      const [west, east] = [lane.platforms[i]!, lane.platforms[i + 1]!];
      const center = (west.centerline![0][0] + east.centerline![0][0]) / 2;
      islands.push({
        left: center - west.width_m!, right: center + east.width_m!, columnX: center + 1.4,
        south: west.centerline![0][1], north: west.centerline![1][1], seen: 0,
      });
    }
    // Stair and escalator flights that open the 1F deck from below.
    const wells = bundle.edges
      .filter(edge => edge.id.startsWith("rail:jr:") && (edge.mode === "stairs" || edge.mode === "escalator"))
      .map(edge => {
        const [a, b] = [edge.geometry[0]!, edge.geometry.at(-1)!];
        const half = edge.mode === "escalator" ? 0.95 : 1.3;
        return { x0: a.x - half, x1: a.x + half, y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y), low: Math.min(a.z!, b.z!), high: Math.max(a.z!, b.z!) };
      })
      .filter(well => well.high === height && well.low < height);
    expect(wells.length).toBeGreaterThan(0);

    const position = mesh.geometry.getAttribute("position");
    const index = mesh.geometry.getIndex()!;
    const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const faults: string[] = [];
    const check = (p: THREE.Vector3) => {
      const x = p.x, y = -p.z, lift = p.y - height;
      const island = islands.find(s => x >= s.left - 0.05 && x <= s.right + 0.05 && y >= s.south - 0.1 && y <= s.north + 0.1);
      if (!island) return faults.push(`off the islands at ${x.toFixed(2)}, ${y.toFixed(2)}`);
      island.seen++;
      const atColumn = Math.abs(x - island.columnX) <= 0.26 && columnYs.some(c => Math.abs(y - c) <= 0.26);
      if (lift > 0.02 && lift < 3 && !atColumn) faults.push(`in walking headroom at ${x.toFixed(2)}, ${y.toFixed(2)} +${lift.toFixed(2)} m`);
      if (lift > 3.7) faults.push(`above the canopy at ${x.toFixed(2)}, ${y.toFixed(2)}`);
      if (lift < 3 && wells.some(w => x > w.x0 + 1e-3 && x < w.x1 - 1e-3 && y > w.y0 + 1e-3 && y < w.y1 - 1e-3)) {
        faults.push(`inside a stair well at ${x.toFixed(2)}, ${y.toFixed(2)}`);
      }
    };
    for (let i = 0; i < index.count; i += 3) {
      corners.forEach((corner, k) => corner.fromBufferAttribute(position, index.getX(i + k)));
      for (const corner of corners) check(corner);
      check(corners[0]!.clone().add(corners[1]!).add(corners[2]!).divideScalar(3));
    }
    expect(faults.slice(0, 5)).toEqual([]);
    // With no Yamanote kit loaded, all four islands are dressed.
    expect(islands.map(island => island.seen > 0)).toEqual([true, true, true, true]);
  } finally {
    chunk.dispose();
  }
});
