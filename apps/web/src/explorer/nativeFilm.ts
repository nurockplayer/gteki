// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The Astra film (apps/web/src/explorer/astraSkin.ts createAstraFilm) as a native three/webgpu TSL pass:
// the same depth contact shading, bloom, vignette, day polished reflections, grade and viewport resize.
import * as THREE from "three/webgpu";
import type { Renderer } from "three/webgpu";
import * as TSL from "three/tsl";

type N = any;
const t = TSL as any;

/** Constants of the live Astra film (`createAstraFilm` in astraSkin.ts). */
export const FILM = {
  taps: 6,
  radius: 0.23,
  radiusMin: 3,
  radiusMax: 45,
  spreadBase: 0.7,
  spreadVar: 0.6,
  tapBase: 0.14,
  tapStep: 0.152,
  bloomThreshold: 0.73,
  bloomBase: 2.8,
  bloomStep: 3,
  ao: 0.094,
  bloomStrength: 0.027,
  vignetteInner: 1.045,
  vignetteOuter: 0.89,
  vignetteFrom: 0.28,
  vignetteTo: 0.68,
  pow: 1.103,
  dayTint: [1.13, 1.043, 0.98] as const,
  nightTint: [0.96, 1.027, 1.085] as const,
  contrastMul: 0.19,
  contrastBase: 0.93,
  contrastAdd: 0.37,
  polish: {
    steps: 14,
    refine: 3,
    zMax: 18,
    heightMax: 0.012,
    minDepth: 0.18,
    maxDepth: 2.95,
    centre: [-13.59, -78.5] as const,
  },
} as const;

/** Metres along the view ray for a perspective depth buffer value, as the live film's metres(). */
export function metres(near: number, far: number, depth: number): number {
  return (near * far) / (far - depth * (far - near));
}

/** The live film's grade (pow, tint, contrast; the vignette factor is applied before the pow). */
export function gradeFilm(c: readonly number[], day: boolean, vignette = 1): [number, number, number] {
  const tint = day ? FILM.dayTint : FILM.nightTint;
  return [0, 1, 2].map((i) => {
    const p = Math.pow(Math.max(c[i]! * vignette, 0), FILM.pow) * tint[i]!;
    return (p * (1 + p * FILM.contrastMul)) / (FILM.contrastBase + p * FILM.contrastAdd);
  }) as [number, number, number];
}

export type NativeFilm = ((scene: THREE.Scene, polishY?: number) => void) & { prepare(scene: THREE.Scene): Promise<void>; dispose(): void };

export function createNativeFilm(
  renderer: Renderer,
  camera: THREE.PerspectiveCamera,
  day: boolean,
  lowTier: boolean,
): NativeFilm | null {
  // Same gate as the live film: the low tier runs without it.
  if (lowTier) return null;

  // WebGPU maps sample counts below 4 to 1 (three r186 getSampleCount). A sampled depth texture
  // on a multisampled target is multisample anyway, so the scene pass stays single-sample here.
  const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const rt = new THREE.RenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 2,
    depthTexture: depth,
  });

  const pixel = t.uniform(new THREE.Vector2(1, 1));
  const lens = t.uniform(new THREE.Vector4());
  const plane = t.uniform(new THREE.Vector4());
  const eyeToWorld = t.uniform(new THREE.Matrix4());
  const near = t.uniform(camera.near);
  const far = t.uniform(camera.far);

  // TSL screenUV is WebGPU top-left; the live GLSL v is bottom-up NDC uv. Keep the ray and
  // reflection maths in the live convention and convert only at texture lookups.
  const screenUV = t.screenUV;
  const clipUV = t.vec2(screenUV.x, t.float(1).sub(screenUV.y));
  const texUV = (c: N): N => t.vec2(c.x, t.float(1).sub(c.y));
  const frameAt = (c: N): N => t.texture(rt.texture, texUV(c));
  // Explicit LOD sampling is allowed inside the non-uniform loop; implicit derivatives are not.
  const frameAtLod = (c: N): N => t.texture(rt.texture, texUV(c)).level(t.float(0));
  const depthAt = (c: N): N => t.texture(rt.depthTexture, texUV(c));
  const metresAt = (c: N): N => near.mul(far).div(far.sub(depthAt(c).mul(far.sub(near))));

  let polished: ((base: N, z: N, jitter: N, lensN: N, planeN: N, eyeN: N, nearN: N, farN: N) => N) | null = null;
  if (day) {
    const P = FILM.polish;
    polished = t.Fn(([base, z, jitter, lensN, planeN, eyeN, nearN, farN]: N[]) => {
      const out = base.toVar();
      const metresIn = (c: N): N => nearN.mul(farN).div(farN.sub(depthAt(c).mul(farN.sub(nearN))));
      const hash = (p: N): N => {
        const p3 = t.fract(t.vec3(p.x, p.y, p.x).mul(0.1031));
        const q = p3.add(t.vec3(t.dot(p3, t.vec3(p3.y, p3.z, p3.x).add(33.33))));
        return t.fract(q.x.add(q.y).mul(q.z));
      };
      const noise = (p: N): N => {
        const i = t.floor(p);
        const f0 = t.fract(p);
        const f = f0.mul(f0).mul(t.float(3).sub(f0.mul(2)));
        const a = hash(i);
        const b = hash(i.add(t.vec2(1, 0)));
        const c = hash(i.add(t.vec2(0, 1)));
        const d = hash(i.add(t.vec2(1, 1)));
        return t.mix(t.mix(a, b, f.x), t.mix(c, d, f.x), f.y);
      };
      const hallWeight = (offset: N): N => {
        const edge = t.smoothstep(t.vec2(7, 8), t.vec2(12, 12), t.abs(offset.sub(t.vec2(0, 3))));
        return t.float(1).sub(edge.x).mul(t.float(1).sub(edge.y));
      };

      const ray = t.vec3(t.vec2(2).mul(clipUV).sub(1).add(lensN.zw).div(lensN.xy), -1);
      const origin = ray.mul(z);
      const height = t.dot(origin, planeN.xyz).add(planeN.w);
      const active = planeN.w.greaterThanEqual(P.minDepth)
        .and(planeN.w.lessThanEqual(P.maxDepth))
        .and(z.lessThanEqual(P.zMax))
        .and(height.abs().lessThanEqual(P.heightMax));

      const hit = t.bool(false).toVar();
      const lo = t.float(0).toVar();
      const hi = t.float(0).toVar();
      const gapOut = t.float(0).toVar();
      const uvOut = t.vec2(0).toVar();
      const travel = t.float(0).toVar();

      t.If(active, () => {
        const stone = eyeN.mul(t.vec4(origin, 1)).xz;
        const honed = hallWeight(stone.sub(t.vec2(P.centre[0], P.centre[1])));
        const rake = t.clamp(t.float(1).sub(planeN.w.div(t.length(origin))), 0, 1);
        const footprint = z.mul(pixel.y).mul(2).div(lensN.y).div(t.max(t.float(1).sub(rake), 0.08));
        const grain = noise(stone.mul(96)).sub(0.5).mul(t.float(1).sub(t.smoothstep(0.006, 0.022, footprint)));
        const base2 = base.mul(t.float(1).add(honed.mul(t.float(0.1).add(grain.mul(0.3)))));
        out.assign(base2);

        const dir = t.reflect(ray, planeN.xyz);
        const stepScale = t.min(t.float(1), z.mul(0.23));

        t.Loop({ start: t.int(0), end: t.int(P.steps), type: "int", condition: "<" }, ({ i }: N) => {
          const k = t.float(i).add(0.63).add(jitter.mul(0.47));
          const nextZ = t.float(0.034).mul(k).mul(k).add(t.float(0.076).mul(k)).mul(stepScale);
          const sampleP = origin.add(dir.mul(nextZ));
          t.If(sampleP.z.greaterThan(-0.01), () => { t.Break(); });
          const uv = t.vec2(0.5).add(lensN.xy.mul(sampleP.xy).div(sampleP.z.negate()).sub(lensN.zw).mul(0.5));
          const outside = t.any(t.lessThan(uv, t.vec2(0.002))).or(t.any(t.greaterThan(uv, t.vec2(0.998))));
          t.If(outside, () => { t.Break(); });
          const gap = sampleP.z.negate().sub(metresIn(uv));
          t.If(gap.greaterThan(0), () => {
            hit.assign(true);
            lo.assign(travel);
            hi.assign(nextZ);
            gapOut.assign(gap);
            uvOut.assign(uv);
            t.Break();
          });
          travel.assign(nextZ);
        });

        t.If(hit, () => {
          // Refine after the march rather than nesting a loop inside it.
          t.Loop({ start: t.int(0), end: t.int(P.refine), type: "int", condition: "<" }, () => {
            const mid = lo.add(hi).mul(0.5);
            const q = origin.add(dir.mul(mid));
            const at = t.vec2(0.5).add(lensN.xy.mul(q.xy).div(q.z.negate()).sub(lensN.zw).mul(0.5));
            const test = q.z.negate().sub(metresIn(at));
            t.If(test.greaterThan(0), () => {
              hi.assign(mid);
              gapOut.assign(test);
              uvOut.assign(at);
            }).Else(() => {
              lo.assign(mid);
            });
          });

          const span = hi.sub(lo).abs().mul(dir.z.abs());
          const fit = t.float(1).sub(t.smoothstep(t.float(0.035).add(span), t.float(0.19).add(span), gapOut));
          const margin = t.min(uvOut, t.vec2(1).sub(uvOut));
          const edge = t.smoothstep(0, 0.065, t.min(margin.x, margin.y));
          const smear = t.vec2(0.0019, 0.005).mul(t.float(0.45).add(t.min(hi, t.float(2))));
          const smear2 = smear.mul(t.float(1).add(honed.mul(2.8)));
          const uvS = t.vec2(uvOut.x, uvOut.y.add(jitter.sub(0.5).mul(smear2.y)));
          const plusUv = uvS.add(smear2);
          const minusUv = uvS.sub(smear2);
          const colour = frameAtLod(uvS).rgb.mul(0.5)
            .add(frameAtLod(plusUv).rgb.add(frameAtLod(minusUv).rgb).mul(0.25));
          const gloss0 = t.float(0.18).add(rake.mul(rake).mul(0.26)).mul(fit).mul(edge)
            .mul(t.float(1).sub(t.smoothstep(10, 18, z)));
          const gloss = gloss0.mul(t.float(1).sub(t.smoothstep(4, 7.3, hi.div(stepScale))));
          const light = t.dot(colour, t.vec3(0.2126, 0.7152, 0.0722));
          const grey = t.mix(colour, t.vec3(light), honed.mul(0.52));
          const gl = gloss.mul(t.float(1).sub(honed.mul(t.float(0.82).sub(t.smoothstep(0.42, 1.1, light).mul(0.19)))));
          out.assign(t.mix(base2, t.min(grey, t.vec3(0.95)), gl));
        });
      });

      return out;
    });
  }

  const glCoord = t.vec2(t.screenCoordinate.x, t.screenSize.y.sub(t.screenCoordinate.y));
  const jitter = t.fract(t.float(52.9829189).mul(t.fract(t.dot(glCoord, t.vec2(0.06711056, 0.00583715)))));
  const here = metresAt(clipUV);
  const rad = t.clamp(t.float(FILM.radius).div(here.mul(pixel.y)), FILM.radiusMin, FILM.radiusMax);
  const spread = t.float(FILM.spreadBase).add(jitter.mul(FILM.spreadVar));

  let ao = t.float(0);
  let bloom = t.vec3(0);
  let rotX = jitter.mul(1.0472).cos();
  let rotY = jitter.mul(1.0472).sin();
  for (let tap = 0; tap < FILM.taps; tap++) {
    const fi = t.float(tap);
    const p = t.vec2(rotX, rotY).mul(pixel);
    const r = rad.mul(spread).mul(t.float(FILM.tapBase).add(fi.mul(FILM.tapStep)));
    const a = here.sub(metresAt(clipUV.add(p.mul(r))));
    const b = here.sub(metresAt(clipUV.sub(p.mul(r))));
    const slope = here.mul(r).mul(pixel.y);
    const concave = t.smoothstep(
      t.float(0.004).add(slope.mul(0.3)),
      t.float(0.025).add(slope.mul(2)),
      a.add(b),
    );
    ao = ao.add(concave.mul(t.float(1).sub(t.smoothstep(0.1, 0.6, t.max(a.abs(), b.abs())))));
    const offset = p.mul(spread).mul(t.float(FILM.bloomBase).add(fi.mul(FILM.bloomStep)));
    bloom = bloom.add(t.max(t.vec3(0), frameAt(clipUV.add(offset)).rgb.sub(FILM.bloomThreshold)));
    bloom = bloom.add(t.max(t.vec3(0), frameAt(clipUV.sub(offset)).rgb.sub(FILM.bloomThreshold)));
    const nextX = rotX.mul(0.866).sub(rotY.mul(0.5));
    const nextY = rotX.mul(0.5).add(rotY.mul(0.866));
    rotX = nextX;
    rotY = nextY;
  }

  const base = frameAt(clipUV).rgb;
  const framed = polished ? polished(base, here, jitter, lens, plane, eyeToWorld, near, far) : base;
  let c = framed.mul(t.float(1).sub(ao.mul(FILM.ao)));
  c = c.add(bloom.mul(FILM.bloomStrength));
  const vig = t.mix(
    FILM.vignetteInner,
    FILM.vignetteOuter,
    t.smoothstep(FILM.vignetteFrom, FILM.vignetteTo, t.length(clipUV.sub(0.5))),
  );
  c = c.mul(vig);
  const tint = day ? FILM.dayTint : FILM.nightTint;
  c = t.pow(t.max(c, t.vec3(0)), t.vec3(FILM.pow)).mul(t.vec3(tint[0], tint[1], tint[2]));
  c = c.mul(c.mul(FILM.contrastMul).add(1)).div(c.mul(FILM.contrastAdd).add(FILM.contrastBase));

  const mat = new THREE.MeshBasicNodeMaterial();
  (mat as unknown as { colorNode: N }).colorNode = c;
  mat.depthTest = false;
  mat.depthWrite = false;
  mat.fog = false;
  mat.transparent = false;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const post = new THREE.Scene();
  post.add(quad);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  ortho.position.z = 1;

  const size = new THREE.Vector2();
  const film = ((scene: THREE.Scene, polishY?: number) => {
    renderer.getDrawingBufferSize(size);
    const width = size.x, height = size.y;
    rt.setSize(width, height);
    pixel.value.set(1 / width, 1 / height);
    near.value = camera.near;
    far.value = camera.far;
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    if (day && polished) {
      const p = camera.projectionMatrix.elements, w = camera.matrixWorld.elements;
      lens.value.set(p[0]!, p[5]!, p[8]!, p[9]!);
      plane.value.set(w[1]!, w[5]!, w[9]!, polishY === undefined ? 0 : w[13]! - polishY);
      eyeToWorld.value.copy(camera.matrixWorld);
    }
    renderer.setRenderTarget(null);
    renderer.render(post, ortho);
  }) as NativeFilm;
  // The landing owns a paused renderer. Compile with the same colour and depth
  // formats as the first walk frame so the GPU can build pipelines between train frames.
  film.prepare = async scene => {
    renderer.getDrawingBufferSize(size);
    rt.setSize(size.x, size.y);
    renderer.setRenderTarget(rt);
    try {
      await renderer.compileAsync(scene, camera);
    } finally {
      renderer.setRenderTarget(null);
    }
    await renderer.compileAsync(post, ortho);
  };
  film.dispose = () => {
    rt.dispose();
    quad.geometry.dispose();
    mat.dispose();
  };
  return film;
}
