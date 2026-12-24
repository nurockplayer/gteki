// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Car walls for generated lift rides (2026-12-16 JST). Visual only: no collider, walkable, camera blocker or label
 * occluder, and no change to the car, the shaft, the ride or the route. The generated car (greyboxConnectors' moving
 * deck instance: deck, roof, luminaire, corner drops) is open on all four sides, so while it moves the camera sees the
 * shaft and the floors it passes slide through the car. These walls close round the rider once the ride has them,
 * and open before the ride sets them down.
 *
 * Four faces of two leaves each. A leaf grows from its corner to the middle of its face (the two leaves meet there),
 * so a partly closed face is open in its middle and a hidden one takes no space at all. Satin brushed-steel panels with
 * a vertex-colour gradient (warm floor bounce low, brighter under the luminaire), dark rubber skirting, a stainless
 * handrail and a dark reveal at every corner, all in one small geometry and one draw on one material, with no texture.
 * Fitted from the car's own measured deck geometry, not from copied constants: inside the roof edge and over the deck,
 * so nothing of it reaches a door jamb, threshold, header or corner post of the shaft.
 *
 * When the walls may be closed: only during a ride, only while the rider's body and the camera's near sphere are both
 * inside the walls' innermost reach (the handrail). Every point between two points inside a square is inside it, so no
 * wall can then come between the camera and the rider or cut the near plane. They close over CAB_CLOSE_S once that
 * holds and are open again by the end of the ride (never more closed than its remaining time over CAB_OPEN_S); a
 * camera leaving the walls' reach opens them at once.
 *
 * Sealed view (2026-12-16 JST): station geometry that stands inside the car's volume (hall wall slabs, the greybox
 * shell) is not hidden by walls round it, so while the car moves it slides through the closed car. Once the walls are
 * fully closed and the camera's near sphere is inside them, the walls, deck and roof hide everything outside, so the
 * frame is drawn from the car's own parts alone (`LIFT_CAB_LAYER`): the walls, the car decks, the rider with its
 * marker and contact and paw shadows, and the scene's lights. Only the camera's layers change, and only for that one
 * draw (`drawCabView`); the frames before the walls meet and after they part draw as before.
 */
import * as THREE from "three";

/** Seconds to close fully once the rider and the camera are inside, and to open fully before the ride ends. */
export const CAB_CLOSE_S = 0.45, CAB_OPEN_S = 0.45;

/** Panel build (metres): back face 5 mm inside the roof edge, 20 mm panel, 12 mm corner reveal set 10 mm back. */
const GAP = 0.005, PANEL = 0.02, REVEAL = 0.012, REVEAL_SET = 0.01;
/** Rubber skirting: height over the deck and how far it stands proud of the panel. */
const SKIRT_H = 0.1, SKIRT_D = 0.012;
/** Handrail: centre height over the deck, section, stand-off from the panel and where it stops short of the corner. */
const RAIL_Y = 0.9, RAIL_H = 0.035, RAIL_D = 0.025, RAIL_GAP = 0.02, RAIL_END = 0.1;
/** The panels run this far up into the roof slab, so no slit of the shaft shows under the roof. */
const ROOF_TUCK = 0.01;

/**
 * The layer a sealed ride's frame is drawn on (the app's other layers: Ikebukuro's hidden camera blockers on 1, the
 * Yamanote play view's 2). Parts join it as well as their own layers, so a camera on layer 0, the shadow pass of its
 * frame, picking rays and label renders see them as before.
 */
export const LIFT_CAB_LAYER = 29;

/** `object` and everything under it join the sealed-ride layer (idempotent; a bit per object, nothing allocated). */
export function joinCabView(object: THREE.Object3D | null | undefined): void {
  object?.traverse((o) => o.layers.enable(LIFT_CAB_LAYER));
}

/**
 * Every light and light probe grid under `root` that a camera on `seen` lights with joins the sealed-ride layer, so
 * the sealed frame is lit by exactly the lights of the open car: the same light set, so no program changes, and the
 * same shading. A light kept off those layers stays off the sealed frame too.
 */
export function joinCabLights(root: THREE.Object3D, seen: THREE.Layers): void {
  root.traverse((o) => {
    if (((o as THREE.Light).isLight || (o as { isLightProbeGrid?: boolean }).isLightProbeGrid) && o.layers.test(seen)) o.layers.enable(LIFT_CAB_LAYER);
  });
}

/**
 * Runs one frame's draws with `camera` on the sealed-ride layer alone when `sealed`, and gives the camera back its
 * own layers afterwards, also when a draw throws, so no later frame, pick or capture inherits the sealed view.
 */
export function drawCabView<T>(camera: THREE.Camera, sealed: boolean, draw: () => T): T {
  if (!sealed) return draw();
  const mask = camera.layers.mask;
  camera.layers.set(LIFT_CAB_LAYER);
  try {
    return draw();
  } finally {
    camera.layers.mask = mask;
  }
}

/** The generated car, measured from its deck geometry (car-local metres: plan centre at 0, stop height at y = 0). */
export interface CarMeasure { deckHalf: number; deckTop: number; roofHalf: number; roofUnder: number; top: number }

/**
 * Deck top, roof underside and plan halves from the car geometry's positions (xyz triples). Everything under half the
 * car's height is the deck; everything above is the roof and what hangs from it; the roof slab is the widest of those.
 */
export function measureCar(position: ArrayLike<number>): CarMeasure | null {
  let top = -Infinity, deckHalf = 0;
  for (let i = 0; i + 2 < position.length; i += 3) {
    top = Math.max(top, position[i + 1]!);
    deckHalf = Math.max(deckHalf, Math.abs(position[i]!), Math.abs(position[i + 2]!));
  }
  if (!(top > 0)) return null;
  const mid = top / 2;
  let deckTop = -Infinity, roofHalf = 0, roofUnder = Infinity;
  for (let i = 0; i + 2 < position.length; i += 3) {
    const y = position[i + 1]!;
    if (y < mid) deckTop = Math.max(deckTop, y);
    else roofHalf = Math.max(roofHalf, Math.abs(position[i]!), Math.abs(position[i + 2]!));
  }
  for (let i = 0; i + 2 < position.length; i += 3) {
    const y = position[i + 1]!;
    if (y >= mid && Math.max(Math.abs(position[i]!), Math.abs(position[i + 2]!)) >= roofHalf - 1e-4) roofUnder = Math.min(roofUnder, y);
  }
  return Number.isFinite(deckTop) && Number.isFinite(roofUnder) && roofHalf > 0 && roofUnder > deckTop ? { deckHalf, deckTop, roofHalf, roofUnder, top } : null;
}

/**
 * Plan distances from the car centre (outer back face, inner panel face, where a panel ends at its corner reveal, the
 * handrail's inner face = the walls' innermost reach) and the walls' height range over the stop.
 */
export interface CabLayout { outer: number; inner: number; panelEnd: number; reach: number; floor: number; top: number }

export function cabLayout(car: CarMeasure): CabLayout | null {
  const outer = car.roofHalf - GAP, inner = outer - PANEL, panelEnd = inner - REVEAL, reach = inner - RAIL_GAP - RAIL_D;
  const floor = car.deckTop, top = car.roofUnder + ROOF_TUCK;
  return outer <= car.deckHalf && reach > RAIL_END + 0.2 && top <= car.top && top - floor > RAIL_Y + RAIL_H ? { outer, inner, panelEnd, reach, floor, top } : null;
}

/** Plan point `p` and everything within `margin` of it lie inside the walls' innermost reach round `centre`. */
export function cabSecure(layout: CabLayout, centre: { x: number; z: number }, p: { x: number; z: number }, margin: number): boolean {
  return Math.max(Math.abs(p.x - centre.x), Math.abs(p.z - centre.z)) + margin <= layout.reach;
}

/** Distance from a perspective camera to the farthest corner of its near plane: the near sphere the walls must clear. */
export function nearReach(fovDeg: number, aspect: number, near: number): number {
  const t = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  return near * Math.sqrt(1 + t * t * (1 + aspect * aspect));
}

/** One frame of a ride, as the walls see it. Explorer reuses one of these (`LiftCab.frame`): no per-frame object. */
export interface CabFrame {
  centre: { x: number; z: number };
  /** The car's deck height this frame (the deck instance's own). */
  deckY: number;
  actor: { x: number; z: number };
  radius: number;
  camera: { x: number; z: number };
  nearReach: number;
  /** Ride seconds left before the ride sets the rider down. */
  remainingS: number;
  dt: number;
  /** Reduced motion: close and open at once instead of sliding. */
  snap: boolean;
}

/** The next closure (0 open … 1 closed) of the walls. */
export function stepCabClosure(closure: number, layout: CabLayout, f: CabFrame): number {
  if (!cabSecure(layout, f.centre, f.actor, f.radius) || !cabSecure(layout, f.centre, f.camera, f.nearReach)) return 0;
  const remaining = Math.max(0, f.remainingS);
  let next = f.snap ? 1 : closure + Math.max(0, f.dt) / CAB_CLOSE_S;
  next = Math.min(next, f.snap ? (remaining > CAB_OPEN_S ? 1 : 0) : remaining / CAB_OPEN_S);
  return next >= 1 - 1e-3 ? 1 : next <= 1e-3 ? 0 : next;
}

/** Plan outward normals of the car's faces (x, z) in a fixed order. */
const FACES = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const hex = (value: string) => new THREE.Color(value);
const STEEL = hex("#b8bdbf"), WARM = hex("#ffd8b0"), EDGE = hex("#3c4043"), BACK = hex("#55595b");
const RUBBER = hex("#1a1b1d"), REVEAL_TONE = hex("#141516"), RAIL = hex("#d6dadc");
const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

interface Built { position: number[]; normal: number[]; colour: number[]; anchor: number[]; axis: number[] }

/**
 * The closed walls in car-local space, with each vertex's scaling axis (0: x, 2: z, along its face) and the corner
 * coordinate its leaf grows from. Axis-aligned boxes only, so a leaf scaled along its face keeps its normals.
 */
export function buildCabWalls(layout: CabLayout): Built {
  const out: Built = { position: [], normal: [], colour: [], anchor: [], axis: [] };
  const { outer, panelEnd, floor, top } = layout;
  const colour = new THREE.Color();
  FACES.forEach(([nx, nz], faceIndex) => {
    const tx = -nz, tz = nx, along = tx !== 0 ? 0 : 2;
    for (const side of [1, -1]) {
      const anchor = (tx + tz) * side * outer;
      // A box in face terms: |u| from the face middle toward this leaf's corner, depth d in from the back face, height y.
      const box = (a: number, b: number, d0: number, d1: number, y0: number, y1: number, paint: (k: number, s: number, p: THREE.Vector3) => THREE.Color, divs?: (k: number, s: number, axis: number) => number) => {
        const xs = [nx * (outer - d0) + tx * side * a, nx * (outer - d1) + tx * side * b];
        const zs = [nz * (outer - d0) + tz * side * a, nz * (outer - d1) + tz * side * b];
        emitBox(out, [Math.min(...xs), Math.max(...xs), y0, y1, Math.min(...zs), Math.max(...zs)], along, anchor, paint, divs);
      };
      // Steel by face direction: the inner face carries the gradient, the edges read as a shadowed joint, the back is dull.
      const facing = along === 0 ? 2 : 0, outward = facing === 0 ? nx : nz;
      const steel = (k: number, s: number, p: THREE.Vector3) => {
        if (k !== facing) return colour.copy(EDGE);
        if (s === outward) return colour.copy(BACK);
        const v = (p.y - floor) / (top - floor), u = Math.abs(p.x * tx + p.z * tz) / panelEnd;
        const shade = (0.84 + 0.2 * v ** 1.6) * (0.93 + 0.07 * (1 - smoothstep(0.8, 1, u))) * (1 + 0.016 * Math.sin(37 * u + 2.3 * faceIndex + side));
        return colour.copy(STEEL).multiplyScalar(shade).lerp(WARM, 0.12 * (1 - v) ** 2 + 0.05 * v ** 6);
      };
      const flat = (tone: THREE.Color, topLift = 1, under = 1) => (k: number, s: number) => colour.copy(tone).multiplyScalar(k === 1 ? (s > 0 ? topLift : under) : 1);
      // Only the panel's inner face is split (5 rows, 8 columns) for its gradient and faint vertical brushing.
      box(0, panelEnd, 0, PANEL, floor, top, steel, (k, s, axis) => k !== facing || s === outward ? 1 : axis === 1 ? 5 : axis === along ? 8 : 1);
      box(panelEnd, outer, 0, REVEAL_SET, floor, top, flat(REVEAL_TONE));
      box(0, panelEnd, PANEL, PANEL + SKIRT_D, floor, floor + SKIRT_H, flat(RUBBER, 1.4));
      const railLow = floor + RAIL_Y - RAIL_H / 2, railHigh = railLow + RAIL_H, railEnd = panelEnd - RAIL_END;
      box(0, railEnd, PANEL + RAIL_GAP, PANEL + RAIL_GAP + RAIL_D, railLow, railHigh, flat(RAIL, 1.1, 0.7));
      // The rail's return into the wall at its corner end and one bracket midway.
      box(railEnd - 0.02, railEnd, PANEL, PANEL + RAIL_GAP, railLow, railHigh, flat(RAIL, 1.1, 0.7));
      box(railEnd / 2 - 0.01, railEnd / 2 + 0.01, PANEL, PANEL + RAIL_GAP, railLow + 0.008, railHigh - 0.008, flat(RAIL, 1.1, 0.7));
    }
  });
  return out;
}

/**
 * Emit an axis-aligned box [x0, x1, y0, y1, z0, z1] as non-indexed triangles, each face counter-clockwise from outside
 * and optionally split into a grid (`divs` per axis) for its vertex colours.
 */
function emitBox(out: Built, b: readonly number[], along: number, anchor: number, paint: (k: number, s: number, p: THREE.Vector3) => THREE.Color, divs?: (k: number, s: number, axis: number) => number): void {
  const p = new THREE.Vector3();
  // For each face axis k, the in-face axes (i, j) with e_i × e_j = e_k.
  const planes = [[1, 2], [2, 0], [0, 1]] as const;
  for (let k = 0; k < 3; k++) for (const s of [1, -1]) {
    const [i, j] = planes[k]!, ni = divs?.(k, s, i) ?? 1, nj = divs?.(k, s, j) ?? 1;
    const lo = (axis: number) => b[axis * 2]!, hi = (axis: number) => b[axis * 2 + 1]!;
    const at = (a: number, c: number) => {
      const v = [0, 0, 0];
      v[k] = s > 0 ? hi(k) : lo(k);
      v[i] = lo(i) + (hi(i) - lo(i)) * a / ni;
      v[j] = lo(j) + (hi(j) - lo(j)) * c / nj;
      return v;
    };
    const push = (v: number[]) => {
      out.position.push(v[0]!, v[1]!, v[2]!);
      out.normal.push(k === 0 ? s : 0, k === 1 ? s : 0, k === 2 ? s : 0);
      const c = paint(k, s, p.set(v[0]!, v[1]!, v[2]!));
      out.colour.push(c.r, c.g, c.b);
      out.anchor.push(anchor);
      out.axis.push(along);
    };
    for (let a = 0; a < ni; a++) for (let c = 0; c < nj; c++) {
      const q = s > 0 ? [at(a, c), at(a + 1, c), at(a + 1, c + 1), at(a, c + 1)] : [at(a, c), at(a, c + 1), at(a + 1, c + 1), at(a + 1, c)];
      for (const index of [0, 1, 2, 0, 2, 3]) push(q[index]!);
    }
  }
}

/** Satin steel on the shell material's terms (vertex colours, double sided, its env map), with a faint warm fill. */
export function cabMaterial(envMap: THREE.Texture | null): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.4, side: THREE.DoubleSide, emissive: "#ffcf9e", emissiveIntensity: 0.02, ...(envMap ? { envMap } : {}) });
}

/** The walls of the car being ridden: one mesh, placed on that car's deck and rescaled only while closing or opening. */
export class LiftCab {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly layout: CabLayout;
  /** Scratch frame the Explorer fills each frame. */
  readonly frame: CabFrame = { centre: { x: 0, z: 0 }, deckY: 0, actor: { x: 0, z: 0 }, radius: 0, camera: { x: 0, z: 0 }, nearReach: 0, remainingS: 0, dt: 0, snap: false };
  private value = 0;
  /** The closure the position buffer holds. */
  private written = 1;
  private readonly closedPositions: Float32Array;
  private readonly anchors: Float32Array;
  private readonly axes: Uint8Array;

  constructor(layout: CabLayout, material: THREE.MeshStandardMaterial) {
    this.layout = layout;
    const built = buildCabWalls(layout);
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(built.position), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position", position);
    geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(built.normal), 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(built.colour), 3));
    // Closed bounds hold every partly closed state: culling and picking stay right as the leaves scale.
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    this.closedPositions = Float32Array.from(position.array as Float32Array);
    this.anchors = new Float32Array(built.anchor);
    this.axes = new Uint8Array(built.axis);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = "lift-cab-walls";
    this.mesh.userData = { liftCab: true };
    this.mesh.visible = false;
  }

  get closure(): number { return this.value; }

  /** One frame: `frame` during a ride (the deck it stands on, rider, camera, time left), null otherwise. */
  step(frame: CabFrame | null): number {
    const c = this.value = frame ? stepCabClosure(this.value, this.layout, frame) : 0;
    if (!frame || c <= 0) { this.mesh.visible = false; return c; }
    this.mesh.position.set(frame.centre.x, frame.deckY, frame.centre.z);
    if (c !== this.written) this.write(c);
    this.mesh.visible = true;
    return c;
  }

  /**
   * Whether the car's own parts alone draw this view exactly (less what pokes into the car): the walls are fully
   * closed and written closed (both leaves of every face meet, the corner reveals and the roof tuck leave no slit),
   * and the camera's near sphere lies inside them in plan (the walls' innermost reach), over the deck and under the
   * roof. Read at draw time from the walls' last step and the camera's own pose: a ride that is cancelled, leaves walk
   * mode or is cleared with its station opens or hides the walls, which ends it on that frame. The plan test is the
   * walls' own closing test, so a closed car never fails it for a camera its step accepted.
   */
  sealedView(camera: { x: number; y: number; z: number }, nearReach: number): boolean {
    if (this.value !== 1 || this.written !== 1 || !this.mesh.visible) return false;
    const at = this.mesh.position, layout = this.layout;
    return cabSecure(layout, at, camera, nearReach) && camera.y - nearReach >= at.y + layout.floor &&
      camera.y + nearReach <= at.y + layout.top - ROOF_TUCK;
  }

  /** Open and hidden at once (a cancelled ride, a mode change). */
  hide(): void {
    this.value = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.hide();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private write(c: number): void {
    const attribute = this.mesh.geometry.getAttribute("position") as THREE.BufferAttribute, array = attribute.array as Float32Array;
    const closed = this.closedPositions, anchors = this.anchors, axes = this.axes;
    array.set(closed);
    for (let v = 0; v < axes.length; v++) {
      const i = v * 3 + axes[v]!, a = anchors[v]!;
      array[i] = a + (closed[i]! - a) * c;
    }
    attribute.needsUpdate = true;
    this.written = c;
  }
}

/** Walls for the cars of a connector build, fitted to its deck geometry; null when there is no measurable car. */
export function createLiftCab(deck: { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] } | null | undefined): LiftCab | null {
  const position = deck?.geometry?.getAttribute?.("position");
  const car = position instanceof THREE.BufferAttribute && position.itemSize === 3 ? measureCar(position.array) : null;
  const layout = car && cabLayout(car);
  if (!layout) return null;
  const source = Array.isArray(deck!.material) ? deck!.material[0] : deck!.material;
  return new LiftCab(layout, cabMaterial(source instanceof THREE.MeshStandardMaterial ? source.envMap : null));
}

/** Index of each shaft's deck instance (its translation on the shaft centre in plan), for the deck height each frame. */
export function deckInstances<S extends { x: number; z: number }>(shafts: readonly S[], decks: { count?: number; instanceMatrix?: { array: ArrayLike<number> } } | null | undefined): Map<S, number> {
  const found = new Map<S, number>(), array = decks?.instanceMatrix?.array, count = decks?.count ?? 0;
  if (!array) return found;
  for (const shaft of shafts) {
    let best = -1, bestD = 0.01;
    for (let i = 0; i < count && (i + 1) * 16 <= array.length; i++) {
      const d = Math.max(Math.abs(array[i * 16 + 12]! - shaft.x), Math.abs(array[i * 16 + 14]! - shaft.z));
      if (d <= bestD) { best = i; bestD = d; }
    }
    if (best >= 0) found.set(shaft, best);
  }
  return found;
}
