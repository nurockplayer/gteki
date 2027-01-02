// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * The inside of a Tokyo Metro Marunouchi Line 2000 series middle car for the return ride
 * (Shin-koenji M03 → Shinjuku M08). Proportions are typical 2000-series dimensions in metres,
 * not a survey of a vehicle. The route diagram is static and the poster artwork is fictional.
 *
 * Same frame as the commuter cabin in railRideScene.ts: y = 0 is the floor, the train heads
 * toward -z, the car is centred on z = 0, the inner wall faces are x = ±1.4 and the car runs
 * z ∈ [-9, 9]. Three doors a side sit at z = -6, 0 and +6 with a 1.4 m clear opening. Both
 * sides work; each side is driven on its own with setDoors(side, open). Facing the direction
 * of travel, left is -x and right is +x. Windows are real openings: the world scene outside
 * shows through them.
 *
 * Two scenes share one camera, as railRideDemo does for the commuter car: draw `world`, clear
 * depth, then draw `cabin`.
 */
import { People, POSE } from "../grand/people.ts";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/** Door centres along the car (m); the same three on both sides. */
export const MARUNOUCHI_DOORS: readonly number[] = [-6, 0, 6];
/** Clear doorway width with the leaves fully open (m). */
export const MARUNOUCHI_DOOR_CLEAR = 1.4;

/** -1 is the left side (-x), +1 the right side (+x), facing the direction of travel. */
/**
 * Seated passengers. From the starting eye the nearest sits beyond the next doors, and each one ahead
 * is either wholly inside or wholly outside the picture on both desktop and phone.
 */
export const MARUNOUCHI_PASSENGERS: readonly { x: number; z: number }[] = [
  { x: -1.14, z: -4.8 }, { x: 1.14, z: -1.8 }, { x: -1.14, z: -1.2 },
  { x: 1.14, z: 4.2 }, { x: 1.14, z: -3.6 }, { x: 1.14, z: -4.8 },
];

export type RideSide = -1 | 1;

export interface MarunouchiRideCabin {
  readonly cabin: THREE.Scene;
  /** Set how far one side's doors are open: 0 closed, 1 fully open. The other side keeps its state. */
  setDoors(side: RideSide, open: number): void;
  loadPassengers(): Promise<THREE.Group | null>;
  /** Release every geometry, material and texture this cabin built. */
  dispose(): void;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const c = clamp01(x); return c * c * (3 - 2 * c); };

// Car layout (m): y = 0 is the floor, x = ±WALL the inner wall faces, z = ±END the car ends.
const WALL = 1.4, WALL_THICK = 0.1, WALL_TOP = 2.2, CEILING = 2.35, END = 9;
const DOOR_HALF = MARUNOUCHI_DOOR_CLEAR / 2, DOOR_TOP = 1.86;
const SILL = 0.95, WINDOW_TOP = 1.82;
const SEAT = 0.6, SEATS = 7, BAR_Y = 1.98, BAR_X = 0.72;
const ROUND_Z = 8.24, ROUND_Y = 1.42, ROUND_R = 0.5, TABLE_OFF = 1.06;

interface Rect { z0: number; z1: number; y0: number; y1: number; r: number }
type Opening =
  | { kind: "rect"; z0: number; z1: number; y0: number; y1: number; r: number }
  | { kind: "circle"; z: number; y: number; r: number };
interface Bay { z0: number; z1: number; wins: readonly Rect[]; round: number | null }
/** Two bench bays between the doors and two free-space end bays, each with its round window. */
const BAYS: readonly Bay[] = [
  { z0: -5.3, z1: -0.7, wins: [{ z0: -4.45, z1: -3.15, y0: SILL, y1: WINDOW_TOP, r: 0.1 }, { z0: -2.85, z1: -1.55, y0: SILL, y1: WINDOW_TOP, r: 0.1 }], round: null },
  { z0: 0.7, z1: 5.3, wins: [{ z0: 1.55, z1: 2.85, y0: SILL, y1: WINDOW_TOP, r: 0.1 }, { z0: 3.15, z1: 4.45, y0: SILL, y1: WINDOW_TOP, r: 0.1 }], round: null },
  { z0: -END, z1: -6.7, wins: [], round: -ROUND_Z },
  { z0: 6.7, z1: END, wins: [], round: ROUND_Z },
];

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
    if (shade) for (let i = 0; i < n; i++) {
      rgb[i * 3] = rgb[i * 3]! * shade.getX(i);
      rgb[i * 3 + 1] = rgb[i * 3 + 1]! * shade.getY(i);
      rgb[i * 3 + 2] = rgb[i * 3 + 2]! * shade.getZ(i);
    }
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
  merge(): THREE.BufferGeometry {
    return mergeGeometries(this.parts);
  }
}

type P3 = readonly [number, number, number];
function between(g: THREE.BufferGeometry, a: P3, b: P3): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), span = new THREE.Vector3(...b).sub(from);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.clone().normalize()));
  return g.translate(from.x + span.x / 2, from.y + span.y / 2, from.z + span.z / 2);
}
const tube = (a: P3, b: P3, r: number, low: boolean) => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return between(new THREE.CylinderGeometry(r, r, len, low ? 6 : 10, 1, true), a, b);
};

function roundRect<T extends THREE.Path>(path: T, x0: number, y0: number, x1: number, y1: number, r: number): T {
  path.moveTo(x0 + r, y0);
  path.lineTo(x1 - r, y0); path.quadraticCurveTo(x1, y0, x1, y0 + r);
  path.lineTo(x1, y1 - r); path.quadraticCurveTo(x1, y1, x1 - r, y1);
  path.lineTo(x0 + r, y1); path.quadraticCurveTo(x0, y1, x0, y1 - r);
  path.lineTo(x0, y0 + r); path.quadraticCurveTo(x0, y0, x0 + r, y0);
  return path;
}
const grow = (q: Rect, by: number): Rect => ({ z0: q.z0 - by, z1: q.z1 + by, y0: q.y0 - by, y1: q.y1 + by, r: q.r + by });

/**
 * A panel parallel to a side wall, from `inset` outward by `depth`, with the given openings.
 * Turning the shape onto the wall maps its x to -side * z.
 */
function wallPanel(side: number, z0: number, z1: number, y0: number, y1: number, openings: readonly Opening[], inset: number, depth: number, seg: number): THREE.BufferGeometry {
  const mapX = (z: number) => -side * z;
  const lx0 = Math.min(mapX(z0), mapX(z1)), lx1 = Math.max(mapX(z0), mapX(z1));
  const shape = roundRect(new THREE.Shape(), lx0, y0, lx1, y1, 0.002);
  for (const o of openings) {
    const hole = new THREE.Path();
    if (o.kind === "rect") roundRect(hole, Math.min(mapX(o.z0), mapX(o.z1)), o.y0, Math.max(mapX(o.z0), mapX(o.z1)), o.y1, o.r);
    else hole.absarc(mapX(o.z), o.y, o.r, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: seg })
    .rotateY(side * Math.PI / 2).translate(side * (WALL + inset), 0, 0);
}

/** A partition across the car: shape x runs from the wall toward the aisle, y is height. */
function acrossPanel(side: number, z: number, shape: THREE.Shape, thick: number, seg: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: seg }).translate(0, 0, -thick / 2);
  return side > 0 ? g.rotateY(Math.PI).translate(WALL, 0, z) : g.translate(-WALL, 0, z);
}

/** Indexed grid with smooth normals; row direction × column direction faces the viewer. Colour channels per vertex. */
function grid(rows: number, cols: number, at: (row: number, col: number) => readonly [number, number, number, number, number, number, number, number]): THREE.BufferGeometry {
  const position: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const [x, y, z, u, v, cr, cg, cb] = at(r, c);
    position.push(x, y, z); uv.push(u, v); color.push(cr, cg, cb);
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

// An aisle of rose vinyl with a darker strip along the walls, just clear of the benches.
const FLOOR_X = [-1.4, -1.28, -1.06, -0.92, -0.68, -0.42, -0.26, -0.21, -0.16, 0, 0.16, 0.21, 0.26, 0.42, 0.68, 0.92, 1.06, 1.28, 1.4];
const FLOOR_Z = Array.from({ length: 37 }, (_, i) => END - i * 0.5);
const FLOOR_MAIN = new THREE.Color("#b45767"), FLOOR_STRIP = new THREE.Color("#6b4644");
function floorGrid(): THREE.BufferGeometry {
  return grid(FLOOR_X.length, FLOOR_Z.length, (row, col) => {
    const x = FLOOR_X[row]!, z = FLOOR_Z[col]!, ax = Math.abs(x);
    const base = ax >= 0.92 ? FLOOR_STRIP : FLOOR_MAIN;
    // Soft lengthwise highlights from the twin ceiling lights.
    const light = Math.exp(-(((ax - 0.21) / 0.075) ** 2)) * (0.055 + 0.025 * Math.cos(z * 2));
    const k = 1 - 0.2 * smooth((ax - 0.7) / 0.7);
    return [x, 0, z, x / 0.5, z / 0.5, base.r * k + light, base.g * k + light, base.b * k + light];
  });
}

// Cushion and backrest section: distance from the wall, height, crease shading.
const BENCH_SECTION: P3[] = [
  [0.54, 0.35, 0.62], [0.535, 0.39, 0.86], [0.51, 0.435, 1], [0.42, 0.45, 1], [0.28, 0.44, 0.97],
  [0.18, 0.425, 0.82], [0.13, 0.435, 0.6], [0.115, 0.53, 0.9], [0.1, 0.66, 1], [0.085, 0.78, 1],
  [0.06, 0.86, 0.98], [0.025, 0.895, 0.86], [0, 0.9, 0.7],
];
const ACROSS_SEAT = [0, 0.025, 0.06, 0.14, 0.3, 0.5, 0.7, 0.86, 0.94, 0.975];
/** One bench: charcoal cushions below, red moquette backrests split by narrow dark panels above. */
function bench(side: number, centre: number, seats: number): THREE.BufferGeometry {
  const section = side > 0 ? [...BENCH_SECTION].reverse() : BENCH_SECTION;
  return grid(section.length, seats * ACROSS_SEAT.length + 1, (row, col) => {
    const [d, y, crease] = section[row]!;
    const f = ACROSS_SEAT[col % ACROSS_SEAT.length]!;
    const seam = Math.min(f, 1 - f) * SEAT;
    const along = (Math.floor(col / ACROSS_SEAT.length) + f) * SEAT;
    const pull = 0.02 * Math.exp(-seam / 0.018) + 0.012 * Math.sin(Math.PI * f) ** 2;
    const back = d < 0.14;
    const k = crease * (back ? 1 : 1 - 0.3 * Math.exp(-((seam / 0.008) ** 2)));
    // UV atlas: the top half of the 32 px weave is the red backrest (one period per seat), the bottom half dark grey.
    const u = back ? along / SEAT : along / 0.08;
    const v = back ? 0.04 + (y / 0.95) * 0.42 : 0.54 + (d / 0.56) * 0.42;
    return [
      side * (WALL - Math.max(0, d - (back ? pull : 0))), y - (back ? 0 : pull), centre - seats * SEAT / 2 + along,
      u, v, k, k, k,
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

interface Parts { paint: Batch; steel: Batch; matte: Batch; seat: Batch; floor: Batch; glow: Batch }

// One sheet for the two LCDs, wood and posters. The lamps sample the white lower margin.
function artwork(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const sheet = document.createElement("canvas");
  sheet.width = sheet.height = 1024;
  const ctx = sheet.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 1024, 1024);
  const circle = (x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  };
  ctx.textAlign = "center";
  const stations = ["新高円寺", "東高円寺", "新中野", "中野坂上", "西新宿", "新宿"];
  for (let i = 0; i < 2; i++) {
    const x = i * 512;
    ctx.fillStyle = "#edf6ff";
    ctx.fillRect(x, 0, 512, 224);
    ctx.fillStyle = "#192a42";
    ctx.font = "bold 39px sans-serif";
    ctx.fillText(i ? "新宿  Shinjuku  →" : "丸ノ内線   M03 – M08", x + 256, 54);
    ctx.fillStyle = "#e32138";
    ctx.fillRect(x, 87, 512, 20);
    for (let j = 0; j < 3; j++) {
      const cx = x + 86 + j * 170, n = 3 * i + j;
      circle(cx, 97, 26, "#e32138");
      circle(cx, 97, 20, "#fff");
      ctx.fillStyle = "#132139";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText("0" + (n + 3), cx, 105);
      ctx.font = "bold 33px sans-serif";
      ctx.fillText(stations[n]!, cx, 175);
    }
  }

  // Vertical walnut grain and a curved field of silver dots fading into it.
  for (let x = 0; x < 384; x++) {
    const v = Math.floor(48 + 19 * hash(x, 3) + 6 * Math.sin(x / 6));
    ctx.strokeStyle = `rgb(${v},${v - 12},${v - 18})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 240);
    ctx.bezierCurveTo(x - 8, 490, x + 10, 610, x, 900);
    ctx.stroke();
  }
  for (let row = 0; row < 33; row++) for (let col = 0; col < 22; col++) {
    const x = 10 + col * 17 + row % 2 * 8, y = 260 + row * 17;
    const fade = clamp01((x - 90) / 210 + (390 - y) / 370);
    if (fade > 0) circle(x, y, 8 * fade, "#e2e4e4");
  }

  // Three original landscape prints with a common type treatment.
  ["海辺の休日", "山の音楽祭", "星空散歩"].forEach((title, i) => {
    const y = 240 + i * 224;
    ctx.fillStyle = ["#8be2ee", "#ffbc84", "#393e82"][i]!;
    ctx.fillRect(400, y, 624, 208);
    circle(913, y + 76, 53, "#fff1bb");
    for (let j = 0; j < 3; j++) {
      ctx.fillStyle = ["#5676ac", "#226989", "#123c58"][j]!;
      ctx.beginPath();
      ctx.moveTo(400, y + 208);
      for (let x = 400; x <= 1024; x += 4)
        ctx.lineTo(x, y + 135 + 22 * j + (i === 1 ? 38 : 15) * Math.sin(x / 54 + j * 2));
      ctx.lineTo(1024, y + 208);
      ctx.fill();
    }
    ctx.fillStyle = i === 2 ? "#fff" : "#142c4b";
    ctx.font = "bold 76px sans-serif";
    ctx.fillText(title, 640, y + 98);
  });
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

function printFace(p: Parts, x: number, y: number, z: number, w: number, h: number, angle: number, tile: number) {
  const face = new THREE.PlaneGeometry(w, h).rotateY(angle);
  const uv = face.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = 1 - uv.getY(i);
    uv.setXY(i, (tile < 2 ? tile * 512 + 4 + u * 504 : 404 + u * 616) / 1024,
      1 - (tile < 2 ? 4 + v * 216 : 244 + (tile - 2) * 224 + v * 200) / 1024);
  }
  p.glow.add(face, "#ffffff", x, y, z);
}

/** Seat-end divider: dark wood-tone panel whose lower and outer edge is one upward-curved silver frame, with a pale dotted part inside the curve. */
function addDivider(p: Parts, side: number, z: number, low: boolean): void {
  const seg = low ? 4 : 8;
  const panel = new THREE.Shape();
  panel.moveTo(0, 0.25);
  panel.lineTo(0, 0.90);
  panel.quadraticCurveTo(0.28, 0.90, 0.5, 1.05);
  panel.lineTo(0.5, 0.36);
  panel.quadraticCurveTo(0.5, 0.25, 0.38, 0.25);
  panel.closePath();

  const frame = new THREE.Shape();
  frame.moveTo(0, 0.955);
  frame.quadraticCurveTo(0.31, 0.955, 0.555, 1.1);
  frame.lineTo(0.59, 1.1);
  frame.lineTo(0.59, 0.35);
  frame.quadraticCurveTo(0.59, 0.245, 0.5, 0.24);
  frame.lineTo(0.38, 0.24);
  frame.lineTo(0.38, 0.26);
  frame.lineTo(0.5, 0.265);
  frame.lineTo(0.5, 1.05);
  frame.quadraticCurveTo(0.28, 0.90, 0, 0.9);
  frame.closePath();

  const wood = acrossPanel(side, z, panel, 0.04, seg);
  const pos = wood.getAttribute("position"), uv = wood.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const across = WALL - side * pos.getX(i);
    uv.setXY(i, (16 + 700 * across) / 1024, 1 - (260 + (1.05 - pos.getY(i)) * 760) / 1024);
  }
  p.glow.add(wood, "#ffffff");
  p.steel.add(acrossPanel(side, z, frame, 0.055, seg), "#dfe2e1");
}

/** A black ring strap: webbing off the bar, a moulded sleeve and a round ring hanging below it. */
function addStrap(p: Parts, side: number, z: number, low: boolean): void {
  const x = side * BAR_X;
  p.matte.box("#1c1e20", 0.036, 0.13, 0.012, x, BAR_Y - 0.075, z);
  p.matte.soft("#15171a", 0.044, 0.05, 0.032, x, BAR_Y - 0.115, z, 0.01);
  p.matte.add(new THREE.TorusGeometry(0.056, 0.0075, low ? 4 : 6, low ? 10 : 22), "#1b1d1f", x, BAR_Y - 0.196, z);
}

function addDoorLeaf(batch: Batch, side: number, centre: number, dir: number, low: boolean): void {
  const z0 = Math.min(centre, centre + dir * DOOR_HALF);
  const leaf: Rect = { z0, z1: z0 + DOOR_HALF, y0: 0.01, y1: DOOR_TOP, r: 0.004 };
  const pane: Rect = { z0: z0 + 0.15, z1: z0 + DOOR_HALF - 0.15, y0: 0.8, y1: 1.66, r: 0.13 };
  const seg = low ? 4 : 7;
  batch.add(wallPanel(side, leaf.z0, leaf.z1, leaf.y0, leaf.y1, [{ kind: "rect", ...pane }], 0.02, 0.03, seg), "#f3e2e2");
  const gasket = grow(pane, 0.024);
  batch.add(wallPanel(side, gasket.z0, gasket.z1, gasket.y0, gasket.y1, [{ kind: "rect", ...pane }], 0.012, 0.014, seg), "#1e2022");
  // Black seals: the meeting edge and the outer edge of each leaf.
  batch.box("#1c1e20", 0.02, DOOR_TOP - 0.03, 0.032, side * (WALL + 0.018), DOOR_TOP / 2, centre + dir * 0.014);
  batch.box("#1c1e20", 0.014, DOOR_TOP - 0.04, 0.022, side * (WALL + 0.018), DOOR_TOP / 2, centre + dir * (DOOR_HALF - 0.012));
}

function addSide(p: Parts, side: number, low: boolean): void {
  const at = (d: number) => side * (WALL - d);
  const seg = low ? 3 : 5, roundSeg = low ? 12 : 22;

  for (const bay of BAYS) {
    const mid = (bay.z0 + bay.z1) / 2, isBench = bay.round === null;
    const openings: Opening[] = isBench
      ? bay.wins.map(w => ({ kind: "rect" as const, ...w }))
      : [{ kind: "circle" as const, z: bay.round!, y: ROUND_Y, r: ROUND_R }];
    p.paint.add(wallPanel(side, bay.z0, bay.z1, 0, WALL_TOP, openings, 0, WALL_THICK, isBench ? seg : roundSeg), "#f9e6e6");

    // Window frames: rounded light rim round each opening, and the round end window in a silver ring.
    for (const win of bay.wins) {
      const rim = grow(win, 0.024);
      p.paint.add(wallPanel(side, rim.z0, rim.z1, rim.y0, rim.y1, [{ kind: "rect", ...win }], -0.006, 0.018, seg), "#dcd5ce");
    }
    if (!isBench) {
      const rz = bay.round!, end = Math.sign(rz), tz = end * (ROUND_Z - TABLE_OFF);
      p.steel.add(new THREE.TorusGeometry(ROUND_R - 0.02, 0.045, low ? 5 : 8, roundSeg).rotateY(Math.PI / 2), "#d5d8d7", at(-0.008), ROUND_Y, rz);
      // Pale box-like table against the wall beside the round window, on a short silver bracket.
      p.paint.soft("#efe6d8", 0.3, 0.36, 0.62, at(0.2), 0.69, tz, 0.035);
      p.paint.soft("#f4ede2", 0.32, 0.04, 0.64, at(0.2), 0.875, tz, 0.015);
      p.steel.box("#c6c9c8", 0.22, 0.03, 0.5, at(0.18), 0.495, tz);
    }

    if (isBench) {
      const half = SEATS * SEAT / 2;
      p.seat.add(bench(side, mid, SEATS), "#ffffff");
      p.paint.soft("#d9d3cc", 0.42, 0.07, half * 2, at(0.25), 0.31, mid, 0.02);
      p.matte.box("#2a2c2e", 0.02, 0.15, half * 2 - 0.2, at(0.08), 0.11, mid);

      for (const dir of [-1, 1]) {
        const z = mid + dir * (half + 0.05);
        addDivider(p, side, z, low);
        // Bright silver pole at the seat end, bowing gently into the aisle on its way up.
        const pole = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(at(0.56), 0, z), new THREE.Vector3(at(0.68), 1.15, z), new THREE.Vector3(at(0.56), CEILING, z),
        );
        p.steel.add(new THREE.TubeGeometry(pole, low ? 6 : 10, 0.016, low ? 5 : 8, false), "#dfe2e1");
      }

      // Small luggage rack and its front rail over the bench.
      const rack = 4.1;
      for (const win of bay.wins) {
        printFace(p, at(0.015), 2.04, (win.z0 + win.z1) / 2, 1.14, 0.28, -side * Math.PI / 2, win.z0 < mid ? 2 : 3);
      }
      for (let i = 1; i <= 7; i++) {
        const x = at(i * 0.058);
        p.steel.add(tube([x, 1.865, mid - rack / 2], [x, 1.865, mid + rack / 2], i === 7 ? 0.016 : 0.008, low), "#e1e4e5");
      }
      for (const dz of [-2, -1, 0, 1, 2]) {
        p.steel.box("#c9cccb", 0.42, 0.024, 0.028, at(0.21), 1.845, mid + dz);
        p.steel.add(tube([at(0.41), 1.85, mid + dz], [at(0), 2.14, mid + dz], 0.012, low), "#d5d8d7");
      }

      for (let i = 0; i < 12; i++) addStrap(p, side, mid + (i - 5.5) * 0.36, low);
    }
  }

  // Strap bar, its hangers and the rings over the free-space ends.
  p.steel.add(tube([side * BAR_X, BAR_Y, -END + 0.2], [side * BAR_X, BAR_Y, END - 0.2], 0.013, low), "#d5d8d7");
  for (let z = -7.8; z <= 7.9; z += 2.6) p.steel.add(tube([side * BAR_X, BAR_Y, z], [side * BAR_X, CEILING, z], 0.008, low), "#d5d8d7");
  for (const end of [-1, 1]) for (const dz of [0.55, 0.95, 1.35, 1.75]) addStrap(p, side, end * (6.7 + dz), low);

  for (const c of MARUNOUCHI_DOORS) {
    // Lintel over the doorway, 0.9 m of solid wall where each leaf parks; yellow jamb strips and sill line.
    p.paint.add(wallPanel(side, c - DOOR_HALF, c + DOOR_HALF, DOOR_TOP, WALL_TOP, [], 0, WALL_THICK, 2), "#f9e6e6");
    for (const dir of [-1, 1]) p.paint.box("#e5c235", 0.01, 1.3, 0.07, at(-0.004), 1.0, c + dir * (DOOR_HALF + 0.045));
    p.floor.box("#3f4143", 0.14 + WALL_THICK, 0.005, MARUNOUCHI_DOOR_CLEAR, at(0.07 - WALL_THICK / 2), 0.0025, c);
    p.paint.box("#e5c235", 0.045, 0.006, MARUNOUCHI_DOOR_CLEAR - 0.04, at(0.055), 0.007, c);

    p.matte.box("#292b32", 0.028, 0.284, 1.18, at(0.014), 2.025, c);
    for (const i of [0, 1]) printFace(p, at(0.03), 2.025, c + side * (i - 0.5) * 0.58, 0.56, 0.25, -side * Math.PI / 2, i);
  }
}

function addEndWall(p: Parts, end: number, low: boolean): void {
  const zc = end * (END + 0.04);
  const inward = (d: number) => end * (END - d);
  p.paint.box("#f9e6e6", 2 * WALL, CEILING, 0.08, 0, CEILING / 2, zc);
  // Glazed gangway door with its silver frame; the glass is a dark panel, not a see-through hole.
  p.steel.box("#c8cbcb", 0.09, 2.06, 0.06, -0.5, 1.03, inward(0.03));
  p.steel.box("#c8cbcb", 0.09, 2.06, 0.06, 0.5, 1.03, inward(0.03));
  p.steel.box("#c8cbcb", 1.09, 0.1, 0.06, 0, 2.1, inward(0.03));
  p.paint.box("#ddd8d1", 0.92, 1.98, 0.04, 0, 0.99, inward(0.025));
  p.matte.box("#2c3032", 0.52, 0.78, 0.012, 0, 1.38, inward(0.055));
  p.steel.add(tube([0.36, 0.95, inward(0.075)], [0.36, 1.25, inward(0.075)], 0.012, low), "#d5d8d7");
}

/** Build the 2000-series middle car; `low` cuts curve segments and strap roundness for the low tier. */
export function buildMarunouchiRideCabin(low = false, deferPassengers = false): MarunouchiRideCabin {
  const cabin = new THREE.Scene();
  const p: Parts = {
    paint: new Batch(low), steel: new Batch(low), matte: new Batch(low),
    seat: new Batch(low), floor: new Batch(low), glow: new Batch(low),
  };

  const speckle = texture(128, (x, y) => {
    const v = 222 + 26 * hash(x, y) - (hash(y + 7, x) > 0.96 ? 42 : 0);
    return [v, v, v];
  });
  const weave = texture(32, (x, y) => {
    const thread = 0.84 + 0.1 * ((x + y) % 2) + 0.06 * hash(x, y);
    if (y >= 16) {
      const v = 96 * thread;
      return [v, v * 0.98, v];
    }
    // Red backrest with a narrow dark panel at the left edge of each seat period (x < 7 of 32).
    const red = x >= 7;
    return red ? [168 * thread, 44 * thread, 50 * thread] : [58 * thread, 52 * thread, 54 * thread];
  });

  p.floor.add(floorGrid(), "#ffffff");
  addSide(p, -1, low);
  addSide(p, 1, low);
  addEndWall(p, -1, low);
  addEndWall(p, 1, low);

  // Warm white coved ceiling, the raised centre panel and two long lamp strips.
  const vault: [number, number][] = [[-1.4, 2.16], [-1.36, 2.22], [-1.26, 2.28], [-1.1, 2.33], [-0.9, 2.35], [0.9, 2.35], [1.1, 2.33], [1.26, 2.28], [1.36, 2.22], [1.4, 2.16]];
  p.paint.add(grid(vault.length, 2, (row, col) => {
    const [x, y] = vault[row]!, k = 1 - 0.18 * smooth((Math.abs(x) - 0.95) / 0.45);
    return [x, y, col ? END : -END, 0, 0, k, k, k];
  }), "#f5f1ea");
  p.paint.soft("#eeebe4", 0.74, 0.075, 2 * END - 0.5, 0, 2.33, 0, 0.03);
  for (const x of [-0.52, 0.52]) {
    p.steel.box("#cdd1d0", 0.19, 0.02, 2 * END - 0.6, x, 2.343, 0);
    const lamp = new THREE.BoxGeometry(0.15, 0.014, 2 * END - 0.7);
    const uv = lamp.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.04);
    p.glow.add(lamp, "#fff8ec", x, 2.328, 0);
  }
  for (const z of [-6, -3, 0, 3, 6]) {
    p.steel.box("#aeb4b7", 0.94, 0.035, 0.04, 0, 2.28, z);
    for (const dir of [-1, 1]) printFace(p, 0, 2.115, z + dir * 0.002, 0.9, 0.3, dir > 0 ? 0 : Math.PI, z === 0 ? 4 : z < 0 ? 2 : 3);
  }

  const standard = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const paint = standard({ roughness: 0.42, metalness: 0.02 });
  const steel = standard({ roughness: 0.3, metalness: 0.3 });
  const matte = standard({ roughness: 0.86 });
  const floorMat = new THREE.MeshBasicMaterial({ map: speckle, vertexColors: true, toneMapped: false });
  const seatMat = standard({ map: weave, roughness: 0.94 });
  const lamps = new THREE.MeshBasicMaterial({ map: artwork(), vertexColors: true, toneMapped: false });

  const add = (g: THREE.BufferGeometry, m: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    cabin.add(mesh);
    return mesh;
  };
  add(p.floor.merge(), floorMat, "floor");
  add(p.paint.merge(), paint, "paint");
  add(p.steel.merge(), steel, "steel");
  add(p.matte.merge(), matte, "matte");
  add(p.seat.merge(), seatMat, "upholstery");
  add(p.glow.merge(), lamps, "lamps");

  // Door leaves: two batches a side (one sliding toward each end), sharing the paint material.
  const leaves = new Map<RideSide, { dir: number; mesh: THREE.Mesh }[]>();
  for (const side of [-1, 1] as const) {
    const group: { dir: number; mesh: THREE.Mesh }[] = [];
    for (const dir of [-1, 1]) {
      const batch = new Batch(low);
      for (const c of MARUNOUCHI_DOORS) addDoorLeaf(batch, side, c, dir, low);
      group.push({ dir, mesh: add(batch.merge(), paint, `${side < 0 ? "door-left" : "door-right"}-${dir < 0 ? "a" : "b"}`) });
    }
    leaves.set(side, group);
  }

  // Interior light rig: bright warm-white fill from the ceiling lamps, with a soft key on each wall.
  cabin.add(new THREE.HemisphereLight("#fff8ef", "#efe4da", 1.15));
  cabin.add(new THREE.AmbientLight("#fff6ee", 0.5));
  const bounce = new THREE.DirectionalLight("#fff2e0", 0.6);
  bounce.position.set(0.3, -0.9, 0.2);
  cabin.add(bounce);
  const fill = new THREE.DirectionalLight("#f2f0ee", 0.35);
  fill.position.set(-0.6, 0.8, -0.5);
  cabin.add(fill);

  const setDoors = (side: RideSide, open: number): void => {
    const t = clamp01(open);
    for (const leaf of leaves.get(side) ?? []) leaf.mesh.position.z = leaf.dir * DOOR_HALF * t;
  };

  // Grand's existing commuter GLBs load asynchronously, possibly after the ride ends.
  let people: People | undefined;
  const loadPassengers = async () => {
    if (typeof document === "undefined") return null;
    people ??= new People(MARUNOUCHI_PASSENGERS
      .map(({ x, z }) => ({ x, y: 0, z, ry: Math.sign(x) * Math.PI / 2, pose: POSE.sit, speed: 0 })), low);
    await people.ready;
    return people.group;
  };
  if (!deferPassengers) {
    void loadPassengers();
    if (people) cabin.add(people.group);
  }

  const dispose = (): void => {
    const riders = people;
    if (riders) {
      riders.group.removeFromParent();
      void riders.ready.then(() => {
        (riders.group.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.dispose();
        riders.dispose();
      });
    }
    const held = new Set<{ dispose(): void }>();
    cabin.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      held.add(mesh.geometry);
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        held.add(mat);
        const { map } = mat as THREE.MeshBasicMaterial;
        if (map) held.add(map);
      }
    });
    for (const item of held) item.dispose();
    cabin.clear();
  };

  return { cabin, setDoors, loadPassengers, dispose };
}
