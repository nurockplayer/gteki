// Orange Road's east lane (or_s__or_n, B1, 2026-12-17 JST): a polished warm-grey terrazzo with amber aggregate on
// the corridor's own walking surface, framed by a thin darker stone border, under a gentle warm ceiling wash pooled
// round the luminaires already hung over it. Look only, like every Astra overlay: ratios on what is drawn, no new
// fixture, sign, line, fact or store; walk, collision, routes, camera and crowds are untouched.
import * as THREE from "three";
import type { HallRect } from "./astraIkebukuro.ts";

/**
 * The corridor in its probe frame (stations/ikebukuro/test/orange-road.test.ts): s runs NNE along
 * the JR-side wall face poly-065fe108… from its vertex at ENU (−87.535, −20.144) along (14.922, 34.708); u points ESE,
 * 0 on that wall face, the column-line faces at u ≈ −3.31. The face starts at s = 0; the corridor opens into the
 * Central Passage from s ≈ 96 (the chord or_s…or_n is s −19.5…106.9). Floor TP 27.58, the east ramp up to 27.91 at
 * s 64.7–69.3. `pad` takes the overlay a hair past the field so the masks meet; `ceiling` is metres above the floor.
 */
export const ORANGE_ROAD = {
  origin: [-87.535, -20.144], dir: [14.922, 34.708], s: [0, 96], u: [-3.31, 0],
  floor: [27.52, 27.97], ceiling: [2.1, 5], pad: 0.25, poolReach: 0.4,
} as const;
/** Renderer frame (x = E, z = −N): the origin and the s axis. */
const O = new THREE.Vector2(ORANGE_ROAD.origin[0], -ORANGE_ROAD.origin[1]);
const A = new THREE.Vector2(ORANGE_ROAD.dir[0], -ORANGE_ROAD.dir[1]).normalize();

/** (s, u) of a renderer (x, z). */
export const orangeCoords = (x: number, z: number): [number, number] =>
  [(x - O.x) * A.x + (z - O.y) * A.y, -(x - O.x) * A.y + (z - O.y) * A.x];
/** The field as a HallRect (along = s + O·A, across = u + O·(−A.z, A.x)), grown by `pad` metres. */
export function orangeRect(pad = 0): HallRect {
  const along = O.x * A.x + O.y * A.y, across = -O.x * A.y + O.y * A.x, { s, u } = ORANGE_ROAD;
  return { axis: A.clone(), along: [s[0] - pad + along, s[1] + pad + along], across: [u[0] - pad + across, u[1] + pad + across] };
}

/**
 * Polished terrazzo, all ratios on the drawn floor after the stone overlay's skin undo and gain. Precast tiles
 * (`tile` m, `joint` m half-width, darkened by `jointDepth`, ±`tileTone`/2) laid from the wall and the south end
 * inside a `border` band (`width` m, `inset` m from the field edge, a closed frame: no lane, no line along the
 * route alone). Aggregate in two layers of cells (`cell` m, chip radius `r` in cells, at most one per cell); the
 * fine layer only on desktop. Chip colours: amber, warm dark grey, cream, grey with shares `p`. Binder speckle
 * ±`binder`/2, warmth `warm` ± `warmDrift`/2 (the overlay's (1+w, 1, 1−w)).
 */
export const ORANGE_FINISH = {
  tile: 0.6, joint: 0.001, jointDepth: 0.12, tileTone: 0.03,
  border: { inset: 0.22, width: 0.08, color: [0.66, 0.64, 0.62] as [number, number, number] },
  layers: [{ cell: 0.034, r: [0.26, 0.39] as [number, number] }, { cell: 0.013, r: [0.24, 0.38] as [number, number] }],
  chips: [[1.24, 1.0, 0.68], [0.7, 0.68, 0.66], [1.12, 1.1, 1.05], [0.9, 0.9, 0.9]] as Array<[number, number, number]>,
  p: [0.34, 0.24, 0.26, 0.16], binder: 0.06, warm: 0.03, warmDrift: 0.02,
} as const;
/** Ceiling wash ratio: `base` over the field, `pool` at a luminaire (Gaussian `sigma` m along s, across u), fading over `fade` m. */
export const ORANGE_WASH = { base: [0.025, 0.012, -0.01], pool: [0.08, 0.045, 0.005], sigma: [2, 0.8], fade: [1.5, 0.9], maxPools: 48 } as const;

/** Mean chip colour, and a layer's mean coverage: π E[r²] E[1/stretch] (stretch 1.15…1.65). */
export const chipMean = (): [number, number, number] =>
  [0, 1, 2].map((c) => ORANGE_FINISH.chips.reduce((sum, col, i) => sum + col[c]! * ORANGE_FINISH.p[i]!, 0)) as [number, number, number];
export const layerCover = ([a, b]: readonly [number, number]) => Math.PI * ((a * a + a * b + b * b) / 3) * (Math.log(1.65 / 1.15) / 0.5);
/** The aggregate's mean ratio (what a far floor shows): the coarse layer on the binder, the fine one over it. */
export function orangeMean(highQuality: boolean): [number, number, number] {
  const chip = chipMean(), [c0, c1] = ORANGE_FINISH.layers.map((l) => layerCover(l.r)) as [number, number];
  return chip.map((m) => { const coarse = 1 + c0 * (m - 1); return highQuality ? coarse + (m - coarse) * c1 : coarse; }) as [number, number, number];
}

const f = (v: number) => v.toFixed(6);
const v3 = (c: readonly number[]) => `vec3(${c.map(f).join(", ")})`;
/** `vec2 orangeH(vec2 p)`: renderer x, z to (s, u); OR_F is the field (s0, u0, s1, u1). */
const COORDS = /* glsl */ `
  const vec2 OR_O = vec2(${f(O.x)}, ${f(O.y)}), OR_A = vec2(${f(A.x)}, ${f(A.y)});
  const vec4 OR_F = vec4(${f(ORANGE_ROAD.s[0])}, ${f(ORANGE_ROAD.u[0])}, ${f(ORANGE_ROAD.s[1])}, ${f(ORANGE_ROAD.u[1])});
  vec2 orangeH(vec2 p){ vec2 q = p-OR_O; return vec2(dot(q, OR_A), dot(q, vec2(-OR_A.y, OR_A.x))); }`;
/**
 * `float orangeField(vec2 p)`: 1 on the corridor's floor inside the field, 0 outside, box-filtered over one pixel at
 * its edge; the hall stone takes 1 − this and the terrazzo this, so each pixel is tinted once. Needs `world`.
 */
const MASK = /* glsl */ `${COORDS}
  float orangeField(vec2 p){
    vec2 h = orangeH(p), fw = max(fwidth(h), vec2(1e-4));
    vec2 d = min(h-OR_F.xy, OR_F.zw-h)/fw;
    return clamp(min(d.x, d.y)+.5, 0., 1.)*step(abs(world.y-${f((ORANGE_ROAD.floor[0] + ORANGE_ROAD.floor[1]) / 2)}), ${f((ORANGE_ROAD.floor[1] - ORANGE_ROAD.floor[0]) / 2)});
  }`;

type Fade = { glsl: string; uniforms: Record<string, THREE.IUniform> };
/** A hall overlay's fade less the field: its stone hands the corridor's floor to the terrazzo. */
export function orangeCut(fade: Fade): Fade {
  const glsl = fade.glsl.replace("float astraFade(vec2 p){", "float astraFadeHall(vec2 p){");
  if (glsl === fade.glsl) throw new Error("orangeCut: the fade defines no astraFade");
  return { glsl: `${glsl}${MASK}\n  float astraFade(vec2 p){ return astraFadeHall(p)*(1.-orangeField(p)); }`, uniforms: fade.uniforms };
}
/** The terrazzo overlay's fade: the field mask itself. */
export const orangeFade = (): Fade => ({ glsl: `${MASK}\n  float astraFade(vec2 p){ return orangeField(p); }`, uniforms: {} });

/** A stone overlay's finish in place of the slabs (stoneTint): file-scope `fn`, and a main `body` defining joint, warm, stoneColor. */
export type StoneField = { fn: string; body: string };
export function orangeStone(highQuality: boolean): StoneField {
  const F = ORANGE_FINISH, B = F.border, [L0, L1] = F.layers, chip = chipMean();
  const [c0, c1] = F.layers.map((l) => layerCover(l.r)) as [number, number];
  const cum = F.p.map((_, i) => F.p.slice(0, i + 1).reduce((a, b) => a + b, 0));
  const fn = /* glsl */ `
      vec3 orangeChipColor(float k){
        return k < ${f(cum[0]!)} ? ${v3(F.chips[0]!)} : k < ${f(cum[1]!)} ? ${v3(F.chips[1]!)} : k < ${f(cum[2]!)} ? ${v3(F.chips[2]!)} : ${v3(F.chips[3]!)};
      }
      // One aggregate layer of cells c metres: at most one angular chip per cell, never past half a cell from its
      // centre, so the 2×2 nearest cells hold every chip that can reach q. rgb its colour, a its box-filtered cover.
      vec4 orangeChips(vec2 q, float c, float r0, float r1, float seed, float fa){
        vec2 g = q/c, i = floor(g), f = g-i, o = vec2(f.x < .5 ? -1. : 1., f.y < .5 ? -1. : 1.);
        float w = fa/c;
        vec4 best = vec4(1., 1., 1., 0.);
        for (int k = 0; k < 4; k++){
          vec2 cell = i+vec2(mod(float(k), 2.), floor(float(k)*.5))*o;
          vec3 hh = vec3(hash(cell+seed), hash(cell+seed+17.31), hash(cell+seed+41.97));
          float r = mix(r0, r1, hh.z), an = 6.2832*hash(cell+seed+5.71), ca = cos(an), sa = sin(an);
          vec2 d = g-cell-hh.xy;
          d = vec2(ca*d.x+sa*d.y, ca*d.y-sa*d.x)*vec2(1., 1.15+.5*hh.x);
          float dist = mix(length(d), 1.12*max(abs(d.x), abs(d.y)), hh.y)/r;
          float cover = 1.-smoothstep(1.-w/r, 1.+w/r, dist);
          if (cover > best.a) best = vec4(orangeChipColor(hash(cell+seed+23.17)), cover);
        }
        return best;
      }`;
  const fine = highQuality ? /* glsl */ `
        vec4 c1 = orangeChips(oh, ${f(L1.cell)}, ${f(L1.r[0])}, ${f(L1.r[1])}, 9.13, ofa);
        agg = mix(mix(agg, ${v3(chip)}, ${f(c1)}), mix(agg, c1.rgb, c1.a), 1.-smoothstep(.25, .7, ofa/${f(L1.cell)}));` : "";
  const body = /* glsl */ `
        // Orange Road: precast terrazzo in the corridor's frame inside a closed border; detail goes to its mean
        // before it can alias (chips under a pixel, tiles under ~5 px).
        vec2 oh = orangeH(p), ofw = max(fwidth(oh), vec2(1e-4));
        float ofa = length(fwidth(p));
        vec2 oe = min(oh-OR_F.xy, OR_F.zw-oh);
        float edge = min(oe.x, oe.y), efw = oe.x < oe.y ? ofw.x : ofw.y;
        float border = band(edge-${f(B.inset + B.width / 2)}, ${f(B.width / 2)}, efw);
        float inner = clamp((edge-${f(B.inset + B.width)})/efw+.5, 0., 1.);
        vec2 tq = vec2(oh.x-OR_F.x, OR_F.w-oh.y)-${f(B.inset + B.width)};
        vec2 te = ${f(F.tile / 2)}-abs((fract(tq/${f(F.tile)})-.5)*${f(F.tile)}), tid = floor(tq/${f(F.tile)});
        float tfar = smoothstep(${f(F.tile * 0.06)}, ${f(F.tile * 0.22)}, max(ofw.x, ofw.y));
        float joint = mix(max(band(te.x, ${f(F.joint)}, ofw.x), band(te.y, ${f(F.joint)}, ofw.y)), ${f((4 * F.joint) / F.tile)}, tfar)*inner;
        vec4 c0 = orangeChips(oh, ${f(L0.cell)}, ${f(L0.r[0])}, ${f(L0.r[1])}, 0., ofa);
        vec3 agg = mix(${v3(chip.map((m) => 1 + c0 * (m - 1)))}, mix(vec3(1.), c0.rgb, c0.a), 1.-smoothstep(.25, .7, ofa/${f(L0.cell)}));${fine}
        agg *= (1.+${f(F.binder)}*(noise(oh*90.)-.5)*(1.-smoothstep(.004, .012, ofa)))
          *(1.+${f(F.tileTone)}*(hash(tid+3.7)-.5)*(1.-tfar)*inner)*(1.-${f(F.jointDepth)}*joint);
        vec3 stoneColor = mix(agg, ${v3(B.color)}*(1.+.08*(noise(oh*60.)-.5)*(1.-smoothstep(.006, .02, ofa))), border);
        float warm = ${f(F.warm)}+${f(F.warmDrift)}*(noise(oh*.15)-.5);`;
  return { fn, body };
}

/**
 * The ceiling wash over the field: a multiplicative ratio (the stone overlay's blend), warm and even, pooled round
 * `pools` (luminaire centres in (s, u)), fading out at the field's ends and towards the column line.
 */
export function orangeWash(pools: readonly THREE.Vector2[]): THREE.ShaderMaterial {
  const W = ORANGE_WASH, list = [...pools].sort((a, b) => a.x - b.x).slice(0, W.maxPools);
  return new THREE.ShaderMaterial({
    name: "astra-ikb-orange-wash",
    uniforms: list.length ? { pools: { value: list.map((p) => p.clone()) } } : {},
    vertexShader: /* glsl */ `
      varying vec3 world;
      void main(){
        world = (modelMatrix*vec4(position,1.)).xyz;
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world;
      ${COORDS}
      ${list.length ? `uniform vec2 pools[${list.length}];` : ""}
      void main(){
        vec2 h = orangeH(world.xz);
        float e = smoothstep(OR_F.x, OR_F.x+${f(W.fade[0])}, h.x)*(1.-smoothstep(OR_F.z-${f(W.fade[0])}, OR_F.z, h.x))
          *smoothstep(OR_F.y, OR_F.y+${f(W.fade[1])}, h.y);
        float pool = 0.;
        ${list.length ? `for (int i = 0; i < ${list.length}; i++){ vec2 d = (h-pools[i])/vec2(${f(W.sigma[0])}, ${f(W.sigma[1])}); pool += exp(-dot(d, d)); }` : ""}
        vec3 g = 1.+e*(${v3(W.base)}+${v3(W.pool)}*min(pool, 1.));
        gl_FragColor = vec4(g-.5, .5);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
}
