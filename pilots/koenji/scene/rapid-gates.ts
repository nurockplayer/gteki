// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * The JR Koenji rapid platform doors: narrow-pocket double sliding leaves, as on JR East smart platform doors
 * (https://www.jrem.co.jp/product/smarthomedoor.html). Each leaf is split at mid-span; the outer half steps back
 * toward the track into a second lane behind the inner half, then both slide into the cabinet gap beside the
 * doorway, which hides them behind its front face. The full 2 m doorway clears. The station drives set() from the
 * rapid line's clock, so each track's doors move with its train's; they start closed.
 */
import { WALKER_BODY, type SceneContext } from "../../../packages/scene-api/src/index.ts";
import { neutral } from "../../../stations/shared/plateau-city/parts.ts";
import { rapidDoors, RAPID_CAR_CLEAR, type RapidTrack } from "./rapid-line.ts";

type Three = SceneContext["THREE"];
type Mesh = InstanceType<Three["Mesh"]>;
type Finish = "paint" | "metal";

/** Opening at which the step back ends; the slide starts there. */
const STEP = 0.15;
/** How far the outer half steps back, away from the platform, from the inner half's lane. */
const BACK = 0.10;
/** Slide of each half into its cabinet, in local x. The outer half stops 5 mm short of the glass. */
const INNER = 0.997, OUTER = 0.55;
/** Half-width of the clear gap between the closed leaf posts. */
const EDGE = 0.003;
const INSET = 0.15, DEPTH = 0.2;
const JAMB = 1.55, END = 120, TONE = 0xec6019;

type Stage = { T: Three; volume(role: string, x: number, y: number, z: number, w: number, h: number, d: number): Mesh };
type Row = { track: RapidTrack; baseX: number; baseZ: number; dx: number; dzBack: number };
type Cell = { mesh: Mesh; track: RapidTrack; doorX: number; side: number; dir: number };

export type RapidGates = {
  readonly group: InstanceType<Three["Group"]>;
  readonly colliders: Mesh[];
  /** Open or close one platform side. `open` runs 0 (shut) to 1 (2 m clear at every doorway on that side). */
  set(track: RapidTrack, open: number): void;
  /** The opening currently set on this track, 0 (shut) to 1. */
  opened(track: RapidTrack): number;
  carryWalker(position: InstanceType<Three["Vector3"]>): boolean;
  /** Give back the leaf meshes, their geometry and materials, and the colliders. Idempotent. */
  dispose(): void;
};

export function rapidGates(stage: Stage): RapidGates {
  const { T, volume } = stage;
  const group = new T.Group();
  group.name = "koenji-rapid-gates";
  const buckets: Record<Finish, { x: number; y: number; z: number; w: number; h: number; d: number; color: number; row: Row }[]> = { paint: [], metal: [] };

  function add(track: RapidTrack, doorX: number, edge: number, dir: number, side: number, outer: boolean,
    x: number, y: number, z: number, w: number, h: number, d: number, color: number, finish: Finish) {
    const baseX = doorX + dir * side * x, baseZ = edge + dir * z;
    buckets[finish].push({
      x: baseX, y: 8 + y, z: baseZ, w, h, d, color,
      row: { track, baseX, baseZ, dx: dir * side * (outer ? OUTER : INNER), dzBack: outer ? dir * -BACK : 0 },
    });
  }

  for (const d of rapidDoors) {
    const e = d.track === 3 ? 1 : -1, dir = -e;
    for (const side of [-1, 1]) {
      for (const outer of [false, true]) {
        // Half a leaf: the same pieces as slitLeaves(false), cut at 0.5 m from the middle.
        add(d.track, d.x, d.z, dir, side, outer, outer ? 0.747 : 0.253, 0.27, 0.15, 0.494, 0.46, 0.073, 0xe3e6e6, "paint");
        add(d.track, d.x, d.z, dir, side, outer, outer ? 0.7475 : 0.2525, 1.16, 0.15, 0.495, 0.098, 0.099, 0xeef1f1, "paint");
        add(d.track, d.x, d.z, dir, side, outer, outer ? 0.7475 : 0.2525, 1.214, 0.15, 0.495, 0.02, 0.1, TONE, "paint");
        for (const y of [0.512, 1.092])
          add(d.track, d.x, d.z, dir, side, outer, outer ? 0.7425 : 0.2575, y, 0.17, 0.485, 0.038, 0.053, 0xccd3d6, "metal");
      }
      add(d.track, d.x, d.z, dir, side, false, 0.028, 0.79, 0.15, 0.05, 0.65, 0.07, 0x626d76, "metal");
    }
  }

  const geometries: InstanceType<Three["BufferGeometry"]>[] = [], materials: InstanceType<Three["Material"]>[] = [];
  const meshes: { mesh: InstanceType<Three["InstancedMesh"]>; rows: Row[] }[] = [];
  for (const finish of ["paint", "metal"] as const) {
    const list = buckets[finish];
    const geometry = new T.BoxGeometry(), material = finish === "metal"
      ? neutral(new T.MeshStandardMaterial({ roughness: 0.34, metalness: 0.45 }), 0.16)
      : neutral(new T.MeshStandardMaterial({ roughness: 0.78, metalness: 0 }), 0.16);
    geometries.push(geometry); materials.push(material);
    const mesh = new T.InstancedMesh(geometry, material, list.length);
    mesh.name = `${group.name} · box:${finish}`;
    const m = new T.Matrix4(), c = new T.Color();
    list.forEach((p, i) => {
      m.makeScale(p.w, p.h, p.d).setPosition(p.x, p.y, p.z);
      mesh.setMatrixAt(i, m); mesh.setColorAt(i, c.setHex(p.color));
    });
    mesh.instanceColor!.needsUpdate = true;
    group.add(mesh);
    meshes.push({ mesh, rows: list.map(p => p.row) });
  }

  const colliders: Mesh[] = [], cells: Cell[] = [];
  for (const track of [3, 4] as const) {
    const e = track === 3 ? 1 : -1, dir = -e, doors = rapidDoors.filter(d => d.track === track);
    const edge = doors[0]!.z, zc = edge + dir * INSET;
    // The old continuous edge wall, cut at every doorway to leave only the part beside it.
    const cuts = [-END, ...doors.flatMap(d => [d.x - 1, d.x + 1]).sort((a, b) => a - b), END];
    for (let i = 0; i < cuts.length; i += 2) {
      const from = cuts[i]!, to = cuts[i + 1]!;
      if (to - from < 1e-6) continue;
      colliders.push(volume("collider", (from + to) / 2, 8.65, zc, to - from, 1.3, DEPTH));
    }
    // One collider per leaf side, covering from its post to the jamb; it shrinks as the leaf slides away.
    for (const d of doors) for (const side of [-1, 1]) {
      const mesh = volume("collider", d.x + dir * side * 0.5, 8.65, zc, 1, 1.3, DEPTH);
      colliders.push(mesh);
      cells.push({ mesh, track, doorX: d.x, side, dir });
    }
  }

  const halfGap = { 3: 0, 4: 0 }, shown: Record<RapidTrack, number> = { 3: 0, 4: 0 };
  function set(track: RapidTrack, open: number) {
    const t = Math.max(0, Math.min(1, open));
    shown[track] = t;
    const back = Math.min(1, t / STEP), slide = t > STEP ? (t - STEP) / (1 - STEP) : 0;
    for (const { mesh, rows } of meshes) {
      const arr = mesh.instanceMatrix.array as Float32Array;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        if (row.track !== track) continue;
        const o = i * 16;
        arr[o + 12] = row.baseX + row.dx * slide;
        arr[o + 14] = row.baseZ + row.dzBack * back;
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    const free = t <= 0 ? 0 : Math.min(1, EDGE + INNER * slide);
    halfGap[track] = free;
    for (const { mesh, track: t0, doorX, side, dir } of cells) {
      if (t0 !== track) continue;
      if (free < 1) {
        mesh.position.x = doorX + dir * side * (free + 1) / 2;
        mesh.scale.x = 1 - free;
      } else {
        // Collapsed inside the cabinet, which the static wall already covers.
        mesh.position.x = doorX + dir * side * (1 + JAMB) / 2;
        mesh.scale.x = 0.02;
      }
      mesh.updateMatrixWorld();
    }
  }

  // A leaf can slide across a stationary walker before the next movement sweep.
  // Clear the body onto the deck while leaving normal walking input active.
  function carryWalker(p: InstanceType<Three["Vector3"]>) {
    const radius = WALKER_BODY.radiusM;
    for (const d of rapidDoors) {
      const gap = halfGap[d.track], x = Math.abs(p.x - d.x);
      if (gap === 1 || x > 1) continue;
      const inward = d.stepOff.facing.z, depth = (p.z - d.z) * inward, dy = Math.abs(p.y - d.stepOff.y);
      if (depth < -0.005) {
        // Inside a doorway on the car side: as the door closes, settle the walker inside the car, not over the gap.
        // Only track 4's car is walkable, and the step up onto its floor tells a walker inside from the platform.
        if (d.track !== 4 || dy > 0.2 || p.y <= d.stepOff.y + 0.005 || depth <= RAPID_CAR_CLEAR) continue;
        p.z = d.z + inward * RAPID_CAR_CLEAR;
        break;
      }
      // The walkable slab extends 5 mm beyond the edge.
      if (dy > 0.01) continue;
      const dx = Math.max(0, gap - x), dz = Math.max(0, Math.abs(depth - INSET) - DEPTH / 2);
      if (dx * dx + dz * dz >= radius * radius) continue;
      p.z = d.z + inward * (INSET + DEPTH / 2 + radius + 1e-4);
      break;
    }
    return false;
  }

  // Bound every state for culling and raycast culls: the open pose is the farthest each leaf reaches.
  set(3, 1); set(4, 1);
  for (const { mesh } of meshes) mesh.computeBoundingSphere();
  set(3, 0); set(4, 0);

  function dispose() {
    group.removeFromParent();
    for (const m of colliders) m.removeFromParent();
    colliders.length = 0; cells.length = 0;
    for (const { mesh } of meshes) mesh.dispose();
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    meshes.length = 0; geometries.length = 0; materials.length = 0;
  }

  return { group, colliders, set, opened: track => shown[track], carryWalker, dispose };
}
