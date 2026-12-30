// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { beforeAll, expect, it, vi } from "vitest";
import { bodyBlock, hitNormal } from "../../apps/web/src/explorer/bodyCollision.ts";
import { acceptGround, DEFAULT_GROUND } from "../../apps/web/src/explorer/walker.ts";
import { WALKER_BODY } from "../../packages/scene-api/src/index.ts";
import { buildScene } from "../../pilots/koenji/gteki/scene.ts";
import { RAPID_CYCLE, rapidDoors, rapidLine, stepOff } from "../../pilots/koenji/scene/rapid-line.ts";
import { rapidCarCentre, RAPID_FLOOR } from "../../stations/shared/rolling-stock/rapid.ts";
import { SERIES } from "../../stations/shared/rolling-stock/series.ts";
import { slitLeaves } from "../../stations/shared/plateau-city/slit-gate.ts";
import { Blocks } from "../../stations/shared/plateau-city/parts.ts";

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

it("exposes boarding on the scene by track, door and service only at an open door after loading", async () => {
  const station = await buildScene({ THREE: T, quality: "low" } as Parameters<typeof buildScene>[0]);
  const line = station.root.userData.rapidLine, boardingAt = station.boardingAt!;
  const door4 = rapidDoors.find(d => d.track === 4)!, door3 = rapidDoors.find(d => d.track === 3)!;
  // A walker on the platform slab just inside a door, in station ENU (x, north, up).
  const at = (d: typeof door4, inward = 0.6, dx = 0) => {
    const z = d.z + d.stepOff.facing.z * inward;
    return { x: d.x + dx, y: -z, z: 8 };
  };
  station.update(0, 75); // track 4 open, track 3 leaving
  expect(boardingAt(at(door4)), "before the trains load").toBeNull();
  await line.load(fail);
  station.update(0, 75);
  const first = boardingAt(at(door4));
  expect(first).toEqual({ track: 4, door: door4.index, car: door4.car, service: line.trains.find((t: any) => t.track === 4).service });
  expect(boardingAt(at(door4, 0.6, 1.5)), "beside a door").toBeNull();
  expect(boardingAt(at(door4, 2)), "steps back from the edge").toBeNull();
  expect(boardingAt(at(door3)), "on platform 3 while track 3 is leaving").toBeNull();
  station.update(0, 30); // track 3 open, track 4 away
  expect(boardingAt(at(door4)), "at platform 4 while track 3 is open").toBeNull();
  expect(boardingAt(at(door3))).toEqual({ track: 3, door: door3.index, car: door3.car, service: line.trains.find((t: any) => t.track === 3).service });
  for (const s of [67, 4, 6, 49]) {
    station.update(0, s); // track 4 opening, closing, closed, approach
    const phase = line.trains.find((t: any) => t.track === 4).phase;
    expect(["opening", "closing", "closed", "approach"]).toContain(phase);
    expect(boardingAt(at(door4)), `platform 4 door at ${s} s (${phase})`).toBeNull();
  }
  station.update(0, 165); // the next track 4 train, doors fully open
  const next = boardingAt(at(door4));
  expect(next?.track).toBe(4);
  expect(next?.door).toBe(door4.index);
  expect(next?.service).not.toBe(first?.service);
  station.dispose();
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
}, 20000);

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
/** Door centres along one platform edge: the middle of each pair of leaf centre posts. */
function doorCentres(all: ReturnType<typeof pieces>, edge: number) {
  const x = all.filter(p => sized(p, 0.05, 0.65, 0.07) && Math.abs(p.at.z - edge) < 0.3).map(p => p.at.x).sort((a, b) => a - b);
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

// ---- Rapid platform doors open by one call on the built geometry (H6 wiring comes later).

const RAPID = [[3, -3, 1], [4, -12, -1]] as const;
type Station = any;
const gates = (station: Station): any => station.root.userData.rapidGates;

it("lets a walker at the lip retreat after closure without crossing a shut gate from either side", () => {
  const g = gates(scene), ray = new T.Raycaster();
  const blocked = (from: any, dz: number) => bodyBlock(from, from.clone().setZ(from.z + dz), (origin, dir, far) => {
    ray.set(origin, dir);
    ray.far = far;
    const hit = ray.intersectObjects(g.colliders)[0];
    return hit ? { distance: hit.distance, normal: hitNormal(hit, dir) } : null;
  }, WALKER_BODY.radiusM);
  for (const [track, edge, out] of RAPID) {
    const x = rapidDoors.find(d => d.track === track && d.index === 34)!.x;
    for (const gap of [0.0158, 0.0521]) {
      const p = new T.Vector3(x, 8, edge - out * gap);
      g.set(track, 1);
      scene.carryWalker?.(p, 1 / 60);
      expect(p.z).toBe(edge - out * gap);
      expect(blocked(p, -out * 0.04)).toBeNull();
      g.set(track, 0);
      scene.carryWalker?.(p, 1 / 60);
      expect(blocked(p, -out * 0.04)).toBeNull();
      expect(out * (edge - p.z)).toBeGreaterThanOrEqual(0.25 + WALKER_BODY.radiusM);
      expect(blocked(p, out * 0.04)).not.toBeNull();
      const outside = new T.Vector3(x, 8, edge + out * 0.4);
      scene.carryWalker?.(outside, 1 / 60);
      expect(outside.z).toBe(edge + out * 0.4);
      expect(blocked(outside, -out * 0.2)).not.toBeNull();
    }
  }
});

/** World boxes of the movable leaf instances, read from the built instanced meshes. */
function leafBoxes(station: Station) {
  const g = gates(station);
  if (!g) return [];
  station.root.updateMatrixWorld(true);
  const out: any[] = [];
  g.group.traverse((o: any) => {
    if (!o.isInstancedMesh) return;
    o.geometry.computeBoundingBox();
    for (let k = 0; k < o.count; k++) {
      const m = new T.Matrix4(); o.getMatrixAt(k, m); m.premultiply(o.matrixWorld);
      const box = o.geometry.boundingBox.clone().applyMatrix4(m);
      out.push({ box, at: box.getCenter(new T.Vector3()), size: box.getSize(new T.Vector3()), m, mesh: o, k });
    }
  });
  return out;
}
const overlapDepth = (a: any, b: any) => Math.min(
  Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x),
  Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y),
  Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z));
const tintOf = (p: any) => [0, 1, 2].map(i => p.mesh.instanceColor.array[3 * p.k + i]);
const rayDist = (ray: any, station: Station, x: number, y: number, z: number, dir: any) => {
  ray.set(new T.Vector3(x, y, z), dir);
  return ray.intersectObjects(station.colliders)[0]?.distance ?? null;
};

it.each(tiers)("opens one side to at least 1.30 m clear at all 40 doorways with the other side shut (%s)", tier => {
  const station = tier === "high" ? scene : low, g = gates(station);
  expect(g, "rapid door controller on the scene root").toBeTruthy();
  const ray = new T.Raycaster(); ray.far = 0.6;
  g.set(3, 0);
  const closed = leafBoxes(station);
  const shut = closed.filter(p => p.at.z < -7.5).map(p => Array.from(p.m.elements));
  expect(shut.length).toBeGreaterThan(0);
  g.set(3, 1);
  const all = leafBoxes(station);
  // Other side untouched.
  expect(all.filter(p => p.at.z < -7.5).map(p => Array.from(p.m.elements))).toEqual(shut);
  for (const [track, edge, out] of RAPID) {
    for (const door of rapidDoors.filter(d => d.track === track)) {
      const x = door.x, plane = edge - out * 0.15;
      const near = all.filter(p => p.box.max.x > x - 1.7 && p.box.min.x < x + 1.7 && Math.abs(p.at.z - plane) < 0.35 && p.box.max.y > 8 && p.box.min.y < 9.5);
      const left = Math.max(-Infinity, ...near.filter(p => p.box.max.x <= x + 1e-6).map(p => p.box.max.x));
      const right = Math.min(Infinity, ...near.filter(p => p.box.min.x >= x - 1e-6).map(p => p.box.min.x));
      const gap = right - left, inside = near.filter(p => p.box.max.x > left + 1e-6 && p.box.min.x < right - 1e-6);
      if (track === 3) {
        expect(gap, `clear width at ${x}`).toBeGreaterThanOrEqual(1.3);
        expect(inside.length, `leaf in the opening at ${x}`).toBe(0);
        // Fall protection: the open doorway lets a fall ray through; the cabinet beside it still catches one.
        for (const y of [8.15, 8.9, 9.2]) for (const dx of [0, -0.8, 0.8])
          expect(rayDist(ray, station, x + dx, y, edge - out * 0.5, new T.Vector3(0, 0, out)), `open at ${x} ${dx}`).toBeNull();
        for (const dx of [-1.3, 1.3, 2.2, -2.2]) for (const y of [8.15, 9.2])
          expect(rayDist(ray, station, x + dx, y, edge - out * 0.5, new T.Vector3(0, 0, out)), `solid beside ${x} ${dx}`).not.toBeNull();
      } else {
        expect(gap, `other side stays shut at ${x}`).toBeLessThan(0.02);
        for (const y of [8.15, 9.2]) expect(rayDist(ray, station, x, y, edge - out * 0.5, new T.Vector3(0, 0, out)), `shut ${x}`).not.toBeNull();
      }
    }
  }
  g.set(3, 0);
});

it.each(tiers)("keeps leaves clear of glass, cabinet front and the other leaf at every tenth of the opening (%s)", tier => {
  const station = tier === "high" ? scene : low, g = gates(station);
  expect(g).toBeTruthy();
  const all = pieces(built(tier)), leafSet = new Set<any>();
  g.group.traverse((o: any) => { if (o.isInstancedMesh) leafSet.add(o); });
  for (const [track, edge, out] of RAPID) {
    const plane = edge - out * 0.15;
    const fence = all.filter(p => p.name.startsWith("kit fence") && !leafSet.has(p.mesh) && Math.abs(p.at.z - plane) < 0.1);
    expect(fence.length, "glass beside the cabinets").toBeGreaterThan(0);
    const cabinet = all.filter(p => !leafSet.has(p.mesh) && sized(p, 0.55, 1.105, 0.183) && Math.abs(p.at.z - plane) < 0.1);
    expect(cabinet.length).toBe(80);
    const frontZ = out > 0 ? Math.min(...cabinet.map(p => p.box.min.z)) : Math.max(...cabinet.map(p => p.box.max.z));
    const doors = rapidDoors.filter(d => d.track === track);
    g.set(track, 0);
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      g.set(track, t);
      const leaves = leafBoxes(station).filter(p => track === 3 ? p.at.z > -7.5 : p.at.z < -7.5);
      const bad: string[] = [];
      for (const p of leaves) {
        // Through the glass or the fence posts.
        for (const f of fence) if (overlapDepth(p.box, f.box) > 1e-6) bad.push(`glass at t ${t} x ${p.at.x.toFixed(3)}`);
        // Through the cabinet front face.
        if (out > 0 ? p.box.min.z < frontZ - 1e-6 : p.box.max.z > frontZ + 1e-6) bad.push(`front at t ${t} x ${p.at.x.toFixed(3)}`);
      }
      // Group leaves by doorway and side, inner/outer half by lane (or x half before the step back).
      const outerZ = edge - out * 0.05, back = t > 0.1501;
      const groups = new Map<string, any[]>();
      for (const p of leaves) {
        const door = doors.reduce((best, d) => Math.abs(d.x - p.at.x) < Math.abs(best.x - p.at.x) ? d : best);
        const side = Math.sign(p.at.x - door.x) || 1;
        const half = back ? (Math.abs(p.at.z - outerZ) < 0.03 ? "o" : "i") : (Math.abs(p.at.x - door.x) < 0.5 ? "i" : "o");
        const key = `${door.x}:${side}:${half}`;
        groups.set(key, [...(groups.get(key) ?? []), p]);
      }
      const flat = [...groups.entries()];
      for (const [ka, a] of flat) for (const [kb, b] of flat) {
        if (ka >= kb) continue;
        for (const p of a) for (const q of b)
          if (overlapDepth(p.box, q.box) > 2e-5) bad.push(`leaf overlap ${ka} / ${kb} at t ${t} d=${overlapDepth(p.box, q.box).toExponential(3)}: x ${p.box.min.x.toFixed(5)}..${p.box.max.x.toFixed(5)} / ${q.box.min.x.toFixed(5)}..${q.box.max.x.toFixed(5)} y ${p.box.min.y.toFixed(5)}..${p.box.max.y.toFixed(5)} / ${q.box.min.y.toFixed(5)}..${q.box.max.y.toFixed(5)} z ${p.box.min.z.toFixed(5)}..${p.box.max.z.toFixed(5)} / ${q.box.min.z.toFixed(5)}..${q.box.max.z.toFixed(5)}`);
      }
      expect(bad.slice(0, 5), `track ${track} t ${t}`).toEqual([]);
    }
    g.set(track, 0);
  }
});

it.each(tiers)("closes to the same picture and the same collision as before (%s)", tier => {
  const station = tier === "high" ? scene : low, g = gates(station);
  expect(g).toBeTruthy();
  // Reference: the shared rapid slit leaves (movable boxes only).
  const ref = new Blocks(T, "ref"); slitLeaves(ref, 0xec6019, false, true);
  const refRoot = ref.build(); refRoot.updateMatrixWorld(true);
  const refPieces = pieces(refRoot).filter(p => p.name.includes("· box:") && Math.abs(p.m.elements[12]) < 1.0);
  expect(refPieces.length).toBe(12);
  const sceneClosed = leafBoxes(station);
  expect(sceneClosed.length).toBeGreaterThan(0);
  // Picture: depth and tint seen along the doorway from both sides, on a 1 cm grid.
  const edge = -3, out = 1, dir = -1; // track 3 doorway frame
  for (const edgeX of [-96.07, 32.47, 96.07]) {
    const local = sceneClosed.filter(p => Math.abs(p.at.z - (edge - out * 0.15)) < 0.3 && Math.abs(p.at.x - edgeX) < 1.2)
      .map(p => {
        const [xa, xb] = [dir * (p.box.min.x - edgeX), dir * (p.box.max.x - edgeX)];
        const [za, zb] = [dir * (p.box.min.z - edge), dir * (p.box.max.z - edge)];
        return { x0: Math.min(xa, xb), x1: Math.max(xa, xb), y0: p.box.min.y - 8, y1: p.box.max.y - 8, z0: Math.min(za, zb), z1: Math.max(za, zb), c: tintOf(p) };
      });
    expect(local.length).toBe(22);
    const refLocal = refPieces.map(p => ({ x0: p.box.min.x, x1: p.box.max.x, y0: p.box.min.y, y1: p.box.max.y, z0: p.box.min.z, z1: p.box.max.z, c: tintOf(p) }));
    const face = (set: any[], x: number, y: number, fromPlatform: boolean) => {
      let best: any = null;
      for (const b of set) {
        if (x < b.x0 - 1e-9 || x > b.x1 + 1e-9 || y < b.y0 - 1e-9 || y > b.y1 + 1e-9) continue;
        const z = fromPlatform ? b.z1 : b.z0;
        if (!best || (fromPlatform ? z > best.z : z < best.z)) best = { z, c: b.c };
      }
      return best;
    };
    let diff = 0, first = "";
    for (const fromPlatform of [true, false]) for (let x = -0.9925; x < 1.0; x += 0.01) for (let y = 0.003; y < 1.3; y += 0.01) {
      const a = face(refLocal, x, y, fromPlatform), b = face(local, x, y, fromPlatform);
      if ((!a) !== (!b) || (a && (Math.abs(a.z - b.z) > 1e-4 || a.c.some((v: number, i: number) => Math.abs(v - b.c[i]) > 1e-6)))) {
        if (!diff) first = `door ${edgeX} ${fromPlatform ? "platform" : "track"} ${x.toFixed(4)},${y.toFixed(4)} ref ${JSON.stringify(a)} scene ${JSON.stringify(b)}`;
        diff++;
      }
    }
    expect(diff, first).toBe(0);
  }
  // Collision: the closed gates are the same continuous barrier as the old wall along both rapid edges.
  const ray = new T.Raycaster();
  for (const [track, edge, out] of RAPID) {
    const barrier = new T.Mesh(new T.BoxGeometry(240, 1.3, 0.2), new T.MeshBasicMaterial());
    barrier.position.set(0, 8.65, -7.5 + out * 4.35); barrier.updateMatrixWorld(true);
    const xs = new Set<number>([-119.9, -119.5, 119.5, 119.9, 0]);
    for (const d of rapidDoors.filter(d => d.track === track)) for (const dx of [0, -0.999, -1.001, 1.001, 0.999, 1.5, 2.47]) xs.add(d.x + dx);
    for (const x of xs) for (const y of [8.15, 8.65, 9.25]) for (const from of [1, -1]) {
      const start = [x, y, edge - out * 0.5 * from], dir = new T.Vector3(0, 0, out * from);
      ray.set(new T.Vector3(...start), dir); ray.far = 20;
      const want = ray.intersectObject(barrier)[0]?.distance ?? null;
      // Only the gates' own colliders: the track kit has its own rail collider outside them.
      ray.set(new T.Vector3(...start), dir); ray.far = 20;
      const got = ray.intersectObjects(g.colliders)[0]?.distance ?? null;
      if (want === null) expect(got, `closed ray x ${x.toFixed(3)} y ${y} from ${from}`).toBeNull();
      else expect(got, `closed ray x ${x.toFixed(3)} y ${y} from ${from}`).toBeCloseTo(want, 5);
    }
    barrier.geometry.dispose(); (barrier.material as any).dispose();
  }
  // Opening and closing both sides restores the closed pose exactly.
  const snapshot = (list: any[]) => list.map(p => Array.from(p.m.elements)).sort((a, b) => a[12] - b[12] || a[14] - b[14] || a[13] - b[13]);
  const before = snapshot(sceneClosed);
  for (const t of [1, 0, 0.5, 0]) { g.set(3, t); g.set(4, t); }
  expect(snapshot(leafBoxes(station))).toEqual(before);
});

it("gives back the rapid gates' geometry, materials and colliders when the station is left", () => {
  const station = low, g = gates(station);
  expect(g).toBeTruthy();
  const meshes: any[] = [], colliders: any[] = [...g.colliders];
  g.group.traverse((o: any) => { if (o.isMesh) meshes.push(o); });
  expect(meshes.length).toBeGreaterThan(0);
  expect(colliders.length).toBeGreaterThan(0);
  expect(colliders.every((m: any) => m.userData.gteki_role === "collider" && m.parent)).toBe(true);
  const fired = new Map<any, number>();
  const watch = (r: any) => { if (r && typeof r.addEventListener === "function" && !fired.has(r)) { fired.set(r, 0); r.addEventListener("dispose", () => fired.set(r, fired.get(r)! + 1)); } };
  for (const m of meshes) { watch(m); watch(m.geometry); for (const mat of [m.material].flat()) watch(mat); }
  station.dispose();
  for (const [r, n] of fired) expect(n, "disposed resource").toBeGreaterThan(0);
  expect(fired.size).toBeGreaterThanOrEqual(3);
  g.dispose();
  expect(g.group.parent).toBeNull();
  expect(colliders.every((m: any) => m.parent === null)).toBe(true);
  g.dispose();
  g.set(3, 1); g.set(3, 0);
});

// ---- H6: the rapid line on the station clock and its platform doors.

it("keeps both tracks' platform doors shut over a full cycle until the trains have loaded", async () => {
  const station = await buildScene({ THREE: T, quality: "low" } as Parameters<typeof buildScene>[0]);
  const line = station.root.userData.rapidLine, g = gates(station);
  expect(line, "rapid line on the scene root").toBeTruthy();
  expect(g).toBeTruthy();
  expect(line.group.children.length, "no train in the scene before loading").toBe(0);
  for (let s = 0; s <= RAPID_CYCLE; s += 0.25) {
    station.update(0, s);
    for (const track of [3, 4] as const) expect(g.opened(track), `track ${track} platform doors at ${s} s`).toBe(0);
  }
  station.dispose();
});

it("takes the train's opening on the next update when loading ends mid open phase", async () => {
  const station = await buildScene({ THREE: T, quality: "low" } as Parameters<typeof buildScene>[0]);
  const line = station.root.userData.rapidLine, g = gates(station), train = line.trains.find((t: any) => t.track === 3);
  expect(line).toBeTruthy();
  expect(g).toBeTruthy();
  station.update(0, 30);
  expect(train.open, "track 3 in its open phase").toBe(1);
  expect(g.opened(3), "track 3 platform doors before loading").toBe(0);
  await line.load(fail);
  station.update(0, 30);
  expect(g.opened(3), "platform doors on loading at the same clock time").toBe(train.open);
  expect(g.opened(3)).toBe(1);
  station.dispose();
});

it("opens and shuts each track's platform doors with its train doors over one full cycle", async () => {
  const station = scene, line = station.root.userData.rapidLine, g = gates(station);
  expect(line, "rapid line on the scene root").toBeTruthy();
  expect(g).toBeTruthy();
  await line.load(car);
  for (const t of line.trains) {
    let open = 0, shut = 0;
    for (let s = 0; s <= RAPID_CYCLE; s += 0.25) {
      station.update(0, s);
      expect(g.opened(t.track), `track ${t.track} platform doors at ${s} s`).toBe(t.open);
      if (t.open === 1) open++;
      if (t.open === 0) shut++;
    }
    expect(open, `track ${t.track} open clock`).toBeGreaterThan(0);
    expect(shut, `track ${t.track} shut clock`).toBeGreaterThan(0);
  }
  // The platform leaves themselves, not only the reported opening: clear when the train is open, shut when closed.
  for (const [track, edge, out] of RAPID) {
    const train = line.trains.find((t: any) => t.track === track);
    const at = (s: number, want: number) => {
      station.update(0, s);
      expect(train.open, `track ${track} at ${s} s`).toBe(want);
    };
    const plane = edge - out * 0.15;
    const eachDoor = (check: (gap: number, inside: number, x: number) => void) => {
      const boxes = leafBoxes(station);
      for (const d of rapidDoors.filter(d => d.track === track)) {
        const x = d.x, near = boxes.filter(p => p.box.max.x > x - 1.7 && p.box.min.x < x + 1.7 && Math.abs(p.at.z - plane) < 0.35 && p.box.max.y > 8 && p.box.min.y < 9.5);
        const left = Math.max(-Infinity, ...near.filter(p => p.box.max.x <= x + 1e-6).map(p => p.box.max.x));
        const right = Math.min(Infinity, ...near.filter(p => p.box.min.x >= x - 1e-6).map(p => p.box.min.x));
        check(right - left, near.filter(p => p.box.max.x > left + 1e-6 && p.box.min.x < right - 1e-6).length, x);
      }
    };
    at(track === 3 ? 30 : 75, 1);
    eachDoor((gap, inside, x) => {
      expect(gap, `open gap at ${x}`).toBeGreaterThanOrEqual(1.3);
      expect(inside, `leaf in the opening at ${x}`).toBe(0);
    });
    at(track === 3 ? 60 : 15, 0);
    eachDoor((gap, _inside, x) => expect(gap, `shut gap at ${x}`).toBeLessThan(0.02));
  }
});

it("walks a 0.3 m walker across the open platform 4 doorway into the car and back, and keeps it out when closed, moving or away", async () => {
  const station = await buildScene({ THREE: T, quality: "low" } as Parameters<typeof buildScene>[0]);
  const line = station.root.userData.rapidLine;
  const t4 = line.trains.find((t: any) => t.track === 4);
  const door = rapidDoors.find(d => d.track === 4 && d.index === 32)!; // car 8 door
  const car = rapidCarCentre(door.car), floorY = 6.93 + RAPID_FLOOR; // rail top + cabin floor
  const ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0), target = new T.Vector3();
  /** Ground under a point, as the Explorer's groundAt casts it. */
  const ground = (x: number, y: number, z: number) => {
    ray.set(new T.Vector3(x, y + DEFAULT_GROUND.stepUp + 0.05, z), down);
    ray.far = DEFAULT_GROUND.stepUp + DEFAULT_GROUND.stepDown + 0.1;
    return ray.intersectObjects(station.walkable)[0]?.point.y ?? null;
  };
  const cast = (origin: any, dir: any, far: number) => {
    ray.set(origin, dir); ray.far = far;
    const hit = ray.intersectObjects(station.colliders)[0];
    return hit ? { distance: hit.distance, normal: hitNormal(hit, dir) } : null;
  };
  /** A walker at a point: one Explorer walk frame is door carry, body sweep, then ground. */
  const walker = (x: number, y: number, z: number, grounded = true) => {
    const p = new T.Vector3(x, y, z);
    if (grounded) { const g = ground(x, y, z); if (g !== null) p.y = g; }
    return {
      p,
      /** Moves by (dx, dz); true when the frame moved the walker. */
      step(dx: number, dz: number) {
        station.carryWalker?.(p, 1 / 60);
        target.set(p.x + dx, p.y, p.z + dz);
        if (bodyBlock(p, target, cast, WALKER_BODY.radiusM)) return false;
        const g = ground(target.x, p.y, target.z);
        if (!acceptGround(p.y, g)) return false;
        p.set(target.x, g!, target.z);
        return true;
      },
      /** Walks `n` frames along (dx, dz) and returns how many moved. */
      walk(n: number, dx: number, dz: number) { let m = 0; for (let i = 0; i < n; i++) if (this.step(dx, dz)) m++; return m; },
    };
  };
  await line.load(fail);
  // Open: cross from the platform beside the doorway into the car, over the threshold onto the car floor.
  station.update(0, 75);
  expect(t4.phase).toBe("open");
  const platform = door.z + door.stepOff.facing.z * 0.6;
  const w = walker(door.x, 8, platform);
  expect(w.p.y).toBeCloseTo(8, 3);
  expect(w.walk(40, 0, -door.stepOff.facing.z * 0.05), "platform to car").toBe(40);
  expect(w.p.z, "inside the car").toBeLessThan(-13.2);
  expect(w.p.y, "on the car floor").toBeCloseTo(floorY, 2);
  // Inside the car the sides and ends hold: track side, platform side between doors, the car end.
  const side = walker(door.x, floorY, -13.4);
  side.walk(60, 0, -0.05);
  expect(side.p.z, "track-side wall").toBeGreaterThan(-14.8);
  expect(side.p.z, "at the track-side wall").toBeLessThan(-14.4);
  const platformSide = walker(door.x + 2.47, floorY, -13.0);
  platformSide.walk(40, 0, 0.05);
  expect(platformSide.p.z, "platform-side wall between doors").toBeLessThan(-12.4);
  const end = walker(car - 8, floorY, -13.0);
  end.walk(60, -0.05, 0);
  expect(end.p.x, "car end wall").toBeGreaterThan(car - 9.75 + WALKER_BODY.radiusM - 0.05);
  // Back out through the doorway to the platform.
  const back = walker(door.x, floorY, -13.4);
  expect(back.walk(40, 0, door.stepOff.facing.z * 0.05), "car to platform").toBe(40);
  expect(back.p.z, "back on the platform").toBeGreaterThan(-11.7);
  expect(back.p.y, "on the platform deck").toBeCloseTo(8, 2);
  // Closed: the same walk from the platform is stopped at the shut doorway and stays on the deck.
  station.update(0, 6);
  expect(t4.phase).toBe("closed");
  const shut = walker(door.x, 8, platform);
  shut.walk(30, 0, -door.stepOff.facing.z * 0.05);
  expect(shut.p.z, "stopped before the closed door").toBeGreaterThan(-11.8);
  expect(shut.p.y).toBeCloseTo(8, 2);
  // Moving and away: no train floor under the car at all.
  for (const [s, phase] of [[15, "leaving"], [35, "away"], [50, "approach"]] as const) {
    station.update(0, s);
    expect(t4.phase, `at ${s} s`).toBe(phase);
    const g = ground(door.x, 8.5, -13.0);
    expect(g === null || g < 7.5, `no car floor while ${phase} (got ${g})`).toBe(true);
  }
  station.dispose();
});

it("leaves no train object behind when the station is disposed", async () => {
  const station = await buildScene({ THREE: T, quality: "low" } as Parameters<typeof buildScene>[0]);
  const line = station.root.userData.rapidLine;
  expect(line, "rapid line on the scene root").toBeTruthy();
  await line.load(fail);
  const group = station.root.getObjectByName("koenji-rapid-line");
  expect(group, "train group on the station").toBeTruthy();
  expect(group.children.length).toBeGreaterThan(0);
  station.dispose();
  expect(station.root.getObjectByName("koenji-rapid-line"), "train group after disposal").toBeUndefined();
  expect(line.group.parent).toBeNull();
  expect(line.group.children.length).toBe(0);
});
