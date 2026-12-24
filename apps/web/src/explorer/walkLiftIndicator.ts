// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * In-car floor readout (2026-12-16 JST). Visual only, like the walls: no collider, label, camera or route input.
 * Two small flush steel panels, one on the -X face and one on the -Z face of the generated car (the faces a rider
 * sees on a trip's first-person/follow heading), each centred on its face's seam a little under eye level: layered
 * steel plate and bevel round a charcoal inset carrying warm dot-matrix glyphs for the ride's real destination floor
 * (`trip.to.names`, the station-authored localized names of the stop) and the real direction (`to.y` against
 * `from.y`). Two fine horizontal bevel seams and two vertical joints are laid on the wall's own face at
 * eye level, each at its own depth.
 *
 * Two draws: the static steel (one geometry) and the dynamic glyphs (one pre-sized geometry rewritten only when the
 * trip changes). Both live on the sealed-ride layer alone, so nothing draws them except `drawCabView`'s frame, and
 * the group follows the walls' mesh position/rotation. Shown only while a ride is active, the walls are fully
 * closed and the readout is readable; otherwise hidden. Nothing is guessed: a stop whose names do not give exactly
 * one recognisable floor shows nothing.
 */
import * as THREE from "three";
import type { LocalizedText } from "@gteki/schema";
import { LIFT_CAB_LAYER, type LiftCab } from "./walkLiftCab.ts";

/** The part of a ride's trip the readout reads (walkLift's LiftTrip satisfies it). */
export interface IndicatorTrip { readonly from: { readonly y: number }; readonly to: { readonly y: number; readonly names?: readonly LocalizedText[] } }
export interface LiftReadout { label: string; dir: "up" | "down" | null }

/** Ride-only portrait lens: the horizontal field a rider needs to read the panel obliquely, and the vertical cap. */
export const RIDE_HFOV_DEG = 52, RIDE_VFOV_MAX_DEG = 100;
/** Vertical FOV (degrees) giving RIDE_HFOV_DEG across a portrait frame, never below `base`; unchanged for aspect >= 1. */
export function liftRideFov(aspect: number, base: number): number {
  if (!(aspect > 0 && aspect < 1)) return base;
  const v = 2 * Math.atan(Math.tan(RIDE_HFOV_DEG * Math.PI / 360) / aspect) * 180 / Math.PI;
  return Math.max(base, Math.min(RIDE_VFOV_MAX_DEG, v));
}

/** Floors below this height change are not a direction. */
const MIN_RISE = 0.25;

const KANJI_DIGITS: Record<string, string> = { "一": "1", "二": "2", "三": "3", "四": "4", "五": "5", "六": "6", "七": "7", "八": "8", "九": "9" };

/**
 * "1F", "B1", "B1F", "地下2階", "地下2F", "3階", "地上3階" (also full-width and kanji digits 一..九) to "1F" / "B1";
 * anything else (mezzanines, words, ranges, zero, three digits) null.
 */
export function parseFloorName(raw: string): string | null {
  const s = raw.normalize("NFKC").replace(/\s+/g, "").replace(/^地上/, "").replace(/[一二三四五六七八九]/g, (c) => KANJI_DIGITS[c] ?? c).toUpperCase();
  const below = /^B(\d{1,2})F?$/.exec(s) ?? /^地下(\d{1,2})(?:階|F)$/.exec(s);
  if (below) return Number(below[1]) >= 1 ? `B${Number(below[1])}` : null;
  const above = /^(\d{1,2})(?:F|階)$/.exec(s);
  return above && Number(above[1]) >= 1 ? `${Number(above[1])}F` : null;
}

/** One floor label from every localization of a stop's names: the readable ones must all agree, else null. */
export function floorLabel(names: readonly LocalizedText[] | undefined): string | null {
  const found = new Set<string>();
  for (const name of names ?? []) {
    const label = typeof name?.text === "string" ? parseFloorName(name.text) : null;
    if (label) found.add(label);
  }
  return found.size === 1 ? [...found][0]! : null;
}

/** The destination's one floor label and the trip's direction, from the same trip; null when no single floor reads. */
export function liftReadout(trip: IndicatorTrip | null | undefined): LiftReadout | null {
  if (!trip) return null;
  const label = floorLabel(trip.to.names);
  if (!label) return null;
  const rise = trip.to.y - trip.from.y;
  return { label, dir: rise > MIN_RISE ? "up" : rise < -MIN_RISE ? "down" : null };
}

const BITS: Record<string, readonly string[]> = {
  "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."], "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"], "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."], "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."], "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."], "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."], F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
};
const ARROW = { up: ["..#..", ".###.", "#####"], down: ["#####", ".###.", "..#.."] } as const;
export const GLYPH_CHARS = Object.keys(BITS).join("");
/** Most glyph quads one panel can hold (3 characters + arrow); two panels share one buffer. */
const PANEL_QUADS = 3 * 35 + 15, CAPACITY = 2 * PANEL_QUADS;

/** Panel build (metres, from the wall's inner face; d grows into the car). */
const EYE = 1.5, PLATE_W = 0.1, PLATE_H = 0.13, RING = 0.012, INSET_W = 0.075, INSET_H = 0.1;
const D_PLATE = 0.003, D_RING = 0.006, D_INSET = 0.0045, D_DOT = 0.0053;
/** Dot pitch (m): 5x7 characters, 2 of them (every floor but B10+/10F+) at the larger one; both fit the inset. */
const PITCH_2 = 0.0125, PITCH_3 = 0.0082;
const MIN_HEIGHT = 1.9;

interface Face { nx: number; nz: number; tx: number; tz: number; inner: number }
/** Car-local plan faces carrying a panel: outward normals -X and -Z. */
const FACES = [[-1, 0], [0, -1]] as const;

interface Sink { pos: number[] | Float32Array; i: number; nor?: number[]; col?: number[] }
const world = (f: Face, u: number, y: number, d: number): [number, number, number] => [f.nx * (f.inner - d) + f.tx * u, y, f.nz * (f.inner - d) + f.tz * u];

/** One quad from local (u, y, d) corners, wound counter-clockwise seen along its local normal. */
function quad(s: Sink, f: Face, c: number[][], n: readonly number[], colour?: THREE.Color): void {
  const p = c.map((q) => world(f, q[0]!, q[1]!, q[2]!)), wn = [f.tx * n[0]! - f.nx * n[2]!, n[1]!, f.tz * n[0]! - f.nz * n[2]!];
  const a = [p[1]![0] - p[0]![0], p[1]![1] - p[0]![1], p[1]![2] - p[0]![2]], b = [p[2]![0] - p[0]![0], p[2]![1] - p[0]![1], p[2]![2] - p[0]![2]];
  const cross = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const ordered = cross[0]! * wn[0]! + cross[1]! * wn[1]! + cross[2]! * wn[2]! >= 0 ? p : [p[0]!, p[3]!, p[2]!, p[1]!];
  for (const k of [0, 1, 2, 0, 2, 3]) {
    const v = ordered[k]!;
    s.pos[s.i * 3] = v[0]; s.pos[s.i * 3 + 1] = v[1]; s.pos[s.i * 3 + 2] = v[2];
    if (s.nor) s.nor.push(wn[0]!, wn[1]!, wn[2]!);
    if (s.col && colour) s.col.push(colour.r, colour.g, colour.b);
    s.i++;
  }
}

/** Local box [u0, u1, y0, y1, d0, d1] without its back face; `paint` colours a face by axis and sign. */
function box(s: Sink, f: Face, b: readonly number[], paint: (k: number, sign: number) => THREE.Color): void {
  const axes = [[1, 2], [2, 0], [0, 1]] as const;
  for (let k = 0; k < 3; k++) for (const sign of [1, -1]) {
    if (k === 2 && sign < 0) continue;
    const [i, j] = axes[k]!, n = [0, 0, 0];
    n[k] = sign;
    const corner = (a: number, c: number) => { const v = [0, 0, 0]; v[k] = b[k * 2 + (sign > 0 ? 1 : 0)]!; v[i] = b[i * 2 + a]!; v[j] = b[j * 2 + c]!; return v; };
    quad(s, f, [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], n, paint(k, sign));
  }
}

/** A flat strip on the wall at depth d: u0..u1 by y0..y1. */
const strip = (s: Sink, f: Face, u0: number, u1: number, y0: number, y1: number, d: number, c: THREE.Color) =>
  quad(s, f, [[u0, y0, d], [u1, y0, d], [u1, y1, d], [u0, y1, d]], [0, 0, 1], c);

const hex = (v: string) => new THREE.Color(v);
const PLATE = hex("#7d8386"), BEVEL_TOP = hex("#e3e8ea"), BEVEL_SIDE = hex("#aab1b4"), BEVEL_LOW = hex("#5d6366"), BEVEL_FACE = hex("#c9cfd1");
const INSET = hex("#16181a"), GROOVE = hex("#7a7266"), LIGHT = hex("#ddd6ca"), SEAM = hex("#6f685d");

/** Static steel, in car-local space, for the walls' layout. */
function buildSteel(inner: number, floor: number): { position: number[]; normal: number[]; colour: number[] } {
  const out = { position: [] as number[], normal: [] as number[], colour: [] as number[] };
  const s: Sink = { pos: out.position, i: 0, nor: out.normal, col: out.colour };
  const cy = floor + EYE;
  for (const [nx, nz] of FACES) {
    const f: Face = { nx, nz, tx: -nz, tz: nx, inner };
    // Recessed steel surround. End the seams at its mitres, clear of the handrail.
    const half = PLATE_W + 0.043, lo = cy - PLATE_H - 0.083, hi = cy + PLATE_H + 0.083;
    box(s, f, [-half, half, lo, hi, 0, 0.001], (k) => k === 2 ? BEVEL_FACE : SEAM);
    strip(s, f, -half, half, hi - 0.003, hi, 0.0016, LIGHT);
    strip(s, f, -half, half, lo, lo + 0.003, 0.0016, GROOVE);
    for (const side of [1, -1]) {
      const edge = side * (half - 0.001);
      strip(s, f, edge - 0.001, edge + 0.001, lo + 0.003, hi - 0.003, 0.0016, SEAM);
    }
    // Plate (3 mm), bevel ring (6 mm, lit from above), recessed charcoal inset (4.5 mm).
    box(s, f, [-PLATE_W, PLATE_W, cy - PLATE_H, cy + PLATE_H, 0, D_PLATE], (k, sign) => k === 2 ? PLATE : sign > 0 && k === 1 ? BEVEL_TOP : BEVEL_LOW);
    const bevel = (k: number, sign: number) => k === 2 ? BEVEL_FACE : k === 1 ? (sign > 0 ? BEVEL_TOP : BEVEL_LOW) : BEVEL_SIDE;
    const ow = INSET_W + RING, oh = INSET_H + RING;
    box(s, f, [-ow, ow, cy + INSET_H, cy + oh, 0, D_RING], bevel);
    box(s, f, [-ow, ow, cy - oh, cy - INSET_H, 0, D_RING], bevel);
    box(s, f, [-ow, -INSET_W, cy - INSET_H, cy + INSET_H, 0, D_RING], bevel);
    box(s, f, [INSET_W, ow, cy - INSET_H, cy + INSET_H, 0, D_RING], bevel);
    strip(s, f, -INSET_W, INSET_W, cy - INSET_H, cy + INSET_H, D_INSET, INSET);
  }
  return out;
}

/** Write one panel's dots into `pos` from quad index `at`; returns the quads written. */
function writeGlyphs(pos: Float32Array, at: number, f: Face, floor: number, r: LiftReadout): number {
  const s: Sink = { pos, i: at * 6 }, cy = floor + EYE, chars = r.label.length;
  const p = chars >= 3 ? PITCH_3 : PITCH_2, dot = p * 0.72;
  const cell = (col: number, row: number, u0: number, yTop: number) => {
    const u = u0 + col * p, y = yTop - row * p;
    quad(s, f, [[u, y - dot, D_DOT], [u + dot, y - dot, D_DOT], [u + dot, y, D_DOT], [u, y, D_DOT]], [0, 0, 1]);
  };
  let n = 0;
  // Arrow (3 rows), a 2-row gap, then the label (7 rows): 12 rows centred on the panel; without an arrow the label is centred alone.
  const top = cy + 6 * p;
  if (r.dir) ARROW[r.dir].forEach((row, y) => [...row].forEach((c, x) => { if (c === "#") { cell(x, y, -2.5 * p, top); n++; } }));
  const cols = chars * 6 - 1, u0 = -cols * p / 2, labelTop = r.dir ? top - 5 * p : cy + 3.5 * p;
  [...r.label].forEach((ch, ci) => BITS[ch]!.forEach((row, y) => [...row].forEach((c, x) => { if (c === "#") { cell(ci * 6 + x, y, u0, labelTop); n++; } })));
  return n;
}

/**
 * Keep these materials as they are when the Astra skin passes over the world: a material with its own shader hook is
 * kept (astraSkin.ts), and the plain vertex-colour steel and unlit dots are meant to read the same on every station.
 */
function own<M extends THREE.Material>(material: M, key: string): M {
  material.onBeforeCompile = () => {};
  material.customProgramCacheKey = () => key;
  return material;
}

/** The readout panels of one lift car: two draws, nothing allocated per frame. */
export class LiftIndicator {
  readonly object = new THREE.Group();
  readonly steel: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly glyphs: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly floor: number;
  private readonly faces: Face[];
  private readonly array = new Float32Array(CAPACITY * 18);
  private shownTrip: IndicatorTrip | null = null;
  private shown: LiftReadout | null = null;

  constructor(inner: number, floor: number, envMap: THREE.Texture | null) {
    this.floor = floor;
    this.faces = FACES.map(([nx, nz]) => ({ nx, nz, tx: -nz, tz: nx, inner }));
    const built = buildSteel(inner, floor), g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(built.position), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(built.normal), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(built.colour), 3));
    this.steel = new THREE.Mesh(g, own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.5, emissive: "#3a2a1a", emissiveIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, ...(envMap ? { envMap } : {}) }), "gteki-lift-indicator-steel"));
    const glyph = new THREE.BufferGeometry(), position = new THREE.BufferAttribute(this.array, 3).setUsage(THREE.DynamicDrawUsage);
    glyph.setAttribute("position", position);
    glyph.setDrawRange(0, 0);
    this.glyphs = new THREE.Mesh(glyph, own(new THREE.MeshBasicMaterial({ color: "#ffe0b4", toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), "gteki-lift-indicator-glyphs"));
    this.steel.name = "lift-cab-panel-steel";
    this.glyphs.name = "lift-cab-panel-glyphs";
    // Bounds are fixed by the car; culling would only drop a panel at the frame edge.
    this.steel.frustumCulled = this.glyphs.frustumCulled = false;
    this.object.name = "lift-cab-indicator";
    this.object.add(this.steel, this.glyphs);
    // The sealed-ride layer alone: a camera on layer 0, picking rays, shadow and label passes never see it.
    this.object.traverse((o) => o.layers.set(LIFT_CAB_LAYER));
    this.object.visible = false;
  }

  get readout(): LiftReadout | null { return this.shown; }

  /** Parked, hidden, on the walls' parent and at the walls' pose (so it never widens the world bounds). */
  attach(cab: LiftCab): void {
    const parent = cab.mesh.parent;
    if (parent && this.object.parent !== parent) parent.add(this.object);
    this.object.position.copy(cab.mesh.position);
    this.object.quaternion.copy(cab.mesh.quaternion);
  }

  /** One frame: the active ride's trip (null: none) and the walls it sits in. Returns whether the panels draw. */
  update(cab: LiftCab, trip: IndicatorTrip | null): boolean {
    if (trip !== this.shownTrip) { this.shownTrip = trip; this.show(liftReadout(trip)); }
    const on = !!trip && !!this.shown && cab.closure === 1 && cab.mesh.visible;
    this.object.visible = on;
    if (on || this.object.parent !== cab.mesh.parent) this.attach(cab);
    return on;
  }

  hide(): void {
    this.object.visible = false;
    this.shownTrip = null;
    if (this.shown) this.show(null);
  }

  dispose(): void {
    this.hide();
    this.object.removeFromParent();
    for (const m of [this.steel, this.glyphs]) { m.geometry.dispose(); m.material.dispose(); }
  }

  private show(r: LiftReadout | null): void {
    this.shown = r;
    let n = 0;
    if (r) for (let i = 0; i < this.faces.length; i++) n += writeGlyphs(this.array, n, this.faces[i]!, this.floor, r);
    (this.glyphs.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    this.glyphs.geometry.setDrawRange(0, n * 6);
  }
}

/** Readout panels for a car's walls; null when the car is too low to hold one at eye level. */
export function createLiftIndicator(cab: LiftCab): LiftIndicator | null {
  const { layout } = cab;
  if (layout.top - layout.floor < MIN_HEIGHT || layout.panelEnd < 0.5) return null;
  return new LiftIndicator(layout.inner, layout.floor, cab.mesh.material.envMap);
}
