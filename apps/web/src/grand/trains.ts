// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Six kinds of train. Proportions are typical of a 20 m commuter car; fronts and liveries are simplified, without logos. */
import * as THREE from "three";
import { Kit, glass, lamp, material, text, type Draw, type G } from "./kit.ts";
import { CAR, DOOR, LINES, S, TRACKS, Y, cabDepth, carCentres, carEnd, doorOffsets, type LineId, type Track } from "./plan.ts";
import { shell } from "./rolling.ts";

const steel = material("metal", { metal: 0.85, rough: 0.34, local: true }), paint = material("plain", { rough: 0.42, local: true }), rubber = material("plain", { rough: 0.9, local: true });
const cloth = material("plain", { rough: 0.95, local: true }), light = lamp(2.6);
const diffuser = new THREE.MeshBasicMaterial();
const H = 1.475, FLOOR = 1.13, SILL = 1.95, HEAD = 2.95, TOP = 3.62;
const STYLE: Record<LineId, { seat: number; body: number; front: number; mask: number }> = {
  yamanote: { seat: 0x3f7d55, body: 0xb9c2c8, front: 0x8fc93a, mask: 0x10161b }, chuo: { seat: 0x8c4a3a, body: 0xbfc5c9, front: 0xe8551f, mask: 0x11161a },
  sobu: { seat: 0x3a6c94, body: 0xbfc5c9, front: 0xf5cc18, mask: 0x11161a }, saikyo: { seat: 0x9c3f55, body: 0xbfc5c9, front: 0x159a86, mask: 0x11161a },
  azusa: { seat: 0x54506e, body: 0xeceef0, front: 0x4b2a7b, mask: 0x15131c }, nex: { seat: 0x3a3d44, body: 0xf1f1ef, front: 0xc4141d, mask: 0x141416 },
};

/** Smoked glass, with a rubber seal and the reflection of the platform lights. */
const pane: Draw = (g, w, h) => {
  g.fillStyle = "#303941"; g.fillRect(0, 0, w, h);
  const r = h * 0.035;
  g.beginPath(); g.roundRect(r, r, w - 2 * r, h - 2 * r, r * 1.4); g.clip();
  const tint = g.createLinearGradient(0, 0, 0, h);
  tint.addColorStop(0, "#132128"); tint.addColorStop(0.36, "#3e5662"); tint.addColorStop(0.67, "#25363f"); tint.addColorStop(1, "#506671");
  g.fillStyle = tint; g.fillRect(0, 0, w, h);
  g.fillStyle = "#deedf122"; g.transform(1, 0, -0.42, 1, h * 0.36, 0);
  g.fillRect(w * 0.21, 0, w * 0.15, h); g.fillRect(w * 0.39, 0, w * 0.04, h);
  g.fillStyle = "#e7faff66"; g.fillRect(-h, h * 0.15, w + 2 * h, h * 0.013);
};
let doorSkin: THREE.CanvasTexture | undefined;
function carDoor() {
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  canvas.width = 192; canvas.height = 544;
  g.fillStyle = "#e7ebed"; g.fillRect(0, 0, 192, 544);
  for (const edge of [0, 189]) { g.fillStyle = "#343a40"; g.fillRect(edge, 0, 3, 544); }
  for (const stripe of [5, 178]) { g.fillStyle = "#ffbd16"; g.fillRect(stripe, 291, 9, 253); }
  g.translate(28, 48);
  g.beginPath(); g.roundRect(0, 0, 136, 232, 16); g.clip(); pane(g, 136, 232);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

/** The instance carries its full travel in metres. The shared opening is a fraction in [0, 1]. */
export type LeafSkin = "car" | "plain" | "band";
/** `band` is the painted line colour on a car body's doors: the body's own paint finish, so the two read as one stripe. */
export function doorMaterial(open: { value: number }, skin: LeafSkin = "car"): THREE.MeshStandardMaterial {
  const car = skin === "car";
  const m = new THREE.MeshStandardMaterial(skin === "band" ? { metalness: 0, roughness: 0.44 } : { metalness: car ? 0.35 : 0.6, roughness: 0.38 });
  if (car) m.map = (doorSkin ??= carDoor());
  m.onBeforeCompile = s => {
    s.uniforms.uOpen = open;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aSlide;uniform float uOpen;")
      .replace("#include <project_vertex>", `vec4 mvPosition=vec4(transformed,1.);
        #ifdef USE_INSTANCING
        mvPosition=instanceMatrix*mvPosition;
        #endif
        mvPosition.z+=aSlide*uOpen;mvPosition=modelViewMatrix*mvPosition;gl_Position=projectionMatrix*mvPosition;`);
  };
  m.customProgramCacheKey = () => "grand-door";
  return m;
}
interface Leaf { x: number; y: number; z: number; w: number; h: number; d: number; slide: number; color: number }
function leaves(list: Leaf[], mat: THREE.Material): THREE.InstancedMesh {
  const g = new THREE.BoxGeometry(), mesh = new THREE.InstancedMesh(g, mat, list.length), t = new THREE.Matrix4(), c = new THREE.Color();
  g.setAttribute("aSlide", new THREE.InstancedBufferAttribute(new Float32Array(list.map(l => l.slide)), 1));
  list.forEach((l, i) => { mesh.setMatrixAt(i, t.makeScale(l.w, l.h, l.d).setPosition(l.x, l.y, l.z)); mesh.setColorAt(i, c.set(l.color)); });
  mesh.receiveShadow = true; mesh.userData.noAO = true;
  return mesh;
}

const destination = (t: Pick<Track, "line" | "ja" | "en">): Draw => (g, w, h) => {
  g.fillStyle = "#07090b"; g.fillRect(0, 0, w, h);
  const l = LINES[t.line];
  text(g, l.ja, 30, h * 0.36, h * 0.42, l.color === "#5b2d8e" ? "#d9b8ff" : l.color, { max: 430 });
  text(g, t.ja.replace("方面", ""), 480, h * 0.36, h * 0.42, "#ffe9b0", { max: 490 });
  text(g, l.en, 30, h * 0.8, h * 0.22, "#fff", { max: 430 }); text(g, t.en, 480, h * 0.8, h * 0.22, "#fff", { max: 490 });
};
export const lcd = (color: string, head: string, stops: readonly string[], at: number): Draw => (g, w, h) => {
  g.fillStyle = "#f7f8f6"; g.fillRect(0, 0, w, h); g.fillStyle = "#1b2126"; g.fillRect(0, 0, w, h * 0.42);
  text(g, head, 40, h * 0.22, h * 0.24, "#fff", { max: 920 });
  g.fillStyle = color; g.fillRect(50, h * 0.6, 900, h * 0.07);
  stops.forEach((s, i) => {
    const x = 90 + (820 * i) / Math.max(1, stops.length - 1);
    g.fillStyle = i === at ? "#d8232a" : "#fff"; g.strokeStyle = "#1b2126"; g.lineWidth = 7; g.beginPath(); g.arc(x, h * 0.635, h * 0.06, 0, 7); g.fill(); g.stroke();
    text(g, s, x, h * 0.86, h * 0.13, "#1b2126", { align: "center", max: 190 });
  });
};
const advert = (i: number): Draw => (g, w, h) => {
  const hue = [205, 12, 340, 150, 45, 260, 95, 24][i % 8]!;
  const grad = g.createLinearGradient(0, 0, w, h); grad.addColorStop(0, `hsl(${hue} 62% 84%)`); grad.addColorStop(1, `hsl(${hue + 24} 58% 58%)`);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  g.fillStyle = `hsl(${hue + 180} 52% 42%)`; g.beginPath(); g.arc(w * 0.73, h * 0.52, h * 0.34, 0, 7); g.fill();
  text(g, ["秋の京都へ", "冬の北陸", "温泉、行こう。", "新茶の季節", "本を読む夜", "海まで一時間", "朝ごはん特集", "雪見列車"][i % 8]!, 60, h * 0.38, h * 0.2, "#15191c", { weight: 700, max: 560 });
  text(g, "GTEki 旅のしおり", 62, h * 0.72, h * 0.09, "#15191c");
};
export { advert };

export interface Consist { group: THREE.Group; open: { value: number } }
/** A whole train centred on z = 0, rail top at y = 0. `near` is the platform side.
 * A line with a loaded car body (rolling.ts) gets that outside; the inside and the sliding doors are built here either way. */
export function buildTrain(line: LineId, t: Pick<Track, "line" | "ja" | "en" | "side">, cars = LINES[line].cars, only?: number, boards?: Draw): Consist {
  const kit = new Kit(`train-${line}`), st = STYLE[line], l = LINES[line], color = parseInt(l.color.slice(1), 16), open = { value: 0 }, list: Leaf[] = [];
  const near = -t.side, express = !!l.express, body = shell(line), skin = !body, bands: Leaf[] = [], placed: { z: number; end: -1 | 0 | 1; pantograph: boolean }[] = [];
  // The body's doors sit in a 30 mm pocket and reach 10 mm past the top of the opening its series records.
  const inset = body ? 0.03 : 0, doorTop = body ? (body.doorTop ?? HEAD + 0.03) + 0.01 : HEAD;
  for (let c = 0; c < cars; c++) {
    if (only !== undefined && c !== only) continue;
    const zc = only !== undefined ? 0 : (c - (cars - 1) / 2) * CAR, L = CAR - 0.5;
    const end = only !== undefined ? 0 : carEnd(c, cars), doorsAt = doorOffsets(line, end), cab = end ? cabDepth(line) : 0;
    placed.push({ z: zc, end, pantograph: !end && c % 3 === 1 });
    kit.in(0, 0, zc, 0, () => {
      kit.box(steel, 0x7e878d, 0, FLOOR - 0.12, 0, 2.86, 0.2, L);
      if (skin) {
        kit.box(rubber, 0x23282c, 0, 0.62, 0, 2.3, 0.62, L - 6.5);
        for (const s of [-1, 1]) {
          kit.box(rubber, 0x2c3237, 0, 0.5, s * 6.9, 2.2, 0.4, 3.2);
          for (const a of [-1.05, 1.05]) for (const x of [-0.54, 0.54]) kit.put("cyl", steel, 0x70777c, x, 0.43, s * 6.9 + a, 0.86, 0.13, 0.86, 0, 0, Math.PI / 2);
        }
        kit.box(steel, 0x9da5aa, 0, TOP + 0.05, 0, 2.5, 0.16, L); kit.box(steel, 0x858d92, 0, TOP + 0.32, 0, 1.9, 0.36, express ? 8 : 5.2);
        if (c % 3 === 1) { kit.box(steel, 0x596066, 0, TOP + 0.75, 5.6, 0.07, 0.07, 2.2, 0, 0.62); kit.box(steel, 0x596066, 0, TOP + 1.42, 5.1, 1.7, 0.05, 0.12); kit.box(steel, 0x596066, 0, TOP + 0.95, 6.2, 0.07, 0.07, 1.5, 0, -0.75); }
      }
      kit.box(material("tile", { rough: 0.55, local: true }), 0x9b9a95, 0, FLOOR - 0.01, 0, 2.76, 0.03, L);
      // The ceiling, lights and grab rail of a car body stop at the wall behind its cab: the leaning face would cut through them.
      const room = body ? cab : 0, mid = -end * room / 2;
      kit.box(paint, 0xf2f2ee, 0, 3.42, mid, 2.7, 0.05, L - room);
      for (const s of [-1, 1]) {
        // A passenger in the doorway is directly under this diffuser. Keep it below the platform bloom threshold.
        kit.box(boards ? light : diffuser, 0xfff6e6, s * 0.62, 3.38, mid, 0.13, 0.05, L - 0.8 - room);
        if (skin) {
          kit.box(steel, st.body, s * 1.38, 3.45, 0, 0.22, 0.32, L, 0, 0, s * 0.42);
          kit.box(steel, st.body, s * H, 3.16, 0, 0.07, 0.42, L);
          if (!express) kit.box(paint, color, s * (H + 0.037), 3.12, 0, 0.012, 0.16, L);
          else { kit.box(paint, color, s * (H + 0.037), 1.86, 0, 0.012, 0.12, L); kit.box(paint, color, s * (H + 0.037), 3.2, 0, 0.012, 0.3, L); }
        }
        // The cab side of a series car that draws its own body here.
        if (skin && cab) kit.box(steel, st.body, s * H, (FLOOR + HEAD) / 2 - 0.1, end * (L - cab) / 2, 0.07, HEAD - FLOOR + 0.2, cab);
        // Body between doors, with its windows.
        const cuts = [-L / 2 + (end < 0 ? cab : 0), ...doorsAt.flatMap(d => [d - DOOR / 2, d + DOOR / 2]), L / 2 - (end > 0 ? cab : 0)];
        for (let i = 0; i < cuts.length; i += 2) {
          const a = cuts[i]!, b = cuts[i + 1]!, len = b - a, m = (a + b) / 2;
          if (len < 0.2) continue;
          if (skin) {
            kit.box(steel, st.body, s * H, (FLOOR + SILL) / 2 - 0.1, m, 0.07, SILL - FLOOR + 0.2, len);
            // The sliding panels stow inside solid pockets beside the opening, clear of the windows.
            if (len < 1) kit.box(steel, st.body, s * H, (SILL + HEAD) / 2, m, 0.07, HEAD - SILL, len); // Short blank panel at each end of an express car.
            else {
              const left = i === 0 ? 0.16 : DOOR / 2 + 0.02, right = i + 2 === cuts.length ? 0.16 : DOOR / 2 + 0.02;
              const span = len - left - right, centre = a + left + span / 2, y = (SILL + HEAD) / 2, h = HEAD - SILL - 0.14;
              kit.box(steel, st.body, s * H, y, a + left / 2, 0.07, HEAD - SILL, left);
              kit.box(steel, st.body, s * H, y, b - right / 2, 0.07, HEAD - SILL, right);
              for (const edge of [SILL + 0.035, HEAD - 0.035]) kit.box(steel, st.body, s * H, edge, centre, 0.07, 0.07, span);
              const panes = Math.max(1, Math.round(span / 1.45)), width = span / panes;
              for (let k = 0; k < panes; k++) {
                // Exterior only. Riders looking out still see the moving scenery through the glass.
                kit.sign(s * (H + 0.012), y, a + left + width * (k + 0.5), width, h, s * Math.PI / 2, `pane-${width.toFixed(2)}`, pane, { density: 160 });
                if (k) kit.box(rubber, 0x303941, s * H, y, a + left + k * width, 0.055, h, 0.036);
              }
              kit.box(glass(), 0x9fb2b8, s * H, y, centre, 0.02, h, span);
              if (!express) kit.box(paint, color, s * (H + 0.037), 1.82, m, 0.012, 0.09, len);
            }
          }
          if (len > 1.5) {
            kit.box(cloth, st.seat, s * 1.18, 1.52, m, 0.46, 0.14, len - 0.3); kit.box(cloth, st.seat, s * 1.39, 1.82, m, 0.1, 0.5, len - 0.3, 0, 0, -s * 0.1);
            kit.box(steel, 0xb4babd, s * 1.24, 1.28, m, 0.28, 0.3, len - 0.4);
            for (const e of [a + 0.08, b - 0.08]) {
              kit.box(paint, 0xe9e7e0, s * 1.2, 1.88, e, 0.48, 0.95, 0.04); kit.rod(steel, 0xd8dcde, s * 0.94, 2.28, e, 0.017, 2.24);
            }
            kit.box(steel, 0xc9ced1, s * 1.2, 2.94, m, 0.36, 0.03, len - 0.2);
            for (let k = 0; k < Math.floor(len / 0.42); k++) {
              const z = a + 0.35 + k * 0.42;
              kit.box(rubber, 0x2f3437, s * 0.8, 2.86, z, 0.02, 0.32, 0.03); kit.box(rubber, 0xdfe0db, s * 0.8, 2.66, z, 0.03, 0.11, 0.13);
            }
          }
        }
        kit.rod(steel, 0xd8dcde, s * 0.8, 3.02, mid, 0.016, L - 1 - room, Math.PI / 2);
        for (const d of doorsAt) {
          for (const k of [-1, 1]) {
            const slide = s === near ? k * DOOR / 2 : 0, z = zc + d + k * DOOR / 4;
            list.push({ x: s * (H - inset), y: (FLOOR + doorTop) / 2, z, w: 0.04, h: doorTop - FLOOR, d: DOOR / 2, slide, color: body?.door ?? st.body });
            // The line colour crosses the doors of this body.
            if (body?.band) bands.push({ x: s * (H - inset + 0.022), y: (body.band[0] + body.band[1]) / 2, z, w: 0.004, h: body.band[1] - body.band[0], d: DOOR / 2, slide, color: body.livery.band ?? color });
            if (skin) kit.box(rubber, 0x3c4549, s * H, (FLOOR + HEAD) / 2, d + k * (DOOR / 2 + 0.016), 0.085, HEAD - FLOOR, 0.032);
          }
          kit.box(steel, 0xc7cbcc, s * 1.45, FLOOR - 0.02, d, 0.2, 0.04, DOOR);
          kit.box(paint, 0xffbd16, s * 1.4, FLOOR + 0.003, d, 0.055, 0.006, DOOR);
          kit.box(paint, 0xf0efe9, s * 1.32, 3.12, d, 0.14, 0.3, 1.5);
          kit.sign(s * 1.24, 3.12, d - 0.34, 0.48, 0.27, -s * Math.PI / 2, boards ? "lcd-main" : `lcd-${line}`, boards ?? lcd(l.color, "つぎは　" + (t.ja.split("・")[0] ?? ""), ["新宿", "", "", "", ""], 0), { density: 420 });
          kit.sign(s * 1.24, 3.12, d + 0.34, 0.48, 0.27, -s * Math.PI / 2, `ad-${(c * 4 + d) & 7}`, advert((c * 4 + d) & 7), { density: 260 });
        }
      }
      for (const e of [-1, 1]) {
        const front = (e < 0 && c === 0) || (e > 0 && c === cars - 1);
        if (!front || only !== undefined) {
          if (skin) {
            for (const s of [-1, 1]) kit.box(steel, st.body, s * 0.98, 2.3, e * L / 2, 0.96, 2.4, 0.08);
            kit.box(steel, st.body, 0, 3.3, e * L / 2, 1, 0.42, 0.08);
          }
          kit.box(rubber, 0x34393d, 0, 1.12, e * (L / 2 + 0.12), 1, 0.05, 0.3);
          // A car body brings its own bellows.
          if (!body) for (const s of [-1, 1]) kit.box(rubber, 0x2b3034, s * 0.55, 2.15, e * (L / 2 + 0.12), 0.07, 2.1, 0.28);
        } else if (body) {
          // The wall behind the cab, and the destination in the body's own display.
          kit.box(paint, 0xe9e7e0, 0, (FLOOR + 3.42) / 2, e * (L / 2 - cab), 2.8, 3.42 - FLOOR, 0.06);
          const d = body.display;
          if (d) kit.sign(0, d.y, e * d.z, d.w, d.h, e > 0 ? 0 : Math.PI, `dest-${line}-${t.ja}`, destination(t), { density: 240 });
        } else {
          if (cab) kit.box(paint, 0xe9e7e0, 0, (FLOOR + 3.42) / 2, e * (L / 2 - cab), 2.8, 3.42 - FLOOR, 0.06);
          const z = e * (L / 2 + 0.12);
          kit.box(paint, st.front, 0, 2.3, z, 2.94, 2.72, 0.3); kit.box(paint, st.mask, 0, 2.62, z + e * 0.13, 2.62, 1.75, 0.1);
          kit.box(steel, 0x4b545b, 0, 1.02, z, 2.8, 0.5, 0.36); kit.box(rubber, 0x20262a, 0, 0.55, z + e * 0.1, 1.2, 0.4, 0.4);
          for (const s of [-1, 1]) { kit.box(light, 0xf4fbff, s * 1.02, 1.62, z + e * 0.19, 0.34, 0.13, 0.04); kit.box(material("plain", { emit: 1.6, local: true }), 0xff2a1c, s * 1.02, 1.42, z + e * 0.19, 0.3, 0.06, 0.03); kit.box(paint, st.front, s * 1.4, 2.5, z + e * 0.12, 0.12, 2.1, 0.12); }
          kit.box(glass(), 0x90a6b2, 0, 2.55, z + e * 0.2, 2.42, 1.05, 0.02);
          kit.sign(0, 3.3, z + e * 0.2, 2.1, 0.32, e > 0 ? 0 : Math.PI, `dest-${line}-${t.ja}`, destination(t), { density: 240 });
        }
      }
    });
  }
  const group = kit.build();
  body?.add(group, placed);
  for (const [part, leaf] of [[bands, "band"], [list, "car"]] as const) {
    if (!part.length) continue;
    const mesh = leaves(part, doorMaterial(open, leaf)); mesh.userData.leaf = leaf; group.add(mesh);
  }
  return { group, open };
}

/** Half-height platform screens on the Yamanote faces; the leaves share the train's opening. */
export function platformScreens(t: Track, open: { value: number }): THREE.Group {
  const kit = new Kit(`screens-${t.no}`), edge = t.u - t.side * 1.95, list: Leaf[] = [], body = material("plain", { rough: 0.35, local: true });
  let from = t.wc - 111;
  for (const d of carCentres(t).flatMap((c, i, all) => doorOffsets(t.line, carEnd(i, all.length)).map(k => c + k))) {
    const a = from, b = d - 0.95, m = (a + b) / 2;
    kit.box(body, 0xe8ebec, edge, Y.platform + 0.62, m, 0.24, 1.24, b - a); kit.box(body, 0x9acd32, edge, Y.platform + 1.17, m, 0.25, 0.08, b - a); kit.box(steel, 0x6c757b, edge, Y.platform + 0.08, m, 0.26, 0.16, b - a);
    for (const k of [-1, 1]) list.push({ x: edge, y: Y.platform + 0.66, z: d + k * 0.475, w: 0.05, h: 1.1, d: 0.95, slide: k * 0.95, color: 0xc7d3d6 }, { x: edge, y: Y.platform + 1.2, z: d + k * 0.475, w: 0.07, h: 0.05, d: 0.95, slide: k * 0.95, color: 0x4a5257 });
    from = d + 0.95;
  }
  kit.box(body, 0xe8ebec, edge, Y.platform + 0.62, (from + t.wc + 111) / 2, 0.24, 1.24, t.wc + 111 - from);
  const g = kit.build(); g.add(leaves(list, doorMaterial(open, "plain")));
  return g;
}

const EASE = 15, STAY = 26, AWAY = 26, CYCLE = EASE * 2 + STAY + AWAY, FAR = 560;
/** Runs every track on its own beat; `hold` keeps a boarded train from leaving on schedule. */
export class Traffic {
  readonly group = new THREE.Group();
  readonly trains = new Map<number, Consist>();
  private readonly phase = new Map<number, number>();
  held: Track | null = null;
  arrived: (t: Track) => void = () => {};
  closing: (t: Track) => void = () => {};
  constructor(count = 16) {
    this.group.position.set(S.x, 0, S.z); this.group.rotation.y = S.angle; this.group.name = "traffic";
    const shapes = new Map<string, Consist>();
    TRACKS.forEach((t, i) => {
      if (i >= count && !t.dest) return;
      const key = `${t.line}${t.side}${t.ja}`;
      let c = shapes.get(key);
      if (!c) shapes.set(key, (c = buildTrain(t.line, t)));
      else {
        // Same livery, own doors.
        const open = { value: 0 }, group = c.group.clone();
        for (const o of group.children) if (o.userData.leaf) (o as THREE.InstancedMesh).material = doorMaterial(open, o.userData.leaf as LeafSkin);
        c = { group, open };
      }
      c.group.position.x = t.u; this.group.add(c.group); this.trains.set(t.no, c);
      this.phase.set(t.no, t.dest ? EASE + (i % 3) * 5 : (i * 23) % CYCLE);
      if (t.line === "yamanote") this.group.add(platformScreens(t, c.open));
    });
    this.group.traverse(o => { if (o instanceof THREE.InstancedMesh) o.matrixAutoUpdate = true; });
  }
  update(dt: number) {
    for (const t of TRACKS) {
      const c = this.trains.get(t.no);
      if (!c) continue;
      if (this.held === t) continue;
      const before = this.phase.get(t.no)!, p = (before + dt) % CYCLE; this.phase.set(t.no, p);
      // In, stand, out, away. Trains come from behind their direction of travel.
      const x = p < EASE ? -((1 - p / EASE) ** 2) * FAR : p < EASE + STAY ? 0 : p < 2 * EASE + STAY ? ((p - EASE - STAY) / EASE) ** 2 * FAR : NaN;
      const s = t.state; s.visible = !Number.isNaN(x); s.offset = s.visible ? x * t.dir : 0;
      const o = p < EASE + 1 ? 0 : Math.min(1, (p - EASE - 1) / 1.4) * Math.min(1, Math.max(0, (EASE + STAY - 1.6 - p) / 1.2));
      if (before < EASE && p >= EASE) this.arrived(t);
      if (before < EASE + STAY - 4 && p >= EASE + STAY - 4) this.closing(t);
      s.doors = o; s.open = o > 0.7; c.open.value = o;
      c.group.visible = s.visible; c.group.position.z = t.wc + s.offset;
    }
  }
  /** Seconds until this track's doors open; 0 while open. */
  wait(t: Track) { const p = this.phase.get(t.no)!; return t.state.open ? 0 : p < EASE + 2 ? EASE + 2 - p : CYCLE - p + EASE + 2; }
  door(t: Track, k: number) { t.state.doors = k; t.state.open = k > 0.7; const c = this.trains.get(t.no)!; c.open.value = k; }
  release(t: Track) { this.held = null; this.phase.set(t.no, 2 * EASE + STAY); this.door(t, 0); }
  stand(t: Track) { this.phase.set(t.no, EASE + 3); this.held = null; this.update(0); }
}
export type { G };
