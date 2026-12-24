// Sectional view of a selected underground level (2026-12-16 JST): the oblique near plane cuts exactly the world
// above y = cut and nothing below it, keeps the image where it was, is refused by every guard without touching the
// camera, and is put back exactly; the cut height comes from the level data alone.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import tenants from "../../../../stations/ikebukuro/gteki/tenants.json";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { mountStationLevel, stationLevels, type StationLevel } from "./stationLevels.ts";
import {
  LevelSection, OVERHEAD_MIN_M, OVERHEAD_REACH_M, SECTION_ABOVE_M, SECTION_MIN_ABOVE_M, SECTION_SLAB_M, hideSectionFixtures, levelSectionY,
  restoreSectionFixtures, sectionFixtures, sectionProjection,
} from "./stationSection.ts";

// ---- Projection ----

const CUT = 2;

/** An overview-like camera: high over the cut, looking down and across. */
function overviewCamera(position = new THREE.Vector3(30, 40, 25), target = new THREE.Vector3(0, -5, 0)): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 4000);
  camera.position.copy(position);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

/** The same camera with an off-centre view (the overview's panel-free framing kind): p8 and p9 are not zero. */
function offCentreCamera(): THREE.PerspectiveCamera {
  const camera = overviewCamera();
  camera.setViewOffset(1600, 900, 340, -150, 1000, 700);
  return camera;
}

/**
 * World points through a grid of NDC x, y at view distances `t` (inside the camera's original frustum), with the
 * original projection's elements.
 */
function frustumSamples(camera: THREE.PerspectiveCamera, p: readonly number[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const ts = [0.5, 3, 12, 40, 90, 300, 1200, camera.far * 0.999];
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) for (const t of ts) {
    const nx = -0.98 + (1.96 * i) / 8, ny = -0.98 + (1.96 * j) / 8;
    out.push(new THREE.Vector3((nx + p[8]!) * t / p[0]!, (ny + p[9]!) * t / p[5]!, -t).applyMatrix4(camera.matrixWorld));
  }
  return out;
}

const clip = (camera: THREE.PerspectiveCamera, projection: THREE.Matrix4, at: THREE.Vector3) =>
  new THREE.Vector4(at.x, at.y, at.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(projection);

const VIEWS: [name: string, make: () => THREE.PerspectiveCamera][] = [
  ["a centred view", () => overviewCamera()],
  ["an off-centre view", offCentreCamera],
];

describe.each(VIEWS)("sectionProjection on %s", (_name, make) => {
  it("keeps clip x, y and w, draws everything below the cut and nothing above it", () => {
    const camera = make();
    const original = camera.projectionMatrix.clone();
    if (_name === "an off-centre view") expect(original.elements[8] !== 0 && original.elements[9] !== 0).toBe(true);
    const oblique = original.clone();
    expect(sectionProjection(oblique.elements, camera.matrixWorld.elements, CUT, camera.near)).toBe(true);
    // Only the depth row changed.
    original.elements.forEach((v, i) => { if (![2, 6, 10, 14].includes(i)) expect(oblique.elements[i]).toBe(v); });
    let below = 0, above = 0;
    for (const at of frustumSamples(camera, original.elements)) {
      const a = clip(camera, original, at), b = clip(camera, oblique, at);
      expect([b.x, b.y, b.w]).toEqual([a.x, a.y, a.w]);
      const z = b.z / b.w;
      if (at.y < CUT - 1e-3) { below++; expect(z).toBeGreaterThanOrEqual(-1); expect(z).toBeLessThanOrEqual(1); }
      else if (at.y > CUT + 1e-3) { above++; expect(z).toBeLessThan(-1); }
    }
    // The samples cross the cut both ways.
    expect(below).toBeGreaterThan(100);
    expect(above).toBeGreaterThan(20);
  });

  it("puts the near plane on the cut and keeps depth in order along a view ray", () => {
    const camera = make();
    const original = camera.projectionMatrix.clone();
    const oblique = original.clone();
    sectionProjection(oblique.elements, camera.matrixWorld.elements, CUT, camera.near);
    const target = new THREE.Vector3(4, -6, -3);
    const dir = target.clone().sub(camera.position).normalize();
    const onCut = camera.position.clone().addScaledVector(dir, (CUT - camera.position.y) / dir.y);
    const ndc = (at: THREE.Vector3) => { const c = clip(camera, oblique, at); return c.z / c.w; };
    expect(ndc(onCut)).toBeCloseTo(-1, 6);
    let last = -Infinity;
    for (const s of [0.01, 1, 5, 20, 80, 400]) {
      const z = ndc(onCut.clone().addScaledVector(dir, s));
      expect(z).toBeGreaterThan(last);
      last = z;
    }
  });
});

describe("sectionProjection guards", () => {
  const camera = overviewCamera();
  const fresh = () => [...camera.projectionMatrix.elements];

  it("refuses an already oblique, orthographic, non-finite or degenerate projection and leaves it as it was", () => {
    const p = fresh();
    expect(sectionProjection(p, camera.matrixWorld.elements, CUT, camera.near)).toBe(true);
    const once = [...p];
    expect(sectionProjection(p, camera.matrixWorld.elements, CUT, camera.near)).toBe(false);
    expect(p).toEqual(once);
    const ortho = [...new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100).projectionMatrix.elements];
    const orthoCopy = [...ortho];
    expect(sectionProjection(ortho, camera.matrixWorld.elements, CUT, camera.near)).toBe(false);
    expect(ortho).toEqual(orthoCopy);
    for (const [i, v] of [[0, 0], [5, Number.NaN], [14, 0], [10, -0.5], [8, Infinity]] as const) {
      const bad = fresh();
      bad[i] = v;
      const copy = [...bad];
      expect(sectionProjection(bad, camera.matrixWorld.elements, CUT, camera.near)).toBe(false);
      expect(bad).toEqual(copy);
    }
  });

  it("refuses a camera below, on or too near the cut, and a non-finite cut", () => {
    for (const cut of [40 + 1, 40, 40 - camera.near / 2, Number.NaN, Infinity, -Infinity]) {
      const p = fresh();
      expect(sectionProjection(p, camera.matrixWorld.elements, cut, camera.near)).toBe(false);
      expect(p).toEqual(fresh());
    }
  });

  it("refuses a view with nothing below the cut (looking up) and a scaled camera", () => {
    const up = overviewCamera(new THREE.Vector3(0, 40, 0), new THREE.Vector3(1, 400, 0));
    expect(sectionProjection([...up.projectionMatrix.elements], up.matrixWorld.elements, CUT, up.near)).toBe(false);
    const scaled = overviewCamera();
    scaled.scale.setScalar(2);
    scaled.updateMatrixWorld();
    expect(sectionProjection(fresh(), scaled.matrixWorld.elements, CUT, scaled.near)).toBe(false);
  });

  it("draws the plain perspective where the oblique depth would be coarser than the standard projection's", () => {
    const p14 = camera.projectionMatrix.elements[14];
    // No minimum gap: only the precision limit decides. A millimetre over the cut is refused, a metre is not.
    expect(sectionProjection(fresh(), camera.matrixWorld.elements, 40 - 0.001, 0)).toBe(false);
    const p = fresh();
    expect(sectionProjection(p, camera.matrixWorld.elements, 40 - 1, 0)).toBe(true);
    expect(p[14]!).toBeLessThanOrEqual(p14);
  });

  it("keeps a near-horizontal overview look (the orbit's 0.49π limit) in range", () => {
    const flat = overviewCamera(new THREE.Vector3(0, 10, 60), new THREE.Vector3(0, 10 - 60 * Math.tan(0.03 * Math.PI), 0));
    const original = flat.projectionMatrix.clone();
    const oblique = original.clone();
    expect(sectionProjection(oblique.elements, flat.matrixWorld.elements, CUT, flat.near)).toBe(true);
    for (const at of frustumSamples(flat, original.elements)) {
      const b = clip(flat, oblique, at);
      const z = b.z / b.w;
      if (at.y < CUT - 1e-3) { expect(z).toBeGreaterThanOrEqual(-1); expect(z).toBeLessThanOrEqual(1); }
      else if (at.y > CUT + 1e-3) expect(z).toBeLessThan(-1);
    }
  });
});

describe("LevelSection", () => {
  const snapshot = (camera: THREE.PerspectiveCamera) => ({ p: [...camera.projectionMatrix.elements], inv: [...camera.projectionMatrixInverse.elements] });

  it("applies the cut with its own inverse and restores the camera's own projection and inverse exactly", () => {
    const camera = offCentreCamera();
    const before = snapshot(camera);
    const section = new LevelSection();
    expect(section.begin(camera, CUT)).toBe(true);
    expect(section.active).toBe(true);
    expect(camera.projectionMatrix.elements).not.toEqual(before.p);
    const product = camera.projectionMatrix.clone().multiply(camera.projectionMatrixInverse).elements;
    new THREE.Matrix4().elements.forEach((v, i) => expect(product[i]).toBeCloseTo(v, 9));
    section.end();
    expect(section.active).toBe(false);
    expect(snapshot(camera)).toEqual(before);
    // A second end changes nothing.
    section.end();
    expect(snapshot(camera)).toEqual(before);
  });

  it("restores when the draw throws", () => {
    const camera = overviewCamera();
    const before = snapshot(camera);
    const section = new LevelSection();
    expect(() => {
      const on = section.begin(camera, CUT);
      try { throw new Error("draw failed"); } finally { if (on) section.end(); }
    }).toThrow("draw failed");
    expect(snapshot(camera)).toEqual(before);
  });

  it("never nests: a second begin restores the first before applying again", () => {
    const camera = overviewCamera();
    const before = snapshot(camera);
    const section = new LevelSection();
    section.begin(camera, CUT);
    const first = [...camera.projectionMatrix.elements];
    expect(section.begin(camera, CUT)).toBe(true);
    expect(camera.projectionMatrix.elements).toEqual(first);
    section.end();
    expect(snapshot(camera)).toEqual(before);
  });

  it("keeps a projection its owner rebuilt during the draw", () => {
    const camera = overviewCamera();
    const section = new LevelSection();
    section.begin(camera, CUT);
    camera.near = 0.3;
    camera.updateProjectionMatrix();
    const rebuilt = snapshot(camera);
    section.end();
    expect(snapshot(camera)).toEqual(rebuilt);
  });

  it("cuts at the camera's current pose, not last frame's world matrix", () => {
    const camera = overviewCamera();
    camera.position.y = 60;
    const section = new LevelSection();
    expect(section.begin(camera, CUT)).toBe(true);
    expect(camera.matrixWorld.elements[13]).toBe(60);
    // Under the camera (in front of it, though off screen), just over the cut is gone and just under it is not.
    const at = (y: number) => { const c = clip(camera, camera.projectionMatrix, new THREE.Vector3(30, y, 25)); return c.z / c.w; };
    expect(at(CUT + 0.05)).toBeLessThan(-1);
    expect(at(CUT - 0.05)).toBeGreaterThan(-1);
    section.end();
  });

  it("refuses, changing nothing, a camera under the cut, a WebGPU or orthographic camera and a non-finite cut", () => {
    const section = new LevelSection();
    const low = overviewCamera(new THREE.Vector3(30, CUT - 1, 25), new THREE.Vector3(0, -5, 0));
    const near = overviewCamera(new THREE.Vector3(30, CUT + 0.02, 25), new THREE.Vector3(0, -5, 0));
    const gpu = overviewCamera();
    gpu.coordinateSystem = THREE.WebGPUCoordinateSystem;
    gpu.updateProjectionMatrix();
    for (const [camera, cut] of [[low, CUT], [near, CUT], [gpu, CUT], [overviewCamera(), Number.NaN]] as const) {
      const before = snapshot(camera);
      expect(section.begin(camera, cut)).toBe(false);
      expect(section.active).toBe(false);
      expect(snapshot(camera)).toEqual(before);
    }
    const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
    ortho.position.set(0, 50, 0);
    ortho.lookAt(0, 0, 0);
    expect(section.begin(ortho as unknown as THREE.PerspectiveCamera, CUT)).toBe(false);
  });
});

describe("section fixtures", () => {
  const named = (name: string, visible = true) => { const o = new THREE.Object3D(); o.name = name; o.visible = visible; return o; };

  it("finds only the Astra ceiling luminaires", () => {
    const root = new THREE.Group();
    const b1 = named("astra-b1-luminaires"), ikb = named("astra-ikb-luminaires");
    root.add(b1, named("floor"), named("astra-b1-soffit"));
    root.add(new THREE.Group().add(ikb));
    expect(sectionFixtures(root)).toEqual([b1, ikb]);
  });

  it("hides the visible ones, restores them, and leaves one that was already hidden hidden", () => {
    const shown = named("astra-b1-luminaires"), off = named("astra-ikb-luminaires", false), other = named("wall");
    const hidden = hideSectionFixtures([shown, off]);
    expect(hidden).toEqual([shown]);
    expect([shown.visible, off.visible, other.visible]).toEqual([false, false, true]);
    restoreSectionFixtures(hidden);
    expect([shown.visible, off.visible, other.visible]).toEqual([true, false, true]);
  });

  it("restores when the draw throws", () => {
    const lamp = named("astra-b1-luminaires");
    expect(() => {
      const hidden = hideSectionFixtures([lamp]);
      try { throw new Error("draw failed"); } finally { restoreSectionFixtures(hidden); }
    }).toThrow("draw failed");
    expect(lamp.visible).toBe(true);
  });
});

// ---- Height ----

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const level = (id: string, points: THREE.Vector3[], intermediate = false): StationLevel =>
  ({ id, label: id, points, exits: 0, gates: 0, vertical: 0, intermediate });
/** A 30 m square storey at height y (renderer frame), shifted by dx in plan. */
const storey = (id: string, y: number, dx = 0, intermediate = false) =>
  level(id, [v(dx, y, 0), v(dx + 30, y, 0), v(dx + 30, y, 30), v(dx, y, 30), v(dx + 15, y, 15)], intermediate);

describe("levelSectionY", () => {
  it("cuts a covered level a wall's height over its highest point, and never the top storey", () => {
    const street = storey("street", 0), b1 = storey("b1", -8);
    const levels = [street, b1];
    expect(levelSectionY(street, levels)).toBeNull();
    expect(levelSectionY(b1, levels)).toBeCloseTo(-8 + SECTION_ABOVE_M, 9);
    // The highest point of a ramped level, unrounded.
    const ramped = level("b1", [...b1.points, v(10, -7.43, 12)]);
    expect(levelSectionY(ramped, [street, ramped])).toBeCloseTo(-7.43 + SECTION_ABOVE_M, 9);
  });

  it("stays a slab under a close overhead storey, and gives up rather than cut through the level's own marks", () => {
    const b1 = storey("b1", 27.9);
    expect(levelSectionY(b1, [storey("street", 31.3), b1])).toBeCloseTo(31.3 - SECTION_SLAB_M, 9);
    const tight = levelSectionY(b1, [storey("street", 27.9 + SECTION_MIN_ABOVE_M + SECTION_SLAB_M + 0.05), b1])!;
    expect(tight).toBeCloseTo(27.9 + SECTION_MIN_ABOVE_M + 0.05, 9);
    // The overlay's vertical ticks reach 1.2 m over the level: they always stay under the cut.
    expect(tight - 27.9).toBeGreaterThan(1.2);
    expect(levelSectionY(b1, [storey("street", 27.9 + OVERHEAD_MIN_M + 0.1), b1])).toBeNull();
  });

  it("counts only storeys over the level in plan, never intermediate landings or the level's own raised parts", () => {
    const b1 = storey("b1", -8);
    // A storey 3 m up but 50 m away: it covers the level without standing over it.
    expect(levelSectionY(b1, [storey("annex", -5, 30 + OVERHEAD_REACH_M + 30), b1])).toBeCloseTo(-8 + SECTION_ABOVE_M, 9);
    // A landing 3 m up is stair geometry; the same height as a storey is a slab.
    const street = storey("street", 0);
    expect(levelSectionY(b1, [street, storey("landing", -5, 0, true), b1])).toBeCloseTo(-8 + SECTION_ABOVE_M, 9);
    expect(levelSectionY(b1, [street, storey("mezzanine", -5), b1])).toBeCloseTo(-5 - SECTION_SLAB_M, 9);
    // A storey's own raised floor (one level, 2.5 m up a ramp) is never its own ceiling.
    const raised = level("b1", [...b1.points, v(5, -5.5, 5)]);
    expect(levelSectionY(raised, [street, raised])).toBeCloseTo(-5.5 + SECTION_ABOVE_M, 9);
  });

  it("has no cut for an empty level or any point that is not finite", () => {
    const street = storey("street", 0), b1 = storey("b1", -8);
    expect(levelSectionY(level("b1", []), [street, b1])).toBeNull();
    const bad = level("b1", [...b1.points, v(1, Number.NaN, 1)]);
    expect(levelSectionY(bad, [street, bad])).toBeNull();
    expect(levelSectionY(b1, [level("street", [...street.points, v(0, Infinity, 0)]), b1])).toBeNull();
  });
});

/** The overlay's full vertical tick (stationLevels SIZE.tick). */
const TICK = 1.2;
/** The scene's declared street slab (stations/shinjuku/scene/layout.ts: underside -0.18 under a 0 surface). */
const STREET_SLAB = 0.18;
/** Clearance a landing cut keeps to the highest drawn mark and to a slab underside (stationSection). */
const CLEAR = 0.05;

describe("levelSectionY with main floors and raised landings", () => {
  /** A level as stationLevels derives it: its main floor's render elevation and its highest drawn mark. */
  const floored = (l: StationLevel, elevation: number): StationLevel =>
    ({ ...l, elevation, markTop: Math.max(...l.points.map((p) => p.y)) + TICK });
  const bare = (l: StationLevel): StationLevel => level(l.id, l.points, l.intermediate);
  const street = floored(storey("street", 0), 0);
  // B1 at -7.8 with its stair going down to -11.96; B2 at -16.2 with its own stair rising to -10.58.
  const b1Stair = floored(level("b1", [...storey("b1", -7.8).points, v(12, -11.96, 12)]), -7.8);
  const b2 = floored(level("b2", [...storey("b2", -16.2).points, v(10, -10.58, 10)]), -16.2);
  // B1 at -7.8 with two exit landings rising to -1.6 under the street.
  const b1Landings = floored(level("b1", [...storey("b1", -7.8).points, v(5, -1.6, 5), v(8, -1.6, 5)]), -7.8);

  it("cuts under a higher storey's complete main floor, not under its stair going down", () => {
    const cut = levelSectionY(b2, [street, b1Stair, b2])!;
    expect(cut).toBeCloseTo(-7.8 - SECTION_SLAB_M, 9);
    expect(cut - b2.markTop!).toBeGreaterThan(CLEAR);
    expect(cut - -10.58).toBeGreaterThanOrEqual(SECTION_MIN_ABOVE_M);
    // With no main floors known, the stair stands over the level and leaves no room: no cut, as before.
    expect(levelSectionY(bare(b2), [bare(street), bare(b1Stair), bare(b2)])).toBeNull();
  });

  it("cuts a level with landings under the street midway between its highest tick and the street slab", () => {
    const levels = [street, b1Landings];
    const cut = levelSectionY(b1Landings, levels)!;
    expect(cut).toBeCloseTo((-1.6 + TICK + (0 - STREET_SLAB)) / 2, 9);
    expect(cut - b1Landings.markTop!).toBeGreaterThanOrEqual(CLEAR);
    expect(0 - STREET_SLAB - cut).toBeGreaterThanOrEqual(CLEAR);
    expect(cut - -7.8).toBeGreaterThanOrEqual(SECTION_MIN_ABOVE_M);
    // The street stays whole.
    expect(levelSectionY(street, levels)).toBeNull();
  });

  it("gives up without a real gap, under a storey that is not the top one, or with no main floor known", () => {
    // Ticks reaching into the clearance under the slab.
    expect(levelSectionY({ ...b1Landings, markTop: 0 - STREET_SLAB - 2 * CLEAR + 0.01 }, [street, b1Landings])).toBeNull();
    // Under a storey with another storey over it, the slab is a full SECTION_SLAB_M: no gap.
    const deck = floored(storey("deck", 5), 5);
    expect(levelSectionY(b1Landings, [deck, street, b1Landings])).toBeNull();
    expect(levelSectionY(bare(b1Landings), [bare(street), bare(b1Landings)])).toBeNull();
  });
});

// ---- Real station data ----

const ikebukuro = (): StationBundle => {
  const parsed = parseStationFiles(manifest, graph, pois, tenants);
  if (!parsed.ok) throw new Error("Ikebukuro station files failed validation");
  return parsed.bundle;
};

/**
 * Levels that must cut, by floor id and by main render elevation (renderer metres). Shinjuku E27: B1 -7.8 (exit
 * landings rising to -1.6 under the 0 street), B2 -16.2 (under B1's stairs going down to -11.96), B4 -23.74, B7 -42.87.
 */
const REAL: [name: string, load: () => StationBundle, cutFloors: string[], cutElevations: number[]][] = [
  ["Shinjuku", () => loadShinjukuBundle().bundle, ["toei-nwd-m1", "toei-nwd-m6"], [-7.8, -16.2, -23.74, -42.87]],
  ["Ikebukuro", ikebukuro, ["b1"], []],
];

describe.each(REAL)("levelSectionY on the real %s levels", (_name, load, cutFloors, cutElevations) => {
  const bundle = load();
  const levels = stationLevels(bundle, "en");
  const top = (l: StationLevel) => Math.max(...l.points.map((p) => p.y));
  const highest = Math.max(...levels.filter((l) => !l.intermediate).map((l) => l.elevation!));
  /** The highest y the overlay really draws for a level at full size, from its mounted geometry. */
  const drawnTop = (l: StationLevel): number => {
    const scene = new THREE.Scene();
    const mounted = mountStationLevel(scene, bundle, l);
    let y = -Infinity;
    scene.traverse((o) => {
      const position = (o as THREE.Mesh).geometry?.getAttribute("position");
      if (position) for (let i = 0; i < position.count; i++) y = Math.max(y, position.getY(i));
    });
    mounted.dispose();
    return y;
  };
  /** Another storey's slab at its point: a higher storey's stair going down well under its main floor is that floor. */
  const slabAt = (other: StationLevel, o: THREE.Vector3, l: StationLevel) =>
    other.elevation! > l.elevation! && o.y < other.elevation! - OVERHEAD_MIN_M ? other.elevation! : o.y;

  it("cuts the underground levels named, never the top storey", () => {
    expect(levelSectionY(levels[0]!, levels)).toBeNull();
    for (const id of cutFloors) {
      const l = levels.find((x) => x.id.split("+").includes(id))!;
      expect(levelSectionY(l, levels), id).not.toBeNull();
    }
    for (const elevation of cutElevations) {
      const l = levels.find((x) => !x.intermediate && Math.abs(x.elevation! - elevation) < 0.005);
      expect(l, `a level at ${elevation} m`).toBeDefined();
      expect(levelSectionY(l!, levels), l!.id).not.toBeNull();
    }
  });

  it("keeps every cut over the level's drawn marks and main floor, and every slab over the level above it", () => {
    for (const l of levels) {
      const cut = levelSectionY(l, levels);
      if (cut === null) continue;
      // The highest drawn mark (full vertical ticks) stays whole, with room to spare.
      const marks = drawnTop(l);
      expect(l.markTop!).toBeCloseTo(marks, 4);
      expect(cut - marks, l.id).toBeGreaterThanOrEqual(CLEAR - 1e-6);
      expect(cut - top(l)).toBeLessThanOrEqual(SECTION_ABOVE_M + 1e-9);
      // A wall's height over the highest point, or, for raised landings, over the main floor they rise from.
      const landing = cut - top(l) < SECTION_MIN_ABOVE_M - 1e-9;
      if (landing) {
        expect(top(l) - l.elevation!).toBeGreaterThanOrEqual(SECTION_MIN_ABOVE_M);
        expect(cut - l.elevation!).toBeGreaterThanOrEqual(SECTION_MIN_ABOVE_M - 1e-9);
      }
      for (const other of levels) {
        if (other === l || other.intermediate) continue;
        // A landing cut may sit closer under the top storey's declared street slab; every other slab keeps SECTION_SLAB_M.
        const slab = landing && other.elevation === highest ? STREET_SLAB + CLEAR : SECTION_SLAB_M;
        for (const o of other.points) {
          const y = slabAt(other, o, l);
          // Under the level's own main floor: below any cut.
          if (y < l.elevation!) continue;
          const over = l.points.some((p) => Math.hypot(o.x - p.x, o.z - p.z) <= OVERHEAD_REACH_M
            && (y - p.y >= OVERHEAD_MIN_M || (landing && y > top(l))));
          if (over) expect(y - cut, `${other.id} over ${l.id}`).toBeGreaterThanOrEqual(slab - 1e-9);
        }
      }
    }
  });

  it("is the same in either language", () => {
    const ja = stationLevels(load(), "ja");
    levels.forEach((l, i) => expect(levelSectionY(ja[i]!, ja)).toBe(levelSectionY(l, levels)));
  });
});
