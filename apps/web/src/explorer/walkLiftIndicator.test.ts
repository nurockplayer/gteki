// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// In-car floor readout (2026-12-16 JST): derived only from the ride trip's own localized destination names and rise,
// fixed flush on the car's -X and -Z walls, on the sealed-ride layer alone, shown only with the walls fully closed
// during a ride, on the deck instance's own pose.
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { LocalizedText } from "@gteki/schema";
import { WALKER_BODY } from "@gteki/scene-api";
import { buildConnectors } from "./greyboxConnectors.ts";
import { FOV } from "./followCamera.ts";
import { verticalRun, type LiftTrip } from "./walkLift.ts";
import { LIFT_CAB_LAYER, createLiftCab, deckInstances, drawCabView, nearReach, type CabFrame, type LiftCab } from "./walkLiftCab.ts";
import { LiftIndicator, createLiftIndicator, floorLabel, liftReadout, parseFloorName, type IndicatorTrip } from "./walkLiftIndicator.ts";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";

function deckStation() {
  const station = createSyntheticBundle([
    syntheticEdge("lift", "start", "upper", { mode: "elevator", attributes: { sceneGap: true } }),
    syntheticEdge("hall-low", "start", "a", { mode: "walk" }),
    syntheticEdge("hall-high", "upper", "upper-2", { mode: "walk" }),
  ]);
  const at: Record<string, { x: number; y: number; z: number }> = { start: { x: 0, y: 0, z: 0 }, upper: { x: 0, y: 0, z: 4 }, a: { x: 3, y: 0, z: 0 }, "upper-2": { x: 0.6, y: 3, z: 4 } };
  for (const node of station.nodes) if (at[node.id]) node.position = at[node.id]!;
  return station;
}
const build = () => buildConnectors(deckStation(), () => true, { hasFloor: () => false, nearMesh: () => false }, "high");
const SHAFT = { x: -3.94, z: -3.67 };
const DECK_Y = -9.3;

/** Station-authored names as the schema carries them: Japanese texts are "ja", the rest "en". */
const names = (...texts: string[]): LocalizedText[] => texts.map((text) => ({ lang: /[^\x00-\x7f]/.test(text) ? "ja" : "en", text }));
const trip = (fromY: number, toY: number, ...texts: string[]): IndicatorTrip => ({ from: { y: fromY }, to: { y: toY, names: names(...texts) } });
function cabOf(closed = true): LiftCab {
  const cab = createLiftCab(build().liftDecks!.mesh)!;
  if (closed) step(cab, 10);
  return cab;
}
const step = (cab: LiftCab, remainingS: number): number => cab.step(Object.assign(cab.frame, { centre: SHAFT, deckY: DECK_Y, actor: SHAFT, radius: WALKER_BODY.radiusM, camera: SHAFT, nearReach: 0.08, remainingS, dt: 1 / 60, snap: true } satisfies CabFrame));
const verts = (m: THREE.Mesh, count = Infinity) => {
  const a = m.geometry.getAttribute("position") as THREE.BufferAttribute, n = Math.min(count, a.count), out: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) out.push(new THREE.Vector3().fromBufferAttribute(a, i));
  return out;
};

describe("floor names", () => {
  it.each([["1F", "1F"], ["B1", "B1"], ["B1F", "B1"], ["B2", "B2"], ["B4", "B4"], ["B7", "B7"], ["地下1階", "B1"], ["地下2階", "B2"], ["地下4階", "B4"], ["地下7階", "B7"], ["地下四階", "B4"], ["1階", "1F"], ["地上1階", "1F"], ["３階", "3F"], ["Ｂ７", "B7"], [" 12F ", "12F"], ["b2f", "B2"]])("reads %s as %s", (raw, label) => {
    expect(parseFloorName(raw)).toBe(label);
  });
  it.each(["", "1", "0F", "B0", "B100", "101F", "Lobby", "中2階", "B1-2", "地下", "地下階", "B", "Ground", "1F-2F"])("refuses %j", (raw) => {
    expect(parseFloorName(raw)).toBeNull();
  });
});

describe("floor of a stop's localized names", () => {
  it("reads the real Japanese and English names of 1F, B1, B2, B4 and B7 together", () => {
    for (const [ja, en, label] of [["1階", "1F", "1F"], ["地下1階", "B1", "B1"], ["地下2階", "B2F", "B2"], ["地下4階", "B4", "B4"], ["地下7階", "B7F", "B7"]] as const) {
      expect(floorLabel(names(ja, en)), `${ja} ${en}`).toBe(label);
      expect(floorLabel(names(ja)), ja).toBe(label);
      expect(floorLabel(names(en)), en).toBe(label);
      expect(floorLabel([{ lang: "en", text: en }, { lang: "ja", text: ja }]), `${en} ${ja}`).toBe(label);
    }
  });

  it("omits a floor whose names disagree, are unreadable or are absent", () => {
    expect(floorLabel(undefined)).toBeNull();
    expect(floorLabel([])).toBeNull();
    expect(floorLabel(names("地下1階", "1F"))).toBeNull();
    expect(floorLabel(names("B1", "B2"))).toBeNull();
    expect(floorLabel(names("中2階", "Mezzanine"))).toBeNull();
    expect(floorLabel(names("Concourse", "コンコース"))).toBeNull();
    // The same floor in two spellings is one floor; an unrelated name beside a floor does not change it.
    expect(floorLabel(names("B1", "地下1階", "B1F"))).toBe("B1");
    expect(floorLabel(names("Concourse", "1F"))).toBe("1F");
  });
});

describe("readout of a trip", () => {
  it("takes the destination's floor and the real direction, for 1F, B1, B2, B4 and B7 from any origin", () => {
    const rises: [number, number][] = [[-30, 0], [0, -30], [-9.3, -1.5], [-1.5, -9.3]];
    for (const [label, ...texts] of [["1F", "1階", "1F"], ["B1", "地下1階", "B1"], ["B2", "地下2階", "B2"], ["B4", "地下4階", "B4"], ["B7", "地下7階", "B7"]] as const) {
      for (const [from, to] of rises) expect(liftReadout(trip(from, to, ...texts))).toEqual({ label, dir: to > from ? "up" : "down" });
    }
  });

  it("reads a real LiftTrip's destination, not its origin", () => {
    const real: LiftTrip = { from: { y: -9.3, names: names("地下4階", "B4") }, to: { y: -1.5, names: names("地下1階", "B1") } };
    expect(liftReadout(real)).toEqual({ label: "B1", dir: "up" });
    expect(liftReadout({ from: real.to, to: real.from })).toEqual({ label: "B4", dir: "down" });
  });

  it("claims nothing it cannot read: no names, two different floors, or a name that is not a floor", () => {
    expect(liftReadout(null)).toBeNull();
    expect(liftReadout({ from: { y: 0 }, to: { y: 4 } })).toBeNull();
    expect(liftReadout(trip(0, 4))).toBeNull();
    expect(liftReadout(trip(0, 4, "1F", "B1"))).toBeNull();
    expect(liftReadout(trip(0, 4, "地下1階", "1F"))).toBeNull();
    expect(liftReadout(trip(0, 4, "Exit 3", "Concourse"))).toBeNull();
    expect(liftReadout(trip(0, 4, "B1", "地下1階"))).toEqual({ label: "B1", dir: "up" });
    expect(liftReadout(trip(0, 4, "Concourse", "1F"))).toEqual({ label: "1F", dir: "up" });
  });

  it("shows no arrow when the stops are level, never a guessed one", () => {
    expect(liftReadout(trip(2, 2.1, "B1"))).toEqual({ label: "B1", dir: null });
  });
});

describe("panels", () => {
  it("is two draws on the sealed-ride layer alone, with nothing built when the car is too low", () => {
    const cab = cabOf(), panel = createLiftIndicator(cab)!;
    expect(panel.object.children).toHaveLength(2);
    const layers: number[] = [];
    panel.object.traverse((o) => layers.push(o.layers.mask));
    expect(layers.every((m) => m === 1 << LIFT_CAB_LAYER)).toBe(true);
    const low = { layout: { ...cab.layout, top: cab.layout.floor + 1.5 }, mesh: cab.mesh } as unknown as LiftCab;
    expect(createLiftIndicator(low)).toBeNull();
    panel.dispose();
  });

  it("is seen by the sealed frame's camera alone: not by a camera on layer 0 and not by a picking ray", () => {
    const cab = cabOf(), panel = createLiftIndicator(cab)!, parent = new THREE.Group(), camera = new THREE.PerspectiveCamera();
    parent.add(cab.mesh);
    expect(panel.update(cab, trip(-9.3, -1.5, "地下7階", "B7"))).toBe(true);
    parent.updateMatrixWorld(true);
    const seen = (cam: THREE.Camera) => panel.object.children.map((o) => o.layers.test(cam.layers));
    expect(seen(camera)).toEqual([false, false]);
    expect(drawCabView(camera, false, () => seen(camera))).toEqual([false, false]);
    expect(drawCabView(camera, true, () => seen(camera))).toEqual([true, true]);
    expect(seen(camera)).toEqual([false, false]);
    const ray = new THREE.Raycaster(new THREE.Vector3(SHAFT.x + 0.14, DECK_Y + 1.5, SHAFT.z), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(panel.object, true)).toEqual([]);
    panel.dispose();
  });

  it("sits flush on the -X and -Z walls only: proud of the wall by at most 6 mm, inside the handrail's reach, at eye level", () => {
    const cab = cabOf(), { inner, reach, floor, top } = cab.layout, panel = createLiftIndicator(cab)!;
    panel.update(cab, trip(-9.3, -1.5, "地下7階", "B7"));
    for (const mesh of [panel.steel, panel.glyphs]) {
      const points = verts(mesh, mesh === panel.glyphs ? mesh.geometry.drawRange.count : Infinity);
      expect(points.length).toBeGreaterThan(0);
      for (const v of points) {
        const onX = v.x < -reach && Math.abs(v.z) < 0.8, onZ = v.z < -reach && Math.abs(v.x) < 0.8;
        expect(onX || onZ).toBe(true);
        expect(Math.max(Math.abs(v.x), Math.abs(v.z))).toBeLessThanOrEqual(inner + 1e-6);
        expect(Math.max(Math.abs(v.x), Math.abs(v.z))).toBeGreaterThanOrEqual(inner - 0.0061);
        expect(v.y).toBeGreaterThan(floor + 0.9);
        expect(v.y).toBeLessThan(top - 0.2);
      }
    }
    // Each wall carries glyphs, and glyph depth is always beyond the inset it sits on (no shared plane).
    const glyph = verts(panel.glyphs, panel.glyphs.geometry.drawRange.count);
    expect(glyph.some((v) => v.x < -reach)).toBe(true);
    expect(glyph.some((v) => v.z < -reach)).toBe(true);
    expect(glyph.every((v) => Math.max(Math.abs(v.x), Math.abs(v.z)) < inner - 0.0045)).toBe(true);
    panel.dispose();
  });

  it("faces into the car: every glyph and steel triangle is counter-clockwise seen from the rider", () => {
    const cab = cabOf(), panel = createLiftIndicator(cab)!;
    panel.update(cab, trip(0, 4, "地下4階", "B4"));
    for (const mesh of [panel.steel, panel.glyphs]) {
      const p = verts(mesh, mesh === panel.glyphs ? mesh.geometry.drawRange.count : Infinity), normal = mesh.geometry.getAttribute("normal") as THREE.BufferAttribute | undefined;
      for (let i = 0; i + 2 < p.length; i += 3) {
        const n = new THREE.Vector3().subVectors(p[i + 1]!, p[i]!).cross(new THREE.Vector3().subVectors(p[i + 2]!, p[i]!)).normalize();
        if (normal) expect(n.dot(new THREE.Vector3().fromBufferAttribute(normal, i))).toBeGreaterThan(0.99);
        else expect(n.x > 0.99 || n.z > 0.99).toBe(true);
      }
    }
    panel.dispose();
  });

  it("draws the glyph quads of its one readout and keeps the arrow with the direction of the same trip", () => {
    const cab = cabOf(), panel = createLiftIndicator(cab)!, draw = () => panel.glyphs.geometry.drawRange.count;
    // The arrow is written first: the dots on its top row are the highest quads among its nine.
    const topRow = () => {
      const tops: number[] = [];
      for (let q = 0; q < 9; q++) tops.push(Math.max(...verts(panel.glyphs).slice(q * 6, q * 6 + 6).map((v) => v.y)));
      return tops.filter((y) => Math.abs(y - Math.max(...tops)) < 1e-6).length;
    };
    panel.update(cab, trip(-9.3, -1.5, "地下7階", "B7"));
    const up = draw(), upTop = verts(panel.glyphs, 6 * 9), upApex = topRow();
    panel.update(cab, trip(-1.5, -9.3, "地下7階", "B7"));
    const down = draw(), downBase = topRow();
    panel.update(cab, trip(0, 0, "地下7階", "B7"));
    const flat = draw();
    // Same label, same arrow size either way; the arrow is absent only when level. 31 dots in "B7", 9 in an arrow, two panels.
    expect(flat).toBe(31 * 2 * 6);
    expect(up).toBe(flat + 9 * 2 * 6);
    expect(down).toBe(up);
    // Up: one dot over a row of five; down: a row of five over one dot.
    expect(upApex).toBe(1);
    expect(downBase).toBe(5);
    panel.update(cab, trip(-9.3, -1.5, "地下7階", "B7"));
    expect(verts(panel.glyphs, 6 * 9).map((v) => v.toArray())).toEqual(upTop.map((v) => v.toArray()));
    // Nothing stale past the readout: a shorter label after a longer one draws only its own quads.
    // "1F" is 10 + 14 dots, with the 9-dot arrow, on two panels.
    panel.update(cab, trip(0, 4, "1F"));
    expect(draw()).toBe((10 + 14 + 9) * 2 * 6);
    panel.dispose();
  });

  it("rewrites its glyph buffer only when the trip changes", () => {
    const cab = cabOf(), panel = createLiftIndicator(cab)!, attribute = panel.glyphs.geometry.getAttribute("position") as THREE.BufferAttribute, t = trip(0, 4, "1階", "1F");
    panel.update(cab, t);
    const version = attribute.version;
    for (let i = 0; i < 30; i++) panel.update(cab, t);
    expect(attribute.version).toBe(version);
    panel.update(cab, trip(0, 4, "地下1階", "B1"));
    expect(attribute.version).toBeGreaterThan(version);
    panel.dispose();
  });
});

describe("the rider's view", () => {
  // A phone in portrait: the narrowest, tallest frame the panel has to read in.
  const W = 390, H = 844;
  /** The first-person camera in the car: eye height, 0.141 m off the car's centre along +x, looking along -Z or -X. */
  function view(look: "-z" | "-x") {
    const cab = cabOf(false), panel = createLiftIndicator(cab)!, camera = new THREE.PerspectiveCamera(FOV.firstPerson, W / H, 0.05, 1000);
    camera.position.set(SHAFT.x + 0.141, DECK_Y + WALKER_BODY.eyeM, SHAFT.z);
    camera.lookAt(camera.position.clone().add(look === "-z" ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(-1, 0, 0)));
    camera.updateMatrixWorld(true);
    cab.step(Object.assign(cab.frame, { centre: SHAFT, deckY: DECK_Y, actor: SHAFT, radius: WALKER_BODY.radiusM, camera: camera.position, nearReach: nearReach(camera.fov, camera.aspect, camera.near), remainingS: 10, dt: 1, snap: true }));
    return { cab, panel, camera };
  }

  it.each(["-z", "-x"] as const)("reads at a glance facing %s: inside the sealed view, within a portrait phone frame, rows at least 4.5 px apart", (look) => {
    const { cab, panel, camera } = view(look), { reach } = cab.layout;
    expect(cab.sealedView(camera.position, nearReach(camera.fov, camera.aspect, camera.near))).toBe(true);
    expect(panel.update(cab, trip(-9.3, -1.5, "地下7階", "B7"))).toBe(true);
    panel.object.updateMatrixWorld(true);
    const facing = (v: THREE.Vector3) => look === "-z" ? v.z - SHAFT.z < -reach : v.x - SHAFT.x < -reach;
    const quads: THREE.Vector3[][] = [], all = verts(panel.glyphs, panel.glyphs.geometry.drawRange.count).map((v) => v.applyMatrix4(panel.object.matrixWorld));
    for (let i = 0; i < all.length; i += 6) if (facing(all[i]!)) quads.push(all.slice(i, i + 6).map((v) => v.clone().project(camera)));
    expect(quads.length).toBe(31 + 9);
    for (const q of quads) for (const v of q) {
      expect(Math.abs(v.x), `${look} x`).toBeLessThan(0.95);
      expect(Math.abs(v.y), `${look} y`).toBeLessThan(0.9);
      expect(v.z).toBeGreaterThan(-1);
      expect(v.z).toBeLessThan(1);
    }
    // The panel sits below the eye line, in the upper half of the frame's lower part (clear of the bottom controls).
    const ys = quads.flatMap((q) => q.map((v) => v.y));
    expect(Math.max(...ys)).toBeLessThan(0.05);
    expect(Math.min(...ys)).toBeGreaterThan(-0.6);
    // Row pitch in pixels: the distinct tops of the quads.
    const tops = [...new Set(quads.map((q) => Math.max(...q.map((v) => v.y)).toFixed(5)))].map(Number).sort((a, b) => a - b);
    const pitch = Math.min(...tops.slice(1).map((y, i) => y - tops[i]!)) * H / 2;
    expect(pitch).toBeGreaterThan(4.5);
    // Winding: front-facing to the camera, so the rider sees it (the cull side of both materials).
    const forward = camera.getWorldDirection(new THREE.Vector3());
    let checked = 0;
    for (let i = 0; i + 2 < all.length; i += 3) if (facing(all[i]!)) {
      checked++;
      const n = new THREE.Vector3().subVectors(all[i + 1]!, all[i]!).cross(new THREE.Vector3().subVectors(all[i + 2]!, all[i]!));
      expect(n.dot(forward)).toBeLessThan(0);
    }
    expect(checked).toBe(40 * 2);
    panel.dispose();
  });
});

describe("the deck instance", () => {
  it("rides on the deck instance's own pose: a pure translation, with the panels inside that car's footprint and height", () => {
    const result = build(), mesh = result.liftDecks!.mesh, run = verticalRun(result.pathByEdge.get("lift")!)!, centre = { x: run.x, z: run.z };
    const index = deckInstances([centre], mesh).get(centre)!, m = mesh.instanceMatrix.array;
    expect(index).toBe(0);
    // The wall and the panels take only the instance's translation: no rotation or scale hides in its matrix.
    for (const [i, value] of [[0, 1], [1, 0], [2, 0], [4, 0], [5, 1], [6, 0], [8, 0], [9, 0], [10, 1]] as const) expect(m[index * 16 + i]!, `m${i}`).toBeCloseTo(value, 6);
    const deckY = m[index * 16 + 13]! + 1.7;
    const cab = createLiftCab(mesh)!, panel = createLiftIndicator(cab)!, parent = new THREE.Group();
    parent.add(cab.mesh);
    cab.step(Object.assign(cab.frame, { centre, deckY, actor: centre, radius: WALKER_BODY.radiusM, camera: centre, nearReach: 0.08, remainingS: 10, dt: 1 / 60, snap: true }));
    expect(panel.update(cab, trip(run.fromY, run.toY, "地下2階", "B2"))).toBe(true);
    expect(panel.object.position.toArray()).toEqual([centre.x, deckY, centre.z]);
    expect(panel.object.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    parent.updateMatrixWorld(true);
    const { roofHalf, top } = { roofHalf: cab.layout.outer + 0.005, top: cab.layout.top };
    for (const o of [panel.steel, panel.glyphs]) for (const v of verts(o, o === panel.glyphs ? o.geometry.drawRange.count : Infinity)) {
      v.applyMatrix4(o.matrixWorld);
      expect(Math.max(Math.abs(v.x - centre.x), Math.abs(v.z - centre.z))).toBeLessThan(roofHalf);
      expect(v.y).toBeGreaterThan(deckY);
      expect(v.y).toBeLessThan(deckY + top);
    }
    panel.dispose();
    cab.dispose();
  });
});

describe("lifecycle", () => {
  it("is shown only with an active trip, fully closed walls and a readable floor, and follows the walls' transform", () => {
    const cab = cabOf(false), panel = createLiftIndicator(cab)!, parent = new THREE.Group(), t = trip(0, 4, "地下2階", "B2");
    parent.add(cab.mesh);
    expect(panel.update(cab, t)).toBe(false);
    expect(panel.object.visible).toBe(false);
    // Partly closed: not shown. Fully closed: shown, on the cab's parent and at its position.
    cab.step(Object.assign(cab.frame, { centre: SHAFT, deckY: DECK_Y, actor: SHAFT, radius: WALKER_BODY.radiusM, camera: SHAFT, nearReach: 0.08, remainingS: 10, dt: 0.1, snap: false }));
    expect(cab.closure).toBeLessThan(1);
    expect(panel.update(cab, t)).toBe(false);
    step(cab, 10);
    expect(panel.update(cab, t)).toBe(true);
    expect(panel.object.parent).toBe(parent);
    step(cab, 10);
    cab.mesh.position.y += 2.5;
    panel.update(cab, t);
    expect(panel.object.position.toArray()).toEqual(cab.mesh.position.toArray());
    // No trip, an unreadable floor, a car opening for the landing or a hidden car: nothing.
    expect(panel.update(cab, null)).toBe(false);
    expect(panel.update(cab, trip(0, 4, "Exit 3"))).toBe(false);
    expect(panel.object.visible).toBe(false);
    expect(panel.update(cab, t)).toBe(true);
    step(cab, 0.1);
    expect(panel.update(cab, t)).toBe(false);
    step(cab, 10);
    expect(panel.update(cab, t)).toBe(true);
    cab.hide();
    expect(panel.update(cab, t)).toBe(false);
    panel.dispose();
    cab.dispose();
  });

  it("hides at once and forgets the trip when the ride ends", () => {
    const cab = cabOf(), panel = createLiftIndicator(cab)!, t = trip(0, 4, "1階", "1F");
    expect(panel.update(cab, t)).toBe(true);
    panel.hide();
    expect(panel.object.visible).toBe(false);
    expect(panel.readout).toBeNull();
    expect(panel.glyphs.geometry.drawRange.count).toBe(0);
    // The same trip object again is a fresh ride: it reads again.
    expect(panel.update(cab, t)).toBe(true);
    expect(panel.readout).toEqual({ label: "1F", dir: "up" });
    panel.dispose();
  });

  it("releases both geometries and both materials and leaves the scene", () => {
    const cab = cabOf(), panel = createLiftIndicator(cab)!, parent = new THREE.Group();
    parent.add(cab.mesh);
    panel.update(cab, trip(0, 4, "地下1階", "B1"));
    const spies = [panel.steel.geometry, panel.glyphs.geometry, panel.steel.material, panel.glyphs.material].map((o) => vi.spyOn(o, "dispose"));
    panel.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(panel.object.parent).toBeNull();
    expect(panel.object.visible).toBe(false);
    expect(panel.readout).toBeNull();
    expect(panel instanceof LiftIndicator).toBe(true);
    cab.dispose();
  });
});
