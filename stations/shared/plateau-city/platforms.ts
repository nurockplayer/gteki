// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** A Yamanote island for a real station scene: the shared kit's platform and live train on an authored deck. */
import type * as THREE from "three";
import { buildPlatform, trackbed } from "../yamanote/platform.ts";
import { train } from "../yamanote/train.ts";
import { Kit, pavement, release, type Place } from "../yamanote/kit.ts";
import type { LineGuide } from "../yamanote/graphics.ts";

export interface IslandSpec {
  station: Place; number: number; x: number; y: number; z: number; width: number; length: number;
  /** Half turn, so the live face is on −x. */
  turn: boolean; cars: number; guide: LineGuide;
  /** Seconds added to the train cycle, so neighbouring faces are not in step. */
  phase: number;
  /** Track number of a second train on the other edge. */
  twin?: number;
}
export function island(T: typeof THREE, spec: IslandSpec) {
  const root = new T.Group(); root.name = `yamanote-${spec.station}-${spec.number}`;
  root.position.set(spec.x, spec.y, spec.z); root.rotation.y = spec.turn ? Math.PI : 0;
  const kit = { station: spec.station, number: spec.number, width: spec.width, length: spec.length, cars: spec.cars, twin: spec.twin !== undefined };
  const built = buildPlatform(kit, true, false, undefined, spec.guide);
  const tile = pavement(kit, false); tile.position.y = 0.004;
  const bed = new Kit(kit); trackbed(bed, spec.width / 2 + 1.77);
  const deck = new T.Mesh(new T.BoxGeometry(spec.width, 1.05, spec.length), new T.MeshStandardMaterial({ color: 0x9a978f, roughness: 0.9 }));
  deck.position.y = -0.525; deck.name = "yamanote-deck";
  const back = spec.twin === undefined ? null : train({ ...kit, number: spec.twin });
  if (back) { const half = new T.Group(); half.rotation.y = Math.PI; half.add(back.root, back.gates); root.add(half); trackbed(bed, -(spec.width / 2 + 1.77)); }
  root.add(built.root, tile, bed.build(), deck);
  return { root, deck, blocks: built.blocks, update: (t: number) => { built.update(t + spec.phase); back?.update(t + spec.phase + 34); }, dispose() { release(root); } };
}
