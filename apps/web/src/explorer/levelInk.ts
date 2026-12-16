// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import type { LevelRoute } from "./levelRoute.ts";

/**
 * The user's actual route over the station-floor overlay: one merged draw (one group, `gteki:level-route`).
 * Each run is its own white-cased blue ribbon on its own storey, so separate runs never join across levels or gaps.
 * Vertical landings are white discs with a blue rim. Painter's order inside the single mesh (casing, core, landings),
 * with depth test off like the station-level overlay it sits over (ordered after its draws 2..4, before routes 20/21).
 * Not pickable, skipped by override-material passes, scene alpha untouched. Heights are the supplied ones plus LIFT.
 */

const RENDER_ORDER = 5;
const COLOR = { casing: 0xffffff, route: 0x087dff, landingCore: 0xffffff } as const;
/** Half-widths and radii in metres, whole floor; close-up uses the station-level overlay's 0.24 / 0.37 ratios. */
const SIZE = { casing: 0.95, route: 0.6, landOut: 1.55, landRim: 1.2, landIn: 0.8 } as const;
const LINES = new Set<keyof typeof SIZE>(["casing", "route"]);
/** Above the station-level overlay's own 0.08 lift; landings a hair higher. */
const LIFT = 0.12;
const LANDING_LIFT = 0.14;
const EPS = 1e-6;

type XYZ = readonly [number, number, number];
interface Sink { pos: number[]; col: number[]; color: THREE.Color }

const noRaycast = (): void => {};

function tri(s: Sink, a: XYZ, b: XYZ, c: XYZ): void {
  s.pos.push(...a, ...b, ...c);
  for (let k = 0; k < 3; k++) s.col.push(s.color.r, s.color.g, s.color.b);
}

/** Mitred ribbon along one run (normals clamped so sharp corners don't spike). */
function ribbon(s: Sink, pts: readonly THREE.Vector3[], half: number): void {
  const side = pts.map((p, i): [number, number] => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
    const h = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    let scale = 1;
    if (i > 0 && i < pts.length - 1) {
      const ax = p.x - a.x, az = p.z - a.z, bx = b.x - p.x, bz = b.z - p.z;
      const cos = (ax * bx + az * bz) / ((Math.hypot(ax, az) || 1) * (Math.hypot(bx, bz) || 1));
      scale = Math.min(2, 1 / Math.max(0.5, Math.sqrt((1 + cos) / 2)));
    }
    return [(-(b.z - a.z) / h) * scale * half, ((b.x - a.x) / h) * scale * half];
  });
  const at = (i: number, sign: number): XYZ => [pts[i]!.x + sign * side[i]![0], pts[i]!.y + LIFT, pts[i]!.z + sign * side[i]![1]];
  for (let i = 1; i < pts.length; i++) {
    tri(s, at(i - 1, 1), at(i - 1, -1), at(i, -1));
    tri(s, at(i - 1, 1), at(i, -1), at(i, 1));
  }
}

function disc(s: Sink, c: THREE.Vector3, r: number, lift: number, segments = 16): void {
  const ring = (k: number): XYZ => [c.x + Math.cos((k / segments) * Math.PI * 2) * r, c.y + lift, c.z + Math.sin((k / segments) * Math.PI * 2) * r];
  for (let k = 0; k < segments; k++) tri(s, [c.x, c.y + lift, c.z], ring(k), ring(k + 1));
}

/** Drops non-finite and repeated points; a run needs two distinct points left. */
function clean(run: readonly THREE.Vector3[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const p of run) {
    if (![p.x, p.y, p.z].every(Number.isFinite)) continue;
    const last = out[out.length - 1];
    if (!last || Math.abs(p.x - last.x) + Math.abs(p.z - last.z) + Math.abs(p.y - last.y) > EPS) out.push(p);
  }
  return out;
}

/** Round caps at the ends and round joins at real bends, so bends stay clean where a mitre is clamped. */
function joints(run: readonly THREE.Vector3[]): THREE.Vector3[] {
  return run.filter((p, i) => {
    if (i === 0 || i === run.length - 1) return true;
    const a = run[i - 1]!, b = run[i + 1]!;
    const ax = p.x - a.x, az = p.z - a.z, bx = b.x - p.x, bz = b.z - p.z;
    return (ax * bx + az * bz) / ((Math.hypot(ax, az) * Math.hypot(bx, bz)) || 1) < 0.985;
  });
}

/**
 * Adds the route's ink to `scene` and returns its disposer. `detail` uses the close-up scale for a zoomed place.
 * Nothing else in the scene is touched; `dispose()` removes the group and frees its GPU resources.
 */
export function mountLevelInk(scene: THREE.Scene, data: LevelRoute, detail = false): { dispose(): void } {
  const size = Object.fromEntries(Object.entries(SIZE).map(([k, m]) => [k, m * (detail ? (LINES.has(k as keyof typeof SIZE) ? 0.24 : 0.37) : 1)])) as Record<keyof typeof SIZE, number>;
  const group = new THREE.Group();
  group.name = "gteki:level-route";
  group.userData = { gtekiOverlay: "level-route" };
  group.matrixAutoUpdate = false;
  group.raycast = noRaycast;
  const s: Sink = { pos: [], col: [], color: new THREE.Color() };
  const runs = data.runs.map(clean).filter((r) => r.length >= 2);
  const landings = data.landings.filter(({ at }) => [at.x, at.y, at.z].every(Number.isFinite));
  for (const [half, hex] of [[size.casing, COLOR.casing], [size.route, COLOR.route]] as const) {
    s.color.set(hex);
    for (const run of runs) {
      ribbon(s, run, half);
      for (const p of joints(run)) disc(s, p, half, LIFT);
    }
  }
  for (const [r, hex] of [[size.landOut, COLOR.casing], [size.landRim, COLOR.route], [size.landIn, COLOR.landingCore]] as const) {
    s.color.set(hex);
    for (const { at } of landings) disc(s, at, r, LANDING_LIFT, 20);
  }

  const geometry = new THREE.BufferGeometry();
  // Opaque normal blend, destination alpha kept (the post-fx emitter mask reads scene alpha).
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  material.blending = THREE.CustomBlending;
  material.blendEquation = THREE.AddEquation;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.blendEquationAlpha = THREE.AddEquation;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  if (s.pos.length) {
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(s.pos, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(s.col, 3));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "level-route-ink";
    mesh.renderOrder = RENDER_ORDER;
    mesh.raycast = noRaycast;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = mesh.receiveShadow = false;
    // Override-material passes (GTAO normals, ID masks) would draw it solid; a zero draw count skips it.
    mesh.onBeforeRender = (_r, sc, _c, g) => { if (sc.overrideMaterial) g.drawRange.count = 0; };
    mesh.onAfterRender = (_r, _s, _c, g) => { g.drawRange.count = Infinity; };
    group.add(mesh);
  }
  scene.add(group);
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
