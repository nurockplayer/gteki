// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { queueMark } from "../../../stations/shared/plateau-city/platform-finish.ts";
import { slitLeaves } from "../../../stations/shared/plateau-city/slit-gate.ts";
import { text, type Blocks } from "../../../stations/shared/plateau-city/parts.ts";
import { buildOverheadConduitRun, buildWallVentGrilles } from "../../../stations/shared/station-wear-kit.ts";
import { trackbed } from "../../../stations/shared/yamanote/platform.ts";
import { Kit } from "../../../stations/shared/yamanote/kit.ts";
import type { Drawing } from "../gteki/scene.ts";
import { rapidGates } from "./rapid-gates.ts";
import { rapidDoors } from "./rapid-line.ts";

const pi = Math.PI, steel = 0x78868a, dark = 0x384349, cream = 0xe6e4d8, teal = 0x426761;
const yellow = 0xffcf24, orange = 0xec6019;
const destinations = [
  ["三鷹方面", "Mitaka"], ["新宿・千葉・東西線方面", "Shinjuku / Chiba / Tozai Line"],
  ["三鷹・立川方面", "Mitaka / Tachikawa"], ["新宿・東京方面", "Shinjuku / Tokyo"],
] as const;

/** Half the width of a rapid doorway: 1 m of opening and a 0.55 m cabinet. */
const JAMB = 1.55;

/** The fixed parts of a rapid doorway: threshold, cabinets and cabinet-front hardware. The leaves are instanced by rapidGates so they can open. */
function rapidDoorway(b: Blocks, tone: number, detailed: boolean) {
  for (const s of [-1, 1]) {
    b.box(s * 1.18, 1.025, 0.25, 0.16, 0.09, 0.015, 0x434955);
    b.box(s * 1.18, 1.03, 0.26, 0.07, 0.024, 0.01, 0xbaf3ac, "lit");
    if (!detailed) continue;
    b.box(s * 1.18, 0.86, 0.255, 0.119, 0.119, 0.01, 0xf7efda, "paint", 0, 0, Math.PI / 4);
    b.box(s * 1.18, 0.86, 0.262, 0.029, 0.118, 0.006, 0xd14734, "paint", 0, 0, 0.71);
    for (const h of [0.245, 1.072]) b.rod(s * 1.39, h, 0.245, 0.012, 0.016, 0x626d76, "metal", Math.PI / 2);
  }
  b.box(0, 0.006, 0.15, 2, 0.012, 0.18, steel, "metal");
  for (const s of [-1, 1]) {
    const x = s * (1 + JAMB) / 2, w = JAMB - 1;
    b.box(x, 0.075, 0.15, w, 0.15, 0.18, dark, "metal");
    b.box(x, 0.7025, 0.1515, w, 1.105, 0.183, 0xf5f6f2);
    b.box(x, 1.2775, 0.15, w, 0.045, 0.19, dark, "metal");
    // 3 mm short at each end: flush with the body, the two colours would flicker.
    b.box(x, 1.178, 0.151, w - 0.006, 0.082, 0.206, tone);
  }
}

export function railway(stage: Drawing) {
  const { root, put, wall, floor, section, quality, volume } = stage;
  const { b, box, board, hang, signs, finish } = section("Koenji · viaduct");
  const bays = [];
  // Reuse the daylight JR track kit in a quarter-turned frame. Only its sleepers, fasteners, rail and ballast.
  const bed = new Kit({ station: "tokyo", length: 176, width: 9, number: 1 });
  for (const z of [-13.5, -1.5, 1.5, 13.5]) trackbed(bed, -z);
  const tracks = bed.build();
  tracks.rotation.y = pi / 2;
  tracks.position.y = 7.44;
  root.add(tracks);
  for (const s of [-1, 1]) {
    box(0, 6.31, s * 13.77, 276, 0.25, 3.54, 0x96928c, "stone");
    box(0, 6.86, s * 15.55, 276, 1.42, 0.32, 0xd9d9d3);
    box(0, 7.6, s * 15.55, 276, 0.104, 0.39, 0x999fa0, "metal");
    for (const y of [5.63, 6.21]) box(0, y, s * 15.48, 276, 0.15, 0.68, 0xf9f8f0);
    box(0, 5.9, s * 15.41, 276, 0.5, 0.26, 0xc7cbcb);
    for (let x = -138; x < 138; x += 3) {
      box(x, 5.92, s * 15.56, 0.092, 0.51, 0.3, steel, "metal");
      box(x, 6.91, s * 15.72, 0.027, 1.3, 0.027, 0x969b9a);
    }
    for (let x = -132; x <= 132; x += 12) {
      if (x >= -36 && x <= 24) continue;
      box(x, 2.88, s * 9.6, 1.4, 6.1, 1.4, 0xb4b3a9, "stone");
      box(x, 5.84, s * 7.5, 1.64, 0.88, 15, 0xb8b7af, "stone");
    }
  }
  box(0, 6.32, 0, 276, 0.16, 6, 0x9a9990, "stone");
  volume("camera_blocker", 0, 6.33, 0, 276, 0.16, 6);
  /** Glass fence from the platform end to the first door, between doors, and on to the other end. */
  function rapidFence(e: number, end: number) {
    const xs = rapidDoors.filter(d => d.track === (e > 0 ? 3 : 4)).map(d => d.x);
    const cuts = [-end, ...xs.flatMap(x => [x - JAMB, x + JAMB]), end];
    for (let i = 0; i < cuts.length; i += 2) {
      const from = cuts[i]!, n = Math.ceil((cuts[i + 1]! - from) / 3.65), length = (cuts[i + 1]! - from) / n;
      // The part is 3.65 m over its end posts and starts 25 mm before its origin.
      for (let k = 0; k < n; k++) put("fence", from + (k + 0.025 / 3.65) * length, 8, -7.5 + e * 4.35, 0, length / 3.65);
    }
  }
  // A separate concrete trough carries each island. Its underside is also the ceiling seen from M2F.
  for (const s of [1, -1]) {
    const local = s > 0, z = s * 7.5, end = local ? 102 : 120, tone = local ? yellow : orange;
    const a = local ? -36.4 : -21.4, c = a + 10.4;
    const top = local ? a : c, foot = local ? c : a;
    const code = local ? "JB06" : "JC07";
    function slab(x0: number, x1: number, centre: number, width: number) {
      const x = (x0 + x1) / 2, length = x1 - x0;
      floor(x, 8, centre, length, width);
      box(x, 7.19, centre, length, 1.52, width, 0x9e9b92, "stone");
      box(x, 7.975, centre, length, 0.05, width, 0x999690, "stone");
      volume("camera_blocker", x, 7.12, centre, length, 1.38, width);
    }
    slab(-end, a, z, 9);
    slab(c, end, z, 9);
    for (const e of [-1, 1]) {
      slab(a, c, z + e * 2.96, 3.08);
      // Cap the gap up to the stair stringer. The glass kit guards the walking side of the vertical reveal.
      box(a + 5.2, 7.19, z + e * 1.43, 10.4, 1.52, 0.04, 0xbec2bb);
      for (let j = 0; j < 3; j++) put("guard", a + (j + 0.5) * 10.4 / 3, 8, z + e * 1.48, 0, 10.4 / 10.8);
      box(a + 5.2, 8.17, z + e * 1.48, 10.4, 0.34, 0.12, 0x777d7b, "metal");
      box(a + 5.2, 8.3, z + e * 1.48, 10.4, 0.062, 0.14, tone);
      box(a + 5.2, 7.56, z + e * 1.38, 10.4, 0.07, 0.08, 0xfff6dc, "lit");
      // End spans under the approach, beyond playable turf.
      box(e * (138 + end) / 2, 6.31, z, 138 - end, 0.26, 9, 0x96928c, "stone");
      for (let j = -1; j <= 1; j++) put("guard", e * (end - 0.15), 8, z + 3 * j, pi / 2, 3 / 3.6);
      for (const y of [7.31, 7.86]) box(0, y, z + e * 4.5, 2 * end, 0.125, 0.105, 0x565b5e, "metal");
      // The rapid edge wall is cut at every doorway and owned by rapidGates.
      if (local) wall(0, 8.65, z + e * 4.35, 2 * end, 1.3, 0.2);
      // The rapid doors follow the E233, whose rhythm repeats per 20 m car; four edge lengths fill one.
      const pitch = local ? 6 : 5;
      for (let x = -end; x < end; x += pitch) {
        if (local) put("doors", x + 3 + 2.999 * e, 8, z + e * 4.5, e * pi / 2);
        put("edge", x + pitch / 2 * (1 + e), 8.002, z + e * 4.24, e * pi / 2, 1, pitch / 6);
      }
      if (!local) rapidFence(e, end);
    }
    put("guard", foot + s * 0.08, 8, z, pi / 2, 2.96 / 3.6);
    const yaw = local ? westFacing : -westFacing;
    board(top + s * 0.34, 10.64, z, yaw, 2.9, 0.56, "↓", "改札口・のりかえ", "Ticket gates  /  Transfer", yellow, "#ffda48");
    hang(top + s * 0.34, 10.64, z, 2.9, 12, yaw);
    stage.line(top - s * 0.85, 8, z + 3.28, 0, 6.56);
    // Exposed steel butterfly roof. Stiffeners, haunches, lamps and the dark line of the gutters.
    const half = end - 6;
    for (const e of [-1, 1]) {
      box(0, 12.31, z + e * 2.39, half * 2, 0.115, 4.83, 0xb7b9b3, "metal", -e * 0.095);
      box(0, 12.38, z + e * 4.8, half * 2, 0.34, 0.125, 0x516665, "metal");
      for (let j = 0; j < 12; j++) {
        const offset = (j + 0.5) * 0.4;
        box(0, 11.99 + offset * 0.095, z + e * offset, half * 2, 0.085, 0.05, 0xc1c5bf, "metal");
      }
      for (const d of [1.65, 4.11]) {
        box(0, 11.89 + d * 0.095, z + e * d, half * 2, 0.24, 0.096, teal, "metal");
        box(0, 11.77 + d * 0.095, z + e * d, half * 2, 0.04, 0.19, steel, "metal");
      }
      for (let x = -half + 3; x < half; x += 6) {
        box(x, 11.38, z + e * 2.65, 3.84, 0.13, 0.29, 0xb4b9b8, "metal");
        for (const dz of [-0.071, 0.071]) box(x, 11.304, z + e * 2.65 + dz, 3.76, 0.053, 0.062, 0xfffbee, "lit");
        for (const dx of [-1.37, 1.37]) b.rod(x + dx, 11.78, z + e * 2.65, 0.014, 0.76, steel);
      }
    }
    for (const h of [11.36, 11.99]) box(0, h, z, half * 2, 0.12, 0.24, teal, "metal");
    for (let x = -half; x < half; x += 1.5)
      box(x + 0.75, 11.68, z, 1.63, 0.072, 0.12, steel, "metal", 0, 0, x % 3 ? 0.39 : -0.39);
    for (let x = -half; x <= half; x += 6) {
      for (const e of [-1, 1]) {
        box(x, 11.99, z + e * 2.31, 0.12, 0.12, 4.68, teal, "metal", -0.095 * e);
        box(x, 11.69, z + e * 2.31, 0.14, 0.1, 4.74, teal, "metal", -0.16 * e);
        for (let j = 0; j < 5; j++) {
          const d = 0.42 + j * 0.84;
          box(x, 11.55 + d * 0.13, z + e * d, 0.078, 0.062, 0.98, steel, "metal", (j % 2 ? 0.51 : -0.39) * e);
        }
      }
      if (x > a - 2.2 && x < c + 2.2) continue;
      put("column", x, 8, z, 0, 0.8, 0.8, 3.38 / 2.8);
      box(x, 8.33, z, 0.51, 0.66, 0.51, dark, "metal");
      box(x, 9.92, z, 0.5, 0.19, 0.5, tone);
      for (const e of [-1, 1]) {
        box(x, 10.99, z + e * 0.65, 0.16, 0.15, 1.52, teal, "metal", -e * 0.66);
        if (x % 12 === 0) board(x, 9.44, z + e * 0.292, e > 0 ? 0 : pi, 0.38, 0.22, local ? "JB" : "JC", "高円寺", "Koenji", tone, "#fafaf5");
      }
    }
    for (let x = -half + 3; x < half; x += 12) {
      if (x > a - 3 && x < c + 3) continue;
      for (const e of [-1, 1]) put("bench", x, 8, z + e * 0.39, e > 0 ? 0 : pi);
      if (x % 24 === 3 || x % 24 === -9) {
        for (const e of [-1, 1]) put("drink", x + 1.65, 8, z + e * 0.01, e > 0 ? 0 : pi);
      }
    }
    for (let x = -half + 9; x < half; x += 24) {
      if (x > a - 4 && x < c + 4) continue;
      for (const e of [-1, 1]) {
        const no = (local ? 1 : 3) + (e === 1 ? 0 : 1), [ja, en] = destinations[no - 1]!;
        const dir = x > top ? "←" : "→";
        const dz = z + e * 2.54;
        hang(x, 10.64, dz, 3.05, 11.4, pi / 2);
        for (const facing of [-1, 1]) board(x + facing * 0.052, 10.64, dz, facing * pi / 2, 3.05, 0.54, String(no), ja, en, tone);
        if (e === 1) {
          hang(x, 10.66, z, 1.85, 11.46, pi / 2);
          for (const facing of [-1, 1]) board(x + facing * 0.052, 10.66, z, facing * pi / 2, 1.87, 0.48,
            facing * (x - top) > 0 ? "↑" : "↓", "出口", "Exit", yellow, "#ffda48");
        }
        // Nameboards in the middle of the island face the tracks.
        const angle = e > 0 ? 0 : pi;
        b.at(x, 9.67, z + e * 0.056, angle, () => {
          box(0, 0, 0, 2.69, 0.86, 0.1, dark, "metal");
          if (typeof document === "undefined") return;
          signs.add(code + e, 2.61, 0.79, 0, 0, 0.053, 0, 226, (g, W, H) => {
            const ink = "#18292c";
            g.fillStyle = "#fffef6"; g.fillRect(0, 0, W, H);
            text(g, "高 円 寺", W / 2, H * 0.24, H * 0.36, ink, "center");
            text(g, "こうえんじ　 Kōenji", W / 2, H * 0.5, H * 0.153, ink, "center");
            g.fillStyle = local ? "#fad133" : "#ed6415"; g.fillRect(0, H * 0.6, W, H * 0.167);
            g.fillRect(W * 0.03, H * 0.08, H * 0.47, H * 0.43);
            text(g, code, W * 0.03 + H * 0.235, H * 0.303, H * 0.15, ink, "center", H * 0.41);
            text(g, e > 0 ? "← 阿佐ケ谷" : "← 中野", W * 0.025, H * 0.886, H * 0.149, ink);
            text(g, e > 0 ? "中野 →" : "阿佐ケ谷 →", W * 0.975, H * 0.886, H * 0.149, ink, "right");
          });
        });
        if (e === -1) board(x, 10.27, z - 0.08, pi, 2.32, 0.31, dir === "←" ? "→" : "←", "階段・改札口", "Stairs to gates", yellow, "#ffda48");
      }
      for (const dx of [-1.18, 1.18]) b.rod(x + dx, 10.38, z, 0.023, 2.08, steel);
    }
    // Independent instance bounds for the repetitive door and queue hardware.
    const span = local ? 36 : 40;
    for (let left = -end; left < end; left += span) {
      const bay = section(code + " · " + left);
      const doorway = (x: number, e: number) => bay.b.at(x, 8, z + e * 4.5, e > 0 ? pi : 0, () => {
        if (local) slitLeaves(bay.b, tone, local, quality === "high");
        else rapidDoorway(bay.b, tone, quality === "high");
        bay.b.at(0, 0, 1.14, 0, () => queueMark(bay.b));
        for (const dx of [-0.71, 0.71]) {
          bay.box(dx, 0.003, 1.21, 0.081, 0.006, 0.62, 0xe14937, "stone");
          bay.box(dx, 0.004, 0.94, 0.23, 0.008, 0.07, 0xf2edda);
        }
      });
      if (local) for (let x = left + 3; x < Math.min(end, left + span); x += 6) for (const e of [-1, 1]) doorway(x, e);
      else for (const d of rapidDoors) if (d.x > left && d.x < left + span) doorway(d.x, d.track === 3 ? 1 : -1);
      bays.push(bay.finish());
    }
    root.add(buildOverheadConduitRun(Array.from({ length: half / 3 }, (_, i) =>
      ({ x: 3 - half + i * 6, y: 11.81, z: z + 1.63, scale: [4, 1, 1] }))));
  }
  const gates = rapidGates(stage);
  root.add(gates.group);
  bays.push(gates.group);
  root.userData.rapidGates = gates;
  root.add(buildWallVentGrilles([-1, 1].map(s => ({ x: -23.7, y: 5.28, z: s * 9.986, yaw: s > 0 ? pi : 0 }))));
  for (let x = -132; x <= 132; x += 24) {
    for (const s of [-1, 1]) {
      b.rod(x, 10.43, 15.34 * s, 0.14, 6.68, steel);
      for (const h of [8.1, 12.87, 13.46]) b.rod(x, h, 15.34 * s, 0.164, 0.14, dark);
    }
    for (const h of [13.03, 13.65]) box(x, h, 0, 0.14, 0.096, 30.86, steel, "metal");
    for (let i = -15; i < 15; i++) box(x, 13.34, i + 0.5, 0.065, 0.068, 1.17, steel, "metal", i % 2 ? 0.54 : -0.54);
    for (const z of [-13.5, -1.5, 1.5, 13.5]) {
      b.rod(x, 12.58, z, 0.022, 0.87, dark);
      for (let k = 0; k < 4; k++) b.rod(x, 12.72 + k * 0.065, z, 0.078, 0.042, cream);
      box(x, 12.19, z + 0.29, 0.057, 0.055, 0.76, steel, "metal");
    }
  }
  for (const z of [-13.5, -1.5, 1.5, 13.5]) {
    for (const h of [12.17, 12.65]) box(0, h, z, 276, 0.024, 0.024, dark, "metal");
    for (let x = -132; x < 132; x += 6) box(x, 12.42, z, 0.015, 0.5, 0.015, dark);
  }
  const structure = finish();
  // World-space wear, joints and cast canopy shadows follow the actual cut slabs, including their narrow sides.
  const stone = structure.children.find(m => m.name.endsWith("box:stone")) as InstanceType<typeof stage.T.InstancedMesh>;
  const material = stone.material as InstanceType<typeof stage.T.MeshStandardMaterial>;
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = function(shader, renderer) {
    previous.call(this, shader, renderer);
    shader.vertexShader = "varying vec3 deckP;\n" + shader.vertexShader.replace("#include <project_vertex>",
      "#include <project_vertex>\n deckP = (modelMatrix * instanceMatrix * vec4(transformed,1.)).xyz;");
    shader.fragmentShader = "varying vec3 deckP;\n" + shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      if (deckP.y > 7.997) {
        vec2 p=deckP.xz; float side=p.y>0.?7.5:-7.5, end=p.y>0.?96.:114.;
        vec2 cell=p/vec2(1.2,.6), f=abs(fract(cell)-.5);
        vec2 joint=smoothstep(vec2(.49)-fwidth(cell),vec2(.5),f);
        float dust=fract(sin(dot(floor(p*145.),vec2(1.3,71.5)))*434.31);
        float sun=smoothstep(1.46,1.65,p.y-side)+smoothstep(end-.1,end+.1,abs(p.x-1.7));
        float post=abs(mod(p.x+.6*p.y+3.-side*.6,6.)-3.);
        float shade=1.-.33*(1.-smoothstep(.19,.29,post))*(1.-smoothstep(.05,.3,p.y-side));
        float edge=smoothstep(3.1,4.32,abs(p.y-side));
        diffuseColor.rgb *= (.72+.69*min(sun,1.))*shade*(1.-.23*edge)*(.97+.055*dust-.1*max(joint.x,joint.y));
      }`);
  };
  material.customProgramCacheKey = () => "koenji-canopy";
  return bays;
}
const westFacing = -pi / 2;
