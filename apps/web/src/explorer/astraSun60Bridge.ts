// The elevated expressway over the east end of Sunshine 60-dori (2026-12-21 JST): a deck on hammerhead piers in place
// of a bare slab. Illustrative structure at the street's sunset grade, not a survey or a construction record. Look
// only: it merges into the frontage batch, so it adds no draw, collider or walk surface.
import * as THREE from "three";

/** The part of the street's triangle batch (astraIkebukuroStreet.ts Batch) this module draws into. */
interface Frontage {
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, seed?: number): void;
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color, seed?: number): void;
}
/** Metres in the deck's frame: `a` along the walk, `h` over the grade, `o` along the expressway (right-handed). */
type Local = [a: number, h: number, o: number];
type Section = Array<[a: number, h: number]>;
/** Colour of a loft's side `edge` (-1 for its end caps) in segment `seg`. */
type Tint = (edge: number, seg: number) => THREE.Color;

/** The facade shader leaves seed < 0 plain: no windows, shop glazing or fascia. */
const PLAIN = -1;
/** Half the deck along the expressway, and its lamp module: 3 m lit in every 9 m. */
const HALF = 45, MODULE = 9;
/** Pier rows along the expressway, clear of the walk (|o| < 9) and between two lamps. */
const PIERS = [-36, -18, 18, 36];
const GIRDERS = [-7.5, -2.5, 2.5, 7.5];

const CONCRETE = new THREE.Color(0xaaa49a), PIER = new THREE.Color(0x9d978d), STEEL = new THREE.Color(0x8f9691);
const LINER = new THREE.Color(0xcbc6ba), PIPE = new THREE.Color(0x7f827f), SCREEN = new THREE.Color(0xa9b2b0), ROAD = new THREE.Color(0x4b4c4e);
/** A down face keeps about a tenth of its colour under duskLight, so a lit lens starts near ten. */
const LAMP = new THREE.Color(9.5, 7.8, 5.4);

const shade = (color: THREE.Color, k: number) => color.clone().multiplyScalar(k);
const flat = (color: THREE.Color): Tint => () => color;
/** Panel-to-panel variation, 0.93 … 1.03. */
const wear = (i: number) => { const s = Math.sin((i + 1) * 12.9898) * 43758.5453; return 0.93 + 0.1 * (s - Math.floor(s)); };
/** A rectangle, counter-clockwise in (a, h): edge 0 below, 1 on the +a side, 2 on top, 3 on the -a side. */
const rect = (a0: number, a1: number, h0: number, h1: number): Section => [[a0, h0], [a1, h0], [a1, h1], [a0, h1]];

/** Draw the expressway across the walk from `ea` to `eb` (renderer x, z), centred between them, over `grade`. */
export function sun60Bridge(frontage: Frontage, ea: THREE.Vector2, eb: THREE.Vector2, grade: number): void {
  const mid = ea.clone().lerp(eb, 0.5), u = eb.clone().sub(ea).normalize();
  const place = ([a, h, o]: Local) => new THREE.Vector3(mid.x + u.x * a - u.y * o, grade + h, mid.y + u.y * a + u.x * o);

  /** A closed solid through convex rings, each counter-clockwise seen from the end the rings run towards. */
  const loft = (rings: Local[][], tint: Tint) => {
    const r = rings.map((ring) => ring.map(place)), n = r[0]!.length, end = r.length - 1;
    for (let s = 0; s < end; s++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      frontage.quad(r[s]![i]!, r[s]![j]!, r[s + 1]![j]!, r[s + 1]![i]!, tint(i, s), PLAIN);
    }
    for (let i = 1; i + 1 < n; i++) {
      frontage.tri(r[0]![0]!, r[0]![i + 1]!, r[0]![i]!, tint(-1, 0), PLAIN);
      frontage.tri(r[end]![0]!, r[end]![i]!, r[end]![i + 1]!, tint(-1, end - 1), PLAIN);
    }
  };
  /** A section carried along the expressway through `stations`. */
  const run = (section: Section, stations: number[], tint: Tint) =>
    loft(stations.map((o) => section.map(([a, h]): Local => [a, h, o])), tint);
  /** The same on both sides of the deck; the mirrored section keeps its winding and each edge its tint. */
  const both = (section: Section, stations: number[], tint: Tint) => {
    const n = section.length;
    run(section, stations, tint);
    run(section.map(([a, h]): [number, number] => [-a, h]).reverse(), stations, (i, s) => tint(i < 0 ? i : (2 * n - 2 - i) % n, s));
  };
  /** A straight hexagonal pipe, run on a little past both ends so that elbows close. */
  const pipe = (from: Local, to: Local, radius: number) => {
    const p = new THREE.Vector3(...from), q = new THREE.Vector3(...to), d = q.clone().sub(p).normalize();
    const n1 = new THREE.Vector3(0, 0, 1).cross(d);
    if (n1.lengthSq() < 0.01) n1.set(1, 0, 0);
    n1.normalize();
    const n2 = d.clone().cross(n1);
    p.addScaledVector(d, -radius * 0.8);
    q.addScaledVector(d, radius * 0.8);
    loft([p, q].map((c) => Array.from({ length: 6 }, (_, k): Local => {
      const t = k * Math.PI / 3, v = c.clone().addScaledVector(n1, radius * Math.cos(t)).addScaledVector(n2, radius * Math.sin(t));
      return [v.x, v.y, v.z];
    })), flat(PIPE));
  };

  // Module joints, except the last: -45, -36 … 36. Lamps sit midway between them.
  const modules = Array.from({ length: 2 * HALF / MODULE }, (_, k) => k * MODULE - HALF);

  // Road slab with haunched edges, in one module per segment.
  run([[-7.5, 10.35], [7.5, 10.35], [10.7, 10.74], [10.7, 11.2], [-10.7, 11.2], [-10.7, 10.74]], [-44.97, ...modules.slice(1), 44.97],
    (edge, s) => edge === 3 ? ROAD : shade(CONCRETE, 0.9 * wear(s)));
  // Battered parapets with a drip nib. Rain has darkened the outer face in a narrow band at every joint.
  const parapet: Section = [[10.6, 10.58], [11, 10.58], [11, 11.3], [10.88, 12.1], [10.62, 12.1], [10.5, 11.1]];
  both(parapet, [...modules.flatMap((o) => [o, o + 0.5]), HALF],
    (edge, s) => shade(CONCRETE, (s % 2 ? wear(s) : 0.8) * (edge === 1 ? 0.9 : 1)));
  // Thin acoustic panels on posts, under a handrail.
  both(rect(10.7, 10.78, 12, 13.25), [-44.9, ...modules.slice(1), 44.9], (_, s) => shade(SCREEN, wear(s + 40)));
  both(rect(10.64, 10.84, 13.22, 13.3), [-44.95, 44.95], flat(STEEL));
  for (let k = 0; k <= 20; k++) {
    const o = -44.8 + k * 4.48;
    both(rect(10.66, 10.82, 11.95, 13.24), [o - 0.05, o + 0.05], flat(STEEL));
  }

  // Longitudinal girders, spliced between the piers, on cross beams whose ends carry the drains.
  const splices = [-44.96, -27, -9, 9, 27, 44.96];
  for (const [g, a] of GIRDERS.entries()) {
    run(rect(a - 0.08, a + 0.08, 9.44, 10.45), splices, (_, s) => shade(STEEL, wear(g * 5 + s)));
    run(rect(a - 0.32, a + 0.32, 9.4, 9.48), splices, (_, s) => shade(STEEL, 0.94 * wear(g * 5 + s)));
  }
  for (const o of modules.slice(1)) run(rect(-9.55, 9.55, 9.62, 10.1), [o - 0.1, o + 0.1], flat(STEEL));
  for (const side of [-1, 1]) run(rect(-7.5, 7.5, 9.62, 10.4), [side * 44.8 - 0.1, side * 44.8 + 0.1], flat(CONCRETE));

  // Lined soffit between the girders, open along the middle of each bay to a cove with 3 m lamps.
  const lining = [-44.8, ...modules.flatMap((o) => [o + 3, o + 6]), 44.8];
  const strip = (a0: number, a1: number, cove: number) => both(rect(a0, a1, 10.06, 10.16), lining,
    (edge, s) => shade(LINER, (s % 2 ? (edge === cove ? 2.6 : 2.1) : 1.15) * wear(s + a0)));
  strip(0.3, 2.5, 3);
  strip(2.5, 4.7, 1);
  strip(5.3, 7.5, 3);
  const lens: Tint = (edge) => edge === 0 ? LAMP : LINER;
  for (const o of modules) for (const a of [-5, 0, 5]) run(rect(a - 0.16, a + 0.16, 10.26, 10.4), [o + 3.1, o + 5.9], lens);

  // Drains under the deck edges and a pair of conduits, all threaded through the cross beams.
  for (const side of [-1, 1]) {
    pipe([side * 9.3, 9.86, -44.4], [side * 9.3, 9.86, 44.4], 0.12);
    run(rect(side * 3 - 0.045, side * 3 + 0.045, 9.8, 9.89), [-44.8, 44.8], flat(PIPE));
  }

  // Hammerhead piers: a footing well below the street, a chamfered column, a tapered cap and one bearing per girder.
  // The chamfered plan is clockwise in (a, o), so its rings run upwards.
  const plan: Array<[number, number]> = [[1.6, 0.65], [1.6, -0.65], [1.25, -1], [-1.25, -1], [-1.6, -0.65], [-1.6, 0.65], [-1.25, 1], [1.25, 1]];
  const column = [0.8, 1, 0.88];
  for (const [k, o] of PIERS.entries()) {
    run(rect(-1.95, 1.95, -1, 0.4), [o - 1.45, o + 1.45], flat(shade(PIER, 0.72)));
    loft([0.3, 1.5, 6.2, 7.8].map((h) => plan.map(([a, d]): Local => [a, h, o + d])), (_, s) => shade(PIER, (column[s] ?? 1) * wear(k)));
    run([[-1.9, 7.5], [1.9, 7.5], [8.9, 8.6], [8.9, 9.16], [-8.9, 9.16], [-8.9, 8.6]], [o - 1.1, o + 1.1], flat(shade(PIER, wear(k + 9))));
    for (const a of GIRDERS) run(rect(a - 0.24, a + 0.24, 9.1, 9.42), [o - 0.35, o + 0.35], flat(PIPE));
    // The downpipe crosses the cap's face towards the street and runs down the column into the footing.
    const face = o - Math.sign(o) * 1.27;
    pipe([-9.3, 9.86, face], [-9.3, 8.95, face], 0.11);
    pipe([-9.3, 8.95, face], [-1, 8.3, face], 0.11);
    pipe([-1, 8.3, face], [-1, 0.35, face], 0.11);
  }
}
