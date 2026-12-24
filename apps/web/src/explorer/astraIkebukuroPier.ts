// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// West concourse piers (2026-12-22 JST). Looking west from JR Central 2 past c_w, the Tobu concourse (w_c) and the West
// Hall (w_w), the PLATEAU piers stand bare grey above their dark 0.41 m dado: 17 of the 20 columns in WEST_ARCADE carry
// no kit sleeve (scene/columns.json, kit null; 1.0–2.17 m rect and square, 2.48–3.52 m tall on the 27.91 m floor). On
// desktop each takes a restrained vitreous-enamel cladding read off its own faces in the station's barriers mesh: slim
// recessed vertical joints on an even module per face, a fine chamfered nickel trim on the dado, a tiny warm line
// reflected in the enamel just above it, soffit shading at the top and a soft contact shadow round the foot. It is one
// ratio overlay (one draw), like the stone: the station's own light and bake stay. There are no textures, text, signs
// or doors, nothing raycasts and no face moves. A pier a kit sleeve covers keeps the sleeve. The phone tier keeps its
// draws, and its dado strip takes a nickel cap line (`capSkirt`).
import * as THREE from "three";
import survey from "../../../../stations/ikebukuro/scene/columns.json";
import { astraNoiseGLSL } from "./astraSkin.ts";

/**
 * Pier finding and finish, metres. A pier is a closed rectangular outline (sides `span`) cut `cut` above its foot,
 * outline ends meeting within `join`, standing at least `minTop`. The enamel starts on the `dado` with a `trim` band;
 * panels near `panel` wide, joints `joint` half-width. Floor contact: `reach` from the face, `crease` seam width and
 * gains; its quad sits `lift` over a floor level within `flat`.
 */
export const PIER = {
  cut: 0.08, join: 0.02, span: [0.3, 2.6] as const, minTop: 2.2,
  dado: 0.41, trim: 0.018, panel: 0.62, joint: 0.0025,
  reach: 0.55, crease: 0.2, creaseGain: 0.2, broadGain: 0.11, lift: 0.003, flat: 0.015,
} as const;

/** A rectangular pier in plan (renderer x, z): `axis` unit along `half[0]`; foot and top heights. */
export type Pier = { centre: THREE.Vector2; axis: THREE.Vector2; half: [number, number]; floorY: number; top: number };
type Tri = [THREE.Vector3, THREE.Vector3, THREE.Vector3];
type At = (x: number, z: number) => number | null;

const local = (p: Pier, x: number, z: number): [number, number] => {
  const dx = x - p.centre.x, dz = z - p.centre.y;
  return [dx * p.axis.x + dz * p.axis.y, -dx * p.axis.y + dz * p.axis.x];
};
/** Whether (x, z) lies on the pier's outline within `tol`. */
export function onPier(p: Pier, x: number, z: number, tol: number): boolean {
  const [a, c] = local(p, x, z), ea = Math.abs(Math.abs(a) - p.half[0]), ec = Math.abs(Math.abs(c) - p.half[1]);
  return (ea < tol && Math.abs(c) < p.half[1] + tol) || (ec < tol && Math.abs(a) < p.half[0] + tol);
}
/** Whether (x, z) lies within the pier's footprint grown by `pad`. */
export function withinPier(p: Pier, x: number, z: number, pad: number): boolean {
  const [a, c] = local(p, x, z);
  return Math.abs(a) < p.half[0] + pad && Math.abs(c) < p.half[1] + pad;
}

/** World triangles of `mesh` standing upright whose centroid passes `inside`. */
function uprightTris(mesh: THREE.Mesh, inside: (x: number, z: number) => boolean): Tri[] {
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
  const count = index ? index.count : pos.count, out: Tri[] = [];
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  const t: Tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i + 2 < count; i += 3) {
    for (let k = 0; k < 3; k++) t[k]!.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld);
    if (!inside((t[0].x + t[1].x + t[2].x) / 3, (t[0].z + t[1].z + t[2].z) / 3)) continue;
    n.subVectors(t[1], t[0]).cross(e.subVectors(t[2], t[0]));
    if (n.lengthSq() < 1e-10 || Math.abs(n.normalize().y) > 0.05) continue;
    out.push([t[0].clone(), t[1].clone(), t[2].clone()]);
  }
  return out;
}

/**
 * The piers of `mesh` (the PLATEAU barriers) whose faces pass `inside` and stand on a floor in `floor`: each upright face
 * is cut PIER.cut over its lowest point and the cuts are chained end to end; a chain that closes, runs only on the
 * sides of its own bounding rectangle (no L, no wall, no open run), fits PIER.span and stands PIER.minTop is a pier.
 */
export function findPiers(mesh: THREE.Mesh, inside: (x: number, z: number) => boolean, floor: readonly [number, number], tris = uprightTris(mesh, inside)): Pier[] {
  // Five other closed rectangles in these halls have a similar outline.
  // Require the documented column footprint as well as a full shell in the GLB.
  const columns = survey.columns.filter(c => c.closed && (c.shape === "rect" || c.shape === "square")
    && c.base_z >= floor[0] && c.base_z <= floor[1] && inside(c.centre[0]!, -c.centre[1]!));
  const segs: Array<{ a: THREE.Vector2; b: THREE.Vector2; y: number }> = [];
  for (const t of tris) {
    const low = Math.min(t[0].y, t[1].y, t[2].y), cut = low + PIER.cut, ends: THREE.Vector2[] = [];
    if (low < floor[0] || low > floor[1]) continue;
    for (let k = 0; k < 3; k++) {
      const p = t[k]!, q = t[(k + 1) % 3]!;
      if ((p.y < cut) === (q.y < cut)) continue;
      const s = (cut - p.y) / (q.y - p.y);
      ends.push(new THREE.Vector2(p.x + (q.x - p.x) * s, p.z + (q.z - p.z) * s));
    }
    if (ends.length === 2 && ends[0]!.distanceTo(ends[1]!) > 1e-4) segs.push({ a: ends[0]!, b: ends[1]!, y: low });
  }
  const parent = segs.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i; };
  const end = (id: number) => (id & 1 ? segs[id >> 1]!.b : segs[id >> 1]!.a);
  const cell = (v: THREE.Vector2) => [Math.floor(v.x / PIER.join), Math.floor(v.y / PIER.join)] as const;
  const grid = new Map<string, number[]>();
  for (let id = 0; id < segs.length * 2; id++) {
    const [cx, cz] = cell(end(id)), key = `${cx},${cz}`;
    (grid.get(key) ?? grid.set(key, []).get(key)!).push(id);
  }
  const matched = new Uint8Array(segs.length * 2);
  for (let id = 0; id < segs.length * 2; id++) {
    const v = end(id), [cx, cz] = cell(v);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const other of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
      if (other >> 1 === id >> 1 || end(other).distanceTo(v) > PIER.join) continue;
      matched[id] = 1;
      parent[find(id >> 1)] = find(other >> 1);
    }
  }
  const outlines = new Map<number, number[]>();
  segs.forEach((_, i) => { const r = find(i); (outlines.get(r) ?? outlines.set(r, []).get(r)!).push(i); });
  const piers: Pier[] = [];
  for (const ids of outlines.values()) {
    if (ids.some((i) => !matched[2 * i] || !matched[2 * i + 1])) continue;
    const len = (i: number) => segs[i]!.a.distanceTo(segs[i]!.b);
    const longest = ids.reduce((a, b) => (len(b) > len(a) ? b : a));
    const axis = segs[longest]!.b.clone().sub(segs[longest]!.a).normalize();
    if (axis.x < 0 || (axis.x === 0 && axis.y < 0)) axis.negate();
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (const i of ids) for (const v of [segs[i]!.a, segs[i]!.b]) {
      const a = v.dot(axis), c = -v.x * axis.y + v.y * axis.x;
      lo[0] = Math.min(lo[0]!, a); hi[0] = Math.max(hi[0]!, a); lo[1] = Math.min(lo[1]!, c); hi[1] = Math.max(hi[1]!, c);
    }
    const half: [number, number] = [(hi[0]! - lo[0]!) / 2, (hi[1]! - lo[1]!) / 2];
    if (Math.min(...half) * 2 < PIER.span[0] || Math.max(...half) * 2 > PIER.span[1]) continue;
    const a = (lo[0]! + hi[0]!) / 2, c = (lo[1]! + hi[1]!) / 2;
    const floorY = ids.reduce((s, i) => s + segs[i]!.y, 0) / ids.length;
    const pier: Pier = { centre: new THREE.Vector2(a * axis.x - c * axis.y, a * axis.y + c * axis.x), axis, half, floorY, top: floorY };
    if (!columns.some(col => Math.hypot(pier.centre.x - col.centre[0]!, pier.centre.y + col.centre[1]!) < .05
      && Math.abs(col.base_z - floorY) < .03
      && Math.abs(Math.max(col.width, col.depth) - 2 * Math.max(...half)) < .05
      && Math.abs(Math.min(col.width, col.depth) - 2 * Math.min(...half)) < .05)) continue;
    if (!ids.every((i) => [segs[i]!.a, segs[i]!.b, segs[i]!.a.clone().lerp(segs[i]!.b, 0.5)].every((v) => onPier(pier, v.x, v.y, 0.03)))) continue;
    for (const t of tris) {
      if (Math.min(t[0].y, t[1].y, t[2].y) < floorY - 0.1 || !onPier(pier, (t[0].x + t[1].x + t[2].x) / 3, (t[0].z + t[1].z + t[2].z) / 3, 0.03)) continue;
      pier.top = Math.max(pier.top, t[0].y, t[1].y, t[2].y);
    }
    if (pier.top - floorY >= PIER.minTop) piers.push(pier);
  }
  return piers.sort((p, q) => p.centre.x - q.centre.x || p.centre.y - q.centre.y);
}

/** The part of a convex polygon between heights lo and hi (Sutherland–Hodgman in y; winding kept). */
function clipY(poly: readonly THREE.Vector3[], lo: number, hi: number): THREE.Vector3[] {
  let out = [...poly];
  for (const [sign, at] of [[1, lo], [-1, hi]] as const) {
    const next: THREE.Vector3[] = [];
    for (let k = 0; k < out.length; k++) {
      const p = out[k]!, q = out[(k + 1) % out.length]!, dp = (p.y - at) * sign, dq = (q.y - at) * sign;
      if (dp >= 0) next.push(p);
      if ((dp >= 0) !== (dq >= 0)) next.push(p.clone().lerp(q, dp / (dp - dq)));
    }
    out = next;
    if (out.length < 3) return [];
  }
  return out;
}

/**
 * The overlay geometry (world positions): per pier, its own faces wound outward from the dado to the level soffit
 * just off them (or its top), and a floor quad lifted PIER.lift where the floor round the foot is level and present
 * at every probe. Attributes: `pa` = (u along the face, face width, floor, visible top) on faces, (centre x, z, axis)
 * on the floor; `pb` = (panel seed) on faces, (half extents) on the floor. `ranges` are each pier's vertices.
 */
export function pierGeometry(mesh: THREE.Mesh, inside: (x: number, z: number) => boolean, piers: readonly Pier[], at: { ceilingAt?: At; floorAt?: At }, tris = uprightTris(mesh, inside)) {
  const position: number[] = [], normal: number[] = [], pa: number[] = [], pb: number[] = [];
  const ranges: Array<[number, number]> = [];
  const push = (v: THREE.Vector3, n: THREE.Vector3, a: readonly number[], b: readonly number[]) => {
    position.push(v.x, v.y, v.z); normal.push(n.x, n.y, n.z); pa.push(...a); pb.push(...b);
  };
  const up = new THREE.Vector3(0, 1, 0);
  let faceTris = 0, floorQuads = 0;
  piers.forEach((p, i) => {
    const start = position.length / 3, perp = new THREE.Vector2(-p.axis.y, p.axis.x);
    const off = (d: THREE.Vector2, s: number, by: number) => [p.centre.x + d.x * by * s, p.centre.y + d.y * by * s] as const;
    const probes = ([[p.axis, p.half[0]], [perp, p.half[1]]] as const).flatMap(([d, h]) => [1, -1].map((s) => off(d, s, h + 0.25)));
    const soffits = probes.map(([x, z]) => at.ceilingAt?.(x, z) ?? null).filter((y): y is number => y !== null && y > p.floorY + PIER.minTop && y < p.top + 0.3);
    const top = Math.min(p.top, ...soffits);
    const seen = new Set<string>();
    for (const t of tris) {
      const cx = (t[0].x + t[1].x + t[2].x) / 3, cy = (t[0].y + t[1].y + t[2].y) / 3, cz = (t[0].z + t[1].z + t[2].z) / 3;
      if (!onPier(p, cx, cz, .03) || Math.min(t[0].y, t[1].y, t[2].y) < p.floorY - 0.1 || !t.every(v => onPier(p, v.x, v.z, .03))) continue;
      const key = `${Math.round(cx * 1e3)},${Math.round(cy * 1e3)},${Math.round(cz * 1e3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const n = new THREE.Vector3().subVectors(t[1], t[0]).cross(new THREE.Vector3().subVectors(t[2], t[0])).setY(0).normalize();
      const outward = n.x * (cx - p.centre.x) + n.z * (cz - p.centre.y) > 0;
      if (!outward) n.negate();
      const poly = clipY(outward ? t : [t[0], t[2], t[1]], p.floorY + PIER.dado, top);
      const across = Math.abs(n.x * p.axis.x + n.z * p.axis.y) > 0.7, width = 2 * p.half[across ? 1 : 0];
      for (let k = 1; k + 1 < poly.length; k++) {
        faceTris++;
        for (const v of [poly[0]!, poly[k]!, poly[k + 1]!]) {
          const [a, c] = local(p, v.x, v.z);
          push(v, n, [THREE.MathUtils.clamp((across ? c : a) + width / 2, 0, width), width, p.floorY, top], [i * 7.31 + 0.5, 0, 0, 0]);
        }
      }
    }
    const r = PIER.reach + 0.05, ext = [p.half[0] + r, p.half[1] + r] as const;
    const corner = ([s, t]: readonly [number, number]) => new THREE.Vector3(
      p.centre.x + p.axis.x * ext[0] * s + perp.x * ext[1] * t, p.floorY + PIER.lift, p.centre.y + p.axis.y * ext[0] * s + perp.y * ext[1] * t);
    const ring = ([[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] as const).map((st) => corner([st[0] * 0.98, st[1] * 0.98]));
    if (at.floorAt && ring.every((v) => { const y = at.floorAt!(v.x, v.z); return y !== null && Math.abs(y - p.floorY) < PIER.flat; })) {
      const q = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(corner);
      // Up-facing (counter-clockwise seen from above).
      const ccw = new THREE.Vector3().subVectors(q[1]!, q[0]!).cross(new THREE.Vector3().subVectors(q[2]!, q[0]!)).y > 0;
      for (const tri of ccw ? [[0, 1, 2], [0, 2, 3]] : [[0, 2, 1], [0, 3, 2]]) for (const k of tri) push(q[k]!, up, [p.centre.x, p.centre.y, p.axis.x, p.axis.y], [p.half[0], p.half[1], 0, 0]);
      floorQuads++;
    }
    ranges.push([start, position.length / 3 - start]);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("pa", new THREE.Float32BufferAttribute(pa, 4));
  geometry.setAttribute("pb", new THREE.Float32BufferAttribute(pb, 4));
  geometry.computeBoundingSphere();
  return { geometry, ranges, faceTris, floorQuads };
}

const f = (v: number) => v.toFixed(4);
/**
 * The enamel as a ratio on what is drawn (the stone's blend: floor·(rgb + alpha), up to 1.5 per channel). Faces: a warm
 * off-white enamel lift with a hair of panel-to-panel tone, a gloss that rises at glancing angles and toward the soffit's
 * reflection, each panel faintly crowned so neighbours catch the light apart; 5 mm recessed joints with soft lips; a fine
 * lit arris on each corner; the soffit shading the last 0.7 m; on the dado a 3 mm shadow gap, a brushed nickel face and a
 * 45° chamfer glinting with what it reflects overhead, and a warm line in the enamel just above. Floor: a rounded-box
 * contact shadow round the foot. Every detail is box-filtered to its pixel share, so far piers settle to their mean.
 */
export function pierMaterial(): THREE.ShaderMaterial {
  const trimTop = PIER.dado + PIER.trim;
  return new THREE.ShaderMaterial({
    name: "astra-ikb-pier-enamel",
    vertexShader: /* glsl */ `
      attribute vec4 pa, pb;
      varying vec3 world, nrm;
      varying vec4 vA, vB;
      void main(){
        world = (modelMatrix*vec4(position,1.)).xyz;
        nrm = normalize(mat3(modelMatrix)*normal);
        vA = pa; vB = pb;
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world, nrm;
      varying vec4 vA, vB;
      ${astraNoiseGLSL}
      float band(float x, float w, float fw){ return clamp((min(x+.5*fw, w)-max(x-.5*fw, -w))/fw, 0., 1.); }
      float span(float x, float lo, float hi, float fw){ return clamp((min(x+.5*fw, hi)-max(x-.5*fw, lo))/fw, 0., 1.); }
      void main(){
        vec3 g;
        if (nrm.y > .5) {
          vec2 q = world.xz-vA.xy, ax = vA.zw;
          vec2 d = abs(vec2(dot(q, ax), dot(q, vec2(-ax.y, ax.x))))-vB.xy;
          float sd = length(max(d, 0.))+min(max(d.x, d.y), 0.);
          float k = 1.-smoothstep(0., ${f(PIER.crease)}, sd);
          g = vec3(1.-${f(PIER.creaseGain)}*k*k-${f(PIER.broadGain)}*(1.-smoothstep(0., ${f(PIER.reach)}, sd)));
        } else {
          float h = world.y-vA.z, top = vA.w-vA.z, u = vA.x, W = vA.y;
          vec3 N = normalize(nrm), V = normalize(cameraPosition-world), T = vec3(-N.z, 0., N.x);
          float fu = max(fwidth(u), 1e-4), fh = max(fwidth(h), 1e-4);
          float n = max(1., floor(W/${f(PIER.panel)}+.5)), pw = W/n, id = min(floor(u/pw), n-1.);
          float dj = n > 1.5 ? abs(u-clamp(floor(u/pw+.5), 1., n-1.)*pw) : 1e3;
          float joint = band(dj, ${f(PIER.joint)}, fu), lip = band(dj, ${f(PIER.joint + 0.002)}, fu)-joint;
          float arris = band(min(u, W-u), .005, fu);
          vec3 Np = normalize(N+T*(.05*((u-id*pw)/pw-.5)));
          float F = pow(1.-clamp(dot(Np, V), 0., 1.), 5.), sky = smoothstep(-.1, .5, reflect(-V, Np).y);
          float near = 1.-smoothstep(18., 45., distance(world, cameraPosition));
          vec3 m = vec3(1.1, 1.075, 1.02)*(1.+.024*(hash(vec2(id, vB.x))-.5));
          m *= 1.+((.1+.22*sky)*F+.035*sky*near)*(1.-joint);
          m *= (1.-.55*joint)*(1.+.06*lip)*(1.+(.08+.14*F)*arris);
          m *= (1.-.2*(1.-smoothstep(0., .7, top-h)))*(1.-.07*(1.-smoothstep(${f(trimTop)}, 1.2, h)));
          m *= 1.+vec3(.16, .09, .02)*exp(-max(h-${f(trimTop)}, 0.)/.07)*smoothstep(${f(trimTop)}, ${f(trimTop)}+fh, h);
          float t = h-${f(PIER.dado)};
          float brush = mix(noise(vec2(dot(world.xz, T.xz)*900., h*12.)), .5, smoothstep(.0005, .002, fu));
          float glint = pow(clamp(reflect(-V, normalize(N+vec3(0., 1., 0.))).y, 0., 1.), 4.);
          m = mix(m, vec3(.5), span(t, 0., .003, fh));
          m = mix(m, vec3(1.18, 1.17, 1.13)*(.93+.1*brush)*(1.+.25*F), span(t, .003, .013, fh));
          m = mix(m, vec3(1.3, 1.25, 1.16)*(.85+.55*glint), span(t, .013, ${f(PIER.trim)}, fh));
          g = m;
        }
        g = min(g, vec3(1.5));
        float a = min(.5, min(g.r, min(g.g, g.b)));
        gl_FragColor = vec4(g-a, a);
      }`,
    transparent: true,
    depthWrite: false,
    // Wound outward (faces) and up (floor): one pass, back faces culled.
    side: THREE.FrontSide,
    // The dado strips' bias on these faces; the floor quad also sits PIER.lift over the floor.
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
}

export type PierEnamel = {
  mesh: THREE.Mesh; piers: Pier[]; faceTris: number; floorQuads: number;
  /** Leave out the piers holding one of `feet` (kit sleeve feet, renderer x, z); returns how many are out. */
  hide(feet: readonly THREE.Vector2[]): number;
  dispose(): void;
};

/** The west piers' enamel overlay (`astra-ikb-pier-enamel`, one draw, never raycast), or null where no pier stands. */
export function pierEnamel(barriers: THREE.Mesh, inside: (x: number, z: number) => boolean, floor: readonly [number, number],
  at: { ceilingAt?: At; floorAt?: At }): PierEnamel | null {
  const tris = uprightTris(barriers, inside);
  const piers = findPiers(barriers, inside, floor, tris);
  if (!piers.length) return null;
  const { geometry, ranges, faceTris, floorQuads } = pierGeometry(barriers, inside, piers, at, tris);
  if (!geometry.attributes.position!.count) { geometry.dispose(); return null; }
  const material = pierMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "astra-ikb-pier-enamel";
  // After the stone (0.9): both are ratios, so the order only keeps the contact on top of the floor's own.
  mesh.renderOrder = 0.95;
  mesh.userData.astraSkin = false;
  mesh.raycast = () => {};
  let hidden = "";
  return {
    mesh, piers, faceTris, floorQuads,
    hide(feet) {
      const off = piers.map((p) => feet.some((v) => withinPier(p, v.x, v.y, 0.05)));
      const key = off.map(Number).join("");
      if (key !== hidden) {
        hidden = key;
        const keep: number[] = [];
        ranges.forEach(([start, count], i) => { if (!off[i]) for (let k = start; k < start + count; k++) keep.push(k); });
        geometry.setIndex(off.some(Boolean) ? keep : null);
        mesh.visible = keep.length > 0;
      }
      return off.filter(Boolean).length;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

/** Feet (renderer x, z) of the kit's column sleeves under `root`: each instance of a part standing on the floor. */
export function kitColumnFeet(root: THREE.Object3D): THREE.Vector2[] {
  const out: THREE.Vector2[] = [], m = new THREE.Matrix4(), v = new THREE.Vector3();
  root.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || o.userData.gteki_role !== "kit_column") return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const box = o.geometry.boundingBox!;
    if (box.min.y > 0.01) return;
    o.updateWorldMatrix(true, false);
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      box.getCenter(v).setY(box.min.y).applyMatrix4(m.premultiply(o.matrixWorld));
      out.push(new THREE.Vector2(v.x, v.z));
    }
  });
  return out;
}

/** Nickel of the phone tier's dado cap (sRGB 0x8a8780). */
const CAP = new THREE.Color(0x8a8780);
/**
 * Phone tier: the dado strip's own material (`material`, unlit) takes, where `fadeGLSL`'s `astraFade` is on, a 12 mm
 * nickel cap under a 4 mm shadow gap at its top (`dado` over `floorY`) and a slightly darker foot. Same draw, same mesh.
 */
export function capSkirt(material: THREE.MeshBasicMaterial, fadeGLSL: string, floorY: number) {
  const d = PIER.dado;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSkirtW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvSkirtW = (modelMatrix*vec4(transformed, 1.)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
      varying vec3 vSkirtW;
      ${fadeGLSL}
      float capSpan(float x, float lo, float hi, float fw){ return clamp((min(x+.5*fw, hi)-max(x-.5*fw, lo))/fw, 0., 1.); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      {
        float on = astraFade(vSkirtW.xz), h = vSkirtW.y-${f(floorY)}, fh = max(fwidth(h), 1e-4);
        diffuseColor.rgb *= 1.-on*(.4*capSpan(h, ${f(d - 0.016)}, ${f(d - 0.012)}, fh)+.18*(1.-smoothstep(0., .1, h)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${f(CAP.r)}, ${f(CAP.g)}, ${f(CAP.b)}), on*capSpan(h, ${f(d - 0.012)}, ${f(d)}, fh));
      }`);
  };
  material.customProgramCacheKey = () => "astra-ikb-skirt-cap";
  return material;
}
