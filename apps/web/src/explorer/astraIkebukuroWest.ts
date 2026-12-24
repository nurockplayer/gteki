// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// West concourse shopfront spill (2026-12-22 JST). From the Tobu Central gates at c_w past w_c to the West Hall at w_w,
// the station-side counter strips (kit_shop_strip, ?next=1) stand on the measured B1 floor with their fascias and
// counters lit, but no light leaves them: the honed stone in front and the wall above read as if the shops were off.
// This lays one look-only overlay on the existing surfaces round each counter, in that counter's own frame:
//  - floor: a dark kick seam where the counter meets the stone, then a warm pool falling off over ~1 m into the aisle,
//    continuous across neighbouring bays and gone past the strip's ends;
//  - floor, from the eye: the honed stone's blurred, broken reflection of each bay's lit fascia band, where the mirror
//    ray from the camera actually meets that bay's fascia over the counter, softening with the ray's length;
//  - wall: a warm graze rising off the fascia's top edge and a soft halo on the wall beside the strip ends;
//  - wall base: a fine contact crease and a satin warm catch where the wall faces meet the floor beside the strips, and
//    the matching crease on the floor along the wall line measured from those same faces (none if they don't agree).
// Only the strips the scene tags as west concourse strips, and only while their bays stand inside the west halls; positions, widths and heights come from the strips'
// own bays (`shopBays`), the surfaces from the station's floor and wall meshes. Nothing is added to walk, collision,
// routes, POIs or the strips; the overlay hangs on the strip's parent so it shows and hides with the approach gate.
import * as THREE from "three";
import type { HallRect } from "./astraIkebukuro.ts";
import { astraNoiseGLSL } from "./astraSkin.ts";

/** A strip bay as kit_shop_strip.ts records it: its bounds in the strip frame (x along, y up, z out) and that frame. */
export type StripBay = { box: THREE.Box3; matrixWorld: THREE.Matrix4 };
/** Where the strip's wall meets the floor, measured from the wall faces: its plane `w` out of the strip frame and its along span `u`. */
export type WallJoin = { w: number; u: [number, number] };
/**
 * One counter in world plan: its frame origin (floor height in y), along and out directions, its along span, front,
 * back and fascia top, its strip's along span and the strip's measured wall join (null: none found).
 */
export type SpillBay = {
  origin: THREE.Vector3; along: THREE.Vector2; out: THREE.Vector2; u: [number, number]; front: number; top: number;
  back: number; span: [number, number]; join: WallJoin | null;
};
type Collect = (mesh: THREE.Mesh, rect: HallRect, keep: (normal: THREE.Vector3, y: number) => boolean) => number[];

/**
 * Spill shape, metres: the pool's soft side `side` either side of each end, its fall-off `reach` out from the counter
 * front, the kick seam `contact` wide at `dark` opacity, the wall halo `halo` past the strip ends, the graze `rise`
 * above the fascia and `near` how far off the strip's back plane a wall still takes it.
 */
export const SPILL = { side: 0.3, reach: 0.55, contact: 0.05, dark: 0.34, halo: 0.45, rise: 0.35, near: 0.6 } as const;
/**
 * The desktop fascia reflection in the honed stone, metres. kit_shop_strip.ts hangs the fascia plane 0.184 m out of the
 * strip frame and the bay's back (the backdrop box) at −0.02, so the plane stands `inset` in front of `back`; its lit
 * band is the top `band` of the bay (default fascia 1.745–2.175 under the 2.2 m backdrop; the west hall's 1.73–2.40).
 * The blur grows `rough` per metre of mirror ray from `blur`; the counters (cabinets ~0.9–1.0 m) hide the ray below
 * `counter`. It fades over `reach` out from the front (the overlay rect ends at front + 6·SPILL.reach), over `ends` past
 * the strip, and with camera distance over `dist`. `gain` is its peak against the pool; on desktop `broken` of it is
 * broken up by the stone's own mottle, smoothed out between `calm` metres of camera distance (no far shimmer).
 */
export const GLINT = {
  inset: 0.2, band: 0.45, blur: 0.03, rough: 0.07, counter: [0.9, 1.15] as [number, number], reach: [1.7, 2.9] as [number, number],
  ends: 0.45, dist: [16, 28] as [number, number], gain: 0.8, broken: 0.55, calm: [6, 14] as [number, number],
} as const;
/**
 * The wall base, metres: the contact `crease` (widening `widen` per metre of camera distance) at `dark` opacity on the
 * wall and `floorDark` on the floor, and the satin warm catch rising `satin` up the wall at `catch` of the pool. A join
 * is measured from wall vertices within `tol` of their median plane that reach within `foot` of the floor.
 */
export const JOIN = { crease: 0.06, widen: 0.004, dark: 0.16, floorDark: 0.14, satin: 0.16, catch: 0.22, tol: 0.04, foot: 0.05 } as const;
/** Fascia-and-counter warm (linear), and its gain per tier (the phone draws without the film grade). */
const WARM = new THREE.Color(1, 0.64, 0.33);
const GAIN = { desktop: 0.24, phone: 0.17 };

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const local = (bay: SpillBay, x: number, z: number): [number, number] => {
  const dx = x - bay.origin.x, dz = z - bay.origin.z;
  return [dx * bay.along.x + dz * bay.along.y, dx * bay.out.x + dz * bay.out.y];
};
/** The strip-end window: 1 along the strip, gone `pad` past its ends. */
const ends = (bay: SpillBay, u: number, pad: number) => smooth(bay.span[0] - pad, bay.span[0], u) * (1 - smooth(bay.span[1], bay.span[1] + pad, u));

/** Warm pool, kick seam and wall-join crease on the floor at (x, z), summed over `bays` (the shader's floor branch). `shade` is opacity. */
export function floorSpill(bays: readonly SpillBay[], x: number, z: number, distance = 0): { warm: number; shade: number } {
  let warm = 0, shade = 0;
  for (const bay of bays) {
    const [u, w] = local(bay, x, z), o = w - bay.front;
    const s = smooth(bay.u[0] - SPILL.side, bay.u[0] + SPILL.side, u) * (1 - smooth(bay.u[1] - SPILL.side, bay.u[1] + SPILL.side, u));
    warm += s * smooth(-0.04, 0.12, o) * Math.exp(-Math.max(o, 0) / SPILL.reach);
    shade = Math.max(shade, s * smooth(-0.03, 0, o) * Math.exp(-Math.max(o, 0) / SPILL.contact) * SPILL.dark);
    if (bay.join) {
      const j = w - bay.join.w, along = ends(bay, u, SPILL.halo) * smooth(bay.join.u[0], bay.join.u[0] + 0.2, u) * (1 - smooth(bay.join.u[1] - 0.2, bay.join.u[1], u));
      shade = Math.max(shade, along * smooth(-0.03, 0, j) * (1 - smooth(0, JOIN.crease + JOIN.widen * distance, j)) * JOIN.floorDark);
    }
  }
  return { warm: Math.min(warm, 1.2), shade };
}

/**
 * The fascias' reflection on the floor at (x, z) seen from `eye`, before the stone's mottle breaks it (the shader's
 * glint): the mirror ray off the floor meets the bay's fascia plane at height `k·e` and along `u + k·(u − eye u)`.
 */
export function floorGlint(bays: readonly SpillBay[], x: number, z: number, eye: THREE.Vector3): number {
  let glint = 0, d = 0;
  for (const bay of bays) {
    const [u, w] = local(bay, x, z), [cu, cw] = local(bay, eye.x, eye.z);
    const e = eye.y - bay.origin.y, src = bay.back + GLINT.inset, o = w - bay.front;
    d = Math.hypot(x - eye.x, e, z - eye.z);
    if (e <= 0.05 || cw - w <= 1e-3 || w <= src) continue;
    const k = (w - src) / (cw - w), hh = k * e, hu = u + k * (u - cu);
    const b = GLINT.blur + GLINT.rough * k * d;
    const band = smooth(bay.top - GLINT.band - b, bay.top - GLINT.band + b, hh) * (1 - smooth(bay.top - b, bay.top + b, hh));
    const across = smooth(bay.u[0] - b, bay.u[0] + b, hu) * (1 - smooth(bay.u[1] - b, bay.u[1] + b, hu));
    const clear = smooth(GLINT.counter[0], GLINT.counter[1], hh * o / (w - src));
    const fresnel = 0.45 + 0.55 * (1 - e / d) ** 3;
    glint += band * across * clear * ends(bay, u, GLINT.ends) * (1 - smooth(GLINT.reach[0], GLINT.reach[1], o)) * fresnel;
  }
  return Math.min(glint, 1) * GLINT.gain * (1 - smooth(GLINT.dist[0], GLINT.dist[1], d));
}

/** The graze on a wall at (x, y, z), summed over `bays` (the shader's wall branch). */
export function wallSpill(bays: readonly SpillBay[], x: number, y: number, z: number): number {
  let warm = 0;
  for (const bay of bays) {
    const [u, w] = local(bay, x, z), h = y - bay.origin.y;
    const s = smooth(bay.u[0] - SPILL.halo, bay.u[0] + 0.15, u) * (1 - smooth(bay.u[1] - 0.15, bay.u[1] + SPILL.halo, u));
    const near = 1 - smooth(SPILL.near * 0.4, SPILL.near, Math.abs(w));
    // Half strength beside the counters, full at the fascia's top edge, then falling off up the wall.
    const v = smooth(0.85, 1.3, h) * (0.5 + 0.5 * smooth(bay.top - 0.25, bay.top, h)) * Math.exp(-Math.max(h - bay.top, 0) / SPILL.rise);
    warm += s * near * v;
  }
  return Math.min(warm, 1.2);
}

/** The wall base at (x, y, z): the satin warm catch and the contact crease (opacity), even along the strip and gone over the halo past its ends (the shader's wall branch). */
export function wallBase(bays: readonly SpillBay[], x: number, y: number, z: number, distance = 0): { satin: number; shade: number } {
  let satin = 0, shade = 0;
  for (const bay of bays) {
    const [u, w] = local(bay, x, z), h = y - bay.origin.y;
    // Even over the whole strip (no dip at its bay joints), gone over the halo past its ends.
    const s = ends(bay, u, SPILL.halo);
    const near = 1 - smooth(SPILL.near * 0.4, SPILL.near, Math.abs(w));
    const crease = JOIN.crease + JOIN.widen * distance;
    satin = Math.max(satin, s * near * smooth(crease * 0.5, crease, h) * (1 - smooth(crease, crease + JOIN.satin, h)) * JOIN.catch);
    shade = Math.max(shade, s * near * smooth(-0.02, 0, h) * (1 - smooth(0, crease, h)) * JOIN.dark);
  }
  return { satin, shade };
}

const inRect = (rect: HallRect, x: number, z: number) => {
  const a = x * rect.axis.x + z * rect.axis.y, c = -x * rect.axis.y + z * rect.axis.x;
  return a > rect.along[0] && a < rect.along[1] && c > rect.across[0] && c < rect.across[1];
};

/** The tag the Ikebukuro scene puts on its west concourse counter strips (scene.ts westShopStrips). */
export const WEST_ARCADE_TAG = "gteki_west_arcade";

/**
 * Each counter strip under `root` the scene tagged as a west concourse strip whose bays all stand inside `rects`
 * (a guard: a tag on a strip elsewhere never lays light on another hall's floor), with its bays in world plan.
 */
export function westStrips(root: THREE.Object3D, rects: readonly HallRect[]): Array<{ strip: THREE.Mesh; bays: SpillBay[] }> {
  const out: Array<{ strip: THREE.Mesh; bays: SpillBay[] }> = [];
  root.traverse((o) => {
    if (o.name !== "kit_shop_strip" || !o.userData[WEST_ARCADE_TAG] || !(o instanceof THREE.Mesh) || !o.parent) return;
    const raw = o.userData.shopBays as StripBay[] | undefined;
    if (!Array.isArray(raw) || !raw.length) return;
    o.updateWorldMatrix(true, false);
    const span: [number, number] = [Math.min(...raw.map((b) => b.box.min.x)), Math.max(...raw.map((b) => b.box.max.x))];
    const bays = raw.map(({ box, matrixWorld }): SpillBay => {
      const frame = o.matrixWorld.clone().multiply(matrixWorld);
      const origin = new THREE.Vector3().setFromMatrixPosition(frame);
      const ax = new THREE.Vector3(1, 0, 0).transformDirection(frame), oz = new THREE.Vector3(0, 0, 1).transformDirection(frame);
      return {
        origin, along: new THREE.Vector2(ax.x, ax.z).normalize(), out: new THREE.Vector2(oz.x, oz.z).normalize(),
        u: [box.min.x, box.max.x], front: box.max.z, top: box.max.y, back: box.min.z, span, join: null,
      };
    });
    const centre = (b: SpillBay) => {
      const m = (b.u[0] + b.u[1]) / 2;
      return [b.origin.x + b.along.x * m, b.origin.z + b.along.y * m] as const;
    };
    if (bays.every((b) => rects.some((r) => inRect(r, ...centre(b))))) out.push({ strip: o, bays });
  });
  return out;
}

/** The plan rect round a strip's bays: its along span plus the halo, from behind its back plane to past the pool. */
export function spillRect(bays: readonly SpillBay[]): HallRect {
  const { origin, along, out } = bays[0]!;
  const base = origin.x * along.x + origin.z * along.y;
  const u0 = Math.min(...bays.map((b) => b.u[0])), u1 = Math.max(...bays.map((b) => b.u[1]));
  const pad = Math.max(SPILL.side, SPILL.halo) + 0.05;
  const front = Math.max(...bays.map((b) => b.front)) + SPILL.reach * 6;
  const across = [-SPILL.near - 0.05, front].map((w) => {
    const x = origin.x + out.x * w, z = origin.z + out.y * w;
    return -x * along.y + z * along.x;
  });
  return { axis: along.clone(), along: [base + u0 - pad, base + u1 + pad], across: [Math.min(...across), Math.max(...across)] };
}

/**
 * The strip's wall join from its collected wall faces (world xyz triples): the median plane out of the strip frame
 * (within SPILL.near of its back plane) and the along span of the vertices on it, if those reach the floor. Null when
 * no face meets the floor there.
 */
export function measureJoin(bays: readonly SpillBay[], faces: readonly number[]): WallJoin | null {
  const bay = bays[0]!, pts: Array<[number, number, number]> = [];
  for (let i = 0; i + 2 < faces.length; i += 3) {
    const [u, w] = local(bay, faces[i]!, faces[i + 2]!);
    // Only faces on the strip's back plane (as the graze's `near`): a pier face out in the aisle is no join.
    if (Math.abs(w) < SPILL.near) pts.push([u, w, faces[i + 1]! - bay.origin.y]);
  }
  if (!pts.length) return null;
  const ws = pts.map((p) => p[1]).sort((a, b) => a - b), mid = ws[Math.floor(ws.length / 2)]!;
  const on = pts.filter((p) => Math.abs(p[1] - mid) < JOIN.tol);
  if (Math.min(...on.map((p) => p[2])) > JOIN.foot) return null;
  return { w: on.reduce((t, p) => t + p[1], 0) / on.length, u: [Math.min(...on.map((p) => p[0])), Math.max(...on.map((p) => p[0]))] };
}

const f = (v: number) => v.toFixed(5);

/** One premultiplied draw (out = src + dst·(1 − a)) for the floor and wall spill of `bays`. */
export function spillMaterial(bays: readonly SpillBay[], highQuality: boolean): THREE.ShaderMaterial {
  const n = bays.length;
  return new THREE.ShaderMaterial({
    name: "astra-ikb-west-spill", transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    uniforms: {
      bayA: { value: bays.map((b) => new THREE.Vector4(b.origin.x, b.origin.z, b.along.x, b.along.y)) },
      bayB: { value: bays.map((b) => new THREE.Vector4(b.u[0], b.u[1], b.front, b.top)) },
      bayC: { value: bays.map((b) => new THREE.Vector4(b.origin.y, b.out.x, b.out.y, b.back + GLINT.inset)) },
      bayD: { value: bays.map((b) => new THREE.Vector4(b.span[0], b.span[1], b.join ? b.join.w : 0, b.join ? 1 : 0)) },
      bayE: { value: bays.map((b) => new THREE.Vector4(b.join ? b.join.u[0] : 0, b.join ? b.join.u[1] : 0, 0, 0)) },
      warm: { value: new THREE.Vector3(WARM.r, WARM.g, WARM.b).multiplyScalar(highQuality ? GAIN.desktop : GAIN.phone) },
    },
    vertexShader: /* glsl */ `
      varying vec3 world, nrm;
      void main(){
        vec4 wp = modelMatrix*vec4(position,1.);
        world = wp.xyz; nrm = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      #define BAYS ${n}
      uniform vec4 bayA[BAYS], bayB[BAYS], bayC[BAYS], bayD[BAYS], bayE[BAYS];
      uniform vec3 warm;
      varying vec3 world, nrm;
      ${highQuality ? astraNoiseGLSL : ""}
      float ends(vec4 d, float u, float pad){ return smoothstep(d.x-pad, d.x, u)*(1.-smoothstep(d.y, d.y+pad, u)); }
      void main(){
        float add = 0., shade = 0., glint = 0., satin = 0.;
        bool wall = abs(nrm.y) < .5;
        vec3 eye = cameraPosition;
        float dist = length(eye-world), crease = ${f(JOIN.crease)}+${f(JOIN.widen)}*dist;
        for (int i = 0; i < BAYS; i++) {
          vec2 d = world.xz - bayA[i].xy;
          float u = dot(d, bayA[i].zw), w = dot(d, bayC[i].yz);
          float u0 = bayB[i].x, u1 = bayB[i].y, top = bayB[i].w;
          if (!wall) {
            float o = w - bayB[i].z;
            float s = smoothstep(u0-${f(SPILL.side)}, u0+${f(SPILL.side)}, u)*(1.-smoothstep(u1-${f(SPILL.side)}, u1+${f(SPILL.side)}, u));
            add += s*smoothstep(-.04, .12, o)*exp(-max(o, 0.)/${f(SPILL.reach)});
            shade = max(shade, s*smoothstep(-.03, 0., o)*exp(-max(o, 0.)/${f(SPILL.contact)})*${f(SPILL.dark)});
            if (bayD[i].w > .5) {
              float j = w - bayD[i].z;
              float along = ends(bayD[i], u, ${f(SPILL.halo)})*smoothstep(bayE[i].x, bayE[i].x+.2, u)*(1.-smoothstep(bayE[i].y-.2, bayE[i].y, u));
              shade = max(shade, along*smoothstep(-.03, 0., j)*(1.-smoothstep(0., crease, j))*${f(JOIN.floorDark)});
            }
            ${highQuality ? `
            // The fascia in the stone: the mirror ray from the eye off this point, up to the bay's fascia plane.
            vec2 c = eye.xz - bayA[i].xy;
            float cu = dot(c, bayA[i].zw), cw = dot(c, bayC[i].yz), e = eye.y - bayC[i].x, src = bayC[i].w;
            if (e > .05 && cw - w > 1e-3 && w > src) {
              float k = (w - src)/(cw - w), hh = k*e, hu = u + k*(u - cu);
              float b = ${f(GLINT.blur)}+${f(GLINT.rough)}*k*dist;
              float band = smoothstep(top-${f(GLINT.band)}-b, top-${f(GLINT.band)}+b, hh)*(1.-smoothstep(top-b, top+b, hh));
              float across = smoothstep(u0-b, u0+b, hu)*(1.-smoothstep(u1-b, u1+b, hu));
              float clear = smoothstep(${f(GLINT.counter[0])}, ${f(GLINT.counter[1])}, hh*o/(w - src));
              float fresnel = .45+.55*pow(max(1.-e/dist, 0.), 3.);
              glint += band*across*clear*ends(bayD[i], u, ${f(GLINT.ends)})*(1.-smoothstep(${f(GLINT.reach[0])}, ${f(GLINT.reach[1])}, o))*fresnel;
            }` : ""}
          } else {
            float h = world.y - bayC[i].x;
            float s = smoothstep(u0-${f(SPILL.halo)}, u0+.15, u)*(1.-smoothstep(u1-.15, u1+${f(SPILL.halo)}, u));
            float near = 1.-smoothstep(${f(SPILL.near * 0.4)}, ${f(SPILL.near)}, abs(w));
            float v = smoothstep(.85, 1.3, h)*(.5+.5*smoothstep(top-.25, top, h))*exp(-max(h-top, 0.)/${f(SPILL.rise)});
            add += s*near*v;
            // The wall base: a satin warm catch just above a fine contact crease.
            float base = ends(bayD[i], u, ${f(SPILL.halo)})*near;
            satin = max(satin, base*smoothstep(crease*.5, crease, h)*(1.-smoothstep(crease, crease+${f(JOIN.satin)}, h))*${f(JOIN.catch)});
            shade = max(shade, base*smoothstep(-.02, 0., h)*(1.-smoothstep(0., crease, h))*${f(JOIN.dark)});
          }
        }
        ${highQuality ? `
        glint = min(glint, 1.)*${f(GLINT.gain)}*(1.-smoothstep(${f(GLINT.dist[0])}, ${f(GLINT.dist[1])}, dist));
        // Broken by the stone's own mottle (world anchored), calmed to its mean with distance.
        float m = noise(world.xz*1.6)*.65+noise(world.xz*4.1)*.35;
        glint *= 1.-${f(GLINT.broken)}*mix(1.-m, .5, smoothstep(${f(GLINT.calm[0])}, ${f(GLINT.calm[1])}, dist));
        ` : ""}
        gl_FragColor = vec4(warm*(min(add + satin, 1.2)+glint), shade);
      }`,
  });
}

/**
 * Lay the spill under each west strip's parent. `collect` is the halls' clipper (world triangles of a mesh, in a plan
 * rect, passing a normal/height test). Returns the meshes added and their materials (the caller disposes), and counts.
 */
export function dressWestSpill(root: THREE.Object3D, floor: THREE.Mesh, wall: THREE.Mesh | undefined, rects: readonly HallRect[],
  collect: Collect, highQuality: boolean) {
  const meshes: THREE.Mesh[] = [], materials: THREE.Material[] = [];
  const stats = { strips: 0, bays: 0, floorTris: 0, wallTris: 0, joins: 0 };
  const byParent = new Map<THREE.Object3D, SpillBay[][]>();
  for (const { strip, bays } of westStrips(root, rects)) byParent.set(strip.parent!, [...(byParent.get(strip.parent!) ?? []), bays]);
  for (const [parent, strips] of byParent) {
    const positions: number[] = [];
    for (const bays of strips) {
      const rect = spillRect(bays), { origin, out } = bays[0]!;
      const ground = collect(floor, rect, (nm, y) => nm.y > 0.95 && Math.abs(y - origin.y) < 0.08);
      const faces = wall ? collect(wall, rect, (nm, y) => Math.abs(nm.y) < 0.2 && nm.x * out.x + nm.z * out.y > 0.5 &&
        y > origin.y - 0.5 && y < origin.y + 5) : [];
      const join = measureJoin(bays, faces);
      for (const bay of bays) bay.join = join;
      positions.push(...ground, ...faces);
      stats.floorTris += ground.length / 9;
      stats.wallTris += faces.length / 9;
      stats.strips++;
      stats.bays += bays.length;
      if (join) stats.joins++;
    }
    if (!positions.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const material = spillMaterial(strips.flat(), highQuality);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "astra-ikb-west-spill";
    mesh.renderOrder = 1;
    // Look only: never a walk, camera or skin target.
    mesh.userData.astraSkin = false;
    mesh.raycast = () => {};
    parent.attach(mesh);
    meshes.push(mesh);
    materials.push(material);
  }
  return { meshes, materials, stats };
}
