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

it("hangs one merged sheet of bilingual platform boards inside each island face, readable both ways above headroom", () => {
  const bundle = stationBundle();
  const written: string[] = [];
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => ({ fillRect() {}, fillText(text: string) { written.push(text); } }) }),
  });
  const ctx = { THREE, bundle, enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  const lane = jr as unknown as Parameters<typeof buildJr>[1];
  const chunk = buildJr(ctx, lane, { root: new THREE.Group(), walkable: [] });
  let disposals = 0;
  try {
    // Budget: the North and Metropolitan gate signs plus one board sheet, however many boards hang.
    const meshes = chunk.root.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh);
    const textured = meshes.filter(mesh => !(mesh as THREE.InstancedMesh).isInstancedMesh
      && (mesh.material as THREE.MeshBasicMaterial).map);
    const sheets = textured.filter(mesh => mesh.name === "jr-platform-boards");
    expect([sheets.length, textured.length]).toEqual([1, 3]);
    const [sheet] = sheets as [THREE.Mesh];
    expect(chunk.walkable).not.toContain(sheet);
    expect(chunk.colliders ?? []).not.toContain(sheet);
    const map = (sheet.material as THREE.MeshBasicMaterial).map!;
    const release = map.dispose.bind(map);
    map.dispose = () => { disposals++; release(); };

    const height = bundle.floors.find(floor => floor.id === "jr-1f")!.renderElevationM;
    const soffit = height + 3.65 - 0.42;
    const columnYs = [47, 58, 82, 90];
    const islands = [];
    for (let i = 0; i < lane.platforms.length; i += 2) {
      const [west, east] = [lane.platforms[i]!, lane.platforms[i + 1]!];
      const center = (west.centerline![0][0] + east.centerline![0][0]) / 2;
      islands.push({ west, east, center, columnX: center + 1.4, left: center - west.width_m!, right: center + east.width_m!,
        south: west.centerline![0][1], north: west.centerline![1][1] });
    }
    const wells = bundle.edges
      .filter(edge => edge.id.startsWith("rail:jr:") && (edge.mode === "stairs" || edge.mode === "escalator"))
      .map(edge => {
        const [a, b] = [edge.geometry[0]!, edge.geometry.at(-1)!];
        const half = edge.mode === "escalator" ? 0.95 : 1.3;
        return { x0: a.x - half, x1: a.x + half, y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y), high: Math.max(a.z!, b.z!) };
      })
      .filter(well => well.high === height);

    const position = sheet.geometry.getAttribute("position");
    const uv = sheet.geometry.getAttribute("uv");
    const index = sheet.geometry.getIndex()!;
    const faults: string[] = [];
    const lettered = { south: 0, north: 0 };
    const enu = (k: number) => new THREE.Vector3(position.getX(k), -position.getZ(k), position.getY(k));
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const [a, b, c] = ids.map(enu) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      for (const p of [a, b, c]) {
        const at = `${p.x.toFixed(2)}, ${p.y.toFixed(2)} +${(p.z - height).toFixed(2)} m`;
        // Under the roof slab of an island, never out over the track.
        const island = islands.find(s => p.x >= s.left + 0.65 - 1e-3 && p.x <= s.right - 0.65 + 1e-3 && p.y >= s.south && p.y <= s.north);
        if (!island) faults.push(`outside a roofed island at ${at}`);
        if (p.z - height < 2.15 - 1e-6) faults.push(`in walking headroom at ${at}`);
        if (p.z > soffit + 1e-4) faults.push(`through the rafter soffit at ${at}`);
        if (wells.some(w => p.x > w.x0 && p.x < w.x1 && p.y > w.y0 && p.y < w.y1)) faults.push(`over a stair well at ${at}`);
        if (island && Math.abs(p.x - island.columnX) < 0.12 && columnYs.some(y => Math.abs(p.y - y) < 0.12)) {
          faults.push(`inside a column at ${at}`);
        }
      }
      const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const us = ids.map(k => uv.getX(k)), vs = ids.map(k => uv.getY(k));
      const spread = Math.max(...us) - Math.min(...us) + Math.max(...vs) - Math.min(...vs);
      if (Math.abs(normal.y) < 0.9) {
        // Edges, tops, soffits and rods sample one flat swatch: no squeezed lettering on any edge.
        if (spread > 1e-6) faults.push(`lettering on an edge face near ${a.x.toFixed(2)}, ${a.y.toFixed(2)}`);
        continue;
      }
      if (spread < 1e-6) continue;
      lettered[normal.y < 0 ? "south" : "north"]++;
      // Text runs to the viewer's right: east when read looking north (south face), west when read looking south.
      const xs = [a.x, b.x, c.x];
      const west = xs.indexOf(Math.min(...xs)), east = xs.indexOf(Math.max(...xs));
      if (Math.sign(us[east]! - us[west]!) !== -Math.sign(normal.y)) faults.push(`mirrored lettering near ${a.x.toFixed(2)}, ${a.y.toFixed(2)}`);
    }
    expect(faults.slice(0, 5)).toEqual([]);

    const boards = sheet.userData.boards as { platform: string; number: string; x0: number; x1: number; y: number; bottom: number; trackWest: boolean }[];
    // Two lettered triangles per face, one face each way along the platform, for every board.
    expect(lettered).toEqual({ south: boards.length * 2, north: boards.length * 2 });
    for (const island of islands) {
      for (const platform of [island.west, island.east]) {
        const own = boards.filter(board => board.platform === platform.id);
        const arrival = (platform.centerline![0][1] + platform.centerline![1][1]) / 2;
        // From the platform arrival, a board hangs ahead within 15 m whichever way along the platform the rider looks.
        expect([own.some(o => o.y > arrival && o.y - arrival < 15), own.some(o => o.y < arrival && arrival - o.y < 15)],
          platform.id).toEqual([true, true]);
        for (const board of own) {
          expect(board.number).toBe(String(platform.number));
          expect(board.trackWest).toBe(platform === island.west);
          // Each board stays in its own face's half of the island.
          expect(platform === island.west ? board.x1 <= island.center : board.x0 >= island.center).toBe(true);
          expect(board.bottom - height).toBeGreaterThanOrEqual(2.15);
        }
      }
    }
    // The narrow 1/2 island gets shorter boards than the wide islands.
    const span = (ids: string[]) => boards.filter(board => ids.includes(board.platform)).map(board => board.x1 - board.x0);
    expect(Math.max(...span(["jr-platform-1", "jr-platform-2"]))).toBeLessThan(Math.min(...span(["jr-platform-3", "jr-platform-4"])));

    // No board shares a rafter bay with a lamp run.
    const dress = meshes.find(mesh => mesh.name === "jr-island-dress")!;
    const dressPosition = dress.geometry.getAttribute("position"), colour = dress.geometry.getAttribute("color");
    for (let k = 0; k < dressPosition.count; k++) {
      if (colour.getX(k) < 0.99 || colour.getY(k) < 0.9) continue;
      const x = dressPosition.getX(k), y = -dressPosition.getZ(k);
      const hit = boards.find(board => x > board.x0 - 0.1 && x < board.x1 + 0.1 && Math.abs(y - board.y) < 0.3);
      if (hit) faults.push(`lamp at ${x.toFixed(2)}, ${y.toFixed(2)} meets board ${hit.number}`);
    }
    expect(faults.slice(0, 5)).toEqual([]);

    // Live labels only: station, service names, codes and numbers; no directions, times or neighbouring stations.
    const text = written.join(" ");
    for (const label of ["池袋", "IKEBUKURO", "埼京線", "湘南新宿ライン", "山手線", "SAIKYO LINE", "JA", "12", "JY", "13"]) {
      expect(written).toContain(label);
    }
    for (const number of ["1", "2", "3", "4", "5", "6", "7", "8"]) expect(written).toContain(number);
    expect(text).not.toMatch(/方面|行き|発車|時刻|\bfor\b|→|←/);
  } finally {
    chunk.dispose();
  }
  expect(disposals).toBeGreaterThan(0);
});
