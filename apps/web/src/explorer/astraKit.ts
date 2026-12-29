// Shared pieces of the Astra area dressers (#2204): reading the Shinjuku level batches, the rally's
// timber soffit, cased luminaires, honed-floor mirror, ivory cladding twin and a world-space port of
// the rally's indoor finish (stations/shared/yamanote/kit.ts finishMaterial). Look only.
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { astraNoiseGLSL, astraSteelGLSL } from "./astraSkin.ts";

export const ROW_PITCH = 3.6, FIXTURE_PITCH = 4, HOUSING_LENGTH = 3.8, LAMP_LENGTH = 3.7;

type Tri = { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3 };

/**
 * World matrix of what a level mesh actually draws. Level meshes are single-instance batches
 * (build.ts installTightCulling); a portal cut zeros that instance and draws a child copy instead.
 */
export function drawnMatrix(mesh: THREE.Mesh): THREE.Matrix4 | null {
  mesh.updateWorldMatrix(true, false);
  if (!(mesh instanceof THREE.InstancedMesh)) return mesh.matrixWorld;
  if (!mesh.userData.tightCulling) return null;
  const instance = new THREE.Matrix4();
  mesh.getMatrixAt(0, instance);
  return Math.abs(instance.determinant()) < 1e-9 ? null : instance.premultiply(mesh.matrixWorld);
}

/** Level meshes under `level` by Shinjuku material name (tight-culling batches and plain meshes only). */
export function levelMeshes(level: THREE.Object3D) {
  const floors: THREE.Mesh[] = [], ceilings: THREE.Mesh[] = [], walls: THREE.Mesh[] = [];
  level.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || (o instanceof THREE.InstancedMesh && !o.userData.tightCulling)) return;
    const name = [o.material].flat()[0]?.name ?? "";
    if (name === "mat.ceiling") ceilings.push(o);
    else if (name.startsWith("mat.floor")) floors.push(o);
    else if (name === "mat.wall") walls.push(o);
  });
  return { floors, ceilings, walls };
}

/** World bounds of what the meshes draw. */
export function drawnBox(meshes: THREE.Mesh[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const mesh of meshes) {
    const world = drawnMatrix(mesh);
    if (!world) continue;
    mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(world));
  }
  return box;
}

/** Down-facing ceiling triangles in the band, bucketed on a 2 m grid for point lookups. */
export function ceilingIndex(meshes: THREE.Mesh[], low: number, high: number) {
  const cell = 2, buckets = new Map<string, Tri[]>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const mesh of meshes) {
    const world = drawnMatrix(mesh);
    if (!world) continue;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const [i0, i1, i2] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      a.fromBufferAttribute(pos, i0).applyMatrix4(world);
      b.fromBufferAttribute(pos, i1).applyMatrix4(world);
      c.fromBufferAttribute(pos, i2).applyMatrix4(world);
      const y = (a.y + b.y + c.y) / 3;
      if (y < low || y > high) continue;
      n.subVectors(b, a).cross(c.clone().sub(a));
      // A level ceiling within ~3°: its winding may face either way, so test the plane, not the side.
      if (Math.abs(n.y) < 0.998 * n.length()) continue;
      const tri = { a: a.clone(), b: b.clone(), c: c.clone() };
      const x0 = Math.floor(Math.min(a.x, b.x, c.x) / cell), x1 = Math.floor(Math.max(a.x, b.x, c.x) / cell);
      const z0 = Math.floor(Math.min(a.z, b.z, c.z) / cell), z1 = Math.floor(Math.max(a.z, b.z, c.z) / cell);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const key = `${x},${z}`;
        (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(tri);
      }
    }
  }
  /** Ceiling height over (x, z), or null where the hall has no level ceiling. */
  return (x: number, z: number): number | null => {
    for (const { a, b, c } of buckets.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []) {
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
      const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      return u * a.y + v * b.y + (1 - u - v) * c.y;
    }
    return null;
  };
}

/** One old ceiling strip: world centre, horizontal direction (unit, xz) and length. */
export interface CeilingStrip { index: number; center: THREE.Vector3; dir: THREE.Vector2; length: number }

/** Old horizontal strips (linear-light:underground) that hang under the given level ceiling. */
export function stripsUnder(strips: THREE.InstancedMesh, ceilingAt: (x: number, z: number) => number | null): CeilingStrip[] {
  const out: CeilingStrip[] = [];
  const m = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), dir = new THREE.Vector3();
  strips.updateWorldMatrix(true, false);
  for (let i = 0; i < strips.count; i++) {
    strips.getMatrixAt(i, m);
    if (Math.abs(m.determinant()) < 1e-12) continue;
    m.premultiply(strips.matrixWorld).decompose(pos, q, s);
    dir.set(0, 0, 1).applyQuaternion(q);
    const height = ceilingAt(pos.x, pos.z);
    if (Math.abs(dir.y) > 0.05 || height === null || Math.abs(height - pos.y) > 0.25) continue;
    out.push({ index: i, center: pos.clone(), dir: new THREE.Vector2(dir.x, dir.z).normalize(), length: s.z });
  }
  return out;
}

/** Per-cell hall axis and luminaire row offset for levels whose halls run in several directions. */
export interface AxisField { texture: THREE.DataTexture; box: THREE.Vector4; family(x: number, z: number): number; families: Array<{ axis: THREE.Vector2; rowOffset: number }> }

/**
 * Group the old strips into families (same direction within 6°, same row line within .4 m), then give
 * every 0.5 m cell of the level the family of its nearest strip. Strips run along the walk edges, so
 * each corridor keeps its own axis with a luminaire row on its centre line.
 */
export function axisField(strips: CeilingStrip[], box: THREE.Box3): AxisField | null {
  if (!strips.length) return null;
  const wrap = (a: number, period: number) => ((a % period) + period) % period;
  const near = (a: number, b: number, period: number, tol: number) => { const d = wrap(a - b, period); return Math.min(d, period - d) < tol; };
  // Direction groups by length-weighted doubled angle.
  const groups: Array<{ sx: number; sz: number; members: CeilingStrip[] }> = [];
  for (const s of [...strips].sort((a, b) => b.length - a.length)) {
    const theta = wrap(Math.atan2(s.dir.y, s.dir.x), Math.PI);
    const g = groups.find((g) => near(Math.atan2(g.sz, g.sx) / 2, theta, Math.PI, 6 * Math.PI / 180));
    const angle = 2 * theta;
    if (g) { g.sx += Math.cos(angle) * s.length; g.sz += Math.sin(angle) * s.length; g.members.push(s); }
    else groups.push({ sx: Math.cos(angle) * s.length, sz: Math.sin(angle) * s.length, members: [s] });
  }
  const families: AxisField["families"] = [];
  const familyOf = new Map<CeilingStrip, number>();
  // Short diagonal edges across a hall would tilt its ceiling: only directions that carry a real share
  // of the level's strips define halls; the cells near the others follow the nearest kept hall.
  const total = strips.reduce((sum, s) => sum + s.length, 0);
  const length = (g: (typeof groups)[number]) => g.members.reduce((sum, s) => sum + s.length, 0);
  const kept = groups.sort((a, b) => length(b) - length(a)).filter((g, i) => i === 0 || (length(g) >= 6 && length(g) >= 0.1 * total));
  for (const g of kept) {
    // Quantised to what the shader reads back (8 bits over 180°), so fixtures and lit rows line up.
    const theta = Math.round(wrap(Math.atan2(g.sz, g.sx) / 2, Math.PI) / Math.PI * 255) % 255 / 255 * Math.PI;
    const axis = new THREE.Vector2(Math.cos(theta), Math.sin(theta));
    for (const s of g.members) {
      const offset = wrap(s.center.x * -axis.y + s.center.z * axis.x, ROW_PITCH);
      let f = families.findIndex((fam) => fam.axis.equals(axis) && near(fam.rowOffset, offset, ROW_PITCH, 0.4));
      if (f < 0) f = families.push({ axis, rowOffset: offset }) - 1;
      familyOf.set(s, f);
    }
  }
  const cell = 0.5, x0 = box.min.x - 2, z0 = box.min.z - 2;
  const w = Math.ceil((box.max.x + 2 - x0) / cell), h = Math.ceil((box.max.z + 2 - z0) / cell);
  const data = new Uint8Array(w * h * 4), owner = new Int16Array(w * h);
  const segs = strips.filter((s) => familyOf.has(s)).map((s) => ({ ax: s.center.x - s.dir.x * s.length / 2, az: s.center.z - s.dir.y * s.length / 2,
    dx: s.dir.x * s.length, dz: s.dir.y * s.length, f: familyOf.get(s)! }));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
    let best = Infinity, f = 0;
    for (const s of segs) {
      const t = THREE.MathUtils.clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / (s.dx * s.dx + s.dz * s.dz || 1), 0, 1);
      const ex = s.ax + s.dx * t - x, ez = s.az + s.dz * t - z, d = ex * ex + ez * ez;
      if (d < best) { best = d; f = s.f; }
    }
    const fam = families[f]!, k = j * w + i;
    owner[k] = f;
    data[k * 4] = Math.round(wrap(Math.atan2(fam.axis.y, fam.axis.x), Math.PI) / Math.PI * 255) % 255;
    data[k * 4 + 1] = Math.round(fam.rowOffset / ROW_PITCH * 255) % 255;
    data[k * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, w, h);
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  for (const fam of families) fam.rowOffset = Math.round(fam.rowOffset / ROW_PITCH * 255) % 255 / 255 * ROW_PITCH;
  return {
    texture, box: new THREE.Vector4(x0, z0, w * cell, h * cell), families,
    family(x, z) {
      const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
      return i < 0 || j < 0 || i >= w || j >= h ? -1 : owner[j * w + i]!;
    },
  };
}

/** Plan-view fade for overlays cut to a hall: 1 inside the rectangle along `axis`, 0 at its edge (`width` metres). */
export interface PlanFade { axis: THREE.Vector2; along: [number, number]; across: [number, number]; width: number }

/** GLSL `float astraFade(vec2 p)` for a PlanFade, with its uniforms (`planFadeUniforms`). */
export function planFadeGLSL(fade: PlanFade) {
  return /* glsl */ `
  uniform vec4 astraFadeRect;
  uniform vec2 astraFadeAxis;
  float astraFade(vec2 p){
    vec2 h = vec2(dot(p, astraFadeAxis), dot(p, vec2(-astraFadeAxis.y, astraFadeAxis.x)));
    vec2 d = min(h-astraFadeRect.xy, astraFadeRect.zw-h);
    return smoothstep(0., ${fade.width.toFixed(3)}, min(d.x, d.y));
  }`;
}
export function planFadeUniforms(fade: PlanFade) {
  return { astraFadeRect: { value: new THREE.Vector4(fade.along[0], fade.across[0], fade.along[1], fade.across[1]) }, astraFadeAxis: { value: fade.axis } };
}
const glslColor = (c: THREE.ColorRepresentation) => { const v = new THREE.Color(c); return `vec3(${v.r.toFixed(3)},${v.g.toFixed(3)},${v.b.toFixed(3)})`; };

/**
 * The rally canopy's warm timber boards with dark battens every .402 m along `axis`; light falls off
 * between the luminaire rows. Inclined soffits (stair and escalator shafts) take the rally stair
 * soffit instead: grey slate with battens running down the slope. `finish: "panel"` gives an off-white
 * 0.6 m panel ceiling instead of the timber; `color` replaces the board or panel colour (linear); `fade`
 * makes it a transparent overlay that fades out at a hall edge. `cut` adds one plan rectangle (uniforms `cutFrame`:
 * centre x,z and unit axis; `cutHalf`: half extents along and across) inside which nothing is drawn; zero extents close it.
 */
export function soffitMaterial(axis: THREE.Vector2, rowOffset: number, name = "astra-b1-soffit",
  opts: { field?: AxisField; metro?: boolean; finish?: "timber" | "panel"; color?: THREE.ColorRepresentation; fade?: PlanFade; cut?: boolean } = {}) {
  const { field, metro, fade, cut } = opts;
  const panel = opts.finish === "panel";
  return new THREE.ShaderMaterial({
    name,
    uniforms: {
      axis: { value: axis }, rowOffset: { value: rowOffset },
      ...(field ? { axisField: { value: field.texture }, fieldBox: { value: field.box } } : {}),
      ...(fade ? planFadeUniforms(fade) : {}),
      ...(cut ? { cutFrame: { value: new THREE.Vector4(0, 0, 1, 0) }, cutHalf: { value: new THREE.Vector2() } } : {}),
    },
    defines: { ...(cut ? { CUT: "" } : {}), ...(field ? { AXIS_FIELD: "" } : {}), ...(metro ? { METRO: "" } : {}), ...(panel ? { PANEL: "" } : {}) },
    side: THREE.DoubleSide,
    ...(fade ? { transparent: true, depthWrite: false } : {}),
    vertexShader: /* glsl */ `
      varying vec3 world, n;
      void main(){
        vec4 local = vec4(position,1.);
        vec3 nrm = normal;
        #ifdef USE_INSTANCING
          local = instanceMatrix*local;
          nrm = mat3(instanceMatrix)*nrm;
        #endif
        vec4 wp = modelMatrix*local;
        world = wp.xyz;
        n = normalize(mat3(modelMatrix)*nrm);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world, n;
      uniform vec2 axis;
      uniform float rowOffset;
      #ifdef AXIS_FIELD
        uniform sampler2D axisField;
        uniform vec4 fieldBox;
      #endif
      #ifdef CUT
        uniform vec4 cutFrame;
        uniform vec2 cutHalf;
      #endif
      ${astraNoiseGLSL}${fade ? planFadeGLSL(fade) : ""}
      void main(){
        #ifdef CUT
          vec2 cq = world.xz-cutFrame.xy;
          if (abs(dot(cq, cutFrame.zw)) < cutHalf.x && abs(dot(cq, vec2(-cutFrame.w, cutFrame.z))) < cutHalf.y) discard;
        #endif
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        vec2 p = world.xz;
        vec2 ax = axis;
        float ro = rowOffset;
        #ifdef AXIS_FIELD
          // Each hall of the level keeps its own axis and luminaire rows (nearest old strip, baked per cell).
          vec4 fv = texture2D(axisField, (p-fieldBox.xy)/fieldBox.zw);
          float th = fv.r*3.14159265;
          ax = vec2(cos(th), sin(th));
          ro = fv.g*${ROW_PITCH.toFixed(2)};
        #endif
        float along = dot(p, ax), across = dot(p, vec2(-ax.y, ax.x));
        float w = fwidth(across);
        float grain = noise(vec2(along*1.3, across*23.))*.2+noise(vec2(along*9., across*61.))*.08;
        #ifdef METRO
          // Rally Metro ceiling (metro.ts metro()): grey slab, dark battens along the platform every
          // .84 m, steel-cased cross strips every 1.99 m with a cool diffuser.
          float d = abs(fract(across/.84)-.5)*.84;
          float batten = 1.-smoothstep(.033-w, .033+w, d);
          vec3 c = vec3(.3,.37,.38)*(.84+.5*grain);
          c = mix(c, vec3(.045,.055,.06), batten*.85);
          float wa = fwidth(along);
          float cd = abs(fract(along/1.99)-.5)*1.99;
          float casing = 1.-smoothstep(.19-wa, .19+wa, cd);
          float lamp = 1.-smoothstep(.113-wa, .113+wa, cd);
          float rowLit = .62+.5*exp(-cd*1.1);
          c *= rowLit;
          c = mix(c, vec3(.42,.47,.48), casing);
          c = mix(c, vec3(1.55,1.72,1.85), lamp);
          float lit = 1.;${panel ? /* glsl */ `
        #elif defined(PANEL)
          // Off-white system ceiling: 0.6 m panels with fine seams, lifted gently under each luminaire row.
          vec2 g = vec2(along, across)/.6;
          vec2 gd = abs(fract(g)-.5)*.6, gw = fwidth(g)*.6;
          float seam = max(1.-smoothstep(.004, .004+gw.x*1.5, .3-gd.x), 1.-smoothstep(.004, .004+gw.y*1.5, .3-gd.y));
          // Each panel's edge is eased: a faint lit lip beside the seam, and a fine perforation-like stipple that
          // averages out once it is smaller than a pixel, so the panels read as metal, not paper.
          float ease = max(smoothstep(.004, .006+gw.x, .3-gd.x)*(1.-smoothstep(.009, .013+gw.x, .3-gd.x)),
            smoothstep(.004, .006+gw.y, .3-gd.y)*(1.-smoothstep(.009, .013+gw.y, .3-gd.y)))*min(1., .006/max(gw.x, gw.y));
          vec2 sq = p*300.;
          float stipple = mix(hash(floor(sq)), .5, smoothstep(.4, 1.2, length(fwidth(sq))));
          vec3 c = ${opts.color !== undefined ? glslColor(opts.color) : "vec3(.6,.588,.556)"}*(.97+.05*hash(floor(g))+.03*noise(p*.8)+.03*(stipple-.5))*(1.-.22*seam)*(1.+.06*ease);
          float row = abs(mod(across-ro+${(ROW_PITCH / 2).toFixed(2)}, ${ROW_PITCH.toFixed(2)})-${(ROW_PITCH / 2).toFixed(2)});
          // A broad lift under each row plus a tight, soft halo where the panels meet the cased fixture.
          float lit = .50+.44*exp(-row*row*.95)+.20*exp(-row*row*16.);
          // Recessed carriers between luminaire rows. The thin metal return catches the warm diffuser.
          float recess = 1.-smoothstep(.026-w*.5,.026+w*.5+.0001,1.8-row);
          float rim = 1.-smoothstep(.009,.01+w,abs(1.8-row-.033));
          c *= mix(vec3(.74,.82,.9),vec3(1.,.96,.89),exp(-row*row));
          c = mix(c,vec3(.067,.072,.072),recess*min(1.,.055/max(w,.001)));
          c += vec3(.18,.155,.115)*rim*min(1.,.018/max(w,.001));` : ""}
        #else
          // Rally canopy: warm timber boards with thin dark battens every .402 m along the hall.
          float d = abs(fract(across/.402)-.5)*.402;
          float batten = 1.-smoothstep(.022-w, .022+w, d);
          float board = .9+.12*noise(vec2(floor(across/.402)*7.1, floor(along/2.4)));
          vec3 wood = ${opts.color !== undefined && !panel ? glslColor(opts.color) : "vec3(.307,.212,.133)"}*(.78+grain)*board;
          vec3 c = mix(wood, vec3(.07,.04,.025), batten*.9);
          // Light falls off between the luminaire rows; the sides of drops and fascias stay in shade.
          float row = abs(mod(across-ro+${(ROW_PITCH / 2).toFixed(2)}, ${ROW_PITCH.toFixed(2)})-${(ROW_PITCH / 2).toFixed(2)});
          float lit = .5+.75*exp(-row*1.25);
        #endif
        float soffit = smoothstep(.82,.95,abs(N.y));
        float level = smoothstep(.975,.992,abs(N.y));
        // Rally stair soffit (concourse.ts stairs()): grey slate, battens every .383 m down the slope.
        vec2 fall = normalize(N.xz+vec2(1e-5));
        float slopeAcross = dot(p, vec2(-fall.y, fall.x)), slopeAlong = dot(p, fall);
        float sw = fwidth(slopeAcross);
        float sd = abs(fract(slopeAcross/.383)-.5)*.383;
        float slat = 1.-smoothstep(.025-sw, .025+sw, sd);
        vec3 slate = vec3(.102,.13,.137)*(.86+.2*noise(vec2(slopeAlong*.7, slopeAcross*3.)));
        slate = mix(slate, vec3(.04,.05,.052), slat*.85);
        c = mix(slate, c*lit, level);
        c = mix(vec3(.085,.068,.052)*(.85+grain), c, soffit);
        float dist = distance(world, cameraPosition);
        c = mix(c, vec3(.26,.256,.247), smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(c, ${fade ? "astraFade(p)" : "1."});
        #include <colorspace_fragment>
      }`,
  });
}

/** Cased luminaires (rally canopy fixture: satin alloy housing, warm diffuser with a softer rim, steel lip), one draw. */
export function luminaires(spots: THREE.Matrix4[], name = "astra-b1") {
  const housing = new THREE.BoxGeometry(0.294, 0.113, HOUSING_LENGTH).translate(0, -0.0565, 0);
  const lamp = new THREE.BoxGeometry(0.227, 0.03, LAMP_LENGTH).translate(0, -0.128, 0);
  const lip = new THREE.BoxGeometry(0.31, 0.018, HOUSING_LENGTH + 0.02).translate(0, -0.11, 0);
  // Per-vertex shading, no extra geometry: side faces run from `top` (in the ceiling's contact shade) to `bottom`
  // (lit by the diffuser's bounce), up and down faces take `top`/`face`, so the case reads as satin metal, not a black rim.
  const paint = (geo: THREE.BufferGeometry, top: THREE.Color, bottom: THREE.Color, face: THREE.Color) => {
    const pos = geo.attributes.position!, nrm = geo.attributes.normal!;
    geo.computeBoundingBox();
    const y0 = geo.boundingBox!.min.y, y1 = geo.boundingBox!.max.y, c = new THREE.Color();
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const ny = nrm.getY(i);
      if (ny < -0.5) c.copy(face);
      else if (ny > 0.5) c.copy(top);
      else c.copy(top).lerp(bottom, (y1 - pos.getY(i)) / Math.max(y1 - y0, 1e-6));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geo;
  };
  const satin = new THREE.Color(0xb4b8b6), steel = new THREE.Color(0xd4d8d6), warm = new THREE.Color(0xffe7be);
  const merged = [paint(housing, satin.clone().multiplyScalar(0.08), satin.clone().multiplyScalar(0.21), satin.clone().multiplyScalar(0.2)),
    paint(lip, steel.clone().multiplyScalar(0.22), steel.clone().multiplyScalar(0.34), steel.clone().multiplyScalar(0.42)),
    // The diffuser's sides glow less than its face: a soft rim instead of a hard bright box.
    paint(lamp, warm.clone().multiplyScalar(1.25), warm.clone().multiplyScalar(1.6), warm.clone().multiplyScalar(2.3))];
  const geometry = new THREE.BufferGeometry();
  const parts = merged.map((g) => g.toNonIndexed());
  const count = parts.reduce((sum, g) => sum + g.attributes.position!.count, 0);
  for (const attr of ["position", "normal", "color"] as const) {
    const out = new Float32Array(count * 3);
    let at = 0;
    for (const g of parts) { out.set(g.attributes[attr]!.array as Float32Array, at); at += g.attributes[attr]!.array.length; }
    geometry.setAttribute(attr, new THREE.BufferAttribute(out, 3));
  }
  for (const g of [...merged, ...parts]) g.dispose();
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, name: `${name}-luminaire` }), spots.length);
  spots.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.name = `${name}-luminaires`;
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * Luminaire grid over a hall: rows every 3.6 m across `axis`, 4 m pitch along it; only fixtures that
 * sit fully under one level ceiling (and pass `keep`) are placed.
 */
export function luminaireGrid(box: THREE.Box3, axis: THREE.Vector2, ceilingAt: (x: number, z: number) => number | null,
  keep: (x: number, z: number) => boolean = () => true, rowOffset = 0, alongOffset = 0) {
  const cross = new THREE.Vector2(-axis.y, axis.x);
  const corners = [new THREE.Vector2(box.min.x, box.min.z), new THREE.Vector2(box.max.x, box.max.z),
    new THREE.Vector2(box.min.x, box.max.z), new THREE.Vector2(box.max.x, box.min.z)];
  const alongs = corners.map((c) => c.dot(axis)), acrosses = corners.map((c) => c.dot(cross));
  const spots: THREE.Matrix4[] = [];
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(axis.x, 0, axis.y));
  for (let r = Math.ceil((Math.min(...acrosses) - rowOffset) / ROW_PITCH); r * ROW_PITCH + rowOffset <= Math.max(...acrosses); r++) {
    for (let k = Math.ceil((Math.min(...alongs) - alongOffset) / FIXTURE_PITCH); k * FIXTURE_PITCH + alongOffset <= Math.max(...alongs); k++) {
      const u = k * FIXTURE_PITCH + alongOffset, v = r * ROW_PITCH + rowOffset;
      const heights: number[] = [];
      for (const t of [-0.5, -0.25, 0, 0.25, 0.5]) for (const side of [-0.16, 0.16]) {
        const x = axis.x * (u + t * HOUSING_LENGTH) + cross.x * (v + side), z = axis.y * (u + t * HOUSING_LENGTH) + cross.y * (v + side);
        const h = ceilingAt(x, z);
        if (h === null) break;
        heights.push(h);
      }
      if (heights.length < 10 || Math.max(...heights) - Math.min(...heights) > 0.03) continue;
      const x = axis.x * u + cross.x * v, z = axis.y * u + cross.y * v;
      if (!keep(x, z)) continue;
      const center = new THREE.Vector3(x, Math.min(...heights) - 0.004, z);
      spots.push(new THREE.Matrix4().compose(center, turn, new THREE.Vector3(1, 1, 1)));
    }
  }
  return spots;
}

/**
 * The rally's indoor mirror: a blurred, fresnel-weighted reflection blended over the existing floor.
 * `strength` scales the reflection and the darkening it brings; `fade` fades both out at a hall edge.
 */
export function mirrorFloor(floors: THREE.Mesh[], floorY: number, name = "astra-b1-mirror",
  opts: { strength?: number; fade?: PlanFade; neutral?: number; blur?: number; silhouettes?: boolean } = {}) {
  const { fade, neutral, blur } = opts;
  // `blur` widens the smear (1 = default footprint); `neutral` (0–1) takes the reflection toward grey, so warm lamps leave no tint.
  const tap = (step: string) => blur === undefined ? step : (Number(step) * blur).toFixed(4).replace(/^0/, "");
  const scaled = opts.strength !== undefined || !!fade;
  // The reflection's local strength: the eye-level uniform, times the options when given.
  const S = scaled ? "mirrorStrength" : "strength";
  const positions: number[] = [];
  const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const mesh of floors) {
    const world = drawnMatrix(mesh);
    if (!world) continue;
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    // Only the walking surface at the level datum: slab undersides and edges would stack the blend.
    // Local plane z = 0 with +z up after the -90° turn: world (x, z) → local (x, -z).
    for (let i = 0; i + 2 < pos.count; i += 3) {
      tri.forEach((v, k) => v.fromBufferAttribute(pos, i + k).applyMatrix4(world));
      if (tri.some((v) => Math.abs(v.y - floorY) > 0.02)) continue;
      for (const v of tri) positions.push(v.x, -v.z, 0);
    }
    if (geo !== mesh.geometry) geo.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const shader = {
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() }, strength: { value: 1 }, ...(fade ? planFadeUniforms(fade) : {}) },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vMirror;
      varying vec3 world;
      void main(){
        world = (modelMatrix*vec4(position,1.)).xyz;
        vMirror = textureMatrix*vec4(position,1.);
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float strength;
      varying vec4 vMirror;
      varying vec3 world;
      ${astraNoiseGLSL}${fade ? planFadeGLSL(fade) : ""}
      void main(){
        vec2 p = world.xz;${scaled ? `\n        float mirrorStrength = strength${opts.strength !== undefined ? `*${opts.strength.toFixed(3)}` : ""}${fade ? "*astraFade(p)" : ""};` : ""}
        vec3 V = normalize(cameraPosition-world);
        float fres = pow(1.-abs(V.y),3.);
        float mottling = noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        vec2 uv = vMirror.xy/vMirror.w;
        uv += (vec2(noise(p*62.),noise(p*37.))-.5)*.011;
        // Honed stone, not a wet mirror: a wide vertical smear and a little sideways spread.
        vec3 r = vec3(0.);
        for (int i=-3;i<=3;i++) for (int j=-1;j<=1;j++)
          r += texture2D(tDiffuse, uv+vec2(float(j)*${tap(".0035")}, float(i)*${tap(".0055")})).rgb/21.;${neutral === undefined ? "" : `
        r = mix(r, vec3(dot(r, vec3(.2126,.7152,.0722))), ${neutral.toFixed(3)});`}
        float f = (.09+.3*fres)*(.8+.4*mottling)*${S};
        // Honed stone picks up lamps and pale walls. Under a dark board or batten the lowered stone got no
        // reflection back and printed a dark stain (the platform blotch under the departures board), so both
        // the reflection and the lowering follow how bright the reflected view is.
        float lit = smoothstep(.04, .5, dot(r, vec3(.299,.587,.114)));
        ${opts.silhouettes ? `// At the B1 gates pick up dark coats against the bright wall too.
        // Only a short grazing reflection. Don't lower the stone under dark objects.
        f *= mix(.42+.35*fres,1.,lit);` : "f *= lit;"}
        // Blend: floor*alpha + rgb. The old stone sits a stop lower, like the rally's indoor tile,
        // then takes the blurred mirror plus the rally's highlight lift on bright lamps.
        float keep = mix(1., .7*(.92+.16*mottling), ${S}*lit);
        vec3 hi = max(r-.8, 0.)*.06*${S};
        gl_FragColor = vec4(r*f+hi, keep*(1.-f));
      }`,
  };
  const mirror = new Reflector(geometry, { textureWidth: 768, textureHeight: 512, multisample: 0, shader });
  const material = mirror.material as THREE.ShaderMaterial;
  // result = reflection + floor * alpha (the shader premultiplies; alpha also darkens the stone).
  // Slab winding follows the station frame, so the overlay draws both faces of its single plane.
  Object.assign(material, { side: THREE.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  mirror.name = name;
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = floorY + 0.003;
  mirror.renderOrder = 1;
  return mirror;
}

/** Reflect only while the main camera's eye is between `low` and `high`, like the rally's current-floor mirror. */
export function eyeLevelMirror(mirror: Reflector, camera: THREE.Camera, low: number, high: number) {
  const draw = mirror.onBeforeRender;
  const strength = (mirror.material as THREE.ShaderMaterial).uniforms.strength!;
  mirror.onBeforeRender = function (renderer, scene, eye, geometry, material, group) {
    const on = eye === camera && eye.position.y > low && eye.position.y < high;
    strength.value = on ? 1 : 0;
    if (on) draw.call(this, renderer, scene, eye, geometry, material, group);
  };
  return mirror;
}

/**
 * Find the free-standing columns among a level's merged wall panels (closed loops of vertical faces that
 * fit in a 2.2 m square) and flag their vertices with an `astraPier` attribute, so the cladding twin can
 * give them the rally pier finish. `astraPierEdge` carries each pier vertex's plan distance from its face's
 * first end and that face's width (metres), so the twin can find the arrises for corner guards; a vertex two
 * faces share gets width 0 (no guard). Every wall geometry gets both attributes (zero off the piers), so a
 * pier twin never reads a stale default. Returns the number of columns and a function that removes them.
 */
export function markPiers(walls: THREE.Mesh[]): { piers: number; unmark(): void } {
  const marked: THREE.BufferGeometry[] = [];
  let piers = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (const mesh of walls) {
    const world = drawnMatrix(mesh);
    const geometry = mesh.geometry;
    if (!world || geometry.getAttribute("astraPier")) continue;
    const pos = geometry.attributes.position as THREE.BufferAttribute, index = geometry.index;
    const count = index ? index.count : pos.count;
    const key = (x: number, z: number) => `${Math.round(x * 20)},${Math.round(z * 20)}`;
    const parent = new Map<string, string>();
    const find = (k: string): string => { let r = k; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(k, r); return r; };
    const add = (k: string) => { if (!parent.has(k)) parent.set(k, k); };
    const faces: Array<{ tri: number; p: string; q: string; x0: number; x1: number; z0: number; z1: number; ax: number; az: number; plane: string; t0: number; t1: number }> = [];
    for (let i = 0; i < count; i += 3) {
      const [i0, i1, i2] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      a.fromBufferAttribute(pos, i0).applyMatrix4(world);
      b.fromBufferAttribute(pos, i1).applyMatrix4(world);
      c.fromBufferAttribute(pos, i2).applyMatrix4(world);
      n.subVectors(b, a).cross(e.subVectors(c, a));
      if (n.lengthSq() < 1e-12 || Math.abs(n.y) > 0.1 * n.length()) continue;
      // The face's plan segment: its two extreme points along the panel's horizontal direction.
      const pts = [a, b, c].map((v) => ({ v, t: -v.x * n.z + v.z * n.x })).sort((u, w) => u.t - w.t);
      const p = pts[0]!.v, q = pts[2]!.v;
      if (Math.hypot(q.x - p.x, q.z - p.z) < 0.02) continue;
      const kp = key(p.x, p.z), kq = key(q.x, q.z);
      add(kp); add(kq);
      parent.set(find(kp), find(kq));
      // The face's plane, whichever way it is wound: a unit direction along it and its plan offset.
      const len = Math.hypot(n.x, n.z), flip = n.x < -1e-9 || (Math.abs(n.x) <= 1e-9 && n.z < 0) ? -1 : 1;
      const nx = n.x / len * flip, nz = n.z / len * flip, ax = -nz, az = nx;
      const plane = `${Math.round(Math.atan2(nz, nx) * 180 / Math.PI)}|${Math.round((p.x * nx + p.z * nz) * 50)}`;
      const tp = p.x * ax + p.z * az, tq = q.x * ax + q.z * az;
      faces.push({ tri: i, p: kp, q: kq, x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), z0: Math.min(p.z, q.z), z1: Math.max(p.z, q.z),
        ax, az, plane, t0: Math.min(tp, tq), t1: Math.max(tp, tq) });
    }
    const loops = new Map<string, { x0: number; x1: number; z0: number; z1: number; ends: Map<string, Set<string>>; faces: typeof faces }>();
    for (const f of faces) {
      const r = find(f.p);
      const loop = loops.get(r) ?? loops.set(r, { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, ends: new Map(), faces: [] }).get(r)!;
      loop.x0 = Math.min(loop.x0, f.x0); loop.x1 = Math.max(loop.x1, f.x1); loop.z0 = Math.min(loop.z0, f.z0); loop.z1 = Math.max(loop.z1, f.z1);
      loop.faces.push(f);
      // Panels split into height bands repeat their segment; count distinct neighbours per corner.
      (loop.ends.get(f.p) ?? loop.ends.set(f.p, new Set()).get(f.p)!).add(f.q);
      (loop.ends.get(f.q) ?? loop.ends.set(f.q, new Set()).get(f.q)!).add(f.p);
    }
    const flag = new Float32Array(pos.count), edge = new Float32Array(pos.count * 2), shared = new Uint8Array(pos.count);
    const owner = new Int32Array(pos.count).fill(-1);
    let any = false;
    for (const loop of loops.values()) {
      const size = Math.max(loop.x1 - loop.x0, loop.z1 - loop.z0);
      // Closed: every corner joins two sides (an open wall run has two ends with a single neighbour).
      const open = [...loop.ends.values()].some((s) => s.size < 2);
      if (open || size > 2.2 || size < 0.25 || loop.ends.size < 3) continue;
      piers++;
      any = true;
      // Each face's full width: its triangles (height bands, earcut slivers) pooled per plane.
      const span = new Map<string, [number, number]>();
      for (const f of loop.faces) {
        const s = span.get(f.plane);
        span.set(f.plane, s ? [Math.min(s[0], f.t0), Math.max(s[1], f.t1)] : [f.t0, f.t1]);
      }
      const planes = [...span.keys()];
      for (const f of loop.faces) {
        const [t0, t1] = span.get(f.plane)!, id = planes.indexOf(f.plane) + piers * 4096;
        for (let k = 0; k < 3; k++) {
          const v = index ? index.getX(f.tri + k) : f.tri + k;
          flag[v] = 1;
          if (owner[v] !== -1 && owner[v] !== id) { shared[v] = 1; continue; }
          owner[v] = id;
          a.fromBufferAttribute(pos, v).applyMatrix4(world);
          edge[v * 2] = THREE.MathUtils.clamp(a.x * f.ax + a.z * f.az - t0, 0, t1 - t0);
          edge[v * 2 + 1] = t1 - t0;
        }
      }
    }
    for (let v = 0; v < pos.count; v++) if (shared[v]) edge[v * 2] = edge[v * 2 + 1] = 0;
    if (!any && !faces.length) continue;
    geometry.setAttribute("astraPier", new THREE.BufferAttribute(flag, 1));
    geometry.setAttribute("astraPierEdge", new THREE.BufferAttribute(edge, 2));
    marked.push(geometry);
  }
  return { piers, unmark: () => { for (const g of marked) { g.deleteAttribute("astraPier"); g.deleteAttribute("astraPierEdge"); } } };
}

export interface CladdingBands {
  /**
   * World height of the walking surface the skirt stands on, or "uv" to measure from the panel's own
   * walking-surface datum (build.ts cladWallGeometry writes v = (height − datum) / 3.2), so skirts and
   * bands follow ramps and shaft inclines.
   */
  floorY: number | "uv";
  /** Multiplied into the panel colour (rally ivory 0xd9d4c6). */
  tint: number;
  /** Dark skirt height above the floor (m), or null for none. */
  skirt: number | null;
  /** Line-colour bands: [bottom, top] above the floor and colour (linear-space mix). */
  bands?: Array<[number, number, number]>;
  /**
   * Accent colour for faces flagged by markPiers: they take the rally pier (concourse.ts canopy()):
   * 0.41 m alloy skirt, gold line at 2.03 m and a slim accent band from 2.09 to 2.24 m.
   */
  pierAccent?: number;
  /**
   * Built panel detail, for Shinjuku cladding whose uv carries metres along the wall plane (build.ts: u = s / 2.4):
   * 5 mm shadow-gap joints with edge returns on the station's own enamel module (underground-look.ts seams, every
   * 1.2 m along the plane and in rows at h·0.77 − 0.14), one tone per panel, a shadow gap over a satin skirt trim,
   * and on piers (markPiers) 40 mm stainless corner guards and a recessed toe.
   */
  detail?: boolean;
  cacheKey: string;
}

/**
 * The rally's cladding over the existing wall shader: the clone keeps the original hooks (lightmap,
 * crease, sheen) and their shared uniforms, re-tints the panels and paints a dark alloy skirt with a
 * steel lip at the base, plus optional line-colour bands.
 */
export function claddingTwin(material: THREE.MeshStandardMaterial, opts: CladdingBands, name: string) {
  const twin = material.clone();
  const compile = material.onBeforeCompile.bind(material), key = material.customProgramCacheKey.bind(material);
  const floorY = opts.floorY, skirt = opts.skirt, detail = !!opts.detail;
  const y = (v: number) => (floorY === "uv" ? v : floorY + v).toFixed(3);
  const bands = (opts.bands ?? []).map(([lo, hi, color]) => {
    const c = new THREE.Color(color);
    return `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${c.r.toFixed(3)},${c.g.toFixed(3)},${c.b.toFixed(3)}),
      smoothstep(${y(lo)}, ${y(lo + 0.006)}, astraY)*(1.-smoothstep(${y(hi)}, ${y(hi + 0.006)}, astraY)));`;
  }).join("\n");
  // The pier accent reads as a calm line like the rally's navy band: the line colour a step darker and greyer.
  const pier = opts.pierAccent === undefined ? null : new THREE.Color(opts.pierAccent).lerp(new THREE.Color(0x5a4f57), 0.35);
  const lin = (c: THREE.Color) => `vec3(${c.r.toFixed(3)},${c.g.toFixed(3)},${c.b.toFixed(3)})`;
  const band = (lo: number, hi: number) => `smoothstep(${y(lo)}, ${y(lo + 0.006)}, astraY)*(1.-smoothstep(${y(hi)}, ${y(hi + 0.006)}, astraY))`;
  // Brushed satin on the alloy kicks: fine horizontal grain in world metres, averaged out where it would alias.
  const brushGLSL = /* glsl */ `
    float astraHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
    float astraBrush(vec3 w, vec3 nn){
      vec2 al = vec2(-nn.z, nn.x);
      al /= max(length(al), 1e-3);
      float u = dot(w.xz, al), v = w.y*520.;
      float s = .6*astraHash(vec2(floor(u*.8), floor(v)))+.4*astraHash(vec2(floor(u*.8+.5), floor(v*.37)));
      return mix(s, .5, smoothstep(.5, 1.5, fwidth(v)));
    }`;
  const onPier = pier ? "astraOnPier" : "0.";
  // Rows start over the skirt trim's shadow gap (or clear of the platform's low band); faces below the walking datum
  // (escalator shells measured from the station datum, other levels' shaft walls) are all panel field.
  const below = "(1.-step(-.05, astraH0))";
  const field = skirt === null ? "1." : `max(smoothstep(${(skirt + 0.046).toFixed(3)}, ${(skirt + 0.05).toFixed(3)}, astraH0), ${below})`;
  const rowFrom = skirt === null ? 0.5 : skirt + 0.1;
  const detailGLSL = !detail ? "" : /* glsl */ `
      // Enamel panel joints on the station's own module (underground-look.ts wall seams: every 1.2 m along the plane,
      // rows at h·.77−.14), so they fall on its seams where it draws them. A 5 mm shadow gap with a 4 mm return each
      // side: a row's up-facing lip takes the ceiling light, the down-facing one sits in shade. Line weight follows
      // pixel coverage and the joints leave once a pixel spans several centimetres.
      float astraH0 = astraY-(${y(0)});
      float astraAaU = max(fwidth(astraU), 1e-4), astraAaH = max(fwidth(astraY), 1e-4);
      float astraDu = (fract(astraU/1.2+.5)-.5)*1.2, astraRow = astraH0*.77-.14;
      float astraDh = (fract(astraRow+.5)-.5)/.77;
      float astraField = ${field};
      float astraVJ = astraField*(1.-${onPier})*(1.-smoothstep(.02, .05, astraAaU));
      float astraHJ = max(step(${rowFrom.toFixed(3)}, astraH0), ${below})*(1.-smoothstep(.02, .05, astraAaH));
      float astraGapU = (1.-smoothstep(.0025-astraAaU*.5, .0025+astraAaU*.5, abs(astraDu)))*min(1., .005/astraAaU);
      float astraRetU = (1.-smoothstep(.0065-astraAaU*.5, .0065+astraAaU*.5, abs(astraDu)))*(1.-astraGapU)*min(1., .004/astraAaU);
      float astraGapH = (1.-smoothstep(.0025-astraAaH*.5, .0025+astraAaH*.5, abs(astraDh)))*min(1., .005/astraAaH);
      float astraRetH = (1.-smoothstep(.0065-astraAaH*.5, .0065+astraAaH*.5, abs(astraDh)))*(1.-astraGapH)*min(1., .004/astraAaH);
      diffuseColor.rgb *= (1.-.6*max(astraGapU*astraVJ, astraGapH*astraHJ))
        *(1.+astraVJ*astraRetU*(astraDu > 0. ? .05 : -.07)+astraHJ*astraRetH*(astraDh < 0. ? .09 : -.1));
      // Enamel batches differ by a shade: one tone per panel (±1.2 %), never a grain.
      diffuseColor.rgb *= 1.+astraField*(1.-${onPier})*(astraHash(vec2(floor(astraU/1.2), floor(astraRow)))-.5)*.024;${skirt === null ? "" : `
      // The skirt trim: a 10 mm shadow gap over it, its top edge catching the light, satin grain along it, and the
      // skirt a shade darker under its lip.
      diffuseColor.rgb *= 1.-.6*${band(skirt + 0.036, skirt + 0.046)};
      diffuseColor.rgb *= 1.+astraLip*(.16*smoothstep(${y(skirt + 0.016)}, ${y(skirt + 0.03)}, astraY)+astraBr*.6);
      diffuseColor.rgb *= 1.-.25*astraSkirt*smoothstep(${y(skirt - 0.016)}, ${y(skirt)}, astraY);`}${!pier ? "" : `
      // Stainless corner guards on the pier arrises (40 mm legs, from the base trim to the gold line) with their edge
      // shadow on the cladding and a lit arris; faces under 12 cm or with a shared corner have no edge data (markPiers).
      float astraEd = min(astraEdgeV.x, astraEdgeV.y-astraEdgeV.x), astraEa = max(fwidth(astraEd), 1e-4);
      float astraGuardOn = astraOnPier*step(.12, astraEdgeV.y)*${band(0.428, 2.012)};
      float astraGuard = astraGuardOn*(1.-smoothstep(.04-astraEa*.5, .04+astraEa*.5, astraEd));
      diffuseColor.rgb = mix(diffuseColor.rgb, ${lin(new THREE.Color(0xc0c8c8).multiplyScalar(0.62))}*(1.+astraBr*.8+.16*(1.-smoothstep(.003, .003+astraEa, astraEd))), astraGuard);
      diffuseColor.rgb *= 1.-.3*astraGuardOn*(1.-astraGuard)*(1.-smoothstep(.046-astraEa*.5, .046+astraEa*.5, astraEd))*min(1., .006/astraEa);
      ${floorY === "uv" ? "" : `// B1: shade the returns beneath the timber soffit and roll light across the steel guards.
      float facing = abs(dot(normalize(cameraPosition-astraW),astraWN));
      float gleam = exp(-10.*abs(facing-.78));
      float lift = smoothstep(.35,1.95,astraH0);
      vec3 key = mix(vec3(.41,.52,.63),vec3(1.,.96,.86),.5+.5*dot(astraWN.xz,vec2(.86,.51)));
      diffuseColor.rgb *= key*(.57+.51*lift)*(1.-.32*smoothstep(2.22,3.08,astraH0));
      // The long B1 walls return a soft pool of light over each four-panel bay.
      // Leave the Oedo band legible through the wash and key the recessed toe rail.
      float bayU = mod(astraU,4.8)-2.4;
      float distDown = max(0.,2.72-astraH0);
      float rake = bayU/(.42+.44*distDown);
      float wash = exp(-rake*rake-1.05*distDown);
      float panelLight = (1.-astraOnPier)*step(.35,astraH0)*(1.-smoothstep(2.68,3.1,astraH0));
      diffuseColor.rgb *= mix(vec3(1.),vec3(.83,.85,.9)+vec3(1.04,.72,.38)*wash,panelLight);
      diffuseColor.rgb += vec3(.26,.18,.09)*astraLip*(.45+.55*gleam);
      diffuseColor.rgb *= 1.-.24*astraGuardOn*exp(-9.*max(0.,astraEd-.04));
      diffuseColor.rgb += vec3(.38,.41,.42)*gleam*(astraGuard+.12*astraOnPier);
      diffuseColor.rgb *= 1.-.25*astraOnPier*${band(0.428, 2.012)}*(1.-smoothstep(.43,.72,astraH0));`}
      // A grounded base: the alloy toe sits back in a deeper contact shade over its last 30 mm.
      diffuseColor.rgb *= 1.-.35*astraOnPier*(1.-smoothstep(.006, .03+astraAaH, astraH0))*step(-.05, astraH0);`}`;
  twin.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      vec4 astraLocal = vec4(transformed, 1.);
      vec3 astraNo = objectNormal;
      #ifdef USE_INSTANCING
        astraLocal = instanceMatrix*astraLocal;
        astraNo = mat3(instanceMatrix)*astraNo;
      #endif
      astraW = (modelMatrix*astraLocal).xyz;
      astraWN = normalize(mat3(modelMatrix)*astraNo);
      astraY = ${floorY === "uv" ? "uv.y*3.2" : "astraW.y"};
      ${pier ? "astraPierV = astraPier;" : ""}
      ${detail ? "astraU = uv.x*2.4;" : ""}
      ${pier && detail ? "astraEdgeV = astraPierEdge;" : ""}`).replace("void main() {",
      `varying float astraY;\nvarying vec3 astraW, astraWN;\n${pier ? "attribute float astraPier;\nvarying float astraPierV;\n" : ""}${detail ? "varying float astraU;\n" : ""}${pier && detail ? "attribute vec2 astraPierEdge;\nvarying vec2 astraEdgeV;\n" : ""}void main() {`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      ${bands}
      ${skirt === null ? "" : `
      float astraSkirt = (1.-smoothstep(${y(skirt)}, ${y(skirt + 0.012)}, astraY))${floorY === "uv" ? "*step(-.05, astraY)" : ""};
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.056,.075,.088), astraSkirt);
      float astraLip = smoothstep(${y(skirt)}, ${y(skirt + 0.006)}, astraY)*(1.-smoothstep(${y(skirt + 0.03)}, ${y(skirt + 0.036)}, astraY));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.52,.56,.56), astraLip);`}
      ${pier ? `
      float astraOnPier = step(.5, astraPierV);
      diffuseColor.rgb = mix(diffuseColor.rgb, ${lin(new THREE.Color(0x425159).multiplyScalar(0.55))}, astraOnPier*${band(-0.05, 0.409)});
      diffuseColor.rgb = mix(diffuseColor.rgb, ${lin(new THREE.Color(0xc0c8c8).multiplyScalar(0.6))}, astraOnPier*${band(0.409, 0.428)});
      diffuseColor.rgb = mix(diffuseColor.rgb, ${lin(new THREE.Color(0xe3ad49))}, astraOnPier*${band(2.012, 2.057)});
      diffuseColor.rgb = mix(diffuseColor.rgb, ${lin(pier)}, astraOnPier*${band(2.087, 2.237)});` : ""}
      // Satin brushed alloy on the kick (and the pier base), the grain running along the wall.
      float astraBr = astraBrush(astraW, astraWN)*.3-.15;
      ${skirt === null ? "" : "diffuseColor.rgb *= 1.+astraSkirt*astraBr;"}
      ${pier ? `diffuseColor.rgb *= 1.+astraOnPier*${band(-0.05, 0.409)}*astraBr;` : ""}${detailGLSL}
      // Level-aware contact: a thin shadow line where the cladding meets its own walking surface, then a soft
      // falloff up the first ~.6 m; vertical faces only, and nothing below the datum (other levels' walls).
      float astraH = astraY-(${y(0)});
      float astraVert = (1.-smoothstep(.4, .6, abs(astraWN.y)))*step(-.05, astraH);
      float astraAa = max(fwidth(astraY), .002);
      float astraC = (.8+.2*smoothstep(0., .6, astraH))*(1.-.38*(1.-smoothstep(.005, .02+astraAa, astraH)));
      diffuseColor.rgb *= mix(1., astraC, astraVert);`)
      .replace("void main() {", `varying float astraY;\nvarying vec3 astraW, astraWN;\n${pier ? "varying float astraPierV;\n" : ""}${detail ? "varying float astraU;\n" : ""}${pier && detail ? "varying vec2 astraEdgeV;\n" : ""}${brushGLSL}\nvoid main() {`);
    // A slightly tighter sheen on the kick (never metallic: without an env map that would go black); with detail
    // the trim takes it too.
    if (shader.fragmentShader.includes("float astraSkirt")) shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, min(roughnessFactor, .5), ${detail ? "max(astraSkirt, astraLip)" : "astraSkirt"}*.8);`);
  };
  twin.customProgramCacheKey = () => key() + "|" + opts.cacheKey + (pier ? "|pier" : "") + (detail ? "|detail" : "");
  twin.color.multiply(new THREE.Color(opts.tint));
  twin.name = name;
  return twin;
}

export type RallyFinish = "paint" | "alloy" | "lit" | "glass";

/**
 * World-space port of the rally's indoor finish (kit.ts finishMaterial, indoor branch): bay pools,
 * a cross wash, warm bounce, brushed alloy bars and the indoor haze. Keeps instancing, vertex and
 * instance colours and an optional map (tactile dots, step cleats).
 */
export function rallyFinish(finish: RallyFinish, color: THREE.ColorRepresentation, opts: { map?: THREE.Texture | null; vertexColors?: boolean; name?: string; side?: THREE.Side;
  /** Emissive map on the map's UVs (kit LEDs), added on top of the finish; ignored without a map. */
  emissive?: { map: THREE.Texture; color: THREE.Color } | null;
  /** World-height colour bands [bottom, top, colour] painted into the albedo (line colours on platform doors). */
  bands?: Array<[number, number, number]>;
  /** Glass: a thinner veil (escalator balustrades), so the panels read clear rather than milky. */
  clear?: boolean;
  /** Stainless rails and gate bodies, separate from the painted alloy stair parts. */
  stainless?: boolean;
  /** Lit: brightness over the albedo (rally lit 2.02); with an emissive map, the glow over it (1.6). */
  gain?: number;
  /**
   * Keyed stair edges on Shinjuku's own step parts (build.ts stairs), read from their uv: "riser" (PlaneGeometry, v
   * from foot to top) shades its top under the steel lip and nosing; "nosing" (55 mm BoxGeometry, top face u from
   * the front arris back) gets four anti-slip grooves with lit ridges and a lit front arris. Untextured finishes only.
   */
  tread?: "riser" | "nosing" } = {}) {
  const glass = finish === "glass", textured = !!opts.map, glow = textured && !!opts.emissive;
  const tread = textured ? undefined : opts.tread;
  const bands = (opts.bands ?? []).map(([lo, hi, hex]) => {
    const c = new THREE.Color(hex);
    return `albedo = mix(albedo, vec3(${c.r.toFixed(3)},${c.g.toFixed(3)},${c.b.toFixed(3)}), step(${lo.toFixed(3)}, world.y)*step(world.y, ${hi.toFixed(3)}));`;
  }).join("\n");
  opts.map?.updateMatrix();
  return new THREE.ShaderMaterial({
    name: opts.name ?? `astra-${finish}`,
    uniforms: { base: { value: new THREE.Color(color) }, ...(textured ? { map: { value: opts.map }, mapTransform: { value: opts.map!.matrix } } : {}),
      ...(glow ? { emissiveMap: { value: opts.emissive!.map }, emissive: { value: opts.emissive!.color } } : {}) },
    vertexColors: !!opts.vertexColors,
    transparent: glass,
    depthWrite: !glass,
    side: glass ? THREE.DoubleSide : opts.side ?? THREE.FrontSide,
    vertexShader: /* glsl */ `
      varying vec3 col, n, world;
      varying vec2 vUv;
      ${textured ? "uniform mat3 mapTransform;" : ""}
      void main(){
        vec4 local = vec4(position,1.);
        vec3 nrm = normal;
        #ifdef USE_INSTANCING
          local = instanceMatrix*local;
          nrm = mat3(instanceMatrix)*nrm;
        #endif
        col = vec3(1.);
        #ifdef USE_COLOR
          col *= color.rgb;
        #endif
        #ifdef USE_INSTANCING_COLOR
          col *= instanceColor;
        #endif
        vec4 wp = modelMatrix*local;
        world = wp.xyz; vUv = ${textured ? "(mapTransform*vec3(uv,1.)).xy" : "uv"};
        n = normalize(mat3(modelMatrix)*nrm);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 col, n, world;
      varying vec2 vUv;
      uniform vec3 base;
      ${textured ? "uniform sampler2D map;" : ""}
      ${glow ? "uniform sampler2D emissiveMap; uniform vec3 emissive;" : ""}
      ${astraNoiseGLSL}
      ${opts.stainless ? astraSteelGLSL : ""}
      void main(){
        vec3 albedo = base*col${textured ? "*texture2D(map, vUv).rgb" : ""};
        ${bands}
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;${tread === "riser" ? /* glsl */ `
        // The steel lip covers the riser's top 8 mm and stands 5 mm proud: a shadow line under it, soft occlusion below.
        albedo *= 1.-.38*smoothstep(.885, .915, vUv.y)-.1*smoothstep(.72, .9, vUv.y);` : ""}${tread === "nosing" ? /* glsl */ `
        // Nosing top: four anti-slip grooves along the step (11 mm pitch over its 55 mm), each groove's back ridge lit,
        // and the front arris catching the light; the grooves leave once they are under a pixel.
        float treadTop = smoothstep(.9, .97, N.y);
        float gx = vUv.x*5., ga = max(fwidth(gx), 1e-4), gd = fract(gx+.5)-.5;
        float inner = step(.5, gx)*step(gx, 4.5);
        float groove = (1.-smoothstep(.16-ga*.5, .16+ga*.5, abs(gd)))*inner;
        float ridge = smoothstep(.16-ga*.5, .16+ga*.5, gd)*(1.-smoothstep(.3-ga*.5, .3+ga*.5, gd))*inner;
        albedo *= 1.+treadTop*(1.-smoothstep(.3, .7, ga))*(.3*ridge-.55*groove)+treadTop*.3*(1.-smoothstep(0., .07+ga*.1, vUv.x));` : ""}
        vec3 V = normalize(cameraPosition-world), R = reflect(-V,N), p = world;
        float dist = distance(world,cameraPosition);
        float f = pow(max(0.,1.-abs(dot(V,N))),3.);
        vec2 st = vec2(p.x+p.z, p.y+.28*p.x);
        float wear = noise(st*3.7)*.10+noise(st*33.)*.05+.05*hash(floor(st*290.));
        float strip = exp(-abs(abs(R.y)-.58)*18.);
        float bayLight = .5+.5*cos(p.z*1.570796);
        float wash = pow(max(0.,cos(p.x*1.81)),12.);
        float roll = .78+.22*bayLight+.19*wash;
        vec3 white = vec3(1.,.985,.95);
        vec3 bounced = mix(white, vec3(1.42,.91,.55), .12);
        float up = .76+.27*max(0.,N.y)+.11*abs(N.z);
        vec3 c = albedo*(.28+roll*up)*bounced*(.93+wear);
        float wood = smoothstep(.047,.14,albedo.r-albedo.g)*(1.-smoothstep(.42,.65,albedo.r));
        float timber = noise(vec2((p.x+p.z)*52.,p.y*2.4)+1.75*noise(st*1.45));
        c *= 1.+wood*(timber-.52)*.44;
        float bar = pow(abs(cos(R.x*9.+R.z*5.+p.z*.11)),24.);
        ${opts.stainless ? /* glsl */ `
        c = satinSteel(albedo,p,N,R,f);
        // Cabinet panels and the square-section rails have one UV square per face. Let the
        // rolled edges catch the case light, with a narrow dark return inside the bright lip.
        vec2 edgePx = min(vUv,1.-vUv)/max(fwidth(vUv),vec2(.0001));
        float edge = min(edgePx.x,edgePx.y);
        float sharp = 1.-smoothstep(.2,1.15,edge);
        float rollOff = 1.-smoothstep(.8,2.15,edge);
        c *= 1.-.26*(rollOff-sharp);
        float lip = sharp*(.085+dot(albedo,vec3(.3,.6,.1)))*(.43+.57*abs(N.z));
        c += vec3(.34,.33,.30)*lip*(1.-smoothstep(3.,9.,dist));` :
          finish === "alloy" ? "c = c*(.6+.34*bar+.16*hash(vec2(floor(p.y*720.),floor(p.z))))+white*(.06+.24*strip+.21*f+.11*bar);" : ""}
        ${finish === "lit" ? `c = albedo*${(opts.gain ?? 2.02).toFixed(2)};` : ""}
        ${glass ? (opts.clear ? "c = white*(.08+.3*bar+.2*f)+.1*albedo;" : "c = white*(.27+.48*bar+.36*f)+.16*albedo;") : ""}
        ${glow ? `c += emissive*texture2D(emissiveMap, vUv).rgb*${(opts.gain ?? 1.6).toFixed(2)};` : ""}
        c = mix(c, white*.26, smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(c, ${glass ? (opts.clear ? ".06+f*.22" : ".21+f*.43") : "1."});
        #include <colorspace_fragment>
      }`,
  });
}
