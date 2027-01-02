// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** JR Shinjuku: eight islands, the B1 halls, the south concourse. Layout from plan.ts; finishes and fittings are illustrative. */
import * as THREE from "three";
import { Kit, clock, dispose, glass, lamp, material, text, type Draw, type G, type SignOptions } from "./kit.ts";
import { B1, B1_GATES, redGateLamp, B1_SIDES, BAY, BELT, COLUMNS, EXITS, EXIT_W, FLIGHTS, GATES, HALF, HALL, ISLANDS, LINES, LOBBY, NEIGHBOURS, PASS, S, SOUTH, SOUTH_FRONT, SOUTH_ISLANDS, SOUTH_OPEN, SOUTH_PLATFORM_START, SOUTH_TRACKS, platformColumns, platformStops, southFlight, southTracks, southTurn, type SouthPlace, type SouthTrack, type SouthTrain, EXPLORER_SOUTH, GRAND_SOUTH, STAIR, WELL, Y, type AreaId } from "./plan.ts";
import { parkedTrain } from "../../../../stations/shared/yamanote/train.ts";
import { release } from "../../../../stations/shared/yamanote/kit.ts";
import { advert, platformScreens, standingRapid, standingYamanote } from "./trains.ts";

const A = S.angle;
const M = {
  steel: material("metal", { metal: 0.8, rough: 0.36 }), dark: material("plain", { rough: 0.5 }), paint: material("plain", { rough: 0.55 }), rough: material("plain", { rough: 0.92 }),
  tile: material("tile", { rough: 0.3, angle: A }), granite: material("granite", { rough: 0.45, angle: A }), marble: material("marble", { rough: 0.16, angle: A }), asphalt: material("asphalt", { rough: 0.85, angle: A }),
  wall: material("whitetile", { rough: 0.24 }), panel: material("panel", { rough: 0.35, metal: 0.1 }), ceil: material("ceiling", { rough: 0.85, angle: A }), louver: material("louver", { rough: 0.6, angle: A }), wood: material("wood", { rough: 0.5 }),
  brick: material("brick", { rough: 0.8 }), ballast: material("ballast", { rough: 0.95 }),
};
const L = lamp(2.6), warm = lamp(1.9), soft = lamp(1.25);
const INK = "#20262b", EXIT = "#ffd400";

/** `arrow: "back"` draws a U-turn. */
export const jr = (rows: { ja: string; en: string; tag?: string; color?: string; exit?: boolean; arrow?: string }[]): Draw => (g, w, h) => {
  g.fillStyle = INK; g.fillRect(0, 0, w, h);
  const cw = w / rows.length;
  rows.forEach((r, i) => {
    const x = cw * i, pad = h * 0.14;
    if (r.exit) { g.fillStyle = EXIT; g.fillRect(x, 0, cw, h); }
    const ink = r.exit ? "#14181b" : "#fff";
    let at = x + pad;
    if (r.arrow === "back") {
      const c = at + h * 0.3, q = h * 0.16;
      g.strokeStyle = g.fillStyle = ink; g.lineWidth = h * 0.09;
      g.beginPath(); g.moveTo(c + q, h * 0.82); g.lineTo(c + q, h * 0.36); g.arc(c, h * 0.36, q, 0, Math.PI, true); g.lineTo(c - q, h * 0.6); g.stroke();
      g.beginPath(); g.moveTo(c - q * 2, h * 0.56); g.lineTo(c, h * 0.56); g.lineTo(c - q, h * 0.84); g.fill(); at += h * 0.72;
    } else if (r.arrow) { text(g, r.arrow, at + h * 0.3, h * 0.52, h * 0.66, ink, { align: "center", weight: 800 }); at += h * 0.72; }
    if (r.tag) {
      g.fillStyle = r.color ?? "#fff"; g.beginPath(); g.roundRect(at, h * 0.16, h * 0.68, h * 0.68, h * 0.1); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.roundRect(at + h * 0.07, h * 0.23, h * 0.54, h * 0.54, h * 0.05); g.fill();
      text(g, r.tag, at + h * 0.34, h * 0.51, h * (r.tag.length > 2 ? 0.26 : 0.4), INK, { align: "center", weight: 800, max: h * 0.5 }); at += h * 0.82;
    }
    text(g, r.ja, at, h * 0.38, h * 0.38, ink, { max: x + cw - at - pad, weight: 700 }); text(g, r.en, at, h * 0.76, h * 0.19, ink, { max: x + cw - at - pad, weight: 500 });
  });
};
/** Station name board. */
const nameBoard = (prev: string, next: string, code: string, color: string): Draw => (g, w, h) => {
  g.fillStyle = "#f8f8f4"; g.fillRect(0, 0, w, h); g.fillStyle = color; g.fillRect(0, h * 0.66, w, h * 0.13);
  g.fillStyle = "#24292d"; g.fillRect(w * 0.43, h * 0.66, w * 0.14, h * 0.13);
  if (code) { g.strokeStyle = color; g.lineWidth = 13; g.strokeRect(w * 0.11, h * 0.14, h * 0.34, h * 0.36); text(g, code, w * 0.11 + h * 0.17, h * 0.25, h * 0.12, "#111", { align: "center", weight: 800 }); text(g, "SJK", w * 0.11 + h * 0.17, h * 0.4, h * 0.1, "#111", { align: "center", weight: 800 }); }
  text(g, "新宿", w / 2, h * 0.25, h * 0.33, "#14181b", { align: "center", weight: 800 }); text(g, "しんじゅく", w / 2, h * 0.5, h * 0.1, "#14181b", { align: "center" }); text(g, "Shinjuku", w / 2, h * 0.605, h * 0.08, "#14181b", { align: "center" });
  text(g, "◀ " + prev, w * 0.04, h * 0.9, h * 0.1, "#14181b"); text(g, next + " ▶", w * 0.96, h * 0.9, h * 0.1, "#14181b", { align: "right" });
};
export interface Board { mesh: THREE.Mesh; draw(rows: { no: number; line: string; color: string; ja: string; wait: string }[]): void }
/** Live departure board. */
export function ledBoard(w: number, h: number): Board {
  const canvas = document.createElement("canvas"); canvas.width = 1024; canvas.height = Math.round((1024 * h) / w);
  const g = canvas.getContext("2d")!, map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map }));
  let last = "";
  return { mesh, draw(rows) {
    const key = JSON.stringify(rows); if (key === last) return; last = key;
    g.fillStyle = "#06080a"; g.fillRect(0, 0, canvas.width, canvas.height);
    const rh = canvas.height / rows.length;
    rows.forEach((r, i) => {
      const y = rh * (i + 0.5);
      g.fillStyle = r.color; g.fillRect(0, rh * i + 5, 12, rh - 10);
      text(g, String(r.no), 66, y, rh * 0.62, "#fff", { align: "center" }); text(g, r.line, 120, y, rh * 0.44, "#ffb347", { max: 330 });
      text(g, r.ja, 470, y, rh * 0.44, "#ffe9b0", { max: 350 }); text(g, r.wait, 1000, y, rh * 0.46, "#7dff9a", { align: "right", max: 170 });
    });
    map.needsUpdate = true;
  } };
}

const shop = (name: string, sub: string, bg: string, ink: string): Draw => (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h); text(g, name, w / 2, h * 0.44, h * 0.5, ink, { align: "center", weight: 700, max: w * 0.9 }); text(g, sub, w / 2, h * 0.83, h * 0.17, ink, { align: "center", max: w * 0.8 });
};
const poster = (i: number): Draw => (g, w, h) => {
  const hue = (i * 67 + 20) % 360, grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, `hsl(${hue} 55% 72%)`); grad.addColorStop(0.62, `hsl(${hue + 30} 60% 48%)`); grad.addColorStop(1, `hsl(${hue + 50} 45% 22%)`);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 5; k++) { g.fillStyle = `hsl(${hue + k * 9} 42% ${56 - k * 9}%)`; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 40) g.lineTo(x, h * (0.5 + k * 0.09) - Math.sin(x * 0.006 + k * 2.1 + i) * h * 0.07 - Math.sin(x * 0.015 + i * k) * h * 0.02); g.lineTo(w, h); g.fill(); }
  g.fillStyle = "#fff8e2"; g.beginPath(); g.arc(w * 0.7, h * 0.25, w * 0.11, 0, 7); g.fill();
  const copy = ["雪の山へ", "港町、夕暮れ", "ひとり旅", "森と珈琲", "夜行の窓", "春を待つ"][i % 6]!;
  [...copy].forEach((c, k) => text(g, c, w * 0.17, h * 0.13 + k * w * 0.135, w * 0.125, "#fff", { align: "center", weight: 700 }));
  text(g, "GTEki TRAVEL", w * 0.95, h * 0.95, w * 0.05, "#fff", { align: "right" });
};

export function vending(k: Kit, x: number, y: number, z: number, ry: number, i: number) {
  k.in(x, y, z, ry, () => {
    const c = [0xd8dcdc, 0xb02a2a, 0x24507e, 0xe9e6dc][i % 4]!;
    // Cabinet body with a recessed plinth, cap and service panels on the sides and back.
    k.box(M.paint, c, 0, 0.96, 0, 1, 1.68, 0.7); k.box(M.dark, 0x1c2124, 0, 0.06, 0, 0.94, 0.12, 0.64); k.box(M.dark, 0x262d31, 0, 1.82, 0, 1, 0.04, 0.7);
    // Delivery slot on the left; coin, note and card panel on the right.
    k.box(M.paint, 0x8a9296, -0.14, 0.34, 0.354, 0.58, 0.26, 0.012); k.box(M.dark, 0x07090a, -0.14, 0.33, 0.36, 0.5, 0.17, 0.012); k.box(M.paint, 0x99a2a6, -0.14, 0.445, 0.366, 0.52, 0.035, 0.008);
    k.box(M.paint, 0xaeb6ba, 0.31, 0.495, 0.354, 0.28, 0.55, 0.012);
    k.box(M.dark, 0x14181b, 0.31, 0.7, 0.362, 0.035, 0.1, 0.01); k.box(M.dark, 0x14181b, 0.31, 0.6, 0.362, 0.15, 0.025, 0.01);
    k.box(M.dark, 0x20262b, 0.31, 0.47, 0.362, 0.17, 0.1, 0.012); k.box(M.paint, 0x46c96b, 0.36, 0.5, 0.37, 0.035, 0.02, 0.008); k.box(M.dark, 0x14181b, 0.31, 0.32, 0.362, 0.13, 0.07, 0.01);
    for (const s of [-1, 1]) {
      k.box(M.paint, 0x3f474c, s * 0.504, 0.98, 0, 0.012, 1.26, 0.5);
      for (let q = 0; q < 3; q++) k.box(M.dark, 0x15191c, s * 0.508, 0.3 + q * 0.055, 0, 0.012, 0.025, 0.34);
    }
    k.box(M.paint, 0x737c80, 0, 0.96, -0.352, 0.88, 1.5, 0.012);
    for (const y of [0.34, 0.4]) k.box(M.dark, 0x15191c, 0, y, -0.36, 0.62, 0.025, 0.012);
    k.sign(0, 1.28, 0.356, 0.88, 0.96, 0, `vend-${i % 4}`, (g, w, h) => {
      g.fillStyle = "#f4f8fa"; g.fillRect(0, 0, w, h); g.strokeStyle = "#9aa4a9"; g.lineWidth = 16; g.strokeRect(8, 8, w - 16, h - 16);
      const pitch = (h - 50) / 3;
      for (let r = 0; r < 3; r++) for (let q = 0; q < 8; q++) {
        const px = 36 + q * 119, py = 25 + r * pitch, pw = 80, hue = (q * 53 + r * 97 + i * 40 + 190) % 360;
        g.fillStyle = "#d7dde0"; g.fillRect(px + 26, py + 24, 28, 18);
        g.fillStyle = `hsl(${hue} 58% ${42 + ((q * 7) % 3) * 12}%)`; g.beginPath(); g.roundRect(px, py + 42, pw, 150, 22); g.fill();
        g.fillStyle = "#fbfbf7"; g.fillRect(px + 8, py + 86, pw - 16, 58); g.fillStyle = `hsl(${hue} 70% 46%)`; g.fillRect(px + 18, py + 102, pw - 36, 26);
        g.fillStyle = "rgba(255,255,255,.45)"; g.fillRect(px + 9, py + 50, 10, 128);
        g.fillStyle = "#cfd8dc"; g.fillRect(18, py + 208, w - 36, 8);
        g.fillStyle = "#11181c"; g.beginPath(); g.roundRect(px + 2, py + 228, pw - 4, 52, 12); g.fill();
        g.fillStyle = q % 3 ? "#2f8ee0" : "#e04a2f"; g.beginPath(); g.roundRect(px + 8, py + 235, pw - 16, 38, 9); g.fill();
        g.fillStyle = "#ffe9a8"; g.beginPath(); g.arc(px + pw / 2, py + 254, 9, 0, 7); g.fill();
      }
    }, { density: 300, lit: 1.25 });
  });
}
export function bench(k: Kit, x: number, y: number, z: number, ry: number, n = 4) {
  k.in(x, y, z, ry, () => {
    k.box(M.steel, 0x6b747a, 0, 0.38, 0, n * 0.52, 0.05, 0.08);
    for (let i = 0; i < n; i++) { const u = (i - (n - 1) / 2) * 0.52; k.box(M.paint, 0x3f6f8d, u, 0.44, 0, 0.46, 0.05, 0.42); k.box(M.paint, 0x3f6f8d, u, 0.7, -0.2, 0.46, 0.4, 0.05, 0, -0.18); }
    for (const s of [-1, 1]) k.box(M.steel, 0x6b747a, s * (n * 0.52) / 2.6, 0.19, 0, 0.06, 0.38, 0.4);
  });
}
/** Ceiling-hung sign with its rods. */
export function hang(k: Kit, x: number, y: number, z: number, w: number, h: number, ry: number, key: string, draw: Draw, ceil: number, back?: { key: string; draw: Draw }, o?: SignOptions) {
  k.in(x, y, z, ry, () => {
    k.box(M.dark, 0x171c20, 0, 0, 0, w + 0.08, h + 0.08, 0.14);
    k.sign(0, 0, 0.074, w, h, 0, key, draw, o); k.sign(0, 0, -0.074, w, h, Math.PI, back?.key ?? key, back?.draw ?? draw, o);
    for (const s of [-1, 1]) k.rod(M.steel, 0x596168, s * w * 0.38, (ceil - y + h / 2) / 2, 0, 0.018, ceil - y - h / 2);
  });
}

const stepItems: { p: THREE.Vector3; d: THREE.Vector3; phase: number; len: number; ry: number }[] = [];
/** A straight flight in the current frame, climbing along +z from (y0) to (y1), or falling when y1 < y0. */
export function flight(k: Kit, u: number, w0: number, w1: number, y0: number, y1: number, belt: 1 | -1, world: (u: number, y: number, w: number) => THREE.Vector3, ry: number, wide: readonly [number, number] = STAIR, belts: readonly { at: readonly [number, number]; dir: 1 | -1 }[] = [{ at: BELT, dir: belt }]) {
  const n = Math.round(Math.abs(y1 - y0) / 0.165), run = (w1 - w0) / n, rise = (y1 - y0) / n, sw = wide[1] - wide[0], sc = u + (wide[0] + wide[1]) / 2, pitch = Math.atan2(y1 - y0, w1 - w0), len = Math.hypot(w1 - w0, y1 - y0), my = (y0 + y1) / 2, mw = (w0 + w1) / 2;
  const th = Math.abs(pitch), bend = 0.3 * Math.tan(th / 2), LEVEL = 0.55, LOOP_R = 0.3475, LOOP_C = 0.93 - LOOP_R, BASE_H = 0.2;
  if (sw > 0.1) for (let i = 0; i < n; i++) {
    const y = rise > 0 ? y0 + rise * (i + 1) : y0 + rise * i, z = w0 + run * (i + 0.5);
    k.box(M.granite, 0xa9a7a0, sc, y - 0.14, z, sw, 0.28, run + 0.015); k.box(M.paint, 0xe3b51f, sc, y + 0.003, z - Math.sign(rise) * (run / 2 - 0.03), sw, 0.008, 0.05);
  }
  if (sw > 0.1) k.box(M.paint, 0x7d8387, sc, my - 0.42, mw, sw, 0.1, len, 0, -pitch);
  if (sw > 0.1) for (const x of [u + wide[0] + 0.07, u + wide[1] - 0.07]) { k.box(M.steel, 0xcfd4d6, x, my + 0.86, mw, 0.045, 0.045, len, 0, -pitch); k.box(M.steel, 0xcfd4d6, x, my + 0.62, mw, 0.035, 0.035, len, 0, -pitch); }
  for (const b of belts) {
    const bc = u + (b.at[0] + b.at[1]) / 2, bw = b.at[1] - b.at[0];
    k.box(M.steel, 0x3a4146, bc, my - 0.36, mw, bw + 0.36, 0.34, len, 0, -pitch);
    for (const s of [-1, 1]) {
      const x = bc + s * (bw / 2 + 0.1);
      k.box(M.steel, 0xb9bfc2, x, my + 0.06, mw, 0.18, 0.24, len + 0.3, 0, -pitch); k.box(glass(), 0xbfd4d8, x, my + 0.52, mw, 0.02, 0.72, len, 0, -pitch); k.box(M.rough, 0x15181a, x, my + 0.93, mw, 0.09, 0.07, len - 2 * bend + 0.03, 0, -pitch);
      // Newel: the rail bends out of the slope into a level run of 0.55 m, turns round a 0.35 m loop and returns into a low stainless plinth; glass fills the middle.
      for (const [w, y, o] of [[w0, y0, -1], [w1, y1, 1]] as const) {
        const σ = Math.sign(o * pitch);
        for (let i = 0; i < 2; i++) { const b = th * (1 - (i + 0.5) / 2); k.box(M.rough, 0x15181a, x, y + 0.93 - σ * 0.3 * (1 - Math.cos(b)), w + o * (bend - 0.3 * Math.sin(b)), 0.09, 0.07, 2 * 0.3 * Math.sin(th / 4) + 0.02, 0, -o * σ * b); }
        k.box(M.rough, 0x15181a, x, y + 0.93, w + o * (bend + LEVEL) / 2, 0.09, 0.07, LEVEL - bend + 0.02, 0, 0);
        k.box(M.rough, 0x15181a, x, y + BASE_H + 0.035, w + o * (LEVEL - 0.01) / 2, 0.09, 0.07, LEVEL + 0.03, 0, 0);
        for (let i = 0; i < 6; i++) { const a = Math.PI / 2 - (i + 0.5) * Math.PI / 6; k.box(M.rough, 0x15181a, x, y + LOOP_C + LOOP_R * Math.sin(a), w + o * (LEVEL + LOOP_R * Math.cos(a)), 0.09, 0.07, 2 * LOOP_R * Math.sin(Math.PI / 12) + 0.006, 0, o * (Math.PI / 2 - a)); }
        k.box(glass(), 0xbfd4d8, x, y + 0.5325, w + o * (LEVEL + 0.13) / 2, 0.02, 0.725, LEVEL + 0.17);
        k.box(M.steel, 0xc8cdd0, x, y + 0.06, w + o * (LEVEL + LOOP_R - 0.15) / 2, 0.1, 0.12, LEVEL + LOOP_R + 0.05);
        k.box(M.steel, 0xc8cdd0, x, y + 0.16, w + o * (LEVEL + LOOP_R - 0.23) / 2, 0.1, 0.08, LEVEL + LOOP_R - 0.03);
        k.box(M.steel, 0xc8cdd0, x, y + 0.1476, w + o * (LEVEL + LOOP_R - 0.1024), 0.1, 0.035, 0.115, 0, o * Math.PI / 4);
      }
      k.box(L, 0xdff2e4, x - s * 0.1, my - 0.03, mw, 0.012, 0.03, len, 0, -pitch);
    }
    for (const [w, y, o] of [[w0, y0, -1], [w1, y1, 1]] as const) k.box(M.steel, 0xaeb5b9, bc, y + 0.006, w + o * 0.5, bw, 0.012, 1);
    const a = world(bc, y0 - 0.02, w0), z = world(bc, y1 - 0.02, w1), d = z.clone().sub(a), m = Math.round(len / 0.45);
    if (b.dir < 0) { a.copy(z); d.negate(); }
    for (let i = 0; i < m; i++) stepItems.push({ p: a, d, phase: i / m, len: bw, ry });
  }
}
/** Every escalator step in one draw, moved on the GPU. */
export function movingSteps(speed = 0.62): THREE.InstancedMesh {
  const g = new THREE.BoxGeometry(1, 0.34, 0.42), n = stepItems.length, start = new Float32Array(n * 3), dir = new Float32Array(n * 3), phase = new Float32Array(n * 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0x6f777c, metalness: 0.7, roughness: 0.45 }), mesh = new THREE.InstancedMesh(g, mat, n), t = new THREE.Object3D();
  stepItems.forEach((s, i) => { s.p.toArray(start, i * 3); s.d.toArray(dir, i * 3); phase[i * 2] = s.phase; phase[i * 2 + 1] = speed / s.d.length(); t.position.set(0, -0.15, 0); t.rotation.y = s.ry; t.scale.set(s.len, 1, 1); t.updateMatrix(); mesh.setMatrixAt(i, t.matrix); });
  stepItems.length = 0;
  g.setAttribute("aStart", new THREE.InstancedBufferAttribute(start, 3)); g.setAttribute("aDir", new THREE.InstancedBufferAttribute(dir, 3)); g.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phase, 2));
  mat.onBeforeCompile = s => {
    s.uniforms.uT = clock;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aStart;attribute vec3 aDir;attribute vec2 aPhase;uniform float uT;varying float vL;")
      .replace("#include <project_vertex>", `float k=fract(aPhase.x+uT*aPhase.y);vL=position.x*1.;vec4 q=instanceMatrix*vec4(transformed,1.);q.xyz+=aStart+aDir*k;vec4 mvPosition=modelViewMatrix*q;gl_Position=projectionMatrix*mvPosition;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vL;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb*=.55+.45*step(.35,fract(vL*42.));if(abs(vL)>.46)diffuseColor.rgb=vec3(.85,.62,.06);");
  };
  mesh.frustumCulled = false; mesh.userData.noAO = true; mesh.name = "escalator-steps";
  return mesh;
}

/** One platform between its two tracks. `transfer` stops it at the south stairs, for the Explorer's hall. */
function platform(k: Kit, i: number, transfer = false) {
  const track = (u: number, a: number, b: number) => {
    for (const s of [-1, 1]) { k.span(M.steel, 0x8c8a86, u + s * 0.5335 - 0.035, u + s * 0.5335 + 0.035, -0.1, 0.03, a, b); k.span(M.rough, 0x5b4636, u + s * 0.5335 - 0.07, u + s * 0.5335 + 0.07, -0.12, -0.09, a, b); }
    for (let w = a; w < b; w += 0.75) k.box(M.rough, 0x716d66, u, -0.19, w, 2.3, 0.16, 0.24);
  };
  const s = ISLANDS[i]!;
  const south = i > 4;
  for (const side of [-1, 1]) track(s.u + side * 5.9, south ? 60 : -330, 345);
  const own = FLIGHTS.filter(f => f.island === i), top = Y.platform, floor = south ? 0x8f908c : 0xa8a69e;
  const piece = (u0: number, u1: number, w0: number, w1: number) => k.span(M.tile, floor, s.u + u0, s.u + u1, 0.62, top, w0, w1);
  piece(-HALF + 0.35, WELL[0], s.w0, s.w1); piece(WELL[1], HALF - 0.35, s.w0, s.w1);
  let at: number = s.w0;
  for (const f of [...own].sort((a, b) => a.open[0] - b.open[0])) { piece(WELL[0], WELL[1], at, f.open[0]); at = f.open[1]; }
  piece(WELL[0], WELL[1], at, s.w1);
  for (const e of [-1, 1]) {
    const x = s.u + e * HALF;
    k.span(M.granite, 0xc9c6bd, Math.min(x, x - e * 0.35), Math.max(x, x - e * 0.35), 0.72, top + 0.004, s.w0, s.w1); k.span(M.rough, 0x4a4d4f, Math.min(x - e * 0.5, x - e * 0.9), Math.max(x - e * 0.5, x - e * 0.9), -0.3, 0.72, s.w0, s.w1);
    k.span(M.paint, 0xe9b800, x - e * 1.1 - 0.15, x - e * 1.1 + 0.15, top, top + 0.012, s.w0, s.w1); k.span(M.paint, 0xf4f2ea, x - e * 0.5 - 0.04, x - e * 0.5 + 0.04, top, top + 0.008, s.w0, s.w1);
    for (let w = s.w0 + 0.15; w < s.w1; w += 0.3) k.box(M.paint, 0xf6cf3a, x - e * 1.1, top + 0.016, w, 0.2, 0.01, 0.2);
  }
  const [west, east] = s.faces, lw = LINES[west.line], le = LINES[east.line];
  // Roof: a steel butterfly canopy where the model has one, the building's underside for tracks 1–6.
  const r0 = s.roof ? s.roof[0]! : s.w0, r1 = transfer ? SOUTH.w0 : s.roof ? s.roof[1]! : s.w1, H = s.roof ? 5.05 : 5.6;
  if (s.roof) {
    for (const e of [-1, 1]) {
      // Keep the two stairwells open through both skins of the canopy.
      const end = transfer ? own.find(f => f.y1 === Y.south)!.w0 : r1;
      k.box(M.paint, 0xd7dad6, s.u + e * 2.85, H, (r0 + end) / 2, 5.8, 0.1, end - r0, 0, 0, e * 0.06);
      k.box(M.louver, 0x8e8f8b, s.u + e * 2.85, H - 0.09, (r0 + end) / 2, 5.7, 0.04, end - r0, 0, 0, e * 0.06);
      if (transfer) k.box(M.paint, 0xd7dad6, s.u + e * 4.05, H, (end + r1) / 2, 3.4, .1, r1-end, 0, 0, e*.06);
      k.box(M.steel, 0x5e686e, s.u + e * 5.72, H + 0.2, (r0 + r1) / 2, 0.14, 0.42, r1 - r0);
    }
    for (let w = r0 + 5; w < r1; w += 5) if (!own.some(f => w > f.open[0] - 1 && w < f.open[1] + 1)) for (const e of [-1, 1]) k.box(M.paint, 0x5c7a80, s.u + e * 2.8, H - 0.26, w, 5.6, 0.22, 0.14, 0, 0, e * 0.06);
  } else {
    k.span(M.rough, 0x8b8d8c, s.u - 8, s.u + 8, H + 0.1, H + 0.5, 100, 345);
    for (let w = r0 + 6; w < r1; w += 6) k.span(M.rough, 0x77797a, s.u - 8, s.u + 8, H - 0.35, H + 0.1, w - 0.25, w + 0.25);
    for (const e of [-1.2, -0.9, 0.9, 1.15]) k.rod(M.steel, e > 1 ? 0xb1473d : 0x9da3a6, s.u + e, H - 0.55, (r0 + r1) / 2, 0.07, r1 - r0, Math.PI / 2);
  }
  for (const w of platformColumns(i, r0, r1)) {
    k.box(M.steel, s.roof ? 0x5c7a80 : 0xa5a7a5, s.u, (top + H) / 2, w, s.roof ? 0.34 : 0.8, H - top, s.roof ? 0.34 : 0.8); k.box(M.paint, 0xe9e8e0, s.u, top + 1.35, w, s.roof ? 0.4 : 0.86, 1.7, s.roof ? 0.4 : 0.86);
    k.box(M.paint, 0xe3b51f, s.u, top + 0.24, w, s.roof ? 0.42 : 0.88, 0.1, s.roof ? 0.42 : 0.88);
    for (const e of [-1, 1]) k.sign(s.u, top + 1.62, w + e * (s.roof ? 0.206 : 0.436), 0.36, 1.05, e > 0 ? 0 : Math.PI, "col-name", (g, W, h) => { g.fillStyle = "#f4f3ec"; g.fillRect(0, 0, W, h); text(g, "新", W / 2, h * 0.28, 620, "#15191c", { align: "center", weight: 800 }); text(g, "宿", W / 2, h * 0.52, 620, "#15191c", { align: "center", weight: 800 }); text(g, "Shinjuku", W / 2, h * 0.76, 190, "#15191c", { align: "center" }); }, { lit: 0 });
  }
  for (const e of [-1, 1]) {
    const x = s.u + e * 2.75;
    k.box(M.steel, 0x646d72, x, H - 0.72, (r0 + r1) / 2, 0.24, 0.1, r1 - r0);
    for (let w = r0 + 1.6; w < r1 - 1; w += 3) { k.box(L, 0xfff4e2, x, H - 0.785, w, 0.16, 0.04, 2.5); if (w % 9 < 3) k.rod(M.steel, 0x646d72, x, H - 0.48, w, 0.014, 0.46); }
    // Name boards face the track; the line's own neighbours.
    const f = e < 0 ? west : east, l = e < 0 ? lw : le, [p, q] = NEIGHBOURS[f.line]!;
    for (let w = s.w0 + 24; w < s.w1 - 10; w += 44) k.in(s.u + e * 0.62, top + 2.15, w + 3.4, e * Math.PI / 2, () => {
      k.box(M.dark, 0x9da3a5, 0, 0, 0, 2.5, 1.12, 0.12); k.sign(0, 0, 0.064, 2.4, 1.02, 0, `name-${f.line}`, nameBoard(e < 0 ? q : p, e < 0 ? p : q, l.code, l.color)); for (const c of [-0.95, 0.95]) k.rod(M.steel, 0x737b80, c, -1.05, 0, 0.04, 1.2);
    });
    for (let w = s.w0 + 14; w < s.w1 - 8; w += 28) if (w > r0 && w < r1 && !(w > 76 && w < 122 && i < 5)) hang(k, s.u + e * 2.1, top + 2.72, w, 3.1, 0.5, 0, `face-${f.no}`, jr([{ ja: `${f.no}  ${l.ja}`, en: `${l.en}  ${f.en}`, tag: l.code || "特急", color: l.color }]), H - 0.7, { key: `face-${f.no}`, draw: jr([]) });
  }
  // Kiosk, benches, machines, kept clear of the wells.
  for (const w of platformStops(i)) {
    const n = Math.round(w) + i;
    if (n % 3 === 0) { vending(k, s.u - 0.38, top, w, -Math.PI / 2, n); vending(k, s.u + 0.38, top, w, Math.PI / 2, n + 1); } else { bench(k, s.u - 0.35, top, w, -Math.PI / 2); bench(k, s.u + 0.35, top, w, Math.PI / 2); }
  }
  k.in(s.u, top, s.w0 + 40, 0, () => {
    k.box(M.paint, 0xf0efe8, 0, 1.3, 0, 2.3, 2.6, 4.2); k.box(M.steel, 0x3e474c, 0, 2.66, 0, 2.6, 0.14, 4.5);
    for (const e of [-1, 1]) k.in(e * 1.16, 0, 0, e * Math.PI / 2, () => {
      k.box(M.dark, 0x1b2226, 0, 1.25, 0, 3.7, 1.5, 0.03); k.box(warm, 0xffe2b8, 0, 1.3, 0.02, 3.6, 1.36, 0.01); k.box(M.wood, 0x9b6a42, 0, 0.5, 0.12, 3.7, 0.12, 0.34);
      for (let q = 0; q < 24; q++) k.box(M.paint, [0xc4483c, 0x2f6fa3, 0xe0b43c, 0x4c8a57, 0xf0ece0][q % 5]!, -1.7 + (q % 12) * 0.31, 1.05 + Math.floor(q / 12) * 0.42, 0.07, 0.24, 0.32, 0.1);
      k.sign(0, 2.28, 0.03, 3.7, 0.5, 0, "kiosk", shop("えき売店", "KIOSK · おにぎり · 飲みもの", "#1d6b4d", "#fff"));
    });
  });
  // Station clock.
  k.in(s.u, top + 2.95, s.w0 + 62, 0, () => { k.box(M.dark, 0x20262a, 0, 0, 0, 0.72, 0.72, 0.16); for (const e of [0, Math.PI]) k.sign(0, 0, e ? -0.084 : 0.084, 0.62, 0.62, e, "clock", (g, W) => { g.fillStyle = "#f7f7f2"; g.beginPath(); g.arc(W / 2, W / 2, 480, 0, 7); g.fill(); g.translate(500, 500); for (let q = 0; q < 12; q++) { g.fillStyle = "#111"; g.fillRect(-14, -440, 28, 90); g.rotate(Math.PI / 6); } g.save(); g.rotate(5.55); g.fillRect(-20, -260, 40, 290); g.restore(); g.rotate(4.1); g.fillRect(-13, -390, 26, 420); }); });
}

/** What the platforms share: ballast, masts, wires and the walls of the cutting. */
function trackbed(k: Kit) {
  // Ballast slabs, cut open under the B1 stair wells so the flights show through.
  type Rect = [number, number, number, number];
  let slabs: Rect[] = [[-41.4, 41.4, -330, 96], [-41.4, 92, 96, 345]];
  for (const f of FLIGHTS.filter(f => f.y0 === Y.b1 || f.y1 === Y.b1)) {
    const u = ISLANDS[f.island]!.u, a0 = u + WELL[0], a1 = u + WELL[1];
    slabs = slabs.flatMap(([u0, u1, w0, w1]): Rect[] => {
      if (a1 <= u0 || a0 >= u1 || f.w1 <= w0 || f.w0 >= w1) return [[u0, u1, w0, w1]];
      const out: Rect[] = [];
      if (a0 > u0) out.push([u0, a0, w0, w1]);
      if (a1 < u1) out.push([a1, u1, w0, w1]);
      const cu0 = Math.max(u0, a0), cu1 = Math.min(u1, a1);
      if (f.w0 > w0) out.push([cu0, cu1, w0, f.w0]);
      if (f.w1 < w1) out.push([cu0, cu1, f.w1, w1]);
      return out;
    });
  }
  for (const [u0, u1, w0, w1] of slabs) k.span(M.ballast, 0x8b8177, u0, u1, -0.7, -0.24, w0, w1);
  // Catenary masts over the open tracks.
  for (let w = -300; w < 80; w += 38) {
    for (const u of [-40.6, 40.6]) k.box(M.steel, 0x767f84, u, 3.6, w, 0.3, 7.6, 0.3);
    k.box(M.steel, 0x767f84, 0, 7.1, w, 81, 0.16, 0.16); k.box(M.steel, 0x767f84, 0, 6.5, w, 81, 0.12, 0.12);
    for (let u = -39; u < 40; u += 2) k.box(M.steel, 0x767f84, u, 6.8, w, 0.06, 0.86, 0.06, 0, 0, u % 4 ? 0.7 : -0.7);
  }
  for (const s of ISLANDS.slice(0, 5)) for (const e of [-1, 1]) { k.span(M.dark, 0x2a2d2f, s.u + e * 5.9 - 0.012, s.u + e * 5.9 + 0.012, 5.3, 5.324, -330, 84); }
  // The south end disappears under the terrace.
  k.span(M.rough, 0x4d5153, -41.5, 92, 6.1, 6.6, 160, 346); k.span(M.rough, 0x15181a, -41.5, 92, -0.7, 6.2, 345, 345.6);
  k.span(M.rough, 0x9a9c99, -41.7, -41.4, -0.7, 1.1, -330, 345); k.span(M.rough, 0x9a9c99, 41.4, 41.7, -0.7, 1.1, -330, 96); k.span(M.rough, 0x9a9c99, 92, 92.3, -0.7, 6.2, 96, 345); k.span(M.rough, 0x9a9c99, 41.5, 92, -0.7, 6.2, 95.6, 96);
}

export function shopfront(k: Kit, x: number, y: number, z: number, ry: number, w: number, h: number, i: number) {
  const names: [string, string, string, string, number][] = [["麦の香ベーカリー", "Boulangerie", "#f2e3c6", "#5b3417", 0xb8743a], ["駅ナカ書房", "Books & Stationery", "#17314a", "#f4efe0", 0x35506b], ["花と緑", "Fleuriste", "#e8efe4", "#2f5d3a", 0x4f8a55], ["珈琲スタンド 八", "Coffee Stand", "#2b2320", "#f0d9b0", 0x6e4a33], ["東京みやげ処", "Tokyo Souvenirs", "#b3262b", "#fff6e2", 0xc6533a], ["おむすび 米の音", "Omusubi", "#f6f3ea", "#22262a", 0xd9c89a], ["くすりの新都", "Pharmacy", "#0f7a5a", "#ffffff", 0x8fd0b8], ["めがね工房", "Optical", "#e9e9e6", "#1e2933", 0x9aa6ad]];
  const [ja, en, bg, ink, tint] = names[i % names.length]!;
  k.in(x, y, z, ry, () => {
    k.box(M.dark, 0x23292d, 0, h - 0.36, 0, w, 0.72, 0.3); k.sign(0, h - 0.36, 0.156, w - 0.3, 0.6, 0, `shop-${i % names.length}-${w}`, shop(ja, en, bg, ink));
    k.box(M.panel, 0xefe9dc, 0, (h - 0.7) / 2, -1.9, w, h - 0.7, 0.1); k.box(M.wood, 0xa57b52, 0, 0.01, -1, w, 0.03, 1.9);
    for (const s of [-1, 1]) k.box(M.dark, 0x2d3438, s * (w / 2 - 0.06), (h - 0.7) / 2, -0.95, 0.12, h - 0.7, 2);
    k.box(warm, 0xffe6bf, 0, h - 0.76, -1, w - 0.5, 0.03, 1.4);
    for (let q = 0; q < 3; q++) { const by = 0.65 + q * 0.5; k.box(M.wood, 0x8a6240, 0, by, -1.72, w - 0.5, 0.04, 0.34); for (let c = 0; c < (w - 0.8) / 0.3; c++) k.box(M.paint, new THREE.Color(tint).offsetHSL(((c * 7 + q * 3) % 5) * 0.02, 0, (((c * 5 + q) % 4) - 1.5) * 0.07).getHex(), -w / 2 + 0.55 + c * 0.3, by + 0.14, -1.7, 0.2, 0.2 + ((c + q) % 3) * 0.05, 0.2); }
    k.box(M.wood, 0xb98a5b, 0, 0.45, -0.45, w * 0.55, 0.9, 0.6); k.box(glass(), 0xd4e2e4, 0, 1.06, -0.45, w * 0.55, 0.34, 0.56);
    for (let c = 0; c < w * 1.6; c++) k.put(c % 2 ? "ball" : "box", M.paint, tint, -w * 0.26 + c * 0.3, 0.98, -0.45 + ((c * 3) % 3) * 0.14, 0.2, 0.12, 0.17);
  });
}

export function gateMachines(k: Kit, start: number, end: number, y: number, w: number, stripe: number) {
    for (let u = start + 0.5, i = 0; u < end; u++, i++) k.in(u, y, w, 0, () => {
      k.box(M.panel, 0xd9dcdc, 0, 0.48, 0, 0.2, 0.96, 1.8); k.box(M.dark, 0x2a3136, 0, 0.98, 0, 0.215, 0.05, 1.84); k.box(M.paint, stripe, 0.102, 0.72, 0, 0.01, 0.1, 1.7); k.box(M.paint, stripe, -0.102, 0.72, 0, 0.01, 0.1, 1.7);
      for (const s of [-1, 1]) {
        k.sign(0, 1.03, s * 0.66, 0.19, 0.24, 0, "ic", (c, W, h) => { c.fillStyle = "#1b63b5"; c.fillRect(0, 0, W, h); text(c, "IC", W / 2, h * 0.45, 460, "#fff", { align: "center", weight: 800 }); text(c, "タッチ", W / 2, h * 0.8, 210, "#fff", { align: "center" }); }, { pitch: -Math.PI / 2 + s * 0.24, lit: 1.3 });
        k.box(lamp(2), redGateLamp(i) ? 0xff4030 : 0x35e07a, 0, 0.86, s * 0.905, 0.12, 0.1, 0.012); k.box(M.dark, 0x9fa9ad, s * 0.17, 0.62, s * 0.5, 0.14, 0.44, 0.03);
      }
    });
}

export function staffedWindow(k: Kit, u: number, y: number, w: number) {
    k.in(u, y, w, 0, () => { k.box(M.panel, 0xe7e6df, 0, 0.55, 0, 2.6, 1.1, 1.8); k.box(glass(), 0xc6dadd, 0, 1.75, 0, 2.6, 1.3, 1.7); k.box(warm, 0xfff1d6, 0, 2.42, 0, 2.4, 0.04, 1.4); k.box(M.dark, 0x23292d, 0, 2.52, 0, 2.7, 0.18, 1.9); });
}

function gate(k: Kit, g: typeof GATES[number]) {
  gateMachines(k, g.u0, g.u1, g.y, g.w, 0x6fb23c);
  const mid = (g.u0 + g.u1) / 2, out = g.out, ceil = g.id === "south" ? Y.southCeil : Y.b1Ceil, head = Math.min(2.72, ceil - g.y - 0.42);
  k.in(mid, g.y + head, g.w + out * 1.4, out > 0 ? 0 : Math.PI, () => {
    k.box(M.dark, 0x1b2125, 0, 0, 0, g.u1 - g.u0, 0.78, 0.2);
    k.sign(0, 0, 0.106, 9, 0.7, 0, `gate-out-${g.id}`, jr([{ ja: `JR線 ${g.ja}`, en: `JR Lines  ${g.en}`, tag: "JR", color: "#3b9e3f" }, { ja: "のりば 1–16", en: "Platforms 1–16" }]), { guide: true });
    k.sign(0, 0, -0.106, 9, 0.7, Math.PI, `gate-in-${g.id}`, g.id === "south" ? jr([{ ja: "南口・新宿高島屋・甲州街道", en: "South Exit · Kōshū-kaidō", exit: true }]) : jr([{ ja: g.id === "east" ? "東口・ルミネエスト" : "西口・京王・小田急", en: g.id === "east" ? "East Exit · Lumine Est" : "West Exit · Keio · Odakyu", exit: true }]), { guide: true });
    k.box(M.dark, 0x1b2125, 0, (ceil - g.y - head + 0.39) / 2, 0, g.u1 - g.u0, ceil - g.y - head - 0.39, 0.12);
  });
  // Staffed window beside each line, on the side with room for it.
  staffedWindow(k, g.id === "east" ? g.u0 - 1.6 : g.u1 + 1.6, g.y, g.w);
}

export function lightPanels(k: Kit, u0: number, u1: number, w0: number, w1: number, y: number, du: number, dw: number, skip: (u: number, w: number) => boolean = () => false) {
  for (let u = u0 + du / 2; u < u1; u += du) for (let w = w0 + dw / 2; w < w1; w += dw) if (!skip(u, w)) { k.box(L, 0xfff7ea, u, y - 0.02, w, Math.min(3.2, du * 0.6), 0.03, 0.24); k.box(M.dark, 0x9b9d99, u, y - 0.005, w, Math.min(3.4, du * 0.64), 0.02, 0.36); }
}

function basement(k: Kit, closed = false) {
  const y = Y.b1, c = Y.b1Ceil, wells = FLIGHTS.filter(f => f.y0 === Y.b1 || f.y1 === Y.b1), over = (u: number, w: number, m = 0.6) => wells.some(f => { const x = ISLANDS[f.island]!.u; return u > x + WELL[0] - m && u < x + WELL[1] + m && w > f.w0 - m && w < f.w1 + m; });
  k.span(M.marble, 0xcfcac0, B1.u0, B1.u1, y - 0.2, y, B1.w0, B1.w1); k.span(M.marble, 0xcfcac0, B1.u1, BAY.u1, y - 0.2, y, B1.w0, BAY.w1);
  const free = [[PASS.u0, PASS.u1, PASS.w0, PASS.w1], [PASS.u0, LOBBY.u0, PASS.w1, LOBBY.w1], [LOBBY.u1, PASS.u1, PASS.w1, LOBBY.w1]] as const;
  for (const [u0, u1, w0, w1] of free) k.span(M.granite, 0xb5b2ab, u0, u1, y - 0.2, y, w0, w1);
  for (const w of [-70.2, -55.8]) k.span(M.paint, 0xe5b718, PASS.u0, PASS.u1, y, y + 0.01, w - 0.15, w + 0.15);
  for (const g of B1_GATES) {
    // The floor and ceiling run on under the staffed window to a wall. The other end closes at the gates (LOBBY's side wall does it in the east).
    const s = g.id === "east" ? -1 : 1, end = (s < 0 ? g.u0 : g.u1) + s * 3.1, u0 = Math.min(g.u0, end), u1 = Math.max(g.u1, end);
    k.span(M.granite, 0x9c9a94, u0, u1, y - 0.2, y + 0.002, PASS.w1, B1.w0); k.span(M.ceil, 0xe9e8e2, u0, u1, c, c + 0.3, PASS.w1, B1.w0);
    for (const [u, o] of s < 0 ? [[u0, -1]] as const : [[u0, -1], [u1, 1]] as const) for (const [m, tint, a, b, proud] of [[M.wall, 0xf0efe8, y, c, 0], [M.granite, 0x4f5355, y, y + 0.32, 0.03], [M.steel, 0x9acd32, y + 2.45, y + 2.55, 0.015]] as const)
      k.span(m, tint, Math.min(u - o * proud, u + o * 0.2), Math.max(u - o * proud, u + o * 0.2), a, b, PASS.w1 + 0.1 + proud, B1.w0 - 0.1 - proud);
  }
  // Ceilings, opened over the flights.
  const cols = [...new Set([B1.u0, B1.u1, ...ISLANDS.slice(0, 5).flatMap(s => [s.u + WELL[0], s.u + WELL[1]])])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < cols.length; i++) for (const [a, b] of [[B1.w0, -20], [-20, -8], [-8, 6], [6, 18], [18, B1.w1]] as const) if (!over((cols[i]! + cols[i + 1]!) / 2, (a + b) / 2, 0)) k.span(M.ceil, 0xe9e8e2, cols[i]!, cols[i + 1]!, c, c + 0.3, a, b);
  k.span(M.ceil, 0xe9e8e2, B1.u1, BAY.u1, c, c + 0.3, B1.w0, BAY.w1); lightPanels(k, B1.u1, BAY.u1, B1.w0, BAY.w1, c, 5.4, 2.9);
  for (const [u0, u1, w0, w1] of free) k.span(M.louver, 0xd9d3c6, u0, u1, c, c + 0.3, w0, w1);
  lightPanels(k, B1.u0, B1.u1, B1.w0, B1.w1, c, 5.4, 2.9, over); for (const [u0, u1, w0, w1] of free) lightPanels(k, u0, u1, w0 + 1, w1 - 1, c, 5, 3.8);
  // Shaft linings from the ceiling to the platform.
  if (!closed) for (const f of wells) {
    const u = ISLANDS[f.island]!.u, high = f.y1 > f.y0 ? f.w1 : f.w0;
    for (const x of [WELL[0], WELL[1]]) k.span(M.wall, 0xe6e5dd, u + x - (x < 0 ? 0.12 : 0), u + x + (x < 0 ? 0 : 0.12), c, Y.platform - 0.02, f.w0, f.w1);
    k.span(M.wall, 0xe6e5dd, u + WELL[0], u + WELL[1], y, Y.platform - 2.2, high - 0.06, high + 0.06);
    { const side = f.y1 > f.y0 ? 1 : -1, a = high + side * 0.06, b = a + side * 0.03; k.span(M.granite, 0x4f5355, u + WELL[0], u + WELL[1], y, y + 0.32, Math.min(a, b), Math.max(a, b)); }
    const low = f.y1 > f.y0 ? f.w0 : f.w1; k.span(M.wall, 0xe6e5dd, u + WELL[0], u + WELL[1], c, 0.62, Math.min(low, low + Math.sign(high - low) * 0.1), Math.max(low, low + Math.sign(high - low) * 0.1));
    for (const x of [WELL[0], WELL[1]]) for (let q = 0; q < 6; q++) { const w = f.w0 + 1 + q * 2, t = (w - f.w0) / (f.w1 - f.w0), h = f.y0 + (f.y1 - f.y0) * t; k.box(M.wall, 0xdedcd3, u + x, (y + h) / 2, w, 0.14, Math.max(0.05, h - y), 2); }
    const s = ISLANDS[f.island]!, w = f.y1 > f.y0 ? f.w0 - 1.6 : f.w1 + 1.6;
    hang(k, u - 0.3, y + 2.62, w, 5.2, 0.62, 0, `down-${f.island}`, jr(s.faces.map(q => ({ ja: `${q.no} ${q.ja}`, en: `${LINES[q.line].en}`, tag: LINES[q.line].code || "特急", color: LINES[q.line].color }))), c);
  }
  const wall = (u0: number, u1: number, w: number) => {
    if (u1 - u0 < 0.3) return;
    k.span(M.wall, 0xf0efe8, u0, u1, y, c, w - 0.1, w + 0.1);
    // The trims run 1 cm past the wall, or their end faces fight with it at the gate openings.
    k.span(M.granite, 0x4f5355, u0 - 0.01, u1 + 0.01, y, y + 0.32, w - 0.13, w + 0.13); k.span(M.steel, 0x9acd32, u0 - 0.01, u1 + 0.01, y + 2.45, y + 2.55, w - 0.115, w + 0.115);
  };
  for (const w of [B1.w0, PASS.w1]) { let at: number = B1.u0; for (const g of B1_GATES) { wall(at, g.u0, w); at = g.u1; } wall(at, BAY.u1, w); }
  wall(B1.u0, B1.u1, B1.w1); wall(B1.u1, BAY.u1, BAY.w1); wall(PASS.u0, PASS.u1, PASS.w0); wall(PASS.u0, LOBBY.u0, LOBBY.w1); wall(LOBBY.u1, PASS.u1, LOBBY.w1);
  for (const [u, a, b] of B1_SIDES) k.span(M.wall, 0xf0efe8, u - 0.1, u + 0.1, y, c, a, b);
  for (const [i, [u, w]] of COLUMNS.entries()) {
    k.box(M.panel, 0xdcdad2, u, (y + c) / 2, w, 0.84, c - y, 0.84); k.box(M.steel, 0x565e63, u, y + 0.16, w, 0.9, 0.32, 0.9); k.box(M.steel, 0x565e63, u, c - 0.1, w, 0.96, 0.2, 0.96);
    for (const [dx, dz, r] of [[0, 0.43, 0], [0, -0.43, Math.PI], [0.43, 0, Math.PI / 2], [-0.43, 0, -Math.PI / 2]] as const) if ((i + Math.round(dx * 3)) % 2 === 0 || Math.abs(dz) > 0) k.sign(u + dx, y + 1.62, w + dz, 0.72, 1.28, r, `poster-${(i * 3 + Math.round(r)) % 6}`, poster((i * 3 + Math.round(r)) % 6), { lit: 1.05, density: 230 });
  }
  // Shops and machines along the blind walls.
  for (let i = 0; i < 6; i++) shopfront(k, -30 + i * 13, y, B1.w1 - 0.12, Math.PI, 9, 2.95, i);
  for (let i = 0; i < 4; i++) shopfront(k, 5.5 + i * 7.2, y, PASS.w1 - 0.12, Math.PI, 6.4, 2.95, i + 3);
  k.in(-30, y, PASS.w1 - 0.14, Math.PI, () => {
    k.box(M.panel, 0xf1f2ef, 0, 1.48, 0.1, 15, 2.96, 0.3);
    k.sign(0, 2.62, 0.262, 14.6, 0.62, 0, "tickets", jr([{ ja: "きっぷうりば", en: "Tickets", tag: "切", color: "#3b9e3f" }, { ja: "のりこし精算・チャージ", en: "Fare adjustment · IC top-up" }]));
    k.sign(3.3, 1.72, 0.262, 7.4, 1.08, 0, "faremap", (g, w, h) => {
      g.fillStyle = "#fbfbf7"; g.fillRect(0, 0, w, h); g.lineWidth = 7; g.lineCap = "round";
      const line = (c: string, p: number[][]) => { g.strokeStyle = c; g.beginPath(); p.forEach(([x, y2], i) => (i ? g.lineTo(x!, y2!) : g.moveTo(x!, y2!))); g.stroke(); };
      line("#9acd32", [[330, 30], [620, 30], [690, 60], [690, 90], [620, 122], [330, 122], [270, 90], [270, 60], [330, 30]]); line("#f15a22", [[20, 75], [270, 75], [690, 75]]); line("#ffd400", [[20, 82], [500, 86], [960, 60]]); line("#00ac9a", [[190, 8], [268, 60], [268, 95], [360, 140]]);
      const dots: [string, number, number][] = [["新宿", 270, 75], ["池袋", 330, 30], ["東京", 690, 75], ["渋谷", 300, 112], ["上野", 660, 46], ["品川", 480, 122], ["中野", 120, 78], ["三鷹", 40, 76], ["秋葉原", 640, 86], ["千葉", 940, 62]];
      for (const [s, x, y2] of dots) { g.fillStyle = s === "新宿" ? "#d8232a" : "#fff"; g.strokeStyle = "#222"; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y2, 6.5, 0, 7); g.fill(); g.stroke(); text(g, s, x + 9, y2 - 10, 14, "#111"); }
    }, { density: 260 });
    for (let i = 0; i < 9; i++) { const u = -6.8 + i * 0.98; k.box(M.panel, i > 6 ? 0x2c9a6a : 0xd0d4d5, u, 0.98, 0.34, 0.82, 1.96, 0.34); k.sign(u, 1.36, 0.515, 0.6, 0.46, 0, `tvm-${i > 6 ? 1 : 0}`, (g, w, h) => { g.fillStyle = i > 6 ? "#0f6f49" : "#183a63"; g.fillRect(0, 0, w, h); for (let q = 0; q < 12; q++) { g.fillStyle = "#e8f1f7"; g.fillRect(50 + (q % 4) * 230, 240 + Math.floor(q / 4) * 165, 200, 130); } text(g, i > 6 ? "チャージ" : "きっぷ", 50, 120, 130, "#fff"); }, { lit: 1.4 }); }
  });
  // Leave the east end of the locker bank clear of the Keio door frame.
  for (let i = 0; i < 26; i++) for (let q = 0; q < 4; q++) k.box(M.paint, q === 3 ? 0x506f86 : 0xe2ddd0, -99.4 + i * 0.46, y + 0.3 + q * 0.5, LOBBY.w1 - 0.35, 0.43, 0.47, 0.5);
  for (let i = 0; i < 4; i++) vending(k, -84 + 8 + i * 1.1, y, LOBBY.w1 - 0.5, Math.PI, i);
  // Overhead guidance along the passage. The front faces east, so people walking west read it.
  const guide = (u: number) => {
    const face = (east: boolean) => {
      const arrow = B1_GATES.some(g => u >= g.u0 && u <= g.u1) ? (east ? "→" : "←") : B1_GATES.some(g => (east ? g.u0 > u : g.u1 < u)) ? "↑" : "back";
      return { key: `pass-${east ? "e" : "w"}-${arrow}`, draw: jr([east ? { ja: "東口", en: "East Exit · Isetan · Kabukichō", exit: true, arrow: "↑" } : { ja: "西口", en: "West Exit · Keio · Odakyu", exit: true, arrow: "↑" }, { ja: "JR線のりば", en: "JR Lines", tag: "JR", color: "#3b9e3f", arrow }]) };
    };
    const west = face(false);
    hang(k, u, y + 2.62, (PASS.w0 + PASS.w1) / 2, 9.5, 0.62, Math.PI / 2, west.key, west.draw, c, face(true), { guide: true });
  };
  for (const u of [-84, -52, -10, 44, 82]) guide(u);
}

/** The long LED wall in the free passage, drawn by one shader. */
export function mediaWall(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: clock }, vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec2 v;uniform float t;
      vec3 hsl(float h,float s,float l){vec3 k=clamp(abs(mod(h*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.);return l+s*(k-.5)*(1.-abs(2.*l-1.));}
      void main(){vec2 p=v*vec2(45.6,2.4);float scene=mod(floor(t/11.),3.),f=fract(t/11.);vec3 c;
      if(scene<1.){float w=0.;for(int i=0;i<5;i++){float k=float(i);w+=sin(p.x*(.21+k*.13)+t*(.5+k*.17)+k*2.)*(.34-k*.05);}float d=p.y-1.2-w*.6;c=mix(hsl(.58,.7,.13),hsl(.08+p.x*.004,.85,.6),smoothstep(.5,-.7,d));c+=vec3(1.,.8,.5)*exp(-abs(d)*7.)*.9;}
      else if(scene<2.){vec2 g=fract(p*vec2(.55,.8)+vec2(t*.08,0.))-.5;vec2 id=floor(p*vec2(.55,.8)+vec2(t*.08,0.));float r=fract(sin(dot(id,vec2(12.9,78.2)))*4375.);c=mix(vec3(.98,.93,.9),hsl(.95+r*.09,.7,.72),smoothstep(.42,.38,length(g*vec2(1.,1.2)+.1*sin(t+r*6.))));}
      else{float h=.5+.4*sin(floor(p.x*.8)*7.3)+.3*sin(floor(p.x*2.1)*3.1);float b=step(p.y,.35+h*.8);c=mix(mix(vec3(.05,.07,.2),vec3(.95,.45,.4),exp(-p.y*1.1)),vec3(.03,.04,.09),b);vec2 w=fract(p*vec2(4.,5.));c+=b*step(.6,fract(sin(dot(floor(p*vec2(4.,5.)),vec2(3.1,17.7)))*911.))*step(.25,w.x)*step(.3,w.y)*vec3(1.,.8,.45);}
      c*=smoothstep(0.,.05,f)*smoothstep(1.,.95,f);vec2 px=abs(fract(p*42.)-.5);c*=mix(1.,1.25*(1.-smoothstep(.3,.5,max(px.x,px.y))),smoothstep(.6,.1,length(fwidth(p*42.))));
      gl_FragColor=vec4(c*1.15,1.);
      #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(45.6, 2.4), mat), [x, z] = S.to(6, PASS.w0 + 0.16);
  m.position.set(x, Y.b1 + 1.62, z); m.rotation.y = A; m.name = "media-wall";
  return m;
}

/** An indoor rehearsal. Local +z runs east toward JR. */
interface PassageRun { a: number; b: number; low: number; high: number }
/** The passage's wall finish along local +z: white brick body behind the walkable face at `side * face`, with its dark skirting and straight teal band. */
function passageWall(k: Kit, side: number, face: number, start: number, end: number, h: number, pitch = 0, height = 4.5) {
  const mid = (start + end) / 2;
  k.box(M.wall, 0xe3e4df, side * (face + 0.1), h + 2, mid, 0.2, height, end - start);
  for (const [at, color] of [[0.17, 0x565c5e], [1.18, 0x287881]] as const)
    k.box(M.panel, color, side * (face - 0.015), h + at, mid, 0.04, 0.15, (end - start) / Math.cos(pitch), 0, pitch);
}
/** One run of the 6 m transfer passage in the current frame, along +z: floor (when level), tactile line, ceiling, tiled walls and lamps.
 * `rows`: tactile rows across the floor. `gaps`: openings in the wall on side −1 or 1. */
export function passageRun(k: Kit, { a, b, low, high }: PassageRun,
  { lift = 0, rows = [], line = [a, b], gaps = {} }: { lift?: number; rows?: readonly number[]; line?: readonly [number, number]; gaps?: { [side: number]: readonly [number, number] } } = {}) {
  const z = (a + b) / 2, y = (low + high) / 2 + lift;
  const pitch = -Math.atan2(high - low, b - a), len = Math.hypot(b - a, high - low);
  if (low === high) {
    k.span(M.granite, 0xd1d0c7, -3, 3, y - 0.28, y, a, b);
    k.span(M.tile, 0xeac245, -1.55, -1.25, y, y + 0.012, line[0], line[1]);
    for (const end of rows)
      for (let i = 0; i < 18; i++) k.box(M.tile, 0xf7c748, -2.55 + i * 0.3, y + 0.009, end, 0.29, 0.018, 0.55);
  }
  k.box(M.ceil, 0xe5e4df, 0, y + 4.25, z, 6.2, 0.18, len + 0.15, 0, pitch);
  for (const side of [-1, 1]) {
    const wall = (start: number, end: number) => {
      const mid = (start + end) / 2, h = low + (high - low) * (mid - a) / (b - a);
      passageWall(k, side, 3, start, end, h, pitch, 4.5 + Math.abs(high - low));
    };
    const gap = gaps[side];
    if (!gap) wall(a, b);
    else { if (gap[0] > a) wall(a, gap[0]); if (gap[1] < b) wall(gap[1], b); }
    for (let t = a + 1.5; t < b; t += 3) {
      const h = low + (high - low) * (t - a) / (b - a);
      k.box(L, 0xfffaef, side * 1.65, h + 4.1, t, 0.28, 0.05, 2.3, 0, pitch);
    }
  }
}

function southApproach(k: Kit, open: boolean, { frame, b1, runs }: typeof GRAND_SOUTH) {
  const turn = Math.PI / 2;
  const world = (x: number, y: number, z: number) => {
    const [wx, wz] = frame.to(z, 140 - x);
    return new THREE.Vector3(wx, y, wz);
  };
  k.in(0, 0, 140, turn, () => {
    for (const run of runs) {
      const { id, a, b, low, high } = run;
      if (low !== high) flight(k, 0, a, b, low, high, 1, world, A + turn, [-3, low < high ? 0 : 3],
        low < high ? [{ at: [0.35, 1.65], dir: 1 }, { at: [1.75, 3], dir: -1 }] : []);
      passageRun(k, run, {
        // On Grand's B1 height the Explorer landing overlaps an existing tiled floor. Keep the finish above it.
        lift: open && id === "south-b1" && b1 === Y.b1 ? 0.025 : 0,
        rows: [a + 0.75, b - 0.75].filter(end => end >= -86 && end <= 7),
        ...(id === "odakyu-front" ? { gaps: { 1: [-22, -7] } } : {}),
      });
    }
    if (!open) k.box(M.panel, 0xd8dad7, 0, b1 + 2, -87, 6, 4.5, 0.2);
    for (const [z, y] of [[runs[0]!.b - 4, b1], [-57.5, 1.6], [5, 7]] as const) {
      hang(k, 0, y + 3.05, z, 4.8, 0.68, 0, "transfer-west",
        jr([{ ja: "都営線・京王新線", en: "Toei / Keio New Line", arrow: "↑" }]), y + 4.2,
        { key: "transfer-east", draw: jr([{ ja: "JR線 南改札", en: "JR South Gate", tag: "JR", color: "#39883c", arrow: "↑" }]) });
    }
  });
  k.span(M.granite, 0xd1d0c7, -22, -7, 6.7, 7, 129, 137);
  k.span(M.ceil, 0xe5e4df, -22, -7, 11.15, 11.35, 129, 137);
  lightPanels(k, -22, -7, 129, 137, 11.15, 4, 3);
  // The Odakyu recess wears the passage's own brick, skirting and band, so the wall across the opening belongs to the passage.
  k.in(-22, 0, 129.1, Math.PI / 2, () => passageWall(k, 1, 0, 0, 15, Y.south));
  k.in(-22, 0, 129, 0, () => passageWall(k, -1, 0, 0, 8, Y.south));
  k.in(-7, 0, 129, 0, () => passageWall(k, 1, 0, 0, 8, Y.south));
  gateMachines(k, -21, -11, 7, 132, 0x008aca);
  staffedWindow(k, -9.4, 7, 132);
  hang(k, -15.5, 9.8, 133.2, 9, 0.8, 0, "odakyu-south",
    jr([{ ja: "小田急線 南口改札", en: "Odakyu Line · South Gate", tag: "OH", color: "#007eb6" }]), 11.15);
  // The recessed gate board is edge-on along the passage. Mark the opening from both approaches.
  const odakyu = { ja: "小田急線 南口改札", en: "Odakyu South Gate", tag: "OH", color: "#007eb6" };
  hang(k, -14.5, 9.95, 139.95, 5.8, 0.8, -Math.PI / 2, "odakyu-left",
    jr([{ ...odakyu, arrow: "←" }, { ja: "JR南改札", en: "JR South Gate", tag: "JR", color: "#39883c", arrow: "↑" }]), 11.15,
    { key: "odakyu-right", draw: jr([{ ja: "都営線・京王新線", en: "Toei / Keio New Line", arrow: "↑" }, { ...odakyu, arrow: "→" }]) });
  k.sign(-14.5, 8.6, 142.97, 5.4, 0.85, Math.PI, "south-turn",
    jr([{ ja: "JR線 南改札", en: "JR South Gate", arrow: "←", tag: "JR", color: "#39883c" }]));
}

const world = (u: number, y: number, w: number) => { const [x, z] = S.to(u, w); return new THREE.Vector3(x, y, z); };

interface GateRow { no: SouthTrack; arrow: string; tag: string; ja: string; en: string; color: string }
/** The boards over the South Gate, top to bottom: Yamanote 14 and 15, then the Chuo rapid stairs the hall reaches.
 * A row's arrow is turned toward the track's stairs from the place where the boards hang. */
function southGateSign(place: SouthPlace) {
  const arrows = "←↑→", { yamanote, chuo } = LINES;
  const row = (no: SouthTrack, tag: string, ja: string, en: string, color: string): GateRow => ({ no, arrow: southTurn(no, place), tag, ja, en, color });
  const byArrow = (rows: GateRow[]) => rows.sort((a, b) => arrows.indexOf(a.arrow) - arrows.indexOf(b.arrow));
  return [
    { key: "south-jy", rows: byArrow([row(14, "14", "渋谷・品川", "Shibuya, Shinagawa", yamanote.color), row(15, "15", "池袋・上野", "Ikebukuro, Ueno", yamanote.color)]) },
    { key: "south-jc", rows: byArrow([row(12, "JC", "11・12 高尾方面", "for Takao", chuo.color), row(8, "JC", "7・8 四ツ谷・東京方面", "for Yotsuya, Tōkyō", chuo.color)]) },
  ];
}

/** The Explorer loads the four South Gate islands; each line's tracks hold its stationary train.
 * `stand` null leaves the tracks empty for `standSouthTrains`. */
export function buildSouthHall(speed: number, place = GRAND_SOUTH, stand: readonly SouthTrain[] | null = ["classic"]) {
  const { du, dw } = place;
  const kit = new Kit("south-transfer");
  kit.in(S.x, 0, S.z, A, () => {
    southHall(kit, true, place);
    kit.in(du, 0, dw, 0, () => gate(kit, GATES[2]));
    trackbed(kit); for (const i of SOUTH_ISLANDS) platform(kit, i, true);
    const [jy, jc] = southGateSign(place), board = (r: GateRow) => ({ arrow: r.arrow, tag: r.tag, ja: r.ja, en: r.en, color: r.color });
    const exit = { key: "south-exit", draw: jr([{ ja: "南改札", en: "South Gate", exit: true, arrow: "↑" }]) };
    hang(kit, 25 + du, 10.75, 102, 6.8, .7, 0, jy!.key, jr(jy!.rows.map(board)), Y.southCeil, exit);
    // The Chuo rapid board hangs under the Yamanote one on its rods; rows stay the width a phone reads from the gate.
    kit.in(25 + du, 9.85, 102, 0, () => {
      kit.box(M.dark, 0x171c20, 0, 0, 0, 6.8 + .08, .7 + .08, 0.14);
      kit.sign(0, 0, 0.074, 6.8, .7, 0, jc!.key, jr(jc!.rows.map(board)));
      // Seen from the tracks the lower board is a plain casing; only the upper board carries the exit plate.
      for (const s of [-1, 1]) kit.rod(M.steel, 0x596168, s * 6.8 * .38, .45, 0, 0.018, .16);
    });
    // Boards for walkers coming up from the South platforms: platform 15 lies west of every stair head.
    // The arrow is the turn in the viewer's own frame, computed from the stair heads and the 15 flight.
    const t15 = southFlight(15).t, color15 = LINES[t15.line].color;
    const way = (facing: readonly [number, number], u: number, w: number) => {
      const { island, flight: f } = southFlight(15);
      const du = island.u + (STAIR[0] + STAIR[1]) / 2 - u, dw = f.w1 - w;
      const fwd = du * facing[0] + dw * facing[1], side = -du * facing[1] + dw * facing[0];
      return fwd > 0 && Math.abs(side) < Math.max(3, 0.35 * fwd) ? "↑" : side < 0 ? "←" : "→";
    };
    const row15 = (arrow: string) => ({ arrow, tag: "15", ja: t15.ja, en: t15.en, color: color15 });
    // The stair-head boards hang 6 m ahead of the stair top (w 92): clear of the down boards at w 88 and of
    // the turn-<no> boards that run along the stair aisle at w 100 to 104, and above them in the stair view.
    for (const no of [8, 12] as const) {
      const u = southFlight(no).island.u + (STAIR[0] + STAIR[1]) / 2;
      hang(kit, u, 9.9, 92, 5.2, .64, Math.PI, "p15-"+no, jr([row15(way([0, 1], u, 92))]), Y.southCeil,
        { key: "p15-back-"+no, draw: jr([row15(way([0, -1], u, 92))]) });
    }
    for (const u of [22, 6, -10] as const) hang(kit, u, 9.9, 98, 4.4, .64, Math.PI/2, "p15-w"+u, jr([row15(way([-1, 0], u, 98))]), Y.southCeil,
      { key: "p15-we"+u, draw: jr([row15(way([1, 0], u, 98))]) });
    for (const no of SOUTH_OPEN) {
      const { island: { u }, flight: f, t } = southFlight(no);
      const color = LINES[t.line].color, tint = parseInt(color.slice(1), 16);
      flight(kit, u, f.w0, f.w1, f.y0, f.y1, f.belt, world, A);
      for (const x of WELL) kit.span(M.panel, 0xd9d6cc, u+x-.04, u+x+.04, Y.platform, Y.southCeil, f.w0, f.w1);
      kit.span(M.ceil, 0xeeeae0, u+WELL[0], u+WELL[1], Y.southCeil, Y.southCeil+.2, f.w0, f.w1);
      // Fill the headwall above the lower canopy. The sign faces passengers coming down from the concourse.
      kit.span(M.panel, 0xd9d6cc, u+WELL[0], u+WELL[1], 4.96, Y.southCeil, f.w0-.1, f.w0);
      const arrow = t.side < 0 ? "←" : "→";
      kit.sign(u-.3, 7.9, f.w0+.02, 3.55, .72, 0, "stairs-"+no,
        jr([{ arrow, tag:String(no), ja:t.ja, en:t.en, color }]), { lit:1.2 });
      for (const x of WELL) {
        const wall = u+x+(x<0 ? .055 : -.055);
        kit.box(M.paint, tint, wall, 8.5, (f.w0+f.w1)/2, .024, .12, f.w1-f.w0);
        kit.box(L, 0xfff6e3, wall, 10.85, (f.w0+f.w1)/2, .11, .12, f.w1-f.w0);
      }
      for (const w of [SOUTH_PLATFORM_START, f.w1]) {
        kit.span(M.panel, 0xbfc7c5, u-HALF, u+HALF, Y.platform, Y.platform+1.1, w-.04, w+.04);
        kit.span(M.steel, 0x596168, u-HALF, u+HALF, Y.platform+1.1, Y.platform+1.16, w-.06, w+.06);
      }
      // Straight ahead from the gates there is no turn, and the board over the aisle hangs here.
      if (southTurn(no, place) !== "↑") hang(kit, u-1, 9.9, 102, 4, .64, Math.PI/2, "turn-"+no,
        jr([{ tag:String(no), arrow:"→", ja:t.ja, en:t.en, color }]), Y.southCeil,
        { key:"back-"+no, draw:jr([{ tag:String(no), arrow:"←", ja:t.ja, en:t.en, color }]) });
    }
    // The Explorer's hall opens through the building's wall along the askew front; Grand keeps its straight front.
    if (place !== EXPLORER_SOUTH) kit.in(du, 0, dw, 0, () => kit.span(M.panel, 0xe6e2d8, HALL.u0, HALL.u1, Y.south, Y.southCeil, 153, 153.2));
  });
  const group = kit.build(false);
  // Non-rendered unit-plane anchors for the Track 15 transfer boards, matching Ikebukuro's protectOnly panels (#2861, #2869).
  const panels = new THREE.Group();
  panels.name = "south-platform-panels";
  panels.position.set(S.x, 0, S.z);
  panels.rotation.y = A;
  const addBoardPanel = (u: number, y: number, wPos: number, width: number, height: number, ry: number) => {
    for (const [off, turn] of [[0.074, 0], [-0.074, Math.PI]] as const) {
      const face = new THREE.Object3D();
      face.position.set(u + Math.sin(ry) * off, y, wPos + Math.cos(ry) * off);
      face.rotation.y = ry + turn;
      face.scale.set(width, height, 1);
      face.userData.gteki_identity = { protectOnly: true };
      panels.add(face);
    }
  };
  for (const no of [8, 12] as const) {
    const u = southFlight(no).island.u + (STAIR[0] + STAIR[1]) / 2;
    addBoardPanel(u, 9.9, 92, 5.2, 0.64, Math.PI);
  }
  for (const u of [22, 6, -10] as const) addBoardPanel(u, 9.9, 98, 4.4, 0.64, Math.PI / 2);
  group.add(panels);
  const trains = new THREE.Group();
  trains.name = "south-trains";
  trains.position.set(S.x,0,S.z);
  trains.rotation.y = A;
  if (stand) standSouthTrains(trains, stand);
  group.add(movingSteps(speed), trains);
  return group;
}

/** Put the standing trains at their line's tracks in place of what stands there, or clear them.
 * The E235 body has to be loaded for the `e235` kind; the E233 falls back to its simple stand-in unless the body is loaded. */
export function standSouthTrains(trains: THREE.Group, kinds: readonly SouthTrain[] | null, rapidPlain = false) {
  for (const old of [...trains.children]) {
    old.removeFromParent();
    if (old.name.startsWith("jy-boarding-")) release(old);
    else {
      dispose(old);
      old.traverse(o => { if (o instanceof THREE.Mesh && (o.geometry.hasAttribute("aSlide") || o.name === "cabin" || o.name === "lamps")) o.material.dispose(); });
    }
  }
  if (kinds?.includes("e235")) {
    const standing = standingYamanote(southTracks("yamanote").map(southFlight));
    if (standing) {
      standing.trains.name = "south-e235"; standing.screens.name = "south-screens";
      trains.add(standing.trains, standing.screens);
    }
  } else if (kinds?.includes("classic")) for (const no of southTracks("yamanote")) {
    const { t, doors, flight } = southFlight(no);
    const pitch = doors[1]! - doors[0]!;
    const car = parkedTrain({ station: "shinjuku", number: no, width: 2 * HALF,
      length: flight.w1 - SOUTH_PLATFORM_START, cars: 2 }, pitch);
    // Extend one door past each end. Rotate the whole train so its open side faces the island.
    const first = t.side > 0 ? doors.at(-1)! + pitch : doors[0]! - pitch;
    car.name = "jy-boarding-" + no;
    car.rotation.y = t.side > 0 ? 0 : Math.PI;
    car.position.set(t.u, Y.platform + car.position.y, first + t.side * car.position.z);
    trains.add(car, platformScreens(t, { value: 1 }));
  }
  if (kinds?.includes("e233")) {
    const cars = standingRapid(southTracks("chuo").map(southFlight), rapidPlain);
    cars.name = "south-e233";
    trains.add(cars);
  }
}

function southHall(k: Kit, open = false, place = GRAND_SOUTH) {
  const { du, dw } = place, hall = (fn: () => void) => k.in(du, 0, dw, 0, fn);
  /** The Explorer's hall runs out to the askew front in the station building's wall; Grand's ends straight at 153. */
  const live = place === EXPLORER_SOUTH, end = (u: number) => (live ? SOUTH_FRONT(u) : 153);
  hall(() => southApproach(k, open, place));
  const y = Y.south, c = Y.southCeil, U = { ...SOUTH, w1: SOUTH.w1 + dw, u1: open ? HALL.u1 : SOUTH.u1 };
  const blocked = (u: number, radius: number) => (open ? SOUTH_ISLANDS : [0, 1, 2, 3, 4]).some(i => Math.abs(u - ISLANDS[i]!.u + 0.3) < 2 + (open ? radius : 0));
  k.span(M.marble, 0xc8c4bb, U.u0, U.u1, y - 0.35, y, U.w0, U.w1); hall(() => k.span(M.granite, 0xaaa79f, HALL.u0, HALL.u1, y - 0.35, y, SOUTH.w1, HALL.w1));
  k.span(M.wood, 0xb48c62, U.u0, U.u1, c, c + 0.3, U.w0, U.w1);
  if (live) hall(() => { for (let u = HALL.u0; u < HALL.u1; u += 2) k.span(M.wood, 0xb48c62, u, u + 2, c, c + 0.3, SOUTH.w1, SOUTH_FRONT(u + 1)); });
  else hall(() => k.span(M.wood, 0xb48c62, HALL.u0, HALL.u1, c, c + 0.3, SOUTH.w1, 153));
  lightPanels(k, U.u0, U.u1, U.w0, U.w1, c, 6, 3); hall(() => lightPanels(k, HALL.u0, HALL.u1, SOUTH.w1, 153, c, 6, 3.4));
  // Glazed north front over the tracks.
  for (let u = U.u0; u < U.u1; u += 2) { if (!blocked(u,.05)) k.box(M.steel, 0x6d777c, u, (y + c) / 2, U.w0, 0.1, c - y, 0.16); if (!blocked(u + 1,.95)) { k.box(glass(), 0xc6dce0, u + 1, (y + c) / 2 + 0.3, U.w0, 1.9, c - y - 0.8, 0.03); k.box(M.panel, 0x8d9698, u + 1, y + 0.4, U.w0, 1.9, 0.8, 0.12); } }
  const solid = (u0: number, u1: number, w: number) => { k.span(M.panel, 0xe6e2d8, u0, u1, y, c, w - 0.1, w + 0.1); k.span(M.steel, 0x535b60, u0, u1, y, y + 0.2, w - 0.12, w + 0.12); };
  const g0 = GATES[2].u0 + du, g1 = GATES[2].u1 + du;
  solid(U.u0, g0, U.w1);
  let at = g1; for (const i of open ? [] : [5, 6, 7]) { const u = ISLANDS[i]!.u; solid(at, u + WELL[0], U.w1); at = u + WELL[1]; } solid(at, U.u1, U.w1);
  for (const u of [U.u0, U.u1]) k.span(M.panel, 0xe6e2d8, u - 0.1, u + 0.1, y, c, U.w0, U.w1);
  hall(() => {
    for (const [u, start, stop] of [[HALL.u0, HALL.w0, 137], [HALL.u0, 143, end(HALL.u0)], [HALL.u1, HALL.w0, end(HALL.u1)]] as const)
      k.span(M.panel, 0xe6e2d8, u - 0.1, u + 0.1, y, c, start, stop);
  });
  // Five shops along the south wall, clear of the gates.
  const shops = [-36, -27, -18, -9, 0, 9, 18, 27, 36].filter(u => u + 4 <= g0 || u - 4 >= g1);
  for (let i = 0; i < 5; i++) shopfront(k, shops[i]!, y, U.w1 - 0.12, Math.PI, 8, 3.5, i + 4);
  for (let u = -36; u < U.u1; u += 14) k.box(M.panel, 0xd8d3c8, u, (y + c) / 2, 108, 0.9, c - y, 0.9);
  (open ? SOUTH_ISLANDS : ISLANDS.map((_, i) => i)).forEach(i => { const s = ISLANDS[i]!; hang(k, s.u - 0.3, y + 3, i < 5 ? 88 : 114, 5.2, 0.62, 0, `down-${i}`, jr(s.faces.map(q => ({ ja: `${q.no} ${q.ja}`, en: `${LINES[q.line].en}`, tag: LINES[q.line].code || "特急", color: LINES[q.line].color }))), c); });
  // Façade on the deck. The Explorer's front, askew in the building's wall, is framed by the west-street area.
  if (!live) hall(() => {
  k.box(M.steel, 0x3b4348, 25, c + 0.9, 153, 35, 2.2, 0.8); k.sign(25, c + 0.95, 153.42, 22, 1.7, 0, "south-front", (g, w, h) => { g.fillStyle = "#2c3338"; g.fillRect(0, 0, w, h); text(g, "JR 新宿駅", 300, h * 0.5, h * 0.62, "#fff", { align: "center", weight: 800 }); text(g, "南口  South Exit", 720, h * 0.52, h * 0.42, "#ffd400", { align: "center", weight: 700 }); }, { density: 90, lit: 1.2 });
  for (const u of [8.5, 16.5, 25, 33.5, 41.5]) k.box(M.panel, 0xc9c5bb, u, (y + c) / 2, 152.6, 1, c - y, 1);
  });
}

function exit(k: Kit, e: typeof EXITS[number], low = false) {
  const up = e.head > e.foot, mid = (e.u0 + e.u1) / 2;
  // Turn so the flight climbs along +z.
  k.in(e.foot, 0, -48, up ? Math.PI / 2 : -Math.PI / 2, () => {
    const v = (w: number) => (up ? -1 : 1) * (w + 48), pair = (r: readonly [number, number]): [number, number] => { const a = v(r[0]), b = v(r[1]); return [Math.min(a, b), Math.max(a, b)]; };
    flight(k, 0, 0, 12, Y.b1, 0, 1, (x, y, z) => { const [wx, wz] = S.to(e.foot + (up ? z : -z), -48 + (up ? -x : x)); return new THREE.Vector3(wx, y, wz); }, A + (up ? Math.PI / 2 : -Math.PI / 2), pair(EXIT_W.stair), [{ at: pair(EXIT_W.up), dir: 1 }, { at: pair(EXIT_W.down), dir: -1 }]);
    // Sloped granite fills every strip beside and between the stair and the escalators, a little above the steps, down past their undersides.
    const pitch = Math.atan2(-Y.b1, 12), len = Math.hypot(12, Y.b1), deep = 0.6, rail = 0.17;
    for (const strip of [[EXIT_W.hole[0] + 0.05, EXIT_W.stair[0] + 0.02], [EXIT_W.stair[1] - 0.02, EXIT_W.up[0] - rail], [EXIT_W.up[1] + rail, EXIT_W.down[0] - rail], [EXIT_W.down[1] + rail, EXIT_W.hole[1] - 0.05]] as const) {
      const [a, b] = pair(strip);
      k.box(M.granite, 0xb5b2ab, (a + b) / 2, Y.b1 / 2 + 0.27 - deep * Math.cos(pitch), 6 + deep * Math.sin(pitch), b - a, deep * 2, len, 0, -pitch);
      k.span(M.granite, 0xb5b2ab, a, b, Y.b1 - 0.2, Y.b1 + 0.27, -0.01, 0.35);
    }
  });
  for (const w of [EXIT_W.hole[0], EXIT_W.hole[1]]) { k.span(M.wall, 0xe8e6dd, e.u0, e.u1, Y.b1, 0.02, w - 0.1, w + 0.1); k.span(M.granite, 0x8f8e88, e.u0, e.u1, 0, 1, w - 0.16, w + 0.16); }
  k.span(M.granite, 0x8f8e88, e.foot - 0.16, e.foot + 0.16, Y.b1Ceil - 0.01, 1, EXIT_W.hole[0], EXIT_W.hole[1]);
  k.span(M.wall, 0xe8e6dd, e.foot - 0.1, e.foot + 0.1, Y.b1, Y.b1Ceil, PASS.w0, EXIT_W.hole[0]); k.span(M.wall, 0xe8e6dd, e.foot - 0.1, e.foot + 0.1, Y.b1, Y.b1Ceil, EXIT_W.hole[1], LOBBY.w1);
  // Glass canopy with the exit's name.
  const cw = (EXIT_W.hole[0] + EXIT_W.hole[1]) / 2;
  for (const u of [e.u0 + 0.3, mid, e.u1 - 0.3]) for (const w of EXIT_W.hole) k.box(M.steel, 0x4d565b, u, 1.75, w, 0.18, 3.5, 0.18);
  k.box(M.steel, 0x4d565b, mid, 3.55, cw, 13, 0.18, 16.6); k.box(L, 0xfff2dc, mid, 3.41, cw, 11, 0.03, 0.3); k.box(L, 0xfff2dc, mid, 3.41, cw - 5, 11, 0.03, 0.3); k.box(L, 0xfff2dc, mid, 3.41, cw + 5, 11, 0.03, 0.3);
  const dir = up ? 1 : -1;
  // The stair and the two escalators open onto separate bands of raised warning tiles.
  for (const width of [EXIT_W.stair, EXIT_W.up, EXIT_W.down]) {
    const count = Math.floor((width[1] - width[0]) / 0.3);
    for (let i = 0; i < count; i++) for (const dist of [0.55, 0.85]) {
      const u = e.head + dir * dist, w = (width[0] + width[1]) / 2 + (i - (count - 1) / 2) * 0.3;
      k.box(M.rough, 0xe6ab13, u, 0.014, w, 0.295, 0.012, 0.295);
      if (!low) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++)
        k.rod(M.paint, 0xffd54b, u + 0.055 * a, 0.022, w + 0.055 * b, 0.014, 0.006);
    }
  }
  const stair = (EXIT_W.stair[0] + EXIT_W.stair[1]) / 2;
  for (let i = 0; i < 24; i++) {
    const u = e.head + dir * (1.15 + 0.3 * i);
    k.box(M.rough, 0xe6ab13, u, 0.014, stair, 0.295, 0.012, 0.295);
    for (const ridge of [-0.095, -0.032, 0.032, 0.095])
      k.box(M.paint, 0xffd54b, u, 0.022, stair + ridge, 0.265, 0.006, 0.028);
  }
  // Stainless edges and support ribs under the street canopy.
  for (const w of EXIT_W.hole) {
    k.box(M.steel, 0xbabec2, mid, 1.02, w, 12.1, 0.045, 0.34);
    k.box(M.steel, 0x909ba1, mid, 3.46, w, 12.9, 0.24, 0.24);
  }
  for (let i = -5; i <= 5; i++)
    k.box(M.steel, 0x879198, mid + i * 1.1, 3.46, cw, 0.065, 0.06, 15.6);
  k.box(M.dark, 0x23292d, e.head + dir * 0.5, 3.95, cw, 0.3, 1.1, 13); k.sign(e.head + dir * 0.66, 3.95, cw, 12.6, 0.95, dir * Math.PI / 2, `exit-${e.id}`, jr([{ ja: `新宿駅 ${e.ja}`, en: `Shinjuku Station  ${e.en}`, tag: "JR", color: "#3b9e3f" }, { ja: "東西自由通路", en: "East–West Free Passage", exit: true, arrow: "↓" }]), { lit: 1.2, guide: true });
}

/** The stairs and escalators of one platform, with the glass and boards at the top. */
function flights(k: Kit, i: number) {
  for (const f of FLIGHTS.filter(f => f.island === i)) {
    flight(k, ISLANDS[i]!.u, f.w0, f.w1, f.y0, f.y1, f.belt, world, A);
    if (f.y0 === Y.b1 || f.y1 === Y.b1) { const u = ISLANDS[f.island]!.u, [a, b] = f.open; for (const x of [WELL[0], WELL[1]]) { k.box(glass(), 0xbfd4d8, u + x, Y.platform + 0.55, (a + b) / 2, 0.03, 1, b - a); k.box(M.steel, 0xcfd4d6, u + x, Y.platform + 1.08, (a + b) / 2, 0.06, 0.06, b - a); } const e = f.y1 > f.y0 ? a : b; k.box(M.panel, 0xe9e8e0, u - 0.3, Y.platform + 0.55, e, 4, 1.1, 0.1); k.sign(u - 0.3, Y.platform + 0.62, e + (f.y1 > f.y0 ? -0.06 : 0.06), 3.8, 0.7, f.y1 > f.y0 ? Math.PI : 0, "to-gates", jr([{ ja: "東口・西口・中央通路", en: "East & West Exits", exit: true }]), { lit: 1 }); } else for (const x of [WELL[0], WELL[1]]) { k.box(M.panel, 0xd9d6cc, ISLANDS[f.island]!.u + x, 4, (f.w0 + f.w1) / 2, 0.08, 6, f.w1 - f.w0); }
  }
}

const LEDS = [
  { area: "b1", u: 40, y: Y.b1 + 2.6, w: B1.w0 + 0.2, W: 7, H: 0.7 }, { area: "b1", u: 0, y: Y.b1 + 2.6, w: B1.w0 + 0.2, W: 7, H: 0.7 },
  { area: "south", u: 25, y: Y.south + 3.2, w: 120.2, W: 9, H: 1.5 },
];
const make = (name: string, fn: (k: Kit) => void) => { const k = new Kit(name, undefined, 60); k.in(S.x, 0, S.z, A, () => fn(k)); return k.build(); };
function ledBoards(root: THREE.Group, area?: AreaId): Board[] {
  return LEDS.filter(l => !area || l.area === area).map(({ u, y, w, W, H }) => {
    const b = ledBoard(W, H), [x, z] = S.to(u, w); b.mesh.position.set(x, y, z); b.mesh.rotation.y = A; root.add(b.mesh); return b;
  });
}

/** One material batch per finish across all three K1 areas. The preview caps the unused shafts itself. */
export function previewBasement(k: Kit, low: boolean) {
  basement(k, true);
  for (const g of B1_GATES) gate(k, g);
  for (const e of EXITS) exit(k, e, low);
}

/** One area of the station alone, drawn by the same functions as the whole. `trackbed` is what the platforms share. */
export function buildArea(id: AreaId | "trackbed"): { group: THREE.Group; boards: Board[] } {
  const [kind, n] = id.split("-");
  const group = make(id, k => {
    if (kind === "trackbed") trackbed(k);
    else if (kind === "platform") { platform(k, +n!); flights(k, +n!); }
    else if (kind === "exit") exit(k, EXITS.find(e => e.id === n)!);
    else if (kind === "b1") { basement(k); for (const g of B1_GATES) gate(k, g); }
    else { southHall(k); gate(k, GATES[2]); }
  });
  if (id === "b1") group.add(mediaWall());
  group.add(movingSteps());
  return { group, boards: id === "trackbed" ? [] : ledBoards(group, id) };
}

export interface Station { group: THREE.Group; boards: Board[]; b1: THREE.Group }
/** The whole station. Areas share a kit per kind, which keeps the draw calls down. */
export function buildStation(): Station {
  const root = new THREE.Group(); root.name = "station";
  const part = (name: string, fn: (k: Kit) => void) => { const g = make(name, fn); root.add(g); return g; };
  part("platforms", k => { trackbed(k); ISLANDS.forEach((_, i) => platform(k, i)); });
  part("flights", k => ISLANDS.forEach((_, i) => flights(k, i)));
  const b1 = part("basement", basement); b1.add(mediaWall());
  part("gates", k => GATES.forEach(g => gate(k, g))); part("south", k => southHall(k)); part("exits", k => EXITS.forEach(e => exit(k, e)));
  root.add(movingSteps());
  return { group: root, boards: ledBoards(root), b1 };
}
export { poster, advert, M as FINISH, L as LAMP };
