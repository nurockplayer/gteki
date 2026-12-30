// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * The illustrative passage from the E27 B1 north end to the south hall's approach at its recorded place. Unmeasured: no survey or plan
 * covers this stretch. For the 3D walk only, never an edge of the station graph. `../grand/southWalk.ts` mounts it with the hall.
 *
 * Seen for the look only, nothing copied: the pale stone floor with dark joints, white ceiling with light along its edges, stone piers with
 * lit posters, yellow tactile line and hanging boards between the Oedo Line and JR South Gate, in photos of 2023-09
 * (https://wadattsu261.com/content/shinjuku-toeioedo-jryamanote-chuoslowline-transfer-information/) and
 * https://media.jreast.co.jp/articles/5644. Both viewed 2026-12-29 JST.
 */
import type { Instruction, PolylinePoint } from "@gteki/navigation";
import { Kit } from "../grand/kit.ts";
import * as THREE from "three";
import type { Nav } from "../grand/nav.ts";
import { EXPLORER_SOUTH, S } from "../grand/plan.ts";
import { FINISH, LAMP, hang, jr, passageRun, poster } from "../grand/station.ts";

const Y = EXPLORER_SOUTH.b1, HALF = 3, CEIL = 4.25;
/** Public junction n:c01041e096fe4f6c8ed23520375ef2fd, where the station's own floor ends. */
const [U, W] = S.from(-47.57, -224);
/** Centre of the approach's first edge, in `S`. */
const END = EXPLORER_SOUTH.runs[0]!.a + EXPLORER_SOUTH.du, AXIS = 140 + EXPLORER_SOUTH.dw;
/**
 * The station wall crosses 1.41 m past the junction, up to 0.1 m nearer or further across its opening (rail-registry.ts).
 * The stone portal stands just in front of the concourse wall, reaches B1's 3.1 m ceiling and lines the recess, so no gap shows.
 * The passage widens behind it.
 */
const MOUTH = 1.2, PORTAL = 0.55, HEAD = 2.3, FRONT = W - 2.2;
/** The junction in `S`, and how far past it the station wall opens. */
export const MOUTH_AT = { u: U, w: W, opening: 1.41 };

/** Start, corner, end: renderer x, y, z. */
export const SOUTH_LINK = ([[U, W], [U, AXIS], [END, AXIS]] as const).map(([u, w]) => {
  const [x, z] = S.to(u, w);
  return { x, y: Y, z };
});
export const SOUTH_LINK_M = W - AXIS + END - U;

export function southLinkNav(nav: Nav) {
  const line = (u0: number, w0: number, u1: number, w1: number) => nav.line(S, u0, w0, u1, w1, Y, Y + CEIL);
  // Half a metre back over the station's floor, so the junction itself is on it.
  nav.slab("south-link-mouth", "transfer", S, U - MOUTH, U + MOUTH, FRONT, W + 0.5, Y);
  nav.slab("south-link-north", "transfer", S, U - HALF, U + HALF, AXIS - HALF, FRONT, Y);
  nav.slab("south-link-east", "transfer", S, U + HALF, END, AXIS - HALF, AXIS + HALF, Y);
  for (const side of [-1, 1]) {
    line(U + side * MOUTH, W + 0.5, U + side * MOUTH, FRONT);
    line(U + side * MOUTH, FRONT, U + side * HALF, FRONT);
  }
  line(U - HALF, FRONT, U - HALF, AXIS - HALF);
  line(U - HALF, AXIS - HALF, END, AXIS - HALF);
  line(U + HALF, FRONT, U + HALF, AXIS + HALF);
  line(U + HALF, AXIS + HALF, END, AXIS + HALF);
}

/** The guide's two legs, for the caller to append after the junction. */
export function southLinkRoute(index: number, ja: boolean) {
  const text = ja ? ["通路を直進。ここからはイメージです", "右へ曲がり、JR南改札方面へ"]
    : ["Go straight along the passage. Illustrative section", "Turn right towards JR South Gate"];
  const points: PolylinePoint[] = [], instructions: Instruction[] = [];
  SOUTH_LINK.slice(1).forEach((p, i) => {
    const from = SOUTH_LINK[i]!, stepIndex = index + i;
    points.push({ x: p.x, y: -p.z, z: p.y, floorId: "preview:south", zKnown: false, stepIndex });
    instructions.push({ kind: "walk", stepIndexes: [stepIndex], text: text[i]!, toFloorId: "preview:south", vertical: null,
      distanceM: Math.hypot(p.x - from.x, p.z - from.z) });
  });
  return { points, instructions };
}

export function buildSouthLink() {
  const k = new Kit("south-link"), corner = W - AXIS, front = W - FRONT, face = -0.2;
  const toei = { ja: "都営線・京王新線", en: "Toei / Keio New Line" }, south = { ja: "JR線 南改札", en: "JR South Gate", tag: "JR", color: "#39883c" };
  const board = (z: number, out: "↑" | "←", on: "↑" | "→") => hang(k, 0, Y + 3.05, z, 4.8, 0.68, 0, "link-west" + out, jr([{ ...toei, arrow: out }]), Y + 4.2,
    { key: "link-east" + on, draw: jr([{ ...south, arrow: on }]) });
  /** Light along the ceiling's edge, and stone piers with a lit poster on both walls. */
  const finish = (a: number, b: number, sides: readonly (readonly [side: number, from: number])[], piers: readonly number[]) => {
    for (const [side, from] of sides) {
      k.span(FINISH.ceil, 0xf1eee6, side * 2.75 - 0.25, side * 2.75 + 0.25, Y + 3.86, Y + 3.94, from, b);
      k.span(LAMP, 0xffedcf, side * 2.49 - 0.03, side * 2.49 + 0.03, Y + 3.95, Y + 4.01, from, b);
      for (const [i, z] of piers.entries()) if (z > from + 1 && z < b - 0.7) {
        const ad = (2 * i + (side + 1) / 2) % 6;
        k.span(FINISH.granite, 0xc9bda8, side < 0 ? -3 : 2.88, side < 0 ? -2.88 : 3, Y, Y + 3.86, z - 0.75, z + 0.75);
        k.box(FINISH.dark, 0x23292d, side * 2.87, Y + 1.72, z, 0.03, 1.62, 1.12);
        k.sign(side * 2.85, Y + 1.72, z, 1.02, 1.52, -side * Math.PI / 2, `link-poster-${ad}`, poster(ad), { lit: 1.2 });
      }
    }
  };
  k.in(S.x, 0, S.z, S.angle, () => {
    // North from the junction: local z is the distance walked, local -x is to the right.
    k.in(U, 0, W, Math.PI, () => {
      // Just above the station floor and the foot of its cut wall. The yellow line takes over where the station's ends.
      k.span(FINISH.granite, 0xd1d0c7, -MOUTH, MOUTH, Y - 0.28, Y + 0.004, face, front);
      k.span(FINISH.tile, 0xeac245, -0.15, 0.15, Y, Y + 0.012, -0.02, front + 0.5);
      k.span(FINISH.tile, 0xeac245, -1.55, 0.15, Y, Y + 0.012, front + 0.5, front + 0.8);
      // Low stone sills over the 5 cm the portal cut leaves of the concourse wall and the end wall; the end wall stands 4.6 degrees off the passage.
      for (const side of [-1, 1]) k.span(FINISH.granite, 0xd1d0c7, side < 0 ? -MOUTH : 0.42, side < 0 ? -0.42 : MOUTH, Y, Y + 0.054, -0.14, 0.14);
      k.in(0, 0, 1.41, 0.08, () => {
        k.span(FINISH.granite, 0xd1d0c7, -MOUTH, MOUTH, Y, Y + 0.054, -0.05, 0.05);
        k.span(FINISH.tile, 0xeac245, -0.15, 0.15, Y, Y + 0.058, -0.054, 0.054);
      });
      // The portal, and the closed end of the wide passage around it.
      for (const side of [-1, 1]) {
        k.span(FINISH.granite, 0xc9bda8, side < 0 ? -MOUTH - PORTAL : MOUTH, side < 0 ? -MOUTH : MOUTH + PORTAL, Y, Y + HEAD, face, front);
        k.span(FINISH.granite, 0xc9bda8, side < 0 ? -3.2 : MOUTH, side < 0 ? -MOUTH : 3.2, Y, Y + CEIL, front - 0.12, front);
      }
      k.span(FINISH.granite, 0xc9bda8, -MOUTH, MOUTH, Y + HEAD, Y + CEIL, front - 0.12, front);
      k.span(FINISH.granite, 0xc9bda8, -MOUTH - PORTAL, MOUTH + PORTAL, Y + HEAD, Y + 3.12, face, front - 0.12);
      k.span(FINISH.ceil, 0xe5e4df, -MOUTH, MOUTH, Y + HEAD - 0.03, Y + HEAD, face + 0.1, front);
      k.span(LAMP, 0xfffaef, -0.8, 0.8, Y + HEAD - 0.06, Y + HEAD - 0.03, 0.7, 1);
      // Two rows no wider than the opening: a phone held upright shows both in full from the last steps on B1.
      k.sign(0, Y + 2.91, face - 0.005, 2.3, 0.36, Math.PI, "link-mouth", jr([{ ...south, arrow: "↑" }]));
      k.sign(0, Y + 2.52, face - 0.005, 2.3, 0.36, Math.PI, "link-notice", jr([{ ja: "ここから先はイメージ", en: "Illustrative · Not for navigation" }]));
      k.sign(0, Y + 3.4, front + 0.01, 3.2, 0.5, 0, "link-west↑", jr([{ ...toei, arrow: "↑" }]));
      passageRun(k, { a: front, b: corner - HALF, low: Y, high: Y }, { line: [front + 0.8, corner - 1.4] });
      finish(front, corner - HALF, [[-1, front], [1, front]], [7, 13, 19, 25, 31]);
      board(10, "↑", "↑");
      // Well before the corner: closer, a phone held upright cuts it off and it hides the sign on the end wall.
      board(22, "↑", "→");
      k.sign(0, Y + 1.9, corner + HALF - 0.02, 4.6, 0.85, Math.PI, "link-turn", jr([{ ...south, arrow: "→" }]));
    });
    // East to the approach, in its own frame: local z is u, local -x is the inside of the turn.
    k.in(0, 0, AXIS, Math.PI / 2, () => {
      const a = U - HALF;
      passageRun(k, { a, b: END, low: Y, high: Y }, { line: [U + 1.25, END], gaps: { [-1]: [a, U + HALF] } });
      k.span(FINISH.wall, 0xe3e4df, -3.1, 3.1, Y - 0.25, Y + CEIL, a - 0.2, a);
      for (const [height, color] of [[0.17, 0x565c5e], [1.18, 0x287881]] as const) k.span(FINISH.panel, color, -3, 3, Y + height - 0.075, Y + height + 0.075, a, a + 0.035);
      finish(a, END, [[-1, U + HALF], [1, a]], [U + 6.5, U + 11.5]);
      board(U + HALF + 1.5, "←", "↑");
    });
  });
  const group = k.build(false);
  group.userData.illustrative = true;
  return group;
}

/**
 * Lets the passage show lit from B1 without a light, which would also reach the station and change its frame.
 * The finishes are shared with every other hall, so the passage gets its own copies. `fill` is emitted per unit of albedo.
 */
export function ownLight(group: THREE.Group) {
  const fill = { value: 0 }, own = new Map<THREE.Material, THREE.Material>();
  group.traverse(o => {
    if (!(o instanceof THREE.InstancedMesh) || !Object.values<THREE.Material>(FINISH).includes(o.material)) return;
    const shared: THREE.Material = o.material;
    let copy = own.get(shared);
    if (!copy) {
      own.set(shared, copy = shared.clone());
      copy.onBeforeCompile = (s, renderer) => {
        shared.onBeforeCompile(s, renderer);
        s.uniforms.fill = fill;
        s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float fill;")
          .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*fill;");
      };
      copy.customProgramCacheKey = () => shared.customProgramCacheKey() + "+fill";
    }
    o.material = copy;
  });
  return { fill, dispose: () => { for (const m of own.values()) m.dispose(); } };
}
