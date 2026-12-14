// Astra parity (2026-12-14 JST), Ikebukuro slice 5: the East side street level in the rally street language at
// the station's sunset grade, like the Shinjuku Exit 1 street (astraShinjukuStreet.ts) at dusk instead of night:
// wet-dusk asphalt on the PLATEAU context roads (sheen only, never a mirror), a pale kerb, white edge line and lane
// dashes along their edges, and Sunshine 60-dori carried on past the dressed block to the expressway: carriageway,
// raised pavements and building frontage, so looking east the street continues instead of ending in an empty
// plane. Look only: routes, POIs, walk surfaces, colliders and stair cuts are untouched; everything added is drawn
// under the station's `street-context` group, so it shows and hides with the street (contextVisibleAt).
import * as THREE from "three";
import { astraNoiseGLSL } from "./astraSkin.ts";

/** Sunshine 60-dori's walk grade (sunshine-observatory-arcade.ts sunshineGrade). */
const GRADE = 31.6;
/**
 * 60-dori past the dressed block, renderer (x, z): from inside the block's far end along the walk nodes
 * sunshine-60-street-mid and sunshine-expressway-west to sunshine-expressway-east (sunshine.ts approach).
 */
const CORRIDOR: Array<[number, number]> = [[280, 9.7], [351, -11], [470, -53], [509, -66]];
/** Corridor cross-section from the walk line (metres): carriageway, kerb, pavement, building line. */
const CARRIAGEWAY = 3.6, PAVEMENT = 8, FRONTAGE = 9;
/** The raised pavements start at the block's far end (fraction of the first corridor segment). */
const START = 0.08;
/** The dressed block (sunshine.ts buildStreetDressing): centre, yaw and its paving between the drains. */
const BLOCK = { x: 260, z: 16.6, yaw: Math.atan(0.36), near: -44, far: 27, drain: 4.8 };
/** Kerbs come from the context roads inside this plan box (renderer x0, z0, x1, z1): the East side up to 60-dori. */
const KERB_BOX: [number, number, number, number] = [20, -140, 330, 140];
/** Street exits on the East side (pois.json street floor, renderer x, z): no kerb is drawn over their stair cuts. */
const EXITS: Array<[number, number]> = [[80, -114.5], [101, -92], [127, -95], [157, -115.5], [148, -73], [83, -47], [139.5, -53.5],
  [154, -18.5], [38, -19], [91, 30.5], [108.5, 7.5], [84.5, 39.5], [53.5, 52.5], [172.5, 179], [131, 129]];
const EXIT_CLEAR = 7;
/**
 * The road in front of Sunshine City, renderer x of its centre and z extent: the walk crosses it between the
 * sunshine-crossing-west and -east nodes (x 528 → 547, z ≈ 29.5 at the centre).
 */
const SUNSHINE_ROAD = { x: 537.5, z0: -110, z1: 90, half: 7, zebra: [27, 32] as [number, number] };
/** Kerb granite and road paint (the Shinjuku street's). */
const KERB = 0xaba79f, LINE = 0xd6d4cc;
/** Building bodies: Ikebukuro cream and warm stone, a few cooler greys. */
const BODIES = [0xd8cdb8, 0xcfc2a8, 0xc9bfae, 0xb9b2a6, 0xd3c6ae, 0xa9a49c, 0xc4b59b];

/** Sunset light and haze shared by the street shaders (the skin's outdoor day branch, astraSkin.ts). */
const duskGLSL = /* glsl */ `
  ${astraNoiseGLSL}
  vec3 duskLight(vec3 albedo, vec3 N){
    vec3 L = normalize(vec3(1.,.36,-1.42));
    vec3 ambient = vec3(.48,.50,.59), fill = vec3(.88,.79,.68), sun = vec3(3.35,1.89,.89)*.55;
    return albedo*(ambient*(.40+.25*N.y)+fill*.56*(.29+.22*N.y+.14*abs(N.z))+sun*max(0.,dot(N,L)));
  }
  vec3 duskHaze(vec3 c, float dist){
    return mix(c, vec3(1.02,.74,.52), smoothstep(25.,340.,dist)*.72);
  }`;

const vertexShader = /* glsl */ `
  attribute float seed;
  varying vec3 col, n, world;
  varying float vSeed;
  void main(){
    col = vec3(1.);
    #ifdef USE_COLOR
      col = color.rgb;
    #endif
    vSeed = seed;
    vec4 wp = modelMatrix*vec4(position,1.);
    world = wp.xyz;
    n = normalize(mat3(modelMatrix)*normal);
    gl_Position = projectionMatrix*viewMatrix*wp;
  }`;

function shader(name: string, body: string, opts: { vertexColors?: boolean; offset?: number } = {}) {
  return new THREE.ShaderMaterial({
    name,
    vertexColors: !!opts.vertexColors,
    side: THREE.DoubleSide,
    ...(opts.offset ? { polygonOffset: true, polygonOffsetFactor: -opts.offset, polygonOffsetUnits: -opts.offset } : {}),
    vertexShader,
    fragmentShader: /* glsl */ `
      varying vec3 col, n, world;
      varying float vSeed;
      ${duskGLSL}
      void main(){
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        float dist = distance(world, cameraPosition);
        vec3 V = normalize(cameraPosition-world);
        float fres = pow(1.-abs(V.y),3.);
        ${body}
        gl_FragColor = vec4(duskHaze(c, dist), 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Wet-dusk asphalt: aggregate chips and road dirt, darker damp patches that take a soft warm sky sheen at grazing
 * angles (a sheen, never a reflection).
 */
const asphalt = (offset = 0) => shader("astra-ikb-street-road", /* glsl */ `
        vec2 p = world.xz;
        float chips = mix(hash(floor(p*128.)),.5,smoothstep(.004,.022,length(fwidth(p))));
        float dirt = noise(p*1.6)+.38*noise(p*13.);
        float damp = smoothstep(.5,.62,noise(p*vec2(.21,.34))+.25*noise(p*1.9));
        vec3 albedo = vec3(.118,.121,.13)*(.68+.30*dirt+.36*chips-.25*smoothstep(.93,1.,chips));
        albedo *= 1.-.08*damp;
        vec3 c = duskLight(albedo, vec3(0.,1.,0.));
        c += vec3(1.,.74,.5)*fres*(.06+.07*damp)*(1.-smoothstep(40.,160.,dist));`, { offset });

/** Pavement: the rally's granite slabs (0.60 × 0.90 m) in warm dusk stone, lightly damp. */
const paving = () => shader("astra-ikb-street-paving", /* glsl */ `
        vec2 p = world.xz;
        vec2 grid = p/vec2(.60,.9);
        vec2 d = abs(fract(grid+.5)-.5)/max(fwidth(grid),vec2(.0001));
        float line = 1.-smoothstep(.23,1.15,min(d.x,d.y));
        float mottling = noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        vec3 albedo = N.y > .5 ? vec3(.36,.31,.265)*(.62+.34*mottling+.16*hash(floor(grid))-.25*line) : vec3(.42,.40,.37);
        vec3 c = duskLight(albedo, N);
        c += vec3(1.,.74,.5)*fres*.07*step(.5,N.y);`);

/** Kerbs, road paint and the deck: vertex-coloured, sunset-lit. */
const painted = (offset = 0) => shader("astra-ikb-street-paint", /* glsl */ `
        vec3 c = duskLight(col*(.9+.1*noise(world.xz*9.)), N);`, { vertexColors: true, offset });

/**
 * Frontage: cream and stone bodies (vertex colour) with floor bands of windows from 4.2 m, some lit warm or cool,
 * and at street level lit shop glazing under a coloured fascia (no lettering, no brands). Roofs and the expressway
 * deck (seed < 0) stay plain.
 */
const facade = () => shader("astra-ikb-street-facade", /* glsl */ `
        float h = world.y-${GRADE.toFixed(2)};
        float wall = 1.-step(.5,abs(N.y));
        vec2 ax = normalize(vec2(-N.z,N.x)+vec2(1e-4,0.));
        float along = dot(world.xz, ax)+vSeed*17.;
        float aa = max(fwidth(along),.002), ay = max(fwidth(h),.002);
        float bay = 2.4+.8*fract(vSeed*3.7);
        float fy = mod(h-4.2,3.4), fx = mod(along,bay);
        float win = wall*step(0.,vSeed)*smoothstep(4.2-ay,4.2+ay,h)*smoothstep(.9-ay,.9+ay,fy)*(1.-smoothstep(2.5-ay,2.5+ay,fy))
          *smoothstep(.32-aa,.32+aa,fx)*(1.-smoothstep(bay-.32-aa,bay-.32+aa,fx));
        float id = hash(vec2(floor(along/bay), floor((h-4.2)/3.4))+vSeed*13.);
        vec3 body = col*(.9+.12*noise(vec2(along*.4,h*.7)));
        vec3 c = duskLight(body*(N.y > .5 ? .55 : 1.), N);
        vec3 glass = vec3(.09,.10,.12)+vec3(.55,.42,.32)*fres;
        vec3 lit = mix(vec3(1.05,.80,.52), vec3(.78,.86,1.), step(.82,id))*.85;
        c = mix(c, mix(glass, lit, step(.58,id)), win);
        float street = wall*step(0.,vSeed);
        float shop = street*smoothstep(.35-ay,.35+ay,h)*(1.-smoothstep(3.-ay,3.+ay,h))*smoothstep(.07-aa,.07+aa,mod(along,1.8));
        float fascia = street*smoothstep(3.1-ay,3.1+ay,h)*(1.-smoothstep(3.8-ay,3.8+ay,h));
        float plinth = street*(1.-smoothstep(.35-ay,.35+ay,h));
        vec3 accent = vec3(.55+.4*hash(vec2(vSeed,1.)), .25+.4*hash(vec2(vSeed,2.)), .18+.35*hash(vec2(vSeed,3.)));
        c = mix(c, vec3(1.,.82,.58)*(.85+.25*noise(vec2(along*.6,h))), shop);
        c = mix(c, duskLight(accent*.55, N), fascia);
        c = mix(c, c*.55, plinth);`, { vertexColors: true });

/** A triangle list builder with per-vertex colour and seed. */
class Batch {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly seeds: number[] = [];
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, seed = 0) {
    for (const v of [a, b, c]) { this.positions.push(v.x, v.y, v.z); this.colors.push(color.r, color.g, color.b); this.seeds.push(seed); }
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color, seed = 0) {
    this.tri(a, b, c, color, seed);
    this.tri(a, c, d, color, seed);
  }
  /** An axis-free box: plan corners (ccw) from `y0` to `y1`, walls and a roof. */
  prism(corners: THREE.Vector2[], y0: number, y1: number, color: THREE.Color, seed: number) {
    const v = (p: THREE.Vector2, y: number) => new THREE.Vector3(p.x, y, p.y);
    for (let i = 0; i < corners.length; i++) {
      const p = corners[i]!, q = corners[(i + 1) % corners.length]!;
      this.quad(v(p, y0), v(q, y0), v(q, y1), v(p, y1), color, seed);
    }
    for (let i = 1; i + 1 < corners.length; i++) this.tri(v(corners[0]!, y1), v(corners[i]!, y1), v(corners[i + 1]!, y1), color, seed);
  }
  mesh(material: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.positions.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("seed", new THREE.Float32BufferAttribute(this.seeds, 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    // Look only: never a walk, camera or skin target.
    mesh.userData.astraSkin = false;
    mesh.raycast = () => {};
    return mesh;
  }
}

/** World triangles of a mesh, as flat [ax, ay, az, bx, …] (non-indexed). */
function worldTriangles(mesh: THREE.Mesh): Float32Array {
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
  const count = index ? index.count : pos.count;
  const out = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return out;
}

/** Plan lookup over triangles: the height of the triangle under (x, z), or null. */
function planIndex(tris: Float32Array[], cell = 4) {
  const grid = new Map<string, Array<[Float32Array, number]>>();
  for (const t of tris) for (let i = 0; i + 8 < t.length; i += 9) {
    const xs = [t[i]!, t[i + 3]!, t[i + 6]!], zs = [t[i + 2]!, t[i + 5]!, t[i + 8]!];
    for (let gx = Math.floor(Math.min(...xs) / cell); gx <= Math.floor(Math.max(...xs) / cell); gx++)
      for (let gz = Math.floor(Math.min(...zs) / cell); gz <= Math.floor(Math.max(...zs) / cell); gz++) {
        const key = `${gx},${gz}`;
        let list = grid.get(key);
        if (!list) grid.set(key, list = []);
        list.push([t, i]);
      }
  }
  return (x: number, z: number): number | null => {
    for (const [t, i] of grid.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []) {
      const ax = t[i]!, az = t[i + 2]!, bx = t[i + 3]!, bz = t[i + 5]!, cx = t[i + 6]!, cz = t[i + 8]!;
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-9) continue;
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
      if (l1 < -1e-4 || l2 < -1e-4 || l1 + l2 > 1 + 1e-4) continue;
      return l1 * t[i + 1]! + l2 * t[i + 4]! + (1 - l1 - l2) * t[i + 7]!;
    }
    return null;
  };
}

const inBox = (x: number, z: number, [x0, z0, x1, z1]: [number, number, number, number]) => x > x0 && x < x1 && z > z0 && z < z1;

/**
 * Kerb lines of the context roads: the edges with road on one side only (a tile seam has road on both), each a pale
 * granite kerb 0.12 m proud with a white edge line 0.5 m into the carriageway and, where the road is wide, a dashed
 * lane line 3.25 m out (decorative, like the Shinjuku street's; not a sourced lane plan).
 */
function roadKerbs(roads: Float32Array[], paint: Batch, owned: (x: number, z: number) => boolean): number {
  const roadAt = planIndex(roads);
  const kerbColor = new THREE.Color(KERB), lineColor = new THREE.Color(LINE);
  const edges: Array<{ a: THREE.Vector3; b: THREE.Vector3; into: THREE.Vector2 }> = [];
  const key = (x: number, y: number, z: number) => `${x.toFixed(2)},${y.toFixed(1)},${z.toFixed(2)}`;
  const count = new Map<string, number>();
  const all: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3]> = [];
  for (const t of roads) for (let i = 0; i + 8 < t.length; i += 9) {
    const vs = [0, 3, 6].map((k) => new THREE.Vector3(t[i + k]!, t[i + k + 1]!, t[i + k + 2]!));
    if (!vs.some((v) => inBox(v.x, v.z, KERB_BOX))) continue;
    for (let k = 0; k < 3; k++) {
      const a = vs[k]!, b = vs[(k + 1) % 3]!;
      const e = [key(a.x, a.y, a.z), key(b.x, b.y, b.z)].sort().join("|");
      count.set(e, (count.get(e) ?? 0) + 1);
      all.push([a, b, vs[(k + 2) % 3]!]);
    }
  }
  for (const [a, b, c] of all) {
    if (count.get([key(a.x, a.y, a.z), key(b.x, b.y, b.z)].sort().join("|")) !== 1) continue;
    const u = new THREE.Vector2(b.x - a.x, b.z - a.z), length = u.length();
    if (length < 0.3) continue;
    u.divideScalar(length);
    let into = new THREE.Vector2(-u.y, u.x);
    if (into.dot(new THREE.Vector2(c.x - a.x, c.z - a.z)) < 0) into = into.negate();
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    if (!inBox(mx, mz, KERB_BOX) || EXITS.some(([x, z]) => Math.hypot(mx - x, mz - z) < EXIT_CLEAR) || owned(mx, mz)) continue;
    // Road on both sides: a seam between tiles or polygons, not a kerb.
    if (roadAt(mx - into.x * 0.4, mz - into.y * 0.4) !== null) continue;
    edges.push({ a, b, into });
  }
  // Lane dashes keep 3 m from every kerb, so they never reach the pavement.
  const near = new Map<string, number[]>();
  edges.forEach(({ a, b }, i) => {
    for (let gx = Math.floor(Math.min(a.x, b.x) / 8); gx <= Math.floor(Math.max(a.x, b.x) / 8); gx++)
      for (let gz = Math.floor(Math.min(a.z, b.z) / 8); gz <= Math.floor(Math.max(a.z, b.z) / 8); gz++) {
        const k = `${gx},${gz}`;
        near.set(k, [...(near.get(k) ?? []), i]);
      }
  });
  const seg = new THREE.Line3(), q = new THREE.Vector3(), closest = new THREE.Vector3();
  const clearance = (x: number, z: number) => {
    let best = Infinity;
    for (let gx = Math.floor(x / 8) - 1; gx <= Math.floor(x / 8) + 1; gx++) for (let gz = Math.floor(z / 8) - 1; gz <= Math.floor(z / 8) + 1; gz++)
      for (const i of near.get(`${gx},${gz}`) ?? []) {
        const { a, b } = edges[i]!;
        seg.set(new THREE.Vector3(a.x, 0, a.z), new THREE.Vector3(b.x, 0, b.z));
        best = Math.min(best, seg.closestPointToPoint(q.set(x, 0, z), true, closest).distanceTo(q));
      }
    return best;
  };
  const at = (a: THREE.Vector3, b: THREE.Vector3, t: number, off: THREE.Vector2, o: number, lift: number) =>
    new THREE.Vector3(a.x + (b.x - a.x) * t + off.x * o, a.y + (b.y - a.y) * t + lift, a.z + (b.z - a.z) * t + off.y * o);
  for (const { a, b, into } of edges) {
    // Kerb: top face over the edge, and its face to the road.
    paint.quad(at(a, b, 0, into, -0.18, 0.12), at(a, b, 1, into, -0.18, 0.12), at(a, b, 1, into, 0.02, 0.12), at(a, b, 0, into, 0.02, 0.12), kerbColor);
    paint.quad(at(a, b, 0, into, 0.02, 0.12), at(a, b, 1, into, 0.02, 0.12), at(a, b, 1, into, 0.02, -0.05), at(a, b, 0, into, 0.02, -0.05), kerbColor);
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 2) continue;
    const t0 = Math.min(0.45, 0.6 / length), t1 = 1 - t0;
    paint.quad(at(a, b, t0, into, 0.45, 0.015), at(a, b, t1, into, 0.45, 0.015), at(a, b, t1, into, 0.6, 0.015), at(a, b, t0, into, 0.6, 0.015), lineColor);
    for (let d = 1; d + 4 <= length; d += 8) {
      const s0 = d / length, s1 = (d + 3) / length;
      if ([s0, (s0 + s1) / 2, s1].some((s) => { const p = at(a, b, s, into, 3.25, 0); return clearance(p.x, p.z) < 3 || roadAt(p.x, p.z) === null; })) continue;
      paint.quad(at(a, b, s0, into, 3.18, 0.015), at(a, b, s1, into, 3.18, 0.015), at(a, b, s1, into, 3.32, 0.015), at(a, b, s0, into, 3.32, 0.015), lineColor);
    }
  }
  return edges.length;
}

/** Offset of a polyline point by `o` metres to the left (mitred at the corners). */
function offsetLine(line: THREE.Vector2[], o: number): THREE.Vector2[] {
  return line.map((p, i) => {
    const prev = line[Math.max(0, i - 1)]!, next = line[Math.min(line.length - 1, i + 1)]!;
    const d0 = p.clone().sub(i ? prev : p).normalize(), d1 = (i < line.length - 1 ? next.clone().sub(p) : p.clone().sub(prev)).normalize();
    if (!i) d0.copy(d1);
    const n0 = new THREE.Vector2(-d0.y, d0.x), n1 = new THREE.Vector2(-d1.y, d1.x);
    const miter = n0.clone().add(n1).normalize();
    return p.clone().addScaledVector(miter, o / Math.max(0.5, miter.dot(n1)));
  });
}

/** A ribbon between two offsets of the corridor at height `y` (plan normal up). */
function ribbon(batch: Batch, line: THREE.Vector2[], o0: number, o1: number, y: number, color: THREE.Color, start = 0, end = 1) {
  const a = offsetLine(line, o0), b = offsetLine(line, o1);
  const v = (p: THREE.Vector2) => new THREE.Vector3(p.x, y, p.y);
  for (let i = 0; i + 1 < line.length; i++) {
    const lerp = (s: THREE.Vector2[], t: number) => s[i]!.clone().lerp(s[i + 1]!, t);
    const t0 = i === 0 ? start : 0, t1 = i + 2 === line.length ? end : 1;
    const [p0, p1, q1, q0] = [lerp(a, t0), lerp(a, t1), lerp(b, t1), lerp(b, t0)];
    // Counter-clockwise from above, so the face points up.
    if (o0 < o1) batch.quad(v(p0), v(q0), v(q1), v(p1), color); else batch.quad(v(p0), v(p1), v(q1), v(q0), color);
  }
}

/**
 * 60-dori on past the dressed block: carriageway with edge lines and centre dashes, kerbs and raised pavements, the
 * building line on both sides (skipped wherever the context already has a building) and the expressway deck the
 * walk passes under before Sunshine City.
 */
function corridor(road: Batch, walks: Batch, paint: Batch, frontage: Batch, occupied: (x: number, z: number) => boolean) {
  const line = CORRIDOR.map(([x, z]) => new THREE.Vector2(x, z));
  const white = new THREE.Color(LINE), kerb = new THREE.Color(KERB), none = new THREE.Color(1, 1, 1);
  ribbon(road, line, -CARRIAGEWAY, CARRIAGEWAY, GRADE, none);
  for (const side of [-1, 1]) {
    ribbon(walks, line, side * (CARRIAGEWAY + 0.2), side * PAVEMENT, GRADE + 0.12, none, START);
    ribbon(paint, line, side * CARRIAGEWAY, side * (CARRIAGEWAY + 0.2), GRADE + 0.125, kerb, START);
    ribbon(paint, line, side * (CARRIAGEWAY - 0.55), side * (CARRIAGEWAY - 0.4), GRADE + 0.012, white, START);
    // Kerb face toward the carriageway.
    const edge = offsetLine(line, side * CARRIAGEWAY);
    for (let i = 0; i + 1 < edge.length; i++) {
      const a = i ? edge[i]! : edge[0]!.clone().lerp(edge[1]!, START), b = edge[i + 1]!;
      paint.quad(new THREE.Vector3(a.x, GRADE - 0.02, a.y), new THREE.Vector3(b.x, GRADE - 0.02, b.y),
        new THREE.Vector3(b.x, GRADE + 0.125, b.y), new THREE.Vector3(a.x, GRADE + 0.125, a.y), kerb);
    }
  }
  // Centre dashes: 3 m paint, 5 m gap.
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, length = a.distanceTo(b), u = b.clone().sub(a).divideScalar(length), n = new THREE.Vector2(-u.y, u.x);
    for (let d = 2; d + 3 <= length - 1; d += 8) {
      const p = a.clone().addScaledVector(u, d), q = a.clone().addScaledVector(u, d + 3);
      const v = (s: THREE.Vector2, o: number) => new THREE.Vector3(s.x + n.x * o, GRADE + 0.012, s.y + n.y * o);
      paint.quad(v(p, -0.07), v(p, 0.07), v(q, 0.07), v(q, -0.07), white);
    }
  }
  // Frontage: buildings 8–17 m wide on both sides, 12–40 m tall, from the block's far end to the expressway.
  let seed = 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const segments = line.slice(0, -1).map((a, i) => [a, line[i + 1]!] as const);
  const distToLine = (p: THREE.Vector2) => Math.min(...segments.map(([a, b]) => {
    const ab = b.clone().sub(a), t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
    return a.clone().addScaledVector(ab, t).distanceTo(p);
  }));
  let buildings = 0;
  for (const [i, [a, b]] of segments.entries()) {
    // The walk passes under the expressway on the last segment: the deck, not shops.
    if (i === segments.length - 1) continue;
    const length = a.distanceTo(b), u = b.clone().sub(a).divideScalar(length), n = new THREE.Vector2(-u.y, u.x);
    for (const side of [-1, 1]) {
      for (let d = i === 0 ? 4 : 0; d < length - 2;) {
        const width = 8 + rand() * 9, depth = 14 + rand() * 6, gap = rand() < 0.3 ? 1.2 : 0.15;
        const height = rand() < 0.2 ? 28 + rand() * 12 : 12 + rand() * 14;
        const s0 = a.clone().addScaledVector(u, d), s1 = a.clone().addScaledVector(u, Math.min(length, d + width));
        const front = side * FRONTAGE, back = side * (FRONTAGE + depth);
        const corners = [s0.clone().addScaledVector(n, front), s1.clone().addScaledVector(n, front),
          s1.clone().addScaledVector(n, back), s0.clone().addScaledVector(n, back)];
        if (side > 0) corners.reverse();
        const centre = corners.reduce((c, p) => c.add(p), new THREE.Vector2()).multiplyScalar(0.25);
        const clear = corners.every((p) => distToLine(p) > FRONTAGE - 0.3) && distToLine(centre) > FRONTAGE;
        if (clear && ![...corners, centre].some((p) => occupied(p.x, p.y))) {
          frontage.prism(corners, GRADE - 0.3, GRADE + height, new THREE.Color(BODIES[Math.floor(rand() * BODIES.length)]!), rand());
          buildings++;
        }
        d += width + gap;
      }
    }
  }
  // Shuto Route 5 over the last segment: a deck across the street on two pier rows clear of the walk.
  const [ea, eb] = segments[segments.length - 1]!;
  const mid = ea.clone().lerp(eb, 0.5), u = eb.clone().sub(ea).normalize(), across = new THREE.Vector2(-u.y, u.x);
  const deck = (along: number, half: number, width: number, y0: number, y1: number) => {
    const c = mid.clone().addScaledVector(u, along);
    const corners = [c.clone().addScaledVector(u, -width / 2).addScaledVector(across, -half), c.clone().addScaledVector(u, width / 2).addScaledVector(across, -half),
      c.clone().addScaledVector(u, width / 2).addScaledVector(across, half), c.clone().addScaledVector(u, -width / 2).addScaledVector(across, half)];
    frontage.prism(corners, y0, y1, new THREE.Color(0x9a958d), -1);
  };
  deck(0, 45, 22, GRADE + 9.5, GRADE + 11.2);
  for (const along of [-13, 13]) for (const off of [-24, -12, 12, 24]) {
    const c = mid.clone().addScaledVector(u, along).addScaledVector(across, off);
    frontage.prism([new THREE.Vector2(-0.9, -0.9), new THREE.Vector2(0.9, -0.9), new THREE.Vector2(0.9, 0.9), new THREE.Vector2(-0.9, 0.9)].map((p) => p.add(c)),
      GRADE - 0.3, GRADE + 9.5, new THREE.Color(0x8f8a83), -1);
  }
  return buildings;
}

/**
 * The near 60-dori block in the same language: asphalt between its drains with centre dashes, the drains cased as
 * kerb lines with edge lines inside them, so the pavements either side read apart from the road.
 */
function blockCarriageway(road: Batch, paint: Batch) {
  const cos = Math.cos(BLOCK.yaw), sin = Math.sin(BLOCK.yaw);
  const at = (x: number, z: number, y: number) => new THREE.Vector3(BLOCK.x + x * cos + z * sin, y, BLOCK.z - x * sin + z * cos);
  const half = BLOCK.drain - 0.1, none = new THREE.Color(1, 1, 1), white = new THREE.Color(LINE), kerb = new THREE.Color(KERB);
  const strip = (batch: Batch, z0: number, z1: number, y: number, color: THREE.Color, x0 = BLOCK.near, x1 = BLOCK.far) =>
    batch.quad(at(x0, z0, y), at(x0, z1, y), at(x1, z1, y), at(x1, z0, y), color);
  strip(road, -half, half, GRADE + 0.006, none);
  for (const side of [-1, 1]) {
    strip(paint, side * (BLOCK.drain - 0.12), side * (BLOCK.drain + 0.12), GRADE + 0.012, kerb);
    strip(paint, side * (half - 0.55), side * (half - 0.42), GRADE + 0.012, white, BLOCK.near + 1, BLOCK.far - 1);
  }
  for (let x = BLOCK.near + 3; x + 3 <= BLOCK.far - 2; x += 8) strip(paint, -0.07, 0.07, GRADE + 0.012, white, x, x + 3);
}

/**
 * The road in front of Sunshine City that the walk crosses (sunshine-crossing-west → -east): two lanes each way with
 * a solid centre line, lane dashes, edge lines, flush kerbs and pavements (flush: the walk crosses them at grade)
 * and a zebra crossing where the walk goes over. Decorative, not a sourced lane plan.
 */
function sunshineCrossing(road: Batch, walks: Batch, paint: Batch) {
  const { x, z0, z1, half, zebra } = SUNSHINE_ROAD;
  const white = new THREE.Color(LINE), kerb = new THREE.Color(KERB), none = new THREE.Color(1, 1, 1);
  const strip = (batch: Batch, a: number, b: number, y: number, color: THREE.Color, from = z0, to = z1) =>
    batch.quad(new THREE.Vector3(x + a, y, from), new THREE.Vector3(x + b, y, from), new THREE.Vector3(x + b, y, to), new THREE.Vector3(x + a, y, to), color);
  strip(road, -half, half, GRADE, none);
  for (const side of [-1, 1]) {
    strip(walks, side * (half + 0.2), side * (half + 4), GRADE + 0.004, none);
    strip(paint, side * half, side * (half + 0.2), GRADE + 0.012, kerb);
    strip(paint, side * (half - 0.6), side * (half - 0.45), GRADE + 0.012, white);
    strip(paint, side * 0.1, side * 0.22, GRADE + 0.012, white, z0, zebra[0] - 1);
    strip(paint, side * 0.1, side * 0.22, GRADE + 0.012, white, zebra[1] + 1, z1);
    for (let z = z0 + 2; z + 3 < z1; z += 8) {
      if (z + 3 > zebra[0] - 1 && z < zebra[1] + 1) continue;
      strip(paint, side * 3.43, side * 3.57, GRADE + 0.012, white, z, z + 3);
    }
  }
  for (let a = -half + 0.7; a + 0.45 < half - 0.5; a += 0.9) strip(paint, a, a + 0.45, GRADE + 0.012, white, zebra[0], zebra[1]);
}

/** Dress the Ikebukuro East side street level. Returns a disposer, or null while the street layer has not loaded. */
/** The road material of each dressed station root (also given to road meshes that join later). */
const roadMaterials = new WeakMap<THREE.Object3D, THREE.Material>();

/**
 * Context roads and the Sunshine walk strip take the asphalt, on every pass: stair cuts and approach loads swap in
 * replacement meshes under the same names after the first pass.
 */
function swapRoads(root: THREE.Object3D, material: THREE.Material): (() => void) | null {
  const swapped: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.astraIkbRoad || !(/^ctx_road_/.test(o.name) || o.name === "sunshine-city-walkable-street")) return;
    o.userData.astraIkbRoad = true;
    swapped.push([o, o.material]);
    o.material = material;
  });
  if (!swapped.length) return null;
  return () => { for (const [mesh, original] of swapped) { mesh.material = original; delete mesh.userData.astraIkbRoad; } };
}

export function dressIkebukuroStreet(root: THREE.Object3D): (() => void) | null {
  const material = roadMaterials.get(root);
  if (root.userData.astraIkbStreet) return material ? swapRoads(root, material) : null;
  const context = root.getObjectByName("street-context");
  if (!context) return null;
  const roads: THREE.Mesh[] = [], buildings: THREE.Mesh[] = [];
  context.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (/^ctx_road_/.test(o.name)) roads.push(o);
    else if (/^ctx_bldg_/.test(o.name)) buildings.push(o);
  });
  if (!roads.length) return null;

  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(r: T) => (owned.push(r), r);
  const swapped: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
  const roadMaterial = own(asphalt());
  roadMaterials.set(root, roadMaterial);
  const unswap = swapRoads(root, roadMaterial);
  // The block's paving under the sunset grade: a touch down from its daylight canvas tone.
  const block = root.getObjectByName("sunshine-60-dori-street-dressing");
  block?.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshBasicMaterial) || !o.material.map) return;
    const twin = own(o.material.clone());
    twin.color.setScalar(0.86);
    swapped.push([o, o.material]);
    o.material = twin;
  });

  const road = new Batch(), walks = new Batch(), paint = new Batch(), frontage = new Batch();
  const roadTris = roads.map(worldTriangles);
  // The 60-dori block and the corridor draw their own kerbs.
  const cos = Math.cos(BLOCK.yaw), sin = Math.sin(BLOCK.yaw);
  const inBlock = (x: number, z: number) => {
    const u = (x - BLOCK.x) * cos - (z - BLOCK.z) * sin, v = (x - BLOCK.x) * sin + (z - BLOCK.z) * cos;
    return u > BLOCK.near - 3 && u < BLOCK.far + 6 && Math.abs(v) < 10;
  };
  const kerbs = roadKerbs(roadTris, paint, (x, z) => inBlock(x, z) || x > CORRIDOR[0]![0] - 4);
  // Context buildings near 60-dori, for the frontage to stand clear of.
  const near = buildings.map(worldTriangles).map((t) => {
    const keep: number[] = [];
    for (let i = 0; i + 8 < t.length; i += 9) if (t[i]! > 250 && t[i]! < 520 && Math.abs(t[i + 2]!) < 120) keep.push(...t.subarray(i, i + 9));
    return new Float32Array(keep);
  });
  const footprintAt = planIndex(near, 6);
  const built = corridor(road, walks, paint, frontage, (x, z) => footprintAt(x, z) !== null);
  blockCarriageway(road, paint);
  sunshineCrossing(road, walks, paint);

  const added = [
    road.mesh(own(asphalt(2)), "astra-ikb-street-carriageway"),
    walks.mesh(own(paving()), "astra-ikb-street-pavement"),
    paint.mesh(own(painted(3)), "astra-ikb-street-kerbs"),
    frontage.mesh(own(facade()), "astra-ikb-street-frontage"),
  ].filter((m): m is THREE.Mesh => m !== null);
  for (const mesh of added) context.add(mesh);

  root.userData.astraIkbStreet = { roads: roads.length, kerbs, buildings: built, draws: added.length };
  return () => {
    for (const mesh of added) { mesh.removeFromParent(); mesh.geometry.dispose(); }
    for (const [mesh, material] of swapped.reverse()) mesh.material = material;
    unswap?.();
    for (const resource of owned) resource.dispose();
    roadMaterials.delete(root);
    delete root.userData.astraIkbStreet;
  };
}
