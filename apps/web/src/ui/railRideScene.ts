// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Art for the rail ride demo: a commuter car and the daylight streetscape outside it.
 * Dimensions are typical commuter-car proportions in metres, not a survey of a vehicle, and the
 * city and platform are generic. Nothing here carries a sign, a name or a line diagram.
 *
 * Two scenes share one camera so that daylight and fog stay outside the car: draw `world`, clear
 * depth, then draw `cabin`. The train heads toward -z.
 */
import type { RailDemoLink } from "./railTravel.ts";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export const RIDE_SECONDS = 9;
/** Doors close in this time, before the train starts to move. */
export const DOOR_SECONDS = 0.9;

export const TOP_SPEED = 22;
const PULL_AWAY = 1, SPEED_UP = 3.4, BRAKE = 5.4, SLOW_DOWN = RIDE_SECONDS - BRAKE;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const c = clamp01(x); return c * c * (3 - 2 * c); };
const smoothArea = (x: number) => x <= 0 ? 0 : x >= 1 ? x - 0.5 : x ** 3 - x ** 4 / 2;
const smoothSlope = (x: number) => { const c = clamp01(x); return 6 * c * (1 - c); };

/** Distance (m), speed (m/s) and acceleration (m/s²) after `t` seconds; the ride is compressed, so it pulls harder than a real train. */
export function rideMotion(t: number): { distance: number; speed: number; accel: number } {
  const time = Math.min(RIDE_SECONDS, Math.max(0, t));
  const up = (time - PULL_AWAY) / SPEED_UP, down = (time - BRAKE) / SLOW_DOWN;
  return {
    distance: TOP_SPEED * (SPEED_UP * smoothArea(up) - SLOW_DOWN * smoothArea(down)),
    speed: TOP_SPEED * (smooth(up) - smooth(down)),
    accel: TOP_SPEED * (smoothSlope(up) / SPEED_UP - smoothSlope(down) / SLOW_DOWN),
  };
}
export const RIDE_DISTANCE = rideMotion(RIDE_SECONDS).distance;

/** Standing by a door, looking across the aisle. Phones turn further so a full window fills the narrow frame. */
export const RIDE_EYE = new THREE.Vector3(0.45, 1.48, 2.9);
export function frameRideCamera(camera: THREE.PerspectiveCamera, aspect: number): void {
  const wide = clamp01((aspect - 0.6) / 0.8);
  const yaw = THREE.MathUtils.degToRad(30 - 7 * wide);
  camera.aspect = aspect;
  camera.fov = 66 - 8 * wide;
  camera.rotation.set(THREE.MathUtils.degToRad(-6), yaw, 0, "YXZ");
  camera.updateProjectionMatrix();
}

// Car layout (m): y = 0 is the floor, x = ±WALL the inner wall faces.
const WALL = 1.4, WALL_THICK = 0.09, CEILING = 2.35, END = 9.75;
const DOORS = [-7.41, -2.47, 2.47, 7.41], DOOR_HALF = 0.65, DOOR_TOP = 1.86, DOOR_TRAVEL = 0.6;
/** Walking bounds of the cabin: inner wall faces, car ends and the doors on the −x side. */
export const RIDE_CABIN = { wall: WALL, end: END, doors: DOORS, doorHalf: DOOR_HALF } as const;
const SILL = 0.9, WINDOW_TOP = 1.82, SEAT = 0.46, BAR_Y = 1.99, BAR_X = 0.8;
interface Bay { z0: number; z1: number; win0: number; win1: number; bench: number; seats: number }
const BAYS: Bay[] = [
  ...[-4.94, 0, 4.94].map(c => ({ z0: c - 1.82, z1: c + 1.82, win0: c - 1.13, win1: c + 1.13, bench: c, seats: 7 })),
  { z0: -END, z1: -8.06, win0: -9.5, win1: -8.75, bench: -8.82, seats: 3 },
  { z0: 8.06, z1: END, win0: 8.75, win1: 9.5, bench: 8.82, seats: 3 },
];
/** Toward the sun: high on the +x side, so it lights the façades seen across the aisle. */
const SUN = new THREE.Vector3(0.7, 0.9, 0.35);

/** Collects coloured parts and merges them into one draw call. */
class Batch {
  constructor(readonly low = false) {}
  private readonly parts: THREE.BufferGeometry[] = [];
  add(source: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0): this {
    const g = source.index ? source.toNonIndexed() : source;
    g.translate(x, y, z);
    const tint = new THREE.Color(color), n = g.getAttribute("position").count;
    const shade = g.hasAttribute("color") ? g.getAttribute("color") : null;
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) tint.toArray(rgb, i * 3);
    if (shade) for (let i = 0; i < n * 3; i++) rgb[i] = rgb[i]! * shade.getX(Math.floor(i / 3));
    g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
    this.parts.push(g);
    return this;
  }
  box(color: THREE.ColorRepresentation, w: number, h: number, d: number, x: number, y: number, z: number): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z);
  }
  soft(color: THREE.ColorRepresentation, w: number, h: number, d: number, x: number, y: number, z: number, r = 0.015): this {
    return this.add(new RoundedBoxGeometry(w, h, d, this.low ? 1 : 2, r), color, x, y, z);
  }
  merge(occlusion?: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts);
    if (occlusion) {
      const p = g.getAttribute("position"), c = g.getAttribute("color");
      for (let i = 0; i < p.count; i++) {
        const k = occlusion(p.getX(i), p.getY(i), p.getZ(i));
        c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
      }
    }
    return g;
  }
}

type P3 = readonly [number, number, number];
function between(g: THREE.BufferGeometry, a: P3, b: P3): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), span = new THREE.Vector3(...b).sub(from);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.clone().normalize()));
  return g.translate(from.x + span.x / 2, from.y + span.y / 2, from.z + span.z / 2);
}
const distanceTo = (a: P3, b: P3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
const tube = (a: P3, b: P3, r: number) => between(new THREE.CylinderGeometry(r, r, distanceTo(a, b), 10, 1, true), a, b);
const limb = (a: P3, b: P3, r: number) => between(new THREE.CapsuleGeometry(r, distanceTo(a, b), 4, 10), a, b);

function roundRect<T extends THREE.Path>(path: T, x0: number, y0: number, x1: number, y1: number, r: number): T {
  path.moveTo(x0 + r, y0);
  path.lineTo(x1 - r, y0); path.quadraticCurveTo(x1, y0, x1, y0 + r);
  path.lineTo(x1, y1 - r); path.quadraticCurveTo(x1, y1, x1 - r, y1);
  path.lineTo(x0 + r, y1); path.quadraticCurveTo(x0, y1, x0, y1 - r);
  path.lineTo(x0, y0 + r); path.quadraticCurveTo(x0, y0, x0 + r, y0);
  return path;
}
interface Rect { z0: number; z1: number; y0: number; y1: number; r: number }
/** A panel parallel to a side wall, from `inset` outward by `depth`, with an optional rounded opening. */
function sidePanel(side: number, outer: Rect, hole: Rect | null, inset: number, depth: number): THREE.BufferGeometry {
  // Turning the shape onto the wall maps its x to -side * z.
  const place = <T extends THREE.Path>(path: T, q: Rect) =>
    roundRect(path, Math.min(-side * q.z0, -side * q.z1), q.y0, Math.max(-side * q.z0, -side * q.z1), q.y1, q.r);
  const shape = place(new THREE.Shape(), outer);
  if (hole) shape.holes.push(place(new THREE.Path(), hole));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 5 })
    .rotateY(side * Math.PI / 2).translate(side * (WALL + inset), 0, 0);
}
const grow = (q: Rect, by: number): Rect => ({ z0: q.z0 - by, z1: q.z1 + by, y0: q.y0 - by, y1: q.y1 + by, r: q.r + by });

/** Indexed grid with smooth normals; row direction × column direction faces the viewer. */
function grid(rows: number, cols: number, at: (row: number, col: number) => readonly [number, number, number, number, number, number]): THREE.BufferGeometry {
  const position: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const [x, y, z, u, v, k] = at(r, c);
    position.push(x, y, z); uv.push(u, v); color.push(k, k, k);
    if (r + 1 < rows && c + 1 < cols) {
      const i = r * cols + c;
      index.push(i, i + cols, i + 1, i + 1, i + cols, i + cols + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Cushion and backrest section: distance from the wall, height, crease shading.
const BENCH: P3[] = [
  [0.47, 0.33, 0.55], [0.525, 0.345, 0.7], [0.55, 0.385, 0.92], [0.54, 0.425, 1], [0.5, 0.448, 1], [0.4, 0.444, 1],
  [0.28, 0.43, 0.96], [0.19, 0.42, 0.78], [0.15, 0.425, 0.5], [0.13, 0.45, 0.62], [0.115, 0.53, 0.92], [0.1, 0.64, 1],
  [0.085, 0.76, 1], [0.07, 0.84, 1], [0.05, 0.878, 0.98], [0.02, 0.89, 0.85], [0, 0.89, 0.7],
];
const ACROSS_SEAT = [0, 0.025, 0.06, 0.14, 0.3, 0.5, 0.7, 0.86, 0.94, 0.975];
/** One upholstered bench: each place is a shallow bucket, pulled in at the stitched seam between places. */
function bench(side: number, centre: number, seats: number): THREE.BufferGeometry {
  const section = side > 0 ? [...BENCH].reverse() : BENCH;
  return grid(section.length, seats * ACROSS_SEAT.length + 1, (row, col) => {
    const [d, y, crease] = section[row]!;
    const f = ACROSS_SEAT[col % ACROSS_SEAT.length]!;
    const seam = Math.min(f, 1 - f) * SEAT;
    const along = (Math.floor(col / ACROSS_SEAT.length) + f) * SEAT;
    const pull = 0.02 * Math.exp(-seam / 0.018) + 0.012 * Math.sin(Math.PI * f) ** 2;
    const back = d < 0.14;
    return [
      side * (WALL - Math.max(0, d - (back ? pull : 0))), y - (back ? 0 : pull), centre - seats * SEAT / 2 + along,
      along / 0.12, (d + y) / 0.12, crease * (1 - 0.5 * Math.exp(-((seam / 0.007) ** 2))),
    ];
  });
}

function texture(size: number, texel: (x: number, y: number) => P3): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set([...texel(x, y), 255], (y * size + x) * 4);
  const t = new THREE.DataTexture(data, size, size);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const grey = (v: number): P3 => [v, v, v];

const doorGap = (z: number) => Math.min(...DOORS.map(c => Math.abs(z - c)));
/** Contact shading near the floor: under the benches and along the door sills. */
function cabinOcclusion(x: number, y: number, z: number): number {
  const ax = Math.abs(x), low = 1 - smooth((y - 0.02) / 0.4);
  const bay = smooth((doorGap(z) - 0.55) / 0.25);
  return 1 - low * (0.62 * bay * smooth((ax - 0.62) / 0.42) + 0.3 * (1 - bay) * smooth((ax - 1.15) / 0.25));
}

interface CabinParts { paint: Batch; steel: Batch; matte: Batch; seat: Batch; glow: Batch; glass: Batch; straps: Batch }

function addDoorLeaf(solid: Batch, glass: Batch, side: number, centre: number, dir: number): void {
  const z0 = Math.min(centre, centre + dir * DOOR_HALF), leaf: Rect = { z0, z1: z0 + DOOR_HALF, y0: 0.01, y1: DOOR_TOP, r: 0.004 };
  const pane: Rect = { z0: z0 + 0.12, z1: z0 + DOOR_HALF - 0.12, y0: 0.78, y1: 1.72, r: 0.06 };
  solid.add(sidePanel(side, leaf, pane, 0.03, 0.035), "#d9dedd");
  solid.add(sidePanel(side, grow(pane, 0.022), pane, 0.024, 0.008), "#23292c");
  solid.box("#1b2022", 0.045, DOOR_TOP - 0.02, 0.022, side * (WALL + 0.046), DOOR_TOP / 2, centre + dir * 0.011);
  solid.soft("#8d9698", 0.012, 0.2, 0.05, side * (WALL + 0.028), 1.02, centre + dir * 0.07, 0.005);
  glass.add(sidePanel(side, pane, null, 0.045, 0.006), "#c9dcda");
}

function addSide(p: CabinParts, side: number): void {
  const at = (d: number) => side * (WALL - d);
  for (const bay of BAYS) {
    const mid = (bay.z0 + bay.z1) / 2, len = bay.z1 - bay.z0;
    const win: Rect = { z0: bay.win0, z1: bay.win1, y0: SILL, y1: WINDOW_TOP, r: 0.07 };
    const half = bay.seats * SEAT / 2;
    p.paint.add(sidePanel(side, { z0: bay.z0, z1: bay.z1, y0: 0, y1: 2.2, r: 0.002 }, win, 0, WALL_THICK), "#eef0ec");
    p.matte.add(sidePanel(side, grow(win, 0.026), win, -0.008, 0.012), "#2a3134");
    p.glass.add(sidePanel(side, win, null, 0.05, 0.006), "#c9dcda");
    p.steel.soft("#c7cdce", 0.035, 0.02, bay.win1 - bay.win0, at(0.012), SILL - 0.012, (bay.win0 + bay.win1) / 2, 0.006);
    if (bay.seats === 7) p.matte.box("#2a3134", 0.02, WINDOW_TOP - SILL, 0.026, at(-0.045), (SILL + WINDOW_TOP) / 2, mid - 0.42);

    // Cantilevered bench over a louvred heater panel.
    p.seat.add(bench(side, bay.bench, bay.seats), "#ffffff");
    p.paint.soft("#b9bfbe", 0.46, 0.06, half * 2, at(0.24), 0.315, bay.bench, 0.02);
    p.steel.box("#a4abac", 0.05, 0.2, half * 2, at(0.03), 0.15, bay.bench);
    for (let i = 0; i < 4; i++) p.matte.box("#30373a", 0.006, 0.014, half * 2 - 0.16, at(0.058), 0.09 + i * 0.038, bay.bench);

    // Bench ends: a moulded lower screen with clear acrylic above, and the pole people lean on.
    for (const dir of [-1, 1]) {
      const z = bay.bench + dir * (half + 0.045);
      if (Math.abs(z) > 9.4) continue;
      const screen = roundRect(new THREE.Shape(), 0, 0.26, 0.54, 0.88, 0.05);
      const acrylic = roundRect(new THREE.Shape(), 0.03, 0.88, 0.5, 1.34, 0.05);
      const across = (shape: THREE.Shape, thick: number) => {
        const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -thick / 2);
        return side > 0 ? g.rotateY(Math.PI).translate(WALL, 0, z) : g.translate(-WALL, 0, z);
      };
      p.paint.add(across(screen, 0.036), "#e4e7e3");
      p.glass.add(across(acrylic, 0.01), "#d8e8e4");
      p.steel.add(tube([at(0.55), 0, z], [at(0.55), CEILING, z], 0.017), "#d3d9da");
      p.steel.add(tube([at(0.03), 1.35, z], [at(0.55), 1.35, z], 0.011), "#d3d9da");
    }
    if (bay.seats === 7) for (const off of [-1.5 * SEAT, 1.5 * SEAT]) {
      const z = bay.bench + off;
      p.steel.add(tube([at(0.53), 0.43, z], [at(0.62), 1.05, z], 0.015), "#d3d9da");
      p.steel.add(tube([at(0.62), 1.05, z], [at(0.6), CEILING, z], 0.015), "#d3d9da");
    }

    // Luggage rack: brackets, slim longitudinal tubes and a thicker front rail.
    const rack = len - 0.3;
    for (const d of [0.07, 0.13, 0.19, 0.25, 0.31]) p.steel.add(tube([at(d), 1.9, mid - rack / 2], [at(d), 1.9, mid + rack / 2], 0.006), "#cfd5d6");
    p.steel.add(tube([at(0.37), 1.915, mid - rack / 2], [at(0.37), 1.915, mid + rack / 2], 0.015), "#dfe4e4");
    const brackets = Math.max(2, Math.round(rack / 1.1) + 1);
    for (let i = 0; i < brackets; i++) p.steel.soft("#bfc6c8", 0.37, 0.034, 0.016, at(0.185), 1.89, mid - rack / 2 + rack * i / (brackets - 1), 0.006);

    // Hanging straps: webbing, moulded sleeve and a rounded triangular loop with its flat edge down.
    const count = bay.seats === 7 ? 8 : 3;
    for (let i = 0; i < count; i++) {
      const z = bay.bench + (i - (count - 1) / 2) * 0.4;
      p.straps.box("#d9d6cb", 0.008, 0.1, 0.03, side * BAR_X, BAR_Y - 0.04, z);
      p.straps.soft("#f0f0eb", 0.026, 0.06, 0.042, side * BAR_X, BAR_Y - 0.105, z, 0.01);
      p.straps.add(p.straps.low ? LOW_LOOP : LOOP, "#f3f3ee", side * BAR_X, BAR_Y - 0.195, z);
    }
  }

  p.steel.add(tube([side * BAR_X, BAR_Y, -END], [side * BAR_X, BAR_Y, END], 0.014), "#d3d9da");
  for (let z = -8.6; z < 9; z += 1.235) p.steel.add(tube([side * BAR_X, BAR_Y, z], [side * BAR_X, CEILING, z], 0.009), "#d3d9da");

  for (const z of DOORS) {
    p.paint.box("#eef0ec", WALL_THICK, 2.2 - DOOR_TOP, DOOR_HALF * 2, side * (WALL + WALL_THICK / 2), (2.2 + DOOR_TOP) / 2, z);
    p.paint.soft("#e6e9e5", 0.13, 0.3, 1.52, at(0.045), 2.02, z, 0.03);
    p.steel.box("#aab1b2", 0.13, 0.008, DOOR_HALF * 2, side * (WALL + 0.02), 0.004, z);
    p.matte.box("#d8b63c", 0.07, 0.006, DOOR_HALF * 2 - 0.04, at(0.1), 0.003, z);
    // Two displays on standby: a plain tone, deliberately no text, map or logo.
    for (const dir of [-1, 1]) {
      p.matte.soft("#15191b", 0.012, 0.2, 0.36, at(0.113), 2.02, z + dir * 0.2, 0.005);
      p.glow.box("#1f4f52", 0.004, 0.165, 0.32, at(0.12), 2.02, z + dir * 0.2);
      p.glow.box("#2c8f86", 0.005, 0.012, 0.32, at(0.12), 1.944, z + dir * 0.2);
    }
  }
}

function strapLoop(low: boolean) {
  const points = Array.from({ length: 18 }, (_, i) => {
    const a = i / 18 * Math.PI * 2, r = 0.056 * (1 + 0.17 * Math.cos(3 * (a - Math.PI / 2)));
    return new THREE.Vector3(0, r * Math.sin(a), r * Math.cos(a));
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), low ? 12 : 26, 0.0075, low ? 4 : 6, true);
}
const LOOP = strapLoop(false), LOW_LOOP = strapLoop(true);

/** A seated commuter. The seat decides the person: face, hair, clothes, pose and what they carry. */
function addPassenger(matte: Batch, side: number, z: number, coat: string, trousers: string, hair: string): void {
  interface Look {
    skin: string; face: P3; build: number; tall: number;
    /** Hairline height above the eyes at the brow, ears and nape, then thickness. */
    cut: readonly [number, number, number, number]; extra?: "tail" | "bun" | "headphones"; glasses?: boolean;
    /** Eyelid closure (0 open, 1 shut) and head pitch, yaw and roll. */
    lid: number; head: P3; pose: "phone" | "book" | "bag" | "lap" | "knees";
    top: "suit" | "puffer" | "hood" | "knit" | "coat"; accent: string;
    legs: "slim" | "straight" | "wide" | "skirt"; shoe: "laced" | "sneaker" | "boot" | "pump"; leather: string; feet: readonly [number, number];
  }
  // Keyed by seat number from the middle of the car toward -z. `face` is width, jaw width and lower-face length.
  const looks: Record<number, Look> = {
    2: { skin: "#cf9f7e", face: [1, 1.08, 1.03], build: 1, tall: 1.01, cut: [0.07, 0.03, -0.05, 0.013], glasses: true, lid: 0.55, head: [0.3, -0.12, 0.02], pose: "book", top: "suit", accent: "#7d2f38", legs: "straight", shoe: "laced", leather: "#2b1c16", feet: [0.03, -0.02] },
    3: { skin: "#e0b496", face: [0.97, 0.9, 0.95], build: 0.91, tall: 0.96, cut: [0.042, -0.085, -0.095, 0.017], lid: 0.12, head: [0.03, 0.42, -0.03], pose: "bag", top: "coat", accent: "#d8c7a4", legs: "skirt", shoe: "boot", leather: "#3a2620", feet: [0.02, 0.05] },
    8: { skin: "#c8966f", face: [0.96, 0.98, 1.06], build: 0.97, tall: 1.02, cut: [0.052, 0.018, -0.06, 0.02], extra: "headphones", lid: 0.5, head: [0.34, 0.08, 0.03], pose: "phone", top: "puffer", accent: "#c9ccc8", legs: "straight", shoe: "sneaker", leather: "#d5d2c8", feet: [0.11, -0.03] },
    10: { skin: "#d6a684", face: [1.03, 0.98, 0.97], build: 0.98, tall: 0.99, cut: [0.048, 0.01, -0.065, 0.023], lid: 0.15, head: [0.04, -0.5, 0.04], pose: "bag", top: "hood", accent: "#e4e0d4", legs: "slim", shoe: "sneaker", leather: "#8c3b34", feet: [-0.03, 0.08] },
    12: { skin: "#e5bb9f", face: [0.94, 0.88, 1], build: 0.9, tall: 0.97, cut: [0.066, -0.16, -0.18, 0.015], lid: 1, head: [0.4, -0.1, 0.13], pose: "lap", top: "coat", accent: "#8f9fae", legs: "slim", shoe: "boot", leather: "#231f20", feet: [0.04, 0.02] },
    13: { skin: "#d9ab8b", face: [1.02, 0.93, 0.93], build: 0.92, tall: 0.95, cut: [0.072, 0.02, -0.045, 0.012], extra: "tail", lid: 0.5, head: [0.33, 0.06, -0.04], pose: "phone", top: "knit", accent: "#ede3d0", legs: "wide", shoe: "pump", leather: "#5b3a2b", feet: [0, 0.04] },
    14: { skin: "#c4936f", face: [1.05, 1.1, 1.02], build: 1, tall: 0.98, cut: [0.088, 0.024, -0.05, 0.007], glasses: true, lid: 0.25, head: [0.06, -0.38, 0], pose: "knees", top: "knit", accent: "#7a6248", legs: "straight", shoe: "laced", leather: "#17171a", feet: [-0.02, 0.02] },
    19: { skin: "#dfb292", face: [0.95, 0.9, 1.02], build: 0.91, tall: 0.97, cut: [0.074, 0.024, -0.03, 0.012], extra: "bun", lid: 0.2, head: [-0.02, -0.24, -0.02], pose: "lap", top: "coat", accent: "#a5473f", legs: "wide", shoe: "pump", leather: "#1f2530", feet: [0.05, -0.01] },
  };
  const seat = Math.round(-z / SEAT), look = looks[seat] ?? looks[2]!;
  const { skin, build, pose, top, accent, legs, shoe, leather, cut } = look;
  const UP = new THREE.Vector3(0, 1, 0), AHEAD = new THREE.Vector3(0, 0, 1);
  const tone = (color: string, k: number) => new THREE.Color(color).multiplyScalar(k);
  const bare = tone(skin, 0.8), lips = new THREE.Color(skin).lerp(new THREE.Color("#a03f42"), 0.42);

  // Body frame: x to the person's left, y up from the floor, z out from the wall. The head has its own frame at eye level.
  const root = new THREE.Matrix4().makeRotationY(-side * Math.PI / 2).setPosition(side * WALL, 0, z);
  const lift = (y: number) => 0.45 + (y - 0.45) * look.tall;
  const headLocal = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...look.head, "YXZ")).setPosition(0, lift(1.045), 0.222)
    .multiply(new THREE.Matrix4().makeTranslation(0, 0.113, 0.025));
  const headAt = root.clone().multiply(headLocal);
  const put = (g: THREE.BufferGeometry, color: THREE.ColorRepresentation, frame = root) => { matte.add(g.applyMatrix4(frame), color); };
  const blob = (size: P3, p: P3, color: THREE.ColorRepresentation, frame = root, w = 10, h = 7) =>
    put(new THREE.SphereGeometry(1, matte.low ? 6 : w, matte.low ? 4 : h).scale(...size).translate(...p), color, frame);

  /** Ring: centre x, y, z, then half-width and half-depth. */
  type Ring = readonly [number, number, number, number, number];
  /** Makes the normals of a wrapped grid continuous where its first and last columns meet. */
  const weld = (g: THREE.BufferGeometry, cols: number) => {
    const n = g.getAttribute("normal"), v = new THREE.Vector3();
    for (let a = 0; a < n.count; a += cols) {
      const b = a + cols - 1;
      v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
    return g;
  };
  /** One closed skin through a run of rings, so bends and joints have no gaps. `square` below 1 makes the section boxier. */
  const sweep = (rings: readonly Ring[], cols: number, axis?: THREE.Vector3, square = 1) => {
    if (matte.low) cols = Math.max(6, Math.ceil(cols / 2));
    const n = rings.length, mid = rings.map(r => new THREE.Vector3(r[0], r[1], r[2]));
    const bulge = (t: number) => Math.sign(t) * Math.abs(t) ** square;
    return weld(grid(n + 2, cols + 1, (row, col) => {
      const i = Math.min(n - 1, Math.max(0, row - 1)), ring = rings[i]!, open = row > 0 && row <= n ? 1 : 0;
      const dir = axis ?? mid[Math.min(i + 1, n - 1)]!.clone().sub(mid[Math.max(i - 1, 0)]!).normalize();
      const u = new THREE.Vector3(1, 0, 0).addScaledVector(dir, -dir.x).normalize(), v = u.clone().cross(dir);
      const a = (col / cols - 0.25) * Math.PI * 2;
      const p = mid[i]!.clone().addScaledVector(u, bulge(Math.cos(a)) * ring[3] * open).addScaledVector(v, bulge(Math.sin(a)) * ring[4] * open);
      return [p.x, p.y, p.z, col / cols, row / (n + 1), 1];
    }), cols + 1);
  };
  /** Section of an upright form at height y. */
  const slice = (rings: readonly Ring[], y: number) => {
    let i = 1;
    while (i < rings.length - 1 && rings[i]![1] < y) i++;
    const a = rings[i - 1]!, b = rings[i]!, t = clamp01((y - a[1]) / (b[1] - a[1]));
    const mix = (n: 2 | 3 | 4) => a[n] + (b[n] - a[n]) * t;
    return { mid: mix(2), wide: mix(3), deep: mix(4) };
  };
  const front = (rings: readonly Ring[], x: number, y: number, square = 1) => {
    const s = slice(rings, y);
    return s.mid + s.deep * (1 - Math.min(1, Math.abs(x) / s.wide) ** (2 / square)) ** (square / 2);
  };

  // Torso: shoulders slope into the neck; a down jacket swells between its quilted seams.
  const BOXY = 0.8;
  const basic: Ring[] = ([
    [0, 0.455, 0.225, 0.162, 0.105], [0, 0.56, 0.236, 0.162, 0.116], [0, 0.68, 0.227, 0.154, 0.113], [0, 0.8, 0.224, 0.164, 0.114],
    [0, 0.9, 0.22, 0.172, 0.106], [0, 0.955, 0.215, 0.158, 0.088], [0, 0.99, 0.212, 0.118, 0.068], [0, 1.02, 0.213, 0.066, 0.054],
  ] as Ring[]).map(r => [0, lift(r[1]), r[2], r[3] * build, r[4] * (0.5 + build / 2)]);
  const torso: Ring[] = top !== "puffer" ? basic : Array.from({ length: 29 }, (_, i) => {
    const y = lift(0.455 + 0.565 * i / 28), s = slice(basic, y), puff = 0.013 * Math.abs(Math.sin(Math.PI * i / 4)) - 0.003;
    return [0, y, s.mid + puff / 2, s.wide + puff / 2, s.deep + puff / 2];
  });
  put(sweep(torso, 22, UP, BOXY), coat);
  /** Cloth lying on the chest between two edges that change with height (t = 0 at the bottom). */
  const patch = (y0: number, y1: number, edges: (t: number) => readonly [number, number], raise: number, color: THREE.ColorRepresentation) =>
    put(grid(7, 5, (row, col) => {
      const t = row / 6, y = lift(y0 + (y1 - y0) * t), [a, b] = edges(t), x = Math.max(a, b) - Math.abs(b - a) * col / 4;
      return [x, y, front(torso, x, y, BOXY) + raise, col / 4, t, 1];
    }), color);
  const collar = (y: number, r: number, thick: number, tall: number, color: THREE.ColorRepresentation) =>
    put(new THREE.TorusGeometry(r, thick, 7, 18).scale(1, 0.95, tall).rotateX(Math.PI / 2 + 0.2).translate(0, lift(y), 0.218), color);
  const buttons = (ys: readonly number[], x: number, color: THREE.ColorRepresentation) => {
    for (const y of ys) blob([0.007, 0.007, 0.004], [x, lift(y), front(torso, x, lift(y), BOXY) + 0.007], color, root, 7, 4);
  };
  const seam = tone(coat, 0.62), fold = tone(coat, 1.18);
  if (top === "suit" || top === "coat") {
    const low = top === "suit" ? 0.74 : 0.84, open = top === "suit" ? 0.052 : 0.042;
    patch(low, 1.005, t => [-open * t, open * t], 0.005, top === "suit" ? "#e9ebea" : accent);
    for (const s of [-1, 1]) {
      patch(low, 0.995, t => [s * open * t, s * (open * t + 0.05 * Math.sin(Math.PI * (0.12 + 0.8 * t)))], 0.011, fold);
      patch(0.6, 0.612, () => [s * 0.06, s * 0.125], 0.006, seam);
    }
    patch(0.47, low, () => [-0.003, 0.003], 0.006, seam);
    buttons(top === "suit" ? [0.71, 0.63] : [0.8, 0.7, 0.6], 0.016, tone(coat, 0.4));
    if (top === "suit") {
      patch(0.75, 0.985, t => [-0.019 + 0.009 * t, 0.019 - 0.009 * t], 0.01, accent);
      blob([0.013, 0.013, 0.009], [0, lift(0.99), front(torso, 0, lift(0.99), BOXY) + 0.01], accent);
      collar(1.012, 0.056, 0.009, 1.9, "#e9ebea");
    } else {
      // A wool scarf wound once, with one end hanging.
      collar(1.012, 0.064, 0.02, 1.15, accent);
      patch(0.8, 0.99, () => [0.012, 0.058], 0.018, tone(accent, 0.93));
      for (let i = 0; i < 5; i++) blob([0.003, 0.012, 0.003], [0.017 + i * 0.009, lift(0.795), front(torso, 0.035, lift(0.795), BOXY) + 0.017], tone(accent, 0.8), root, 5, 4);
    }
  } else if (top === "puffer") {
    collar(1.012, 0.062, 0.018, 1.7, coat);
    patch(0.47, 1.0, () => [-0.006, 0.006], 0.014, accent);
  } else if (top === "hood") {
    collar(1.01, 0.066, 0.021, 1.1, fold);
    blob([0.1, 0.055, 0.032], [0, lift(0.985), 0.15], coat);
    patch(0.52, 0.66, t => [-0.105 + 0.03 * t, 0.105 - 0.03 * t], 0.007, fold);
    for (const s of [-1, 1]) {
      patch(0.87, 0.985, () => [s * 0.026 - 0.003, s * 0.026 + 0.003], 0.01, accent);
      blob([0.004, 0.009, 0.004], [s * 0.026, lift(0.865), front(torso, 0.026, lift(0.865), BOXY) + 0.01], accent, root, 6, 4);
    }
  } else {
    // Open cardigan with ribbed edges over a high-necked top.
    patch(0.5, 1.0, t => [-0.034 - 0.012 * t, 0.034 + 0.012 * t], 0.005, accent);
    for (const s of [-1, 1]) patch(0.47, 0.995, t => [s * (0.034 + 0.012 * t), s * (0.054 + 0.012 * t)], 0.01, seam);
    collar(1.02, 0.053, 0.012, 1.6, accent);
    buttons([0.56, 0.66, 0.76, 0.86], 0.048, tone(coat, 0.35));
  }
  const nape = new THREE.Vector3(0, -0.04, -0.018).applyMatrix4(headLocal), slim = 0.044 + 0.05 * (build - 0.9);
  put(sweep([[0, lift(0.97), 0.21, slim + 0.012, slim + 0.008], [0, lift(1.02), 0.214, slim, slim], [nape.x, nape.y, nape.z, slim, slim]], 12), tone(skin, 0.93));

  // Legs run hip to hem as one tube; the shoe is built around the ankle.
  for (const [i, s] of [-1, 1].entries()) {
    const reach = 0.63 + look.feet[i]!, foot = s * 0.086;
    const [knee, shin, hem]: P3 = legs === "slim" ? [0.056, 0.044, 0.037] : legs === "wide" ? [0.066, 0.066, 0.074] : [0.06, 0.052, 0.049];
    const cloth = legs === "skirt" ? "#2c2729" : trousers, k = legs === "skirt" ? 0.75 : 1;
    const leg: Ring[] = [
      [s * 0.078, 0.505, 0.2, 0.076, 0.072], [s * 0.084, 0.508, 0.4, 0.072, 0.066], [s * 0.088, 0.508, 0.53, knee + 0.004, knee + 0.002],
      [s * 0.089, 0.497, 0.592, knee, knee], [s * 0.089, 0.462, 0.622, knee - 0.002, knee], [s * 0.089, 0.41, 0.63, shin + 0.004, shin + 0.005],
      [s * 0.088, 0.28, (0.63 + reach) / 2, shin, shin + 0.003], [s * 0.087, 0.15, reach, hem, hem + 0.004], [foot, 0.088, reach, hem + 0.002, hem + 0.007],
    ];
    put(sweep(leg.map(r => [r[0], r[1], r[2], r[3] * k, r[4] * k]), 12), cloth);
    if (legs === "straight") {
      put(sweep([[foot, 0.108, reach, hem + 0.005, hem + 0.01], [foot, 0.084, reach, hem + 0.005, hem + 0.01]], 12), tone(trousers, 0.82));
      put(tube([s * 0.084, 0.575, 0.41], [s * 0.088, 0.571, 0.53], 0.0025), tone(trousers, 1.3));
    }
    const step = new THREE.Matrix4().makeRotationY(s * 0.13).setPosition(foot, 0, reach).premultiply(root);
    const sneaker = shoe === "sneaker", sole = sneaker ? 0.015 : 0.009;
    const shell: Ring[] = [
      [0, 0.045, -0.062, 0.022, 0.03], [0, 0.05, -0.045, 0.032, 0.044], [0, 0.05, 0.005, 0.034, 0.045], [0, 0.044, 0.05, 0.036, 0.036],
      [0, 0.037, 0.1, 0.043, 0.028], [0, 0.034, 0.145, 0.04, 0.024], [0, 0.03, 0.175, 0.025, 0.017],
    ];
    put(sweep([[0, 0.17, 0, 0.031, 0.034], [0, 0.05, 0, 0.032, 0.036]], 10), shoe === "pump" ? bare : tone(sneaker ? "#d9d7d0" : leather, 0.9), step);
    if (shoe === "pump") {
      put(sweep([[0, 0.034, -0.062, 0.022, 0.024], [0, 0.035, -0.03, 0.034, 0.027], ...shell.slice(4)], 12, AHEAD), leather, step);
      put(new THREE.BoxGeometry(0.036, 0.022, 0.034).translate(0, 0.012, -0.04), tone(leather, 0.6), step);
      blob([0.032, 0.007, 0.012], [0, 0.063, 0.092], tone(leather, 1.5), step);
    } else {
      put(sweep(shell, 12, AHEAD), leather, step);
      if (shoe === "boot") {
        put(sweep([[0, 0.05, -0.002, 0.041, 0.047], [0, 0.13, -0.004, 0.043, 0.047], [0, 0.215, -0.002, 0.049, 0.053]], 12), leather, step);
        put(sweep([[0, 0.207, -0.002, 0.051, 0.055], [0, 0.22, -0.002, 0.051, 0.055]], 12), tone(leather, 1.5), step);
      } else if (!matte.low) for (let n = 0; n < 3; n++) {
        const q = 0.052 + n * 0.018, y = slice(shell.map(r => [0, r[2], r[1], r[3], r[4]]), q);
        put(limb([-0.016, y.mid + y.deep * 0.93, q], [0.016, y.mid + y.deep * 0.93, q + 0.005], 0.0028), sneaker ? "#f0eee8" : tone(leather, 0.5), step);
      }
    }
    put(sweep(([[-0.066, 0.024], [-0.04, 0.035], [0.03, 0.036], [0.1, 0.045], [0.15, 0.041], [0.182, 0.024]] as const)
      .map(([d, w]): Ring => [0, sole + 0.001, d, w, sole]), 12, AHEAD, 0.6), sneaker ? "#eceae3" : tone(leather, 0.45), step);
  }
  if (legs === "skirt") put(sweep([
    [0, 0.51, 0.2, 0.158, 0.072], [0, 0.514, 0.4, 0.156, 0.067], [0, 0.51, 0.55, 0.152, 0.063], [0, 0.492, 0.612, 0.15, 0.06],
    [0, 0.44, 0.64, 0.15, 0.058], [0, 0.33, 0.645, 0.157, 0.062], [0, 0.23, 0.648, 0.168, 0.068],
  ], 20, undefined, 0.85), trousers);

  /** A sleeve, cuff, wrist, palm and five fingers. `aim` runs along the hand and `back` leaves its back; returns the hand frame. */
  const arm = (s: number, wrist: P3, aim: P3, back: P3, curl: number): THREE.Matrix4 => {
    const puff = top === "puffer" ? 0.005 : 0, elbow: P3 = [s * 0.172 * build, lift(0.685), 0.285];
    const along = (t: number, r: number): Ring => [elbow[0] + (wrist[0] - elbow[0]) * t, elbow[1] + (wrist[1] - elbow[1]) * t, elbow[2] + (wrist[2] - elbow[2]) * t, r, r];
    const upper: Ring[] = [
      [s * 0.115, 0.985, 0.212, 0.026, 0.042], [s * 0.144, 0.966, 0.213, 0.04, 0.052], [s * 0.163, 0.925, 0.215, 0.047, 0.055],
      [s * 0.17, 0.86, 0.22, 0.045 + puff, 0.052 + puff], [s * 0.172, 0.79, 0.23, 0.042, 0.048], [s * 0.173, 0.725, 0.249, 0.043 + puff, 0.049 + puff],
    ];
    put(sweep([...upper.map((r): Ring => [r[0] * build, lift(r[1]), r[2], r[3], r[4]]), along(0, 0.044), along(0.18, 0.042 + puff),
      along(0.4, 0.038), along(0.65, 0.037 + puff), along(0.98, 0.031)], 12), coat);
    put(sweep([along(0.86, 0.035), along(0.99, 0.034)], 12), top === "knit" || top === "hood" ? fold : seam);
    if (top === "suit") put(sweep([along(0.9, 0.029), along(1.05, 0.028)], 12), "#e9ebea");
    const f = new THREE.Vector3(...aim).normalize(), x = new THREE.Vector3(...back).cross(f).normalize();
    const frame = new THREE.Matrix4().makeBasis(x, f.clone().cross(x), f).setPosition(...wrist).premultiply(root), k = 0.9 + (build - 0.9) * 0.9;
    const flesh = (rings: readonly Ring[], cols: number) => put(sweep(rings, cols).scale(k, k, k), skin, frame);
    blob([0.025, 0.021, 0.026], [0, 0, 0], skin, frame);
    flesh([[0, 0, -0.03, 0.022, 0.018], [0, 0, 0, 0.024, 0.017], [0, 0, 0.035, 0.035, 0.015], [0, 0, 0.066, 0.038, 0.013], [0, -0.001, 0.084, 0.035, 0.009]], 10);
    for (const [i, long] of [0.92, 1.06, 1, 0.8].entries()) {
      const at = s * (i - 1.5) * 0.0185;
      flesh([[at, 0, 0.068, 0.009, 0.009], [at, -curl * 0.007, 0.076 + 0.024 * long, 0.0085, 0.0085],
        [at * 0.97, -curl * 0.027, 0.078 + (0.046 - 0.01 * curl) * long, 0.0075, 0.0075], [at * 0.95, -curl * 0.045, 0.078 + (0.064 - 0.032 * curl) * long, 0.006, 0.006]], 6);
    }
    flesh([[-s * 0.02, -0.002, 0.008, 0.013, 0.012], [-s * 0.041, -0.007 - curl * 0.01, 0.034, 0.011, 0.01],
      [-s * 0.046, -0.01 - curl * 0.022, 0.056, 0.0095, 0.009], [-s * 0.042, -0.012 - curl * 0.026, 0.074, 0.007, 0.006]], 7);
    return frame;
  };
  const rest = (s: number) => arm(s, [s * 0.1, 0.602, 0.415], [-s * 0.12, -0.07, 1], [0, 1, 0], 0.35);
  if (pose === "phone") {
    // The phone lies on the palm of one hand; the other hand rests on the thigh.
    const s = seat % 2 ? 1 : -1, held = arm(s, [s * 0.06, lift(0.735), 0.445], [-s * 0.85, 0.3, 0.3], [0, -0.8, 0.6], 0.6);
    rest(-s);
    put(new RoundedBoxGeometry(0.15, 0.009, 0.072, 1, 0.004).translate(0, -0.021, 0.052), seat % 2 ? "#7c93a0" : "#1a1c20", held);
    put(new THREE.BoxGeometry(0.138, 0.001, 0.064).translate(0, -0.0258, 0.052), "#a9c3cc", held);
  } else if (pose === "book") {
    for (const s of [-1, 1]) arm(s, [s * 0.098, lift(0.655), 0.425], [-s * 0.3, 0.55, 0.75], [s * 0.35, -0.75, 0.6], 0.35);
    const open = new THREE.Matrix4().makeRotationX(-0.64).setPosition(0, lift(0.72), 0.462).premultiply(root);
    for (const s of [-1, 1]) {
      const leaf = (w: number, h: number, d: number, y: number) => new THREE.BoxGeometry(w, h, d).translate(s * w / 2, y, 0).rotateZ(s * 0.16);
      put(leaf(0.108, 0.004, 0.158, 0), "#35505a", open);
      put(leaf(0.102, 0.009, 0.15, 0.0065), "#e8e1cf", open);
      for (let n = 0; n < 8; n++) put(leaf(0.078, 0.0006, 0.0025, 0.0114).translate(s * 0.012, 0, -0.054 + n * 0.0155), "#8d8779", open);
    }
  } else if (pose === "bag") {
    const pack = top === "hood", body = pack ? "#39434f" : "#8a5f3f", trim = tone(body, 0.62);
    put(new RoundedBoxGeometry(0.27, 0.18, 0.12, 2, pack ? 0.04 : 0.018).translate(0, 0.665, 0.44), body);
    put(new RoundedBoxGeometry(pack ? 0.19 : 0.25, 0.085, 0.022, 1, 0.009).translate(0, 0.635, 0.505), tone(body, 1.15));
    put(limb([-0.085, 0.69, 0.5], [0.085, 0.69, 0.5], 0.0035), trim);
    blob([0.006, 0.012, 0.004], [0.06, 0.682, 0.507], "#c8b98a", root, 6, 4);
    put(new THREE.TorusGeometry(0.045, 0.006, 6, 14, Math.PI).translate(0, 0.75, 0.47), trim);
    for (const s of [-1, 1]) arm(s, [s * 0.112, 0.776, 0.408], [-s * 0.42, -0.06, 0.9], [0, 1, 0], 0.4);
  } else if (pose === "lap") {
    arm(1, [0.07, 0.606, 0.425], [-0.62, -0.02, 0.78], [0, 1, 0], 0.4);
    arm(-1, [-0.07, 0.63, 0.425], [0.62, -0.04, 0.78], [0, 1, 0], 0.4);
  } else for (const s of [-1, 1]) rest(s);

  // Skull from chin to crown, reshaped per person; every feature is seated on this surface.
  const [wide, jaw, long] = look.face;
  const skull: Ring[] = ([
    [0, -0.112, 0.05, 0.02, 0.02], [0, -0.103, 0.046, 0.036, 0.04], [0, -0.086, 0.03, 0.05, 0.057], [0, -0.06, 0.014, 0.06, 0.073],
    [0, -0.035, 0.005, 0.067, 0.083], [0, -0.01, -0.001, 0.072, 0.089], [0, 0.012, -0.007, 0.073, 0.089], [0, 0.034, -0.004, 0.0735, 0.095],
    [0, 0.06, -0.006, 0.072, 0.092], [0, 0.085, -0.01, 0.06, 0.074], [0, 0.103, -0.012, 0.038, 0.047], [0, 0.112, -0.013, 0.014, 0.018],
  ] as Ring[]).map(r => [0, r[1] < 0 ? r[1] * long : r[1], r[2], r[3] * wide * (1 + (jaw - 1) * clamp01(-r[1] / 0.06)), r[4]]);
  const on = (x: number, y: number, out = 0): P3 => [x, y, front(skull, x, y) + out];
  put(sweep(skull, 26, UP, 0.94), skin, headAt);
  put(sweep([[0, 0.03, 0.082, 0.007, 0.007], [0, 0.008, 0.086, 0.0075, 0.009], [0, -0.012, 0.094, 0.0095, 0.01], [0, -0.024, 0.099, 0.012, 0.0105], [0, -0.033, 0.091, 0.01, 0.006]], 10), skin, headAt);
  const mouth = -0.06 * long, brow = tone(hair, 0.85);
  blob([0.021 * wide, 0.0048, 0.007], on(0, mouth + 0.0045, -0.001), lips, headAt);
  blob([0.018 * wide, 0.0058, 0.0075], on(0, mouth - 0.0052, -0.001), lips, headAt);
  blob([0.022 * wide, 0.0013, 0.0066], on(0, mouth, 0.0002), tone(skin, 0.38), headAt, 10, 5);
  for (const s of [-1, 1]) {
    const x = s * 0.031 * wide, eye = on(x, 0.01, -0.0075);
    blob([0.0125, 0.0115, 0.0115], eye, "#eeeae4", headAt);
    blob([0.0056, 0.0056, 0.003], [eye[0], eye[1] - 0.003 * look.lid, eye[2] + 0.0103], "#21150f", headAt, 8, 5);
    // Lids are shells round the eyeball, swung down from the brow and up from the cheek.
    const shell = (r: number, from: number, sweepBy: number, turn: number, color: THREE.ColorRepresentation) =>
      put(new THREE.SphereGeometry(r, 12, 4, 0, Math.PI * 2, from, sweepBy).scale(1.06, 1, 1).rotateX(turn).translate(...eye), color, headAt);
    const drop = 0.9 * look.lid - 0.12;
    shell(0.0131, 0, 1.25, drop, tone(skin, 0.9));
    shell(0.0136, 1.2, 0.13, drop, "#1f1613");
    shell(0.0129, 0, 1.2, Math.PI + 0.07, tone(skin, 0.94));
    blob([0.0165, 0.0036, 0.0045], on(x * 1.04, 0.0345, 0.0005), brow, headAt, 8, 5);
    blob([0.0072, 0.006, 0.0085], [s * 0.0112, -0.0265, 0.0885], skin, headAt, 8, 6);
    blob([0.0034, 0.0018, 0.004], [s * 0.0062, -0.0335, 0.0935], tone(skin, 0.4), headAt, 6, 4);
    // Ear: a bowl, a rolled rim and a lobe, rooted in the side of the skull.
    const ear = s * (slice(skull, 0).wide + 0.002);
    blob([0.008, 0.026, 0.016], [ear, 0.001, -0.01], bare, headAt);
    put(new THREE.TorusGeometry(0.0165, 0.0042, 6, 14).scale(1, 1.5, 1).rotateY(Math.PI / 2 - s * 0.3).translate(ear + s * 0.006, 0.003, -0.011), skin, headAt);
    blob([0.005, 0.008, 0.007], [ear + s * 0.003, -0.024, -0.005], skin, headAt, 8, 6);
    if (look.glasses) {
      const lens = on(x, 0.008, 0.012);
      put(new THREE.TorusGeometry(0.02, 0.0018, 5, 18).scale(1.1, 0.82, 1).rotateY(s * 0.16).translate(...lens), "#1d1d20", headAt);
      put(tube([lens[0] + s * 0.021, 0.012, lens[2] - 0.004], [ear + s * 0.004, 0.018, -0.008], 0.0018), "#1d1d20", headAt);
      put(tube([0, 0.012, 0.103], [lens[0] - s * 0.02, 0.012, lens[2] + 0.002], 0.0017), "#1d1d20", headAt);
    }
  }

  // Hair: an outer and an inner sheet meeting at the cut line, combed into locks. Lengths below the ears hang straight.
  const [fringe, sides, napeCut, thick] = cut, hangs = sides < -0.03, crown = 0.112 + thick;
  const locks = matte.low ? 20 : 44;
  put(weld(grid(13, locks + 1, (row, col) => {
    const a = (-0.25 - col / locks) * Math.PI * 2, ahead = Math.sin(a), c = col % locks;
    const lock = 0.5 + 0.28 * Math.sin(c * 1.9 + seat) + 0.22 * Math.sin(c * 0.83 + seat * 2);
    const edge = (ahead > 0 ? sides + (fringe - sides) * smooth((ahead - 0.5) / 0.22) : sides + (napeCut - sides) * smooth(-ahead / 0.6)) + 0.009 * (lock - 0.5);
    const t = Math.min(1, row / 10), y = row <= 10 ? crown - (crown - edge) * t * t : row === 11 ? edge + 0.003 : Math.max(edge, hangs ? 0 : edge) + 0.008;
    const s = slice(skull, y > 0 ? y * 0.112 / crown : hangs ? 0 : y);
    const out = row === 0 ? 0 : row <= 10 ? thick * (0.72 + 0.4 * lock * t) : row === 11 ? thick * 0.2 : -0.012, open = row === 0 ? 0 : 1;
    return [Math.cos(a) * (s.wide + out) * open, y, s.mid + ahead * (s.deep + out) * open, col / locks, t, (0.72 + 0.4 * lock) * (row > 10 ? 0.6 : 1)];
  }), locks + 1), hair, headAt);
  if (look.extra === "tail") {
    put(sweep([[0, 0.035, -0.1, 0.018, 0.018], [0, 0.03, -0.122, 0.022, 0.021], [0.004, -0.01, -0.132, 0.025, 0.02], [0.008, -0.06, -0.124, 0.021, 0.016], [0.01, -0.105, -0.118, 0.007, 0.006]], 10), hair, headAt);
    blob([0.02, 0.02, 0.009], [0, 0.034, -0.11], accent, headAt);
  } else if (look.extra === "bun") {
    blob([0.036, 0.034, 0.03], [0, 0.05, -0.118], hair, headAt, 12, 8);
    put(new THREE.TorusGeometry(0.026, 0.006, 6, 14).translate(0, 0.05, -0.102), accent, headAt);
  } else if (look.extra === "headphones") {
    const r = slice(skull, 0).wide + 0.024;
    put(new THREE.TorusGeometry(r, 0.0065, 6, 22, Math.PI).scale(1, (crown + 0.008) / r, 1.6).translate(0, 0, -0.012), "#24272b", headAt);
    for (const s of [-1, 1]) {
      put(new THREE.CylinderGeometry(0.03, 0.032, 0.022, 14).rotateZ(-s * Math.PI / 2).translate(s * (r - 0.004), -0.002, -0.012), "#24272b", headAt);
      put(new THREE.CylinderGeometry(0.02, 0.022, 0.005, 12).rotateZ(-s * Math.PI / 2).translate(s * (r + 0.009), -0.002, -0.012), accent, headAt);
    }
  }
}

function buildCabin(scene: THREE.Scene, line: RailDemoLink["lineId"], low: boolean) {
  const p: CabinParts = { paint: new Batch(low), steel: new Batch(low), matte: new Batch(low), seat: new Batch(low), glow: new Batch(low), glass: new Batch(low), straps: new Batch(low) };
  addSide(p, -1);
  addSide(p, 1);

  // Ceiling: coved sides, recessed lamp strips and one long air-conditioning diffuser.
  const vault: [number, number][] = [[-1.4, 2.16], [-1.36, 2.22], [-1.26, 2.28], [-1.1, 2.33], [-0.95, 2.35], [0.95, 2.35], [1.1, 2.33], [1.26, 2.28], [1.36, 2.22], [1.4, 2.16]];
  p.paint.add(grid(vault.length, 2, (row, col) => { const [x, y] = vault[row]!; return [x, y, col ? END : -END, 0, 0, 1 - 0.24 * smooth((Math.abs(x) - 1) / 0.4)]; }), "#f1f2ee");
  p.paint.soft("#dfe3e1", 0.44, 0.05, 18.8, 0, 2.335, 0, 0.02);
  p.matte.box("#3a4244", 0.31, 0.006, 18.4, 0, 2.308, 0);
  for (let z = -9.15; z < 9.2; z += 0.07) p.paint.box("#e9ebe8", 0.31, 0.016, 0.014, 0, 2.3, z);
  for (const x of [-0.52, 0.52]) for (let z = -8.645; z < 9; z += 2.47) {
    p.steel.soft("#c4cacb", 0.2, 0.022, 2.36, x, 2.342, z, 0.008);
    p.glow.box("#fffaf0", 0.155, 0.014, 2.3, x, 2.329, z);
  }

  // End walls with a glazed gangway door and the lit neighbour car behind it.
  for (const end of [-1, 1]) {
    const z = end * END;
    for (const side of [-1, 1]) p.paint.box("#e9ebe7", 0.98, 2.35, 0.08, side * 0.91, 1.175, z);
    p.paint.box("#e9ebe7", 0.84, 0.45, 0.08, 0, 2.125, z);
    for (const side of [-1, 1]) p.steel.box("#c5cbcc", 0.13, 1.9, 0.035, side * 0.355, 0.95, z);
    p.steel.box("#c5cbcc", 0.6, 0.62, 0.035, 0, 0.31, z);
    p.steel.box("#c5cbcc", 0.6, 0.18, 0.035, 0, 1.81, z);
    p.glass.box("#c9dcda", 0.58, 1.1, 0.01, 0, 1.17, z);
    p.paint.box("#b9bfbd", 1.6, 2.3, 0.05, 0, 1.15, end * (END + 1.2));
  }

  addPassenger(p.matte, -1, -0.92, "#3d4b5c", "#2b2e36", "#231d1a");
  addPassenger(p.matte, -1, -5.86, "#8a7a63", "#3c4048", "#2c211b");
  addPassenger(p.matte, -1, -4.48, "#5c6b58", "#2a2c31", "#1d1a19");
  addPassenger(p.matte, -1, -8.82, "#a69c8d", "#33415a", "#3a2a20");
  addPassenger(p.matte, 1, -1.38, "#6d3f45", "#34363c", "#241c18");
  addPassenger(p.matte, 1, -3.56, "#2e3a4d", "#5a554c", "#1c1918");
  addPassenger(p.matte, 1, -5.4, "#c2b7a3", "#2b3442", "#332620");
  addPassenger(p.matte, 1, -6.32, "#454a52", "#26282c", "#1e1b1a");
  p.matte.soft("#7a5a3c", 0.26, 0.2, 0.4, -1.2, 2.01, -4.2, 0.05).soft("#34424f", 0.24, 0.18, 0.34, 1.21, 2.0, -5.7, 0.06);

  // Only the -x doors open; the far side stays shut. All leaves moving the same way share a mesh.
  const sliding = [-1, 1].map(dir => {
    const solid = new Batch(low), pane = new Batch(low);
    for (const z of DOORS) {
      addDoorLeaf(solid, pane, -1, z, dir);
      addDoorLeaf(p.paint, p.glass, 1, z, dir);
    }
    return { dir, solid, pane };
  });

  const speckle = texture(128, (x, y) => grey(214 + 30 * hash(x, y) - (hash(y + 7, x) > 0.95 ? 46 : 0)));
  const weave = texture(32, (x, y) => {
    const thread = 0.82 + 0.1 * ((x + y) % 2) + 0.08 * hash(x, y);
    const fleck = (x % 16 < 3 && y % 16 < 5) || ((x + 8) % 16 < 3 && (y + 8) % 16 < 5);
    if (line === "jr-yamanote") return fleck ? [146 * thread, 178 * thread, 94 * thread] : [77 * thread, 104 * thread, 72 * thread];
    if (line === "jr-shonan-shinjuku") return fleck ? [188 * thread, 131 * thread, 81 * thread] : [57 * thread, 88 * thread, 129 * thread];
    if (line === "jr-chuo-rapid") return fleck ? [214 * thread, 122 * thread, 84 * thread] : [158 * thread, 62 * thread, 50 * thread];
    return fleck ? [70 * thread, 142 * thread, 124 * thread] : [38 * thread, 112 * thread, 98 * thread];
  });
  const standard = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const paint = standard({ roughness: 0.42, metalness: 0.02 });
  const glass = standard({ roughness: 0.06, metalness: 0, transparent: true, opacity: 0.13, depthWrite: false });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, name: string, order = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };
  const floor = grid(29, 131, (row, col) => {
    const x = -WALL + row * 0.1, z = END - col * 0.15;
    return [x, 0, z, x / 0.5, z / 0.5, 1];
  });
  add(new Batch().add(floor, "#7d8583").merge(cabinOcclusion), standard({ map: speckle, roughness: 0.62 }), "floor");
  add(p.paint.merge(), paint, "paint");
  add(p.steel.merge(cabinOcclusion), standard({ roughness: 0.27, metalness: 0.88 }), "steel");
  add(p.matte.merge(cabinOcclusion), standard({ roughness: 0.86 }), "matte");
  add(p.seat.merge(), standard({ map: weave, roughness: 0.94 }), "upholstery");
  add(p.glow.merge(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), "lamps");
  const straps = add(p.straps.merge(), paint, "straps");
  straps.matrixAutoUpdate = false;

  const leaves = sliding.map(({ dir, solid, pane }) => ({
    dir, meshes: [add(solid.merge(), paint, "door"), add(pane.merge(), glass, "door-glass", 2)],
  }));
  add(p.glass.merge(), glass, "glass", 2);
  return { straps, leaves, add };
}

/** Sunlight through the +x windows, projected along the sun direction onto the floor. */
function sunPatches(): THREE.BufferGeometry {
  const panes = [
    ...BAYS.map(b => [b.win0, b.win1, SILL, WINDOW_TOP] as const),
    ...DOORS.flatMap(z => [[z - 0.53, z - 0.12, 0.78, 1.72], [z + 0.12, z + 0.53, 0.78, 1.72]] as const),
  ];
  return mergeGeometries(panes.map(([z0, z1, y0, y1]) => grid(2, 2, (row, col) => {
    const y = row ? y0 : y1;
    return [WALL - y * SUN.x / SUN.y, 0.007, (col ? z0 : z1) - y * SUN.z / SUN.y, col, row, 1];
  })));
}

const BLOCK = 240, STREET_Y = -7.5;
function random(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** A box whose façade texture repeats once per 3.2 m bay and 3 m storey (four of each per tile). */
function building(w: number, h: number, d: number, shift: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4), span = face < 2 ? d : w;
    if (face === 2 || face === 3) uv.setXY(i, 0.002, 0.002);
    else uv.setXY(i, uv.getX(i) * span / 12.8 + shift / 4, uv.getY(i) * h / 12 + shift / 4);
  }
  return g;
}

function addCitySide(side: number, homes: Batch, offices: Batch, props: Batch): void {
  const rnd = random(side > 0 ? 4211 : 977);
  const pick = <T>(list: readonly [T, ...T[]]): T => list[Math.floor(rnd() * list.length)] ?? list[0];
  const walls = ["#e9e2d5", "#d9d3c8", "#efece6", "#cfc4b3", "#d6dadb", "#c9a992", "#e5dccb"] as const;
  const roofs = ["#59636c", "#6d5a50", "#4d565c", "#7b7a75", "#55695f"] as const;
  // Rooftops near the line sit around eye level, so the sky and the rows behind stay visible.
  const rows = [
    { x: 11.5, low: 2, high: 3, tall: 0.05, tower: 4 },
    { x: 25, low: 2, high: 4, tall: 0.15, tower: 7 },
    { x: 44, low: 3, high: 5, tall: 0.2, tower: 9 },
    { x: 75, low: 3, high: 6, tall: 0.3, tower: 13 },
    { x: 120, low: 4, high: 7, tall: 0.35, tower: 18 },
  ];
  for (const [r, row] of rows.entries()) {
    for (let z = 4; z < BLOCK - 8;) {
      const w = (2 + Math.floor(rnd() * 3) + (r > 2 ? 3 : 0)) * 3.2, gap = 0.8 + rnd() * (r ? 5 : 2.4);
      // Keep the side streets, one every 40 m, open to the horizon.
      if (Math.floor(z / 40) !== Math.floor((z + w + 3) / 40)) { z = (Math.floor(z / 40) + 1) * 40 + 4; continue; }
      const floors = rnd() < row.tall ? row.tower - Math.floor(rnd() * 2) : row.low + Math.floor(rnd() * (row.high - row.low + 1));
      const deep = (2 + Math.floor(rnd() * 2)) * 3.2, h = floors * 3;
      const x = side * (row.x + deep / 2 + rnd() * 1.5), zc = z + w / 2, top = STREET_Y + h;
      const face = x - side * deep / 2, office = floors > 3 && rnd() < 0.55, wall = pick(walls);
      (office ? offices : homes).add(building(deep, h, w, Math.floor(rnd() * 4)), wall, x, STREET_Y + h / 2, zc);
      if (floors === 2 && rnd() < 0.75) {
        const gable = new THREE.Shape([new THREE.Vector2(-deep / 2 - 0.4, 0), new THREE.Vector2(deep / 2 + 0.4, 0), new THREE.Vector2(0, 1.7)]);
        props.add(new THREE.ExtrudeGeometry(gable, { depth: w + 0.6, bevelEnabled: false }), pick(roofs), x, top, z - 0.3);
      } else {
        props.box("#b9b7b0", deep + 0.2, 0.45, w + 0.2, x, top + 0.2, zc);
        if (r < 3) {
          props.box("#cdd0cf", 0.8, 0.9, 0.9, x + side * 0.6, top + 0.85, zc - w * 0.25).box("#c2c6c6", 0.8, 0.9, 0.9, x - side * 0.5, top + 0.85, zc - w * 0.1);
          props.box(wall, 2.4, 2.3, 2.6, x + side * 0.4, top + 1.5, zc + w * 0.25);
          if (floors > 3) props.add(new THREE.CylinderGeometry(0.8, 0.8, 1.6, 12), "#d9dcd8", x - side * 0.8, top + 1.6, zc);
        }
      }
      // Balconies facing the line on the nearer homes.
      if (r < 3 && !office && floors > 2) for (let f = 1; f < floors; f++) {
        props.box("#dedbd3", 1, 0.14, w - 0.6, face - side * 0.5, STREET_Y + f * 3 + 0.05, zc);
        props.box(f % 2 ? "#c8ccca" : "#d2d0c8", 0.07, 0.95, w - 0.6, face - side * 0.97, STREET_Y + f * 3 + 0.6, zc);
        props.box("#eceeec", 0.32, 0.6, 0.8, face - side * 0.3, STREET_Y + f * 3 + 0.42, zc + w * 0.32);
      }
      z += w + gap;
    }
  }
  for (let z = 15; z < BLOCK; z += 30) {
    props.add(new THREE.CylinderGeometry(0.13, 0.18, 9.4, 8), "#a5a49e", side * 10.6, STREET_Y + 4.7, z);
    props.box("#8d8f8d", 0.09, 0.09, 1.7, side * 10.6, 1.35, z).box("#8d8f8d", 1.5, 0.09, 0.09, side * 10.6, 0.75, z);
    props.add(new THREE.CylinderGeometry(0.24, 0.24, 0.75, 10), "#b7babb", side * 10.25, 0.15, z);
  }
  for (const [x, y] of [[10, 0.82], [10.6, 1.42], [11.2, 0.82]] as const) props.box("#33383b", 0.035, 0.035, BLOCK, side * x, y, BLOCK / 2);
  for (let z = 9; z < BLOCK; z += 13 + rnd() * 9) {
    const x = side * (22.5 + rnd() * 1.5), size = 1.5 + rnd() * 0.8;
    props.add(new THREE.CylinderGeometry(0.13, 0.2, 4.5, 7), "#5f4f41", x, STREET_Y + 2.2, z);
    for (const [dx, dy, dz, k] of [[0, 5.6, 0, 1], [0.9, 4.9, 0.7, 0.72], [-0.8, 5, -0.8, 0.76]] as const) {
      props.add(new THREE.IcosahedronGeometry(size * k, props.low ? 0 : 2), pick(["#5f7a4c", "#6b8552", "#51704a"]), x + dx, STREET_Y + dy, z + dz);
    }
  }
  // Viaduct parapet, its coping and electrification masts.
  props.box("#b9b8b1", 0.22, 1.1, BLOCK, side * 6.8, -0.8, BLOCK / 2).box("#8f9696", 0.3, 0.06, BLOCK, side * 6.8, -0.22, BLOCK / 2);
  for (let z = 20; z < BLOCK; z += 40) props.box("#8b9391", 0.2, 8, 0.2, side * 6.5, 2.6, z).box("#8b9391", 1.6, 0.1, 0.1, side * 5.8, 5.4, z);
}

/** One side platform with a thin canopy. The low rear railing keeps the city in view. */
function platform(): THREE.BufferGeometry {
  const b = new Batch(), z0 = -34, z1 = 18, mid = (z0 + z1) / 2, len = z1 - z0;
  b.box("#a7a69f", 4.5, 1.2, len, -3.9, -0.64, mid);
  b.box("#e6e4dc", 0.12, 0.012, len, -1.74, -0.036, mid).box("#d9b43a", 0.3, 0.014, len, -2.5, -0.035, mid);
  for (let z = z0 + 0.9; z < z1; z += 1.8) b.box("#8f8e88", 4.3, 0.006, 0.02, -3.9, -0.038, z);
  b.box("#d3d6d3", 4.3, 0.16, len, -4, 3.25, mid).box("#8b9493", 0.16, 0.24, len, -4.7, 3.05, mid);
  for (let z = -30; z < z1; z += 8) {
    b.add(new THREE.CylinderGeometry(0.11, 0.11, 3.2, 14), "#a9b1b0", -4.7, 1.55, z);
    b.box("#f6f5ee", 0.14, 0.05, 3.2, -3.1, 3.13, z + 4);
  }
  for (let z = z0; z <= z1; z += 2) b.box("#98a09f", 0.05, 1.1, 0.05, -6.02, 0.5, z);
  for (const y of [0.3, 0.68, 1.06]) b.box("#a7afae", 0.05, 0.05, len, -6.02, y, mid);
  for (const z of [-17, -9, 6]) b.soft("#4f6d68", 0.5, 0.07, 1.9, -5.4, 0.4, z, 0.02).box("#8b9493", 0.08, 0.42, 1.5, -5.4, 0.17, z);
  // The canopy shades everything under it.
  return b.merge((_x, y) => y < 3 ? 0.72 : 0.85);
}

function buildWorld(scene: THREE.Scene, legs: number, low: boolean) {
  const haze = new THREE.Color("#d9e4ea");
  scene.fog = new THREE.Fog(haze, 45, 225);
  scene.add(new THREE.HemisphereLight("#dcebff", "#a09a8c", 1.7));
  const sun = new THREE.DirectionalLight("#fff0d8", 2.7);
  sun.position.copy(SUN);
  scene.add(sun);

  const dome = new THREE.SphereGeometry(450, 24, 24), zenith = new THREE.Color("#6fa9da"), high = dome.getAttribute("position");
  const tint = new Float32Array(high.count * 3);
  for (let i = 0; i < high.count; i++) haze.clone().lerp(zenith, smooth(high.getY(i) / 230)).toArray(tint, i * 3);
  dome.setAttribute("color", new THREE.BufferAttribute(tint, 3));
  scene.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));

  const homes = new Batch(), offices = new Batch(), props = new Batch(low);
  props.box("#a9a69b", 520, 0.1, BLOCK, 0, STREET_Y - 0.05, BLOCK / 2);
  for (const side of [-1, 1]) {
    props.box("#63676a", 3.4, 0.1, BLOCK, side * 8.9, STREET_Y + 0.05, BLOCK / 2);
    addCitySide(side, homes, offices, props);
  }
  for (let z = 0; z < BLOCK; z += 40) props.box("#686b6d", 500, 0.1, 5, 0, STREET_Y + 0.04, z + 0.5);
  props.box("#99958b", 13.6, 1.2, BLOCK, 0, -1.95, BLOCK / 2);
  for (const x of [3.27, 4.34]) props.box("#8a7d72", 0.08, 0.16, BLOCK, x, -1.27, BLOCK / 2);

  const homeWall = texture(256, (x, y) => {
    const u = x % 64 / 64, v = y % 64 / 64, room = hash(Math.floor(x / 64) + 3, Math.floor(y / 64) + 11);
    if (u < 0.18 || u > 0.82 || v < 0.24 || v > 0.8) return grey(v < 0.04 ? 208 : 240);
    if (u < 0.22 || u > 0.78 || v < 0.28 || v > 0.76 || Math.abs(u - 0.5) < 0.02) return grey(196);
    if (room > 0.55 && (u < 0.34 || (room > 0.8 && u > 0.62))) return [206, 202, 190];
    return [86 + 40 * v, 104 + 46 * v, 118 + 52 * v];
  });
  const officeWall = texture(256, (x, y) => {
    const u = x % 64 / 64, v = y % 64 / 64, room = hash(Math.floor(x / 32), Math.floor(y / 64) + 5);
    if (v < 0.28 || v > 0.9) return grey(v < 0.03 ? 206 : 236);
    if (u % 0.5 < 0.035) return grey(170);
    if (room > 0.6 && v > 0.9 - room * 0.4) return [200, 202, 196];
    return [74 + 50 * v, 98 + 56 * v, 116 + 62 * v];
  });

  const line = new THREE.Group(), stations = new THREE.Group();
  const repeat = (g: THREE.BufferGeometry, m: THREE.Material, offsets: number[], group: THREE.Group) => {
    const mesh = new THREE.InstancedMesh(g, m, offsets.length);
    offsets.forEach((z, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, z)));
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  const flat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const blocks = [-2 * BLOCK, -BLOCK, 0];
  repeat(homes.merge(), new THREE.MeshLambertMaterial({ vertexColors: true, map: homeWall }), blocks, line);
  repeat(offices.merge(), new THREE.MeshLambertMaterial({ vertexColors: true, map: officeWall }), blocks, line);
  repeat(props.merge(), flat, blocks, line);
  repeat(platform(), flat, Array.from({ length: legs + 1 }, (_, i) => -i * RIDE_DISTANCE), stations);
  scene.add(line, stations);
  return { line, stations };
}

export interface RailRideView {
  /** Metres travelled since departure. */
  distance: number;
  /** 0 closed, 1 fully open. */
  doors: number;
  /** Strap lean from acceleration and from side-to-side sway, as slopes. */
  lean: number;
  roll: number;
}

export interface RailRideScene {
  readonly cabin: THREE.Scene;
  readonly world: THREE.Scene;
  update(view: RailRideView): void;
  dispose(): void;
}

export function buildRailRideScene(link?: RailDemoLink, low = false): RailRideScene {
  const cabin = new THREE.Scene(), world = new THREE.Scene();
  const car = buildCabin(cabin, link?.lineId ?? "jr-saikyo", low), city = buildWorld(world, (link?.via?.length ?? 0) + 1, low);
  const soft = texture(64, (x, y) => {
    const edge = (n: number) => smooth(Math.min(n, 63 - n) / 9);
    return grey(255 * edge(x) * edge(y));
  });
  const sunlight = new THREE.MeshBasicMaterial({ color: "#ffe2b0", map: soft, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  car.add(sunPatches(), sunlight, "sunlight", 1);

  cabin.add(new THREE.HemisphereLight("#fffdf8", "#9a9c98", 1.75));
  const daylight = new THREE.DirectionalLight("#fff3e0", 0.75), skylight = new THREE.DirectionalLight("#e2eeff", 0.55);
  daylight.position.copy(SUN);
  skylight.position.set(-1, 0.45, 0.3);
  cabin.add(daylight, skylight);

  return {
    cabin,
    world,
    update({ distance, doors, lean, roll }) {
      city.line.position.z = distance % BLOCK;
      city.stations.position.z = distance;
      for (const { dir, meshes } of car.leaves) for (const mesh of meshes) mesh.position.z = dir * DOOR_TRAVEL * smooth(doors);
      // Every strap pivots on the bar, so one shear about the bar swings them all.
      car.straps.matrix.set(1, -roll, 0, roll * BAR_Y, 0, 1, 0, 0, 0, -lean, 1, lean * BAR_Y, 0, 0, 0, 1);
      car.straps.matrixWorldNeedsUpdate = true;
      // Passing buildings interrupt the sunlight on the floor.
      sunlight.opacity = 0.26 + 0.14 * Math.sin(distance * 0.31) * Math.sin(distance * 0.127 + 1);
    },
    dispose() {
      const used = new Set<{ dispose(): void }>();
      for (const scene of [cabin, world]) {
        scene.traverse(object => {
          if (!(object instanceof THREE.Mesh)) return;
          if (object instanceof THREE.InstancedMesh) used.add(object);
          used.add(object.geometry);
          const material = object.material as THREE.MeshBasicMaterial;
          used.add(material);
          if (material.map) used.add(material.map);
        });
        scene.clear();
      }
      for (const item of used) item.dispose();
    },
  };
}
