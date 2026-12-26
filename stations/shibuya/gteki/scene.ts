// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Shibuya Station for the Explorer: PLATEAU shells and underground passages, with the Yamanote island, the halls under it,
 * the Hachiko square and the scramble crossing drawn by GTEki. Everything drawn is illustrative (see gteki/station.json coverage).
 */
import type * as THREE from "three";
import type { BuildScene, OpeningPose } from "@gteki/scene-api";
import { coaches, lamp, neutral, rng, text, tree } from "../../shared/plateau-city/parts.ts";
import { startStation } from "../../shared/plateau-city/station.ts";
import city from "../data/city.json" with { type: "json" };
import { AXIS_DEG, CEILING, CROSSING, DECK, FLOOR, GATES, HACHIKO, HALLS, hallBays, ISLAND, ORIGIN, PLATFORM_LENGTH, sides, SQUARE, STAIR_RUN, STAIR_W, toEnu, VIADUCT } from "../scene/layout.ts";

const STORES = [
  { id: "shibuya-scramble-square", name: { ja: "渋谷スクランブルスクエア", en: "Shibuya Scramble Square" }, floors: [] },
  { id: "shibuya-hikarie", name: { ja: "渋谷ヒカリエ", en: "Shibuya Hikarie" }, floors: [] },
  { id: "shibuya-stream", name: { ja: "渋谷ストリーム", en: "Shibuya Stream" }, floors: [] },
];

/** Big street screens: moving colour only, no picture, text or brand. */
const SCREEN = /* glsl */`varying vec2 vUv; uniform float uTime; uniform float uSeed;
void main(){
  float t=uTime*.22+uSeed;
  float warm=uSeed/9.;
  float x=mix(vUv.x,1.-vUv.x,step(6.,uSeed))+.09*sin(t);
  float y=vUv.y+.05*cos(t+uSeed);
  vec3 sky=mix(vec3(.22,.74,.72),vec3(1.,.54,.32),warm);
  vec3 paper=mix(vec3(.98,.84,.49),vec3(1.,.81,.64),warm);
  vec3 mid=mix(vec3(.04,.36,.52),vec3(.58,.15,.26),warm);
  float bend=x-.24-.45*warm;
  vec3 c=mix(sky,paper,smoothstep(.69,.71,y+.65*bend*bend));
  c=mix(c,mid,smoothstep(.09,.11,x*.54-y+.35+.08*sin(t+2.)));
  c=mix(c,vec3(.035,.075,.19),smoothstep(.42,.44,.9*(x-.85)*(x-.85)+.58-y));
  vec2 e=smoothstep(vec2(0.),vec2(.012,.02),vUv)*smoothstep(vec2(0.),vec2(.012,.02),1.-vUv);
  gl_FragColor=vec4(c*e.x*e.y,1.);
  #include <colorspace_fragment>
}`;

/** First view of a visit: Hachiko and the crossing. */
export const openingPose: OpeningPose = {
  position: { x: -50, y: 60, z: 15.1 },
  desktop: { heading: 318, distance: 3.2, height: 1, pitch: 5, fov: 62, shoulder: 0.25 },
  phone: { heading: 318, distance: 3, height: 0.95, pitch: 4, fov: 66, shoulder: 0.15 },
};

export const buildScene: BuildScene = async ctx => {
  const s = await startStation(ctx, "shibuya", { axisDeg: AXIS_DEG, x: ORIGIN.x, z: -ORIGIN.y }, f => {
    const plaza = (x0: number, z0: number, x1: number, z1: number) => { const [x, z] = f.world((x0 + x1) / 2, (z0 + z1) / 2); return [x, z, (x1 - x0) / 2, (z1 - z0) / 2, f.yaw] as const; };
    return { radiusM: 480, accent: 0x2b8f7b, plazas: [...HALLS.map(r => plaza(...r)), [(SQUARE.x0 + SQUARE.x1) / 2, -(SQUARE.y0 + SQUARE.y1) / 2, (SQUARE.x1 - SQUARE.x0) / 2, (SQUARE.y1 - SQUARE.y0) / 2, 0], plaza(24, 34, 34, 50)] };
  });
  const { T, low, root, g, b, over, signs, street, streetSigns, extras, slab, walls } = s;

  // ---- halls, gates, shopfronts
  s.hallWalls(sides(), FLOOR, () => ({ top: CEILING, color: 0xeceae4 }), CEILING);
  for (const h of HALLS) s.hallCeiling(h, FLOOR, CEILING, (x, z) => !GATES.some(q => Math.abs(q.x - x) < 3 && Math.abs(q.z - z) < 8) && Math.abs(x) > 4);
  for (const q of GATES) s.gate(q, FLOOR);
  s.shopfronts(hallBays(), FLOOR, city.bays);

  // ---- the shared island: outer loop west, inner loop east. Track numbers are unconfirmed, so signs show JY.
  s.boarding({ x: ISLAND.x, width: ISLAND.width, stairZ: ISLAND.stairZ, dir: ISLAND.dir, stairW: STAIR_W, run: STAIR_RUN, floor: FLOOR, deck: DECK, length: PLATFORM_LENGTH }, {
    key: "stairs-jy", w: 3.8, draw: (c, W, H) => {
      c.fillStyle = "#14181c"; c.fillRect(0, 0, W, H); c.fillStyle = "#82c737"; c.fillRect(0, 0, W * 0.15, H); text(c, "JY", W * 0.075, H * 0.54, H * 0.6, "#101723", "center", undefined, 800);
      text(c, "山手線　新宿・池袋方面 ／ 品川・東京方面", W * 0.175, H * 0.36, H * 0.34, "#fff", "left", W * 0.8, 800); text(c, "Yamanote Line  for Shinjuku & Ikebukuro / Shinagawa & Tokyo", W * 0.175, H * 0.76, H * 0.2, "#c9d3da", "left", W * 0.8, 600);
    },
  }, {
    station: "shibuya", number: 2, twin: 1, turn: false, phase: 9,
    guide: { station: { ja: "渋谷", en: "Shibuya" }, rows: [{ number: "JY", line: { ja: "山手線 内回り", en: "Yamanote Line, inner loop" }, code: "JY20", color: "#82c737", direction: { ja: "品川・東京方面", en: "for Shinagawa & Tokyo" } }] },
  });
  const head = ISLAND.stairZ + STAIR_RUN;
  for (let z = head + 16; z < head + PLATFORM_LENGTH - 6; z += 24) for (const [e, loop, ja, en] of [[-1, "外回り", "新宿・池袋方面", "for Shinjuku & Ikebukuro"], [1, "内回り", "品川・東京方面", "for Shinagawa & Tokyo"]] as const) {
    over.box(e * 3.6, DECK + 2.95, z, 2.9, 0.62, 0.12, 0x20262b, "metal"); for (const q of [-1.2, 1.2]) over.rod(e * 3.6 + q, DECK + 3.5, z, 0.02, 0.6, 0x7d8890, "metal");
    for (const yaw of [0, Math.PI]) signs.add(`loop-${e}`, 2.8, 0.52, e * 3.6, DECK + 2.95, z + (yaw ? -0.07 : 0.07), yaw, 200, (c, W, H) => {
      c.fillStyle = "#14181c"; c.fillRect(0, 0, W, H); c.fillStyle = "#82c737"; c.fillRect(0, 0, W * 0.18, H); text(c, "JY", W * 0.09, H * 0.54, H * 0.62, "#101723", "center", undefined, 800);
      text(c, `山手線 ${loop}　${ja}`, W * 0.21, H * 0.36, H * 0.36, "#fff", "left", W * 0.76, 800); text(c, `Yamanote Line  ${en}`, W * 0.21, H * 0.76, H * 0.22, "#c9d3da", "left", W * 0.76, 600);
    });
  }

  // ---- viaduct, its piers and the Saikyo side tracks
  const ballast = neutral(new T.MeshStandardMaterial({ color: 0x6b645c, roughness: 1 }), 0.05); extras.push(ballast);
  const well = [-STAIR_W / 2 - 0.3, ISLAND.stairZ, STAIR_W / 2 + 0.3, head] as const, Z0 = -190, Z1 = 170, X = 12.4;
  for (const [x0, z0, x1, z1] of [[-X, Z0, well[0], Z1], [well[2], Z0, X, Z1], [well[0], Z0, well[2], well[1]], [well[0], well[3], well[2], Z1]] as const) slab(x0, CEILING + 0.26, z0, x1, VIADUCT, z1, "viaduct", ballast);
  for (const e of [-1, 1]) for (let z = Z0 + 4; z < Z1; z += 8) {
    b.box(e * (X + 0.1), VIADUCT + 0.2, z, 0.25, 2.2, 7.96, 0xb9bdbf, "stone"); b.box(e * (X + 0.26), VIADUCT + 1.2, z, 0.1, 0.16, 7.96, 0x82c737);
    if (z < -60 || z > 50) { if (Math.round((z - Z0) / 8) % 2 === 0) b.box(e * 8.6, (FLOOR + CEILING) / 2, z, 1.7, CEILING - FLOOR + 0.6, 1.7, 0xa9aaa6, "stone"); }
  }
  coaches(b, 22, DECK - 1, 60, low ? 3 : 8, 0xd6d9db, [[1.35, 0.24, 0x1f9e6e], [3, 0.16, 0x1f9e6e]], { len: 20, nose: false }); slab(18.6, CEILING + 0.3, 56, 27, DECK - 1.15, 170, "saikyo-viaduct", ballast);
  for (let z = 62; z < 170; z += 14) b.box(22.8, (FLOOR + CEILING) / 2, z, 1.8, CEILING - FLOOR + 0.6, 1.8, 0xa9aaa6, "stone");

  // ---- Hachiko front: glass box, white canopy and the station name
  b.box(-26.4, CEILING + 0.05, -51, 6.4, 0.34, 16.4, 0xf3f3ef, "stone"); over.box(-26.4, CEILING - 0.15, -51, 5.8, 0.06, 15.6, 0xfff6e2, "lit");
  for (const z of [-58.4, -43.6]) { b.box(-26.6, (FLOOR + CEILING) / 2, z, 0.5, CEILING - FLOOR, 0.5, 0xd4d5d2, "stone"); walls.push(s.f.wall(-26.9, z - 0.3, -26.3, z + 0.3, FLOOR - 1, CEILING)); }
  for (let i = 0; i < 10; i++) b.box(-24.3, CEILING + 2.6, -57.3 + i * 1.4, 0.08, 4.6, 1.34, 0x9cc4cc, "glass"); b.box(-24.3, CEILING + 5, -51, 0.4, 0.3, 14.4, 0xf3f3ef, "stone");
  signs.add("front-hachiko", 9, 1.1, -29.7, CEILING + 0.95, -51, -Math.PI / 2, 110, (c, W, H) => { c.fillStyle = "#1d2326"; c.fillRect(0, 0, W, H); c.fillStyle = "#82c737"; c.fillRect(0, H * 0.9, W, H * 0.1); text(c, "JR 渋谷駅　ハチ公改札", W / 2, H * 0.38, H * 0.48, "#fff", "center", W * 0.94, 800); text(c, "Shibuya Station  Hachiko Gate", W / 2, H * 0.72, H * 0.22, "#c9d3da", "center", W * 0.9, 600); });
  b.box(-29.55, CEILING + 0.95, -51, 0.16, 1.24, 9.2, 0x2a3033, "metal");

  // ---- the square: the waiting dog, its ring of seats, trees and lamps
  const r = rng(1934), at = (x: number, y: number, yaw: number, draw: () => void) => street.at(x, FLOOR, -y, yaw, draw), BRONZE = 0x6b563c;
  at(HACHIKO.x, HACHIKO.y, Math.PI * 0.82, () => {
    street.box(0, 0.22, 0, 2.5, 0.44, 2.1, 0x8d8a83, "stone"); street.box(0, 0.98, 0, 1.25, 1.1, 0.95, 0xb0aca2, "stone"); street.box(0, 1.56, 0, 1.36, 0.08, 1.06, 0x8d8a83, "stone");
    const y = 1.6; // An akita sitting upright, one ear folded.
    const oval = (x: number, py: number, z: number, rx: number, ry: number, rz: number, color = BRONZE) => street.ball(x, py, z, rx * 2, ry * 2, rz * 2, color, "metal");
    oval(0, y + 0.24, -0.16, 0.24, 0.26, 0.3); oval(0, y + 0.52, 0.02, 0.19, 0.36, 0.2); oval(0, y + 0.9, 0.12, 0.17, 0.17, 0.18); oval(0, y + 0.86, 0.29, 0.085, 0.075, 0.12); street.ball(0, y + 0.885, 0.4, 0.03, 0.025, 0.025, 0x2c241a);
    for (const e of [-1, 1]) { street.rod(e * 0.1, y + 0.24, 0.18, 0.055, 0.5, BRONZE, "metal"); oval(e * 0.1, y + 0.03, 0.24, 0.07, 0.04, 0.1); oval(e * 0.19, y + 0.13, -0.08, 0.1, 0.15, 0.2); }
    street.box(-0.1, y + 1.07, 0.09, 0.09, 0.15, 0.05, BRONZE, "metal", 0, 0, 0.2); street.box(0.12, y + 1.03, 0.12, 0.1, 0.09, 0.05, BRONZE, "metal", 0.5, 0, -0.5); oval(0.08, y + 0.2, -0.42, 0.1, 0.1, 0.1); street.rod(0, y + 0.72, 0.06, 0.17, 0.05, 0x4d3d2a, "metal");
    streetSigns.add("hachiko", 0.9, 0.34, 0, 1.02, 0.49, 0, 260, (c, W, H) => { c.fillStyle = "#4b4438"; c.fillRect(0, 0, W, H); text(c, "ハチ公", W / 2, H * 0.42, H * 0.5, "#efe6d0", "center", W * 0.9, 800); text(c, "Hachiko", W / 2, H * 0.8, H * 0.22, "#d9ceb3", "center", W * 0.9, 600); });
  });
  walls.push(...[[-1.4, -1.2, 1.4, -1.2], [1.4, -1.2, 1.4, 1.2], [1.4, 1.2, -1.4, 1.2], [-1.4, 1.2, -1.4, -1.2]].map(([x0, y0, x1, y1]) => ({ a: { x: HACHIKO.x + x0!, y: HACHIKO.y + y0! }, b: { x: HACHIKO.x + x1!, y: HACHIKO.y + y1! }, zMin: FLOOR - 1, zMax: FLOOR + 3, role: "statue" })));
  for (const [x, y] of [[-68, 62], [-68, 84], [-52, 87], [-56, 60]] as const) {
    at(x, y, 0.3, () => { street.rod(0, 0.22, 0, 2.1, 0.44, 0x9b9a92, "stone"); street.rod(0, 0.46, 0, 1.7, 0.08, 0x5a4632, "stone"); for (const e of [0, 1, 2, 3]) street.ball(Math.cos(e * 1.7) * 0.9, 0.62, Math.sin(e * 1.7) * 0.9, 0.55, 0.36, 0.5, 0x4f7a3c, "leaf"); });
    tree(street, x, FLOOR + 0.4, -y, r);
    for (const [p, q] of [[1, 0], [0, 1]] as const) walls.push({ a: { x: x - p * 2, y: y - q * 2 }, b: { x: x + p * 2, y: y + q * 2 }, zMin: FLOOR - 1, zMax: FLOOR + 2, role: "planter" });
  }
  for (const [x, y] of [[-73, 73], [-47, 74], [-60, 90], [-30, 56], [-99, 93], [-50, 126], [-97, 132]] as const) lamp(street, x, FLOOR, -y);

  // ---- the scramble: four edges and the long diagonals
  const { se, sw, nw, ne } = CROSSING;
  for (const [p, q, w] of [[se, sw, 6], [sw, nw, 6], [nw, ne, 6], [ne, se, 6], [se, nw, 9], [sw, ne, 5]] as const) {
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy), yaw = Math.atan2(dx, -dy), n = Math.floor((len - 3) / 0.92);
    for (let i = 0; i < n; i++) { const t = (1.9 + i * 0.92) / len; street.box(p[0] + dx * t, FLOOR + 0.02, -(p[1] + dy * t), w, 0.012, 0.46, 0xeef0ee, "paint", 0, yaw); }
  }
  // ---- street screens on two façades
  const lit: THREE.ShaderMaterial[] = [];
  for (const [x, y, z, w, h, yaw, seed] of [[-79.6, 139.3, 31, 14, 9, 0.12, 0], [-31, 121, 29, 13, 8, -0.06, 4], [-43.7, 125.3, 27, 9, 13, -Math.PI / 4, 9]] as const) {
    const m = new T.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uSeed: { value: seed } }, vertexShader: "varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: SCREEN });
    const q = new T.Mesh(new T.PlaneGeometry(w, h), m); q.position.set(x + Math.sin(yaw) * 0.5, z, -y + Math.cos(yaw) * 0.5); q.rotation.y = yaw; q.name = "street-screen"; root.add(q); lit.push(m);
    street.at(x, z, -y, yaw, () => street.box(0, 0, 0.2, w + 0.6, h + 0.6, 0.4, 0x15191c, "metal"));
  }
  if (lit.length) s.lines.push({ update(t) { for (const m of lit) m.uniforms.uTime!.value = t; }, dispose() {} });

  s.storeDoors(STORES, city.doors);
  const [ex, ey] = toEnu(24, 42);
  s.trees(city.trees, r, [...Object.values(city.doors), [ex, ey, 0, 0]]);
  return s.finish(170);
};
