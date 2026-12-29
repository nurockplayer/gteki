import * as THREE from "three";
import { DOORS, TRACK } from "../../../../pilots/shin-koenji/scene/train.ts";
import { Frame, type Nav } from "../../../../apps/web/src/grand/nav.ts";
import { positions } from "../../data/rail/positions.ts";

/**
 * The M08 island in its own frame: u runs from the Ogikubo end (-) to the Ikebukuro end (+), w is south.
 * Trains keep left, so track 1 (Ogikubo) is the south edge, w > 0. Illustrative: no survey reaches the platform.
 */
const [west, east] = ["m08-west-gate", "m08-east-gate"].map(id => positions.find(p => p.id === id)!.enu!);
const [dx, dy] = [east![0]! - west![0]!, east![1]! - west![1]!];
export const F = new Frame((west![0]! + east![0]!) / 2, -(west![1]! + east![1]!) / 2, Math.atan2(dy, dx));
export const Y = -12;
/** `doorLine` is the platform side of the doors, where the walker stops. */
export const DECK = { half: TRACK.deckHalf, edge: 5, doorLine: 4.75, ceiling: 2.9 } as const;
/** Everything drawn, tunnels and stairwells included. */
export const VOLUME = { u: 63, w: 8.4, y0: Y - 1.7, y1: Y + 4.35 } as const;
export const COLUMNS: (readonly [number, number])[] = [-2.75, 2.75].flatMap(w => Array.from({ length: 15 }, (_, i) => [-42 + i * 6, w] as const));
/** One stairwell at each end, closed at its foot until the gates are joined to it. */
export const STAIR = { mouth: 49.5, back: 58.3, half: 2.2 } as const;
/** Middles of the bench rows, each `BENCH.half` long either way. */
export const BENCHES = [-33, -9, 9, 33] as const;
export const BENCH = { half: 2.75, depth: 0.52 } as const;

/** The 6 m door units of both edges in deck metres. Track 1 is track 2 turned half round. */
export const doorMatrices = (): THREE.Matrix4[] => [0, Math.PI].flatMap(turn => DOORS.map(u =>
  new THREE.Matrix4().makeRotationY(turn).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(u - 3, 0, -DECK.edge))));

export function buildPlatform(nav: Nav): Nav {
  const top = Y + DECK.ceiling;
  nav.slab("m08-platform", "m08", F, -DECK.half, DECK.half, -DECK.edge, DECK.edge, Y);
  for (const e of [-1, 1]) {
    nav.line(F, -DECK.half, e * DECK.doorLine, DECK.half, e * DECK.doorLine, Y, Y + 1.3);
    nav.line(F, e * DECK.half, -DECK.edge, e * DECK.half, DECK.edge, Y, top);
    const [u0, u1] = e < 0 ? [-STAIR.back, -STAIR.mouth] : [STAIR.mouth, STAIR.back];
    nav.block(F, u0, u1, -STAIR.half, STAIR.half, Y, top);
  }
  for (const [u, w] of COLUMNS)
    nav.ring(Array.from({ length: 8 }, (_, i) => F.to(u + 0.32 * Math.cos(i * Math.PI / 4), w + 0.32 * Math.sin(i * Math.PI / 4))), Y, top);
  for (const u of BENCHES) nav.block(F, u - BENCH.half, u + BENCH.half, -BENCH.depth, BENCH.depth, Y, Y + 1);
  return nav;
}
