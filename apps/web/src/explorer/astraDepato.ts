// Astra parity (2026-12-14 JST, #2204): department-store interiors (`?next=1`) in the Yamanote rally's look.
// The shared depato builder (stations/ikebukuro/scene/depato/interior.ts, used by every Shinjuku and Ikebukuro
// store) loads each floor's visuals on approach and drops them on leaving, so this dresser runs on every skin
// pass and dresses the floor meshes that joined since the last one, by the names the builder gives them:
// - shell: a warm timber soffit with dark battens and light falling off between the luminaire rows (rally
//   canopy, apps/web/src/yamanote/concourse.ts), ivory walls on a dark alloy skirt with the gold line and a calm
//   accent band (rally piers and walls);
// - the flat downlight discs and ceiling ribs give way to rows of cased luminaires (astraKit luminaires());
// - floor: honed stone tile with pools under the luminaires and, on the high tier only, the rally's honed mirror;
// - counters and fascias in the rally arcade/market language: walnut bodies, brass posts and kicks, cream tops,
//   warm lit strips under each counter top and fascia (arcade.ts display(), market.ts stall()).
// Look only: tenant names, sign text, counter positions, floor geometry, walk and routing are untouched. Every
// change returns a restore, and `?skin=legacy` never runs the dresser.
import * as THREE from "three";
import { astraNoiseGLSL } from "./astraSkin.ts";
import { FIXTURE_PITCH, HOUSING_LENGTH, ROW_PITCH, ceilingIndex, eyeLevelMirror, luminaireGrid, luminaires, mirrorFloor, rallyFinish } from "./astraKit.ts";

/** What interior.ts publishes on `root.userData.astraDepato`. */
interface DepatoPlan {
  aisleX: number;
  stair: { x: number; from: number; to: number; width: number };
  levels: Array<{ level: string; y: number; clear: number; rooftop: boolean;
    colors: { accent: string; trim: string; band: string | null; counter: string } }>;
}
type Level = DepatoPlan["levels"][number];

/** Rally palette (inventory §1; arcade.ts, market.ts); the brass is muted so thin posts read as fittings, not orange paint. */
const WALNUT = 0x5a3b2a, BRASS = 0x9c7a52, CREAM = 0xe1c7a4, IVORY = 0xd9d4c6, PAPER = 0xffce88, FRAME = 0x59443b;
/** Lit instances carry a colour above 1: the counter finish draws them as lamps. */
const LIT = new THREE.Color(PAPER).multiplyScalar(2.1);

const wrap = (a: number, period: number) => ((a % period) + period) % period;

/** Per store: the shared materials of its dressed floors. */
interface StoreLook { alongOffset: number; shell: THREE.ShaderMaterial; floor: THREE.ShaderMaterial; display: THREE.ShaderMaterial; flights: THREE.ShaderMaterial;
  frames: THREE.ShaderMaterial; rowOffset: number }

/** One dressed floor mesh: how to undo it, and what it added that must be released when the floor unloads. */
interface Dressed { mesh: THREE.Object3D; undo(): void; release(): void }

const looks = new WeakMap<THREE.Object3D, StoreLook>();
const live = new Set<Dressed>();

function attached(o: THREE.Object3D, root: THREE.Object3D) {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === root) return true;
  return false;
}

/** Dress the department-store floors that joined the station since the last pass; null when none did. */
export function dressDepato(root: THREE.Object3D, camera: THREE.Camera, search: string, highQuality: boolean): (() => void) | null {
  // Floors that unloaded since the last pass: release what was added to them (mirror targets, fixture buffers).
  for (const d of live) if (!attached(d.mesh, root)) { d.release(); live.delete(d); }
  const reflect = highQuality && new URLSearchParams(search).get("floor") !== "sheen";
  const done: Dressed[] = [];
  for (const store of root.children) {
    const plan = store.userData.astraDepato as DepatoPlan | undefined;
    if (!plan || !store.name.startsWith("depato-interior:")) continue;
    let look = looks.get(store);
    if (!look) { look = storeLook(plan); looks.set(store, look); }
    const meshes: THREE.Mesh[] = [];
    store.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.astraDepato && /^retail-/.test(o.name)) meshes.push(o); });
    // The floor and shell first: the luminaire grid reads the dressed ceiling's level.
    const byLevel = new Map<string, THREE.Mesh[]>();
    for (const mesh of meshes) {
      const level = mesh.name.slice(mesh.name.lastIndexOf("-") + 1);
      (byLevel.get(level) ?? byLevel.set(level, []).get(level)!).push(mesh);
    }
    for (const [name, group] of byLevel) {
      const level = plan.levels.find((l) => l.level === name);
      if (!level) continue;
      for (const mesh of group) {
        const d = dressMesh(mesh, store, level, plan, look, camera, highQuality, reflect);
        if (!d) continue;
        mesh.userData.astraDepato = true;
        done.push(d);
        live.add(d);
      }
    }
  }
  if (!done.length) return null;
  return () => {
    for (const d of done.reverse()) {
      if (!live.delete(d)) continue;
      d.undo();
      d.release();
      delete d.mesh.userData.astraDepato;
    }
  };
}

function swap(mesh: THREE.Mesh, material: THREE.Material, extra?: () => void): Dressed {
  const original = mesh.material;
  mesh.material = material;
  return { mesh, undo: () => { mesh.material = original; extra?.(); }, release: () => {} };
}

function dressMesh(mesh: THREE.Mesh, store: THREE.Object3D, level: Level, plan: DepatoPlan, look: StoreLook, camera: THREE.Camera,
  highQuality: boolean, reflect: boolean): Dressed | null {
  const kind = mesh.name.slice("retail-".length, mesh.name.lastIndexOf("-"));
  switch (kind) {
    case "shell": {
      const geometry = mesh.geometry;
      const count = geometry.attributes.position!.count;
      geometry.setAttribute("astraFloor", new THREE.BufferAttribute(new Float32Array(count).fill(level.y), 1));
      return swap(mesh, look.shell, () => geometry.deleteAttribute("astraFloor"));
    }
    case "floor": {
      const d = swap(mesh, look.floor);
      if (!reflect || level.rooftop) return d;
      const mirror = eyeLevelMirror(mirrorFloor([mesh], level.y, `astra-depato-mirror-${level.level}`, { strength: 0.95, neutral: 0.35 }),
        camera, level.y - 0.5, level.y + level.clear);
      mesh.parent!.add(mirror);
      const undo = d.undo;
      return { mesh, undo: () => { undo(); mirror.removeFromParent(); }, release: () => {
        mirror.removeFromParent(); mirror.geometry.dispose(); mirror.dispose();
      } };
    }
    case "downlights": {
      // The discs give way to cased luminaires on the rally canopy's grid: rows along the aisle, one centred on
      // it, under the flat ceiling only. They hang in the floor's own group, so only the current floor draws them.
      const shell = store.getObjectByName(`retail-shell-${level.level}`) as THREE.Mesh | undefined;
      if (!shell) return null;
      const top = level.y + level.clear;
      const ceilingAt = ceilingIndex([shell], top - 0.05, top + 0.05);
      shell.geometry.computeBoundingBox();
      const box = shell.geometry.boundingBox!.clone().applyMatrix4(shell.matrixWorld);
      const spots = luminaireGrid(box, new THREE.Vector2(0, 1), ceilingAt, () => true, look.rowOffset, look.alongOffset);
      mesh.visible = false;
      if (!spots.length) return { mesh, undo: () => { mesh.visible = true; }, release: () => {} };
      const fixtures = highQuality ? luminaires(spots, `astra-depato-${level.level}`) : phoneLuminaires(spots, `astra-depato-${level.level}`);
      mesh.parent!.add(fixtures);
      return { mesh, undo: () => { mesh.visible = true; fixtures.removeFromParent(); }, release: () => {
        fixtures.removeFromParent(); fixtures.geometry.dispose(); (fixtures.material as THREE.Material).dispose(); fixtures.dispose();
      } };
    }
    case "bays": {
      // Ceiling ribs would cut across the timber battens; ribs below the ceiling band (observatory screens) stay.
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox!.min.y < level.y + level.clear - 0.5) return null;
      mesh.visible = false;
      return { mesh, undo: () => { mesh.visible = true; }, release: () => {} };
    }
    case "display":
      return mesh instanceof THREE.InstancedMesh ? dressDisplay(mesh, level, look, highQuality) : null;
    case "frames":
      return swap(mesh, look.frames);
    case "escalators":
      return swap(mesh, look.flights);
    default:
      return null;
  }
}

/**
 * Counters and fascias: the old instances recoloured to the rally's walnut, brass and cream, plus warm lit
 * strips under each counter top and fascia and a brass kick at each counter's foot, in one replacement draw.
 */
function dressDisplay(mesh: THREE.InstancedMesh, level: Level, look: StoreLook, highQuality: boolean): Dressed {
  const { accent, trim, band, counter } = level.colors;
  const near = (c: THREE.Color, hex: string | null) => {
    if (!hex) return false;
    const h = new THREE.Color(hex);
    return Math.abs(c.r - h.r) + Math.abs(c.g - h.g) + Math.abs(c.b - h.b) < 0.02;
  };
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color();
  const matrices: THREE.Matrix4[] = [], colors: THREE.Color[] = [];
  const add = (x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.Color) => {
    matrices.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(w, h, d)));
    colors.push(color);
  };
  const walnut = new THREE.Color(WALNUT), brass = new THREE.Color(BRASS), cream = new THREE.Color(CREAM), ivory = new THREE.Color(IVORY);
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    mesh.getColorAt(i, c);
    m.decompose(p, q, s);
    const thin = Math.min(s.x, s.y, s.z) < 0.07;
    let color = c.clone();
    if (near(c, accent) || near(c, trim)) color = thin ? brass.clone() : walnut.clone();
    else if (near(c, counter)) color = ivory.clone();
    else if (band && near(c, band) && s.y < 0.2) color = cream.clone();
    matrices.push(m.clone());
    colors.push(color);
    const level0 = p.y - level.y, axisAligned = Math.abs(q.w) > 0.999;
    if (!axisAligned) continue;
    // A counter body (the arrival test's rule): a warm strip under the top lip and, off the phone budget, a brass
    // kick. Each is one box a little wider than the body, so it shows on both long faces.
    if (s.x > 0.75 && s.z > 1 && s.y > 0.5 && s.y < 0.9) {
      add(p.x, p.y + s.y / 2 - 0.05, p.z, s.x + 0.012, 0.024, s.z * 0.94, LIT);
      if (highQuality) add(p.x, p.y - s.y / 2 + 0.06, p.z, s.x + 0.008, 0.035, s.z * 0.98, brass);
    }
    // A fascia board high on a counter: a warm lit strip under it, like the rally shop fascias.
    if (level0 > 1.6 && s.y > 0.25 && s.y < 0.6 && Math.min(s.x, s.z) < 0.6 && Math.max(s.x, s.z) > 1) {
      const alongX = s.x > s.z;
      add(p.x, p.y - s.y / 2 - 0.016, p.z, alongX ? s.x * 0.96 : s.x + 0.03, 0.022, alongX ? s.z + 0.03 : s.z * 0.96, LIT);
    }
  }
  const twin = new THREE.InstancedMesh(mesh.geometry, look.display, matrices.length);
  matrices.forEach((matrix, i) => { twin.setMatrixAt(i, matrix); twin.setColorAt(i, colors[i]!); });
  twin.name = `astra-depato-display-${level.level}`;
  twin.computeBoundingSphere();
  twin.userData.astraDepato = true;
  mesh.parent!.add(twin);
  mesh.visible = false;
  return {
    mesh,
    undo: () => { twin.removeFromParent(); mesh.visible = true; },
    // The geometry is the builder's; only the twin's own instance buffers are released.
    release: () => { twin.removeFromParent(); twin.dispose(); },
  };
}

/** Phones: one box per fixture, the dark housing with its warm diffuser painted on the underside (12 triangles). */
function phoneLuminaires(spots: THREE.Matrix4[], name: string) {
  const geometry = new THREE.BoxGeometry(0.294, 0.12, HOUSING_LENGTH).translate(0, -0.06, 0);
  const normal = geometry.attributes.normal!, colors = new Float32Array(normal.count * 3);
  const housing = new THREE.Color(0x3a4248).multiplyScalar(0.6), lamp = new THREE.Color(0xffe7be).multiplyScalar(2.3);
  for (let i = 0; i < normal.count; i++) colors.set((normal.getY(i) < -0.5 ? lamp : housing).toArray(), i * 3);
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, name: `${name}-luminaire` }), spots.length);
  spots.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.name = `${name}-luminaires`;
  mesh.computeBoundingSphere();
  return mesh;
}

function storeLook(plan: DepatoPlan): StoreLook {
  // Luminaire rows run along the aisle (world z) every 3.6 m across, one centred on the main aisle.
  const rowOffset = wrap(-plan.aisleX, ROW_PITCH);
  const alongOffset = wrap(plan.stair.to + 2, FIXTURE_PITCH);
  const lampGLSL = /* glsl */ `
    // Distance to the nearest luminaire row (across, metres) and fixture centre (along).
    float rowDist(vec2 p){ return abs(mod(-p.x-${rowOffset.toFixed(3)}+${(ROW_PITCH / 2).toFixed(2)}, ${ROW_PITCH.toFixed(2)})-${(ROW_PITCH / 2).toFixed(2)}); }
    float alongDist(vec2 p){ return abs(mod(p.y-${alongOffset.toFixed(3)}+${(FIXTURE_PITCH / 2).toFixed(2)}, ${FIXTURE_PITCH.toFixed(2)})-${(FIXTURE_PITCH / 2).toFixed(2)}); }`;
  return {
    rowOffset, alongOffset,
    shell: shellMaterial(lampGLSL),
    floor: floorMaterial(lampGLSL),
    display: counterMaterial(false),
    flights: counterMaterial(true),
    frames: rallyFinish("alloy", FRAME, { name: "astra-depato-frames" }),
  };
}

/** Soffit and walls of one floor shell, told apart by the face normal; `astraFloor` is the floor's height. */
function shellMaterial(lampGLSL: string) {
  return new THREE.ShaderMaterial({
    name: "astra-depato-shell",
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float astraFloor;
      varying vec3 world, n;
      varying float rise;
      void main(){
        vec4 wp = modelMatrix*vec4(position,1.);
        world = wp.xyz;
        rise = wp.y-astraFloor;
        n = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world, n;
      varying float rise;
      ${astraNoiseGLSL}${lampGLSL}
      void main(){
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        vec2 p = world.xz;
        float dist = distance(world, cameraPosition);
        float down = smoothstep(.85,.95,abs(N.y));
        // Soffit: the rally canopy's warm timber boards, dark battens every .402 m along the aisle, light falling
        // off between the luminaire rows.
        float across = p.x, along = p.y;
        float w = fwidth(across);
        float grain = noise(vec2(along*1.3, across*23.))*.2+noise(vec2(along*9., across*61.))*.08;
        float bd = abs(fract(across/.402)-.5)*.402;
        float batten = 1.-smoothstep(.022-w, .022+w, bd);
        float board = .9+.12*noise(vec2(floor(across/.402)*7.1, floor(along/2.4)));
        vec3 wood = vec3(.307,.212,.133)*(.78+grain)*board;
        vec3 soffit = mix(wood, vec3(.07,.04,.025), batten*.9)*(.5+.75*exp(-rowDist(p)*1.25));
        // Walls: rally ivory on a 0.41 m dark alloy skirt with a steel lip, the gold line at 2.03 m and a calm navy band.
        float h = rise, aa = max(fwidth(h), .004);
        vec3 wall = vec3(.69,.66,.58)*(.92+.1*noise(vec2(p.x+p.y, h)*6.));
        wall = mix(wall, vec3(.051,.075,.087), 1.-smoothstep(.41-aa,.41+aa,h));
        wall = mix(wall, vec3(.5,.55,.55), smoothstep(.41-aa,.41+aa,h)*(1.-smoothstep(.435-aa,.435+aa,h)));
        wall = mix(wall, vec3(.77,.42,.07), smoothstep(2.012-aa,2.012+aa,h)*(1.-smoothstep(2.057-aa,2.057+aa,h)));
        wall = mix(wall, vec3(.05,.09,.2), smoothstep(2.087-aa,2.087+aa,h)*(1.-smoothstep(2.237-aa,2.237+aa,h)));
        // The rally's indoor light field on the walls: bay pools, a cross wash, the darker foot.
        float bay = .5+.5*cos(p.y*1.570796), wash = pow(max(0.,cos(p.x*1.81)),12.);
        float roll = .78+.22*bay+.19*wash;
        float up = .76+.11*abs(N.z);
        vec3 white = vec3(1.,.985,.95);
        wall *= (.28+roll*up)*(.62+.38*smoothstep(0.,.36,h))*mix(white, vec3(1.42,.91,.55), .12);
        vec3 c = mix(wall, soffit, down*step(N.y, 0.));
        c = mix(c, white*.26, smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** Honed stone: the rally's 0.72 m bordered tile in a grey store stone, with pools under the luminaires. */
function floorMaterial(lampGLSL: string) {
  return new THREE.ShaderMaterial({
    name: "astra-depato-floor",
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 world;
      void main(){
        vec4 wp = modelMatrix*vec4(position,1.);
        world = wp.xyz;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world;
      ${astraNoiseGLSL}${lampGLSL}
      void main(){
        vec2 p = world.xz;
        vec3 V = normalize(cameraPosition-world);
        float dist = distance(world, cameraPosition);
        float mott = noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        float grain = mix(hash(floor(p*390.)),.5,smoothstep(.002,.014,length(fwidth(p))));
        vec2 gv = p/.72;
        vec2 px = (.5-abs(fract(gv)-.5))/max(fwidth(gv),vec2(.0001));
        float grout = 1.-smoothstep(.18,.84,min(px.x,px.y));
        float tone = .75+.16*grain+.15*mott+.075*hash(floor(gv))-.155*grout;
        vec3 tile = vec3(.31,.3,.285)*tone;
        // Pools under each cased luminaire, a soft wash between the rows.
        float r = rowDist(p), a = alongDist(p);
        float pool = exp(-r*r*.55-a*a*.18);
        tile *= .66+.42*pool+.08*exp(-r*.6);
        float fres = pow(1.-abs(V.y),3.);
        tile += vec3(1.,.86,.62)*pool*(.02+.18*fres);
        tile = mix(tile, vec3(1.,.985,.95)*.26, smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(tile, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The rally's indoor finish (kit.ts finishMaterial, as astraKit rallyFinish) for instanced counters and goods,
 * keeping the instance colours; an instance colour above 1 is a lamp and draws at that colour.
 */
function counterMaterial(vertexColors: boolean) {
  const finish = rallyFinish("paint", 0xffffff, { vertexColors, name: vertexColors ? "astra-depato-flights" : "astra-depato-display" });
  finish.fragmentShader = finish.fragmentShader
    .replace("vec3 albedo = base*col;", "vec3 albedo = base*col;\n        bool lamp = max(col.r, max(col.g, col.b)) > 1.01;")
    .replace("c = mix(c, white*.26", "if (lamp) c = albedo;\n        c = mix(c, white*.26");
  return finish;
}

