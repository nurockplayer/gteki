// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { Kit, type Platform } from "../../shared/yamanote/kit.ts";
import { trackbed } from "../../shared/yamanote/platform.ts";
import { formation } from "../../shared/yamanote/train.ts";
import { ink } from "../../shared/yamanote/graphics.ts";
import { Blocks } from "../../shared/plateau-city/parts.ts";
import { slitLeaf } from "../../shared/plateau-city/slit-gate.ts";
import { queueMark } from "../../shared/plateau-city/platform-finish.ts";
import type { Drawing } from "../gteki/scene.ts";

const pitch = 4.8;
const spec: Platform = { station: "shibuya", number: 1, length: 57.6, width: 8, cars: 3 };

function stop({ T, root }: Drawing, platform: 1 | 2) {
  const s = platform === 2 ? 1 : -1, first = s > 0 ? 9.2 : -43.6;
  const { root: train, left, right } = formation({ ...spec, number: platform });
  train.name = "JY18 · " + platform;
  train.scale.set(-s, 1, s);
  train.position.set(s * 2.23, 4 - 0.084, first + s * 2.5);
  // Reflect the coach onto the correct running side, but keep the LED lettering readable.
  for (const m of train.children) if (m instanceof T.Mesh && m.material.map) {
    m.material.map.repeat.x = -1;
    m.material.map.offset.x = 1;
  }
  const display = train.children.find(m => m instanceof T.Mesh && m.scale.x === 1.45);
  if (display instanceof T.Mesh) {
    const canvas: HTMLCanvasElement = display.material.map.image;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#f3f4e9"; g.fillRect(0, 0, 536, 215); g.textAlign = "left"; g.textBaseline = "alphabetic";
    g.fillStyle = "#172b2d"; g.font = "bold 80px sans-serif"; g.fillText("代々木", 48, 98);
    g.font = "bold 44px sans-serif"; g.fillText("JY 18   Yoyogi", 48, 177);
  }
  if (platform === 2) {
    const cab = train.children.find(m => m instanceof T.Mesh && m.scale.x === 2.47) as InstanceType<typeof T.Mesh>;
    const canvas = (cab.material as InstanceType<typeof T.MeshBasicMaterial>).map!.image as HTMLCanvasElement;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#080e12"; g.fillRect(640, 0, 360, 156);
    ink(g, "渋谷・品川方面", 814, 56, 45, "#fff7db", "center", 339);
    ink(g, "for Shibuya & Shinagawa", 816, 112, 23, "#fff", "center", 332);
  }
  root.add(train);

  // Two batches per face slide into the original L6000 cabinets at the same 0.8 scale.
  const gates = [-1, 1].map(side => {
    const b = new Blocks(T, "JY18 · gates " + platform);
    for (let i = 0; i < 12; i++)
      b.at(i * 6, 0, 0, 0, () => slitLeaf(b, 0x8bc73f, true, side));
    const gate = b.build();
    gate.scale.x = pitch / 6;
    gate.rotation.y = s * Math.PI / 2;
    gate.position.set(s * 4, 4, first);
    root.add(gate);
    return { gate, side };
  });

  // Dissolve beyond the platform before recycling the set at the other end of the rails.
  // Use the same screen coverage for opaque kit shaders, glass, displays and lamp sprites.
  const coverage = { value: 1 };
  train.traverse(o => {
    if (!(o instanceof T.Mesh || o instanceof T.Sprite)) return;
    const material = o.material as InstanceType<typeof T.Material>;
    material.onBeforeCompile = shader => {
      shader.uniforms.coverage = coverage;
      shader.fragmentShader = "uniform float coverage;\n" + shader.fragmentShader.replace(
        "#include <colorspace_fragment>",
        `if (coverage < 1. && fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584)))) >= coverage) discard;
         #include <colorspace_fragment>`);
    };
  });

  let start = platform === 2 ? 0 : -46, cycle = -1, service: symbol | null = null;
  function update(time: number) {
    const elapsed = time - start, phase = elapsed % 60;
    const travel = phase < 45 ? 100 * (Math.max(0, phase - 32) / 12) ** 2
      : -100 * (Math.max(0, 58 - phase) / 12) ** 2;
    train.position.z = first + s * (2.5 + travel);
    coverage.value = 1 - T.MathUtils.smoothstep(Math.abs(travel), 76, 100);
    train.visible = phase < 44 || phase > 46;
    const open = phase <= 30 ? 1 : phase < 32 ? 1 - T.MathUtils.smoothstep(phase, 30, 31.5)
      : T.MathUtils.smoothstep(phase, 58.5, 60);
    left.position.z = -0.68 * open;
    right.position.z = 0.68 * open;
    for (const { gate, side } of gates) gate.position.z = first - s * side * open * pitch / 6;
    if (phase > 30) service = null;
    else if (cycle !== Math.floor(elapsed / 60)) {
      service = Symbol();
      cycle = Math.floor(elapsed / 60);
    }
  }
  function doorwayAt(x: number, z: number): number | null {
    const index = Math.round(s * (first - z) / pitch);
    if (!(s * x >= 4.23 && s * x <= 5.5) || index < 0 || index >= 12 ||
        Math.abs(z - (first - s * index * pitch)) > 0.65) return null;
    return index + 1;
  }
  function boardingAt(x: number, z: number) {
    const door = service ? doorwayAt(x, z) : null;
    return door === null ? null : { platform, door, service: service! };
  }
  function waitingAt(x: number, z: number) {
    const door = service ? null : doorwayAt(x, z);
    return door === null ? null : { platform, door };
  }
  return { update, boardingAt, waitingAt, alight(time: number) { start = time; cycle = -1; update(time); } };
}

export function railway(stage: Drawing) {
  const { T, b, box, root, board, put, wall, floor } = stage;
  const pi = Math.PI, steel = 0x5b605e;
  const bed = new Kit({ ...spec });
  trackbed(bed, 13.77);
  bed.spec.length = 160; // 130 m of running rail each way, including the shared trackbed margin.
  for (const x of [-2.23, 2.23]) trackbed(bed, x);
  bed.root.position.set(0, 4, -17.2);
  root.add(bed.build());
  const one = stop(stage, 1), two = stop(stage, 2);

  for (const s of [-1, 1]) {
    const x = 8 * s, number = s > 0 ? 2 : 1;
    // Longitudinal paving flanks the open stair on both sides. No deck under the flight.
    floor(x - 4, x + 4, -46, -5.4, 4);
    for (const e of [-1, 1]) {
      const a = x + 2.7 * e;
      floor(a - 1.3, a + 1.3, -5.4, 5, 4);
      box(x + 1.39 * e, 2.64, -0.2, 0.12, 4.94, 10.4, 0xebe6d8, "wallTiles");
      wall(x + 1.39 * e, 2.55, -0.2, 0.12, 5.1, 10.4);
      box(x + 1.39 * e, 5.13, -0.2, 0.16, 0.07, 10.4, steel, "metal");
      box(x + 1.39 * e, 3.6, -0.2, 0.14, 0.12, 10.4, 0x34865b);
    }
    floor(x - 4, x + 4, 5, 11.6, 4);
    put("stair", x, 0, 5);
    for (const z of [5.04, 11.55, -45.95]) {
      const w = z === 5.04 ? 2.9 : 8;
      wall(x, 4.64, z, w, 1.28, 0.12);
      for (const y of [4.16, 4.72, 5.22]) box(x, y, z, w, 0.065, 0.09, steel, "metal");
      for (let i = 0; i <= w; i += 0.2) box(x - w / 2 + i, 4.62, z, 0.03, 1.24, 0.03, steel);
    }
    wall(4.12 * s, 4.66, -17.2, 0.22, 1.32, 57.6);
    wall(11.94 * s, s < 0 ? 5.85 : 4.65, -17.2, 0.16, s < 0 ? 3.7 : 1.3, 57.6);
    if (s < 0) {
      box(-12, 5.85, -17.2, 0.18, 3.7, 57.6, 0xd9d6c9, "wallTiles");
      box(-11.89, 5.36, -17.2, 0.06, 0.15, 57.6, 0x8fb936);
    } else {
      box(12, 4.64, -17.2, 0.12, 1.28, 57.6, 0x50555a, "glass");
      for (const y of [4.1, 5.3]) box(12, y, -17.2, 0.15, 0.09, 57.6, 0xe8b232);
    }
    for (let i = 0; i < 12; i++) {
      const z = 9.2 - i * pitch;
      put("cabinet", 4 * s, 4, z + 2.4 * s, s > 0 ? 0 : pi, 1, pitch / 6);
      put("edge", 4.26 * s, 4.002, z + 2.4 * s, s > 0 ? 0 : pi, 1, pitch / 6);
      b.at(5.15 * s, 4.004, z, s * pi / 2, () => queueMark(b));
      for (const e of [-1, 1]) {
        box(4.24 * s, 5.16, z + e * 1.6, 0.04, 0.11, 1.56, 0x8bc73f);
        box(4.25 * s, 5.24, z + e * 0.9, 0.04, 0.035, 0.16, 0xc4ff87, "lit");
      }
      if (s > 0) {
        put("edge", 11.9, 4.002, z - 2.4, pi, 1, pitch / 6);
        box(11.93, 4.65, z, 0.14, 1.3, 0.09, steel);
      }
    }
    board(x, 6.68, -5.1, pi, 3.4, 0.62, "↓　西口 改札", "West Exit    /    Gates", "exit");
    board(x, 2.44, 5.12, 0, 3.3, 0.59, number === 1 ? "1　新宿・池袋方面" : "2・3　山手線・総武線",
      number === 1 ? "Yamanote    Shinjuku & Ikebukuro" : "Yamanote    /    Chuo–Sobu");
    for (const z of [-39, -27, -15, 8]) {
      board(x, 6.75, z, 0, 3.38, 0.62, "代々木　JY 18", "よよぎ    Yoyogi", "name");
      board(x, 6.75, z - 0.12, pi, 3.38, 0.62, number === 1 ? "1　山手線 外回り" : "2　山手線 内回り",
        number === 1 ? "Shinjuku & Ikebukuro" : "Shibuya & Shinagawa");
    }
    // Exposed rail roof, paired flanges and knee braces. Leave daylight between eaves.
    box(x, 8.05, -17.2, 8.8, 0.16, 57.6, 0x85847c, "metal");
    for (let i = -4; i <= 4; i++) box(x + i, 7.89, -17.2, 0.08, 0.21, 57.6, steel, "metal");
    for (const z of [-43, -37, -31, -25, -19, -13, -7, -1, 5, 11]) {
      const post = x + s * 1.8;
      b.rod(post, 5.87, z, 0.135, 3.74, 0xb0aba0);
      b.rod(post, 4.37, z, 0.185, 0.74, steel);
      b.rod(post, 5.3, z, 0.145, 0.23, 0x85b841);
      wall(post, 5.86, z, 0.32, 3.72, 0.32);
      for (const e of [-1, 1]) {
        box(post + e * 0.74, 7.19, z, 0.1, 1.9, 0.12, steel, "metal", 0, 0, -e * 0.91);
        box(x + e * 2.52, 7.58, z, 0.23, 0.085, 4.5, 0xffffee, "lit");
        box(x, 7.7 + e * 0.09, z, 8.7, 0.04, 0.19, steel, "metal");
      }
      box(x, 7.7, z, 8.7, 0.17, 0.055, steel);
    }
    for (const z of [-39, -27, -15, -5.1, 8]) for (const e of [-1, 1])
      b.rod(x + e * 1.18, 7.35, z, 0.017, 0.7, steel);
  }
  for (let z = -43; z <= 11; z += 6) {
    for (let i = -8; i <= 8; i++) {
      const t = i * 0.1;
      box(5.3 * Math.sin(t), 4.18 + 5.3 * Math.cos(t), z, 0.55, 0.12, 0.125, 0xc8c1aa, "metal", 0, 0, -t);
    }
    box(0, 8.06, z, 7.6, 0.07, 0.08, steel);
  }
  for (const x of [-2.23, 2.23]) b.rod(x, 7.89, -17.2, 0.026, 100, 0x393b3b, "metal", pi / 2);

  let time = 0, disposed = false;
  function update(_dt: number, elapsed: number) {
    if (disposed) return;
    time = elapsed;
    one.update(time);
    two.update(time);
  }
  update(0, 0);
  const yoyogi = {
    boardingAt({ x, y, z }: { x: number; y: number; z: number }) {
      if (disposed || Math.abs(z - 4) > 0.1) return null;
      const across = (x + y) * Math.SQRT1_2, along = (x - y) * Math.SQRT1_2;
      return one.boardingAt(across, along) ?? two.boardingAt(across, along);
    },
    waitingAt({ x, y, z }: { x: number; y: number; z: number }) {
      if (disposed || Math.abs(z - 4) > 0.1) return null;
      const across = (x + y) * Math.SQRT1_2, along = (x - y) * Math.SQRT1_2;
      return one.waitingAt(across, along) ?? two.waitingAt(across, along);
    },
    alight() { if (!disposed) two.alight(time); },
  };
  return { update, yoyogi, dispose() { disposed = true; } };
}
