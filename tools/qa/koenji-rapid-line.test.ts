// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { beforeAll, expect, it, vi } from "vitest";
import { buildScene } from "../../pilots/koenji/gteki/scene.ts";
import { RAPID_CYCLE, rapidDoors, rapidLine, stepOff } from "../../pilots/koenji/scene/rapid-line.ts";
import { SERIES } from "../../stations/shared/rolling-stock/series.ts";

vi.mock("../../stations/shared/plateau-city/city.ts", () => ({
  loadCityBackdrop: async ({ THREE }: any) => ({ root: new THREE.Group(), dispose() {} }),
}));

const three = "../../stations/shared/node_modules/three/";
let T: any, scene: any, low: any, car: (file: string) => Promise<any>;
const fail = async () => { throw Error("offline"); };
beforeAll(async () => {
  T = await import(/* @vite-ignore */ new URL(three + "build/three.module.js", import.meta.url).href);
  const { GLTFLoader } = await import(/* @vite-ignore */ new URL(three + "examples/jsm/loaders/GLTFLoader.js", import.meta.url).href);
  car = async file => {
    const b = readFileSync(new URL("../../apps/web/public/trains/" + file, import.meta.url));
    return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "")).scene;
  };
  scene = await buildScene({ THREE: T, quality: "high" } as Parameters<typeof buildScene>[0]);
  low = await buildScene({ THREE: T, quality: "low" } as Parameters<typeof buildScene>[0]);
  // The door skin draws on a canvas; nothing here looks at it.
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
  // Two scene builds can pass the 10 s default on a loaded host.
}, 60_000);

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

/** World box and triangles of every drawn piece near a height range, instance by instance. */
function pieces(root: any) {
  root.updateMatrixWorld(true);
  const out: { name: string; box: any; size: any; at: any; m: any; mesh: any; k: number }[] = [];
  root.traverse((o: any) => {
    if (!o.isInstancedMesh || o.userData.gteki_role) return;
    const name = `${o.parent?.name}/${o.name}`;
    o.geometry.computeBoundingBox();
    for (let k = 0; k < o.count; k++) {
      const m = new T.Matrix4(); o.getMatrixAt(k, m); m.premultiply(o.matrixWorld);
      const box = o.geometry.boundingBox.clone().applyMatrix4(m);
      out.push({ name, box, size: box.getSize(new T.Vector3()), at: box.getCenter(new T.Vector3()), m, mesh: o, k });
    }
  });
  return out;
}
const sized = (p: any, w: number, h: number, d: number) => Math.abs(p.size.x - w) < 1e-3 && Math.abs(p.size.y - h) < 1e-3 && Math.abs(p.size.z - d) < 1e-3;
/** Door centres along one platform edge: the meeting point of each pair of lower leaf panels. */
function doorCentres(all: ReturnType<typeof pieces>, edge: number) {
  const x = all.filter(p => sized(p, 0.988, 0.46, 0.073) && Math.abs(p.at.z - edge) < 0.3).map(p => p.at.x).sort((a, b) => a - b);
  return Array.from({ length: x.length / 2 }, (_, i) => (x[2 * i]! + x[2 * i + 1]!) / 2);
}
const tiers = ["high", "low"] as const, built = (tier: string) => tier === "high" ? scene.root : low.root;

it.each(tiers)("stands one platform door, queue mark and clear edge length before every train door (%s)", tier => {
  const all = pieces(built(tier));
  for (const [track, edge] of [[3, -3], [4, -12]] as const) {
    const doors = rapidDoors.filter(d => d.track === track).map(d => d.x);
    const marks = all.filter(p => sized(p, 1.24, 0.004, 0.28) && Math.abs(p.at.z - edge) < 1.3).map(p => p.at.x).sort((a, b) => a - b);
    for (const seen of [doorCentres(all, edge), marks]) {
      expect(seen.length).toBe(40);
      seen.forEach((x, i) => expect(Math.abs(x - doors[i]!), `track ${track} door ${i}`).toBeLessThan(0.05));
    }
    const strips = all.filter(p => p.name.startsWith("kit edge") && Math.abs(p.at.z - edge) < 0.6);
    expect(strips.length).toBeGreaterThan(0);
    for (const x of doors) for (const p of strips) for (const joint of [p.box.min.x, p.box.max.x])
      if (p.size.x > 3) expect(Math.abs(x - joint), `edge joint in the doorway at ${x}`).toBeGreaterThan(1);
  }
  expect(all.filter(p => p.name.startsWith("kit doors") && p.at.z < 0).length, "6 m cabinets on the rapid island").toBe(0);
  // Tracks 1 and 2 keep their 6 m doors.
  for (const edge of [3, 12]) expect(doorCentres(all, edge).map(x => +x.toFixed(3))).toEqual(Array.from({ length: 34 }, (_, i) => -99 + 6 * i));
});

it.each(tiers)("closes both rapid edges to the platform ends without parts inside each other (%s)", tier => {
  const all = pieces(built(tier)), p3 = [new T.Vector3(), new T.Vector3(), new T.Vector3()], ray = new T.Raycaster();
  for (const [edge, out] of [[-3, 1], [-12, -1]] as const) {
    const near = all.filter(p => Math.abs(p.at.z - (edge - out * 0.15)) < 0.12 && p.box.max.y > 8.05 && p.box.min.y < 9.4);
    // Slice every triangle at shin height and at the top rail, and look for the widest opening.
    for (const h of [8.3, 9.13]) {
      const spans: [number, number][] = [];
      for (const p of near) {
        if (p.box.min.y > h || p.box.max.y < h) continue;
        const pos = p.mesh.geometry.getAttribute("position"), index = p.mesh.geometry.index;
        for (let i = 0; i < (index ? index.count : pos.count); i += 3) {
          p3.forEach((v, j) => v.fromBufferAttribute(pos, index ? index.getX(i + j) : i + j).applyMatrix4(p.m));
          const xs: number[] = [];
          for (let j = 0; j < 3; j++) {
            const a = p3[j], b = p3[(j + 1) % 3];
            if ((a.y - h) * (b.y - h) <= 0 && a.y !== b.y) xs.push(a.x + (b.x - a.x) * (h - a.y) / (b.y - a.y));
          }
          if (xs.length) spans.push([Math.min(...xs), Math.max(...xs)]);
        }
      }
      spans.sort((a, b) => a[0] - b[0]);
      let reach = -120, widest = 0;
      for (const [a, b] of [...spans, [120, 120] as [number, number]]) { widest = Math.max(widest, a - reach); reach = Math.max(reach, b); }
      expect(widest, `opening at height ${h} on edge ${edge}`).toBeLessThan(0.05);
    }
    // Whole units along the edge: fence lengths and the white bodies of the door cabinets.
    const units = new Map<string, [number, number]>();
    for (const p of near) {
      const fence = p.name.startsWith("kit fence");
      if (!fence && !sized(p, 0.55, 1.105, 0.183)) continue;
      const key = fence ? "f" + p.m.elements[12].toFixed(3) : "c" + p.at.x.toFixed(3), u = units.get(key) ?? [Infinity, -Infinity];
      units.set(key, [Math.min(u[0], p.box.min.x), Math.max(u[1], p.box.max.x)]);
    }
    const row = [...units.values()].sort((a, b) => a[0] - b[0]);
    expect(row.length).toBeGreaterThan(120);
    for (let i = 1; i < row.length; i++) expect(row[i]![0] - row[i - 1]![1], `parts overlap at ${row[i]![0]}`).toBeGreaterThan(-0.002);
    // Two colours on one plane flicker: compare the outer faces of the boxes around a few doors.
    const boxes = near.filter(p => p.name.includes("· box:") && p.at.x > 0 && p.at.x < 20 && p.mesh.instanceColor);
    const tint = (p: any) => { const k = [0, 1, 2].map(i => p.mesh.instanceColor.array[3 * p.k + i].toFixed(3)); return k.join(); };
    const shared: string[] = [];
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(c => {
      for (const [n, u, v] of [["x", "y", "z"], ["z", "x", "y"]] as const) for (const side of ["min", "max"] as const) {
        const over = (k: "x" | "y" | "z") => Math.min(a.box.max[k], c.box.max[k]) - Math.max(a.box.min[k], c.box.min[k]);
        if (Math.abs(a.box[side][n] - c.box[side][n]) < 5e-4 && over(u) > 0.01 && over(v) > 0.01 && tint(a) !== tint(c)) shared.push(`${n} ${a.at.x.toFixed(2)} y ${a.at.y.toFixed(3)} / ${c.at.y.toFixed(3)}`);
      }
    }));
    expect(boxes.length).toBeGreaterThan(40);
    expect(shared).toEqual([]);
    ray.far = 0.6;
    for (let x = -119.9; x < 120; x += 0.1) for (const y of [8.15, 9.2]) {
      ray.set(new T.Vector3(x, y, edge - out * 0.5), new T.Vector3(0, 0, out));
      expect(ray.intersectObjects((tier === "high" ? scene : low).colliders).length, `fall at ${x}`).toBeGreaterThan(0);
    }
  }
}, 30_000);

it.each(tiers)("keeps the walk beside the stair opening and at the platform ends as wide as before (%s)", tier => {
  const all = pieces(built(tier)), station = tier === "high" ? scene : low, ray = new T.Raycaster();
  // Nothing taller than a kerb leans in past the walker's wall, whose face is 4.25 m from the axis.
  const lean = all.filter(p => (p.name.startsWith("kit fence") || p.name.includes("JC07 ·")) && p.at.z < 0 && p.at.y > 8.05 && p.at.y < 9.4 && Math.abs(p.at.z + 7.5) > 3.5)
    .filter(p => Math.min(Math.abs(p.box.min.z + 7.5), Math.abs(p.box.max.z + 7.5)) < 4.23);
  expect(lean.map(p => `${p.name} at ${p.at.x.toFixed(2)}`).slice(0, 5)).toEqual([]);
  ray.far = 4;
  for (const out of [1, -1]) for (const x of [-118, -97.6, -21, -16.2, -11.4, 97.6, 118]) for (const y of [8.35, 8.9]) {
    ray.set(new T.Vector3(x, y, -7.5 + out * 1.6), new T.Vector3(0, 0, out));
    expect(ray.intersectObjects(station.colliders)[0]?.distance, `x ${x}`).toBeCloseTo(2.65, 2);
  }
});
