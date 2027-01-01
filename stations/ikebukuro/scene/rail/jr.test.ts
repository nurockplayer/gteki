import { readFileSync } from "node:fs";
import { WALKER_BODY, type SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import { createRouter } from "../../../../packages/navigation/src/index.ts";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import jr from "../../data/rail/jr.json";
import { buildRailScene, railBundle } from "../rail.ts";
import { buildFenceCollider } from "../fences.ts";
import accessFences from "../access_fences.json";
import buildJr from "./jr.ts";
import { IK56 } from "../../../shared/yamanote/graphics.ts";
import { dressIkebukuroCentral } from "../../../../apps/web/src/explorer/astraIkebukuro.ts";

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
    // From the foot of the 5/6 stair the lane is open, but neither turn
    // exposes the gap between the paid walk and the oblique public slab.
    const ray = new THREE.Raycaster();
    const hit = (x: number, north: number, dx: number, dn: number, reach: number) => {
      ray.set(new THREE.Vector3(x, 28.65, -north), new THREE.Vector3(dx, 0, -dn));
      ray.far = reach;
      return ray.intersectObjects(chunk.colliders)[0]?.distance;
    };
    // The outer lip meets a different surveyed floor triangle from the gate.
    for (const dx of [-.02, .02]) {
      ray.set(new THREE.Vector3(-27.399 + dx, 28.65, -85.3), new THREE.Vector3(0, -1, 0));
      ray.far = 1;
      expect(ray.intersectObject(root.getObjectByName("floor")!).length > 0).toBe(dx < 0);
    }
    for (const x of [-27.38, -26, -21, -15.4, -12.6, -7, 0, 5.6]) {
      expect(hit(x, 84, 0, 1, 2)).toBeCloseTo(1.3, 3);
      ray.set(new THREE.Vector3(x, 28.65, -84), new THREE.Vector3(0, 1, 0));
      expect(ray.intersectObjects(chunk.colliders)[0]?.distance).toBeCloseTo(1.71, 3);
    }
    for (const x of [-14, 7]) {
      expect(hit(x, 84, 0, 1, 8)).toBeUndefined();
      for (const dx of [-1, 1]) {
        // The existing 80 mm handrail projects 40 mm into the flight.
        expect(hit(x, 86, dx, 0, 2)).toBeCloseTo(1.26, 3);
        expect(hit(x, 89, dx, 0, 2)).toBeCloseTo(1.3, 3);
      }
    }
    // Approach and leave the 7/8 turn in both directions, including
    // the walker's shoulders at the end of the paid passage.
    for (const dy of [-WALKER_BODY.radiusM, 0, WALKER_BODY.radiusM]) {
      expect(hit(-14, 84 + dy, 1, 0, 21 + WALKER_BODY.radiusM)).toBeUndefined();
      expect(hit(7, 84 + dy, -1, 0, 21)).toBeUndefined();
      expect(hit(7 + dy, 84, 0, 1, 8)).toBeUndefined();
      expect(hit(7 + dy, 92, 0, -1, 8)).toBeUndefined();
    }
    expect(hit(-14, 83.7, 1, 0, 22)).toBeCloseTo(21.46, 3);
    for (const side of [-1, 1]) {
      expect(hit(-14, 81.5, side, 0, 2)).toBeCloseTo(1.3, 3);
      expect(hit(-14 + side * 2.5, 84, 0, -1, 2)).toBeCloseTo(1.3, 3);
      expect(hit(-14 + side, 84, 0, -1, 6)).toBeUndefined();
      expect(hit(-14, 84, side, 0, 4)).toBeUndefined();
      // Compare the end of each return to the GLB floor, independently of
      // the builder's two source vertices. The west and east lips differ.
      const x = -14 + side * 1.31;
      const lip = 78 + hit(x, 78, 0, 1, 4)!;
      for (const delta of [-.05, .05]) {
        ray.set(new THREE.Vector3(x, 28.65, -lip - delta), new THREE.Vector3(0, -1, 0));
        expect(ray.intersectObject(root.getObjectByName("floor")!).length > 0).toBe(delta < 0);
      }
      ray.set(new THREE.Vector3(-14 + side * 2.5, 28.65, -82), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObjects(chunk.walkable)).toHaveLength(0);
    }
  } finally {
    chunk.dispose();
  }
});

it("opens the B1 finish over the JR stairs with the slab and restores it on unload", async () => {
  const loader = new GLTFLoader().register(() => ({ name: "headless-textures", loadTexture: async () => new THREE.Texture() }));
  const bytes = readFileSync(new URL("../../gteki/assets/ikebukuro_b1_lit.glb", import.meta.url));
  const root = new THREE.Group();
  root.add((await loader.parseAsync(new Uint8Array(bytes).buffer, "")).scene);
  root.updateMatrixWorld(true);
  // A live cut can leave triangle soup instead of 36 indices per lamp.
  // The hall dresser cannot hide these by fixture centre, so the JR cut must.
  const fixtures = root.getObjectByName("light_fixtures") as THREE.Mesh;
  fixtures.geometry = fixtures.geometry.toNonIndexed();
  const undo = dressIkebukuroCentral(root, new THREE.PerspectiveCamera(), "", true)!;
  const panels = root.children.filter(o => o.name === "astra-ikb-soffit") as THREE.Mesh[];
  const covered = (x: number, north: number) => {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 31.95, -north), new THREE.Vector3(0, -1, 0), 0, 2.5);
    // The visible skin deliberately opts out of picking. Intersect the geometry itself.
    const hits: THREE.Intersection[] = [];
    for (const mesh of panels) THREE.Mesh.prototype.raycast.call(mesh, ray, hits);
    return hits.length > 0;
  };
  const stair = () => covered(-55.12, 90.12);
  const lamp = () => new THREE.Raycaster(new THREE.Vector3(-54.5, 31.95, -90), new THREE.Vector3(0, -1, 0), 0, 2.5)
    .intersectObject(fixtures).length > 0;
  expect(lamp()).toBe(true);
  expect(stair()).toBe(true);
  stubCanvas();
  const ctx = { THREE, bundle: stationBundle(), enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  const chunk = buildJr(ctx, jr as unknown as Parameters<typeof buildJr>[1], { root, walkable: [] });
  try {
    expect(stair()).toBe(false);
    expect(lamp()).toBe(false);
    expect(covered(-14, 80)).toBe(true);
    for (const edge of ctx.bundle.edges) {
      if (!edge.id.startsWith("rail:jr:") || edge.mode !== "stairs") continue;
      const a = edge.geometry[0]!, b = edge.geometry.at(-1)!;
      if (Math.min(a.z!, b.z!) >= 30) continue;
      for (const dx of [-1, 0, 1]) for (let i = 1; i < 20; i++) {
        expect(covered(a.x + dx, a.y + (b.y - a.y) * i / 20), edge.id).toBe(false);
      }
    }
  } finally {
    chunk.dispose();
    try { expect([stair(), lamp()]).toEqual([true, true]); } finally { undo(); }
  }
}, 20_000);

it("opens the visual fence at the B1 gate lanes only and restores the instances on unloading JR", () => {
  stubCanvas();
  const ctx = { THREE, bundle: stationBundle(), enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  const root = new THREE.Group();
  // A continuous panel across each lane, with both ends outside its aperture.
  const lanes = [[-14, 79.72, 27.91], [-23.74, 56.75, 27.91], [-69.5, -28.89, 27.58]] as const;
  const panels = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 1.4, 0.06), new THREE.MeshBasicMaterial(), lanes.length);
  panels.userData.gteki_role = "kit_fence_rail";
  panels.position.x = 8;
  lanes.forEach(([x, y, z], i) => panels.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x - panels.position.x, z + 0.65, -y)));
  root.add(panels);
  root.updateMatrixWorld();
  const blocked = (offset: number, rise: number) => lanes.map(([x, y, z]) =>
    new THREE.Raycaster(new THREE.Vector3(x + offset, z + rise, -y - 1), new THREE.Vector3(0, 0, 1), 0, 2)
      .intersectObject(panels, true).length > 0);
  expect(blocked(0, 0.73)).toEqual([true, true, true]);
  const chunk = buildJr(ctx, jr as unknown as Parameters<typeof buildJr>[1], { root, walkable: [] });
  try {
    expect(panels.children).toHaveLength(1);
    for (const x of [-1.2, 0, 1.2]) for (const rise of [0.01, 0.73, 1.3]) {
      expect(blocked(x, rise)).toEqual([false, false, false]);
    }
    for (const x of [-1.7, 1.7]) expect(blocked(x, 0.73)).toEqual([true, true, true]);
  } finally {
    chunk.dispose();
  }
  expect(panels.children).toHaveLength(0);
  expect(blocked(0, 0.73)).toEqual([true, true, true]);
  panels.geometry.dispose();
  panels.material.dispose();
  panels.dispose();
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

it("puts only the kit's two-case boards over the 5/6 island and keeps the neighbouring islands' boards", () => {
  const bundle = stationBundle();
  const written: string[] = [];
  const ink = new Proxy({}, {
    get: (_, key) => key === "measureText" ? () => ({ width: 10 })
      : key === "createRadialGradient" || key === "createLinearGradient" ? () => ({ addColorStop() {} })
      : key === "fillText" ? (text: string) => { written.push(String(text)); }
      : () => undefined,
    set: () => true,
  });
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ink }) });
  // The Explorer's build: previewNext gives the 5/6 island the shared Yamanote kit beside the lane's own island work.
  const ctx = { THREE, bundle, enuToRenderer: ({ x, y, z }) => [x, z, -y], previewNext: true } as SceneContext;
  const lane = jr as unknown as Parameters<typeof buildJr>[1];
  const chunk = buildJr(ctx, lane, { root: new THREE.Group(), walkable: [] });
  try {
    const sheet = chunk.root.children.find((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.name === "jr-platform-boards");
    expect(sheet).toBeDefined();
    const boards = sheet!.userData.boards as { platform: string; number: string; x0: number; x1: number; y: number; bottom: number; top: number; trackWest: boolean }[];
    const height = bundle.floors.find(floor => floor.id === "jr-1f")!.renderElevationM;
    const islands = [];
    for (let i = 0; i < lane.platforms.length; i += 2) {
      const [west, east] = [lane.platforms[i]!, lane.platforms[i + 1]!];
      const center = (west.centerline![0][0] + east.centerline![0][0]) / 2;
      islands.push({ west, east, center, left: center - west.width_m!, right: center + east.width_m!,
        south: west.centerline![0][1], north: west.centerline![1][1] });
    }
    const overIsland = (island: (typeof islands)[number], b: (typeof boards)[number]) => {
      const x = (b.x0 + b.x1) / 2;
      return x >= island.left && x <= island.right && b.y >= island.south && b.y <= island.north;
    };
    const yamanote = islands.find(i => i.west.number === 5 && i.east.number === 6)!;
    // The lane hangs no board and no hanger over the 5/6 island: the kit's two-case boards are the only ones there.
    expect(boards.filter(b => overIsland(yamanote, b))).toEqual([]);
    // The neighbouring islands keep their lane boards on both platform faces.
    for (const island of islands.filter(i => i !== yamanote)) {
      for (const platform of [island.west, island.east]) {
        expect(boards.some(b => b.platform === platform.id && overIsland(island, b)), platform.id).toBe(true);
      }
    }
    // The kit's two-case boards are built over the island: 5 west and 6 east, a set in view along its whole length.
    const middle = (yamanote.south + yamanote.north) / 2;
    const kit = chunk.root.children.find((o): o is THREE.Group => o instanceof THREE.Group
      && Math.abs(o.position.x - yamanote.center) < 1e-6 && Math.abs(o.position.y - height) < 1e-6
      && Math.abs(o.position.z + middle) < 1e-6);
    expect(kit).toBeDefined();
    chunk.root.updateMatrixWorld(true);
    const faceYs: number[] = [], faceXs = new Set<number>();
    kit!.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !(mesh.material as THREE.MeshBasicMaterial).map) return;
      if (Math.abs(mesh.scale.x - IK56.screenW) > 1e-6 || Math.abs(mesh.scale.y - IK56.screenH) > 1e-6) return;
      faceYs.push(-mesh.getWorldPosition(new THREE.Vector3()).z);
      faceXs.add(mesh.getWorldPosition(new THREE.Vector3()).x - yamanote.center);
    });
    expect(faceXs.size).toBe(2);
    expect(Math.min(...faceXs)).toBeLessThan(0);
    expect(Math.max(...faceXs)).toBeGreaterThan(0);
    const sorted = faceYs.sort((a, b) => a - b);
    const clusters: number[][] = [];
    for (const y of sorted) {
      if (!clusters.length || y - clusters[clusters.length - 1]!.at(-1)! > 0.5) clusters.push([y]);
      else clusters[clusters.length - 1]!.push(y);
    }
    const sets = clusters.map(c => c.reduce((a, b) => a + b, 0) / c.length);
    expect(sets.length).toBe(5);
    let worst = Math.max(sets[0]! - yamanote.south, yamanote.north - sets[sets.length - 1]!);
    for (let i = 1; i < sets.length; i++) worst = Math.max(worst, (sets[i]! - sets[i - 1]!) / 2);
    expect(worst).toBeLessThanOrEqual(9.75);
  } finally {
    chunk.dispose();
  }
});

type NorthOpening = { from: [number, number]; to: [number, number]; floorZ: number; headZ: number; publicNormal: [number, number] };
type NorthGate = { id: string; position: [number, number, number]; approachNodeId?: string; opening?: NorthOpening };
/** The measured North Passage opening: unit along-span t, public normal n, threshold P and signed depth (+ = public). */
const northOpening = () => {
  const gates = (jr as unknown as { gates: NorthGate[] }).gates;
  const pub = gates.find(g => g.id === "jr-north-public")!, paid = gates.find(g => g.id === "jr-north-paid")!;
  const o = pub.opening!, span = Math.hypot(o.to[0] - o.from[0], o.to[1] - o.from[1]);
  const t = [(o.to[0] - o.from[0]) / span, (o.to[1] - o.from[1]) / span] as const;
  const k = Math.hypot(...o.publicNormal), n = [o.publicNormal[0] / k, o.publicNormal[1] / k] as const;
  const [px, py] = pub.position;
  const depth = (x: number, y: number) => (x - o.from[0]) * n[0] + (y - o.from[1]) * n[1];
  const along = (x: number, y: number) => (x - o.from[0]) * t[0] + (y - o.from[1]) * t[1];
  const cross = (x: number, y: number) => (x - px) * n[1] - (y - py) * n[0];
  return { pub, paid, o, span, t, n, depth, along, cross };
};

it("starts North at the public node g_jr_n before the measured opening, with only paid preview geometry behind it", () => {
  const bundle = stationBundle();
  const { pub, paid, o, span, t, n, depth, along, cross } = northOpening();
  // The given public normal is the opening's left normal, and the threshold node sits on the opening, inside its span.
  expect(Math.abs(t[0] * n[0] + t[1] * n[1])).toBeLessThan(0.002);
  expect(-t[1] * n[0] + t[0] * n[1]).toBeGreaterThan(0.999);
  expect(Math.abs(depth(pub.position[0], pub.position[1])), "threshold on the opening line").toBeLessThan(0.005);
  const a = along(pub.position[0], pub.position[1]);
  expect(a > 1.3 && a < span - 1.3, `threshold ${a.toFixed(2)} m along a ${span.toFixed(2)} m opening`).toBe(true);
  expect([pub.position[2], paid.position[2]]).toEqual([o.floorZ, o.floorZ]);

  // Public side: g_jr_n is the real anchor in front of the opening, on the same normal as the paid approach.
  expect(pub.approachNodeId).toBe("g_jr_n");
  const g = bundle.nodes.find(node => node.id === "g_jr_n")?.position;
  expect(g, "g_jr_n must be in the staged public graph").toBeDefined();
  expect([g!.x, g!.y, g!.z]).toEqual([6.5, 144.5, 27.58]);
  expect(depth(g!.x, g!.y)).toBeGreaterThan(0.5);
  expect(Math.abs(cross(g!.x, g!.y))).toBeLessThan(0.01);
  const rail = bundle.edges.filter(edge => edge.id.startsWith("rail:jr:"));
  expect(rail.filter(edge => edge.from === "n_h" || edge.to === "n_h")).toEqual([]);
  // The POI connector g_jr_n stands in for jr-north-public: one gate edge, through the threshold point, and no zero-length link.
  expect(bundle.nodes.some(node => node.id === "jr-north-public")).toBe(false);
  expect(rail.filter(edge => edge.from === "g_jr_n" || edge.to === "g_jr_n").map(edge => edge.id)).toEqual(["rail:jr:g_jr_n__jr-north-paid"]);
  const gate = rail.find(edge => edge.id === "rail:jr:g_jr_n__jr-north-paid")!;
  expect(gate).toMatchObject({ mode: "gate", crossesFareBoundary: true, to: "jr-north-paid" });
  expect(gate.geometry.map(p => [p.x, p.y, p.z])).toEqual([[6.5, 144.5, 27.58], pub.position, paid.position]);
  expect(rail.filter(edge => edge.lengthM! < 0.01).map(edge => edge.id)).toEqual([]);

  // Paid side: the gate runs straight along the opposite normal, then each approach grades up to its unchanged stair foot.
  expect(depth(paid.position[0], paid.position[1])).toBeLessThan(-3);
  expect(Math.abs(cross(paid.position[0], paid.position[1]))).toBeLessThan(0.01);
  const approaches = rail.filter(edge => edge.from === "jr-north-paid" && edge.mode === "walk");
  // Only the 5-6 and 7-8 stair feet lie east of the public Apple Road floor.
  expect(approaches.map(edge => edge.to).sort()).toEqual(["5-6", "7-8"].map(i => `jr-island-${i}-north-bottom`));
  for (const i of ["1-2", "3-4"]) {
    const prefix = `jr-island-${i}-north-`;
    expect(bundle.nodes.filter(node => node.id.startsWith(prefix))).toEqual([]);
    expect(rail.filter(edge => edge.from.startsWith(prefix) || edge.to.startsWith(prefix))).toEqual([]);
    expect(jr.connectors.filter(edge => edge.from.startsWith(prefix) || edge.to.startsWith(prefix))).toEqual([]);
  }
  for (const [pair, stairX, centre, centralX] of [["5-6", -23.1, -19, -14], ["7-8", -2.0999999999999996, 2, 7]] as const) {
    const island = `jr-island-${pair}`, foot = `${island}-north-bottom`, top = `${island}-north-top`, join = `${island}-north-join`;
    expect(rail.filter(edge => edge.from === foot || edge.to === foot).map(e => [e.from, e.to, e.mode, e.paid])).toEqual([
      ["jr-north-paid", foot, "walk", true], [foot, top, "stairs", true],
    ]);
    // Their shared centreline starts at the old Central 2 bend. Neither approach cuts across the island.
    const walks = rail.filter(edge => edge.from === join || edge.to === join);
    expect(walks.map(edge => [edge.from, edge.to, edge.mode, edge.paid])).toEqual([
      [top, join, "walk", true], [`${island}-central-2-top`, join, "walk", true], [join, island, "walk", true],
    ]);
    expect(walks.map(edge => edge.geometry.map(p => [p.x, p.y, p.z]))).toEqual([
      [[stairX, 101, 32.21], [stairX, 99, 32.21], [centre, 99, 32.21], [centre, 97, 32.21]],
      [[centralX, 95, 32.21], [centralX, 97, 32.21], [centre, 97, 32.21]],
      [[centre, 97, 32.21], [centre, 64, 32.21]],
    ]);
  }
  const publicEdges = bundle.edges.filter(edge => !edge.id.startsWith("rail:") && edge.geometry.length > 1);
  const gap = (p: { x: number; y: number; z: number | null }) => Math.min(...publicEdges.flatMap(edge => edge.geometry.slice(1).map((b, i) => {
    const a = edge.geometry[i]!;
    if (Math.abs((a.z! + b.z!) / 2 - p.z!) > 2) return Infinity;
    const dx = b.x - a.x, dy = b.y - a.y, s = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - s * dx, p.y - a.y - s * dy);
  })));
  for (const edge of approaches) {
    const [start, turn] = edge.geometry as [typeof edge.geometry[number], typeof edge.geometry[number]];
    expect(Math.abs(cross(turn.x, turn.y)), `${edge.to} leaves on the opposite normal`).toBeLessThan(0.01);
    expect(depth(turn.x, turn.y)).toBeLessThan(depth(start.x, start.y));
    const foot = edge.geometry.at(-1)!;
    expect(foot.x).toBeCloseTo(edge.to.includes("5-6") ? -23.1 : -2.1, 9);
    expect([foot.y, foot.z], edge.to).toEqual([114, 28.45]);
    for (let i = 1; i < edge.geometry.length; i++) {
      const p = edge.geometry[i - 1]!, q = edge.geometry[i]!;
      expect(q.z! - p.z!, `${edge.to} climbs only`).toBeGreaterThanOrEqual(0);
      expect((q.z! - p.z!) / Math.hypot(q.x - p.x, q.y - p.y), `${edge.to} grade`).toBeLessThanOrEqual(1 / 12);
    }
    for (const p of edge.geometry) {
      expect(depth(p.x, p.y), `${edge.to} stays behind the opening`).toBeLessThan(0);
      expect(gap(p), `${edge.to} keeps clear of the public graph at ${p.x}, ${p.y}`).toBeGreaterThan(3);
    }
  }
});

it("routes g_jr_n to all eight faces across the North threshold once, then on paid JR edges only", () => {
  const bundle = stationBundle(), router = createRouter(bundle), byId = new Map(bundle.edges.map(edge => [edge.id, edge]));
  for (const number of [1, 2, 3, 4, 5, 6, 7, 8]) for (const [from, to] of [["g_jr_n", `jr-platform-${number}`], [`jr-platform-${number}`, "g_jr_n"]]) {
    const route = router.route([from!], [to!]);
    expect(route.ok, `${from} to ${to}`).toBe(true);
    if (!route.ok) continue;
    const ids = route.steps.map(step => step.edgeId), at = ids.indexOf("rail:jr:g_jr_n__jr-north-paid");
    expect(route.steps.filter(step => step.mode === "gate").map(step => step.edgeId), `${from} to ${to}`).toEqual(["rail:jr:g_jr_n__jr-north-paid"]);
    const paidSide = from === "g_jr_n" ? ids.slice(at + 1) : ids.slice(0, at);
    expect(paidSide.filter(id => !id.startsWith("rail:jr:") || byId.get(id)!.paid !== true), `${from} to ${to}`).toEqual([]);
    expect(paidSide.filter(id => /-north-bottom__/.test(id))).toHaveLength(1);
    if (number <= 4) {
      expect(paidSide.some(id => id.includes("-central-2-top__") && id.endsWith("-north-join"))).toBe(true);
      expect(paidSide.some(id => id.includes("-north-join__"))).toBe(false);
    }
  }
});

it("keeps the JR labels through all four decks, southern lifts and flights, excluding tracks and open wells", async () => {
  stubCanvas();
  const bundle = stationBundle();
  const ctx = { THREE, bundle, enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  const scene = await buildRailScene(ctx, () => ({ root: new THREE.Group(), walkable: [], dispose() {} }));
  try {
    const at = (x: number, north: number, height = 32.21) => new THREE.Vector3(x, height, -north);
    const here = at(-13.65, 65);
    expect(scene.labelFloorsAt?.(here)).toBeNull();
    expect(scene.labelRangeAt?.(here)).toBeNull();
    const loaded = new Promise<void>(resolve => { ctx.mountChunk = () => resolve(); });
    scene.approach!(here);
    await loaded;
    for (const platform of jr.platforms) {
      const p = bundle.nodes.find(n => n.id === platform.id)!.position;
      expect(scene.labelFloorsAt?.(at(p.x, p.y, p.z!))?.has("jr-1f"), platform.id).toBe(true);
    }
    const lifts = jr.waypoints.filter(w => w.id.endsWith("-south-lift-top"));
    expect(lifts).toHaveLength(4);
    for (const { position: [x, y] } of lifts) {
      for (const north of [y!, y! + 1.2, 32, 34.99]) {
        expect(scene.labelFloorsAt?.(at(x!, north))?.has("jr-1f")).toBe(true);
      }
      expect(scene.labelFloorsAt?.(at(x! + 1.4, 32))).toBeNull();
    }
    expect(scene.labelFloorsAt?.(at(-9, 65))).toBeNull();
    expect(scene.labelFloorsAt?.(at(-14, 70.2, 27.91))).toBeNull();
    expect(scene.labelFloorsAt?.(at(-14, 105))).toBeNull();
    const flight = bundle.edges.find(e => e.mode === "stairs" && e.id.startsWith("rail:jr:") &&
      e.geometry?.some(p => p.z === 32.21) && e.geometry.some(p => p.z! < 32))!.geometry!;
    const a = flight[0]!, b = flight.at(-1)!;
    const mid = at((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z! + b.z!) / 2);
    expect(scene.labelFloorsAt?.(mid)?.has("jr-1f")).toBe(true);
    expect(scene.labelFloorsAt?.(mid)?.has("b1")).toBe(true);
    expect(scene.labelFloorsAt?.(mid)?.has("street")).toBe(false);
    expect(scene.labelRangeAt?.(mid)).toBe(28);
    expect(scene.labelRangeAt?.(at(-55.15, 90, 30.42))).toBe(28);
    expect(scene.labelRangeAt?.(at(-14, 70.2, 27.91))).toBeNull();
    expect(scene.labelFloorsAt?.(at((a.x + b.x) / 2, (a.y + b.y) / 2))).toBeNull();
  } finally {
    scene.dispose();
  }
});

it("preloads the JR module while the base scene builds but mounts only on approach", async () => {
  const imported = vi.fn(), build = vi.fn(() => ({ root: new THREE.Group(), walkable: [], dispose() {} }));
  vi.doMock("./jr.ts", () => { imported(); return { default: build }; });
  const bundle = stationBundle();
  const ctx = { THREE, bundle, railArrivalNode: "jr-island-7-8", enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  try {
    const scene = await buildRailScene(ctx, async () => {
      await vi.dynamicImportSettled();
      expect(imported).toHaveBeenCalledOnce();
      expect(build).not.toHaveBeenCalled();
      return { root: new THREE.Group(), walkable: [], dispose() {} };
    });
    expect(build).not.toHaveBeenCalled();
    const here = new THREE.Vector3(-13.65, 32.21, -65);
    scene.approach!(here);
    await scene.railLoadingAt!(here);
    expect(build).toHaveBeenCalledOnce();
    scene.dispose();
  } finally {
    vi.doUnmock("./jr.ts");
  }
});

it("mounts on the surveyed North alias with no eager patch on the public concourse", async () => {
  const bundle = stationBundle(), root = new THREE.Group(), dispose = vi.fn();
  const ctx = { THREE, bundle, enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  const mounted = await buildRailScene(ctx, () => ({ root, walkable: [], dispose }));
  try {
    expect(mounted.walkable).toEqual([]);
    expect(root.children).toEqual([]);
  } finally {
    mounted.dispose();
  }
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("hangs the North board square to the measured opening, under its head, with the walk and the survey opening clear", async () => {
  const bundle = stationBundle();
  const { pub, o, n, t, span, along, depth } = northOpening();
  const loader = new GLTFLoader().register(() => ({ name: "headless-survey-textures", loadTexture: async () => new THREE.Texture() }));
  const bytes = readFileSync(new URL("../../gteki/assets/ikebukuro_b1_lit.glb", import.meta.url));
  const { scene: root } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  const role = (name: string) => {
    const mesh = root.getObjectByName(name) as THREE.Mesh;
    mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    return mesh;
  };
  const [floor, wall, barriers, ceiling] = ["floor", "wall", "barriers", "ceiling"].map(role) as THREE.Mesh[];
  root.updateMatrixWorld(true);
  const [px, py] = pub.position;
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
  const across = (lateral: number, rise: number) =>
    new THREE.Raycaster(at(px + 2 * n[0] + lateral * t[0], py + 2 * n[1] + lateral * t[1], o.floorZ + rise), new THREE.Vector3(-n[0], 0, n[1]), 0, 4);
  const lanes = [-1.3, -0.65, 0, 0.65, 1.3], rises = [0.25, 1, 1.7, 2.05];

  // The survey itself is open where the approach crosses, its floor is the measured TP and no public floor lies behind.
  for (const lateral of lanes) for (const rise of rises) {
    expect(across(lateral, rise).intersectObjects([wall!, barriers!]).length, `survey blocks ${lateral}, ${rise}`).toBe(0);
  }
  const down = (x: number, y: number, z: number) => new THREE.Raycaster(at(x, y, z + 1), new THREE.Vector3(0, -1, 0), 0, 2.5).intersectObject(floor!);
  expect(Math.abs(1 - down(px + 0.5 * n[0], py + 0.5 * n[1], o.floorZ)[0]!.distance)).toBeLessThan(0.1);
  for (const edge of bundle.edges.filter(e => e.id.startsWith("rail:jr:jr-north-p") || e.id === "rail:jr:g_jr_n__jr-north-paid")) {
    for (let i = 1; i < edge.geometry.length; i++) {
      const p = edge.geometry[i - 1]!, q = edge.geometry[i]!, steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y));
      for (let s = 0; s <= steps; s++) {
        const x = p.x + (q.x - p.x) * s / steps, y = p.y + (q.y - p.y) * s / steps, z = p.z! + (q.z! - p.z!) * s / steps;
        if (depth(x, y) < -1.5) expect(down(x, y, z), `public floor under the paid approach at ${x.toFixed(1)}, ${y.toFixed(1)}`).toEqual([]);
      }
    }
  }

  stubCanvas();
  const ctx = { THREE, bundle, enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  const portal = role("portals");
  portal.userData.gteki_role = "portal_beyond";
  const fence = buildFenceCollider(THREE, accessFences.fences, at);
  const panel = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 1.3, 0.04), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 1);
  panel.userData.gteki_role = "kit_fence_rail";
  panel.setMatrixAt(0, new THREE.Matrix4().makeRotationY(Math.atan2(t[1], t[0]))
    .setPosition(at(px + 0.4 * n[0], py + 0.4 * n[1], o.floorZ + 0.65)));
  root.add(panel);
  const boundary = [portal, fence, panel];
  for (const mesh of boundary) expect(across(0, 1).intersectObject(mesh).length).toBeGreaterThan(0);
  const chunk = buildJr(ctx, jr as unknown as Parameters<typeof buildJr>[1], { root, walkable: [floor!], colliders: [portal, fence] });
  try {
    chunk.root.updateMatrixWorld(true);
    // The temporary fence and portal open only inside the paid deck's width, including the oblique margins.
    for (const mesh of boundary) {
      for (const lateral of [-1.28, 0, 1.28]) expect(across(lateral, 1).intersectObject(mesh)).toEqual([]);
      for (const lateral of [-1.32, 1.32]) expect(across(lateral, 1).intersectObject(mesh).length).toBeGreaterThan(0);
    }
    const ground = (x: number, y: number, z: number, far = 2) =>
      new THREE.Raycaster(at(x, y, z + 1), new THREE.Vector3(0, -1, 0), 0, far).intersectObjects(chunk.walkable);
    // Probe 5 mm on each side of the actual GLB lip (~0.10 m ahead of the via), not just the centre line.
    for (const lateral of [-1.25, 0, 1.25]) for (const d of [1.6, 0.105, 0.095, 0, -1, -5.3]) {
      const x = px + d * n[0] + lateral * t[0], y = py + d * n[1] + lateral * t[1];
      const survey = down(x, y, o.floorZ), deck = ground(x, y, o.floorZ);
      expect([survey.length > 0, deck.length > 0], `floor at ${lateral}, ${d}`).toEqual([d > 0.1, d < 0.1]);
      expect((survey[0] ?? deck[0])!.point.y).toBeCloseTo(o.floorZ, 4);
    }
    // Two walking edges use the same graded deck. One real surface per sampled point.
    expect(ground(-2.1, 122, 28.2)).toHaveLength(1);
    for (const x of [-59.9, -44.1]) {
      expect(ground(x, 110, 31, 5)).toEqual([]);
      expect(ground(x, 102, 32.21)[0]?.point.y).toBeCloseTo(32.21, 4);
    }
    for (const x of [-23.1, -2.1]) {
      expect(ground(x, 110, 31, 5)[0]?.point.y).toBeLessThan(32.21);
      expect(ground(x, 110, 31, 5)[0]?.point.y).toBeGreaterThan(28.45);
    }
    for (const x of [-19, 2]) for (const y of [96.9, 97.1, 98.9]) {
      expect(ground(x, y, 32.21)[0]?.point.y).toBeCloseTo(32.21, 4);
    }
    const boards = chunk.root.children.filter(child => child.name === "jr-north-gate-sign");
    expect(boards).toHaveLength(1);
    const [board] = boards as [THREE.Mesh];
    const face = new THREE.Vector3(0, 0, 1).transformDirection(board.matrixWorld);
    expect(face.x * n[0] - face.z * n[1], "board faces the public side").toBeGreaterThan(0.999);
    const box = new THREE.Box3().setFromObject(board), centre = box.getCenter(new THREE.Vector3());
    const [cx, cy] = [centre.x, -centre.z];
    expect(Math.abs(depth(cx, cy))).toBeLessThan(0.05);
    expect(along(cx, cy) - 1 > 0.5 && along(cx, cy) + 1 < span - 0.5).toBe(true);
    expect(box.min.y - o.floorZ, "headroom under the board").toBeGreaterThanOrEqual(2.1);
    expect(box.max.y).toBeLessThanOrEqual(o.headZ);
    // At the opening itself the slab is absent. Both return brackets must
    // reach the measured ceiling on the public side, with no suspended gap.
    for (const side of [-0.7, 0.7]) {
      const anchor = at(cx + n[0] * 0.16 + t[0] * side, cy + n[1] * 0.16 + t[1] * side, box.min.y);
      const up = new THREE.Raycaster(anchor, new THREE.Vector3(0, 1, 0), 0, 1);
      const head = up.intersectObjects([wall!, ceiling!])[0]!;
      expect(head.point.y).toBeCloseTo(o.headZ, 3);
      expect(head.distance).toBeGreaterThan(box.max.y - box.min.y - 1e-3);
      expect(head.distance).toBeLessThan(box.max.y - box.min.y + 0.15);
      const downAtMount = new THREE.Raycaster(anchor.clone().setY(o.headZ + 0.1), new THREE.Vector3(0, -1, 0), 0, 0.25);
      expect(downAtMount.intersectObject(chunk.root, true)[0]?.point.y).toBeCloseTo(head.point.y, 3);
    }
    // The walk through the opening meets nothing from this chunk: no posts, no board, no wall.
    for (const lateral of lanes) for (const rise of rises) {
      expect(across(lateral, rise).intersectObjects([...(chunk.colliders ?? []), board]).length, `chunk blocks ${lateral}, ${rise}`).toBe(0);
    }
  } finally {
    chunk.dispose();
    for (const mesh of boundary) expect(across(0, 1).intersectObject(mesh).length).toBeGreaterThan(0);
    panel.geometry.dispose();
    panel.material.dispose();
    panel.dispose();
    fence.geometry.dispose();
    fence.material.dispose();
  }
});
