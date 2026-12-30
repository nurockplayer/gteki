// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The Chūō Rapid E233 ten-car train set: loaded car shells (bodies.ts) or the simple stand-in, interior boxes, sliding
 * door leaves and band. Local frame: rail top at y = 0, +z along the train (car 0 centred at −90 m), +x across.
 * Used by the Koenji rapid island and by Shinjuku's South platforms 8 and 12. Door positions come from series.ts. */
import * as THREE from "three";
import { doorMaterial, leaves, type Leaf } from "./doors.ts";
import type { Shell } from "./bodies.ts";
import { SERIES } from "./series.ts";

export const RAPID_CARS = 10, RAPID_CAR = 20, RAPID_BODY = 19.5, RAPID_SIDE = 1.475, RAPID_FLOOR = 1.13, RAPID_DOOR = 1.3;

/** The car's centre along the train. */
export const rapidCarCentre = (car: number) => (car - (RAPID_CARS - 1) / 2) * RAPID_CAR;
/** −1 for the first car, whose cab faces −z, +1 for the last, 0 between. */
export const rapidCarEnd = (car: number): -1 | 0 | 1 => car === 0 ? -1 : car === RAPID_CARS - 1 ? 1 : 0;
export const rapidCarDoors = (car: number): readonly number[] => {
  const { lead, mid } = SERIES.e233, end = rapidCarEnd(car);
  return end < 0 ? lead : end > 0 ? lead.map(d => -d).reverse() : mid;
};

const rapid = { RAPID_CAR, RAPID_BODY, RAPID_SIDE, RAPID_FLOOR, RAPID_DOOR };
type Box = readonly [x: number, y: number, z: number, w: number, h: number, d: number, color: number];
/** Cabin of one car; with `plain`, also the sides, roof and ends that the CAD body would bring. Local z runs along the train. */
function carBoxes(car: number, plain: boolean) {
  const { RAPID_BODY: BODY, RAPID_SIDE: SIDE, RAPID_FLOOR: FLOOR, RAPID_DOOR: DOOR } = rapid;
  const zc = rapidCarCentre(car), end = rapidCarEnd(car), cab = end ? SERIES.e233.cab : 0, L = BODY, room = L - cab, mid = zc - end * cab / 2;
  const solid: Box[] = [[0, FLOOR - 0.08, zc, 2.8, 0.14, L, 0x9b9a95], [0, 3.42, mid, 2.7, 0.05, room, 0xf2f2ee]], lit: Box[] = [];
  if (end) solid.push([0, (FLOOR + 3.42) / 2, zc + end * (L / 2 - cab), 2.8, 3.42 - FLOOR, 0.06, 0xe9e7e0]);
  if (plain) {
    solid.push([0, 0.75, zc, 2.3, 0.5, L - 1, 0x2c3237], [0, 3.6, zc, 2.8, 0.1, L, 0x9da5aa]);
    for (const e of [-1, 1]) solid.push([0, 2.3, zc + e * (L / 2 - 0.04), 2.8, 2.5, 0.08, e === end ? 0xf1f1ee : 0xc3c8ca]);
    if (end) solid.push([0, 2.55, zc + end * (L / 2 + 0.01), 2.4, 1.1, 0.04, 0x1d262c]);
  }
  for (const s of [-1, 1]) {
    lit.push([s * 0.62, 3.38, mid, 0.13, 0.05, room - 0.8, 0xfff6e6]);
    const x = s * (SIDE - 0.035);
    if (plain) solid.push([x, 3.28, zc, 0.07, 0.6, L, 0xc3c8ca]);
    const cuts = [-L / 2, ...rapidCarDoors(car).flatMap(d => [d - DOOR / 2, d + DOOR / 2]), L / 2];
    for (let i = 0; i < cuts.length; i += 2) {
      const a = cuts[i]!, b = cuts[i + 1]!, z = zc + (a + b) / 2, len = b - a;
      if (plain) solid.push([x, 1.45, z, 0.07, 0.9, len, 0xc3c8ca], [x, 2.44, z, 0.07, 1.08, len, 0x303941], [s * (SIDE + 0.003), 1.61, z, 0.006, 0.4, len, 0xf26a21]);
      // Seats between the doors, and at a car end that has no cab.
      const inCab = end < 0 ? i === 0 : end > 0 && i + 2 === cuts.length;
      if (!inCab) solid.push([s * 1.16, 1.5, z, 0.46, 0.14, len - 0.3, 0xc96a35], [s * 1.36, 1.82, z, 0.08, 0.5, len - 0.3, 0xc96a35], [s * 1.2, 2.94, z, 0.36, 0.03, len - 0.2, 0xc9ced1]);
    }
    for (const d of rapidCarDoors(car)) solid.push([s * 1.42, FLOOR - 0.01, zc + d, 0.1, 0.04, DOOR, 0xffbd16]);
  }
  return { solid, lit };
}

/** Wraps every material the set draws with (Koenji fades its trains out at the end of the viaduct). */
export type MaterialWrap = <M extends THREE.Material>(source: M) => M;
export interface RapidSetOptions {
  /** Platform side in local x: +1 or −1. Only that side's door leaves slide. */
  side: 1 | -1;
  /** Uniform the door leaves slide with. */
  opening: { value: number };
  /** Door centres (local z) that stand open; every platform-side door opens when left out. */
  open?: (z: number) => boolean;
  /** The loaded Chūō body; without it the simple stand-in is built. */
  body?: Shell;
  wrap?: MaterialWrap;
  /** Build the simple stand-in even when a body is given. */
  plain?: boolean;
  name?: string;
}
export interface RapidSet { group: THREE.Group; materials: THREE.Material[]; geometries: THREE.BufferGeometry[] }

/** One ten-car set. Shell materials are shared and never disposed here; the returned materials and geometries are its own. */
export function rapidCarSet(o: RapidSetOptions): RapidSet {
  const { RAPID_CAR: CAR, RAPID_SIDE: SIDE, RAPID_FLOOR: FLOOR, RAPID_DOOR: DOOR } = rapid;
  const body = o.plain ? undefined : o.body, wrap = o.wrap ?? (<M extends THREE.Material>(m: M) => m);
  const group = new THREE.Group(); if (o.name) group.name = o.name;
  const materials: THREE.Material[] = [], geometries: THREE.BufferGeometry[] = [];
  const cars = Array.from({ length: RAPID_CARS }, (_, car) => ({ car, z: rapidCarCentre(car), end: rapidCarEnd(car) as -1 | 0 | 1, pantograph: !rapidCarEnd(car) && car % 3 === 1 }));
  const own = new Map<THREE.Material, THREE.Material>();
  if (body) {
    body.add(group, cars);
    if (o.wrap) group.traverse(m => {
      if (!(m instanceof THREE.Mesh)) return;
      const shared = m.material as THREE.Material;
      if (!own.has(shared)) { const w = wrap(shared); own.set(shared, w); materials.push(w); }
      m.material = own.get(shared)!;
    });
  }
  function boxes(list: Box[], material: THREE.Material) {
    const geometry = new THREE.BoxGeometry(), mesh = new THREE.InstancedMesh(geometry, material, list.length), m = new THREE.Matrix4(), c = new THREE.Color();
    list.forEach(([x, y, z, w, h, d, color], i) => { mesh.setMatrixAt(i, m.makeScale(w, h, d).setPosition(x, y, z)); mesh.setColorAt(i, c.set(color)); });
    geometries.push(geometry); materials.push(material);
    return mesh;
  }
  const parts = cars.map(c => carBoxes(c.car, !body));
  const cabin = boxes(parts.flatMap(p => p.solid), wrap(new THREE.MeshStandardMaterial({ roughness: 0.7 })));
  cabin.name = "cabin"; cabin.castShadow = !body; cabin.receiveShadow = true;
  const lamps = boxes(parts.flatMap(p => p.lit), wrap(new THREE.MeshBasicMaterial()));
  lamps.name = "lamps";
  group.add(cabin, lamps);
  const list: Leaf[] = [], bands: Leaf[] = [], top = (body?.doorTop ?? 2.97) + 0.01, band = body?.band ?? [1.41, 1.81];
  for (const c of cars) for (const d of rapidCarDoors(c.car)) for (const s of [-1, 1] as const) for (const k of [-1, 1] as const) {
    const open = s === o.side && (!o.open || o.open(c.z + d));
    const at = { z: c.z + d + k * DOOR / 4, d: DOOR / 2, slide: open ? k * DOOR / 2 : 0 };
    list.push({ ...at, x: s * (SIDE - 0.03), y: (FLOOR + top) / 2, w: 0.04, h: top - FLOOR, color: 0xc3c8ca });
    bands.push({ ...at, x: s * (SIDE - 0.008), y: (band[0] + band[1]) / 2, w: 0.004, h: band[1] - band[0], color: body?.livery.band ?? 0xf26a21 });
  }
  for (const [part, skin] of [[list, "car"], [bands, "band"]] as const) {
    const material = wrap(doorMaterial(o.opening, skin)), mesh = leaves(part, material);
    mesh.name = `leaves-${skin}`; mesh.userData.leaf = skin; materials.push(material); geometries.push(mesh.geometry); group.add(mesh);
  }
  return { group, materials, geometries };
}
