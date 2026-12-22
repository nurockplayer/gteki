// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// West concourse shopfront spill (2026-12-22 JST). From the Tobu Central gates at c_w past w_c to the West Hall at w_w,
// the station-side counter strips (kit_shop_strip, ?next=1) stand on the measured B1 floor with their fascias and
// counters lit, but no light leaves them: the honed stone in front and the wall above read as if the shops were off.
// This lays one look-only overlay on the existing surfaces round each counter, in that counter's own frame:
//  - floor: a dark kick seam where the counter meets the stone, then a warm pool falling off over ~1 m into the aisle,
//    continuous across neighbouring bays and gone past the strip's ends;
//  - wall: a warm graze rising off the fascia's top edge and a soft halo on the wall beside the strip ends.
// Only the strips the scene tags as west concourse strips, and only while their bays stand inside the west halls; positions, widths and heights come from the strips'
// own bays (`shopBays`), the surfaces from the station's floor and wall meshes. Nothing is added to walk, collision,
// routes, POIs or the strips; the overlay hangs on the strip's parent so it shows and hides with the approach gate.
import * as THREE from "three";
import type { HallRect } from "./astraIkebukuro.ts";

/** A strip bay as kit_shop_strip.ts records it: its bounds in the strip frame (x along, y up, z out) and that frame. */
export type StripBay = { box: THREE.Box3; matrixWorld: THREE.Matrix4 };
/** One counter in world plan: its frame origin (floor height in y), along and out directions, its along span, front and fascia top. */
export type SpillBay = { origin: THREE.Vector3; along: THREE.Vector2; out: THREE.Vector2; u: [number, number]; front: number; top: number };
type Collect = (mesh: THREE.Mesh, rect: HallRect, keep: (normal: THREE.Vector3, y: number) => boolean) => number[];

/**
 * Spill shape, metres: the pool's soft side `side` either side of each end, its fall-off `reach` out from the counter
 * front, the kick seam `contact` wide at `dark` opacity, the wall halo `halo` past the strip ends, the graze `rise`
 * above the fascia and `near` how far off the strip's back plane a wall still takes it.
 */
export const SPILL = { side: 0.3, reach: 0.55, contact: 0.05, dark: 0.34, halo: 0.45, rise: 0.35, near: 0.6 } as const;
/** Fascia-and-counter warm (linear), and its gain per tier (the phone draws without the film grade). */
const WARM = new THREE.Color(1, 0.64, 0.33);
const GAIN = { desktop: 0.24, phone: 0.17 };

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const local = (bay: SpillBay, x: number, z: number): [number, number] => {
  const dx = x - bay.origin.x, dz = z - bay.origin.z;
  return [dx * bay.along.x + dz * bay.along.y, dx * bay.out.x + dz * bay.out.y];
};

/** Warm pool and kick seam on the floor at (x, z), summed over `bays` (the shader's floor branch). */
export function floorSpill(bays: readonly SpillBay[], x: number, z: number): { warm: number; shade: number } {
  let warm = 0, shade = 0;
  for (const bay of bays) {
    const [u, w] = local(bay, x, z), o = w - bay.front;
    const s = smooth(bay.u[0] - SPILL.side, bay.u[0] + SPILL.side, u) * (1 - smooth(bay.u[1] - SPILL.side, bay.u[1] + SPILL.side, u));
    warm += s * smooth(-0.04, 0.12, o) * Math.exp(-Math.max(o, 0) / SPILL.reach);
    shade = Math.max(shade, s * smooth(-0.03, 0, o) * Math.exp(-Math.max(o, 0) / SPILL.contact));
  }
  return { warm: Math.min(warm, 1.2), shade: shade * SPILL.dark };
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
    const bays = raw.map(({ box, matrixWorld }): SpillBay => {
      const frame = o.matrixWorld.clone().multiply(matrixWorld);
      const origin = new THREE.Vector3().setFromMatrixPosition(frame);
      const ax = new THREE.Vector3(1, 0, 0).transformDirection(frame), oz = new THREE.Vector3(0, 0, 1).transformDirection(frame);
      return {
        origin, along: new THREE.Vector2(ax.x, ax.z).normalize(), out: new THREE.Vector2(oz.x, oz.z).normalize(),
        u: [box.min.x, box.max.x], front: box.max.z, top: box.max.y,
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
      bayC: { value: bays.map((b) => new THREE.Vector4(b.origin.y, b.out.x, b.out.y, 0)) },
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
      uniform vec4 bayA[BAYS], bayB[BAYS], bayC[BAYS];
      uniform vec3 warm;
      varying vec3 world, nrm;
      void main(){
        float add = 0., shade = 0.;
        bool wall = abs(nrm.y) < .5;
        for (int i = 0; i < BAYS; i++) {
          vec2 d = world.xz - bayA[i].xy;
          float u = dot(d, bayA[i].zw), w = dot(d, bayC[i].yz);
          float u0 = bayB[i].x, u1 = bayB[i].y;
          if (!wall) {
            float o = w - bayB[i].z;
            float s = smoothstep(u0-${f(SPILL.side)}, u0+${f(SPILL.side)}, u)*(1.-smoothstep(u1-${f(SPILL.side)}, u1+${f(SPILL.side)}, u));
            add += s*smoothstep(-.04, .12, o)*exp(-max(o, 0.)/${f(SPILL.reach)});
            shade = max(shade, s*smoothstep(-.03, 0., o)*exp(-max(o, 0.)/${f(SPILL.contact)}));
          } else {
            float h = world.y - bayC[i].x, top = bayB[i].w;
            float s = smoothstep(u0-${f(SPILL.halo)}, u0+.15, u)*(1.-smoothstep(u1-.15, u1+${f(SPILL.halo)}, u));
            float near = 1.-smoothstep(${f(SPILL.near * 0.4)}, ${f(SPILL.near)}, abs(w));
            float v = smoothstep(.85, 1.3, h)*(.5+.5*smoothstep(top-.25, top, h))*exp(-max(h-top, 0.)/${f(SPILL.rise)});
            add += s*near*v;
          }
        }
        gl_FragColor = vec4(warm*min(add, 1.2), shade*${f(SPILL.dark)});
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
  const stats = { strips: 0, bays: 0, floorTris: 0, wallTris: 0 };
  const byParent = new Map<THREE.Object3D, SpillBay[][]>();
  for (const { strip, bays } of westStrips(root, rects)) byParent.set(strip.parent!, [...(byParent.get(strip.parent!) ?? []), bays]);
  for (const [parent, strips] of byParent) {
    const positions: number[] = [];
    for (const bays of strips) {
      const rect = spillRect(bays), { origin, out } = bays[0]!;
      const ground = collect(floor, rect, (nm, y) => nm.y > 0.95 && Math.abs(y - origin.y) < 0.08);
      const faces = wall ? collect(wall, rect, (nm, y) => Math.abs(nm.y) < 0.2 && nm.x * out.x + nm.z * out.y > 0.5 &&
        y > origin.y - 0.5 && y < origin.y + 5) : [];
      positions.push(...ground, ...faces);
      stats.floorTris += ground.length / 9;
      stats.wallTris += faces.length / 9;
      stats.strips++;
      stats.bays += bays.length;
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
