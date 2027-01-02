// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The real South hall and the real car files: what stands at 14 and 15, and whether a player can walk into it. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { doorMaterial } from "../../../../stations/shared/rolling-stock/doors.ts";
import { releaseSceneTextures } from "../explorer/releaseTextures.ts";
import { HALF, S, SOUTH_TRACKS, Y, southFlight, type SouthTrack } from "./plan.ts";
import { southBodies, southWalk } from "./southWalk.ts";

const files: string[] = [];
let answer: (name: string) => Promise<THREE.Object3D>;
const glb = async (name: string) => {
  const b = readFileSync(fileURLToPath(new URL(`../../public/trains/${name}`, import.meta.url)));
  return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, "")).scene;
};
beforeAll(() => {
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(async url => {
    const name = String(url).split("/").at(-1)!;
    files.push(name);
    return { scene: await answer(name) } as never;
  });
});
beforeEach(() => { files.length = 0; });

type Leg = ReturnType<ReturnType<typeof southWalk>["build"]>;
const spot = (no: SouthTrack, across: number, w: number, y: number = Y.platform) => {
  const { t, island } = southFlight(no), [x, z] = S.to(island.u + t.side * across, w);
  return new THREE.Vector3(x, y, z);
};
const settle = () => new Promise(done => setTimeout(done, 300));
/** Come through the B1 passage, where the platforms are out of view. */
async function approach() {
  const leg = southWalk(0, false).build(), p = spot(15, 0, 100, Y.b1);
  leg.update(p, 0, true);
  await settle();
  leg.update(p, 0, true);
  return leg;
}
/** Walk straight towards or away from the track. Returns the distance from the island's axis. */
function step(leg: Leg, no: SouthTrack, p: THREE.Vector3, metres: number) {
  const { t, island } = southFlight(no), [ax, az] = S.to(0, 0), [bx, bz] = S.to(t.side, 0), n = Math.ceil(Math.abs(metres) / .08);
  for (let i = 0; i < n; i++) leg.move(p, (bx - ax) * metres / n, (bz - az) * metres / n, 0);
  return (S.from(p.x, p.z)[0] - island.u) * t.side;
}
const old = (leg: Leg) => SOUTH_TRACKS.filter(no => leg.group.getObjectByName("jy-boarding-" + no));
/** Metres from the island's axis to the first thing a level look at chest height meets. */
function sight(leg: Leg, no: SouthTrack, w: number, from: number) {
  leg.group.updateMatrixWorld(true);
  const a = spot(no, from, w, Y.platform + 1), b = spot(no, from + 1, w, Y.platform + 1), meshes: THREE.Mesh[] = [];
  leg.group.getObjectByName("south-trains")!.traverse(o => {
    if (!(o instanceof THREE.InstancedMesh)) return;
    // The door shader moves each leaf by its slide.
    const slide = o.geometry.getAttribute("aSlide");
    if (!slide) return void meshes.push(o);
    const open = new THREE.InstancedMesh(o.geometry, o.material, o.count), m = new THREE.Matrix4();
    for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); m.elements[14]! += slide.getX(i); open.setMatrixAt(i, m); }
    open.matrixWorld.copy(o.matrixWorld);
    meshes.push(open);
  });
  return from + (new THREE.Raycaster(a, b.sub(a).normalize()).intersectObjects(meshes, false)[0]?.distance ?? Infinity);
}
/** Walk in at every platform door, find the board button on the way and inside, then step off. */
function board(leg: Leg, no: 14 | 15) {
  for (const w of southFlight(no).doors) {
    const p = spot(no, 2.6, w);
    leg.update(p, 0, true);
    expect(leg.boarding(p), `${no} door ${w}`).toBe(no);
    expect(step(leg, no, p, 3.2), `${no} door ${w}`).toBeGreaterThan(5.2);
    expect(p.y).toBeCloseTo(Y.train, 3);
    expect(leg.boarding(p), `${no} aboard ${w}`).toBe(no);
    expect(step(leg, no, p, -3.2)).toBeLessThan(2.8);
    expect(p.y).toBeCloseTo(Y.platform, 3);
  }
}

it("keeps a train the player can board when the body files fail", async () => {
  answer = async () => { throw new Error("offline"); };
  const leg = await approach();
  expect(old(leg)).toEqual([14, 15]);
  for (const no of SOUTH_TRACKS) board(leg, no);
  leg.dispose();
});

it("never swaps the train in view when the files arrive late, and asks for the E235 and E233 files", async () => {
  let go!: () => void;
  const gate = new Promise<void>(done => { go = done; });
  answer = async name => { await gate; return glb(name); };
  const leg = southWalk(0, false).build(), below = spot(15, 0, 100, Y.b1), p = spot(15, 2.6, southFlight(15).doors[0]!);
  leg.update(below, 0, true);
  expect(old(leg)).toEqual([]);
  leg.update(p, 0, true);
  expect(old(leg)).toEqual([14, 15]);
  expect(leg.group.getObjectByName("south-e233")).toBeDefined();
  go();
  await settle();
  leg.update(p, 0, true);
  expect(old(leg)).toEqual([14, 15]);
  leg.update(below, 0, true);
  expect(old(leg)).toEqual([]);
  expect(leg.group.getObjectByName("south-e235")).toBeDefined();
  expect(leg.group.getObjectByName("south-e233")).toBeDefined();
  expect(files.sort()).toEqual(["e233-lead.glb", "e233-mid.glb", "e235-lead.glb", "e235-mid.glb"]);
  leg.dispose();
});

it("stands the E235 at both platforms, with every door a player can see open also open to walk through", async () => {
  answer = glb;
  const leg = await approach();
  expect(old(leg)).toEqual([]);
  for (const no of SOUTH_TRACKS) {
    board(leg, no);
    for (const w of southFlight(no).doors) {
      for (const off of [-.55, 0, .55]) expect(sight(leg, no, w + off, 2.6), `${no} opening ${w} ${off}`).toBeGreaterThan(5.9);
      for (const off of [-1.3, 1.3]) {
        expect(sight(leg, no, w + off, 2.6), `${no} screen ${w} ${off}`).toBeLessThan(4);
        const p = spot(no, 2.6, w + off);
        expect(leg.boarding(p)).toBeNull();
        expect(step(leg, no, p, .9)).toBeLessThan(3.6);
      }
    }
    // Beyond the platform fences nothing stands open. Look beside the seam where the two leaves meet.
    const { doors } = southFlight(no);
    for (const w of [doors[0]! - 4.94, doors.at(-1)! + 4.94]) expect(sight(leg, no, w + .2, 4.2)).toBeLessThan(4.6);
  }
  leg.dispose();
});

it("stands the E235 from the first frame when the return ride from Yoyogi lands on platform 15", async () => {
  answer = glb;
  expect(await southBodies()).toBe(true);
  const leg = southWalk(1, false).build(), p = spot(15, 2.6, southFlight(15).doors.findLast(w => w < southFlight(15).flight.w0 - 1)!);
  leg.update(p, 0, true);
  expect(old(leg)).toEqual([]);
  expect(leg.group.getObjectByName("south-e235")).toBeDefined();
  expect(leg.boarding(p)).toBe(15);
  expect(step(leg, 15, p, -2.6)).toBeLessThan(.3);
  expect(leg.boarding(p)).toBeNull();
  leg.dispose();
});

it("gives the stainless sides something to reflect, in a scene without an environment", async () => {
  answer = glb;
  await southBodies();
  const env = new THREE.Texture(), leg = southWalk(1, false).build(env);
  leg.update(spot(15, 2.6, 0), 0, true);
  const sides = leg.group.getObjectByName("south-e235")!.children.filter(o => /^shell-.*metal$/.test(o.name)) as THREE.Mesh[];
  expect(sides.length).toBeGreaterThan(1);
  for (const o of sides) expect((o.material as THREE.MeshStandardMaterial).envMap, o.name).toBe(env);
  leg.dispose();
});


it("stands the E233 at platforms 8 and 12: six open doors per track, edges shut elsewhere, no ride button", async () => {
  answer = glb;
  const leg = await approach();
  const p8 = spot(8, 2.6, southFlight(8).doors[0]!);
  leg.update(p8, 0, true);
  // Let a pending shell fetch settle, then look at platform 8 again.
  await settle();
  leg.update(p8, 0, true);
  expect(leg.group.getObjectByName("south-e233")).toBeDefined();
  const expected = [[57.41, 31, 7], [62.59, 32, 8], [67.53, 33, 8], [72.47, 34, 8], [77.41, 35, 8], [82.59, 36, 9]] as const;
  for (const no of [12, 8] as const) {
    const { doors } = southFlight(no);
    expect(doors).toHaveLength(6);
    for (const [i, w] of doors.entries()) {
      expect(w).toBeCloseTo(expected[i]![0], 2);
      const p = spot(no, 2.6, w);
      leg.update(p, 0, true);
      expect(leg.boarding(p), `${no} door ${w} button`).toBeNull();
      expect(leg.boardingAt(p), `${no} door ${w} boardingAt`).toEqual({ track: no, door: expected[i]![1], car: expected[i]![2], service: expect.any(String) });
      expect(step(leg, no, p, 3.2), `${no} into car at ${w}`).toBeGreaterThan(5.2);
      expect(p.y, `${no} car floor at ${w}`).toBeCloseTo(Y.train, 3);
      expect(step(leg, no, p, -3.2), `${no} back at ${w}`).toBeLessThan(2.8);
      expect(p.y, `${no} platform at ${w}`).toBeCloseTo(Y.platform, 3);
    }
    // Between the doors and beyond their ends the edge stays shut; so does the far platform edge.
    for (const w of [doors[0]! - 2.4, 60, 65.06, 70, 75, 80, 85]) {
      const p = spot(no, 2.6, w);
      leg.update(p, 0, true);
      expect(leg.boardingAt(p), `${no} beside ${w}`).toBeNull();
      expect(step(leg, no, p, 3.2), `${no} closed edge at ${w}`).toBeLessThan(3.6);
      expect(p.y, `${no} stays on platform at ${w}`).toBeCloseTo(Y.platform, 3);
    }
  }
  // Only the six doors of each track slide open; the band is Chuo orange.
  const cars = leg.group.getObjectByName("south-e233")!;
  for (const [name, skin] of [["leaves-car", 0xc3c8ca], ["leaves-band", 0xf26a21]] as const) {
    const mesh = cars.getObjectByName(name) as THREE.InstancedMesh;
    expect(mesh, name).toBeDefined();
    const slide = mesh.geometry.getAttribute("aSlide"), m = new THREE.Matrix4(), c = new THREE.Color();
    let open = 0;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      if (slide.getX(i) === 0) continue;
      open++;
      mesh.getColorAt(i, c);
      expect(c.getHex(), `${name} colour`).toBe(skin);
    }
    expect(open, `${name} open leaves`).toBe(24);
  }
  leg.dispose();
});

it("keeps car, platform edge and platform doors apart, within the draw budget", async () => {
  const leg = await approach();
  const p8 = spot(8, 2.6, southFlight(8).doors[0]!);
  leg.update(p8, 0, true);
  await settle();
  leg.update(p8, 0, true);
  let draws = 0, triangles = 0, rest = 0, yamDraws = 0, rapDraws = 0, yamTri = 0, rapTri = 0;
  const near: Record<string, number[]> = { "south-e235": [], "south-e233": [], "south-screens": [] };
  leg.group.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) rest++; });
  const all: readonly SouthTrack[] = [12, 8, ...SOUTH_TRACKS];
  for (const name of Object.keys(near)) for (const o of leg.group.getObjectByName(name)!.children as THREE.Mesh[]) {
    draws++;
    const g = o.geometry, n = o instanceof THREE.InstancedMesh ? o.count : 1, m = new THREE.Matrix4(), box = new THREE.Box3(), tri = n * (g.index?.count ?? g.attributes.position!.count) / 3;
    triangles += tri;
    if (name === "south-e233") { rapDraws++; rapTri += tri; } else { yamDraws++; yamTri += tri; }
    g.computeBoundingBox();
    for (let i = 0; i < n; i++) {
      if (o instanceof THREE.InstancedMesh) o.getMatrixAt(i, m); else m.copy(o.matrix);
      box.copy(g.boundingBox!).applyMatrix4(m);
      if (box.max.y <= Y.platform || box.min.y >= Y.platform + 1.3) continue;
      const mid = (box.min.x + box.max.x) / 2, no = all.reduce((a, b) => Math.abs(southFlight(a).t.u - mid) < Math.abs(southFlight(b).t.u - mid) ? a : b);
      const { t, island } = southFlight(no), u = [box.min.x, box.max.x].map(x => (x - island.u) * t.side);
      near[name]!.push(name === "south-screens" ? Math.max(...u) : Math.min(...u));
    }
  }
  console.info(`E235 at 14 and 15 and E233 at 12 and 8: ${draws} draws with platform doors, ${triangles} triangles; E235 at 14 and 15: ${yamDraws} draws, ${yamTri} triangles; E233 at 12 and 8: ${rapDraws} draws, ${rapTri} triangles; rest of the South walk ${rest - draws} draws; near ${Object.entries(near).map(([k, v]) => `${k}:${v.length}`).join(" ")}`);
  expect(Math.min(...near["south-e235"]!)).toBeGreaterThan(HALF);
  expect(Math.min(...near["south-e233"]!)).toBeGreaterThan(HALF);
  expect(Math.max(...near["south-screens"]!)).toBeLessThan(HALF);
  expect(yamDraws).toBeLessThanOrEqual(24);
  expect(rapDraws).toBeLessThanOrEqual(16);
  leg.dispose();
});

it("paints the closed car doors after leaving a station that freed the shared door canvas", () => {
  const old = new THREE.Mesh(new THREE.BoxGeometry(), doorMaterial({ value: 0 }));
  releaseSceneTextures(old, { freeCanvases: true });
  expect(old.material.map!.image).toMatchObject({ width: 0, height: 0 });
  const next = doorMaterial({ value: 1 });
  const canvas = next.map!.image as HTMLCanvasElement;
  expect(canvas.width).toBeGreaterThan(0);
  expect(canvas.height).toBeGreaterThan(0);
});

it("loads E235 and E233 independently so a failed E233 fetch never blocks E235 (#2869)", async () => {
  vi.resetModules();
  const { southBodies: freshBodies, southWalk: freshWalk } = await import("./southWalk.ts");
  answer = async name => {
    if (name.startsWith("e233-")) throw new Error("e233 offline");
    return glb(name);
  };
  expect(await freshBodies()).toBe(false);
  const leg = freshWalk(1, false).build(), p = spot(15, 2.6, southFlight(15).doors.findLast(w => w < southFlight(15).flight.w0 - 1)!);
  leg.update(p, 0, true);
  expect(leg.group.getObjectByName("south-e235")).toBeDefined();
  expect(old(leg)).toEqual([]);
  // Let leg.update's own failed E233 retry settle, then verify the next retry fetches only E233 and succeeds.
  await settle();
  files.length = 0;
  answer = glb;
  expect(await freshBodies()).toBe(true);
  expect(files.some(f => f.startsWith("e233-"))).toBe(true);
  expect(files.some(f => f.startsWith("e235-"))).toBe(false);
  leg.dispose();
});
