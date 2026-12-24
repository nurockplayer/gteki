// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../../../shinjuku/data/bundle.ts";
import { depatoPreviewBundle, layouts as shinjukuLayouts } from "../../../shinjuku/scene/depato.ts";
import manifest from "../../gteki/station.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import tenants from "../../gteki/tenants.json";
import { buildDepatoInterior } from "./interior.ts";
import type { DepatoLayout } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { SHOPPER, browseLoop, buildRetailShoppers, colliderBoxes, retailReservations, retailStretches, shopperDressing, storeContact,
  stretchGap, type Pose, type Stretch } from "./retail-shoppers.ts";
import { buildTobuInterior } from "./tobu-interior.ts";
import { TOBU_JR_LEVEL, tobuJrReservation } from "./tobu-jr-reservation.ts";

const r = SHOPPER.radiusM;
const open = { aisleX: 0, y: 0, cap: 8, contains: () => true, supports: () => true, obstacles: [], reserved: [], corridors: [] };
type Opts = Partial<Parameters<typeof retailStretches>[0]>;
const pick = (counters: { x: number; z: number; facing: number }[], extra: Opts = {}) =>
  retailStretches({ ...open, counters, ...extra });
const pose = (): Pose => ({ x: 0, z: 0, heading: 0, walked: 0, standing: true });
/** Every shopper's pose at the same instants, 30 Hz from t = 50 s. */
const track = (list: readonly Stretch[], seconds = 120, dt = 1 / 30) => {
  const loops = list.map(browseLoop);
  return Array.from({ length: Math.round(seconds / dt) }, (_, i) => loops.map(loop => loop.at(50 + i * dt, pose())));
};
const closest = (list: readonly Stretch[]) => track(list).reduce((min, frame) => frame.reduce((m, a, i) =>
  frame.slice(i + 1).reduce((n, b) => Math.min(n, Math.hypot(a.x - b.x, a.z - b.z)), m), min), Infinity);

describe("retail stretches", () => {
  it("spaces shoppers across an aisle as well as along one lane", () => {
    // Counters facing each other across a 2.6 m aisle put their lanes 1.1 m apart: only the first keeps a shopper.
    expect(pick([{ x: 10, z: 0, facing: 1 }, { x: 13.7, z: 0, facing: -1 }]).map(s => s.id)).toEqual(["retail-0"]);
    const staggered = pick([{ x: 10, z: 0, facing: 1 }, { x: 13.7, z: 4, facing: -1 }]);
    expect(staggered).toHaveLength(2);
    expect(closest(staggered)).toBeGreaterThanOrEqual(SHOPPER.gapM);
  });

  it("keeps one shopper per stretch where neighbouring lanes overlap, even with only one or two candidates", () => {
    const row = [0, 1.55, 3.1, 4.65, 6.2].map(z => ({ x: 10, z, facing: 1 }));
    const kept = pick(row);
    expect(kept.map(s => s.id)).toEqual(["retail-0", "retail-3"]);
    expect(stretchGap(kept[0]!, kept[1]!)).toBeGreaterThanOrEqual(SHOPPER.gapM);
    expect(closest(kept)).toBeGreaterThanOrEqual(SHOPPER.gapM);
    // The old phone crowd put 4 walkers on a single lane; now 1 or 2 overlapping lanes give exactly one shopper.
    expect(pick(row.slice(0, 1), { cap: 4 })).toHaveLength(1);
    expect(pick(row.slice(0, 2), { cap: 4 })).toHaveLength(1);
    expect(pick(row, { cap: 1 })).toHaveLength(1);
  });

  it("adds nobody where the old lanes had nobody", () => {
    expect(pick([{ x: 5, z: 0, facing: 1 }])).toEqual([]); // within 6 m of the main aisle
    expect(pick([{ x: 10, z: 0, facing: 1 }], { contains: ([, z]) => z < 1.2 })).toEqual([]); // a lane end off the plate
    expect(pick([])).toEqual([]);
  });

  it("clips or drops stretches at guide paths, escalator banks, reservations, colliders and holes", () => {
    const counter = [{ x: 10, z: 0, facing: 1 }];
    const end = (s: Stretch[]) => [s[0]!.z0, s[0]!.z1].map(v => Math.round(v * 10) / 10);
    // A guide edge crossing the lane 2.05 m from the counter: the stretch stops 1.2 m + a body short of it.
    expect(end(pick(counter, { corridors: [[[0, 2.05], [20, 2.05]]] }))).toEqual([-1.3, 0.5]);
    expect(pick(counter, { corridors: [[[0, 1], [20, 1]]] })).toEqual([]);
    // An escalator bank box over the lane, or a reserved channel (Tobu's JR notch), drops or trims it.
    expect(pick(counter, { reserved: [{ x0: 4, x1: 14.8, z0: -5, z1: 5 }] })).toEqual([]);
    const blocked = (x0: number, x1: number, z0: number, z1: number) => z1 > 0.85 && x0 < 12;
    const trimmed = pick(counter, { blocked });
    expect(end(trimmed)).toEqual([-1.3, 0.5]);
    expect(track(trimmed).every(([p]) => !blocked(p!.x - r, p!.x + r, p!.z - r, p!.z + r))).toBe(true);
    // A rack in the lane, and a floor hole beyond 0.9 m, end the stretch a body short of them.
    expect(end(pick(counter, { obstacles: [{ x0: 10.9, x1: 11.7, z0: -1.6, z1: -0.95 }] }))).toEqual([-0.6, 1.3]);
    const ledge = pick(counter, { supports: (_, z) => z < 0.9 });
    expect(track(ledge).every(([p]) => p!.z + r < 0.9)).toBe(true);
  });

  it("keeps one shopper on a floor no lane fits only with keepPresence, at the same real counter", () => {
    const counter = [{ x: 10, z: 0, facing: 1 }], body = { x0: 9.45, x1: 10.55, z0: -0.75, z1: 0.75 };
    const keep = (extra: Opts) => pick(counter, { obstacles: [body], keepPresence: true, ...extra });
    const gap = (s: Stretch) => Math.hypot(Math.max(body.x0 - s.x, 0, s.x - body.x1), Math.max(body.z0 - s.z0, 0, s.z0 - body.z1));
    const cm = (v: number) => Math.round(v * 100) / 100;
    // A lane end off the plate: the old rule drops the counter; presence walks the lane's safe run instead.
    const off: Opts = { contains: ([, z]) => z < 1.2 };
    expect(pick(counter, { obstacles: [body], ...off })).toEqual([]);
    const run = keep(off)[0]!;
    expect([run.x, run.z0, run.z1].map(cm)).toEqual([11.3, -1.3, 1.1]);
    expect(browseLoop(run).speed).toBeGreaterThan(0);
    // A walk edge 1.35 m off the 1.3 m lane (11F–15F): the unused 1.1 m side lane, 1.55 m off it, takes the walk.
    const guide: Opts["corridors"] = [[[12.65, -9], [12.65, 9]]];
    expect(keep({ corridors: guide }).map(s => [cm(s.x), cm(s.z1 - s.z0)])).toEqual([[11.1, 2.6]]);
    // An escalator-bank box over all but its end: a standing window shopper there looks at the counter's corner.
    const corner = keep({ corridors: guide, reserved: [{ x0: 9.7, x1: 20, z0: -5, z1: 0.9 }] })[0]!;
    expect([cm(corner.x), corner.z0 === corner.z1, corner.z0 - 0.9 >= r]).toEqual([11.1, true, true]);
    expect(corner.view).toBeCloseTo(Math.atan2(body.x1 - corner.x, body.z1 - corner.z0), 9);
    const loop = browseLoop(corner), still = loop.at(0, pose());
    expect([loop.speed, still.standing, still.walked, shopperDressing(corner).speed]).toEqual([0, true, 0, 0]);
    for (const t of [3, 47, 1e4]) expect(loop.at(t, pose())).toEqual(still);
    // Every lane reserved (10F): the counter's end, off the box by a body, at the lanes' 0.75 m face clearance.
    const reserved = [{ x0: 10.25, x1: 20, z0: -5, z1: 5 }], end = keep({ reserved })[0]!;
    expect([cm(end.z0), cm(end.z1), cm(gap(end)), end.view]).toEqual([1.5, 1.5, 0.75, Math.PI]);
    expect(end.x).toBeGreaterThanOrEqual(body.x0);
    expect(end.x + r).toBeLessThanOrEqual(10.25);
    // A neighbouring counter on that end sends it to the other end; a counter with no free place stays without one.
    expect(cm(keep({ reserved, obstacles: [body, { ...body, z0: 0.8, z1: 2.3 }] })[0]!.z0)).toBe(-1.5);
    expect(keep({ reserved: [{ x0: 0, x1: 20, z0: -5, z1: 5 }] })).toEqual([]);
    // Within 6 m of the main aisle, or on a floor that already has a shopper, nothing changes.
    expect(pick([{ x: 5, z: 0, facing: 1 }], { keepPresence: true })).toEqual([]);
    const row = [0, 1.55, 3.1, 4.65, 6.2].map(z => ({ x: 10, z, facing: 1 })), part: Opts["corridors"] = [[[12.65, -9], [12.65, 3]]];
    expect(pick(row, { corridors: part })).toHaveLength(1);
    expect(pick(row, { keepPresence: true, corridors: part })).toEqual(pick(row, { corridors: part }));
  });

  it("is deterministic", () => {
    const row = [0, 1.55, 3.1, 8, 9.55].flatMap(z => [{ x: 10, z, facing: 1 }, { x: 13.7, z: z + 0.7, facing: -1 }]);
    expect(pick(row)).toEqual(pick(row));
    const [a, b] = [browseLoop(pick(row)[0]!), browseLoop(pick(row)[0]!)];
    for (const t of [0, 3.3, 47, 1e4]) expect(a.at(t, pose())).toEqual(b.at(t, pose()));
  });
});

describe("browse loop", () => {
  const stretch: Stretch = { id: "retail-7", counter: 7, x: 11.3, z0: -1.3, z1: 1.3, facing: 1, y: 4.5 };

  it("walks without jumps, turns smoothly and lingers facing the display", () => {
    const loop = browseLoop(stretch), dt = 1 / 30;
    const frames = track([stretch], loop.period * 3, dt).map(([p]) => p!);
    const maxTurn = Math.PI / 2 * 1.5 / SHOPPER.turnS * dt;
    frames.slice(1).forEach((p, i) => {
      const q = frames[i]!;
      expect(Math.abs(p.z - q.z)).toBeLessThanOrEqual(loop.speed * Math.PI / 2 * dt + 1e-9);
      expect(Math.abs(Math.atan2(Math.sin(p.heading - q.heading), Math.cos(p.heading - q.heading)))).toBeLessThanOrEqual(maxTurn + 1e-6);
    });
    expect(frames.every(p => p.x === stretch.x && p.z >= stretch.z0 - 1e-9 && p.z <= stretch.z1 + 1e-9)).toBe(true);
    expect(Math.min(...frames.map(p => p.z))).toBeCloseTo(stretch.z0, 6);
    expect(Math.max(...frames.map(p => p.z))).toBeCloseTo(stretch.z1, 6);
    expect(frames.filter(p => p.standing).length / frames.length).toBeGreaterThan(0.5);
    // The display is at -x: heading -π/2 while looking.
    expect(frames.filter(p => p.standing && Math.abs(p.heading + Math.PI / 2) < 1e-9).length).toBeGreaterThan(frames.length / 4);
    expect(loop.speed).toBeGreaterThanOrEqual(0.55);
    expect(loop.speed).toBeLessThanOrEqual(0.8);
  });

  it("reports the distance walked as the crowd's leg clock and stands planted on its own floor", () => {
    const person = shopperDressing(stretch), loop = browseLoop(stretch), position = new THREE.Vector3(), direction = new THREE.Vector3();
    expect(person.contactY).toBe(stretch.y);
    for (let t = 1; t < 120; t += 0.37) {
      expect(person.sample(t, position, direction)).toBe(true);
      const p = loop.at(t, pose());
      expect(person.speed * t).toBeCloseTo(p.walked, 9);
      if (p.standing) expect(person.speed).toBe(0);
      expect([position.x, position.y, position.z]).toEqual([p.x, stretch.y, p.z]);
      expect(direction.length()).toBeCloseTo(1, 9);
    }
  });
});

describe("shared contact", () => {
  it("makes one contact per store on first use and frees it once across every floor", () => {
    const texture = new THREE.Texture(), geometry = new THREE.PlaneGeometry(0.84, 0.84), material = new THREE.MeshBasicMaterial({ map: texture });
    const freed = { texture: 0, geometry: 0, material: 0 };
    texture.addEventListener("dispose", () => freed.texture++);
    geometry.addEventListener("dispose", () => freed.geometry++);
    material.addEventListener("dispose", () => freed.material++);
    const make = vi.fn(() => new THREE.Mesh(geometry, material));
    const contact = storeContact(make);
    expect(buildRetailShoppers(THREE, [], null, contact.get)).toBeNull();
    expect(make).not.toHaveBeenCalled();
    const floors = [0, 4.5, 9].map(y => buildRetailShoppers(THREE, [{ id: "retail-0", counter: 0, x: 11.3, z0: -1.3, z1: 1.3, facing: 1, y }], null, contact.get)!);
    expect(make).toHaveBeenCalledTimes(1);
    for (const [i, crowd] of floors.entries()) {
      crowd.update(1 / 30, 20);
      const shadows = crowd.group.getObjectByName("commuter-contact-shadows") as THREE.InstancedMesh;
      expect(shadows.material).toBe(material);
      const m = new THREE.Matrix4(), at = new THREE.Vector3(), scale = new THREE.Vector3();
      shadows.getMatrixAt(0, m);
      m.decompose(at, new THREE.Quaternion(), scale);
      expect(scale.x).toBeGreaterThan(0);
      expect(at.y).toBeCloseTo([0, 4.5, 9][i]! + 0.012, 6);
    }
    floors.forEach(crowd => crowd.dispose());
    contact.dispose();
    expect(freed).toEqual({ texture: 1, geometry: 1, material: 1 });
  });
});

// Node has no canvas. Full-em glyph widths are enough for the sign packers, as in interior.test.ts.
const canvas = () => vi.stubGlobal("document", {
  createElement: () => ({ getContext: () => ({ font: "", measureText(text: string) { return { width: text.length * Number(this.font.match(/([\d.]+)px/)![1]) }; }, fillRect() {}, fillText() {} }) }),
});
const ik = parseStationFiles(manifest, graph, pois, tenants);
if (!ik.ok) throw new Error("Ikebukuro station files failed validation");

/** Every floor's shoppers, keyed by level, from a loaded interior. */
function shoppersOf(plan: DepatoLayout, bundle: SceneContext["bundle"], quality: "high" | "low") {
  const ctx = { THREE, bundle, enuToRenderer, quality } as SceneContext;
  const tobu = plan.input.store.id === "tobu-ikebukuro";
  const interior = (tobu ? buildTobuInterior : buildDepatoInterior)(ctx, plan, new THREE.Texture());
  try {
    const { level, point: [x, z] } = plan.input.entrances[0]!;
    interior.setAvatar({ x, y: plan.height(level), z });
    interior.update(new THREE.PerspectiveCamera());
    const floors = new Map<string, Stretch[]>();
    interior.root.traverse(object => {
      const list = object.userData.retailStretches as Stretch[] | undefined;
      const floor = list && plan.floors.find(f => plan.height(f.level) === list[0]!.y);
      if (floor) floors.set(floor.level, list!);
    });
    return { floors, boxes: (y: number) => colliderBoxes(interior.colliders, y) };
  } finally {
    interior.dispose();
  }
}

/**
 * Real-floor invariants: cap, spacing, flat support, colliders, escalator banks and the preview guide stay clear; a
 * standing window shopper keeps a body's clearance from, and stays within a metre of, a counter or other collider.
 */
function expectClear(plan: DepatoLayout, bundle: SceneContext["bundle"], floors: Map<string, Stretch[]>, boxes: (y: number) => ReturnType<typeof colliderBoxes>, cap: number) {
  const gap = (b: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1));
  for (const [level, list] of floors) {
    const label = `${plan.input.store.id} ${level}`, contains = plan.plate(level).contains, { corridors, reserved } = retailReservations(plan, level, bundle);
    expect(list.length, label).toBeLessThanOrEqual(cap);
    list.forEach((a, i) => list.slice(i + 1).forEach(b => expect(stretchGap(a, b), label).toBeGreaterThanOrEqual(SHOPPER.gapM)));
    const obstacles = boxes(list[0]!.y), problems: string[] = [];
    for (const s of list) for (let z = s.z0; z <= s.z1 + 1e-9; z += 0.1) {
      const at = `${s.id}@${z.toFixed(1)}`;
      if (!contains([s.x, z])) problems.push(`${at} off the plate`);
      if (obstacles.some(b => gap(b, s.x, z) < r - 1e-9)) problems.push(`${at} in a collider`);
      if (reserved.some(b => gap(b, s.x, z) < r - 1e-9)) problems.push(`${at} at an escalator bank`);
      if (s.z0 === s.z1 && !obstacles.some(b => gap(b, s.x, z) <= 1)) problems.push(`${at} standing away from any counter`);
      for (const [[ax, az], [bx, bz]] of corridors) {
        const t = Math.max(0, Math.min(1, ((s.x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1)));
        if (Math.hypot(s.x - ax - t * (bx - ax), z - az - t * (bz - az)) < SHOPPER.guideM + r - 1e-9) problems.push(`${at} on the guide`);
      }
    }
    expect(problems, label).toEqual([]);
  }
}

describe("store floors", () => {
  it("spaces Tobu's shoppers on every floor, keeps the JR notch clear and places them the same way each load", () => {
    canvas();
    try {
      const plan = ikebukuroDepatoLayouts().find(p => p.input.store.id === "tobu-ikebukuro")!, bundle = previewBundle(ik.bundle);
      const { floors, boxes } = shoppersOf(plan, bundle, "high");
      expect(floors.size).toBeGreaterThan(0);
      expectClear(plan, bundle, floors, boxes, 8);
      const jr = tobuJrReservation(plan.input.footprint);
      for (const s of floors.get(TOBU_JR_LEVEL) ?? []) expect(jr.overlaps(s.x - r, s.x + r, s.z0 - r, s.z1 + r)).toBe(false);
      // The 15F capture: four people on one 2.6 m strip. Now each person walks a stretch of their own.
      if (floors.has("15F")) expect(closest(floors.get("15F")!)).toBeGreaterThanOrEqual(SHOPPER.gapM);
      expect(JSON.stringify([...shoppersOf(plan, bundle, "high").floors])).toBe(JSON.stringify([...floors]));
      // tobu-b1-public.test.ts wants people on every phone floor. On the 10F–15F tower plates the counters' lanes sit in
      // the escalator-bank box and 1.35 m or less from its walk loop: they keep standing window shoppers at a counter.
      const low = shoppersOf(plan, bundle, "low"), levels = plan.floors.map(f => f.level);
      expect([...low.floors.keys()].sort()).toEqual([...levels].sort());
      expectClear(plan, bundle, low.floors, low.boxes, 4);
      const tower = levels.slice(levels.indexOf("10F"));
      expect(tower).toEqual(["10F", "11F", "12F", "13F", "14F", "15F"]);
      expect(tower.map(level => low.floors.get(level)!.every(s => s.z0 === s.z1))).toEqual(tower.map(() => true));
      expect(tower.map(level => floors.get(level)?.length)).toEqual(tower.map(level => low.floors.get(level)!.length));
    } finally {
      vi.unstubAllGlobals();
    }
  }, 60_000);

  it("spaces shoppers in both stations' shared-kit stores and keeps phones without them", () => {
    canvas();
    try {
      const previews = [
        { bundle: previewBundle(ik.bundle), layouts: ikebukuroDepatoLayouts().filter(p => p.input.store.id !== "tobu-ikebukuro") },
        { bundle: depatoPreviewBundle(loadShinjukuBundle().bundle), layouts: shinjukuLayouts },
      ];
      let floors = 0;
      for (const { bundle, layouts } of previews) for (const plan of layouts) {
        const high = shoppersOf(plan, bundle, "high");
        floors += high.floors.size;
        expectClear(plan, bundle, high.floors, high.boxes, 8);
        expect(shoppersOf(plan, bundle, "low").floors.size, plan.input.store.id).toBe(0);
      }
      expect(floors).toBeGreaterThan(0);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 180_000);
});
