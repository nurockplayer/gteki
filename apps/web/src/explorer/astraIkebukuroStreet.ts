// Astra parity (2026-12-14 JST), Ikebukuro slice 5: the East side street level in the rally street language at
// the station's sunset grade, like the Shinjuku Exit 1 street (astraShinjukuStreet.ts) at dusk instead of night:
// neutral dark grey asphalt on the PLATEAU context roads (soft sheen, never a mirror), a pale kerb, white edge line
// and lane dashes along their edges, and Sunshine 60-dori carried on past the dressed block to the expressway as the
// block is, a shared pedestrian street paved wall to wall (#2138), with building frontage, so looking east the
// street continues instead of ending in an empty plane. Look only: routes, POIs, walk surfaces, colliders and stair
// cuts are untouched; everything added is drawn under the station's `street-context` group, so it shows and hides
// with the street (contextVisibleAt).
// Slice 6 (#2231): PLATEAU's 60-dori climbs to 1.1 m over the authored walk grade at the block's east end, so its
// asphalt stood out of the paving as a raised band; the road shader now drops road above the grade wherever the
// street is paved. Past the Sunshine front road, a paved plaza, a cream frontage with lit bays on the Sunshine 60
// and ALPA podiums and street trees replace the bare ground plane and the grey podium faces.
import * as THREE from "three";
import { astraNoiseGLSL } from "./astraSkin.ts";
import { exit35PavingGLSL } from "./astraExit35Paving.ts";
import { sun60Bridge } from "./astraSun60Bridge.ts";
import { sun60Shops, type Sun60Run } from "./astraSun60Shops.ts";
import { sun60Vision } from "./astraSun60Vision.ts";
import { paintFiveway } from "./astraFiveway.ts";

/** Sunshine 60-dori's walk grade (sunshine-observatory-arcade.ts sunshineGrade). */
const GRADE = 31.6;
/**
 * 60-dori past the dressed block, renderer (x, z): from inside the block's far end along the walk nodes
 * sunshine-60-street-mid and sunshine-expressway-west to sunshine-expressway-east (sunshine.ts approach).
 */
const CORRIDOR: Array<[number, number]> = [[280, 9.7], [351, -11], [470, -53], [509, -66]];
/** Corridor building line from the walk line (metres). */
const FRONTAGE = 9;
/**
 * The dressed block (sunshine.ts buildStreetDressing): centre, yaw, its paving's drains and slab repeats (inner
 * between the drains, outer beyond them), which the corridor carries on.
 */
const BLOCK = { x: 260, z: 16.6, yaw: Math.atan(0.36), near: -44, far: 27, drain: 4.8, inner: [2, 1.45], outer: [1.6, 1.6] } as const;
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
/**
 * Zebra bar and gap across the walk (metres): one cat length each (AD round 2; the cat avatar measures 0.40 m nose
 * to rump), next to the 0.45 m of a real crossing.
 */
const ZEBRA_BAR = 0.4;
/** Paving top over the walk grade: the corridor slabs, the Sunshine pavements and the plaza. */
const PAVE = 0.004;
/**
 * Where the street is paved, road under it must not show through: the block between its kerbless slab edges (the
 * outer slabs reach 8.30 m at their narrowest, the far end) and the corridor ribbon from the block's far end to the
 * expressway, just inside its frontage line, and the Sunshine plaza. Road above GRADE − 5 cm is dropped there; the
 * city ground plane 0.6 m below stays.
 */
const PAVED_BLOCK_HALF = 8.25, PAVED_CORRIDOR_HALF = FRONTAGE - 0.05, ROAD_CLIP_Y = GRADE - 0.05;
/** Sunshine City's site frame (sunshine-observatory-arcade.ts sunshinePoint): u along the west frontage, v into the site. */
const sunshineAt = (u: number, v: number) => new THREE.Vector2(592 - 0.55 * u + 0.835 * v, -19 + 0.835 * u + 0.55 * v);
/** The Sunshine front road's east pavement edge (its kerb at half, pavement 0.2 … 4 m beyond). */
const PLAZA_WEST = SUNSHINE_ROAD.x + SUNSHINE_ROAD.half + 4;
/**
 * The plaza between that pavement and the Sunshine 60 and ALPA fronts (sunshine.ts stores: the tower face v = 0 for
 * u 0 … 57, the recess at u = 0, ALPA's face v = 12 for u −5 … −34), 0.2 m off the faces, from z 44 south of the
 * crossing to the road's north end (z −110) past the West corner (renderer x, z).
 */
const PLAZA: THREE.Vector2[] = [
  new THREE.Vector2(PLAZA_WEST, 44), sunshineAt(57, -0.2), sunshineAt(-0.2, -0.2), sunshineAt(-0.2, 11.8),
  sunshineAt(-34.2, 11.8), new THREE.Vector2(640, SUNSHINE_ROAD.z0), new THREE.Vector2(PLAZA_WEST, SUNSHINE_ROAD.z0),
];
/**
 * Podium faces the plaza looks at, in the site frame from `a` to `b` with the street on their left: skin top over the
 * grade (the masses stand 21 m and 16 m from 0.35 m below it), body colour, and the signed door overlays left open
 * (along the face from, to, and the opening's height: overlay plus a reveal).
 */
const FRONTS: Array<{ a: [number, number]; b: [number, number]; top: number; color: number; doors: Array<[number, number, number]> }> = [
  // Sunshine 60's west face; its door overlay is 10 m wide around u 15 and 4.65 m tall.
  { a: [57, 0], b: [0, 0], top: 20.9, color: 0xe7dfcd, doors: [[36.4, 47.6, 5.1]] },
  // The recess between the tower and ALPA.
  { a: [0, 0], b: [0, 12], top: 20.9, color: 0xe7dfcd, doors: [] },
  // ALPA's west face; its door overlay is 8 m wide around u −17 and 4 m tall.
  { a: [-5, 12], b: [-34, 12], top: 15.9, color: 0xdcd1b9, doors: [[7.5, 16.5, 4.5]] },
];
/** Skin depth in front of a face, and how far it reaches back into the mass. */
const SKIN = { out: 0.3, back: 0.02 } as const;
/** Sunshine walk lines (sunshine.ts approach, the tower and ALPA doors), which the planting keeps clear of. */
const SUNSHINE_WALK: Array<Array<[number, number]>> = [
  [[528, 24], [547, 35], [590, -33], [606, -57], [631, -96]],
  [[590, -33], [599, -26], [573.7, -13.1], [582.9, -7]],
  [[599, -26], [610.6, -27.2]],
];
const WALK_CLEAR = 3;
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

function shader(name: string, body: string, opts: { vertexColors?: boolean; offset?: number; prelude?: string } = {}) {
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
      ${opts.prelude ?? ""}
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
 * Asphalt: neutral dark grey under the sunset light (AD round 2: the warm albedo read as dirt). The albedo leans cool
 * by the inverse of duskLight's warm tint on an up-facing surface, as the Shinjuku Exit 1 road starts from a cool
 * base (0x303946). Fine aggregate chips carry the asphalt read; large-scale variation stays faint so nothing
 * blotches, and the grazing sheen is soft and neutral, never a reflection. `clip` (the context roads) drops road
 * standing over the grade where the street is paved (pavedAt), after the derivatives are taken.
 */
const asphalt = (offset = 0, clip = false, exit35 = false) => shader("astra-ikb-street-road", /* glsl */ `
        vec2 p = world.xz;
        float chips = mix(hash(floor(p*128.)),.5,smoothstep(.004,.022,length(fwidth(p))));
        float grain = .06*noise(p*1.6)+.12*noise(p*13.);
        vec3 albedo = vec3(.098,.124,.150)*(.80+grain+.34*chips-.22*smoothstep(.93,1.,chips));
        vec3 c = duskLight(albedo, vec3(0.,1.,0.));
        c += vec3(.80,.79,.78)*fres*.05*(1.-smoothstep(40.,160.,dist));
        ${exit35 ? exit35PavingGLSL : ""}
        ${clip ? `if (world.y > ${ROAD_CLIP_Y.toFixed(3)} && astraIkbPaved(world.xz)) discard;` : ""}`, { offset, prelude: clip ? pavedGLSL() : "" });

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
  /** Every triangle of a geometry, in its own coordinates. */
  solid(geometry: THREE.BufferGeometry, color: THREE.Color, seed = 0) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry, p = flat.attributes.position!;
    const v = (i: number) => new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
    for (let i = 0; i + 2 < p.count; i += 3) this.tri(v(i), v(i + 1), v(i + 2), color, seed);
    if (flat !== geometry) flat.dispose();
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
  // A triangle usually spans several cells. Share its reference and keep
  // numeric grid coordinates through the first frame on the street.
  type Triangle = [Float32Array, number];
  const grid = new Map<number, Map<number, Triangle[]>>();
  for (const t of tris) for (let i = 0; i + 8 < t.length; i += 9) {
    const ax = t[i]!, az = t[i + 2]!, bx = t[i + 3]!, bz = t[i + 5]!, cx = t[i + 6]!, cz = t[i + 8]!;
    const x0 = Math.floor(Math.min(ax, bx, cx) / cell), x1 = Math.floor(Math.max(ax, bx, cx) / cell);
    const z0 = Math.floor(Math.min(az, bz, cz) / cell), z1 = Math.floor(Math.max(az, bz, cz) / cell);
    const triangle: Triangle = [t, i];
    for (let gx = x0; gx <= x1; gx++) {
      let column = grid.get(gx);
      if (!column) grid.set(gx, column = new Map());
      for (let gz = z0; gz <= z1; gz++) {
        let list = column.get(gz);
        if (!list) column.set(gz, list = []);
        list.push(triangle);
      }
    }
  }
  return (x: number, z: number): number | null => {
    for (const [t, i] of grid.get(Math.floor(x / cell))?.get(Math.floor(z / cell)) ?? []) {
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
function roadKerbs(roads: Float32Array[], paint: Batch, owned: (x: number, z: number, a: THREE.Vector3, b: THREE.Vector3) => boolean): number {
  const roadAt = planIndex(roads);
  const kerbColor = new THREE.Color(KERB), lineColor = new THREE.Color(LINE);
  const edges: Array<{ a: THREE.Vector3; b: THREE.Vector3; into: THREE.Vector2 }> = [];
  // A second occurrence rules out this edge, even across road tiles.
  const boundary = new Map<string, [THREE.Vector3, THREE.Vector3, THREE.Vector3] | null>();
  for (const t of roads) for (let i = 0; i + 8 < t.length; i += 9) {
    if (!inBox(t[i]!, t[i + 2]!, KERB_BOX) && !inBox(t[i + 3]!, t[i + 5]!, KERB_BOX) && !inBox(t[i + 6]!, t[i + 8]!, KERB_BOX)) continue;
    const vs = [0, 3, 6].map((k) => new THREE.Vector3(t[i + k]!, t[i + k + 1]!, t[i + k + 2]!));
    const keys = vs.map(({ x, y, z }) => `${x.toFixed(2)},${y.toFixed(1)},${z.toFixed(2)}`);
    for (let k = 0; k < 3; k++) {
      const next = (k + 1) % 3;
      const a = keys[k]!, b = keys[next]!;
      const edge = a < b ? a + "|" + b : b + "|" + a;
      boundary.set(edge, boundary.has(edge) ? null : [vs[k]!, vs[next]!, vs[(k + 2) % 3]!]);
    }
  }
  for (const edge of boundary.values()) {
    if (!edge) continue;
    const [a, b, c] = edge;
    const u = new THREE.Vector2(b.x - a.x, b.z - a.z), length = u.length();
    if (length < 0.3) continue;
    u.divideScalar(length);
    let into = new THREE.Vector2(-u.y, u.x);
    if (into.dot(new THREE.Vector2(c.x - a.x, c.z - a.z)) < 0) into = into.negate();
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    if (!inBox(mx, mz, KERB_BOX) || EXITS.some(([x, z]) => Math.hypot(mx - x, mz - z) < EXIT_CLEAR) || owned(mx, mz, a, b)) continue;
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

/**
 * A ribbon between two offsets of the corridor at height `y` (plan normal up). `start` gives where each offset line
 * begins on the first segment (a fraction of it).
 */
function ribbon(batch: Batch, line: THREE.Vector2[], o0: number, o1: number, y: number, color: THREE.Color,
  start: (a: THREE.Vector2, b: THREE.Vector2) => number, seed = 0) {
  const a = offsetLine(line, o0), b = offsetLine(line, o1);
  const v = (p: THREE.Vector2) => new THREE.Vector3(p.x, y, p.y);
  for (let i = 0; i + 1 < line.length; i++) {
    const lerp = (s: THREE.Vector2[], t: number) => s[i]!.clone().lerp(s[i + 1]!, t);
    const t0 = (s: THREE.Vector2[]) => i === 0 ? start(s[0]!, s[1]!) : 0;
    const [p0, p1, q1, q0] = [lerp(a, t0(a)), lerp(a, 1), lerp(b, 1), lerp(b, t0(b))];
    // Counter-clockwise from above, so the face points up.
    if (o0 < o1) batch.quad(v(p0), v(q0), v(q1), v(p1), color, seed); else batch.quad(v(p0), v(p1), v(q1), v(q0), color, seed);
  }
}

/** The block's own plan frame (sunshine.ts buildStreetDressing): along the street, across it. */
const blockLocal = (x: number, z: number): [number, number] => {
  const cos = Math.cos(BLOCK.yaw), sin = Math.sin(BLOCK.yaw), dx = x - BLOCK.x, dz = z - BLOCK.z;
  return [dx * cos - dz * sin, dx * sin + dz * cos];
};
/** Where a corridor offset line meets the block's far edge (fraction of its first segment). */
const fromBlockEnd = (a: THREE.Vector2, b: THREE.Vector2) => {
  const la = blockLocal(a.x, a.y)[0], lb = blockLocal(b.x, b.y)[0];
  return (BLOCK.far - la) / (lb - la);
};

/** The corridor's segments as the paved-area test reads them: start, unit direction, length. */
const pavedSegments = CORRIDOR.slice(0, -1).map(([ax, az], i) => {
  const [bx, bz] = CORRIDOR[i + 1]!, length = Math.hypot(bx - ax, bz - az);
  return { ax, az, dx: (bx - ax) / length, dz: (bz - az) / length, length, fromBlockEnd: i === 0 };
});

/** Even-odd test of (x, z) against a plan ring. */
function inRing(x: number, z: number, ring: THREE.Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a.y > z) !== (b.y > z) && x < a.x + (b.x - a.x) * (z - a.y) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

/**
 * Whether renderer (x, z) is paved street that road must not show through: the block, the corridor ribbon and the
 * Sunshine plaza. The road shader's `astraIkbPaved` is generated from the same data (pavedGLSL).
 */
export function pavedAt(x: number, z: number): boolean {
  const [u, v] = blockLocal(x, z);
  if (u > BLOCK.near && u < BLOCK.far && Math.abs(v) < PAVED_BLOCK_HALF) return true;
  for (const s of pavedSegments) {
    const qx = x - s.ax, qz = z - s.az, t = qx * s.dx + qz * s.dz;
    if (t >= 0 && t <= s.length && Math.abs(qx * s.dz - qz * s.dx) < PAVED_CORRIDOR_HALF && (!s.fromBlockEnd || u >= BLOCK.far)) return true;
  }
  return inRing(x, z, PLAZA);
}

/** A GLSL float literal (negatives bracketed, so `a-b` never reads as a decrement). */
const glslFloat = (n: number) => n < 0 ? `(${n.toFixed(5)})` : n.toFixed(5);

/** `bool astraIkbPaved(vec2 p)`, pavedAt for the road shader. */
function pavedGLSL(): string {
  const f = glslFloat, cos = Math.cos(BLOCK.yaw), sin = Math.sin(BLOCK.yaw);
  const segments = pavedSegments.map((s) => /* glsl */ `
    q = p-vec2(${f(s.ax)},${f(s.az)}); t = dot(q, vec2(${f(s.dx)},${f(s.dz)}));
    if (t >= 0. && t <= ${f(s.length)} && abs(q.x*${f(s.dz)}-q.y*${f(s.dx)}) < ${f(PAVED_CORRIDOR_HALF)}${s.fromBlockEnd ? ` && u >= ${f(BLOCK.far)}` : ""}) return true;`).join("");
  const edges = PLAZA.map((a, i) => {
    const b = PLAZA[(i + PLAZA.length - 1) % PLAZA.length]!;
    return a.y === b.y ? "" : /* glsl */ `
    if ((${f(a.y)} > p.y) != (${f(b.y)} > p.y) && p.x < ${f(a.x)}+${f((b.x - a.x) / (b.y - a.y))}*(p.y-${f(a.y)})) inside = !inside;`;
  }).join("");
  return /* glsl */ `
  bool astraIkbPaved(vec2 p){
    vec2 d = p-vec2(${f(BLOCK.x)},${f(BLOCK.z)});
    float u = d.x*${f(cos)}-d.y*${f(sin)}, v = d.x*${f(sin)}+d.y*${f(cos)};
    if (u > ${f(BLOCK.near)} && u < ${f(BLOCK.far)} && abs(v) < ${f(PAVED_BLOCK_HALF)}) return true;
    vec2 q; float t;${segments}
    bool inside = false;${edges}
    return inside;
  }`;
}

/** Distance in plan from (x, z) to the nearest Sunshine walk line. */
function walkDistance(x: number, z: number): number {
  const seg = new THREE.Line3(), p = new THREE.Vector3(x, 0, z), c = new THREE.Vector3();
  let best = Infinity;
  for (const line of SUNSHINE_WALK) for (let i = 0; i + 1 < line.length; i++) {
    seg.set(new THREE.Vector3(line[i]![0], 0, line[i]![1]), new THREE.Vector3(line[i + 1]![0], 0, line[i + 1]![1]));
    best = Math.min(best, seg.closestPointToPoint(p, true, c).distanceTo(p));
  }
  return best;
}

/**
 * The approach to Sunshine City past its front road: the plaza paved in the street pavement at the walk grade, a
 * cream skin on the podium faces it looks at (the frontage shader's lit shop glazing, fascias and window bands; no
 * lettering) that leaves the signed door overlays open, and street trees along the road edge and planters in front of
 * the tower, kept clear of the walk lines. All of it merges into the pavement and frontage batches (no new draw).
 */
function sunshineFront(walks: Batch, frontage: Batch) {
  const plain = new THREE.Color(1, 1, 1);
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(PLAZA, [])) {
    const v = (i: number) => new THREE.Vector3(PLAZA[i]!.x, GRADE + PAVE, PLAZA[i]!.y);
    walks.tri(v(a!), v(b!), v(c!), plain);
  }
  let skins = 0;
  for (const [k, front] of FRONTS.entries()) {
    const a = new THREE.Vector2(...front.a), b = new THREE.Vector2(...front.b), length = a.distanceTo(b);
    const along = b.clone().sub(a).divideScalar(length), out = new THREE.Vector2(-along.y, along.x);
    const at = (s: number, o: number) => {
      const p = a.clone().addScaledVector(along, s).addScaledVector(out, o);
      return sunshineAt(p.x, p.y);
    };
    const color = new THREE.Color(front.color), seed = 0.21 + 0.37 * k;
    // A piece of skin from s0 to s1 along the face, from y0 to the top.
    const slab = (s0: number, s1: number, y0: number) => {
      frontage.prism([at(s0, -SKIN.back), at(s1, -SKIN.back), at(s1, SKIN.out), at(s0, SKIN.out)], y0, GRADE + front.top, color, seed);
      skins++;
    };
    let s = 0;
    for (const [d0, d1, h] of front.doors) {
      slab(s, d0, GRADE - 0.3);
      // Over a door overlay the skin carries on as a lintel.
      slab(d0, d1, GRADE + h);
      s = d1;
    }
    slab(s, length, GRADE - 0.3);
  }
  // Street trees 2.2 m in from the road edge and planters in front of the tower, clear of the walk lines.
  const bark = new THREE.Color(0x6e5d4b), stone = new THREE.Color(0xbdb6a8), leaves = [new THREE.Color(0x7d9a5a), new THREE.Color(0x6f8f52)];
  const square = (x: number, z: number, hu: number, hv: number, u: THREE.Vector2) => {
    const v = new THREE.Vector2(-u.y, u.x), c = new THREE.Vector2(x, z);
    return [c.clone().addScaledVector(u, -hu).addScaledVector(v, -hv), c.clone().addScaledVector(u, hu).addScaledVector(v, -hv),
      c.clone().addScaledVector(u, hu).addScaledVector(v, hv), c.clone().addScaledVector(u, -hu).addScaledVector(v, hv)];
  };
  const east = new THREE.Vector2(1, 0);
  let trees = 0;
  for (let z = -104; z <= 40; z += 9) {
    const x = PLAZA_WEST + 2.2;
    if (walkDistance(x, z) < WALK_CLEAR) continue;
    frontage.prism(square(x, z, 0.16, 0.16, east), GRADE, GRADE + 2.7, bark, -1);
    const crown = new THREE.IcosahedronGeometry(1, 0).scale(2.1, 1.7, 2.1).translate(x, GRADE + 4.3, z);
    frontage.solid(crown, leaves[trees % 2]!, -1);
    crown.dispose();
    trees++;
  }
  const frontAxis = sunshineAt(1, 0).sub(sunshineAt(0, 0));
  for (const u of [28, 39, 50]) {
    const c = sunshineAt(u, -4.5);
    if (walkDistance(c.x, c.y) < WALK_CLEAR) continue;
    frontage.prism(square(c.x, c.y, 1.8, 0.7, frontAxis), GRADE, GRADE + 0.5, stone, -1);
    frontage.prism(square(c.x, c.y, 1.65, 0.55, frontAxis), GRADE + 0.5, GRADE + 1.05, leaves[1]!, -1);
    trees++;
  }
  return { skins, planting: trees };
}

/**
 * 60-dori on past the dressed block, as the block is (#2138, AD 2026-12-11): a shared pedestrian street paved wall
 * to wall in the block's own slabs, no kerbs or lane paint, the drain lines carried on; then the building line on
 * both sides (skipped wherever the context already has a building) and the expressway deck the walk passes under
 * before Sunshine City. `paved` takes the block's paving material: seed 0 inner slabs, 1 outer slabs.
 */
function corridor(paved: Batch, frontage: Batch, preview: boolean, occupied: (x: number, z: number) => boolean) {
  const line = CORRIDOR.map(([x, z]) => new THREE.Vector2(x, z));
  const inner = new THREE.Color(0xdcd9d4), outer = new THREE.Color(0xffffff), drain = new THREE.Color(0xa79f93);
  ribbon(paved, line, -BLOCK.drain, BLOCK.drain, GRADE + 0.004, inner, fromBlockEnd);
  for (const side of [-1, 1]) {
    ribbon(paved, line, side * BLOCK.drain, side * FRONTAGE, GRADE + 0.004, outer, fromBlockEnd, 1);
    ribbon(paved, line, side * (BLOCK.drain - 0.095), side * (BLOCK.drain + 0.095), GRADE + 0.008, drain, fromBlockEnd);
  }
  // Frontage: buildings 8–17 m wide on both sides, 12–40 m tall, from the block's far end to the expressway.
  let seed = 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const segments = line.slice(0, -1).map((a, i) => [a, line[i + 1]!] as const);
  const distToLine = (p: THREE.Vector2) => Math.min(...segments.map(([a, b]) => {
    const ab = b.clone().sub(a), t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
    return a.clone().addScaledVector(ab, t).distanceTo(p);
  }));
  const runs: Sun60Run[] = [];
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
          runs.push({ a: s0, b: s1, side, height });
        }
        d += width + gap;
      }
    }
  }
  // Shuto Route 5 over the last segment: a deck across the street on two pier rows clear of the walk.
  const [ea, eb] = segments[segments.length - 1]!;
  sun60Bridge(frontage, ea, eb, GRADE);
  if (preview) {
    const mid = ea.clone().lerp(eb, .5), axis = eb.clone().sub(ea).normalize(), n = new THREE.Vector2(-axis.y, axis.x);
    const point = (a: number, v: number) => mid.clone().addScaledVector(axis, a).addScaledVector(n, v);
    const slab = (a: number, v: number) => {
      const p = point(a, v);
      return new THREE.Vector3(p.x, GRADE + PAVE, p.y);
    };
    // Extend the under-deck road surface to each pier row. The portion
    // across the walk uses the corridor slab itself (paintFiveway).
    for (const side of [-1, 1]) {
      // The slabs are front-sided. Reverse across the axis as well as
      // along it so the road faces up on both sides of the walk.
      const v = side * FRONTAGE, end = side * 45, x = side * 10;
      paved.quad(slab(x,v), slab(-x,v), slab(-x,end), slab(x,end), outer);
      // Finish the near sidewalk against the returns of the last block.
      // Distant silhouettes continue the roofline when looking along the deck.
      // Keep the existing cross-street walk, east pavement and plaza clear.
      const box = (a: number, b: number, lo: number, hi: number, y: number, top: number, tint: number, seed = -1) => {
        const l = side * lo, h = side * hi;
        frontage.prism([point(a,l),point(b,l),point(b,h),point(a,h)], GRADE+y,GRADE+top,new THREE.Color(tint),seed);
      };
      const left = side > 0 ? -10 : -23, right = side > 0 ? -23 : -10;
      if (side > 0) {
        // Leave the escalator well open. In the bridge frame the street
        // origin is half a span behind the midpoint and the bank is 6.9 m wide.
        const center = 4.8 - ea.distanceTo(eb) / 2;
        for (const [x0,x1,near,far] of [[left,right,v,9.05],[left,center+3.45,9.05,23],
          [center-3.45,right,9.05,23],[left,right,23,86]] as const)
          paved.quad(slab(x0,near), slab(x1,near), slab(x1,far), slab(x0,far), outer);
      } else paved.quad(slab(left,v),slab(right,v),slab(right,side*86),slab(left,side*86),outer);
      box(-10.7,10.7,45,106,10.35,11.2,0xa59d91);
      for (const a of [-10.7,10.7]) box(a-.2,a+.2,45,106,11.2,13.2,0x9ba6a4);
      for (const a of [-7.5,-2.5,2.5,7.5]) box(a-.19,a+.19,45,106,9.44,10.35,0x8f9691);
      // The existing path beyond the bridge turns south under this span.
      for (const d of side > 0 ? [51, 94] : [54, 77, 99]) {
        box(-1.35,1.35,d-1,d+1,-.8,8,0x9d978d);
        box(-8.4,8.4,d-1,d+1,8,9.5,0xa59d91);
      }
      for (const [lo,hi,h] of [[31,44,17],[45,62,29],[63,74,23],[75,92,36],[93,119,21]] as const) {
        const c = point(-24,side*(lo+hi)/2);
        if (!occupied(c.x,c.y)) box(-38,-21.5,lo,hi,-.8,h,0xb7b1a6,h*.02);
      }
      box(-33,-15,115,128,-.8,18,0xb8b6ae,.51);
      box(-14,-6,123,134,-.8,27,0xb0b5b6,.67);
      for (const a of [-8.45, 8.45]) {
        // The existing southbound walk cuts back under the far side of
        // the deck. End that rail before the full 4.2 m strip meets it.
        const limit = a > 0 && side > 0 ? 30 : 42;
        for (let d = 6; d <= limit; d += 2) {
          const o = side * d;
          frontage.prism([point(a-.045,o-.045),point(a+.045,o-.045),point(a+.045,o+.045),point(a-.045,o+.045)],
            GRADE, GRADE+.89, new THREE.Color(0xb6b2a4), -1);
        }
        for (const h of [.4,.8]) {
          const o = side * 6, e = side * limit;
          frontage.prism([point(a-.04,o),point(a+.04,o),point(a+.04,e),point(a-.04,e)],
            GRADE+h, GRADE+h+.07, new THREE.Color(0xd9d9cf), -1);
        }
      }
    }
    // Distant, unnamed infill behind the elevated road. Leave the bend
    // onto the next walk unobstructed. No doorway or implied through route.
    for (const [z, w, h, seed] of [[-111,17,29,.16],[-93,12,38,.68],[-80,21,21,.81],[-58,15,30,.43],[-42,17,22,.19]] as const) {
      const corners = [[517,z],[525,z],[525,z+w],[517,z+w]].map(([x,y]) => new THREE.Vector2(x,y));
      if (!corners.some(p => occupied(p.x,p.y))) {
        frontage.prism(corners, GRADE-.7, GRADE+h, new THREE.Color(0xb3afab), seed);
        runs.push({ a: new THREE.Vector2(517-FRONTAGE,z), b: new THREE.Vector2(517-FRONTAGE,z+w), side: -1, height: h });
      }
    }
    // Street trees at the end of the shopping street, beyond the two
    // walking loops. Keep the approach to the screen clear on the right.
    for (const side of [-1,1]) {
      // Leave the entire crown beyond the vertical lettering, including
      // the bough reaching 1.5 m back towards the shop at sill height.
      const v = side * 6.4, a = side > 0 ? -11.15 : -17.1;
      const at = point(a,v);
      frontage.prism([point(a-.66,v-.55),point(a+.66,v-.55),point(a+.66,v+.55),point(a-.66,v+.55)],
        GRADE, GRADE+.075, new THREE.Color(0x72675a), -1);
      const trunk = new THREE.CylinderGeometry(.091,.157,3.9,8).translate(at.x,GRADE+1.96,at.y);
      frontage.solid(trunk, new THREE.Color(0x67594c), -1);
      trunk.dispose();
      for (let j = 0; j < 9; j++) {
        const angle = 2.4*j, r = .95 - .08*j;
        const crown = new THREE.IcosahedronGeometry(1, 1).scale(.86,.74,.8)
          .translate(at.x+r*Math.cos(angle),GRADE+3.4+j*.29,at.y+r*Math.sin(angle));
        frontage.solid(crown,new THREE.Color([0x627447,0x78834c,0x889557][j%3]!),-1);
        crown.dispose();
      }
    }
    for (const [a,b] of segments.slice(0,-1)) {
      const u = b.clone().sub(a).normalize(), n = new THREE.Vector2(-u.y,u.x);
      for (const side of [-1,1]) for (let d = 12; d < a.distanceTo(b) - 4; d += 19) {
        const c = a.clone().addScaledVector(u,d).addScaledVector(n,side * 6.13);
        const post = (r: number, y: number, h: number, color: THREE.Color) => {
          const corners = Array.from({ length: 8 }, (_, i) => c.clone().add(new THREE.Vector2(r*Math.cos(i*Math.PI/4), r*Math.sin(i*Math.PI/4))));
          frontage.prism(corners, GRADE+y, GRADE+y+h, color, -1);
        };
        const bronze = new THREE.Color(0x424645);
        post(.185,0,.24,bronze);
        post(.115,.23,.8,bronze);
        post(.075,1,3.75,bronze);
        post(.28,4.72,.12,bronze);
        post(.25,4.84,.51,new THREE.Color(3.5,2.4,1.35));
        post(.33,5.35,.08,bronze);
        post(.18,5.43,.09,bronze);
      }
    }
  }
  return runs;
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
  for (let a = -half + 0.7; a + ZEBRA_BAR < half - 0.5; a += 2 * ZEBRA_BAR) strip(paint, a, a + ZEBRA_BAR, GRADE + 0.012, white, zebra[0], zebra[1]);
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
  const exit35 = !!context.getObjectByName("ikebukuro-x35-street");
  const roadMaterial = own(asphalt(0, true, exit35));
  roadMaterials.set(root, roadMaterial);
  const unswap = swapRoads(root, roadMaterial);
  // The block's slab material (its own canvas paving, as #2138 left it), for the corridor to carry on.
  const slabs: THREE.MeshBasicMaterial[] = [];
  root.getObjectByName("sunshine-60-dori-street-dressing")?.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial && o.material.map) slabs.push(o.material);
  });
  const restoreCrossing = exit35 && slabs[0] ? paintFiveway(slabs[0], duskGLSL) : null;

  const road = new Batch(), walks = new Batch(), paint = new Batch(), frontage = new Batch(), paved = new Batch();
  if (exit35) {
    // Match the existing landing panel in scene.ts on both sides of the walk strip.
    // Stop at the lip above the stairs. This is a finish, outside the walk mesh.
    const sill = (o: number, l: number) => new THREE.Vector3(154 + .792 * o + .611 * l, 31.269, -18.5 + .611 * o - .792 * l);
    road.quad(sill(.035, -4.15), sill(3.4, -4.15), sill(3.4, 1.7), sill(.035, 1.7), new THREE.Color(0xffffff));
  }
  const roadTris = roads.map(worldTriangles);
  // 60-dori, the block and on past it, is a shared street: no kerbs there.
  const inBlock = (x: number, z: number) => {
    const [u, v] = blockLocal(x, z);
    return u > BLOCK.near - 3 && u < BLOCK.far + 6 && Math.abs(v) < 10;
  };
  // The PLATEAU side road near the shops has 17 m edges. An end can cross
  // the pavement even when the midpoint and its 3.32 m markings are clear.
  const nearPavement = (x: number, z: number) => {
    const dx = x - 154, dz = z + 18.5, o = .792 * dx + .611 * dz, l = .611 * dx - .792 * dz;
    return o > -4 && o < 57 && l > -8.6 && l < 15;
  };
  const kerbs = roadKerbs(roadTris, paint, (x, z, a, b) =>
    inBlock(x, z) || x > CORRIDOR[0]![0] - 4 ||
    exit35 && (nearPavement(x, z) || nearPavement(a.x, a.z) || nearPavement(b.x, b.z)));
  // Context buildings near 60-dori, for the frontage to stand clear of.
  const near = buildings.map(worldTriangles).map((t) => {
    const keep: number[] = [];
    for (let i = 0; i + 8 < t.length; i += 9) if (t[i]! > 250 && t[i]! < 520 && Math.abs(t[i + 2]!) < 120) keep.push(...t.subarray(i, i + 9));
    return new Float32Array(keep);
  });
  const footprintAt = planIndex(near, 6);
  const runs = corridor(paved, frontage, exit35, (x, z) => footprintAt(x, z) !== null);
  const extra: Array<{ mesh: THREE.Mesh; dispose(): void }> = [];
  if (exit35 && typeof document !== "undefined") {
    const corner = runs.filter(r => r.side > 0 && r.a.x > 432);
    const vision = sun60Vision(frontage, corner, GRADE);
    const shops = sun60Shops(vision ? runs.filter(r => !corner.includes(r)) : runs, GRADE, FRONTAGE);
    if (vision) extra.push(vision);
    if (shops) extra.push(shops);
    for (const art of extra) context.add(art.mesh);
  }
  sunshineCrossing(road, walks, paint);
  const sunshine = sunshineFront(walks, frontage);
  const corridorPaving = slabs[0] ? paved.mesh(slabs[0], "astra-ikb-street-60dori-paving") : null;
  if (corridorPaving) {
    // The block's slab UVs (buildStreetDressing pave()): its plan frame over the repeat, inner or outer slabs.
    const pos = corridorPaving.geometry.attributes.position!, seed = corridorPaving.geometry.attributes.seed!;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const [u, v] = blockLocal(pos.getX(i), pos.getZ(i)), [ru, rv] = seed.getX(i) ? BLOCK.outer : BLOCK.inner;
      uv[i * 2] = u / ru; uv[i * 2 + 1] = v / rv;
    }
    corridorPaving.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  }

  const added = [
    corridorPaving,
    road.mesh(own(asphalt(2, false, exit35)), "astra-ikb-street-carriageway"),
    walks.mesh(own(paving()), "astra-ikb-street-pavement"),
    paint.mesh(own(painted(3)), "astra-ikb-street-kerbs"),
    frontage.mesh(own(facade()), "astra-ikb-street-frontage"),
  ].filter((m): m is THREE.Mesh => m !== null);
  for (const mesh of added) context.add(mesh);

  root.userData.astraIkbStreet = { roads: roads.length, kerbs, buildings: runs.length, ...sunshine, draws: added.length + extra.length };
  return () => {
    for (const art of extra) art.dispose();
    for (const mesh of added) { mesh.removeFromParent(); mesh.geometry.dispose(); }
    restoreCrossing?.();
    unswap?.();
    for (const resource of owned) resource.dispose();
    roadMaterials.delete(root);
    delete root.userData.astraIkbStreet;
  };
}
