// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Tokyo Station. The basement is the PLATEAU underground model (Chūō ward, 2025) used as is; the Chūō Line platform,
 * concourse, dome and front are drawn from general knowledge of the place, not surveyed, and joined for the walk.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Faces, outward, type Look } from "./city.ts";
import { Kit, glass, hash, lamp, material, seeded, text } from "./kit.ts";
import { Frame, Nav, type P2 } from "./nav.ts";
import { DOOR, LINES, TRACK, carCentres, doorOffsets, type Track } from "./plan.ts";
import { POSE, People, route, type Person } from "./people.ts";
import { nameplate } from "./ride.ts";
import { bench, flight, hang, jr, lightPanels, movingSteps, poster, shopfront, vending } from "./station.ts";
import { buildTrain } from "./trains.ts";

const O = new Frame(0, 0, 0);
export const T = { platform: 13, floor: 0, ceil: 4.4, hall: [0, 106] as P2, r: 17, front: 124, plaza: 232, stairDown: { x0: -20.5, x1: -17.3, z0: 52, z1: 62, y: -5 }, mesh: new THREE.Vector3(900, 0, 0) } as const;
/** Where the imported model says a visitor may stand. */
export const B1_SPAWN = { x: T.mesh.x - 30.376, y: -1.784, z: 2.075 };
const TOP = T.platform + 0.04, BELTS = [-0.6, 0.6] as const, STAIRW = [1.4, 3] as const, W0 = 20, W1 = 45;
const octagon = (r: number): P2[] => Array.from({ length: 8 }, (_, i) => { const a = ((i + 0.5) * Math.PI) / 4; return [T.hall[0] + (Math.cos(a) * r) / Math.cos(Math.PI / 8), T.hall[1] + (Math.sin(a) * r) / Math.cos(Math.PI / 8)] as P2; });
/** Platform and train centre; the track stops short of the dome. */
const MID = -25, N0 = -133, N1 = 83;
export const tokyoTrack = { no: 1, line: "chuo", ja: "新宿・高尾方面", en: "for Shinjuku, Takao", dir: 1, side: 1, u: TRACK, wc: MID, state: { offset: 0, doors: 1, open: true, visible: true } } as unknown as Track;

export function tokyoNav(nav: Nav) {
  const t = tokyoTrack, P = T.platform;
  nav.slab("platform", "platform", O, -4.3, 4.3, N0, N1, P, { holes: [O.rect(-1.3, 3.2, W0, W1)] });
  for (const s of [N0, N1]) nav.line(O, -4.3, s, 4.3, s, P, P + 3);
  nav.line(O, -4.3, N0, -4.3, N1, P, P + 3);
  let from = N0; for (const d of carCentres(t).flatMap(c => doorOffsets("chuo").map(k => c + k))) { nav.line(O, 4.3, from, 4.3, d - DOOR / 2, P, P + 3); nav.line(O, TRACK - 1.42, from, TRACK - 1.42, d - DOOR / 2, P, P + 3); from = d + DOOR / 2; } nav.line(O, 4.3, from, 4.3, N1, P, P + 3);
  nav.slab("train", "train", O, 4.3, TRACK + 1.42, MID - 100, MID + 100, TOP); nav.line(O, TRACK + 1.42, MID - 100, TRACK + 1.42, MID + 100, P, P + 3); for (const s of [MID - 100, MID + 100]) nav.line(O, 4.3, s, TRACK + 1.42, s, P, P + 3);
  // Down on the left belt, up on the right, stairs beside.
  nav.ramp("down", "stairs", O, -1.1, -0.1, W0, W1, P, 0, false, 0.75); nav.ramp("up", "stairs", O, 0.1, 1.1, W0, W1, P, 0, false, -0.75); nav.ramp("stair", "stairs", O, STAIRW[0], STAIRW[1], W0, W1, P, 0);
  for (const u of [-1.3, 0, 1.25, 3.2]) nav.line(O, u, W0, u, W1, 0, P + 1.1); nav.line(O, -1.3, W1, 3.2, W1, P - 1, P + 1.1);
  // Concourse, gates, dome.
  const s = T.stairDown; nav.slab("concourse", "concourse", O, -24, 24, 40, 90, 0, { holes: [O.rect(s.x0, s.x1, s.z0, s.z1), O.rect(-1.3, 3.2, 40, W1)] });
  nav.line(O, -24, 40, -1.3, 40, 0, 3); nav.line(O, 3.2, 40, 24, 40, 0, 3); for (const u of [-24, 24]) nav.line(O, u, 40, u, 90, 0, 3); nav.line(O, -24, 90, -6.5, 90, 0, 3); nav.line(O, 6.5, 90, 24, 90, 0, 3);
  for (let u = -9.5; u < 10; u++) nav.block(O, u - 0.11, u + 0.11, 73, 74.9, 0, 1.1); for (const e of [-1, 1]) nav.line(O, e * 9.5, 74, e * 24, 74, 0, 3);
  for (const u of [-13, 13]) for (const w of [50, 64, 82]) nav.block(O, u - 0.5, u + 0.5, w - 0.5, w + 0.5, 0, 3);
  nav.ramp("b1-stair", "stairs", O, s.x0, s.x1, s.z0, s.z1, 0, s.y); for (const u of [s.x0, s.x1]) nav.line(O, u, s.z0, u, s.z1, s.y, 1.1); nav.line(O, s.x0, s.z1, s.x1, s.z1, s.y, 1.1);
  const oct = octagon(T.r); nav.floor({ id: "dome", zone: "dome", poly: oct, a: 0, b: 0, c: 0 }); nav.slab("mouth", "dome", O, -6.5, 6.5, 88, 92, 0); nav.slab("porch", "dome", O, -5, 5, 121, 126, 0);
  oct.forEach((p, i) => { const q = oct[(i + 1) % 8]!, m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; const gate = Math.abs(m[0]!) < 1; if (!gate) return nav.wall(p, q, 0, 6); const h = m[1]! < T.hall[1] ? 6.4 : 4.9, a = p[0] < q[0] ? p : q, b = p[0] < q[0] ? q : p; nav.wall(a, [-h, a[1]], 0, 6); nav.wall([h, b[1]], b, 0, 6); });
  for (const u of [-5, 5]) nav.line(O, u, 122.6, u, T.front, 0, 6);
  nav.slab("plaza", "plaza", O, -110, 110, T.front, T.plaza, 0); nav.line(O, -110, T.front, -5, T.front, 0, 6); nav.line(O, 5, T.front, 110, T.front, 0, 6); nav.line(O, -110, T.plaza, 110, T.plaza, 0, 6); for (const u of [-110, 110]) nav.line(O, u, T.front, u, T.plaza, 0, 6);
}
/** Floors and walls straight from the model's triangles. */
export function meshNav(nav: Nav, floor: ArrayLike<number>, wall: ArrayLike<number>, at: { x: number; y: number; z: number }) {
  const v = (a: ArrayLike<number>, i: number) => [a[i * 3]! + at.x, a[i * 3 + 1]! + at.y, a[i * 3 + 2]! + at.z] as const;
  for (let i = 0; i < floor.length / 3; i += 3) {
    const [p, q, r] = [v(floor, i), v(floor, i + 1), v(floor, i + 2)], ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], wx = r[0] - p[0], wy = r[1] - p[1], wz = r[2] - p[2], nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    if (Math.abs(ny) < 1e-4 || Math.abs(ny) < 0.6 * Math.hypot(nx, ny, nz)) continue;
    nav.floor({ id: "b1", zone: "b1", poly: [[p[0], p[2]], [q[0], q[2]], [r[0], r[2]]], a: -nx / ny, b: -nz / ny, c: p[1] + (nx * p[0] + nz * p[2]) / ny });
  }
  for (let i = 0; i < wall.length / 3; i += 3) {
    const t = [v(wall, i), v(wall, i + 1), v(wall, i + 2)]; let a = t[0]!, b = t[1]!, d = -1; for (const [m, n] of [[0, 1], [1, 2], [2, 0]] as const) { const l = Math.hypot(t[m]![0] - t[n]![0], t[m]![2] - t[n]![2]); if (l > d) { d = l; a = t[m]!; b = t[n]!; } }
    const ys = t.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys); if (d > 0.05 && y1 - y0 > 0.5) nav.wall([a[0], a[2]], [b[0], b[2]], y0, y1);
  }
}

export interface Tokyo { group: THREE.Group; nav: Nav; frame: Frame; train: { group: THREE.Group; open: { value: number }; slide: number }; people: People; b1: Promise<void>; ready: { b1: boolean }; update(dt: number): void }
export function buildTokyo(low: boolean): Tokyo {
  const root = new THREE.Group(), nav = new Nav(), k = new Kit("tokyo"), P = T.platform, r = seeded(77); root.name = "tokyo"; tokyoNav(nav);
  const M = { steel: material("metal", { metal: 0.8, rough: 0.35 }), paint: material("plain", { rough: 0.5 }), rough: material("plain", { rough: 0.95 }), tile: material("tile", { rough: 0.28 }), granite: material("granite", { rough: 0.55 }), marble: material("marble", { rough: 0.14 }), brick: material("brick", { rough: 0.82 }), ceil: material("ceiling", { rough: 0.9 }), wood: material("wood", { rough: 0.5 }), louver: material("louver", { rough: 0.6 }), leaf: material("grass", { rough: 0.95 }), slate: material("panel", { rough: 0.6 }) };
  const L = lamp(2.5), warm = lamp(1.9), soft = lamp(1.2), world = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), color = LINES.chuo.color, orange = parseInt(color.slice(1), 16);
  // Platform and its high roof.
  for (const [x0, x1, z0, z1] of [[-4.3, 4.3, N0, W0], [-4.3, 4.3, W1, N1], [-4.3, -1.3, W0, W1], [3.2, 4.3, W0, W1]] as const) k.span(M.tile, 0xb9b6ae, x0, x1, P - 0.6, P, z0, z1);
  for (const s of [-1, 1]) { k.box(M.paint, 0xe8bd1c, s * 3.5, P + 0.006, MID, 0.3, 0.012, 216); k.box(M.paint, 0xeceae2, s * 4.22, P + 0.004, MID, 0.16, 0.012, 216); k.box(M.rough, 0x6b665f, s * TRACK, P - 1.4, -34, 3.2, 0.3, 240); for (const e of [-0.54, 0.54]) k.box(M.steel, 0x8d8379, s * TRACK + e, P - 1.12, -34, 0.07, 0.15, 240); k.box(M.granite, 0x9a978f, s * 8.2, P - 0.7, -34, 0.4, 2.6, 240); }
  k.box(M.rough, 0x84817a, 0, P - 1.9, -40, 17, 0.7, 160);
  for (let z = -128; z <= 76; z += 8) { for (const s of [-1, 1]) { if (z > W0 - 2 && z < W1 + 2) k.box(M.steel, 0xd4d6d3, s * 3.55 - (s < 0 ? -0.9 : 0), P + 2.4, z, 0.26, 4.8, 0.26); k.box(M.steel, 0xd4d6d3, s * 2.6, P + 4.95, z, 5.6, 0.2, 0.24, 0, 0, s * 0.12); } if (z <= W0 - 2 || z >= W1 + 2) k.box(M.steel, 0xd4d6d3, 0, P + 2.4, z, 0.42, 4.8, 0.42); for (const s of [-1, 1]) k.box(L, 0xfff6e8, s * 2.1, P + 4.4, z + 4, 0.2, 0.06, 6.4); }
  for (const s of [-1, 1]) k.box(M.louver, 0xe6e4dc, s * 3.1, P + 5.15, MID, 6.3, 0.08, 216, 0, 0, s * 0.12);
  for (let z = -115; z < 72; z += 23) if (z < W0 - 8 || z > W1 + 5) { k.in(0, P, z, Math.PI / 2, () => { for (const [e, ry] of [[0.09, 0], [-0.09, Math.PI]] as const) k.sign(0, 1.9, e, 3.2, 1.1, ry, "np-tokyo", nameplate({ ja: "東京", en: "Tokyo", no: "JC01" }, color, undefined, { ja: "神田", en: "Kanda", no: "JC02" }), { density: 240 }); k.box(M.paint, 0x2a3136, 0, 1.9, 0, 3.3, 1.2, 0.16); for (const e of [-1.3, 1.3]) k.rod(M.steel, 0x596168, e, 0.65, 0, 0.04, 1.3); }); bench(k, -0.9, P, z + 7, -Math.PI / 2, 5); nav.block(O, -1.3, -0.5, z + 5.6, z + 8.4, P, P + 1); vending(k, 0, P, z - 5, Math.PI / 2, z); nav.block(O, -0.5, 0.5, z - 5.6, z - 4.4, P, P + 2); hang(k, 0, P + 3.4, z + 12, 5, 0.62, 0, "ty-way", jr([{ ja: "1", en: "Track", tag: "JC", color }, { ja: "新宿・高尾方面", en: "for Shinjuku, Takao" }]), P + 4.9); }
  flight(k, 0, W0, W1, P, 0, 1, world, 0, STAIRW, [{ at: [-1.1, -0.1], dir: 1 }, { at: [0.1, 1.1], dir: -1 }]); void BELTS;
  for (const x of [-1.32, 3.22]) { k.box(glass(), 0xc6dadd, x, P + 0.55, (W0 + W1) / 2, 0.03, 1.1, W1 - W0); k.box(M.steel, 0xcfd4d6, x, P + 1.1, (W0 + W1) / 2, 0.06, 0.06, W1 - W0); k.box(M.paint, 0xe9e6de, x, P / 2 + 1.7, (W0 + W1) / 2, 0.1, P - 4.6, W1 - W0 + 0.2); } k.box(glass(), 0xc6dadd, 0.95, P + 0.55, W1, 4.5, 1.1, 0.03);
  // Concourse.
  const s = T.stairDown; for (const [x0, x1, z0, z1] of [[-24, 24, 40, s.z0], [-24, s.x0, s.z0, s.z1], [s.x1, 24, s.z0, s.z1], [-24, 24, s.z1, 90]] as const) k.span(M.marble, 0xd8d3c8, x0, x1, -0.3, 0, z0, z1);
  for (const [x0, x1, z0, z1] of [[-24, -1.3, 40, 90], [3.2, 24, 40, 90], [-1.3, 3.2, W1, 90]] as const) k.span(M.ceil, 0xefeee8, x0, x1, T.ceil, T.ceil + 0.2, z0, z1);
  lightPanels(k, -24, 24, 47, 90, T.ceil, 6, 3.4); for (let w = 48; w < 90; w += 7) k.box(M.wood, 0xb98a5b, 0, T.ceil - 0.06, w, 46, 0.1, 0.5);
  for (const e of [-1, 1]) k.span(M.paint, 0xf0ede5, e > 0 ? 24 : -24.2, e > 0 ? 24.2 : -24, 0, T.ceil, 40, 90); k.span(M.paint, 0xf0ede5, -24, -1.3, 0, T.ceil, 39.8, 40); k.span(M.paint, 0xf0ede5, 3.2, 24, 0, T.ceil, 39.8, 40); for (const e of [-1, 1]) k.span(M.marble, 0xb99f86, e > 0 ? 6.5 : -24, e > 0 ? 24 : -6.5, 0, T.ceil + 1, 89.8, 90.2);
  for (const u of [-13, 13]) for (const w of [50, 64, 82]) { k.box(M.marble, 0x9c8a74, u, T.ceil / 2, w, 1, T.ceil, 1); k.box(warm, 0xffe5bd, u, T.ceil - 0.3, w, 1.1, 0.08, 1.1); for (let q = 0; q < 4; q++) k.sign(u + Math.sin((q * Math.PI) / 2) * 0.51, 1.7, w + Math.cos((q * Math.PI) / 2) * 0.51, 0.8, 1.5, (q * Math.PI) / 2, `ty-p${(q + w) % 6}`, poster(q + w)); }
  for (let i = 0; i < 4; i++) { shopfront(k, 23.9, 0, 46 + i * 7.4, -Math.PI / 2, 6.8, 3.4, i + 2); if (i !== 1 && i !== 2) shopfront(k, -23.9, 0, 46 + i * 7.4, Math.PI / 2, 6.8, 3.4, i + 5); } nav.block(O, 21.6, 24, 42.5, 72, 0, 3); nav.block(O, -24, -21.6, 42.5, 49.5, 0, 3);
  for (let u = -9.5; u < 10; u++) { k.box(M.slate, 0xd9dcdc, u, 0.48, 74, 0.2, 0.96, 1.8); k.box(M.paint, 0x2a3136, u, 0.98, 74, 0.215, 0.05, 1.84); for (const e of [-1, 1]) k.box(lamp(2), u % 3 === 0.5 ? 0xff4030 : 0x35e07a, u, 0.86, 74 + e * 0.905, 0.12, 0.1, 0.012); }
  for (const e of [-1, 1]) { k.span(M.paint, 0xe7e3d9, e > 0 ? 9.6 : -24, e > 0 ? 24 : -9.6, 0, 1.2, 73.9, 74.1); k.box(glass(), 0xc6dadd, e * 16.8, 2, 74, 14.4, 1.6, 0.04); }
  k.box(M.paint, 0x1b2125, 0, 3.1, 74, 19, 0.8, 0.2); k.sign(0, 3.1, 0.106 + 74, 10, 0.7, 0, "ty-in", jr([{ ja: "中央線 1・2番線", en: "Chūō Line  Tracks 1–2", tag: "JC", color }, { ja: "丸の内中央口", en: "Marunouchi Central Gate" }])); k.sign(0, 3.1, 73.894, 10, 0.7, Math.PI, "ty-out", jr([{ ja: "丸の内口・ドーム", en: "Marunouchi Exit · Dome", exit: true }]));
  // Stairs down to the surveyed basement.
  flight(k, (s.x0 + s.x1) / 2, s.z0, s.z1, 0, s.y, 1, world, 0, [-1.6, 1.6], []); for (const x of [s.x0, s.x1]) { k.box(glass(), 0xc6dadd, x, 0.55, (s.z0 + s.z1) / 2, 0.03, 1.1, s.z1 - s.z0); k.box(M.steel, 0xcfd4d6, x, 1.1, (s.z0 + s.z1) / 2, 0.06, 0.06, s.z1 - s.z0); k.box(M.tile, 0xe6e2d8, x, -2.6, (s.z0 + s.z1) / 2, 0.1, 4.8, s.z1 - s.z0); } k.box(soft, 0xfff0d4, (s.x0 + s.x1) / 2, -3.6, s.z1 + 0.1, 3.2, 2.8, 0.06); k.box(glass(), 0xc6dadd, (s.x0 + s.x1) / 2, 0.55, s.z1, 3.2, 1.1, 0.03);
  hang(k, (s.x0 + s.x1) / 2, 2.8, s.z0 - 0.3, 3.4, 0.6, Math.PI, "ty-b1", jr([{ ja: "↓ B1 地下街", en: "Underground (PLATEAU)", exit: true }]), T.ceil);
  // Dome hall: eight pale-yellow bays, relief medallions, a coffered cupola.
  const oct = octagon(T.r), H = 15; k.put("cyl", M.marble, 0xd7cdbb, 0, -0.15, T.hall[1], T.r * 2.17, 0.3, T.r * 2.17); for (let q = 0; q < 8; q++) { const a = (q * Math.PI) / 4; k.box(M.marble, q % 2 ? 0x7d5a48 : 0xa78a6c, Math.sin(a) * 6.4, 0.006, T.hall[1] + Math.cos(a) * 6.4, 0.7, 0.012, 9, a); } k.put("cyl", M.marble, 0x6e4a3b, 0, 0.004, T.hall[1], 4.6, 0.012, 4.6); k.put("cyl", M.marble, 0xe9dfca, 0, 0.008, T.hall[1], 3.4, 0.012, 3.4);
  oct.forEach((p, i) => { const q = oct[(i + 1) % 8]!, m: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], a = Math.atan2(T.hall[0] - m[0], T.hall[1] - m[1]), w = Math.hypot(q[0] - p[0], q[1] - p[1]), gate = Math.abs(m[0]) < 1; k.in(m[0], 0, m[1], a, () => {
    const cream = 0xd8c99f, white = 0xebe6da, gw = gate ? (m[1] < T.hall[1] ? 6.4 : 4.9) : 0;
    if (gate) for (const e of [-1, 1]) k.box(M.paint, cream, e * (gw + (w / 2 - gw) / 2), 2.6, -0.1, w / 2 - gw, 5.2, 0.3); else { k.box(M.paint, cream, 0, 2.6, -0.1, w, 5.2, 0.3); for (const e of [-1, 0, 1]) { k.box(M.wood, 0x6d4630, e * 3.6, 1.5, 0.08, 2.2, 3, 0.1); k.box(warm, 0xffe0a8, e * 3.6, 1.7, 0.14, 1.7, 2.2, 0.03); k.box(M.wood, 0x6d4630, e * 3.6, 1.7, 0.17, 0.08, 2.2, 0.04); } }
    k.box(M.paint, white, 0, 5.4, 0.05, w, 0.5, 0.6); k.box(M.paint, cream, 0, 8.2, -0.1, w, 5.2, 0.3); for (let e = -2; e <= 2; e++) { k.box(M.paint, white, e * 2.5, 8, 0.08, 1.9, 3.6, 0.1); k.box(soft, 0xffe7bd, e * 2.5, 7.9, 0.14, 1.4, 3, 0.02); k.box(M.paint, white, e * 2.5, 7.9, 0.17, 0.07, 3, 0.03); k.box(M.paint, white, e * 2.5, 8.3, 0.17, 1.4, 0.07, 0.03); } for (let e = 0; e < 14; e++) k.rod(M.paint, white, -w / 2 + 0.6 + e * (w / 14), 6.2, 0.5, 0.05, 0.9); k.box(M.paint, white, 0, 6.7, 0.5, w, 0.1, 0.18);
    k.box(M.paint, white, 0, 11, 0.1, w, 0.5, 0.8); k.box(M.paint, 0xd2c08e, 0, 13, -0.1, w, 3.6, 0.3); k.put("ball", M.paint, white, 0, 13.1, 0.06, 2.1, 2.1, 0.3); k.put("ball", M.paint, 0xb98d4a, 0, 13.1, 0.16, 1.3, 1.3, 0.3); for (const e of [-1, 1]) k.box(M.paint, white, e * 3.6, 13.1, 0.08, 2.4, 1.6, 0.12); k.box(M.paint, white, 0, H, 0.2, w, 0.45, 1);
    for (const e of [-1, 1]) { k.box(M.paint, white, e * (w / 2 - 0.1), H / 2, 0.15, 0.7, H, 0.6); k.box(M.paint, 0xb98d4a, e * (w / 2 - 0.1), 10.4, 0.42, 0.8, 0.4, 0.2); } k.box(warm, 0xffdf9e, 0, 11.32, 0.4, w - 1, 0.06, 0.1); k.box(warm, 0xffdf9e, 0, H + 0.28, 0.6, w - 1, 0.06, 0.12);
    for (let c = 0; c < 7; c++) { const t0 = c / 7, ang = (t0 * Math.PI) / 2, rr = T.r * Math.cos(ang), yy = H + 11 * Math.sin(ang), nx = T.r * Math.cos(ang + 0.224), ny = H + 11 * Math.sin(ang + 0.224), ww = w * Math.cos(ang), len = Math.hypot(rr - nx, ny - yy) + 0.12; k.box(M.paint, c % 2 ? 0xded1ab : 0xd3c497, 0, (yy + ny) / 2, T.r - (rr + nx) / 2, ww + 0.1, len, 0.25, 0, Math.atan2(rr - nx, ny - yy)); k.box(M.paint, white, 0, (yy + ny) / 2, T.r - (rr + nx) / 2 + 0.16, 0.3, len, 0.14, 0, Math.atan2(rr - nx, ny - yy)); }
  }); });
  k.put("cyl", soft, 0xfff2cf, 0, H + 10.7, T.hall[1], 6.5, 0.2, 6.5); k.sign(0, 6.6, 90.6, 9, 0.8, 0, "ty-gate", jr([{ ja: "丸の内中央改札", en: "Marunouchi Central Gate", tag: "JR", color: "#3b9e3f" }]));
  for (const e of [-1, 1]) k.span(M.paint, 0xf0dfae, e > 0 ? 5 : -5.3, e > 0 ? 5.3 : -5, 0, 5.2, 121.5, T.front); k.span(M.marble, 0xd7cdbb, -5, 5, -0.3, 0.002, 121, 126); k.span(M.paint, 0xf7f3e8, -5, 5, 5, 5.3, 121.5, T.front);
  front(k, M, warm, soft, oct);
  // Forecourt, ginkgo avenue, office towers.
  k.box(M.granite, 0xb7b1a5, 0, -0.16, (T.front + T.plaza) / 2, 300, 0.3, T.plaza - T.front); k.box(M.granite, 0xd9d3c4, 0, -0.004, 180, 26, 0.012, 108); for (const e of [-1, 1]) { k.box(material("asphalt", { rough: 0.9 }), 0x55585b, e * 62, 0.004, 178, 70, 0.012, 14); for (let q = 0; q < 12; q++) k.box(M.paint, 0xf2efe6, e * (30 + q * 6), 0.014, 178, 3, 0.012, 0.16); for (let z = 146; z < 230; z += 9) { const x = e * 17, h = 1.5; k.rod(M.wood, 0x5b4636, x, 2.4, z, 0.17, 4.8); for (let c = 0; c < 8; c++) k.put("leaf", M.leaf, [0xd9b02e, 0xc79a26, 0xe3c24a][c % 3]!, x + Math.cos(c * 2.4) * 0.8, 4.4 + (c % 4) * 0.95, z + Math.sin(c * 2.4) * 0.8, 2.3 * h, 2 * h, 2.3 * h, c); nav.block(O, x - 0.3, x + 0.3, z - 0.3, z + 0.3, 0, 3); if ((z - 146) % 18 === 0) { k.rod(M.steel, 0x2f3a3c, e * 13.4, 2, z + 4, 0.06, 4); k.put("ball", warm, 0xffe3b0, e * 13.4, 4.2, z + 4, 0.5, 0.6, 0.5); } } for (let q = 0; q < 3; q++) { k.box(M.leaf, 0x6f9450, e * (34 + q * 20), 0.12, 148, 16, 0.24, 14); nav.block(O, e > 0 ? 26 + q * 20 : -42 - q * 20, e > 0 ? 42 + q * 20 : -26 - q * 20, 141, 155, 0, 1); } }
  const f = new Faces(); for (const [x, z, w, d, h, c] of [[-52, 262, 62, 40, 178, 0x9aa5ab], [52, 262, 62, 40, 197, 0x8d989f], [-130, 250, 60, 50, 160, 0xa9a49a], [130, 250, 60, 50, 150, 0x7f8c95], [-60, 330, 70, 50, 120, 0xb1aba0], [66, 336, 70, 50, 140, 0x95a0a6], [-150, 170, 40, 70, 130, 0x8f9a9f], [150, 170, 40, 70, 200, 0xa3adb2], [0, 420, 120, 30, 34, 0x6f7a6a], [-90, -40, 60, 120, 110, 0x9aa5ab], [95, -30, 60, 130, 140, 0x8a959c], [-100, -190, 80, 60, 160, 0xa9a49a], [100, -190, 80, 60, 120, 0x95a0a6]] as const) { const ring = outward([[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]]), look: Look = { color: c, p: [4, 1.8, 0.8, 0.7], style: 1 + (h % 2), lit: 0.62, shop: 1 }; ring.forEach((p, i) => f.wall(p, ring[(i + 1) % 4]!, 0, h, look, r(), h)); }
  root.add(f.mesh()); root.add(k.build()); root.add(movingSteps(0.75));
  const train = buildTrain("chuo", tokyoTrack); train.group.position.set(TRACK, P - 1.1, MID); root.add(train.group); train.open.value = train.slide;
  const crowd: Person[] = []; for (let i = 0; i < (low ? 20 : 70); i++) { const z = -115 + r() * 190; if (z > W0 - 3 && z < W1 + 3) continue; crowd.push({ x: (r() > 0.5 ? 1 : -1) * (2 + r() * 0.9), y: P, z, ry: r() * 6.28, pose: r() > 0.5 ? POSE.stand : POSE.phone, speed: 1 }); }
  for (let i = 0; i < (low ? 12 : 48); i++) { const x = -8 + r() * 16, y = 0; crowd.push({ x, y, z: 60, ry: 0, pose: POSE.walk, speed: 0.9 + r() * 0.5, path: i % 3 ? route([{ x: x * 0.6, y, z: 93 }, { x: x * 0.5, y, z: 116 }, { x: x * 0.45, y, z: 126 }, { x: x * 2, y, z: 170 }, { x: x * 1.2, y, z: 222 }, { x: x * 1.2 + 2, y, z: 222 }, { x: x * 2 + 2, y, z: 170 }, { x: x * 0.45 + 0.5, y, z: 126 }, { x: x * 0.5 + 0.5, y, z: 116 }, { x: x * 0.6 + 0.4, y, z: 93 }]) : route([{ x: -11, y, z: 47 + i * 0.4 }, { x: 19, y, z: 49 + i * 0.4 }, { x: 19, y, z: 50 + i * 0.4 }, { x: -11, y, z: 48 + i * 0.4 }]), s: r() * 100 }); }
  const people = new People(crowd, low, 9); root.add(people.group);
  // The surveyed basement, dressed.
  let below: People | null = null; const ready = { b1: false }, b1 = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}grand/tokyo-b1.glb`).then(({ scene }) => {
    const dress: Record<string, [THREE.Material, number]> = { floor: [material("tile", { rough: 0.24, side: THREE.DoubleSide }), 0x91887a], wall: [material("panel", { rough: 0.4, side: THREE.DoubleSide }), 0xd6c3a2], ceiling: [material("lumen", { rough: 0.9, side: THREE.DoubleSide }), 0xf2f0ea], door: [material("metal", { rough: 0.4, metal: 0.5, side: THREE.DoubleSide }), 0x9aa6ab], window: [glass(), 0xcfe0e4], fitment: [material("plain", { rough: 0.5, side: THREE.DoubleSide }), 0xd2ccbf] }, tri: Record<string, ArrayLike<number>> = {};
    scene.updateMatrixWorld(true); scene.traverse(o => { if (!(o instanceof THREE.Mesh)) return; const d = dress[o.name]; if (!d) return; const g = (o.geometry as THREE.BufferGeometry).index ? (o.geometry as THREE.BufferGeometry).toNonIndexed() : (o.geometry as THREE.BufferGeometry); g.computeVertexNormals(); const m = new THREE.InstancedMesh(g, d[0], 1); m.setMatrixAt(0, new THREE.Matrix4().setPosition(T.mesh)); m.setColorAt(0, new THREE.Color(d[1])); m.receiveShadow = true; m.frustumCulled = false; root.add(m); tri[o.name] = g.getAttribute("position").array; });
    meshNav(nav, tri.floor!, tri.wall!, T.mesh); ready.b1 = true;
    const q = new Kit("tokyo-b1"); q.in(B1_SPAWN.x, B1_SPAWN.y, B1_SPAWN.z, Math.atan2(-0.383, -0.924) + Math.PI, () => { q.box(material("plain", { rough: 0.5 }), 0x20262b, 0, 2.2, -1.2, 3.2, 0.62, 0.1); q.sign(0, 2.2, -1.14, 3, 0.5, 0, "b1-back", jr([{ ja: "↑ 丸の内・中央線", en: "Up to Marunouchi / Chūō Line", exit: true }])); q.sign(0, 2.2, -1.26, 3, 0.5, Math.PI, "b1-back", jr([{ ja: "↑ 丸の内・中央線", en: "Up to Marunouchi / Chūō Line", exit: true }])); for (const e of [-1.45, 1.45]) q.rod(material("metal", { metal: 0.8, rough: 0.35 }), 0x9aa3a7, e, 1.1, -1.2, 0.04, 2.2); }); 
    below = dressB1(q, nav, tri.wall!, low); root.add(q.build(), below.group);
  });
  void text; void orange;
  return { group: root, nav, frame: O, train, people, b1, ready, update: dt => { people.update(dt); below?.update(dt); } };
}

/** People on lines that are known to be walkable, and light boxes on walls that face walkable floor. Invented; only the shell is surveyed. */
function dressB1(k: Kit, nav: Nav, wall: ArrayLike<number>, low: boolean): People {
  const r = seeded(41), pts = [{ ...B1_SPAWN }], crowd: Person[] = [], frame = material("metal", { metal: 0.8, rough: 0.35 });
  for (let i = 0; i < 2600 && pts.length < 260; i++) {
    const a = pts[Math.floor(r() * pts.length)]!, t = r() * 6.283, d = 5 + r() * 12, x = a.x + Math.cos(t) * d, z = a.z + Math.sin(t) * d, f = nav.at(x, z, a.y); if (!f || !nav.clear(x, z, f.y, 0.8)) continue;
    const b = { x, y: f.y, z }; if (!nav.straight(a, b)) continue; pts.push(b);
    if (d > 9 && crowd.length < (low ? 24 : 80)) { const way = route([a, b, { ...b, x: b.x + 0.01 }, { ...a, x: a.x + 0.01 }]); crowd.push({ ...a, ry: 0, pose: POSE.walk, speed: 0.8 + r() * 0.4, path: way, s: r() * way.total, side: 0.35 }); } else if (r() < 0.12) crowd.push({ ...b, ry: r() * 6.283, pose: r() > 0.5 ? POSE.stand : POSE.phone, speed: 1 });
  }
  const hung: P2[] = [];
  for (let i = 0; i + 8 < wall.length && hung.length < 70; i += 9) {
    const xs = [wall[i]!, wall[i + 3]!, wall[i + 6]!], ys = [wall[i + 1]!, wall[i + 4]!, wall[i + 7]!], zs = [wall[i + 2]!, wall[i + 5]!, wall[i + 8]!], lo = Math.min(...ys), hi = Math.max(...ys); let e = 0; for (const q of [1, 2]) if (Math.hypot(xs[q]! - xs[0]!, zs[q]! - zs[0]!) > Math.hypot(xs[e]! - xs[0]!, zs[e]! - zs[0]!)) e = q;
    const l = Math.hypot(xs[e]! - xs[0]!, zs[e]! - zs[0]!); if (hi - lo < 2.2 || l < 2.4) continue; const tx = (xs[e]! - xs[0]!) / l, tz = (zs[e]! - zs[0]!) / l, x = (xs[e]! + xs[0]!) / 2 + T.mesh.x, z = (zs[e]! + zs[0]!) / 2 + T.mesh.z, y = lo + T.mesh.y; if (hung.some(p => Math.hypot(p[0] - x, p[1] - z) < 6)) continue;
    for (const s of [-1, 1]) { const nx = -tz * s, nz = tx * s; if (!nav.at(x + nx * 0.9, z + nz * 0.9, y, 0.6) || !nav.clear(x + nx * 0.9, z + nz * 0.9, y, 0.5)) continue; hung.push([x, z]); const n = hash(`${x}`) % 12; k.in(x + nx * 0.05, y + 1.45, z + nz * 0.05, Math.atan2(nx, nz), () => { k.box(frame, 0x4a4f52, 0, 0, 0, 1.52, 1.92, 0.08); k.sign(0, 0, 0.045, 1.4, 1.8, 0, `b1-${n}`, poster(n)); }); break; }
  }
  return new People(crowd, low, 23);
}

/** Red brick, white bands, slate mansards and two domes: the 1914 front in outline, not a measured drawing. */
function front(k: Kit, M: Record<"paint" | "brick" | "slate" | "granite" | "steel", THREE.Material>, warm: THREE.Material, soft: THREE.Material, _: P2[]) {
  const B = 0x9c4a35, W = 0xefe9dc, S = 0x4a5257, z = T.front;
  for (const [a, b] of [[-108, -5.2], [5.2, 108]] as const) { const n = Math.round((b - a) / 5.14), w = (b - a) / n; const out = a < 0 ? -20 : 20, near: [number, number] = a < 0 ? [out, b] : [a, out], far: [number, number] = a < 0 ? [a, out] : [out, b]; k.span(M.brick, B, far[0], far[1], 0, 14, z - 10, z - 0.25); k.span(M.brick, B, near[0], near[1], 0, 14, z - 0.9, z - 0.25);
    for (let i = 0; i < n; i++) k.in(a + w * (i + 0.5), 0, z - 0.25, 0, () => { k.box(M.granite, 0xb9b3a6, 0, 0.5, 0.12, w, 1, 0.3); for (const [y, h] of [[2.9, 2.8], [7.4, 2.9], [11.4, 2.3]] as const) { k.box(M.paint, W, 0, y, 0.06, 2.3, h + 0.5, 0.16); k.box(soft, i % 4 === 1 ? 0x59636b : 0xffd79a, 0, y, 0.12, 1.7, h, 0.08); k.box(M.paint, W, 0, y, 0.18, 0.09, h, 0.05); k.box(M.paint, W, 0, y + h * 0.16, 0.18, 1.7, 0.09, 0.05); k.box(M.paint, W, 0, y + h / 2 + 0.36, 0.16, 2.6, 0.18, 0.34); } for (const y of [1.9, 3.7, 6.5, 8.3, 10.6, 12]) for (const e of [-1, 1]) k.box(M.paint, W, e * (w / 2 - 0.55), y, 0.03, 1.1, 0.26, 0.08); k.box(M.paint, W, 0, 5.25, 0.14, w, 0.42, 0.5); k.box(M.paint, W, 0, 9.35, 0.1, w, 0.26, 0.36); k.box(M.paint, W, 0, 13.6, 0.2, w, 0.7, 0.8); if (Math.abs(a + w * (i + 0.5)) > 20) k.box(M.slate, S, 0, 15.6, -1.4, w, 4.2, 0.3, 0, -0.62); else k.box(M.slate, S, 0, 15.4, 0, w, 3, 0.4); if (i % 2) { k.box(M.paint, W, 0, 15.3, 0, 1.7, 2.2, 1.8); k.box(soft, 0xffd79a, 0, 15.2, 0.91, 1, 1.4, 0.04); k.box(M.slate, S, 0, 16.6, 0, 2.1, 0.2, 2.1); } k.box(warm, 0xffcf8a, 0, 5.56, 0.42, w - 0.4, 0.05, 0.08); });
    k.span(M.slate, S, far[0], far[1], 17, 17.4, z - 10, z - 2.4); }
  // Centre pavilion.
  k.in(0, 0, z, 0, () => { for (const e of [-1, 1]) { k.box(M.brick, B, e * 7, 8, 0.3, 3.6, 16, 1.4); for (let y = 1.2; y < 16; y += 1.7) k.box(M.paint, W, e * 7, y, 0.36, 3.8, 0.34, 1.5); } k.box(M.brick, B, 0, 11, 0.2, 10.6, 10, 0.8); k.box(M.paint, W, 0, 5.6, 0.7, 11, 0.7, 1.4); for (let e = -2; e <= 2; e++) { k.box(M.paint, W, e * 2, 10, 0.6, 1.6, 5.6, 0.2); k.box(soft, 0xffdca0, e * 2, 10, 0.72, 1.1, 4.8, 0.05); } k.box(M.paint, W, 0, 16.2, 0.6, 18.6, 0.8, 2.2); k.box(M.slate, S, 0, 19, 0.5, 17, 5, 0.6); k.sign(0, 5.6, 1.41, 5.4, 0.56, 0, "ty-name", (g, w, h) => { g.fillStyle = "#efe9dc"; g.fillRect(0, 0, w, h); text(g, "東京駅　Tokyo Station", w / 2, h / 2, h * 0.62, "#3a2a22", { align: "center", weight: 700 }); }, { density: 200 }); });
  // Domes at both wings and over the hall.
  for (const [x, zz, r] of [[-62, z - 6, 10], [62, z - 6, 10]] as const) { for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; k.in(x + Math.sin(a) * r, 0, zz + Math.cos(a) * r, a, () => { k.box(M.brick, B, 0, 10, -0.6, 8.4, 20, 1.2); for (const y of [2.6, 5.4, 9.4, 13.7, 18]) k.box(M.paint, W, 0, y, 0.05, 8.5, 0.4, 0.3); for (const y of [7.4, 11.5]) for (const e of [-2.2, 0, 2.2]) { k.box(M.paint, W, e, y, 0.04, 1.6, 2.8, 0.16); k.box(soft, 0xffd79a, e, y, 0.1, 1.1, 2.3, 0.08); } k.put("cyl", M.paint, W, 0, 16, 0.1, 2.1, 0.3, 2.1, 0, Math.PI / 2); k.put("cyl", soft, 0xffe2ae, 0, 16, 0.2, 1.6, 0.3, 1.6, 0, Math.PI / 2); k.box(M.paint, W, 0, 20.1, 0.1, 8.9, 0.6, 1.4); }); }
    k.put("cone", M.slate, S, x, 24.4, zz, r * 2.1, 8.2, r * 2.1); k.put("cyl", M.paint, W, x, 28.7, zz, r * 1.45, 0.5, r * 1.45); k.put("ball", M.slate, S, x, 28.8, zz, r * 1.35, 7, r * 1.35); k.put("cyl", M.paint, W, x, 33, zz, 2, 1.8, 2); k.put("cone", M.slate, S, x, 34.6, zz, 2.2, 1.6, 2.2); k.rod(M.steel, 0xb9a06a, x, 36.6, zz, 0.07, 2.8); }
}
