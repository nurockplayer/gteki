// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { beforeAll, expect, it, vi } from "vitest";
import { buildScene } from "../../pilots/koenji/gteki/scene.ts";
import { RAPID_CYCLE, rapidLine, stepOff } from "../../pilots/koenji/scene/rapid-line.ts";
import { SERIES } from "../../stations/shared/rolling-stock/series.ts";

vi.mock("../../stations/shared/plateau-city/city.ts", () => ({
  loadCityBackdrop: async ({ THREE }: any) => ({ root: new THREE.Group(), dispose() {} }),
}));

const three = "../../stations/shared/node_modules/three/";
let T: any, scene: any, car: (file: string) => Promise<any>;
const fail = async () => { throw Error("offline"); };
beforeAll(async () => {
  T = await import(/* @vite-ignore */ new URL(three + "build/three.module.js", import.meta.url).href);
  const { GLTFLoader } = await import(/* @vite-ignore */ new URL(three + "examples/jsm/loaders/GLTFLoader.js", import.meta.url).href);
  car = async file => {
    const b = readFileSync(new URL("../../apps/web/public/trains/" + file, import.meta.url));
    return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "")).scene;
  };
  scene = await buildScene({ THREE: T, quality: "high" } as Parameters<typeof buildScene>[0]);
  // The door skin draws on a canvas; nothing here looks at it.
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
});

const { lead, mid } = SERIES.e233;
const expected = Array.from({ length: 10 }, (_, c) => (c === 0 ? lead : c === 9 ? lead.map(d => -d).reverse() : mid).map(d => -90 + 20 * c + d)).flat();

/** World x of each opening doorway, read from the leaves that slide. */
function doorways(group: any) {
  group.updateMatrixWorld(true);
  const mesh = group.getObjectByName("leaves-car"), slide = mesh.geometry.getAttribute("aSlide"), m = new T.Matrix4(), at: any[] = [];
  for (let i = 0; i < mesh.count; i++) {
    if (!slide.getX(i)) continue;
    mesh.getMatrixAt(i, m);
    at.push(new T.Vector3().setFromMatrixPosition(m.premultiply(mesh.matrixWorld)));
  }
  at.sort((a, b) => a.x - b.x);
  return Array.from({ length: at.length / 2 }, (_, i) => ({ x: (at[2 * i].x + at[2 * i + 1].x) / 2, z: at[2 * i].z }));
}

// Simple first: loaded bodies stay cached for the whole session.
it.each(["simple", "body"] as const)("opens the 40 platform-side doors of each train where the series has them (%s)", async kind => {
  const line = rapidLine(T);
  expect(await line.load(kind === "body" ? car : fail)).toBe(kind);
  for (const t of line.trains) {
    line.arrive(t.track, 1000);
    const seen = doorways(t.group), listed = line.doors.filter(d => d.track === t.track);
    expect(seen.length).toBe(40);
    expected.forEach((x, i) => {
      expect(seen[i]!.x).toBeCloseTo(x, 4);
      expect(listed[i]!.x).toBeCloseTo(x, 9);
      expect(Math.abs(seen[i]!.z - listed[i]!.z), "on the platform side").toBeLessThan(0.2);
    });
    let draws = 0;
    t.group.traverse((o: any) => { if (o.isMesh) draws++; });
    console.info(`track ${t.track}, ${kind}: ${draws} draws`);
    expect(draws).toBeLessThanOrEqual(kind === "body" ? 16 : 4);
  }
  line.dispose();
});

it("boards at every open door and at none otherwise", async () => {
  const line = rapidLine(T), at = (d: (typeof line.doors)[number], inward: number, dx = 0) => ({ x: d.x + dx, y: 8, z: d.z + d.stepOff.facing.z * inward });
  line.update(30);
  expect(line.boardingAt(at(line.doors[0]!, 0.6)), "before any train is drawn").toBeNull();
  await line.load(fail);
  const phases = new Set<string>(), services = new Set<string>();
  for (let s = 0; s < 2 * RAPID_CYCLE; s += 0.25) {
    line.update(s);
    for (const t of line.trains) {
      phases.add(t.phase);
      const open = t.phase === "open";
      if (open) expect([t.along, t.open]).toEqual([0, 1]);
      for (const door of line.doors) if (door.track === t.track) for (const [inward, dx] of [[0.3, 0], [0.6, 0.5], [1.2, -0.5]] as const) {
        const hit = line.boardingAt(at(door, inward, dx));
        if ((hit?.door === door) !== open) throw Error(`track ${t.track} door ${door.index} ${t.phase} at ${s} s: ${hit ? "boards" : "refused"}`);
        if (hit) services.add(hit.service);
      }
      if (open) {
        expect(line.boardingAt(at(line.doors.find(d => d.track === t.track)!, 0.6, 1.5)), "beside a door").toBeNull();
        expect(line.boardingAt({ ...at(line.doors.find(d => d.track === t.track)!, 0.6), y: 0 }), "in the passage below").toBeNull();
      }
    }
  }
  expect(phases).toEqual(new Set(["away", "approach", "stopped", "opening", "open", "closing", "closed", "leaving"]));
  // Every stop is its own service: two on each track in this window.
  expect(services.size).toBeGreaterThanOrEqual(4);
  line.dispose();
});

it("steps off onto clear platform at every door and reports a stair in the way", () => {
  const line = rapidLine(T), ray = new T.Raycaster();
  for (const { track, index, x, z, stepOff: p } of line.doors) {
    const name = `track ${track} door ${index}`;
    expect(p.x).toBe(x);
    expect((z - p.z) * (track === 3 ? 1 : -1), name + " from the edge").toBeGreaterThan(0.6);
    expect(p.blocked, name).toBeNull();
    ray.set(new T.Vector3(p.x, p.y + 0.2, p.z), new T.Vector3(0, -1, 0)); ray.far = 0.4;
    expect(ray.intersectObjects(scene.walkable)[0]?.distance, name + " floor").toBeCloseTo(0.2, 1);
    ray.far = 0.3;
    for (const h of [0.35, 0.65, 1.2]) for (let a = 0; a < 8; a++) {
      ray.set(new T.Vector3(p.x, p.y + h, p.z), new T.Vector3(Math.cos(a * Math.PI / 4), 0, Math.sin(a * Math.PI / 4)));
      expect(ray.intersectObjects(scene.colliders).length, name + " walls").toBe(0);
    }
  }
  const wide = { x: [-21.4, -11], z: [-12, -3] } as const;
  const hit = line.doors.filter(d => stepOff(d.track, d.x, wide).blocked === "stair").map(d => d.x);
  expect(hit).toEqual([3, 4].flatMap(() => expected.filter(x => x > -21.7 && x < -10.7)));
  expect(hit.length).toBeGreaterThan(0);
});

it("fits the platform and passes everything beside the track", async () => {
  const line = rapidLine(T);
  await line.load(car);
  scene.root?.updateMatrixWorld(true);
  const m = new T.Matrix4(), v = new T.Vector3(), tri = new T.Box3();
  for (const t of line.trains) {
    line.arrive(t.track, 0);
    line.group.updateMatrixWorld(true);
    const train = new T.Box3().setFromObject(t.group);
    expect(train.min.x).toBeGreaterThan(-120); expect(train.max.x).toBeLessThan(120);
    // The body above platform level, along the whole run. The bogies below it belong in the track.
    const swept = new T.Box3(new T.Vector3(-138, 7.88, train.min.z), new T.Vector3(138, 11, train.max.z));
    const cut = new Set<string>();
    scene.root.traverse((o: any) => {
      if (!o.isMesh) return;
      const pos = o.geometry.getAttribute("position"), index = o.geometry.index, n = index ? index.count : pos.count;
      for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
        if (o.isInstancedMesh) { o.getMatrixAt(k, m); m.premultiply(o.matrixWorld); } else m.copy(o.matrixWorld);
        for (let i = 0; i < n; i += 3) {
          tri.makeEmpty();
          for (let j = 0; j < 3; j++) tri.expandByPoint(v.fromBufferAttribute(pos, index ? index.getX(i + j) : i + j).applyMatrix4(m));
          if (tri.intersectsBox(swept)) cut.add(`${o.name || o.parent?.name || o.type} ${tri.min.toArray().map((n: number) => n.toFixed(2))} to ${tri.max.toArray().map((n: number) => n.toFixed(2))}`);
        }
      }
    });
    expect([...cut].slice(0, 12), `track ${t.track}`).toEqual([]);
  }
  line.dispose();
});

it("fetches nothing until asked, once, and leaves the shared bodies alone when disposed", async () => {
  const line = rapidLine(T), fetchCar = vi.fn(fail);
  line.update(5);
  expect(line.group.children.length).toBe(0);
  expect(fetchCar).not.toHaveBeenCalled();
  await line.load(car); await line.load(fetchCar);
  expect(fetchCar).not.toHaveBeenCalled();
  const shell = line.trains[0]!.group.getObjectByName("shell-mid-metal") as any, freed = vi.fn();
  expect(shell).toBeDefined();
  shell.geometry.addEventListener("dispose", freed);
  line.dispose();
  expect(freed).not.toHaveBeenCalled();
});
