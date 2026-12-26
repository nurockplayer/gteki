// E27 platform train cars (2026-12-17 JST): openings, interior, sliding leaves, cost and lifetime.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { loadShinjukuBundle } from "../data/bundle.ts";
import planJson from "../data/plan.json" with { type: "json" };
import { buildStation, DOOR_PITCH, PLATFORM_DOOR_WIDTH, TRAIN_CARS, type BuiltStation } from "../scene/build.ts";
import { CAR, DOOR, FLOOR, LEAF, SKIN, TRIM, WINDOW, doorOpenFraction, setLeafOpen, trainInterior, trainLeaves, trainOpenings, trainShell, trainTrim, type LeafRange } from "../scene/train-geometry.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";
import type { Plan } from "../scene/layout.ts";

const leafPosition = (geometry: THREE.BufferGeometry) => {
  const position = geometry.getAttribute("position");
  if (!(position instanceof THREE.BufferAttribute)) throw new Error("Door leaves require a separate position buffer");
  return position;
};

const doorZ = [-DOOR_PITCH, 0, DOOR_PITCH];
const shell = trainShell(doorZ), interior = trainInterior(doorZ), trim = trainTrim(doorZ, [0.4, 0.02, 0.15]);
const basic = new THREE.MeshBasicMaterial(); // front faces only, as rendered
const asMesh = (g: THREE.BufferGeometry) => Object.assign(new THREE.Mesh(g, basic), { name: g === interior ? "interior" : "" });
const cast = (geos: THREE.BufferGeometry[], from: [number, number, number], to: [number, number, number]) => {
  const o = new THREE.Vector3(...from), d = new THREE.Vector3(...to).sub(o);
  return new THREE.Raycaster(o, d.clone().normalize(), 0, d.length() + 1).intersectObjects(geos.map(asMesh));
};
const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
/** Distance of a leaf's meeting edge and far edge from its door centre (metres). */
const edges = (g: THREE.BufferGeometry, l: LeafRange) => {
  const p = g.getAttribute("position");
  let near = Infinity, far = -Infinity;
  for (let v = l.start; v < l.start + l.count; v++) {
    const u = (p.getZ(v) - l.door) * l.dir;
    near = Math.min(near, u); far = Math.max(far, u);
  }
  return { near, far };
};

describe("E27 train car geometry", () => {
  it("keeps the solid extrusion's envelope and puts every part inside it", () => {
    const box = shell.boundingBox!;
    expect(box.min.toArray().map((v) => +v.toFixed(6))).toEqual([-CAR.w / 2, CAR.base, -CAR.len / 2]);
    expect(box.max.toArray().map((v) => +v.toFixed(6))).toEqual([CAR.w / 2, CAR.h, CAR.len / 2]);
    const leaves = trainLeaves(doorZ, 1);
    for (const open of [0, 1]) {
      setLeafOpen(leaves, open);
      for (const g of [interior, trim, leaves.geometry]) {
        g.computeBoundingBox();
        expect(box.clone().expandByScalar(1e-6).containsBox(g.boundingBox!)).toBe(true);
      }
      const p = leaves.geometry.getAttribute("position");
      for (let v = 0; v < p.count; v++) {
        expect(Math.abs(p.getX(v))).toBeGreaterThanOrEqual(LEAF.in - 1e-6);
        expect(Math.abs(p.getX(v))).toBeLessThanOrEqual(LEAF.out + 1e-6); // recessed behind the outer skin
      }
    }
  });

  it("cuts real window openings through both skins with a lit interior behind them", () => {
    const { windows } = trainOpenings(doorZ);
    expect(windows).toHaveLength(6);
    for (const w of windows) {
      expect(w.z1 - w.z0).toBeGreaterThan(0.9);
      expect(w.y1 - w.y0).toBeCloseTo(WINDOW.y1 - WINDOW.y0, 6);
    }
    for (const s of [-1, 1]) for (const w of windows) {
      for (const fz of [0.05, 0.5, 0.95]) for (const fy of [0.05, 0.5, 0.95]) {
        const z = w.z0 + (w.z1 - w.z0) * fz, y = w.y0 + (w.y1 - w.y0) * fy;
        // Nothing in the near skins, seals or liners blocks the glazing line.
        const near = cast([shell, trim], [s * 3, y, z], [0, y, z]).filter((h) => h.point.x * s > SKIN.in - 1e-4);
        expect(near).toEqual([]);
      }
      // Looking in and down through the window lands on the far side's seat, inside the car.
      const zc = (w.z0 + w.z1) / 2, first = cast([shell, trim, interior], [s * 3, 1.55, zc], [-s * 0.95, FLOOR + 0.42, zc])[0]!;
      expect(first.object.name).toBe("interior");
      expect(Math.abs(first.point.x)).toBeLessThan(SKIN.in);
    }
    // The pier between two windows is solid stainless.
    const [a, b] = windows.filter((w) => w.z0 > 0 && w.z1 < DOOR_PITCH);
    const pier = cast([shell, trim], [3, 1.55, (a!.z1 + b!.z0) / 2], [0, 1.55, (a!.z1 + b!.z0) / 2])[0]!;
    expect(pier.point.x).toBeCloseTo(CAR.w / 2, 6);
    // Light lines are the brightest, warm-white interior faces.
    const n = interior.getAttribute("normal"), c = interior.getAttribute("color"), p = interior.getAttribute("position");
    let lamp = 0, brightest = 0;
    for (let v = 0; v < c.count; v++) {
      const lum = c.getX(v) + c.getY(v) + c.getZ(v);
      brightest = Math.max(brightest, lum);
      if (n.getY(v) < -0.99 && Math.abs(p.getY(v) - 2.19) < 1e-6) {
        lamp++;
        expect(c.getX(v)).toBeGreaterThanOrEqual(c.getY(v));
        expect(c.getY(v)).toBeGreaterThanOrEqual(c.getZ(v));
        expect(lum).toBeGreaterThan(2.4);
      }
    }
    expect(lamp).toBe(8);
    expect(brightest).toBeLessThan(3.01);
  });

  it("slides two pocket leaves per door on the platform side only, on the 16–37 s door profile", () => {
    expect([0, 16, 16.5, 17, 18, 30, 35, 36, 36.5, 37, 60].map(doorOpenFraction)).toEqual([0, 0, 0.25, 0.5, 1, 1, 1, 0.5, 0.25, 0, 0]);
    const { windows } = trainOpenings(doorZ);
    for (const side of [-1, 1]) {
      const set = trainLeaves(doorZ, side), ranges = set.geometry.userData.leaves as LeafRange[];
      expect(ranges).toHaveLength(doorZ.length * 4);
      for (const open of [0, 0.25, 0.5, 0.75, 1]) {
        setLeafOpen(set, open);
        for (const l of ranges) {
          const { near, far } = edges(set.geometry, l), shift = l.side === side ? DOOR.travel * open : 0;
          expect(near).toBeCloseTo(LEAF.gap + shift, 5);
          expect(far).toBeCloseTo(LEAF.gap + LEAF.w + shift, 5);
          if (open === 0) expect(far).toBeGreaterThan(DOOR.w / 2); // closed pair spans the opening
          if (open === 1 && l.side === side) expect(near).toBeGreaterThanOrEqual(DOOR.w / 2); // fully clear
          // Pocketed leaves never show behind a window.
          const [lo, hi] = [l.door + l.dir * near, l.door + l.dir * far].sort((x, y) => x - y);
          for (const w of windows) expect(hi! <= w.z0 + 1e-6 || lo! >= w.z1 - 1e-6).toBe(true);
        }
      }
      const position = leafPosition(set.geometry), version = position.version;
      setLeafOpen(set, 1);
      expect(position.version).toBe(version); // no upload while the doors stand still
      set.geometry.dispose();
    }
  });

  it("leaves a doorway's clear width and height empty when open, over a flush sill", () => {
    const set = trainLeaves(doorZ, 1);
    setLeafOpen(set, 1);
    const all = [shell, trim, interior, set.geometry];
    for (const dz of doorZ) {
      for (const dzz of [-0.55, -0.2, 0.2, 0.55]) for (const y of [FLOOR + 0.05, 1.2, DOOR.top - 0.05]) {
        // Nothing stands between the doorway and the closed far-side leaf.
        expect(cast(all, [3, y, dz + dzz], [-3, y, dz + dzz]).filter((h) => h.point.x > -LEAF.in + 1e-4)).toEqual([]);
      }
      const floor = cast(all, [0.5, 1.5, dz], [0.5, 0, dz])[0]!, sill = cast(all, [(LEAF.in + LEAF.out) / 2, 1.5, dz], [(LEAF.in + LEAF.out) / 2, 0, dz])[0]!;
      expect(floor.point.y).toBeCloseTo(FLOOR, 6);
      expect(sill.point.y).toBeCloseTo(FLOOR, 6);
    }
    set.geometry.dispose();
  });

  it("has no duplicate faces and no stainless face under the magenta band", () => {
    const set = trainLeaves(doorZ, 1), keys = new Set<string>();
    let count = 0;
    for (const g of [shell, trim, interior, set.geometry]) {
      const p = g.getAttribute("position"), idx = g.index!;
      for (let i = 0; i < idx.count; i += 3) {
        const key = [0, 1, 2].map((k) => [p.getX(idx.getX(i + k)), p.getY(idx.getX(i + k)), p.getZ(idx.getX(i + k))].map((v) => Math.round(v * 1000)).join()).sort().join("|");
        keys.add(key); count++;
        if (g === shell && [0, 1, 2].every((k) => Math.abs(Math.abs(p.getX(idx.getX(i + k))) - CAR.w / 2) < 1e-6)) {
          const ys = [0, 1, 2].map((k) => p.getY(idx.getX(i + k)));
          expect(Math.min(...ys) >= TRIM.y1 - 1e-6 || Math.max(...ys) <= TRIM.y0 + 1e-6).toBe(true);
        }
      }
    }
    expect(keys.size).toBe(count);
    set.geometry.dispose();
  });

  it("stays a few thousand indexed, vertex-coloured triangles per car", () => {
    const set = trainLeaves(doorZ, 1);
    expect(tris(set.geometry)).toBe(doorZ.length * 4 * 13 * 2);
    expect(tris(shell)).toBeLessThanOrEqual(260);
    expect(tris(trim)).toBeLessThanOrEqual(400);
    expect(tris(interior)).toBeLessThanOrEqual(1700);
    expect(tris(shell) + tris(trim) + tris(interior) + tris(set.geometry)).toBeLessThanOrEqual(2600);
    for (const g of [shell, trim, interior, set.geometry]) expect(g.getAttribute("color").count).toBe(g.getAttribute("position").count);
    set.geometry.dispose();
  });
});

describe("E27 train cars in the built station", () => {
  let built: BuiltStation | null = null;
  const trains: THREE.InstancedMesh[] = [];
  beforeAll(() => {
    const { bundle } = loadShinjukuBundle();
    built = withCanvasStub(() => buildStation(bundle, planJson as unknown as Plan, { quality: "low", reuseLayout: true, verifyRestrictedInput: true }));
    built.root.traverse((o) => { if (o instanceof THREE.InstancedMesh && o.name === "train-cars:instanced-finish") trains.push(o); });
  }, 180_000);
  afterAll(() => built?.dispose());

  it("keeps both B6 tracks clear of full-height shaft cladding and closed by the tunnel", () => {
    const b6 = built!.layout.levels.find(l => l.label === "B6")!;
    const group = built!.root.getObjectByName("level-B6")!;
    built!.root.updateMatrixWorld(true);
    const meshes = group.children.filter((m): m is THREE.Mesh<THREE.BufferGeometry, THREE.Material> =>
      m instanceof THREE.Mesh && !Array.isArray(m.material) &&
      ["mat.wall", "mat.tunnel"].includes(m.material.name));
    expect(new Set(meshes.map(m => m.material.name))).toEqual(new Set(["mat.wall", "mat.tunnel"]));
    // ENU intersections from the east window views, plus the opposite platform.
    for (const [e, n, side] of [[-5.71, 87.72, 1], [-14.43, 116.42, 1], [-27.04, 160.62, 1],
      [-36.75, 201.20, 1], [-20.69, 99.54, -1], [-32.68, 140.66, -1], [-42.16, 178.07, -1]] as const) {
      // The original closed wall still blocks the walking world.
      const sleeve = b6.walls.find(w => {
        const x = w.b.x - w.a.x, y = w.b.y - w.a.y;
        const t = ((e - w.a.x) * x + (n - w.a.y) * y) / (x * x + y * y);
        return w.finish === "shaft" && w.zMin < b6.z && w.zMax > b6.z + 1.5 &&
          t >= 0 && t <= 1 && Math.hypot(e - w.a.x - t * x, n - w.a.y - t * y) < 0.025;
      });
      expect(sleeve, `B6 sleeve at ${e}, ${n}`).toBeDefined();
      const direction = new THREE.Vector3(side, 0, -side * .27).normalize();
      const start = new THREE.Vector3(e, b6.z + 1.5, -n).addScaledVector(direction, -1.3);
      const hit = new THREE.Raycaster(start, direction, 0, 5).intersectObjects(meshes, false)[0];
      expect(hit && (hit.object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.name, `B6 view at ${e}, ${n}`).toBe("mat.tunnel");
      expect(hit!.distance).toBeGreaterThan(3);
    }
  });

  it("draws each track's train in five instanced, shadowed batches with no textures", () => {
    const tracks = built!.trainStatus().length;
    expect(tracks).toBeGreaterThan(0);
    expect(trains).toHaveLength(tracks * 5); // the solid train was 5 (v2: 4) batches per track
    const names = ["mat.trainBody", "mat.trainLitWindow", "mat.trainTrim", "mat.darkSteel", "mat.trainDoor"];
    for (let k = 0; k < tracks; k++) {
      const set = trains.slice(k * 5, k * 5 + 5);
      expect(set.map((m) => (m.material as THREE.Material).name)).toEqual(names);
      for (const [i, m] of set.entries()) {
        expect(m.userData.gteki_shadow).toBe("dynamic");
        expect(m.instanceMatrix.usage).toBe(THREE.DynamicDrawUsage);
        expect(Object.values(m.material as THREE.Material).some((v) => v instanceof THREE.Texture)).toBe(false);
        // Shell, interior, trim and skirt are shared by every track; each track's leaves are its own.
        if (i < 4) expect(m.geometry).toBe(trains[i]!.geometry);
        else if (k > 0) expect(m.geometry).not.toBe(trains[4]!.geometry);
      }
      expect(leafPosition(set[4]!.geometry).usage).toBe(THREE.DynamicDrawUsage);
    }
  });

  it("moves every car's leaves with the platform doors' profile, frame by frame", () => {
    built!.update(0, 0);
    const tracks = built!.trainStatus().length, sides = new Map<number, number>(), phases = built!.trainAudio().map((a) => a.tt);
    const headway = built!.trainAudio()[0]!.headway, times: number[] = [];
    for (const phase of phases) for (let tt = 10; tt <= 42; tt += 0.25) times.push(((tt - phase!) % headway + headway) % headway);
    for (const t of times) {
      built!.update(0, t);
      const audio = built!.trainAudio(), status = built!.trainStatus();
      for (let k = 0; k < tracks; k++) {
        const tt = audio[k]!.tt, open = doorOpenFraction(tt), g = trains[k * 5 + 4]!.geometry;
        expect(open > 0).toBe(status[k]!.doorsOpen);
        for (const l of g.userData.leaves as LeafRange[]) {
          const { near } = edges(g, l), shift = near - LEAF.gap;
          expect(shift).toBeGreaterThanOrEqual(-1e-5);
          expect(shift).toBeLessThanOrEqual(DOOR.travel + 1e-5);
          if (shift > 1e-5) {
            expect(sides.get(k) ?? l.side).toBe(l.side); // one side only, always the same
            sides.set(k, l.side);
          }
          if (sides.has(k)) expect(shift).toBeCloseTo(sides.get(k) === l.side ? DOOR.travel * open : 0, 5);
        }
      }
    }
    expect(sides.size).toBe(tracks);
    built!.update(0, 0);
  });

  it("opens the doors that face the platform screen door openings", () => {
    const tracks = built!.trainStatus().length, psd: THREE.InstancedMesh[] = [];
    built!.root.traverse((o) => { if (o instanceof THREE.InstancedMesh && (o.material as THREE.Material).name === "mat.psdLeaf") psd.push(o); });
    built!.update(0, 0);
    const phases = built!.trainAudio().map((a) => a.tt);
    const m = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3();
    let matched = 0;
    for (let k = 0; k < tracks; k++) {
      const headway = built!.trainAudio()[k]!.headway;
      built!.update(0, ((20 - phases[k]!) % headway + headway) % headway);
      built!.root.updateMatrixWorld(true);
      const g = trains[k * 5 + 4]!.geometry, ranges = g.userData.leaves as LeafRange[];
      const moving = ranges.find((l) => edges(g, l).near > LEAF.gap + 0.1)!.side;
      const doorsBy = (side: number) => Array.from({ length: TRAIN_CARS }, (_, i) => doorZ.map((dz) => {
        trains[k * 5]!.getMatrixAt(i, m);
        return new THREE.Vector3(side * CAR.w / 2, FLOOR, dz).applyMatrix4(m).applyMatrix4(trains[k * 5]!.matrixWorld);
      })).flat();
      const platformDoors = doorsBy(moving), tunnelDoors = doorsBy(-moving);
      const flat = (v: THREE.Vector3, w: THREE.Vector3) => Math.hypot(v.x - w.x, v.z - w.z);
      for (const leaf of psd) for (let i = 0; i + 1 < leaf.count; i += 2) {
        leaf.getMatrixAt(i, m); a.setFromMatrixPosition(m).applyMatrix4(leaf.matrixWorld);
        leaf.getMatrixAt(i + 1, m); b.setFromMatrixPosition(m).applyMatrix4(leaf.matrixWorld);
        const centre = a.add(b).multiplyScalar(0.5), near = Math.min(...platformDoors.map((d) => flat(d, centre)));
        if (near > 1) continue; // another track's platform doors
        matched++;
        expect(near).toBeLessThan(0.35);
        expect(Math.min(...tunnelDoors.map((d) => flat(d, centre)))).toBeGreaterThan(2);
      }
    }
    expect(matched).toBeGreaterThan(10);
    built!.update(0, 0);
  });

  // Toei's published table (12-000/12-600 series), read 2026-12-24 05:38 JST; see OEDO_STOCK in build.ts.
  const PUBLISHED = { carLength: 16.5, cars: 8, gauge: 1.435 };
  /** Track k dwelling with its doors open: each drawn car's world matrix, its platform-side x sign and door centres. */
  const atStop = (k: number) => {
    built!.update(0, 0);
    const { tt, headway } = built!.trainAudio()[k]!, m = new THREE.Matrix4();
    built!.update(0, ((20 - tt) % headway + headway) % headway);
    built!.root.updateMatrixWorld(true);
    const body = trains[k * 5]!, g = trains[k * 5 + 4]!.geometry;
    const cars = Array.from({ length: body.count }, (_, i) => { body.getMatrixAt(i, m); return m.clone().premultiply(body.matrixWorld); });
    const side = (g.userData.leaves as LeafRange[]).find((l) => edges(g, l).near > LEAF.gap + 0.1)!.side;
    const doors = cars.flatMap((car, i) => doorZ.map((dz) => ({ i, dz, at: new THREE.Vector3(side * CAR.w / 2, FLOOR, dz).applyMatrix4(car) })));
    return { cars, side, doors };
  };

  it("couples both eight-car trains at the published 16.5 m car length without cars touching on the curve", () => {
    const tracks = built!.trainStatus().length;
    expect(tracks).toBe(2);
    for (let k = 0; k < tracks; k++) {
      const { cars, doors } = atStop(k), middle = doors.filter((d) => d.dz === 0);
      expect(cars).toHaveLength(PUBLISHED.cars);
      for (let i = 1; i < cars.length; i++) {
        // Beside the platform edge, the line the cars are spaced along; centres on the track spread a few cm on the curve.
        expect(Math.abs(middle[i]!.at.distanceTo(middle[i - 1]!.at) - PUBLISHED.carLength), `track ${k}, cars ${i - 1}-${i}`).toBeLessThan(0.03);
        const back = cars[i - 1]!.clone().invert();
        for (const s of [-1, 1]) {
          const corner = new THREE.Vector3(s * CAR.w / 2, FLOOR, -CAR.len / 2).applyMatrix4(cars[i]!).applyMatrix4(back);
          expect(corner.z, `track ${k}, cars ${i - 1}-${i}`).toBeGreaterThan(CAR.len / 2); // wholly beyond the car behind's end
        }
      }
    }
    built!.update(0, 0);
  });

  it("stops all 24 doors of each train between the platform ends, level with their own screen doors", () => {
    const psd: THREE.InstancedMesh[] = [], m = new THREE.Matrix4();
    built!.root.traverse((o) => { if (o instanceof THREE.InstancedMesh && (o.material as THREE.Material).name === "mat.psdLeaf") psd.push(o); });
    const trackside = built!.layout.levels.flatMap((l) => l.walls.filter((w) => w.kind === "trackside"));
    for (let k = 0; k < built!.trainStatus().length; k++) {
      const { cars, side, doors } = atStop(k), leaf = psd[k]!;
      expect(leaf.count).toBe(PUBLISHED.cars * 3 * 2);
      expect(doors).toHaveLength(leaf.count / 2);
      const place = (i: number) => { leaf.getMatrixAt(i, m); return new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(leaf.matrixWorld); };
      const openings = doors.map((_, i) => place(i * 2).add(place(i * 2 + 1)).multiplyScalar(0.5));
      for (const [i, door] of doors.entries()) {
        // Opening i belongs to door i: compare centrelines along the car, not across the gap to the platform.
        const local = openings[i]!.clone().applyMatrix4(cars[door.i]!.clone().invert());
        expect(Math.abs(local.z - door.dz), `track ${k}, door ${i}`).toBeLessThan(0.1);
        expect(local.x * side).toBeGreaterThan(CAR.w / 2);
      }
      // Platform edge, openings and train ends measured along the line between the end cars.
      const tail = new THREE.Vector3().setFromMatrixPosition(cars[0]!), axis = new THREE.Vector3().setFromMatrixPosition(cars.at(-1)!).sub(tail).normalize();
      const along = (p: THREE.Vector3) => p.clone().sub(tail).dot(axis);
      const edge = trackside.flatMap((w) => [w.a, w.b]).map((p) => new THREE.Vector3(p.x, tail.y, -p.y))
        .filter((p) => p.clone().sub(tail).addScaledVector(axis, -along(p)).length() < 4).map(along); // this track's platform only
      const [start, end] = [Math.min(...edge), Math.max(...edge)];
      for (const at of openings.map(along)) {
        expect(at - PLATFORM_DOOR_WIDTH / 2).toBeGreaterThan(start);
        expect(at + PLATFORM_DOOR_WIDTH / 2).toBeLessThan(end);
      }
      expect(along(new THREE.Vector3(0, 0, -CAR.len / 2).applyMatrix4(cars[0]!))).toBeGreaterThan(start);
      expect(along(new THREE.Vector3(0, 0, CAR.len / 2).applyMatrix4(cars.at(-1)!))).toBeLessThan(end);
    }
    built!.update(0, 0);
  });

  it("lays the rails at the published 1435 mm gauge between their inside faces", () => {
    const rails: THREE.Mesh[] = [];
    built!.root.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === "mat.rail") rails.push(o); });
    for (let k = 0; k < built!.trainStatus().length; k++) for (const [i, car] of atStop(k).cars.entries()) {
      // From under each car's centre, just below the railhead and above the reaction plate.
      const from = new THREE.Vector3(0, FLOOR - 1.04, 0).applyMatrix4(car);
      const inside = [-1, 1].map((s) => new THREE.Raycaster(from, new THREE.Vector3(s, 0, 0).transformDirection(car), 0, 1.5).intersectObjects(rails, false)[0]!.distance);
      expect(Math.abs(inside[0]! + inside[1]! - PUBLISHED.gauge), `track ${k}, car ${i}`).toBeLessThan(0.005);
    }
    built!.update(0, 0);
  });

  /** Drives track k through its whole drawn motion, the 14 s arrival and the 14 s departure, `rate` times a second. */
  const sweep = (k: number, rate: number, visit: (cars: THREE.Matrix4[], tt: number) => void) => {
    built!.update(0, 0);
    built!.root.updateMatrixWorld(true);
    const { tt: phase, headway } = built!.trainAudio()[k]!, body = trains[k * 5]!;
    let drawn = 0;
    for (const start of [0, 40]) for (let i = 0; i < 14 * rate; i++) {
      const tt = start + (i + 0.5) / rate;
      built!.update(0, ((tt - phase) % headway + headway) % headway);
      if (body.visible && body.count === PUBLISHED.cars) drawn++;
      visit(Array.from({ length: PUBLISHED.cars }, (_, j) => { const m = new THREE.Matrix4(); body.getMatrixAt(j, m); return m.premultiply(body.matrixWorld); }), tt);
    }
    built!.update(0, 0);
    expect(drawn).toBe(28 * rate);
  };

  it.each([0, 1])("keeps coupled cars apart through the whole arrival and departure on track %i", (k) => {
    const worst = { gap: Infinity, drift: 0, at: "" }, a = new THREE.Vector3(), b = new THREE.Vector3();
    sweep(k, 400, (cars, tt) => { // at most 5 cm of travel per step where couplings pass a platform end
      for (let i = 1; i < cars.length; i++) {
        const back = cars[i - 1]!.clone().invert();
        for (const s of [-1, 1]) {
          const gap = a.set(s * CAR.w / 2, FLOOR, -CAR.len / 2).applyMatrix4(cars[i]!).applyMatrix4(back).z - CAR.len / 2;
          if (gap < worst.gap) Object.assign(worst, { gap, at: `cars ${i - 1}-${i} at ${tt.toFixed(2)} s` });
        }
        const spacing = a.setFromMatrixPosition(cars[i]!).distanceTo(b.setFromMatrixPosition(cars[i - 1]!));
        worst.drift = Math.max(worst.drift, Math.abs(spacing - PUBLISHED.carLength));
      }
    });
    // The shells stand 0.2 m apart on straight track; a curve may close the inner corners by at most half of that.
    expect(worst.gap, worst.at).toBeGreaterThan(0.1);
    // Centres run 1.6 m outside the line they are spaced along, so the platform's own bends spread them by up to 0.1 m.
    expect(worst.drift).toBeLessThan(0.15);
  }, 60_000);

  it.each([0, 1])("keeps moving cars on their own rails and clear of every tunnel wall on track %i", (k) => {
    const { side } = atStop(k), solid = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const named = (name: string) => {
      const found: THREE.Mesh[] = [];
      built!.root.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).name !== name) return;
        const copy = new THREE.Mesh(o.geometry, solid);
        copy.matrixWorld.copy(o.matrixWorld);
        found.push(copy);
      });
      return found;
    };
    const rails = named("mat.rail"), tunnel = named("mat.tunnel");
    const hit = (meshes: THREE.Mesh[], from: THREE.Vector3, to: THREE.Vector3) => {
      const d = to.clone().sub(from);
      return new THREE.Raycaster(from, d.clone().normalize(), 0, d.length()).intersectObjects(meshes, false)[0]?.distance ?? Infinity;
    };
    sweep(k, 2, (cars, tt) => {
      if (tt < 2 || tt > 52) return; // the drawn tunnel stops 200 m past the platform; the train starts and ends beyond it
      for (const [i, car] of cars.entries()) {
        const p = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(car), at = `car ${i} at ${tt} s`;
        for (const s of [-1, 1]) expect(Math.abs(hit(rails, p(0, FLOOR - 1.04, 0), p(s * 1.5, FLOOR - 1.04, 0)) - PUBLISHED.gauge / 2), at).toBeLessThan(0.1); // a rail on each side
        expect(Math.abs(hit(tunnel, p(0, 1.5, 0), p(-side * 3, 1.5, 0)) - 1.75), at).toBeLessThan(0.1); // its own far wall
        for (const s of [-1, 1]) expect(hit(tunnel, p(-s * CAR.w / 2, 1.5, -CAR.len / 2), p(s * CAR.w / 2, 1.5, CAR.len / 2)), at).toBe(Infinity);
      }
    });
    solid.dispose();
  }, 60_000);

  it("keeps leaf bounds valid at full travel and frees train geometry with the station", () => {
    built!.update(0, 0);
    const tracks = built!.trainStatus().length, phases = built!.trainAudio().map((a) => a.tt), headway = built!.trainAudio()[0]!.headway;
    built!.update(0, ((20 - phases[0]!) % headway + headway) % headway);
    const g = trains[4]!.geometry, p = g.getAttribute("position"), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) expect(g.boundingSphere!.containsPoint(v.fromBufferAttribute(p, i))).toBe(true);
    const spies = [...new Set(trains.slice(0, tracks * 5).map((mesh) => mesh.geometry))].map((geometry) => vi.spyOn(geometry, "dispose"));
    built!.dispose();
    built = null;
    for (const spy of spies) expect(spy).toHaveBeenCalled();
  });
});
