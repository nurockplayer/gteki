// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Shin-koenji platform gate motion. kit.ts places a gteki_platform_half_gate_l6000 at every DOORS centre on both
 * platforms; gateLeaves splits the shared source meshes into the fixed cabinet and the two red leaves. This module
 * replaces the kit's whole-gate instances with those split meshes, reusing their attributes and materials, and slides
 * the leaves on the gate's local z axis (which is the platform x axis) by gateLeaves' slide distance times the
 * opening. train.ts is the only clock: update(elapsed) sets every leaf from its closed placement, so repeated calls
 * and seeks land on the same pose. A platform opens only while its own train stands there with the body installed.
 */
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";
import { gateLeaves } from "./gate-leaves.ts";
import { DOORS, trainAt } from "./train.ts";

type Three = SceneContext["THREE"];
type Group = InstanceType<Three["Group"]>;
type InstancedMesh = InstanceType<Three["InstancedMesh"]>;
type Material = InstanceType<Three["Material"]>;
type Matrix4 = InstanceType<Three["Matrix4"]>;
type Side = 1 | -1;

/** Local z of the gate opening centre: s = 2.999 in gateLeaves. */
const CENTRE_Z = -2.999;
const OPEN_PHASES: ReadonlySet<string> = new Set(["opening", "open", "closing"]);

export interface DoorMotionOptions {
  THREE: Three;
  /** The kit's parts; the "doors", "doors east" and "doors west" groups are updated in place. */
  parts: Map<string, Group>;
  /** Which platform has its train body installed. Default none, which keeps every gate shut. */
  ready?: Partial<Record<Side, boolean>>;
}

export interface PlatformDoorMotion {
  /** Slide the leaves to the train clock's opening at `elapsed` seconds. */
  update(elapsed: number): void;
  /** Opening fraction last shown on a platform, 0 shut to 1 fully open. */
  opened(side: Side): number;
  /** Install or remove the train body on a platform; an unready platform stays shut. */
  setReady(side: Side, ready: boolean): void;
}

interface Row {
  mesh: InstancedMesh;
  /** Closed instance matrices copied from the kit placements. */
  closed: Matrix4[];
  /** Platform each instance belongs to. */
  sides: Side[];
  /** +1 for the left leaf (its slide is local +z), -1 for the right leaf. */
  axis: 1 | -1;
}

function applyRow(row: Row, shown: Record<Side, number>, slide: number) {
  const arr = row.mesh.instanceMatrix.array as Float32Array;
  const step = row.axis * slide;
  for (let i = 0; i < row.closed.length; i++) {
    const base = row.closed[i]!.elements, o = i * 16, d = step * shown[row.sides[i]!];
    arr[o + 12] = base[12]! + base[8]! * d;
    arr[o + 13] = base[13]! + base[9]! * d;
    arr[o + 14] = base[14]! + base[10]! * d;
  }
  row.mesh.instanceMatrix.needsUpdate = true;
}

export function platformDoorMotion({ THREE: T, parts, ready }: DoorMotionOptions): PlatformDoorMotion {
  const groups = [...parts].filter(([key]) => key.split(" ")[0] === "doors").map(([, group]) => group);
  if (!groups.length) throw new Error("platformDoorMotion: no door groups in the kit parts");

  // The kit draws each source mesh whole, shared across sections. Split one template of those sources once.
  const template = new T.Group();
  const seen = new Set<unknown>();
  for (const group of groups) {
    for (const node of group.children) {
      const mesh = node as InstancedMesh;
      if (!mesh.isInstancedMesh || seen.has(mesh.geometry)) continue;
      seen.add(mesh.geometry);
      const source = new T.Mesh(mesh.geometry, mesh.material as Material);
      source.name = mesh.name;
      template.add(source);
    }
  }
  const { fixed, left, right, slide } = gateLeaves(T, template);
  const splits: readonly (readonly [Group, string, 0 | 1 | -1])[] = [
    [fixed, "fixed", 0], [left, "left leaf", 1], [right, "right leaf", -1],
  ];
  const rows: Row[] = [];
  const temp = new T.Matrix4();
  for (const group of groups) {
    const originals = group.children.filter(node => (node as InstancedMesh).isInstancedMesh) as InstancedMesh[];
    const byName = new Map(originals.map(mesh => [mesh.name, mesh] as const));
    const added: InstancedMesh[] = [];
    for (const [split, suffix, axis] of splits) {
      for (const node of split.children) {
        const piece = node as InstanceType<Three["Mesh"]>;
        if (!piece.isMesh) continue;
        const src = byName.get(piece.name);
        if (!src) continue;
        const mesh = new T.InstancedMesh(piece.geometry, piece.material as Material, src.count) as InstancedMesh;
        mesh.name = `${piece.name} ${suffix}`;
        const closed: Matrix4[] = [], sides: Side[] = [];
        for (let i = 0; i < src.count; i++) {
          src.getMatrixAt(i, temp);
          mesh.setMatrixAt(i, temp);
          if (axis === 0) continue;
          const e = temp.elements;
          const side: Side = e[2]! > 0 ? 1 : -1;
          const x = e[12]! + e[8]! * CENTRE_Z;
          const door = Math.round(side * x);
          if (Math.abs(side * x - door) > 1e-4 || !DOORS.includes(door)) {
            throw new Error(`platformDoorMotion: gate instance at x ${x} is not on a DOORS centre`);
          }
          sides.push(side);
          closed.push(temp.clone());
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (axis !== 0) rows.push({ mesh, closed, sides, axis: axis as 1 | -1 });
        added.push(mesh);
      }
    }
    for (const mesh of originals) mesh.removeFromParent();
    for (const mesh of added) group.add(mesh);
  }

  // Bound the leaves over the whole open range so culling never drops a gate as the leaves slide.
  for (const row of rows) applyRow(row, { 1: 1, [-1]: 1 }, slide);
  for (const row of rows) row.mesh.computeBoundingSphere();
  for (const row of rows) applyRow(row, { 1: 0, [-1]: 0 }, slide);

  const readyState: Record<Side, boolean> = { 1: ready?.[1] ?? false, [-1]: ready?.[-1] ?? false };
  const shown: Record<Side, number> = { 1: 0, [-1]: 0 };
  function openingAt(elapsed: number, side: Side) {
    if (!readyState[side]) return 0;
    const train = trainAt(elapsed, side);
    if (!train || train.along !== 0 || !OPEN_PHASES.has(train.phase)) return 0;
    return train.open;
  }
  function update(elapsed: number) {
    shown[1] = openingAt(elapsed, 1);
    shown[-1] = openingAt(elapsed, -1);
    for (const row of rows) applyRow(row, shown, slide);
  }
  return {
    update,
    opened: side => shown[side],
    setReady: (side, isReady) => { readyState[side] = isReady; },
  };
}