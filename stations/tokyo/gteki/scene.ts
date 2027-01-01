// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Tokyo Station: Marunouchi square and the red-brick building, ground-floor passages, Yaesu, the Yamanote platforms and
 * the surveyed B1 passages, over the PLATEAU city. Interiors above B1 are authored (stations/tokyo/scene/layout.ts).
 */
import type * as THREE from "three";
import type { BuildScene, OpeningPose, SceneContext } from "@gteki/scene-api";
import { addExpress } from "../scene/express.ts";
import { addE5 } from "../scene/e5.ts";
import { coaches, lamp, neutral, rng, text, tree } from "../../shared/plateau-city/parts.ts";
import type { Rect } from "../../shared/plateau-city/plan.ts";
import { startStation, type StationKit } from "../../shared/plateau-city/station.ts";
import city from "../data/city.json" with { type: "json" };
import directory from "../data/directory.json" with { type: "json" };
import { AXIS_DEG, CEILING, DECK, DOMES, DOME_R, FLOOR, GATES, HALLS, hallBays, ISLANDS, PLATFORM_LENGTH, PLATFORMS, sides, STAIR_RUN, STAIR_W, VIADUCT } from "../scene/layout.ts";

const CREAM = 0xE1D3A8, WHITE = 0xf2efe6;

/** First view of a visit: the red-brick front from the square. */
export const openingPose: OpeningPose = {
  position: { x: -158.5, y: 48.5, z: 3.4 },
  desktop: { heading: 107, distance: 3.2, height: 1, pitch: 5, fov: 62, shoulder: 0.25 },
  phone: { heading: 107, distance: 3, height: 0.95, pitch: 4, fov: 66, shoulder: 0.15 },
};

export const buildScene: BuildScene = async ctx => {
  const s = await startStation(ctx, "tokyo", { axisDeg: AXIS_DEG }, f => {
    // Stone floors: every hall, the station square, the avenue to the palace and the Yaesu forecourt.
    const plaza = (x0: number, z0: number, x1: number, z1: number) => { const [x, z] = f.world((x0 + x1) / 2, (z0 + z1) / 2); return [x, z, (x1 - x0) / 2, (z1 - z0) / 2, f.yaw] as const; };
    const cut = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number) => [...plaza(x0, z0, x1, z1), y0, y1] as const;
    const [cx, cz] = f.world(-150, 0), [ax, az] = f.world(-245, 0);
    return {
      radiusM: 620, accent: 0xb5452c,
      plazas: [...HALLS.map(r => plaza(...r)), [cx, cz, 38, 78, f.yaw], [ax, az, 60, 20, f.yaw], plaza(152, -30, 172, 60)],
      cuts: [
        cut(-124, -4.6, -80, 4.6, 2, 8.2), cut(108, -5.4, 156, 5.4, 2, 7.6), cut(112.5, 5.4, 149, 62.4, 2, 7.6),
        // The back of the brick shell crosses the west hall near both domes.
        cut(-82, -94.2, -72, 114.9, 2, CEILING),
        ...DOMES.flatMap(d => [
          // The canopies are closed shells. Open their street faces below the roofs.
          cut(-145, d.z - 1.6, -129, d.z + 1.6, 2, CEILING),
          cut(-130, d.z - 3.4, -74, d.z + 3.4, 2, 8.4), cut(d.x - 9.4, d.z - 9.4, d.x + 9.4, d.z + 9.4, 2, 29),
        ]),
      ],
    };
  });
  // Give the city the full connection first. Start the fleet requests before
  // building the halls and directory boards, then attach trains in a fixed order.
  const tiers = ctx.quality === "low" ? ["mid", "far"] : ["near", "mid", "far"];
  const train = (base: string) => Promise.all(tiers.map(async tier => (await ctx.loadGlb(`${base}-${tier}.glb`)).scene));
  const [e5Models, e7Models, n700sModels, { e7, n700s }] = await Promise.all([
    train("assets/E5"), train("kit/express/E7"), train("kit/express/N700S"),
    // loadGlb resolves the station asset URL in a microtask before fetching.
    Promise.resolve().then(() => buildHalls(s)),
  ]);
  const cars = addE5(s, e5Models);
  addExpress(s, "E7", e7, e7Models);
  addExpress(s, "N700S", n700s, n700sModels);
  const scene = s.finish(150);
  try {
    if (ctx.renderer instanceof s.T.WebGLRenderer) uploadStation(ctx, scene.root, cars);
    return scene;
  } catch (error) {
    scene.dispose();
    throw error;
  }
};

function buildHalls(s: StationKit) {
  const { T, low, g, b, over, signs, extras, slab, cameraBlockers } = s;

  // ---- ground-floor halls
  const inDome = (x: number, z: number) => DOMES.some(d => Math.abs(x - d.x) <= DOME_R + 0.1 && Math.abs(z - d.z) <= DOME_R + 0.1);
  s.hallWalls(sides(), FLOOR, (x, z) => inDome(x, z) ? { top: 7.6, color: CREAM } : { top: CEILING }, CEILING);
  for (const [x0, z0, x1, z1] of HALLS) {
    if (inDome((x0 + x1) / 2, (z0 + z1) / 2) && x1 - x0 < 20) continue;
    // Halls cross; stop each ceiling at the dome so it stays open.
    const hall: Rect = [DOMES.some(d => z0 < d.z && z1 > d.z && x0 < d.x) ? -88.4 : x0, z0, x1, z1];
    s.hallCeiling(hall, FLOOR, CEILING, (x, z) => !GATES.some(q => Math.abs(q.x - x) < 3 && Math.abs(q.z - z) < 8) && !PLATFORMS.some(p => Math.abs(p.x - x) < 3 && Math.abs(p.stairZ - z) < 5) && !(Math.abs(x - 129) < 14 && z > 8));
  }
  for (const q of GATES) s.gate(q, FLOOR);
  s.shopfronts(hallBays(), FLOOR, city.bays);

  // ---- stairs and the two Yamanote faces
  const guides = { 4: ["上野・池袋方面", "for Ueno & Ikebukuro"], 5: ["品川・渋谷方面", "for Shinagawa & Shibuya"] } as const;
  for (const p of PLATFORMS) {
    const [ja, en] = guides[p.track];
    s.boarding({ ...p, stairW: STAIR_W, run: STAIR_RUN, floor: FLOOR, deck: DECK, length: PLATFORM_LENGTH }, {
      key: `stairs-${p.track}`, w: 3, draw: (c, W, H) => {
        c.fillStyle = "#14181c"; c.fillRect(0, 0, W, H); c.fillStyle = "#82c737"; c.fillRect(0, 0, W * 0.17, H);
        text(c, String(p.track), W * 0.085, H * 0.54, H * 0.8, "#101723", "center", undefined, 800);
        text(c, `山手線　${ja}`, W * 0.2, H * 0.36, H * 0.4, "#fff", "left", W * 0.76, 800); text(c, `Yamanote Line  ${en}`, W * 0.2, H * 0.76, H * 0.22, "#c9d3da", "left", W * 0.76, 600);
      },
    }, {
      station: "tokyo", number: p.track, turn: p.turn, phase: p.track === 4 ? 0 : 21,
      guide: { station: { ja: "東京", en: "Tokyo" }, rows: [{ number: String(p.track), line: { ja: "山手線", en: "Yamanote Line" }, code: "JY01", color: "#82c737", direction: { ja, en } }] },
    });
  }

  // ---- viaduct top around the two stairwells, other islands and standing trains
  const ballast = neutral(new T.MeshStandardMaterial({ color: 0x6b645c, roughness: 1 }), 0.05); extras.push(ballast);
  const wells = PLATFORMS.map(p => [p.x - STAIR_W / 2 - 0.3, Math.min(p.stairZ, p.stairZ + p.dir * STAIR_RUN), p.x + STAIR_W / 2 + 0.3, Math.max(p.stairZ, p.stairZ + p.dir * STAIR_RUN)] as const);
  const xs = [-84, ...wells.flatMap(w => [w[0], w[2]]), 112];
  for (let i = 0; i + 1 < xs.length; i++) {
    const well = wells.find(w => Math.abs(w[0] - xs[i]!) < 0.01 && Math.abs(w[2] - xs[i + 1]!) < 0.01);
    for (const [z0, z1] of well ? [[-235, well[1]], [well[3], 215]] as const : [[-235, 215]] as const) slab(xs[i]!, CEILING + 0.26, z0, xs[i + 1]!, VIADUCT, z1, "viaduct", ballast);
  }
  for (const [x, dir] of [[-84.1, -1], [112.1, 1]] as const) for (let z = -230; z < 210; z += 8) {
    if (DOMES.some(d => Math.abs(d.z - z) < 8) || Math.abs(z) < 9 || (dir > 0 && z > 0 && z < 66)) continue;
    b.box(x, (FLOOR + VIADUCT) / 2, z, 0.3, VIADUCT - FLOOR, 7.9, 0x9a5a48, "stone"); b.box(x + dir * 0.2, FLOOR + 2.3, z, 0.12, 3.2, 4.6, 0x33383b); b.box(x + dir * 0.16, VIADUCT - 0.2, z, 0.5, 0.4, 8, 0xc9c2b4, "stone");
  }
  b.box(-71.8, 16.4, 12, 10, 1.1, 232, 0xa8a49b, "stone"); // Chuo Line island, one level up
  for (let z = -96; z < 124; z += 11) for (const e of [-1, 1]) b.rod(-71.8 + e * 3.4, 12, z, 0.42, 8, 0x8c8f8f, "stone");
  coaches(b, -65.0, 16.1, -88, low ? 4 : 10, 0xd6d9db, [[1.35, 0.22, 0xe8702a], [3.0, 0.16, 0xe8702a]], { len: 20, nose: false });
  coaches(b, -59.27, DECK - 1, -80, low ? 3 : 9, 0xd6d9db, [[1.35, 0.24, 0x19a5dc], [3.0, 0.16, 0x19a5dc]], { len: 20, nose: false });
  coaches(b, -30.36, DECK - 1, -60, low ? 3 : 9, 0xd6d9db, [[1.35, 0.24, 0x19a5dc], [3.0, 0.16, 0x19a5dc]], { len: 20, nose: false });
  const mid = (i: number) => (ISLANDS[i]!.x + ISLANDS[i]!.w / 2 + ISLANDS[i + 1]!.x - ISLANDS[i + 1]!.w / 2) / 2;
  const e7: number[] = [], n700s: number[] = [];
  ISLANDS.forEach((q, i) => {
    // The Tokaido sets require 400 m, within the viaduct span of -235 to 215.
    const central = q.look === "central";
    const centre = central ? -5 : 10, length = central ? 420 : 330;
    b.box(q.x, q.y - 0.5, centre, q.w, 1, length, 0xb4b0a6, "stone");
    for (const e of [-1, 1]) { b.box(q.x + e * (q.w / 2 - 0.9), q.y + 0.012, centre, 0.3, 0.02, length, 0xe2b53a); b.box(q.x + e * (q.w / 2 - 0.12), q.y + 0.012, centre, 0.2, 0.02, length, 0xf1efe9); }
    for (let z = central ? -208 : -148; z < (central ? 200 : 168); z += 12) { b.rod(q.x, (q.y + q.top) / 2, z, 0.17, q.top - q.y, 0xc8ccce); b.box(q.x, q.top - 0.5, z, q.w, 0.2, 0.16, 0xc8ccce, "metal"); if ((z + 148) % 24 === 0) b.box(q.x, q.y + 1.2, z + 5, 1.6, 2.4, 3.4, 0x54606a); }
    if (i && ISLANDS[i - 1] && i < ISLANDS.length) {
      const x = mid(i - 1);
      if (q.look === "local") coaches(b, x - 1.9, q.y - 1, -70, low ? 3 : 10, 0xd6d9db, [[1.35, 0.24, 0xf08a24], [1.08, 0.16, 0x2f8a4a], [3.0, 0.16, 0xf08a24]], { len: 20, nose: false });
      if (q.look === "east" && i % 2 === 0) e7.push(x - 1.9);
      if (central) n700s.push(x + (i % 2 ? -1.9 : 1.9));
    }
  });

  // ---- the two dome halls: cream octagon, white ribs, arched openings, a ring of reliefs
  const plaster = neutral(new T.MeshStandardMaterial({ color: 0xead9a8, roughness: 0.85, side: T.DoubleSide, flatShading: true }), 0.3); extras.push(plaster);
  // An eight-point stone rose for the floor: GTEki's own drawing.
  const rose = document.createElement("canvas"); rose.width = rose.height = low ? 512 : 1024;
  { const c = rose.getContext("2d")!, q = rose.width / 2; c.translate(q, q); c.fillStyle = "#cfc6b4"; c.fillRect(-q, -q, q * 2, q * 2);
    for (const [r0, r1, color] of [[0.96, 0.9, "#8a6655"], [0.66, 0.63, "#a08a78"], [0.3, 0.27, "#3f4a48"]] as const) { c.beginPath(); c.arc(0, 0, q * r0, 0, 7); c.arc(0, 0, q * r1, 0, 7, true); c.fillStyle = color; c.fill(); }
    for (let i = 0; i < 16; i++) for (const e of [-1, 1]) { c.save(); c.rotate(i * Math.PI / 8); c.beginPath(); c.moveTo(0, -q * (i % 2 ? 0.6 : 0.88)); c.lineTo(e * q * 0.085, -q * 0.31); c.lineTo(0, -q * 0.31); c.closePath(); c.fillStyle = i % 2 ? (e < 0 ? "#bdb9aa" : "#aca897") : (e < 0 ? "#bb9a84" : "#a5806b"); c.fill(); c.restore(); }
    c.strokeStyle = "#00000022"; c.lineWidth = 2; for (let i = 0; i < 32; i++) { c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(i * Math.PI / 16) * q, Math.sin(i * Math.PI / 16) * q); c.stroke(); } for (let k = 1; k < 9; k++) { c.beginPath(); c.arc(0, 0, q * k / 9, 0, 7); c.stroke(); }
    c.beginPath(); c.arc(0, 0, q * 0.12, 0, 7); c.fillStyle = "#a3886a"; c.fill(); }
  const roseMap = new T.CanvasTexture(rose); roseMap.colorSpace = T.SRGBColorSpace; roseMap.anisotropy = 8;
  const domeFloor = neutral(new T.MeshStandardMaterial({ map: roseMap, roughness: 0.35 }), 0.2); extras.push(roseMap, domeFloor);
  for (const d of DOMES) {
    const R = (DOME_R + 0.2) / Math.cos(Math.PI / 8);
    const profile = [[R, 7.4], [R, 17.2], [R + 0.25, 17.3], [R + 0.25, 17.9], [R - 0.3, 18], [R * 0.93, 21], [R * 0.76, 24.2], [R * 0.48, 26.8], [R * 0.2, 27.9], [0.01, 28.1]].map(([x, y]) => new T.Vector2(x, y));
    const shell = new T.Mesh(new T.LatheGeometry(profile, 8, Math.PI / 8), plaster); shell.position.set(d.x, 0, d.z); shell.name = "dome-hall"; shell.userData.gteki_shadow = "none"; g.add(shell); extras.push(shell.geometry); cameraBlockers.push(shell);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      over.at(d.x, 0, d.z, a, () => {
        for (const [y, h] of [[8.9, 2.5], [13.1, 3.1]] as const) for (const e of [-1, 0, 1]) {
          over.box(e * 1.95, y + h / 2, DOME_R - 0.02, 1.5, h + 0.3, 0.12, WHITE, "stone"); over.box(e * 1.95, y + h / 2, DOME_R - 0.08, 1.16, h, 0.12, 0x6f8792, "metal"); over.box(e * 1.95, y + h / 2, DOME_R - 0.13, 0.07, h, 0.05, WHITE); over.box(e * 1.95, y + h * 0.62, DOME_R - 0.13, 1.16, 0.07, 0.05, WHITE);
        }
        for (const y of [7.5, 12.2, 17.5]) over.box(0, y, DOME_R - 0.1, 7.2, 0.34, 0.4, WHITE, "stone");
        // Keystone relief: wings spread over the cornice, abstract.
        over.ball(0, 18.6, DOME_R - 0.5, 0.5, 0.7, 0.4, WHITE, "stone"); for (const e of [-1, 1]) over.box(e * 0.62, 18.75, DOME_R - 0.45, 1.1, 0.3, 0.16, WHITE, "stone", 0, 0, e * 0.45);
      });
      over.at(d.x, 0, d.z, a + Math.PI / 8, () => {
        const q = R - 0.25;
        over.box(0, 12.6, q, 0.5, 10.4, 0.5, WHITE, "stone");
        for (const [y0, r0, y1, r1] of [[18, q, 21, R * 0.91], [21, R * 0.91, 24.2, R * 0.74], [24.2, R * 0.74, 26.8, R * 0.46], [26.8, R * 0.46, 27.9, 0.9]] as const) over.box(0, (y0 + y1) / 2, (r0 + r1) / 2, 0.26, Math.hypot(y1 - y0, r1 - r0) + 0.1, 0.2, WHITE, "stone", Math.atan2(r1 - r0, y1 - y0));
        // Corner piers of the square hall below.
        over.rod(0, 5.4, DOME_R + 0.1, 0.55, 4.1, CREAM, "stone");
      });
    }
    over.rod(d.x, 27.7, d.z, 0.9, 0.3, 0xb48a4a); over.rod(d.x, 24.9, d.z, 0.03, 5.6, 0x3a3a3a); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; over.ball(d.x + Math.cos(a) * 1.3, 22.1, d.z + Math.sin(a) * 1.3, 0.36, 0.44, 0.36, 0xfff0c8, "lit"); }
    over.rod(d.x, 22.2, d.z, 1.3, 0.07, 0xb48a4a);
    // Soffit closing the square hall's corners under the octagon.
    const soffit = new T.Shape(), q = DOME_R + 0.3; soffit.moveTo(-q, -q); soffit.lineTo(q, -q); soffit.lineTo(q, q); soffit.lineTo(-q, q); soffit.closePath();
    const eye = new T.Path(); for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; if (i) eye.lineTo(Math.cos(a) * R, Math.sin(a) * R); else eye.moveTo(Math.cos(a) * R, Math.sin(a) * R); } eye.closePath(); soffit.holes.push(eye);
    const ring = new T.Mesh(new T.ShapeGeometry(soffit), plaster); ring.rotation.x = -Math.PI / 2; ring.position.set(d.x, 7.55, d.z); ring.name = "dome-soffit"; ring.userData.gteki_shadow = "none"; g.add(ring); extras.push(ring.geometry); cameraBlockers.push(ring);
    const inlay = new T.Mesh(new T.CircleGeometry(DOME_R - 0.1, 8, Math.PI / 8), domeFloor); inlay.rotation.x = -Math.PI / 2; inlay.position.set(d.x, FLOOR + 0.012, d.z); inlay.name = "dome-floor"; g.add(inlay); extras.push(inlay.geometry);
    // Street front: canopy, three doors' lamps and a clock face on the dome.
    b.box(-114.6, 7.6, d.z, 5.4, 0.28, 11, 0x3b4a45, "metal"); for (const e of [-1, 1]) { b.rod(-116.6, 5.5, d.z + e * 4.9, 0.14, 4.2, 0x3b4a45); b.ball(-112.6, 6.1, d.z + e * 4.7, 0.5, 0.7, 0.5, 0xfff0c8, "lit"); }
    signs.add(`dome-${d.id}`, 6.4, 0.62, -117.4, 7.62, d.z, -Math.PI / 2, 120, (c, W, H) => { c.fillStyle = "#24302c"; c.fillRect(0, 0, W, H); text(c, `東京駅　${d.ja}`, W / 2, H * 0.4, H * 0.5, "#f3ead0", "center", W * 0.94, 800); text(c, `Tokyo Station  ${d.en} Exit`, W / 2, H * 0.8, H * 0.24, "#d8cfb4", "center", W * 0.9, 600); });
  }
  b.box(-113.6, 8.3, 0, 4, 0.3, 13, 0x3b4a45, "metal"); for (const e of [-1, 1]) for (const x of [-115.2, -112.4]) b.rod(x, 5.8, e * 5.9, 0.22, 4.9, WHITE, "stone");
  signs.add("front-central", 7, 0.7, -115.65, 8.3, 0, -Math.PI / 2, 120, (c, W, H) => { c.fillStyle = "#24302c"; c.fillRect(0, 0, W, H); text(c, "東京駅　丸の内中央口", W / 2, H * 0.4, H * 0.5, "#f3ead0", "center", W * 0.94, 800); text(c, "Tokyo Station  Marunouchi Central Exit", W / 2, H * 0.8, H * 0.24, "#d8cfb4", "center", W * 0.9, 600); });

  // ---- squares: trees on the avenue, lamps, benches, Yaesu canopy
  const r = rng(1914);
  for (let i = 0; i < 9; i++) for (const e of [-1, 1]) for (const o of [14, 22]) tree(b, -196 - i * 11, FLOOR - 0.35, e * o, r);
  for (const e of [-1, 1]) for (let i = 0; i < 7; i++) { tree(b, -132 - (i % 2) * 9, FLOOR, e * (30 + i * 7.5), r); lamp(b, -124, FLOOR, e * (22 + i * 9)); }
  for (const e of [-1, 1]) for (let i = 0; i < 5; i++) { b.box(-146, FLOOR + 0.42, e * (18 + i * 11), 0.6, 0.1, 4, 0x9b8468); for (const q of [-1.6, 1.6]) b.box(-146, FLOOR + 0.2, e * (18 + i * 11) + q, 0.5, 0.4, 0.2, 0x8f8d88, "stone"); }
  const sail = new T.PlaneGeometry(1, 1, 8, 58), sp = sail.getAttribute("position");
  for (let i = 0; i < sp.count; i++) { const u = sp.getX(i) + 0.5, v = sp.getY(i) + 0.5; sp.setXYZ(i, 147 + u * 13, 17 + 6.2 * u + 1.1 * Math.sin(v * Math.PI * 14) * u + 1.3 * Math.sin(v * Math.PI), 12 + v * 226); }
  sail.computeVertexNormals();
  const membrane = new T.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.6, side: T.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.12 }); extras.push(sail, membrane);
  const canopy = new T.Mesh(sail, membrane); canopy.name = "yaesu-canopy"; g.add(canopy);
  for (let v = 0.036; v < 1; v += 1 / 14) { b.rod(152, 12, 12 + v * 226, 0.22, 17, 0xe6e8e8, "metal", 0, -0.22); b.rod(156.5, 13.5, 12 + v * 226, 0.12, 19, 0xe6e8e8, "metal", 0, 0.12); }

  // ---- street doors of the buildings, each with a facts-only floor guide
  s.storeDoors(directory.stores, city.doors);
  s.trees(city.trees, r, Object.values(city.doors));
  return { e7, n700s };
}

// Shader compilation leaves buffer and texture uploads until the first draw.
// Use one offscreen pass for E5 approach detail and the phone's opening view.
function uploadStation({ THREE: T, renderer, quality }: SceneContext, root: THREE.Object3D, cars: THREE.LOD[]) {
  const upload = new T.Scene(), target = new T.WebGLRenderTarget(1, 1);
  const material = new T.MeshBasicMaterial();
  const ranges = new Map<THREE.BufferGeometry, { start: number; count: number }>();
  const textures = new Set<THREE.Texture>();
  const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
  function collect(o: THREE.Object3D) {
    if (!(o instanceof T.Mesh)) return;
    const geometry = o.geometry;
    if (quality === "low") {
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        const m = mat as THREE.MeshPhysicalMaterial;
        for (const map of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.clearcoatMap, m.clearcoatRoughnessMap]) {
          if (map && !map.isRenderTargetTexture) textures.add(map);
        }
      }
    }
    const instanced = o instanceof T.InstancedMesh;
    if (!ranges.has(geometry)) {
      ranges.set(geometry, { ...geometry.drawRange });
      geometry.setDrawRange(0, 3);
    } else if (!instanced) return;
    // The instance buffers belong to the batch, not its geometry. Borrow
    // them for a single instance, leaving the live count and transforms alone.
    const mesh = instanced ? new T.InstancedMesh(geometry, material, 1) : new T.Mesh(geometry, material);
    if (mesh instanceof T.InstancedMesh && instanced) {
      mesh.instanceMatrix = o.instanceMatrix;
      mesh.instanceColor = o.instanceColor;
    }
    mesh.frustumCulled = false;
    upload.add(mesh);
  }
  function opening(o: THREE.Object3D) {
    if (!o.visible) return;
    // LOD starts on its closest model until the first camera update. Read
    // the distant tier directly without mutating visibility or hysteresis.
    if (o instanceof T.LOD) {
      o.levels.at(-1)!.object.traverse(collect);
      return;
    }
    collect(o);
    for (const child of o.children) opening(child);
  }
  try {
    for (const car of cars) for (const { object } of car.levels.slice(0, -1)) object.traverse(collect);
    if (quality === "low") opening(root);
    for (const texture of textures) renderer.initTexture(texture);
    renderer.setRenderTarget(target);
    renderer.render(upload, new T.OrthographicCamera());
  } finally {
    for (const [geometry, range] of ranges) geometry.setDrawRange(range.start, range.count);
    renderer.setRenderTarget(previous, face, mip);
    material.dispose();
    target.dispose();
  }
}
