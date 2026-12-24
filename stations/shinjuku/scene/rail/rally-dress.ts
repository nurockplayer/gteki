// Astra parity (2026-12-14 JST, #2204): rally pieces for the Shinjuku `?next=1` rail lanes. A lane builder hangs
// an `astraDress` hook on its root; the explorer's Astra rail dresser calls it once when the skin is on and keeps
// the returned restore, so `?skin=legacy` shows the lane exactly as built. Look only: the walk surfaces and
// colliders the builder made stay where they are (hidden meshes still take the ground and wall rays).
import * as T from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { Kit, pavement, type Platform } from "../../../shared/yamanote/kit.ts";
import { ink } from "../../../shared/yamanote/graphics.ts";
import { stableHypot } from "../stable-hypot.ts";

export type AstraRailHook = (opts: { camera: T.Camera; reflect: boolean }) => () => void;

const steel = 0xc0c8c8, inkBlue = 0x202c33, yellow = 0xffcb32, ivory = 0xd9d4c6;

/** Keep the global skin off rally pieces: they already carry the rally's own finish shading. */
export function keepRallyLook(root: T.Object3D) {
  root.traverse((o) => { o.userData.astraSkin = false; });
  return root;
}

/** Hide builder meshes under the rally pieces; returns the undo. Hidden meshes still take raycasts. */
export function hide(objects: T.Object3D[]) {
  const was = objects.map((o) => o.visible);
  for (const o of objects) o.visible = false;
  return () => objects.forEach((o, i) => { o.visible = was[i]!; });
}

/**
 * The rally's wet platform stone with its mirror (high tier only), drawn only while the main camera's eye is within
 * `range` of the deck height, so other levels never pay for the extra pass.
 */
export function platformStone(spec: Platform, reflect: boolean, camera: T.Camera, deckY: () => number, range = 6) {
  const stone = pavement(spec, reflect);
  if (stone instanceof Reflector) {
    const draw = stone.onBeforeRender;
    let probe: T.Object3D | null | undefined;
    stone.onBeforeRender = function (renderer, scene, eye, geometry, material, group) {
      if (eye !== camera || Math.abs(eye.position.y - deckY()) >= range) return;
      draw.call(this, renderer, scene, eye, geometry, material, group);
      // The mirror's eye sits below the street, so the station's viewer probe just hid the street layer (city
      // blocks) for the rest of this frame: report the real eye again.
      probe ??= scene.getObjectByName("viewer probe (draws nothing)") ?? null;
      probe?.onBeforeRender(renderer, scene, eye, geometry, material, group);
    };
  }
  stone.position.y = 0.004;
  return stone;
}

/** Rally platform-end fence (platform.ts buildPlatform): alloy rail, steel balusters, yellow band. Kit-local. */
export function endFence(b: Kit, x0: number, x1: number, z: number) {
  const w = x1 - x0, cx = (x0 + x1) / 2;
  b.box(cx, 0.995, z, w, 0.059, 0.076, 0xa9b2bc, "alloy");
  for (let x = x0 + 0.12; x < x1; x += 0.416) b.box(x, 0.51, z, 0.04, 1.01, 0.032, 0x536578);
  b.box(cx, 0.48, z, w, 0.116, 0.056, 0xedbb41);
}

/**
 * A single-flight rally stair (concourse.ts stairs()) climbing +z from the origin: two-tone treads with ink and
 * yellow nosings, ivory side walls, alloy handrails with the line accent, warm step lights and a slate soffit with
 * lit strips. `rise`/`tread` follow the builder's walk profile so every tread top sits on its walk surface.
 */
export function rallyStair(b: Kit, o: { width: number; steps: number; rise: number; tread: number; accent: number; wallHeight?: number; walls?: boolean }) {
  const { width, steps, rise, tread, accent } = o;
  const half = width / 2, wall = o.wallHeight ?? 3.6, walls = o.walls ?? true;
  for (let i = 0; i < steps; i++) {
    const top = (i + 1) * rise, z = (i + 0.5) * tread;
    b.box(0, top - 0.115, z, width, 0.23, tread + 0.004, i % 2 ? 0x99988c : 0xa9a89f);
    b.box(0, top + 0.005, z - tread * 0.41, width - 0.07, 0.011, 0.048, i === 0 || i === steps - 1 ? yellow : inkBlue);
    b.box(0, top - 0.043, z - tread * 0.5, width - 0.09, 0.019, 0.01, 0xe0d6ba);
    for (const side of [-1, 1]) {
      if (walls) b.box(side * (half + 0.08), top + wall / 2 - 0.25, z, 0.163, wall, tread + 0.002, ivory);
      b.box(side * (half - 0.017), top + 0.095, z, 0.04, 0.31, tread + 0.003, 0x41494b);
      if (i % 4 === 0) b.box(side * (half - 0.027), top + 0.29, z, 0.03, 0.064, 0.138, 0xffeda6, "lit");
    }
  }
  const dz = steps * tread, dy = steps * rise, len = stableHypot(dy, dz), angle = -Math.atan2(dy, dz);
  const slope = (x: number, y: number, w: number, h: number, color: number, lit = false) =>
    b.box(x, dy / 2 + y + rise / 2, dz / 2, w, h, len + 0.065, color, lit ? "lit" : "alloy", 0, 0, false, angle);
  if (walls) {
    slope(0, wall - 0.36, width + 0.5, 0.192, 0x5a6568);
    for (let x = -half + 0.2; x < half; x += 0.383) slope(x, wall - 0.478, 0.04, 0.05, 0x394143);
  }
  for (const s of [-1, 1]) {
    slope(s * (half - 0.015), 1.48, 0.041, 0.217, accent);
    slope(s * (half - 0.036), 1.323, 0.038, 0.046, 0xeab35c);
    slope(s * (half - 0.206), 0.873, 0.079, 0.079, 0xb47c41);
    slope(s * (half - 0.206), 0.702, 0.047, 0.045, steel);
    if (walls) slope(s * (half - 0.78), wall - 0.565, 0.167, 0.045, 0xffedc9, true);
    for (let i = 0; i < steps; i += 3) {
      const center = (i + 0.5) * tread;
      b.box(s * (half - 0.105), (i + 1) * rise + 0.837, center, 0.193, 0.052, 0.036, inkBlue, "alloy");
    }
  }
}

/**
 * Rally ticket readers (concourse.ts readers()) with their flaps parked open, one cabinet per x, the walk
 * direction along z. `length` fits the builder's collider.
 */
export function rallyReaders(b: Kit, xs: number[], z: number, length: number, color = 0x53b455) {
  const end = length / 2;
  for (const x of xs) {
    b.box(x, 0.48, z, 0.407, 0.932, length, 0xb6bfc5, "alloy");
    b.box(x, 0.129, z, 0.418, 0.255, length + 0.002, 0x31393b);
    b.box(x, 0.918, z, 0.426, 0.188, length + 0.04, 0x29373d, "alloy");
    for (const side of [-1, 1]) {
      const zz = z + side * (end + 0.012);
      b.box(x, 0.752, zz, 0.39, 0.439, 0.035, 0x142325, "alloy");
      b.box(x, 0.511, zz, 0.394, 0.078, 0.047, 0x54ac5d);
      b.box(x + side * 0.205, 0.79, z, 0.014, 0.074, length - 0.14, color);
      b.box(x, 0.999, z + side * (end - 0.29), 0.382, 0.102, 0.44, 0x29435a, "alloy", 0, 0, false, -side * 0.174);
      b.rod(x, 1.078, z + side * (end - 0.27), 0.135, 0.022, 0x58e3ff);
      b.box(x, 1.082, z + side * (end - 0.3), 0.174, 0.019, 0.067, 0xa9f9ff, "lit");
      // Flaps folded back against the cabinet: the lane reads open.
      b.box(x + side * 0.232, 0.514, z, 0.041, 0.474, 0.42, 0x147e72);
    }
  }
}

/** Rally fare-line panel (concourse.ts fareLine()): alloy dado, steel rails, glass with ink mullions. */
export function fareFence(b: Kit, x0: number, x1: number, z: number, depth = 0.3, height = 2.1) {
  const w = x1 - x0, x = (x0 + x1) / 2;
  b.box(x, 0.55, z, w, 1.1, depth, 0x49565a, "alloy");
  b.box(x, 1.12, z, w, 0.073, depth + 0.03, steel, "alloy");
  b.box(x, 1.12 + (height - 1.12) / 2, z, w, height - 1.15, depth * 0.6, 0x91abb8, "glass");
  b.box(x, height, z, w, 0.073, depth + 0.03, steel, "alloy");
}

/**
 * An enclosed rally passage piece along z from z0 to z1 (kit-local, floor at y 0): ivory walls on a dark skirt with
 * the accent band and gold line, a timber canopy with battens and one row of cased luminaires down the middle.
 */
export function rallyPassage(b: Kit, width: number, z0: number, z1: number, accent: number, height = 3.0) {
  const half = width / 2, len = z1 - z0, cz = (z0 + z1) / 2;
  for (const s of [-1, 1]) {
    const x = s * (half + 0.06);
    b.box(x, height / 2, cz, 0.12, height, len, ivory);
    b.box(x - s * 0.07, 0.205, cz, 0.03, 0.41, len, 0x425159, "alloy");
    b.box(x - s * 0.07, 0.42, cz, 0.032, 0.02, len, steel, "alloy");
    b.box(x - s * 0.068, 2.259, cz, 0.03, 0.344, len, accent);
    b.box(x - s * 0.069, 2.034, cz, 0.03, 0.045, len, 0xe3ad49);
  }
  b.box(0, height + 0.1, cz, width + 0.24, 0.209, len, 0x707879);
  for (let x = -half + 0.2; x < half; x += 0.402) b.box(x, height - 0.03, cz, 0.044, 0.086, len, 0x282f3c);
  for (let z = z0 + 2; z + 1.9 <= z1 + 0.01; z += 4) {
    b.box(0, height - 0.15, z, 0.294, 0.113, 3.796, 0x3a4248, "alloy");
    b.box(0, height - 0.22, z, 0.227, 0.03, 3.71, 0xe3f5ff, "lit");
    b.box(0, height - 0.245, z, 0.014, 0.018, 3.72, steel);
  }
}

/**
 * The rally's overhead wayfinding sign (concourse.ts sign()): a navy box, a line chip with the track number on the
 * right. Kit-local, facing +z (or -z with `back`).
 */
export function trackSign(b: Kit, x: number, y: number, z: number, back: boolean,
  text: { ja: string; en: string; chip: string; chipColor: string; chipInk: string; key: string }, w = 3.2) {
  const h = 0.6, dir = back ? -1 : 1;
  b.box(x, y, z, w + 0.1, h + 0.08, 0.167, inkBlue, "alloy");
  for (const dx of [-w * 0.36, w * 0.36]) b.rod(x + dx, y + 0.5, z, 0.022, 0.5, steel);
  b.face(x, y, z + dir * 0.087, w, h, back ? Math.PI : 0, text.key, (g) => {
    g.fillStyle = "#141e20";
    g.fillRect(0, 0, 1000, 188);
    ink(g, "↑", 70, 92, 112, "white", "center");
    ink(g, text.ja, 150, 66, 66, "white", "left", 450);
    ink(g, text.en, 152, 140, 38, "#dfe6e4", "left", 460);
    g.fillStyle = text.chipColor;
    g.fillRect(640, 0, 360, 188);
    ink(g, text.chip, 820, 72, 96, text.chipInk, "center");
    ink(g, "番線   Track", 820, 150, 30, text.chipInk, "center");
  }, 1024);
}
