// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { stationKit } from "../../pilots/shin-koenji/scene/kit.ts";
import { platformDoorMotion } from "../../pilots/shin-koenji/scene/platform-door-motion.ts";
import { DOORS, HEADWAY, trainAt } from "../../pilots/shin-koenji/scene/train.ts";

const TIERS = ["high", "low"] as const;
type Tier = (typeof TIERS)[number];
/** Local z of the opening centre in the gate model: s = 2.999 in gateLeaves. */
const CENTRE_Z = -2.999;
/** Metres one leaf slides at a full opening (gate-leaves.ts). */
const SLIDE = 1.02;
const HEIGHTS = [0.08, 0.23, 0.64, 1.03, 1.175];
const SAMPLES = [0, 14, 16, 17, 18, 35, 36, 37, 40, 54];
const DOOR = -3;

let threePromise: Promise<any> | undefined;
function three() {
  const url = new URL("../../stations/shared/node_modules/three/build/three.module.js", import.meta.url);
  return (threePromise ??= import(/* @vite-ignore */ url.href));
}

async function build(tier: Tier) {
  const THREE = await three();
  const kit = await stationKit({ THREE, quality: tier } as Parameters<typeof stationKit>[0]);
  return { THREE, ...kit };
}

function doorGroups(parts: Map<string, any>) {
  return [...parts].filter(([key]) => key.split(" ")[0] === "doors").map(([key, group]) => ({ key, group }));
}

/** Closed instance matrices of every mesh in the kit's door groups. */
function snapshot(parts: Map<string, any>) {
  const closed = new Map<any, Float32Array>();
  for (const { group } of doorGroups(parts)) {
    for (const mesh of group.children) {
      if (mesh.isInstancedMesh) closed.set(mesh, Float32Array.from(mesh.instanceMatrix.array));
    }
  }
  return closed;
}

interface Placement {
  mesh: any;
  index: number;
  side: 1 | -1;
  /** DOORS centre, positive; the world x of the opening centre is side * door. */
  door: number;
  x: number;
  z: number;
}

/** Door each instance of a split mesh belongs to, read from its closed kit placement. */
function placements(closed: Map<any, Float32Array>, suffix: string): Placement[] {
  const out: Placement[] = [];
  for (const [mesh, base] of closed) {
    if (!mesh.name.endsWith(suffix)) continue;
    for (let i = 0; i < mesh.count; i++) {
      const o = i * 16;
      const side: 1 | -1 = base[o + 2]! > 0 ? 1 : -1;
      const x = base[o + 12]! + base[o + 8]! * CENTRE_Z;
      const z = base[o + 14]! + base[o + 10]! * CENTRE_Z;
      const door = Math.round(side * x);
      expect(Math.abs(side * x - door)).toBeLessThan(1e-4);
      expect(DOORS).toContain(door);
      expect(side * z).toBeGreaterThan(0);
      out.push({ mesh, index: i, side, door, x, z });
    }
  }
  return out;
}

/** Opening from the train clock: only a standing train may open its platform's doors. */
function expectedOpen(elapsed: number, side: 1 | -1) {
  const train = trainAt(elapsed, side);
  if (!train || train.along !== 0) return 0;
  return train.phase === "opening" || train.phase === "open" || train.phase === "closing" ? train.open : 0;
}

/** A leaf is displaced on its local z slide axis from the closed kit placement, by localSlide * SLIDE * open. */
function expectDisplacement(THREE: any, closed: Map<any, Float32Array>, p: Placement, localSlide: number, open: number) {
  const base = closed.get(p.mesh)!;
  const now = p.mesh.instanceMatrix.array as Float32Array;
  const o = p.index * 16;
  for (let k = 0; k < 12; k++) expect(now[o + k], `rotation element ${k}`).toBeCloseTo(base[o + k]!, 6);
  const d = localSlide * SLIDE * open;
  for (let k = 0; k < 3; k++) {
    expect(now[o + 12 + k]!, `translation ${k}`).toBeCloseTo(base[o + 12 + k]! + base[o + 8 + k]! * d, 5);
  }
  // The slide runs along the platform's x axis: left slides one way and right the other on each side.
  expect(now[o + 12]! - base[o + 12]!).toBeCloseTo(-p.side * localSlide * SLIDE * open, 5);
}

function expectMatrices(parts: Map<string, any>, expected: Map<any, Float32Array>) {
  for (const { group } of doorGroups(parts)) {
    for (const mesh of group.children) {
      if (!mesh.isInstancedMesh) continue;
      const want = expected.get(mesh);
      expect(want).toBeDefined();
      const now = mesh.instanceMatrix.array as Float32Array;
      expect(now.length).toBe(want!.length);
      for (let i = 0; i < now.length; i++) expect(now[i], `instance matrix element ${i}`).toBeCloseTo(want![i]!, 6);
    }
  }
}

it.each(TIERS)("runs both platform doors from the train clock (%s)", async tier => {
  const { THREE, parts } = await build(tier);
  const motion = platformDoorMotion({ THREE, parts });
  const closed = snapshot(parts);
  const left = placements(closed, " left leaf");
  const right = placements(closed, " right leaf");
  const all = [...left, ...right];
  expect(all.length).toBeGreaterThan(0);

  // All 18 openings per side, at DOORS centres, on both sets of leaves.
  for (const side of [1, -1] as const) {
    for (const list of [left, right]) {
      const doors = [...new Set(list.filter(p => p.side === side).map(p => p.door))].sort((a, b) => a - b);
      expect(doors).toEqual([...DOORS].sort((a, b) => a - b));
    }
  }
  function checkLeaves(open1: number, open2: number) {
    for (const p of left) expectDisplacement(THREE, closed, p, 1, p.side === 1 ? open1 : open2);
    for (const p of right) expectDisplacement(THREE, closed, p, -1, p.side === 1 ? open1 : open2);
  }

  // Without a ready train body on a side, the doors stay shut even at the scheduled opening.
  motion.update(17);
  expect(motion.opened(1)).toBe(0);
  expect(motion.opened(-1)).toBe(0);
  checkLeaves(0, 0);

  // Delayed readiness opens that side only, from the closed positions, at the clock's fraction.
  motion.setReady(1, true);
  motion.update(17);
  expect(motion.opened(1)).toBeCloseTo(0.5, 6);
  expect(motion.opened(-1)).toBe(0);
  checkLeaves(0.5, 0);
  motion.setReady(-1, true);
  motion.update(17);
  expect(motion.opened(-1)).toBe(0);
  checkLeaves(0.5, 0);
  motion.setReady(1, false);
  motion.update(17);
  expect(motion.opened(1)).toBe(0);
  checkLeaves(0, 0);
  motion.setReady(1, true);
  motion.update(18);
  expect(motion.opened(1)).toBe(1);
  checkLeaves(1, 0);

  // Both sides offset by half the headway, sample times and cycle wrap.
  for (const sample of SAMPLES) {
    for (const offset of [0, HEADWAY / 2, HEADWAY]) {
      const elapsed = sample + offset;
      motion.update(elapsed);
      for (const side of [1, -1] as const) expect(motion.opened(side), `side ${side} at ${elapsed} s`).toBeCloseTo(expectedOpen(elapsed, side), 6);
      checkLeaves(expectedOpen(elapsed, 1), expectedOpen(elapsed, -1));
    }
  }
  // The opposite platform never opens for a train that stops on this one.
  motion.update(17);
  expect([motion.opened(1), motion.opened(-1)]).toEqual([expect.closeTo(0.5, 6), 0]);
  motion.update(17 + HEADWAY / 2);
  expect([motion.opened(1), motion.opened(-1)]).toEqual([0, expect.closeTo(0.5, 6)]);
  // Standing before opening, and moving trains, keep both platforms shut.
  for (const elapsed of [10, 15, 45, 60, 114]) {
    const trains = [trainAt(elapsed, 1), trainAt(elapsed, -1)];
    for (const train of trains) if (train) expect(train.along === 0 && (train.phase === "opening" || train.phase === "open" || train.phase === "closing")).toBe(false);
    motion.update(elapsed);
    expect(motion.opened(1)).toBe(0);
    expect(motion.opened(-1)).toBe(0);
    checkLeaves(0, 0);
  }

  // Repeated updates, seeking back and a wrapped cycle land on the same absolute pose.
  motion.update(17);
  const at17 = snapshot(parts);
  motion.update(17);
  expectMatrices(parts, at17);
  motion.update(18);
  motion.update(17);
  expectMatrices(parts, at17);
  motion.update(36);
  expectMatrices(parts, at17);
  motion.update(0);
  expectMatrices(parts, closed);
  motion.update(HEADWAY + 17);
  expectMatrices(parts, at17);
});

function doorTriangles(THREE: any, list: Placement[], side: 1 | -1, door: number) {
  const tris: any[][] = [];
  for (const p of list) {
    if (p.side !== side || p.door !== door) continue;
    const mesh = p.mesh, geometry = mesh.geometry, pos = geometry.getAttribute("position"), index = geometry.index;
    const local = new THREE.Matrix4().fromArray(mesh.instanceMatrix.array, p.index * 16);
    const world = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, local);
    const count = index ? index.count : pos.count;
    const points: any[] = [];
    for (let i = 0; i < count; i++) {
      const j = index ? index.getX(i) : i;
      points.push(new THREE.Vector3(pos.getX(j), pos.getY(j), pos.getZ(j)).applyMatrix4(world));
    }
    for (let i = 0; i < count; i += 3) tris.push([points[i], points[i + 1], points[i + 2]]);
  }
  return tris;
}

function blockedAt(THREE: any, tris: any[][], side: 1 | -1, x: number, height: number) {
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  ray.origin.set(x, -4 + height, side * 3.5);
  ray.direction.set(0, 0, side);
  return tris.some(([a, b, c]) => ray.intersectTriangle(a, b, c, false, hit));
}

function narrowestPassage(THREE: any, tris: any[][], side: 1 | -1, centreX: number) {
  return Math.min(...HEIGHTS.map(height => {
    expect(blockedAt(THREE, tris, side, centreX, height), `centre clear at ${height} m`).toBe(false);
    const edge = (direction: number) => {
      let clear = 0, stop = 1.4;
      expect(blockedAt(THREE, tris, side, centreX + direction * stop, height), "blocked beyond the opening").toBe(true);
      for (let i = 0; i < 22; i++) {
        const q = (clear + stop) / 2;
        if (blockedAt(THREE, tris, side, centreX + direction * q, height)) stop = q;
        else clear = q;
      }
      return stop;
    };
    return edge(1) + edge(-1);
  }));
}

function bounds(THREE: any, tris: any[][]) {
  const box = new THREE.Box3();
  for (const tri of tris) for (const point of tri) box.expandByPoint(point);
  return [...box.min.toArray(), ...box.max.toArray()] as number[];
}

it.each(TIERS)("shares the split, fixes cabinets and opens real clearances (%s)", async tier => {
  const { THREE, parts, root } = await build(tier);
  const original = doorGroups(parts).flatMap(({ key, group }) =>
    group.children.filter((mesh: any) => mesh.isInstancedMesh).map((mesh: any) => ({
      key,
      name: mesh.name,
      geometry: mesh.geometry,
      material: mesh.material,
      position: mesh.geometry.getAttribute("position"),
      count: mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.getAttribute("position").count,
    })));
  expect(original.length).toBeGreaterThan(0);

  const motion = platformDoorMotion({ THREE, parts, ready: { 1: true, [-1]: true } });
  const closed = snapshot(parts);

  // Every original whole-gate instance is replaced by fixed, left and right split pieces.
  const children = doorGroups(parts).flatMap(({ key, group }) => group.children.map((mesh: any) => ({ key, mesh })));
  const kinds = new Map<string, Set<any>>();
  for (const { key, mesh } of children) {
    expect(mesh.isInstancedMesh, `${key} ${mesh.name}`).toBe(true);
    const kind = mesh.name.match(/(fixed|left leaf|right leaf)$/)?.[1];
    expect(kind, `${key} ${mesh.name}`).toBeDefined();
    expect(original.some(o => o.geometry === mesh.geometry), "whole gate geometry no longer drawn").toBe(false);
    const position = mesh.geometry.getAttribute("position");
    const source = original.find(o => o.position === position);
    expect(source, `${key} ${mesh.name} shares a source position buffer`).toBeDefined();
    for (const name of Object.keys(source!.geometry.attributes)) {
      expect(mesh.geometry.getAttribute(name), `${key} ${mesh.name} ${name}`).toBe(source!.geometry.getAttribute(name));
    }
    expect(mesh.material, `${key} ${mesh.name} material`).toBe(source!.material);
    const splitKey = `${source!.name}:${kind}`;
    if (!kinds.has(splitKey)) kinds.set(splitKey, new Set());
    kinds.get(splitKey)!.add(mesh.geometry);
  }
  // One split geometry per source piece, reused across the three door groups.
  for (const [key, geometries] of kinds) expect(geometries.size, `${key} geometry shared`).toBe(1);
  // Each source's fixed, left and right triangles partition its original triangles.
  const sources = new Map<any, { name: string; position: any; count: number }>();
  for (const o of original) if (!sources.has(o.geometry)) sources.set(o.geometry, { name: o.name, position: o.position, count: o.count });
  for (const source of sources.values()) {
    const byKind = new Map<string, any>();
    for (const { mesh } of children) {
      if (mesh.geometry.getAttribute("position") !== source.position) continue;
      const kind = mesh.name.match(/(fixed|left leaf|right leaf)$/)![1]!;
      byKind.set(kind, mesh.geometry);
    }
    let total = 0;
    for (const [kind, geometry] of byKind) {
      expect(geometry.index, `${source.name} ${kind} indexed`).not.toBeNull();
      expect(geometry.index.count, `${source.name} ${kind} faces`).toBeGreaterThan(0);
      total += geometry.index.count;
    }
    expect(total, `${source.name} partition`).toBe(source.count);
  }
  expect([...new Set(children.map(({ mesh }) => mesh.name.match(/(fixed|left leaf|right leaf)$/)![1]))].sort())
    .toEqual(["fixed", "left leaf", "right leaf"]);

  const fixedList = placements(closed, " fixed");
  const leafList = [...placements(closed, " left leaf"), ...placements(closed, " right leaf")];
  expect(fixedList.length).toBeGreaterThan(0);
  expect(leafList.length).toBeGreaterThan(0);

  function worldList(side: 1 | -1, door: number, kind: "all" | "fixed" | "leaves") {
    root.updateMatrixWorld(true);
    const list = kind === "fixed" ? fixedList : kind === "leaves" ? leafList : [...fixedList, ...leafList];
    return doorTriangles(THREE, list, side, door);
  }
  function checkFixed() {
    for (const p of fixedList) expectDisplacement(THREE, closed, p, 0, 0);
  }

  const side1X = DOOR, side2X = -DOOR;
  motion.update(0);
  checkFixed();
  expect(blockedAt(THREE, worldList(1, DOOR, "all"), 1, side1X, 0.64), "closed centre").toBe(true);
  expect(blockedAt(THREE, worldList(-1, DOOR, "all"), -1, side2X, 0.64), "closed centre on platform 2").toBe(true);

  // Halfway through opening, the leaves have moved 0.51 m each: a 0.98 m clear passage.
  motion.update(17);
  checkFixed();
  const half1 = worldList(1, DOOR, "all");
  expect(narrowestPassage(THREE, half1, 1, side1X)).toBeCloseTo(0.98, 2);
  expect(blockedAt(THREE, worldList(-1, DOOR, "all"), -1, side2X, 0.64), "opposite side stays shut").toBe(true);

  // Fully open, the 1.02 m slide leaves 1.86 m between the fixed posts.
  motion.update(18);
  checkFixed();
  const open1 = worldList(1, DOOR, "all");
  expect(narrowestPassage(THREE, open1, 1, side1X)).toBeCloseTo(1.86, 2);
  const fixed1 = worldList(1, DOOR, "fixed");
  for (const height of [0.23, 0.64, 1.03]) {
    expect(blockedAt(THREE, fixed1, 1, side1X - 1.0, height), "fixed post").toBe(true);
    expect(blockedAt(THREE, fixed1, 1, side1X + 1.0, height), "fixed post").toBe(true);
  }

  // Platform 2 runs the same opening half a cycle later, against its own fixed cabinets.
  motion.update(77);
  checkFixed();
  expect(narrowestPassage(THREE, worldList(-1, DOOR, "all"), -1, side2X)).toBeCloseTo(0.98, 2);
  expect(blockedAt(THREE, worldList(1, DOOR, "all"), 1, side1X, 0.64), "opposite side stays shut").toBe(true);
  motion.update(78);
  checkFixed();
  expect(narrowestPassage(THREE, worldList(-1, DOOR, "all"), -1, side2X)).toBeCloseTo(1.86, 2);
  const fixed2 = worldList(-1, DOOR, "fixed");
  for (const height of [0.23, 0.64, 1.03]) {
    expect(blockedAt(THREE, fixed2, -1, side2X - 1.0, height), "fixed post").toBe(true);
    expect(blockedAt(THREE, fixed2, -1, side2X + 1.0, height), "fixed post").toBe(true);
  }

  // Cabinet meshes keep the kit placement in world space at every stage.
  motion.update(0);
  root.updateMatrixWorld(true);
  const closedFixed = worldList(1, DOOR, "fixed");
  motion.update(18);
  checkFixed();
  const openFixed = worldList(1, DOOR, "fixed");
  expect(closedFixed.length).toBe(openFixed.length);
  const before = bounds(THREE, closedFixed), after = bounds(THREE, openFixed);
  before.forEach((value, i) => expect(after[i]).toBeCloseTo(value, 5));
  // And the fixed mesh really covers the opening's depth and height on the platform edge.
  expect(before[0]).toBeLessThan(side1X - 2.9);
  expect(before[3]).toBeGreaterThan(side1X + 2.9);
  expect(before[1]).toBeLessThan(-4 + 0.3);
  expect(before[4]).toBeGreaterThan(-4 + 1.1);
});