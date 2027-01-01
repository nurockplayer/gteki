// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * The walkable car of the stopped platform-4 train: its cabin floor, a door threshold at each doorway while the
 * train's doors are fully open, and the car's sides, ends and shut doors. The meshes are classified into the
 * scene's walkable and collider lists and kept out of the saved scene tree; they stand in place while the train
 * stands at the stop and are parked below the station while it moves or is away. Track 3 has no ride yet, so its
 * doorways stay closed to walking.
 */
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";
import { RAPID_BODY, RAPID_CAR, RAPID_CARS, RAPID_DOOR, RAPID_FLOOR, RAPID_SIDE, rapidCarCentre } from "../../../stations/shared/rolling-stock/rapid.ts";
import { rapidDoors, rapidTrainZ, RAPID_DECK, RAPID_RAIL } from "./rapid-line.ts";

type Three = SceneContext["THREE"];
type Mesh = InstanceType<Three["Mesh"]>;

/** Metres below the station at which a parked volume stands, out of every ground and body ray. */
const PARK = 1000;
/** Car wall thickness: outer skin to inner face. */
const INNER = RAPID_SIDE - 0.07;
/** Cabin floor half width (rapidCarSet's 2.8 m floor box). */
const FLOOR_HALF = 1.4;
/** Floor top: rail top plus the cabin floor height. */
const FLOOR_TOP = RAPID_RAIL + RAPID_FLOOR;
/** Walker body box: from just under the deck to above eye height. */
const BODY_Y = 8.75, BODY_H = 1.7;
/** Doorway gap in the car side: the door opening between the leaves. */
const DOOR_HALF = RAPID_DOOR / 2;
/** Full train length along x: ten cars and the nine gaps between them. */
const TRAIN_LEN = (RAPID_CARS - 1) * RAPID_CAR + RAPID_BODY;

interface Volume { mesh: Mesh; x: number; y: number; z: number; shown: boolean }

export type RapidCarWalk = ReturnType<typeof rapidCarWalk>;

export function rapidCarWalk(T: Three) {
  const z = rapidTrainZ(4);
  const geometry = new T.BoxGeometry(), material = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const volumes: Volume[] = [];
  function make(x: number, y: number, zc: number, w: number, h: number, d: number) {
    const mesh = new T.Mesh(geometry, material);
    mesh.name = "koenji-rapid-car-walk";
    mesh.visible = false;
    mesh.position.set(x, y - PARK, zc);
    mesh.scale.set(w, h, d);
    mesh.updateMatrixWorld(true);
    const v = { mesh, x, y, z: zc, shown: false };
    volumes.push(v);
    return v;
  }
  function set(v: Volume, shown: boolean) {
    if (v.shown === shown) return;
    v.shown = shown;
    v.mesh.position.y = v.y - (shown ? 0 : PARK);
    v.mesh.updateMatrixWorld(true);
  }
  const show = (list: Volume[], shown: boolean) => { for (const v of list) set(v, shown); };

  const floors: Volume[] = [], thresholds: Volume[] = [], fixed: Volume[] = [], shut: Volume[] = [], open: Volume[] = [];
  // Cabin floors, one per car, top flush with the door sill.
  for (let car = 0; car < RAPID_CARS; car++) {
    floors.push(make(rapidCarCentre(car), FLOOR_TOP - 0.05, z, RAPID_BODY, 0.1, FLOOR_HALF * 2));
  }
  // Door thresholds: bridging the platform edge lip to the cabin floor while the doors are fully open.
  for (const d of rapidDoors) {
    if (d.track !== 4) continue;
    thresholds.push(make(d.x, FLOOR_TOP - 0.05, d.z - 0.125, RAPID_DOOR, 0.1, 0.35));
  }
  // Track-side wall, continuous along the train.
  fixed.push(make(0, BODY_Y, z - INNER - 0.035, TRAIN_LEN, BODY_H, 0.07));
  // Car ends: the nine gaps between cars and the two outer ends.
  for (let i = 0; i < RAPID_CARS - 1; i++) {
    fixed.push(make(rapidCarCentre(i) + RAPID_CAR / 2, BODY_Y, z, RAPID_CAR - RAPID_BODY, BODY_H, 2 * RAPID_SIDE));
  }
  for (const end of [-1, 1]) {
    fixed.push(make(end * (TRAIN_LEN / 2 + 0.25), BODY_Y, z, 0.5, BODY_H, 2 * RAPID_SIDE));
  }
  // Platform-side wall: whole while the doors are shut, cut at every doorway while they are fully open.
  const wallZ = z + (INNER + RAPID_SIDE) / 2;
  shut.push(make(0, BODY_Y, wallZ, TRAIN_LEN, BODY_H, RAPID_SIDE - INNER));
  for (let car = 0; car < RAPID_CARS; car++) {
    const cx = rapidCarCentre(car), end = RAPID_BODY / 2;
    const doors = rapidDoors.filter(d => d.track === 4 && d.car === car).map(d => d.x - cx);
    const cuts = [-end, ...doors.flatMap(d => [d - DOOR_HALF, d + DOOR_HALF]).sort((a, b) => a - b), end];
    for (let i = 0; i < cuts.length; i += 2) {
      const from = cuts[i]!, to = cuts[i + 1]!;
      if (to - from < 1e-6) continue;
      open.push(make(cx + (from + to) / 2, BODY_Y, wallZ, to - from, BODY_H, RAPID_SIDE - INNER));
    }
  }

  /** Stand the car at the stop, or park it; while open its doorways are clear. */
  function update(standing: boolean, open_ = false) {
    show(floors, standing);
    show(fixed, standing);
    show(thresholds, standing && open_);
    show(shut, standing && !open_);
    show(open, standing && open_);
  }

  return {
    /** Walkable floor volumes: cabin floors and (while open) doorway thresholds. */
    walkable: volumes.filter(v => floors.includes(v) || thresholds.includes(v)).map(v => v.mesh),
    /** Colliders: car sides, ends and shut doors. */
    colliders: volumes.filter(v => fixed.includes(v) || shut.includes(v) || open.includes(v)).map(v => v.mesh),
    update,
    dispose() { geometry.dispose(); material.dispose(); },
  };
}